import { describe, it, expect } from 'vitest';
import {
  canAccessCredentialDepartment,
  ENCRYPTED_PREFIX,
  getDefaultDepartmentForSection,
  getExpiryStatus,
  getSallaAuthMethod,
  isEncrypted,
  isLegacyPlaintext,
  maskSecret,
  UNCHANGED_PASSWORD_SENTINEL,
} from '../src/utils/credentialsCrypto';
import {
  buildClientsCsv,
  buildExportJsonPayload,
  sanitizeClientForBrowserBackup,
  stripSecretsDeep,
  type ExportScopeOptions,
} from '../src/utils/exportSanitizer';
import type { Client, SallaStoreAccount } from '../src/types';

function makeClientWithSallaToken(overrides?: Partial<SallaStoreAccount>): Client {
  return {
    id: 'cli_salla_token_test',
    code: 'STG-TOK-1',
    clientName: 'عميل سلة تجريبي',
    companyName: 'رمّاح - Ramah',
    groupName: 'جروب اختباري',
    contract: 'فل باكدج',
    caseStatus: 'نشط',
    durationMonths: 3,
    clientNumber: '+966500000001',
    startDate: '2026-11-01',
    endDate: '2027-02-01',
    createdAt: '2026-11-01T00:00:00.000Z',
    tasks: [],
    credentials: {
      sallaAccounts: [
        {
          id: 'salla_tok_1',
          storeName: 'متجر الرمز التجريبي',
          storeUrl: 'https://salla.sa/demo-token-store',
          authMethod: 'api_token',
          department: 'أكونت مانجمنت',
          mainEmailOrPhone: 'store@example.test',
          mainPassword: `${ENCRYPTED_PREFIX}MAIN_PASS_CIPHER_ABCDEF123456`,
          apiToken: `${ENCRYPTED_PREFIX}SALLA_API_TOKEN_CIPHER_XYZ987654321`,
          apiTokenLastChangedAt: '2026-11-20',
          apiTokenExpiresAt: '2026-12-10',
          accessEmails: [
            {
              id: 'acc_media_1',
              email: 'media@example.test',
              password: `${ENCRYPTED_PREFIX}ACCESS_CIPHER_1122334455`,
              department: 'ميديا باينج',
            },
          ],
          ...overrides,
        },
      ],
    },
  };
}

describe('Phase 6 — Salla API Token Support (Storage, Scoping, Lifecycle, Sanitization)', () => {
  it('defaults authMethod to password when omitted and recognizes api_token cleanly', () => {
    expect(getSallaAuthMethod({})).toBe('password');
    expect(getSallaAuthMethod({ authMethod: 'password' })).toBe('password');
    expect(getSallaAuthMethod({ authMethod: 'api_token' })).toBe('api_token');
    expect(getSallaAuthMethod(undefined)).toBe('password');
  });

  it('classifies encrypted vs plaintext Salla API tokens and masks them identically to passwords', () => {
    const encryptedToken = `${ENCRYPTED_PREFIX}SALLA_API_TOKEN_CIPHER_XYZ987654321`;
    const plainToken = 'salla_live_token_should_never_be_stored_plain';

    expect(isEncrypted(encryptedToken)).toBe(true);
    expect(isLegacyPlaintext(encryptedToken)).toBe(false);

    expect(isEncrypted(plainToken)).toBe(false);
    expect(isLegacyPlaintext(plainToken)).toBe(true);
    expect(isLegacyPlaintext(UNCHANGED_PASSWORD_SENTINEL)).toBe(false);

    expect(maskSecret(encryptedToken)).toBe('••••••••••••');
    expect(maskSecret(plainToken)).toBe('••••••••••••');
    expect(maskSecret('')).toBe('');
  });

  it('enforces Phase 1 department scoping and lifecycle expiry on Salla API tokens', () => {
    expect(getDefaultDepartmentForSection('salla_api_token')).toBe('أكونت مانجمنت');

    // Admin and Account Manager can access Salla store API token (default dept: أكونت مانجمنت)
    expect(canAccessCredentialDepartment('admin', [], 'أكونت مانجمنت')).toBe(true);
    expect(canAccessCredentialDepartment('account_manager', [], 'أكونت مانجمنت')).toBe(true);

    // Employee in SEO or Media Buying cannot access an Account Management Salla API token
    expect(canAccessCredentialDepartment('employee', ['سيو'], 'أكونت مانجمنت')).toBe(false);
    expect(canAccessCredentialDepartment('employee', ['ميديا باينج'], 'أكونت مانجمنت')).toBe(false);
    expect(canAccessCredentialDepartment('client_portal', [], 'أكونت مانجمنت')).toBe(false);

    // Lifecycle expiry check on apiTokenExpiresAt
    const now = new Date('2026-11-20T00:00:00.000Z');
    expect(getExpiryStatus('2026-11-10', now)).toBe('expired');
    expect(getExpiryStatus('2026-12-10', now)).toBe('expiring_soon');
    expect(getExpiryStatus('2027-06-01', now)).toBe('ok');
  });

  it('strips Salla apiToken (both encrypted and plaintext) from CSV, JSON, deep sanitizer, and browser backups', () => {
    const encryptedClient = makeClientWithSallaToken();
    const plaintextClient = makeClientWithSallaToken({
      id: 'salla_tok_plain',
      apiToken: 'PLAIN_SALLA_BEARER_TOKEN_SECRET_999',
    });

    const adminExportOptions: ExportScopeOptions = {
      role: 'admin',
      includeDeleted: false,
    };

    // 1. CSV export must contain zero token values or ciphertext
    const csvResult = buildClientsCsv([encryptedClient, plaintextClient], adminExportOptions);
    expect(csvResult.count).toBe(2);
    expect(csvResult.csv).not.toContain('SALLA_API_TOKEN_CIPHER_XYZ987654321');
    expect(csvResult.csv).not.toContain('PLAIN_SALLA_BEARER_TOKEN_SECRET_999');
    expect(csvResult.csv).not.toContain('enc:v1:');

    // 2. JSON export payload must strip apiToken and record only non-secret count metadata
    const jsonResult = buildExportJsonPayload({
      scope: 'clients',
      clients: [encryptedClient, plaintextClient],
      options: adminExportOptions,
    });
    expect(jsonResult.json).not.toContain('SALLA_API_TOKEN_CIPHER_XYZ987654321');
    expect(jsonResult.json).not.toContain('PLAIN_SALLA_BEARER_TOKEN_SECRET_999');
    expect(jsonResult.json).not.toContain('enc:v1:');
    const exportedClients = jsonResult.payload.records as Array<{
      credentialsSummary: { sallaApiTokensCount: number };
    }>;
    expect(exportedClients[0].credentialsSummary.sallaApiTokensCount).toBe(1);

    // 3. Browser backup replaces apiToken with { present, encrypted } marker only
    const backupEncrypted = sanitizeClientForBrowserBackup(
      encryptedClient as unknown as Record<string, unknown>
    );
    const backupPlain = sanitizeClientForBrowserBackup(
      plaintextClient as unknown as Record<string, unknown>
    );
    const backupText = JSON.stringify([backupEncrypted, backupPlain]);
    expect(backupText).not.toContain('SALLA_API_TOKEN_CIPHER_XYZ987654321');
    expect(backupText).not.toContain('PLAIN_SALLA_BEARER_TOKEN_SECRET_999');
    expect(backupText).not.toContain('enc:v1:');

    const backupSallaEnc = (
      backupEncrypted.credentials as {
        sallaAccounts: Array<{ apiToken: { present: boolean; encrypted: boolean } }>;
      }
    ).sallaAccounts[0];
    const backupSallaPlain = (
      backupPlain.credentials as {
        sallaAccounts: Array<{ apiToken: { present: boolean; encrypted: boolean } }>;
      }
    ).sallaAccounts[0];
    expect(backupSallaEnc.apiToken).toEqual({ present: true, encrypted: true });
    expect(backupSallaPlain.apiToken).toEqual({ present: true, encrypted: false });

    // 4. stripSecretsDeep redacts any nested apiToken / api_token / bearer_token key
    const deepStripped = stripSecretsDeep({
      apiToken: 'PLAIN_SALLA_BEARER_TOKEN_SECRET_999',
      nested: { bearer_token: 'enc:v1:ABCD1234567890' },
    }) as Record<string, unknown>;
    expect(JSON.stringify(deepStripped)).not.toContain('PLAIN_SALLA_BEARER_TOKEN_SECRET_999');
    expect(JSON.stringify(deepStripped)).not.toContain('enc:v1:');
  });
});
