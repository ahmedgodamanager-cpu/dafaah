import { ClientDepartmentAssignments } from '../types';

export interface AssignedUsersSource {
  createdBy?: unknown;
  departmentAssignments?: ClientDepartmentAssignments | Record<string, unknown> | null;
}

/**
 * Single source of truth for the denormalized `assignedUserIds` array stored on every
 * `clients/{clientId}` document.
 *
 * Includes every unique non-empty trimmed UID found across all entries of
 * `departmentAssignments` plus `createdBy`, returned in deterministic sorted order
 * so Firestore rules (`request.auth.uid in resource.data.get('assignedUserIds', [])`)
 * and idempotent backfills stay strictly in sync.
 */
export function computeAssignedUserIds(
  source: AssignedUsersSource | null | undefined
): string[] {
  if (!source || typeof source !== 'object') return [];

  const unique = new Set<string>();

  if (typeof source.createdBy === 'string') {
    const trimmedCreator = source.createdBy.trim();
    if (trimmedCreator) {
      unique.add(trimmedCreator);
    }
  }

  const deptAssignments = source.departmentAssignments;
  if (deptAssignments && typeof deptAssignments === 'object' && !Array.isArray(deptAssignments)) {
    for (const rawUid of Object.values(deptAssignments)) {
      if (typeof rawUid === 'string') {
        const trimmedUid = rawUid.trim();
        if (trimmedUid) {
          unique.add(trimmedUid);
        }
      }
    }
  }

  return Array.from(unique).sort();
}

/**
 * Compares a stored `assignedUserIds` field against a newly computed canonical array.
 * Returns `true` only when the stored value is already an array with the exact same
 * elements in the exact same order (ensuring idempotent backfills).
 */
export function areAssignedUserIdsEqual(
  existing: unknown,
  computed: readonly string[]
): boolean {
  if (!Array.isArray(existing)) return false;
  if (existing.length !== computed.length) return false;
  for (let i = 0; i < computed.length; i++) {
    if (existing[i] !== computed[i]) return false;
  }
  return true;
}

export interface ServerBackfillEvaluationInput {
  ok: boolean;
  status: number;
  isJson: boolean;
  data: any;
  expectedProjectId: string;
  expectedDatabaseId: string;
  expectedClientCount?: number;
}

export type ServerBackfillDecision =
  | {
      decision: 'accept_server';
      scanned: number;
      updated: number;
      unchanged: number;
    }
  | {
      decision: 'reject_auth';
      error: string;
      message?: string;
    }
  | {
      decision: 'fallback_client';
      reason: string;
    };

/**
 * Validates the server response from `POST /api/admin/backfill-assigned-users`.
 * Prevents silent false-positive `0 / 0 / 0` results when:
 *  - a proxy or SPA fallback serves HTTP 200 HTML instead of JSON,
 *  - the server targeted a different projectId or firestoreDatabaseId,
 *  - the server failed (503 / 500 / 404 / etc.), or
 *  - the server scanned 0 clients (always verified against the admin's real Firestore session).
 * Auth denials (401/403) are never bypassed.
 */
export function evaluateServerBackfillResponse(
  input: ServerBackfillEvaluationInput
): ServerBackfillDecision {
  const { ok, status, isJson, data, expectedProjectId, expectedDatabaseId } = input;

  if (status === 401 || status === 403) {
    return {
      decision: 'reject_auth',
      error: (isJson && typeof data?.error === 'string' && data.error) || 'unauthorized',
      message: isJson && typeof data?.message === 'string' ? data.message : undefined,
    };
  }

  if (!ok) {
    return {
      decision: 'fallback_client',
      reason: (isJson && typeof data?.error === 'string' && data.error) || `http_${status}`,
    };
  }

  if (!isJson || !data || data.ok !== true) {
    return { decision: 'fallback_client', reason: 'invalid_json_payload' };
  }

  const scanned = data.scanned;
  const updated = data.updated;
  const unchanged = data.unchanged;
  if (
    typeof scanned !== 'number' ||
    !Number.isFinite(scanned) ||
    typeof updated !== 'number' ||
    !Number.isFinite(updated) ||
    typeof unchanged !== 'number' ||
    !Number.isFinite(unchanged)
  ) {
    return { decision: 'fallback_client', reason: 'missing_numeric_counts' };
  }

  if (
    (expectedProjectId && data.projectId !== expectedProjectId) ||
    (expectedDatabaseId && data.databaseId !== expectedDatabaseId)
  ) {
    return { decision: 'fallback_client', reason: 'firebase_target_mismatch' };
  }

  if (scanned === 0) {
    return { decision: 'fallback_client', reason: 'server_scanned_zero' };
  }

  return {
    decision: 'accept_server',
    scanned,
    updated,
    unchanged,
  };
}

