import { User } from 'firebase/auth';
import { Role } from '../types';

/**
 * NOTE (Phase 1 security hardening):
 * The legacy hard-coded super-admin email bypass was removed from all access checks.
 * Roles are now resolved from Firebase Auth Custom Claims (`role`) first, falling back
 * to the `users/{uid}` Firestore document `role` field during the transition period.
 */

/**
 * Canonical active staff roles. Must stay aligned with isActiveStaff() in firestore.rules.
 */
export const ACTIVE_ROLES: readonly Role[] = [
  'admin',
  'account_manager',
  'department_head',
  'employee',
];

/** Roles with multi-client operational visibility (admins, department heads, account managers). */
export const MANAGER_ROLES: readonly Role[] = [
  'admin',
  'department_head',
  'account_manager',
];

/** Leadership roles with SLA & escalation management access. */
export const LEADERSHIP_ROLES: readonly Role[] = [
  'admin',
  'department_head',
];

/** Maps legacy and canonical role strings to the Phase 1 Role model. */
export function mapLegacyRole(rawRole: unknown): Role {
  const normalized = String(rawRole || '').trim().toLowerCase();
  switch (normalized) {
    case 'admin':
      return 'admin';
    case 'account_manager_head':
    case 'manager':
    case 'department_head':
      return 'department_head';
    case 'account_manager':
      return 'account_manager';
    case 'member':
    case 'user':
    case 'employee':
      return 'employee';
    case 'client_portal':
      return 'client_portal';
    case 'pending':
    default:
      return 'pending';
  }
}

/**
 * Resolves the effective user role: Firebase Auth Custom Claim `role` takes precedence,
 * with fallback to the `users/{uid}` Firestore document `role` field during transition.
 */
export function resolveEffectiveRole(
  claimRole?: unknown,
  profileRole?: unknown
): { role: Role; source: 'claim' | 'firestore' } {
  const claimStr = typeof claimRole === 'string' ? claimRole.trim() : '';
  if (claimStr) {
    return { role: mapLegacyRole(claimStr), source: 'claim' };
  }
  return { role: mapLegacyRole(profileRole), source: 'firestore' };
}

export function getRoleLabelAr(role: unknown): string {
  const mapped = mapLegacyRole(role);
  switch (mapped) {
    case 'admin':
      return 'مدير نظام (Admin)';
    case 'department_head':
      return 'رئيس قسم (Department Head)';
    case 'account_manager':
      return 'مدير حسابات (Account Manager)';
    case 'employee':
      return 'موظف (Employee)';
    case 'client_portal':
      return 'بوابة عميل (Client Portal)';
    case 'pending':
    default:
      return 'بانتظار التفعيل / موقوف';
  }
}

const getEffectiveRole = (profile: any, claimRole?: unknown): Role => {
  if (claimRole !== undefined) {
    return resolveEffectiveRole(claimRole, profile?.role).role;
  }
  if (profile?.claimRole) {
    return resolveEffectiveRole(profile.claimRole, profile?.role).role;
  }
  return mapLegacyRole(profile?.role);
};

/** System administrator (Admin-only actions: delete client/credential, audit log, user roles). */
export function isAdminUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return getEffectiveRole(profile, claimRole) === 'admin';
}

/** Department Head role helper. */
export function isDepartmentHeadUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return getEffectiveRole(profile, claimRole) === 'department_head';
}

/** Account Manager role helper. */
export function isAccountManagerUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return getEffectiveRole(profile, claimRole) === 'account_manager';
}

/** Employee role helper. */
export function isEmployeeUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return getEffectiveRole(profile, claimRole) === 'employee';
}

/** Client Portal role helper. */
export function isClientPortalUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  return getEffectiveRole(profile, claimRole) === 'client_portal';
}

/** Admin, Department Head, or Account Manager: can view all clients in the CRM. */
export function isManagerUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return MANAGER_ROLES.includes(getEffectiveRole(profile, claimRole));
}

/** Admin or Department Head: SLA dashboard, escalation center, bulk matrix sync. */
export function isLeadershipUser(_user: Pick<User, 'email'> | null | undefined, profile: any, claimRole?: unknown): boolean {
  if (!profile && !claimRole) return false;
  if (profile && isProfileExplicitlySuspended(profile)) return false;
  return LEADERSHIP_ROLES.includes(getEffectiveRole(profile, claimRole));
}

const SUSPENDED_STRINGS = [
  'pending',
  'suspended',
  'disabled',
  'inactive',
  'stopped',
  'blocked',
  'توقف',
  'إيقاف',
  'معطل',
  'موقوف',
  'قيد الانتظار',
  'معلق',
  'غير نشط',
];

function isProfileExplicitlySuspended(profile: any): boolean {
  if (!profile) return false;
  const rawRole = String(profile.role || '').trim().toLowerCase();
  const status = String(profile.status || '').trim().toLowerCase();
  const userStatus = String(profile.userStatus || '').trim().toLowerCase();
  const accountStatus = String(profile.accountStatus || '').trim().toLowerCase();

  if (SUSPENDED_STRINGS.includes(rawRole)) return true;
  if (SUSPENDED_STRINGS.includes(status)) return true;
  if (SUSPENDED_STRINGS.includes(userStatus)) return true;
  if (SUSPENDED_STRINGS.includes(accountStatus)) return true;

  if (profile.isSuspended === true) return true;
  if (profile.disabled === true) return true;
  if (profile.isActive === false) return true;
  if (profile.active === false) return true;

  return false;
}

/**
 * Checks if a user is suspended, disabled, pending, or does not hold an active staff role.
 * Never grants access based on a hard-coded email address.
 */
export function isUserSuspended(profile: any, user: User | null, claimRole?: unknown): boolean {
  if (!user) return false;

  // If neither a custom claim nor a profile exists yet, keep them at the access gate
  if (!profile && !claimRole) return true;

  if (profile && isProfileExplicitlySuspended(profile)) return true;

  const effectiveRole = getEffectiveRole(profile, claimRole);
  if (!ACTIVE_ROLES.includes(effectiveRole)) {
    return true;
  }

  return false;
}
