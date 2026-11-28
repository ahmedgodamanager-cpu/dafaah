import { describe, it, expect } from 'vitest';
import {
  buildPortalSnapshot,
  getClientDriveUrl,
  portalDocToClient,
  resolvePortalClientScope,
  sanitizeClientForPortal,
  sanitizeSafeExternalUrl,
} from '../src/utils/portalUtils';
import { buildStagingSeedDataset } from '../src/utils/stagingSeedData';
import { ENCRYPTED_PREFIX } from '../src/utils/credentialsCrypto';
import type { Client } from '../src/types';

function createCredentialLadenClient(base: Client): Client {
  return {
    ...base,
    clientNumber: '+966500001122',
    notes: 'ملاحظة داخلية سرية لا تظهر للعميل',
    miniBrief: 'بريف مبيعات داخلي',
    driveUrl: 'https://drive.google.com/drive/folders/abc123XYZ',
    credentials: {
      gmailEmail: 'secret-gmail@example.test',
      gmailPassword: `${ENCRYPTED_PREFIX}GMAIL_CIPHER_1234567890`,
      sallaAccounts: [
        {
          id: 'salla_secret_1',
          storeName: 'متجر سري',
          authMethod: 'api_token',
          mainEmailOrPhone: 'owner@example.test',
          mainPassword: `${ENCRYPTED_PREFIX}SALLA_MAIN_CIPHER_1234567890`,
          apiToken: `${ENCRYPTED_PREFIX}SALLA_TOKEN_CIPHER_9876543210`,
          apiTokenLastChangedAt: '2026-11-20',
          apiTokenExpiresAt: '2027-05-20',
          accessEmails: [
            {
              id: 'acc_1',
              email: 'media@example.test',
              password: 'LEGACY_PLAIN_ACCESS_PASSWORD',
              department: 'ميديا باينج',
            },
          ],
        },
      ],
      socialAccounts: [
        {
          id: 'soc_1',
          platform: 'إنستجرام',
          username: '@secret_insta',
          password: `${ENCRYPTED_PREFIX}INSTA_CIPHER_1234567890`,
        },
      ],
      adAccessAccounts: [
        {
          id: 'ad_1',
          platform: 'Snapchat Ads',
          email: 'ads@example.test',
        },
      ],
      wordpressSites: [
        {
          id: 'wp_1',
          siteUrl: 'https://example.test',
          adminUrl: 'https://example.test/wp-admin',
          username: 'wpadmin',
          password: `${ENCRYPTED_PREFIX}WP_CIPHER_1234567890`,
        },
      ],
    },
  };
}

describe('Phase 6 — Client Portal Scoping, Zero-Credential Guarantee & Drive Link', () => {
  const staging = buildStagingSeedDataset();
  const alphaClient = staging.clients.find((c) => c.code === 'STG-01')!;
  const betaClient = staging.clients.find((c) => c.code === 'STG-02')!;

  it('builds a portal snapshot containing ONLY public client info & own tasks, zero credentials or secrets', () => {
    const richAlpha = createCredentialLadenClient(alphaClient);
    const snapshot = buildPortalSnapshot(richAlpha);
    const serialized = JSON.stringify(snapshot);

    // Own client & tasks are present
    expect(snapshot.clientName).toBe(alphaClient.clientName);
    expect(snapshot.tasks.length).toBe(alphaClient.tasks.length);
    expect(snapshot.driveUrl).toBe('https://drive.google.com/drive/folders/abc123XYZ');

    // Other staging client's data is never present
    expect(serialized).not.toContain(betaClient.clientName);
    expect(serialized).not.toContain(betaClient.code);

    // Zero credential keys, plaintexts, ciphertexts, API tokens, or internal metadata
    expect((snapshot as unknown as Record<string, unknown>).credentials).toBeUndefined();
    expect((snapshot as unknown as Record<string, unknown>).clientNumber).toBeUndefined();
    expect((snapshot as unknown as Record<string, unknown>).notes).toBeUndefined();
    expect(serialized).not.toContain('enc:v1:');
    expect(serialized).not.toContain('GMAIL_CIPHER');
    expect(serialized).not.toContain('SALLA_MAIN_CIPHER');
    expect(serialized).not.toContain('SALLA_TOKEN_CIPHER');
    expect(serialized).not.toContain('LEGACY_PLAIN_ACCESS_PASSWORD');
    expect(serialized).not.toContain('INSTA_CIPHER');
    expect(serialized).not.toContain('WP_CIPHER');
    expect(serialized).not.toContain('secret-gmail@example.test');
    expect(serialized).not.toContain('sallaAccounts');
    expect(serialized).not.toContain('apiToken');
    expect(serialized).not.toContain('+966500001122');
    expect(serialized).not.toContain('ملاحظة داخلية سرية');
  });

  it('sanitizes any raw Client via sanitizeClientForPortal and strips all credentials/secrets/internal fields', () => {
    const richAlpha = createCredentialLadenClient(alphaClient);
    const sanitized = sanitizeClientForPortal(richAlpha)!;
    const serialized = JSON.stringify(sanitized);

    expect(sanitized.id).toBe(''); // hidden from external visitors by default
    expect(sanitized.clientName).toBe(alphaClient.clientName);
    expect(sanitized.tasks.length).toBe(alphaClient.tasks.length);
    expect(sanitized.credentials).toBeUndefined();
    expect(sanitized.clientNumber).toBe('');
    expect(sanitized.notes).toBeUndefined();
    expect(sanitized.driveUrl).toBe('https://drive.google.com/drive/folders/abc123XYZ');

    expect(serialized).not.toContain('enc:v1:');
    expect(serialized).not.toContain('SALLA_TOKEN_CIPHER');
    expect(serialized).not.toContain('LEGACY_PLAIN_ACCESS_PASSWORD');
    expect(serialized).not.toContain('secret-gmail@example.test');

    // When staff previews a client, preserveIdForStaffShare keeps id only for copying the share link
    const staffPreview = sanitizeClientForPortal(richAlpha, { preserveIdForStaffShare: true })!;
    expect(staffPreview.id).toBe(alphaClient.id);
    expect(staffPreview.credentials).toBeUndefined();
  });

  it('enforces single-client scoping in resolvePortalClientScope (never exposes other clients or soft-deleted clients)', () => {
    const richAlpha = createCredentialLadenClient(alphaClient);
    const richBeta = createCredentialLadenClient(betaClient);
    const deletedAlpha: Client = { ...richAlpha, isDeleted: true };

    // Valid client match returns ONLY alpha, sanitized
    const resolved = resolvePortalClientScope([richAlpha, richBeta], {
      clientId: richAlpha.id,
      expectedClientId: richAlpha.id,
    });
    expect(resolved).not.toBeNull();
    expect(resolved!.clientName).toBe(richAlpha.clientName);
    expect(resolved!.credentials).toBeUndefined();
    expect(JSON.stringify(resolved)).not.toContain(richBeta.clientName);

    // Mismatched expectedClientId (client_portal user trying to open beta's id) is rejected
    const crossClientAttempt = resolvePortalClientScope([richAlpha, richBeta], {
      clientId: richBeta.id,
      expectedClientId: richAlpha.id,
    });
    expect(crossClientAttempt).toBeNull();

    // Soft-deleted client is rejected
    const deletedAttempt = resolvePortalClientScope([deletedAlpha, richBeta], {
      clientId: deletedAlpha.id,
    });
    expect(deletedAttempt).toBeNull();

    // Unknown token returns null
    const unknownAttempt = resolvePortalClientScope([richAlpha, richBeta], {
      portalToken: 'nonexistent-portal-token',
    });
    expect(unknownAttempt).toBeNull();
  });

  it('round-trips PortalDoc through portalDocToClient without credentials and preserves driveUrl only when valid', () => {
    const withDrive = createCredentialLadenClient(alphaClient);
    const docWithDrive = buildPortalSnapshot(withDrive);
    const hydratedWithDrive = portalDocToClient('tok_alpha', docWithDrive);
    expect(hydratedWithDrive.driveUrl).toBe('https://drive.google.com/drive/folders/abc123XYZ');
    expect(getClientDriveUrl(hydratedWithDrive)).toBe('https://drive.google.com/drive/folders/abc123XYZ');
    expect(hydratedWithDrive.credentials).toBeUndefined();

    // Empty driveUrl renders nothing (omitted from snapshot and returns '')
    const withoutDrive: Client = { ...alphaClient, driveUrl: '', driveFolderUrl: '' };
    const docWithoutDrive = buildPortalSnapshot(withoutDrive);
    expect(docWithoutDrive.driveUrl).toBeUndefined();
    const hydratedWithoutDrive = portalDocToClient('tok_empty', docWithoutDrive);
    expect(getClientDriveUrl(hydratedWithoutDrive)).toBe('');
  });

  it('validates Drive URLs strictly: accepts https://, rejects empty/whitespace/javascript:/http: URLs', () => {
    expect(sanitizeSafeExternalUrl('https://drive.google.com/drive/folders/1AbCdEfGh')).toBe(
      'https://drive.google.com/drive/folders/1AbCdEfGh'
    );
    expect(sanitizeSafeExternalUrl('  https://drive.google.com/file/d/123/view  ')).toBe(
      'https://drive.google.com/file/d/123/view'
    );
    expect(sanitizeSafeExternalUrl('')).toBe('');
    expect(sanitizeSafeExternalUrl('   ')).toBe('');
    expect(sanitizeSafeExternalUrl(undefined)).toBe('');
    expect(sanitizeSafeExternalUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(sanitizeSafeExternalUrl('http://insecure.example.com/drive')).toBe('');
    expect(sanitizeSafeExternalUrl('not a url')).toBe('');

    // Prefers driveUrl over legacy driveFolderUrl, falls back cleanly when driveUrl is empty
    expect(
      getClientDriveUrl({
        driveUrl: 'https://drive.google.com/drive/folders/new',
        driveFolderUrl: 'https://drive.google.com/drive/folders/old',
      })
    ).toBe('https://drive.google.com/drive/folders/new');

    expect(
      getClientDriveUrl({
        driveUrl: '',
        driveFolderUrl: 'https://drive.google.com/drive/folders/legacy',
      })
    ).toBe('https://drive.google.com/drive/folders/legacy');

    // Client with no Drive link (such as Abdullah cli-1794406164146 before Ahmed fills it) returns ''
    expect(getClientDriveUrl({ driveUrl: '', driveFolderUrl: '' })).toBe('');
    expect(getClientDriveUrl({})).toBe('');
  });
});
