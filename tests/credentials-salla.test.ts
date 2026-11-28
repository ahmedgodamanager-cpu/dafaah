import { describe, it, expect } from 'vitest';
import {
  canAccessCredentialDepartment,
  ENCRYPTED_PREFIX,
  getDefaultDepartmentForSection,
  getExpiryStatus,
  getUserDepartments,
  isEncrypted,
  isLegacyPlaintext,
  maskPassword,
  normalizeDepartment,
  UNCHANGED_PASSWORD_SENTINEL,
} from '../src/utils/credentialsCrypto';
import type { SallaStoreAccount } from '../src/types';

describe('Critical Path 3 — Managing Salla Credentials (Crypto State, Dept Scoping, Lifecycle)', () => {
  it('distinguishes AES-GCM ciphertext from legacy plaintext and unchanged sentinel', () => {
    const validCipher = `${ENCRYPTED_PREFIX}ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890==`;
    expect(isEncrypted(validCipher)).toBe(true);
    expect(isLegacyPlaintext(validCipher)).toBe(false);

    expect(isEncrypted('plain-password-123')).toBe(false);
    expect(isLegacyPlaintext('plain-password-123')).toBe(true);

    expect(isLegacyPlaintext('')).toBe(false);
    expect(isLegacyPlaintext(null)).toBe(false);
    expect(isLegacyPlaintext(UNCHANGED_PASSWORD_SENTINEL)).toBe(false);
  });

  it('masks passwords safely without ever returning raw plaintext or ciphertext', () => {
    expect(maskPassword('')).toBe('');
    expect(maskPassword(null)).toBe('');
    expect(maskPassword('TopSecretPassword')).toBe('••••••••••••');
    expect(maskPassword(`${ENCRYPTED_PREFIX}ABCDEFGHIJKLMNOPQRSTUVWXYZ123456`)).toBe('••••••••••••');
  });

  it('normalizes Arabic/English department names and maps default credential sections', () => {
    expect(normalizeDepartment('SEO')).toBe('سيو');
    expect(normalizeDepartment('قسم السيو')).toBe('سيو');
    expect(normalizeDepartment('Media Buying')).toBe('ميديا باينج');
    expect(normalizeDepartment('Social Media')).toBe('سوشيال ميديا');
    expect(normalizeDepartment('Account Management')).toBe('أكونت مانجمنت');
    expect(normalizeDepartment('')).toBe('عام');

    expect(getDefaultDepartmentForSection('salla_main')).toBe('أكونت مانجمنت');
    expect(getDefaultDepartmentForSection('salla_access')).toBe('ميديا باينج');
    expect(getDefaultDepartmentForSection('wordpress')).toBe('سيو');
    expect(getDefaultDepartmentForSection('social')).toBe('سوشيال ميديا');
    expect(getDefaultDepartmentForSection('ads')).toBe('ميديا باينج');
    expect(getDefaultDepartmentForSection('gmail')).toBe('أكونت مانجمنت');
  });

  it('enforces per-department access on Salla store main & access email entries', () => {
    const sallaStore: SallaStoreAccount = {
      id: 'salla_1',
      storeName: 'متجر تجريبي',
      department: 'أكونت مانجمنت',
      mainEmailOrPhone: 'owner@example.test',
      mainPassword: `${ENCRYPTED_PREFIX}AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`,
      accessEmails: [
        {
          id: 'acc_seo',
          email: 'seo@example.test',
          password: `${ENCRYPTED_PREFIX}BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB`,
          department: 'سيو',
        },
        {
          id: 'acc_media',
          email: 'media@example.test',
          password: `${ENCRYPTED_PREFIX}CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC`,
          department: 'ميديا باينج',
        },
      ],
    };

    // SEO employee sees ONLY the SEO Salla access email — NOT store main or Media access
    expect(canAccessCredentialDepartment('employee', ['سيو'], sallaStore.department)).toBe(false);
    expect(canAccessCredentialDepartment('employee', ['سيو'], sallaStore.accessEmails![0].department)).toBe(true);
    expect(canAccessCredentialDepartment('employee', ['سيو'], sallaStore.accessEmails![1].department)).toBe(false);

    // Account Manager implicitly gets 'أكونت مانجمنت' and sees store main
    expect(getUserDepartments('account_manager', [])).toContain('أكونت مانجمنت');
    expect(canAccessCredentialDepartment('account_manager', [], sallaStore.department)).toBe(true);
    expect(canAccessCredentialDepartment('account_manager', [], 'سيو')).toBe(false);

    // Admin sees all sections regardless of department
    expect(canAccessCredentialDepartment('admin', [], sallaStore.department)).toBe(true);
    expect(canAccessCredentialDepartment('admin', [], 'سيو')).toBe(true);
    expect(canAccessCredentialDepartment('admin', [], 'ميديا باينج')).toBe(true);
  });

  it('computes password lifecycle expiry statuses accurately', () => {
    const now = new Date('2026-11-20T00:00:00.000Z');
    expect(getExpiryStatus(undefined, now)).toBe('none');
    expect(getExpiryStatus('', now)).toBe('none');
    expect(getExpiryStatus('2026-11-19', now)).toBe('expired');
    expect(getExpiryStatus('2026-12-05', now)).toBe('expiring_soon'); // <= 30 days
    expect(getExpiryStatus('2027-03-01', now)).toBe('ok');            // > 30 days
  });
});
