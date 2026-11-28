import { describe, it, expect } from 'vitest';
import {
  assertStagingDatabaseActive,
  isStagingDatabaseId,
  PRODUCTION_DATABASE_ID,
  resolveFirestoreDatabaseId,
  STAGING_DATABASE_ID,
} from '../src/utils/stagingConfig';
import { buildStagingSeedDataset } from '../src/utils/stagingSeedData';

describe('Phase 5 — Staging Environment Config & Fictional Seed Safety', () => {
  it('defaults to the production Firestore database ID when env override is unset', () => {
    expect(PRODUCTION_DATABASE_ID).toBe('ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e');
    expect(resolveFirestoreDatabaseId(undefined)).toBe(PRODUCTION_DATABASE_ID);
    expect(resolveFirestoreDatabaseId('')).toBe(PRODUCTION_DATABASE_ID);
    expect(resolveFirestoreDatabaseId('   ')).toBe(PRODUCTION_DATABASE_ID);
    expect(isStagingDatabaseId(PRODUCTION_DATABASE_ID)).toBe(false);
    expect(isStagingDatabaseId('(default)')).toBe(false);
  });

  it('activates staging mode ONLY when database ID is staging', () => {
    expect(resolveFirestoreDatabaseId('staging')).toBe(STAGING_DATABASE_ID);
    expect(isStagingDatabaseId('staging')).toBe(true);
    expect(isStagingDatabaseId('staging-qa')).toBe(true);

    expect(() => assertStagingDatabaseActive('staging')).not.toThrow();
    expect(() => assertStagingDatabaseActive(PRODUCTION_DATABASE_ID)).toThrow(/STAGING_GUARD_BLOCKED/);
    expect(() => assertStagingDatabaseActive('(default)')).toThrow(/STAGING_GUARD_BLOCKED/);
    expect(() => assertStagingDatabaseActive('')).toThrow(/STAGING_GUARD_BLOCKED/);
  });

  it('generates strictly fictional staging seed data with zero live client names or real secrets', () => {
    const dataset = buildStagingSeedDataset('2026-11-20');

    expect(dataset.meta.environment).toBe('staging');
    expect(dataset.meta.fictionalDataOnly).toBe(true);
    expect(dataset.clients).toHaveLength(2);
    expect(dataset.users).toHaveLength(2);
    expect(dataset.users.map((u) => u.role).sort()).toEqual(['admin', 'employee']);

    const categories = new Set(dataset.clients.flatMap((c) => c.tasks.map((t) => t.category)));
    expect(categories.has('account_management')).toBe(true);
    expect(categories.has('seo')).toBe(true);
    expect(categories.has('media_buying')).toBe(true);
    expect(categories.has('social_media')).toBe(true);

    const serialized = JSON.stringify(dataset);
    // Must NEVER reference any real live client, real owner email, real AM handle, or ciphertext
    expect(serialized).not.toMatch(/Soomi Land/i);
    expect(serialized).not.toMatch(/ahmedgoda\.manager@gmail\.com/i);
    expect(serialized).not.toMatch(/Ikonaccountmanager1/i);
    expect(serialized).not.toMatch(/enc:v1:/);
    // Clearly fake test placeholder passwords only
    expect(serialized).toContain('test-only-not-a-real-password');
    expect(serialized).toContain('@example.test');
  });
});
