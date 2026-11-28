import { CredentialDepartment, Role, SallaAuthMethod, SallaStoreAccount } from '../types';
import { mapLegacyRole } from './userStatusUtils';

/**
 * Pure client-safe helpers for encrypted credential handling.
 *
 * SECURITY INVARIANT:
 * - The browser NEVER holds the AES-256-GCM encryption key.
 * - The browser NEVER encrypts or decrypts password values.
 * - Ciphertext strings stored in Firestore use the `enc:v1:` prefix followed by
 *   base64(IV[12] || ciphertext || authTag[16]).
 * - Any non-empty password string without the `enc:v1:` prefix is legacy plaintext
 *   pending migration.
 */

export const ENCRYPTED_PREFIX = 'enc:v1:';

/** Sentinel sent by the UI when an existing stored password was NOT edited in the modal. */
export const UNCHANGED_PASSWORD_SENTINEL = '__UNCHANGED_ENCRYPTED_VALUE__';

export const CREDENTIAL_DEPARTMENTS: readonly CredentialDepartment[] = [
  'أكونت مانجمنت',
  'سيو',
  'ميديا باينج',
  'سوشيال ميديا',
  'عام',
];

export const DEPARTMENT_LABELS: Record<CredentialDepartment, string> = {
  'أكونت مانجمنت': 'أكونت مانجمنت (Account Management)',
  'سيو': 'سيو (SEO)',
  'ميديا باينج': 'ميديا باينج (Media Buying)',
  'سوشيال ميديا': 'سوشيال ميديا (Social Media)',
  'عام': 'عام (General)',
};

/** Returns true if a stored credential value is already encrypted (`enc:v1:<base64>`). */
export function isEncrypted(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  if (!value.startsWith(ENCRYPTED_PREFIX)) return false;
  const payload = value.slice(ENCRYPTED_PREFIX.length).trim();
  return payload.length >= 24;
}

/** Returns true if a stored credential value is non-empty and lacks the `enc:v1:` prefix. */
export function isLegacyPlaintext(value?: string | null): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed === UNCHANGED_PASSWORD_SENTINEL) return false;
  return !isEncrypted(trimmed);
}

/** Always returns a safe masked placeholder; never exposes raw ciphertext or plaintext. */
export function maskPassword(value?: string | null): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  return '••••••••••••';
}

/** Alias for masking passwords or API tokens consistently in the UI. */
export const maskSecret = maskPassword;

/** Resolves the effective authentication method for a Salla store (defaults to 'password'). */
export function getSallaAuthMethod(store?: Partial<SallaStoreAccount> | null): SallaAuthMethod {
  return store?.authMethod === 'api_token' ? 'api_token' : 'password';
}

export type ExpiryStatus = 'none' | 'ok' | 'expiring_soon' | 'expired';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Evaluates password expiry lifecycle status (<= 30 days = expiring_soon, past = expired). */
export function getExpiryStatus(expiresAt?: string | null, now: Date = new Date()): ExpiryStatus {
  if (!expiresAt || typeof expiresAt !== 'string' || !expiresAt.trim()) return 'none';
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return 'none';
  const diff = parsed.getTime() - now.getTime();
  if (diff < 0) return 'expired';
  if (diff <= THIRTY_DAYS_MS) return 'expiring_soon';
  return 'ok';
}

/** Formats a lifecycle timestamp (ISO or YYYY-MM-DD) for display in Arabic UI. */
export function formatLifecycleDate(value?: string | null): string {
  if (!value || typeof value !== 'string' || !value.trim()) return 'غير معروف';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'غير معروف';
  return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Normalizes English/Arabic department names to a canonical CredentialDepartment. */
export function normalizeDepartment(raw?: string | null): CredentialDepartment {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'عام';
  if (s.includes('أكونت') || s.includes('اكونت') || s.includes('account')) return 'أكونت مانجمنت';
  if (s.includes('سيو') || s.includes('seo')) return 'سيو';
  if (s.includes('سوشيال') || s.includes('social')) return 'سوشيال ميديا';
  if (s.includes('ميديا') || s.includes('media')) return 'ميديا باينج';
  return 'عام';
}

/** Default responsible department for a credential section when not explicitly set on the entry. */
export function getDefaultDepartmentForSection(
  section: 'gmail' | 'salla_main' | 'salla_api_token' | 'salla_access' | 'wordpress' | 'social' | 'ads'
): CredentialDepartment {
  switch (section) {
    case 'gmail':
    case 'salla_main':
    case 'salla_api_token':
      return 'أكونت مانجمنت';
    case 'wordpress':
      return 'سيو';
    case 'social':
      return 'سوشيال ميديا';
    case 'ads':
    case 'salla_access':
      return 'ميديا باينج';
  }
}

/**
 * Resolves the list of departments a user belongs to based on profile.departments
 * (with Account Managers implicitly matching 'أكونت مانجمنت' when no explicit list is set).
 */
export function getUserDepartments(role: Role | string | undefined, rawDepartments?: unknown): CredentialDepartment[] {
  const mappedRole = mapLegacyRole(role);
  const explicit = Array.isArray(rawDepartments)
    ? rawDepartments.filter((d): d is string => typeof d === 'string' && d.trim().length > 0).map(normalizeDepartment)
    : [];

  if (mappedRole === 'account_manager' && !explicit.includes('أكونت مانجمنت')) {
    return [...explicit, 'أكونت مانجمنت'];
  }
  return Array.from(new Set(explicit));
}

/**
 * Checks whether a user with the given role and departments can access a credential
 * belonging to `responsibleDepartment`.
 * - Admin sees all credentials.
 * - Pending / Client Portal see none.
 * - Non-Admin staff see only credentials whose responsible department matches their own departments.
 */
export function canAccessCredentialDepartment(
  role: Role | string | undefined,
  rawUserDepartments: unknown,
  responsibleDepartment?: string | null
): boolean {
  const mappedRole = mapLegacyRole(role);
  if (mappedRole === 'admin') return true;
  if (mappedRole === 'pending' || mappedRole === 'client_portal') return false;

  const targetDept = normalizeDepartment(responsibleDepartment);
  const userDepts = getUserDepartments(mappedRole, rawUserDepartments);
  return userDepts.includes(targetDept);
}
