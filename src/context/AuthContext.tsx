import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { auth, db, clearLocalDataCache, waitForSavesToFinish } from '../firebase';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { isAdminUser, resolveEffectiveRole } from '../utils/userStatusUtils';
import { DepartmentAssignment, DepartmentId, Role, ScopedUserProfile } from '../types';
import { clearClientsCache } from '../utils/clientsCache';
import { signOutState, tellOtherTabsToReload, reloadWhenAnotherTabSignsOut, reloadForSignOut } from '../utils/sessionState';
import {
  FICTIONAL_PREVIEW_USERS,
  FictionalPreviewUser,
  INITIAL_PREVIEW_ASSIGNMENTS,
} from '../data/previewDepartmentData';
import { departmentIdToDepartmentType } from '../utils/departmentScope';

interface AuthContextType {
  user: User | null;
  profile: any | null;
  claimRole: string | null;
  roleSource: 'claim' | 'firestore';
  effectiveRole: Role;
  loading: boolean;
  logout: () => Promise<void>;
  currentUserDisplayName: string;
  /** Real signed-in profile before any fictional preview-as-test-user overlay. */
  realProfile: any | null;
  /** True when the real signed-in user is an Admin (stays true even during preview mode so they can exit). */
  realIsAdmin: boolean;
  /** In-memory preview-only department assignments keyed by user ID (never written to Firestore). */
  departmentAssignments: Record<string, DepartmentAssignment>;
  savePendingDepartmentAssignment: (userId: string, department: DepartmentId, clientIds: string[]) => void;
  approveDepartmentAssignment: (userId: string) => void;
  rejectOrRevokeDepartmentAssignment: (userId: string) => void;
  /** Fictional preview-as-test-user state (in-memory only). */
  previewTestUserId: string | null;
  isPreviewingTestUser: boolean;
  previewTestUser: (FictionalPreviewUser & { departmentAssignment: DepartmentAssignment | null }) | null;
  startPreviewAsTestUser: (testUserId: string) => void;
  exitPreviewAsTestUser: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  claimRole: null,
  roleSource: 'firestore',
  effectiveRole: 'pending',
  loading: true,
  logout: async () => {},
  currentUserDisplayName: '',
  realProfile: null,
  realIsAdmin: false,
  departmentAssignments: {},
  savePendingDepartmentAssignment: () => {},
  approveDepartmentAssignment: () => {},
  rejectOrRevokeDepartmentAssignment: () => {},
  previewTestUserId: null,
  isPreviewingTestUser: false,
  previewTestUser: null,
  startPreviewAsTestUser: () => {},
  exitPreviewAsTestUser: () => {},
});

const PLACEHOLDER_NAMES = ['مستخدم', 'مستخدم جديد', 'موظف أكونت مانجمنت'];

/**
 * Normalizes a user profile combining Firebase Auth Custom Claim `role` first,
 * falling back to the `users/{uid}` document `role` field during the transition period.
 */
const buildProfile = (id: string, data: any, firebaseUser: User, claimRole: string | null) => {
  const { role, source } = resolveEffectiveRole(claimRole, data?.role);
  const name = data?.name && !PLACEHOLDER_NAMES.includes(data.name)
    ? data.name
    : (firebaseUser.displayName || firebaseUser.email || 'مستخدم');
  const departments = Array.isArray(data?.departments) ? data.departments : [];
  return {
    id,
    ...data,
    role,
    rawFirestoreRole: data?.role ?? null,
    claimRole,
    roleSource: source,
    departments,
    name,
  };
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [realProfileState, setRealProfileState] = useState<any | null>(null);
  const [realClaimRole, setRealClaimRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** This tab has had a signed-in user (so a later "no user" means a sign-out). */
  const hadUserRef = useRef(false);

  /**
   * Phase 8 PREVIEW-ONLY in-memory state.
   * Zero Firestore writes, zero Firebase Auth mutations.
   */
  const [departmentAssignments, setDepartmentAssignments] = useState<Record<string, DepartmentAssignment>>(
    () => ({ ...INITIAL_PREVIEW_ASSIGNMENTS })
  );
  const [previewTestUserId, setPreviewTestUserId] = useState<string | null>(null);

  useEffect(() => reloadWhenAnotherTabSignsOut(), []);

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;
    let generation = 0;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      const myGeneration = ++generation;

      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (!firebaseUser) {
        if (hadUserRef.current && !signOutState.inProgress && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          reloadForSignOut();
          return;
        }
        setUser(null);
        setRealProfileState(null);
        setRealClaimRole(null);
        setPreviewTestUserId(null);
        setLoading(false);
        return;
      }

      hadUserRef.current = true;
      setLoading(true);
      setUser(firebaseUser);

      // Step 1: Read Firebase Auth Custom Claim `role` first (transition fallback to Firestore below)
      let resolvedClaimRole: string | null = null;
      try {
        const tokenResult = await firebaseUser.getIdTokenResult();
        if (myGeneration !== generation) return;
        const rawClaim = tokenResult?.claims?.role;
        if (typeof rawClaim === 'string' && rawClaim.trim()) {
          resolvedClaimRole = rawClaim.trim();
        }
      } catch (tokenErr) {
        console.warn('Could not read ID token custom claims; falling back to users/{uid} doc:', tokenErr);
      }
      setRealClaimRole(resolvedClaimRole);

      const userDocRef = doc(db, 'users', firebaseUser.uid);
      try {
        const docSnap = await getDoc(userDocRef);
        if (myGeneration !== generation) return;

        if (docSnap.exists()) {
          setRealProfileState(buildProfile(docSnap.id, docSnap.data(), firebaseUser, resolvedClaimRole));
        } else {
          // New accounts are always created as 'pending' and wait for an Admin to activate them.
          // No hard-coded super-admin email bypass exists.
          const newProfile = {
            email: firebaseUser.email || '',
            name: firebaseUser.displayName || firebaseUser.email || 'مستخدم',
            role: 'pending',
            status: 'pending',
            isSuspended: true,
            isActive: false,
            departments: [],
            createdAt: new Date().toISOString(),
          };
          try {
            await setDoc(userDocRef, newProfile);
          } catch (writeErr) {
            console.error('Could not create user profile:', writeErr);
          }
          if (myGeneration !== generation) return;
          setRealProfileState(buildProfile(firebaseUser.uid, newProfile, firebaseUser, resolvedClaimRole));
        }
      } catch (e) {
        console.error('Error loading user profile:', e);
        if (myGeneration !== generation) return;
        setRealProfileState(resolvedClaimRole ? buildProfile(firebaseUser.uid, {}, firebaseUser, resolvedClaimRole) : null);
      }

      unsubscribeProfile = onSnapshot(userDocRef, (snapshot) => {
        if (myGeneration !== generation) return;
        if (snapshot.exists()) {
          setRealProfileState(buildProfile(snapshot.id, snapshot.data(), firebaseUser, resolvedClaimRole));
        }
      }, (err) => {
        console.error('Profile real-time listener error:', err);
      });

      setLoading(false);
    });

    return () => {
      generation++;
      unsubscribeAuth();
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
    };
  }, []);

  const logout = useCallback(async () => {
    signOutState.inProgress = true;
    await waitForSavesToFinish();
    try {
      localStorage.removeItem('crm_add_client_draft');
      localStorage.removeItem('crm_client_order');
      clearClientsCache();
      sessionStorage.clear();
    } catch {
      // storage blocked
    }
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (online) await clearLocalDataCache();
    try {
      await signOut(auth);
    } catch (e) {
      console.error('Logout error', e);
    }
    if (!online) {
      signOutState.inProgress = false;
      return;
    }
    tellOtherTabsToReload();
    window.location.replace(window.location.pathname);
  }, []);

  const realDisplayName =
    user?.displayName ||
    (realProfileState?.name && !PLACEHOLDER_NAMES.includes(realProfileState.name) ? realProfileState.name : '') ||
    user?.email ||
    '';

  const realIsAdmin = useMemo(
    () => isAdminUser(user, realProfileState, realClaimRole),
    [user, realProfileState, realClaimRole]
  );

  // Admin-only in-memory department assignment mutations (NEVER write to Firestore)
  const savePendingDepartmentAssignment = useCallback(
    (userId: string, department: DepartmentId, clientIds: string[]) => {
      if (!realIsAdmin) return;
      const cleanIds = Array.from(new Set(clientIds.map((id) => String(id).trim()).filter(Boolean)));
      const now = new Date().toISOString();
      const actor = realDisplayName || user?.email || 'Admin';
      setDepartmentAssignments((prev) => ({
        ...prev,
        [userId]: {
          department,
          clientIds: cleanIds,
          status: 'pending',
          assignedBy: actor,
          assignedAt: now,
        },
      }));
    },
    [realIsAdmin, realDisplayName, user?.email]
  );

  const approveDepartmentAssignment = useCallback(
    (userId: string) => {
      if (!realIsAdmin) return;
      const now = new Date().toISOString();
      const actor = realDisplayName || user?.email || 'Admin';
      setDepartmentAssignments((prev) => {
        const current = prev[userId];
        if (!current) return prev;
        return {
          ...prev,
          [userId]: {
            ...current,
            status: 'approved',
            approvedBy: actor,
            approvedAt: now,
          },
        };
      });
    },
    [realIsAdmin, realDisplayName, user?.email]
  );

  const rejectOrRevokeDepartmentAssignment = useCallback(
    (userId: string) => {
      if (!realIsAdmin) return;
      setDepartmentAssignments((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
    },
    [realIsAdmin]
  );

  const startPreviewAsTestUser = useCallback(
    (testUserId: string) => {
      if (!realIsAdmin) return;
      const exists = FICTIONAL_PREVIEW_USERS.some((u) => u.id === testUserId);
      if (!exists) return;
      setPreviewTestUserId(testUserId);
    },
    [realIsAdmin]
  );

  const exitPreviewAsTestUser = useCallback(() => {
    setPreviewTestUserId(null);
  }, []);

  const previewTestUser = useMemo(() => {
    if (!realIsAdmin || !previewTestUserId) return null;
    const base = FICTIONAL_PREVIEW_USERS.find((u) => u.id === previewTestUserId);
    if (!base) return null;
    const assignment = departmentAssignments[base.id] ?? null;
    return {
      ...base,
      departments: assignment ? [departmentIdToDepartmentType(assignment.department)] : [],
      departmentAssignment: assignment,
    };
  }, [realIsAdmin, previewTestUserId, departmentAssignments]);

  const isPreviewingTestUser = Boolean(previewTestUser);

  // Attach any in-memory assignment onto the real profile as well (read-only preview overlay)
  const realProfileWithAssignment = useMemo(() => {
    if (!realProfileState) return null;
    const id = realProfileState.id || user?.uid;
    const inMemoryAssignment = id ? departmentAssignments[id] : undefined;
    if (inMemoryAssignment === undefined) return realProfileState;
    return {
      ...realProfileState,
      departmentAssignment: inMemoryAssignment,
    };
  }, [realProfileState, user?.uid, departmentAssignments]);

  const effectiveProfile: ScopedUserProfile | any | null = previewTestUser
    ? {
        ...previewTestUser,
        claimRole: previewTestUser.role,
        rawFirestoreRole: previewTestUser.role,
        roleSource: 'firestore',
      }
    : realProfileWithAssignment;

  const effectiveClaimRole = previewTestUser ? previewTestUser.role : realClaimRole;

  const resolved = resolveEffectiveRole(
    effectiveClaimRole,
    effectiveProfile?.rawFirestoreRole ?? effectiveProfile?.role
  );

  const currentUserDisplayName = previewTestUser ? previewTestUser.name : realDisplayName;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile: effectiveProfile,
        claimRole: effectiveClaimRole,
        roleSource: resolved.source,
        effectiveRole: resolved.role,
        loading,
        logout,
        currentUserDisplayName,
        realProfile: realProfileWithAssignment,
        realIsAdmin,
        departmentAssignments,
        savePendingDepartmentAssignment,
        approveDepartmentAssignment,
        rejectOrRevokeDepartmentAssignment,
        previewTestUserId,
        isPreviewingTestUser,
        previewTestUser,
        startPreviewAsTestUser,
        exitPreviewAsTestUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

