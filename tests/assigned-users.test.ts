import { describe, expect, it } from 'vitest';
import {
  areAssignedUserIdsEqual,
  computeAssignedUserIds,
  evaluateServerBackfillResponse,
} from '../src/utils/assignedUsers';

describe('computeAssignedUserIds', () => {
  it('returns an empty array when source is null, undefined, or empty', () => {
    expect(computeAssignedUserIds(null)).toEqual([]);
    expect(computeAssignedUserIds(undefined)).toEqual([]);
    expect(computeAssignedUserIds({})).toEqual([]);
    expect(computeAssignedUserIds({ createdBy: '', departmentAssignments: {} })).toEqual([]);
    expect(computeAssignedUserIds({ createdBy: '   ', departmentAssignments: null })).toEqual([]);
  });

  it('collects createdBy and all departmentAssignments values, deduplicated and sorted', () => {
    const result = computeAssignedUserIds({
      createdBy: 'uid-creator',
      departmentAssignments: {
        account_manager: 'uid-am',
        social_media: 'uid-social',
        seo: 'uid-seo',
        media_buying: 'uid-media',
      },
    });

    expect(result).toEqual([
      'uid-am',
      'uid-creator',
      'uid-media',
      'uid-seo',
      'uid-social',
    ]);
  });

  it('deduplicates when the same uid appears in createdBy and multiple departments', () => {
    const result = computeAssignedUserIds({
      createdBy: 'uid-1',
      departmentAssignments: {
        account_manager: 'uid-1',
        social_media: 'uid-2',
        seo: 'uid-1',
        media_buying: 'uid-2',
      },
    });

    expect(result).toEqual(['uid-1', 'uid-2']);
  });

  it('trims whitespace and ignores empty, null, undefined, or non-string entries', () => {
    const result = computeAssignedUserIds({
      createdBy: '  uid-creator  ',
      departmentAssignments: {
        account_manager: '  uid-am ',
        social_media: '   ',
        seo: null,
        media_buying: undefined,
      },
    });

    expect(result).toEqual(['uid-am', 'uid-creator']);
  });

  it('handles any additional department keys in departmentAssignments', () => {
    const result = computeAssignedUserIds({
      createdBy: 'uid-owner',
      departmentAssignments: {
        social_media: 'uid-sm',
        custom_dept: 'uid-custom',
      } as Record<string, string>,
    });

    expect(result).toEqual(['uid-custom', 'uid-owner', 'uid-sm']);
  });

  it('works when createdBy is missing and only departmentAssignments are populated', () => {
    const result = computeAssignedUserIds({
      departmentAssignments: {
        social_media: 'uid-mariam',
      },
    });

    expect(result).toEqual(['uid-mariam']);
  });

  it('removes a user once they are unassigned from departmentAssignments', () => {
    const before = computeAssignedUserIds({
      createdBy: 'uid-am',
      departmentAssignments: {
        account_manager: 'uid-am',
        social_media: 'uid-mariam',
      },
    });
    expect(before).toEqual(['uid-am', 'uid-mariam']);

    const after = computeAssignedUserIds({
      createdBy: 'uid-am',
      departmentAssignments: {
        account_manager: 'uid-am',
        social_media: null,
      },
    });
    expect(after).toEqual(['uid-am']);
  });
});

describe('areAssignedUserIdsEqual', () => {
  it('returns true for identical canonical arrays', () => {
    expect(areAssignedUserIdsEqual(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(areAssignedUserIdsEqual([], [])).toBe(true);
  });

  it('returns false for missing, non-array, reordered, or differing values', () => {
    expect(areAssignedUserIdsEqual(undefined, [])).toBe(false);
    expect(areAssignedUserIdsEqual(null, [])).toBe(false);
    expect(areAssignedUserIdsEqual(['b', 'a'], ['a', 'b'])).toBe(false);
    expect(areAssignedUserIdsEqual(['a'], ['a', 'b'])).toBe(false);
    expect(areAssignedUserIdsEqual(['a', 'c'], ['a', 'b'])).toBe(false);
  });
});

describe('evaluateServerBackfillResponse', () => {
  const TARGET_PROJECT = 'sunlit-destiny-mds98';
  const TARGET_DB = 'ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e';

  it('accepts a valid JSON server response matching projectId and databaseId with scanned > 0', () => {
    const res = evaluateServerBackfillResponse({
      ok: true,
      status: 200,
      isJson: true,
      data: {
        ok: true,
        scanned: 2,
        updated: 2,
        unchanged: 0,
        projectId: TARGET_PROJECT,
        databaseId: TARGET_DB,
      },
      expectedProjectId: TARGET_PROJECT,
      expectedDatabaseId: TARGET_DB,
      expectedClientCount: 2,
    });
    expect(res).toEqual({
      decision: 'accept_server',
      scanned: 2,
      updated: 2,
      unchanged: 0,
    });
  });

  it('falls back to client backfill when a 200 response is non-JSON HTML (SPA/proxy fallback)', () => {
    const res = evaluateServerBackfillResponse({
      ok: true,
      status: 200,
      isJson: false,
      data: null,
      expectedProjectId: TARGET_PROJECT,
      expectedDatabaseId: TARGET_DB,
      expectedClientCount: 2,
    });
    expect(res).toEqual({
      decision: 'fallback_client',
      reason: 'invalid_json_payload',
    });
  });

  it('falls back to client backfill when server returns 0 scanned clients', () => {
    const res = evaluateServerBackfillResponse({
      ok: true,
      status: 200,
      isJson: true,
      data: {
        ok: true,
        scanned: 0,
        updated: 0,
        unchanged: 0,
        projectId: TARGET_PROJECT,
        databaseId: TARGET_DB,
      },
      expectedProjectId: TARGET_PROJECT,
      expectedDatabaseId: TARGET_DB,
      expectedClientCount: 2,
    });
    expect(res).toEqual({
      decision: 'fallback_client',
      reason: 'server_scanned_zero',
    });
  });

  it('falls back to client backfill when server targets wrong databaseId or projectId', () => {
    const res = evaluateServerBackfillResponse({
      ok: true,
      status: 200,
      isJson: true,
      data: {
        ok: true,
        scanned: 2,
        updated: 0,
        unchanged: 2,
        projectId: TARGET_PROJECT,
        databaseId: '(default)',
      },
      expectedProjectId: TARGET_PROJECT,
      expectedDatabaseId: TARGET_DB,
    });
    expect(res).toEqual({
      decision: 'fallback_client',
      reason: 'firebase_target_mismatch',
    });
  });

  it('falls back to client backfill on 503 or 500 server failures', () => {
    expect(
      evaluateServerBackfillResponse({
        ok: false,
        status: 503,
        isJson: true,
        data: { error: 'admin_firestore_unavailable' },
        expectedProjectId: TARGET_PROJECT,
        expectedDatabaseId: TARGET_DB,
      })
    ).toEqual({
      decision: 'fallback_client',
      reason: 'admin_firestore_unavailable',
    });

    expect(
      evaluateServerBackfillResponse({
        ok: false,
        status: 500,
        isJson: true,
        data: { error: 'backfill_failed' },
        expectedProjectId: TARGET_PROJECT,
        expectedDatabaseId: TARGET_DB,
      })
    ).toEqual({
      decision: 'fallback_client',
      reason: 'backfill_failed',
    });
  });

  it('never bypasses 401/403 authentication or authorization denials', () => {
    expect(
      evaluateServerBackfillResponse({
        ok: false,
        status: 403,
        isJson: true,
        data: { error: 'admin_only' },
        expectedProjectId: TARGET_PROJECT,
        expectedDatabaseId: TARGET_DB,
      })
    ).toEqual({
      decision: 'reject_auth',
      error: 'admin_only',
      message: undefined,
    });
  });
});

