import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Firestore database environment selection & safety guards (Phase 5).
 *
 * - Default database is ALWAYS the production database ID from `firebase-applet-config.json`
 *   (`ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e`).
 * - Set `VITE_FIRESTORE_DATABASE_ID=staging` (and `FIRESTORE_DATABASE_ID=staging` for server.ts)
 *   to point the preview at the isolated `staging` Firestore database.
 * - Staging seed helpers call `assertStagingDatabaseActive()` and refuse to run against
 *   production under any circumstances.
 */

export const PRODUCTION_DATABASE_ID =
  firebaseConfig.firestoreDatabaseId ||
  'ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e';

export const STAGING_DATABASE_ID = 'staging';

/**
 * Resolves the Firestore database ID from an explicit env override, falling back
 * to the configured production database ID when unset or blank.
 */
export function resolveFirestoreDatabaseId(
  envDatabaseId?: string | null,
  fallbackDatabaseId: string = PRODUCTION_DATABASE_ID
): string {
  const override = typeof envDatabaseId === 'string' ? envDatabaseId.trim() : '';
  if (override.length > 0) {
    return override;
  }
  return fallbackDatabaseId || PRODUCTION_DATABASE_ID;
}

/**
 * Returns true ONLY when the active Firestore database ID is a staging database
 * (`staging` or `staging-*`), and strictly false for production or `(default)`.
 */
export function isStagingDatabaseId(databaseId?: string | null): boolean {
  if (typeof databaseId !== 'string') return false;
  const normalized = databaseId.trim().toLowerCase();
  if (!normalized || normalized === PRODUCTION_DATABASE_ID.toLowerCase()) {
    return false;
  }
  return normalized === STAGING_DATABASE_ID || normalized.startsWith('staging-');
}

/**
 * Hard safety barrier preventing any staging seed operation from ever running
 * against the production database.
 */
export function assertStagingDatabaseActive(databaseId?: string | null): void {
  if (!isStagingDatabaseId(databaseId)) {
    throw new Error(
      `STAGING_GUARD_BLOCKED: Refusing to seed non-staging database "${databaseId || '(empty)'}". Set VITE_FIRESTORE_DATABASE_ID=staging first.`
    );
  }
}
