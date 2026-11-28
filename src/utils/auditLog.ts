import {
  addDoc,
  collection,
  getDocs,
  getDocsFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  ACTIVE_FIREBASE_PROJECT_ID,
  ACTIVE_FIRESTORE_DATABASE_ID,
  auth,
  db,
} from '../firebase';
import { AuditAction, ClientCredentials, Role } from '../types';
import { getArabicErrorMessage } from './errorMessages';
import {
  areAssignedUserIdsEqual,
  computeAssignedUserIds,
  evaluateServerBackfillResponse,
} from './assignedUsers';

export interface WriteAuditLogInput {
  actorUid: string;
  actorEmail: string;
  actorRole: Role | string;
  action: AuditAction;
  clientId: string;
  clientName: string;
  field?: string;
  department?: string;
}

/**
 * Writes an append-only audit log entry to Firestore `auditLogs`.
 * Audit entries are immutable and cannot be updated or deleted by any client.
 */
export async function writeAuditLog(entry: WriteAuditLogInput): Promise<void> {
  if (!entry.actorUid) return;
  try {
    await addDoc(collection(db, 'auditLogs'), {
      actorUid: entry.actorUid,
      actorEmail: entry.actorEmail || '',
      actorRole: entry.actorRole || 'unknown',
      action: entry.action,
      clientId: entry.clientId,
      clientName: entry.clientName || '',
      field: entry.field || '',
      department: entry.department || '',
      at: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking on client UX, but always reported in console for visibility
    console.error('Failed to write audit log entry:', err);
  }
}

async function getAuthHeader(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('not_authenticated');
  }
  const token = await currentUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export interface RevealCredentialResponse {
  ok: boolean;
  status: number;
  value?: string;
  error?: string;
  message?: string;
}

/**
 * Requests server-side decryption for a SINGLE credential field via POST /api/credentials/reveal.
 * The server verifies the caller's token, role, and responsible department, writes a
 * `credential_reveal` audit entry, and decrypts using AES-256-GCM.
 */
export async function revealCredentialField(
  clientId: string,
  field: string
): Promise<RevealCredentialResponse> {
  try {
    const headers = await getAuthHeader();
    const res = await fetch('/api/credentials/reveal', {
      method: 'POST',
      headers,
      body: JSON.stringify({ clientId, field }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data?.error || 'request_failed',
        message: data?.message,
      };
    }
    return { ok: true, status: res.status, value: data?.value ?? '' };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'network_error',
    };
  }
}

export interface EncryptCredentialsResponse {
  ok: boolean;
  status: number;
  credentials?: ClientCredentials;
  error?: string;
  message?: string;
}

/**
 * Sends updated credentials to POST /api/credentials/encrypt.
 * The server encrypts all new/changed passwords with AES-256-GCM, updates Firestore
 * via Admin SDK (browser writes to `credentials` are blocked by firestore.rules),
 * writes audit log entries, and returns the stored ciphertext structure.
 */
export async function encryptAndSaveCredentials(
  clientId: string,
  credentials: ClientCredentials
): Promise<EncryptCredentialsResponse> {
  try {
    const headers = await getAuthHeader();
    const res = await fetch('/api/credentials/encrypt', {
      method: 'POST',
      headers,
      body: JSON.stringify({ clientId, credentials }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data?.error || 'request_failed',
        message: data?.message,
      };
    }
    return { ok: true, status: res.status, credentials: data?.credentials };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'network_error',
    };
  }
}

export interface BackfillAssignedUsersResponse {
  ok: boolean;
  status: number;
  scanned?: number;
  updated?: number;
  unchanged?: number;
  source?: 'server_admin_sdk' | 'client_admin_fallback';
  error?: string;
  message?: string;
}

export interface BackfillAssignedUsersOptions {
  expectedClientCount?: number;
}

async function runClientAdminBackfill(): Promise<BackfillAssignedUsersResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {
      ok: false,
      status: 401,
      error: 'not_authenticated',
      message: 'يرجى تسجيل الدخول كمدير نظام لتشغيل مزامنة العملاء.',
    };
  }

  try {
    const clientsCol = collection(db, 'clients');
    let snap;
    try {
      snap = await getDocsFromServer(clientsCol);
    } catch {
      snap = await getDocs(clientsCol);
    }

    let scanned = 0;
    let updated = 0;
    let unchanged = 0;

    const BATCH_LIMIT = 400;
    let batch = writeBatch(db);
    let ops = 0;

    for (const docSnap of snap.docs) {
      scanned++;
      const raw = docSnap.data() || {};
      const nextAssignedUserIds = computeAssignedUserIds({
        createdBy: raw.createdBy,
        departmentAssignments: raw.departmentAssignments,
      });

      if (areAssignedUserIdsEqual(raw.assignedUserIds, nextAssignedUserIds)) {
        unchanged++;
        continue;
      }

      // Update ONLY `assignedUserIds` — never touch any other field.
      batch.update(docSnap.ref, { assignedUserIds: nextAssignedUserIds });
      ops++;
      updated++;
      if (ops >= BATCH_LIMIT) {
        await batch.commit();
        batch = writeBatch(db);
        ops = 0;
      }
    }
    if (ops > 0) {
      await batch.commit();
    }

    // Write one audit log entry compatible with both current and updated firestore.rules
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorEmail: currentUser.email || '',
      actorRole: 'admin',
      action: 'client_department_assignment',
      clientId: 'system',
      clientName: 'تحديث فهرس صلاحيات العملاء (assignedUserIds)',
      field: `backfill_assigned_users;scanned:${scanned};updated:${updated};unchanged:${unchanged}`,
      department: 'إدارة النظام',
    });

    return {
      ok: true,
      status: 200,
      scanned,
      updated,
      unchanged,
      source: 'client_admin_fallback',
    };
  } catch (err: any) {
    console.error('Client-side admin backfill failed:', err);
    return {
      ok: false,
      status: 500,
      error: err?.code || err?.message || 'client_backfill_failed',
      message:
        'تعذّر قراءة أو تحديث العملاء من قاعدة البيانات بجلسة الأدمن. تأكد من صلاحيات الحساب والاتصال بالإنترنت.',
    };
  }
}

/**
 * Triggers the Admin-only server endpoint `POST /api/admin/backfill-assigned-users`
 * to recompute `assignedUserIds` across all client documents idempotently.
 *
 * If the server path fails (e.g., Admin SDK lacks IAM on Starter Tier, returns non-JSON,
 * targets a different database, or scans 0 clients while the signed-in admin can read
 * real clients), falls back to the client-side admin backfill that updates ONLY
 * `assignedUserIds` on every client the admin can read and writes one `auditLogs` entry.
 */
export async function backfillAssignedUserIds(
  options: BackfillAssignedUsersOptions = {}
): Promise<BackfillAssignedUsersResponse> {
  const expectedClientCount =
    typeof options.expectedClientCount === 'number' &&
    Number.isFinite(options.expectedClientCount)
      ? Math.max(0, Math.floor(options.expectedClientCount))
      : 0;

  let shouldFallback = false;

  try {
    const headers = await getAuthHeader();
    const res = await fetch('/api/admin/backfill-assigned-users', {
      method: 'POST',
      headers,
      body: JSON.stringify({ expectedClientCount }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    const data = isJson ? await res.json().catch(() => null) : null;

    const evaluation = evaluateServerBackfillResponse({
      ok: res.ok,
      status: res.status,
      isJson: isJson && data !== null,
      data,
      expectedProjectId: ACTIVE_FIREBASE_PROJECT_ID,
      expectedDatabaseId: ACTIVE_FIRESTORE_DATABASE_ID,
      expectedClientCount,
    });

    if (evaluation.decision === 'accept_server') {
      return {
        ok: true,
        status: res.status,
        scanned: evaluation.scanned,
        updated: evaluation.updated,
        unchanged: evaluation.unchanged,
        source: 'server_admin_sdk',
      };
    }

    if (evaluation.decision === 'reject_auth') {
      return {
        ok: false,
        status: res.status,
        error: evaluation.error,
        message: evaluation.message || 'غير مصرح لك بتنفيذ هذه العملية.',
      };
    }

    shouldFallback = true;
  } catch (err: any) {
    if (err?.message === 'not_authenticated') {
      return {
        ok: false,
        status: 401,
        error: 'not_authenticated',
        message: 'يرجى تسجيل الدخول كمدير نظام أولاً.',
      };
    }
    shouldFallback = true;
  }

  if (shouldFallback) {
    return runClientAdminBackfill();
  }

  return {
    ok: false,
    status: 500,
    error: 'backfill_failed',
    message: 'تعذّر إكمال مزامنة assignedUserIds.',
  };
}

export function getCredentialErrorArabicMessage(error?: string, status?: number): string {
  return getArabicErrorMessage(null, { code: error, status, context: 'credential' });
}
