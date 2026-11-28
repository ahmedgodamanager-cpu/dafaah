import {
  AuditLogEntry,
  Client,
  ClientCredentials,
  CredentialDepartment,
  Role,
  TaskCategory,
  TaskItem,
} from '../types';
import {
  ENCRYPTED_PREFIX,
  getUserDepartments,
  isEncrypted,
  normalizeDepartment,
} from './credentialsCrypto';
import { calculateClientProgress } from './dateUtils';
import { isClientOnHold, isTaskOnHold } from './holdUtils';
import { mapLegacyRole } from './userStatusUtils';

/**
 * Shared credential-free export sanitizer & exporter (Phase 4).
 *
 * ABSOLUTE SECURITY GUARANTEE:
 * - NO password value of any kind is EVER included in any export (CSV, JSON, or browser backup):
 *   - No plaintext passwords
 *   - No encrypted ciphertexts (`enc:v1:...`)
 *   - No Gmail, Salla store main/access, Social Media, Ad Access, or WordPress passwords
 *   - No nested or unexpected fields whose key looks like a password/secret/token
 * - In standard CSV/JSON exports, credential data appears ONLY as metadata counts
 *   (e.g. "متاجر سلة: 1، إيميلات أكسيس: 1، حسابات سوشيال: 2").
 * - In Admin browser backups, every password slot is replaced with a safe marker
 *   `{ present: boolean, encrypted: boolean }` (zero plaintext, zero ciphertext).
 */

export interface PasswordPresenceMarker {
  present: boolean;
  encrypted: boolean;
}

export interface CredentialsMetadataSummary {
  hasGmail: boolean;
  sallaStoresCount: number;
  sallaApiTokensCount: number;
  sallaAccessEmailsCount: number;
  socialAccountsCount: number;
  adAccountsCount: number;
  wordpressSitesCount: number;
  totalConfiguredAccounts: number;
  summaryAr: string;
  summaryEn: string;
}

export interface ExportScopeOptions {
  role: Role | string;
  userUid?: string;
  userName?: string;
  userEmail?: string;
  userDepartments?: unknown;
  /** Admin-only opt-in to include soft-deleted clients (default: false). */
  includeDeleted?: boolean;
}

export interface SanitizedExportClient {
  id: string;
  code: string;
  clientName: string;
  clientNumber: string;
  groupName: string;
  companyName: string;
  contract: string;
  contractDate: string;
  caseStatus: string;
  startDate: string;
  endDate: string;
  durationMonths: number;
  accountManager: string;
  assignedTo: string;
  assignedToName: string;
  isOnHold: boolean;
  holdReason: string;
  holdStartDate: string;
  holdExpectedResumeDate: string;
  isArchived: boolean;
  isLost: boolean;
  isVip: boolean;
  isDeleted: boolean;
  deletedAt: string;
  deletedBy: string;
  deleteReason: string;
  totalTasks: number;
  completedTasks: number;
  delayedTasks: number;
  completionRate: number;
  credentialsSummary: CredentialsMetadataSummary;
  createdAt: string;
  lastUpdated: string;
}

export interface SanitizedExportTask {
  clientId: string;
  clientCode: string;
  clientName: string;
  companyName: string;
  clientIsDeleted: boolean;
  taskId: string;
  taskNumber: string;
  title: string;
  category: TaskCategory;
  categoryAr: string;
  assignedTo: string;
  priority: string;
  startDate: string;
  dueDate: string;
  status: 'مكتملة' | 'معلقة (Hold)' | 'متأخرة' | 'قيد التنفيذ';
  completed: boolean;
  completedAt: string;
  isOnHold: boolean;
  holdReason: string;
  holdStartDate: string;
  holdExpectedResumeDate: string;
  notes: string;
}

export interface SanitizedExportAuditLog {
  id: string;
  at: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  clientId: string;
  clientName: string;
  field: string;
  department: string;
}

const SECRET_KEY_REGEX =
  /(pass(word|wd)?|pwd|secret|private[_-]?key|api[_-]?key|api[_-]?token|bearer[_-]?token|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret)/i;

const CATEGORY_TO_DEPT: Record<TaskCategory, CredentialDepartment> = {
  account_management: 'أكونت مانجمنت',
  seo: 'سيو',
  media_buying: 'ميديا باينج',
  social_media: 'سوشيال ميديا',
};

const CATEGORY_LABELS_AR: Record<TaskCategory, string> = {
  account_management: 'أكونت مانجمنت',
  seo: 'سيو (SEO)',
  media_buying: 'ميديا باينج',
  social_media: 'سوشيال ميديا',
};

/** Checks whether a string value is an AES-GCM ciphertext (`enc:v1:...`). */
export function isEncryptedCiphertext(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return value.trim().startsWith(ENCRYPTED_PREFIX);
}

/** Converts a raw password string (or existing marker) into a zero-secret marker object. */
export function toPasswordMarker(value: unknown): PasswordPresenceMarker {
  if (
    value &&
    typeof value === 'object' &&
    'present' in (value as Record<string, unknown>) &&
    'encrypted' in (value as Record<string, unknown>)
  ) {
    const marker = value as Record<string, unknown>;
    return {
      present: Boolean(marker.present),
      encrypted: Boolean(marker.encrypted),
    };
  }
  if (typeof value !== 'string' || !value.trim()) {
    return { present: false, encrypted: false };
  }
  const trimmed = value.trim();
  const encrypted = isEncrypted(trimmed) || isEncryptedCiphertext(trimmed);
  return { present: true, encrypted };
}

/**
 * Strips any secret-looking keys or `enc:v1:` ciphertext values from an arbitrary value.
 * Used as a defense-in-depth recursive pass on all exported payloads.
 */
export function stripSecretsDeep<T>(value: T, mode: 'omit' | 'marker' = 'omit'): T {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    if (isEncryptedCiphertext(value)) {
      return (mode === 'marker' ? '[REDACTED_ENCRYPTED]' : '') as unknown as T;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item, mode)) as unknown as T;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;

      const isNumericCountMetadata = key.endsWith('Count') && typeof val === 'number';
      if (SECRET_KEY_REGEX.test(key) && !isNumericCountMetadata) {
        if (mode === 'marker') {
          out[key] = toPasswordMarker(val);
        }
        // In 'omit' mode, secret keys are dropped entirely
        continue;
      }

      if (typeof val === 'string' && isEncryptedCiphertext(val)) {
        if (mode === 'marker') {
          out[key] = toPasswordMarker(val);
        }
        continue;
      }

      out[key] = stripSecretsDeep(val, mode);
    }
    return out as T;
  }

  return value;
}

/**
 * Summarizes a client's credentials strictly as metadata counts.
 * Zero emails, usernames, or password strings are emitted.
 */
export function summarizeClientCredentials(
  credentials?: ClientCredentials | null,
  legacyGmailEmail?: string
): CredentialsMetadataSummary {
  const creds = credentials || {};
  const hasGmail = Boolean(
    !creds.gmailIsDeleted &&
      ((typeof creds.gmailEmail === 'string' && creds.gmailEmail.trim()) ||
        (typeof legacyGmailEmail === 'string' && legacyGmailEmail.trim()) ||
        (typeof creds.gmailPassword === 'string' && creds.gmailPassword.trim()))
  );

  const activeSalla = (creds.sallaAccounts || []).filter((s) => !s?.isDeleted);
  const sallaStoresCount = activeSalla.length;
  const sallaApiTokensCount = activeSalla.filter(
    (s) => s.authMethod === 'api_token' || (typeof s.apiToken === 'string' && s.apiToken.trim().length > 0)
  ).length;
  const sallaAccessEmailsCount = activeSalla.reduce(
    (sum, store) => sum + (store.accessEmails || []).filter((e) => !e?.isDeleted).length,
    0
  );
  const socialAccountsCount = (creds.socialAccounts || []).filter((s) => !s?.isDeleted).length;
  const adAccountsCount = (creds.adAccessAccounts || []).filter((a) => !a?.isDeleted).length;
  const wordpressSitesCount = (creds.wordpressSites || []).filter((w) => !w?.isDeleted).length;

  const totalConfiguredAccounts =
    (hasGmail ? 1 : 0) +
    sallaStoresCount +
    sallaAccessEmailsCount +
    socialAccountsCount +
    adAccountsCount +
    wordpressSitesCount;

  const arParts: string[] = [];
  if (sallaStoresCount > 0) arParts.push(`متاجر سلة: ${sallaStoresCount}`);
  if (sallaApiTokensCount > 0) arParts.push(`رموز Salla API: ${sallaApiTokensCount}`);
  if (sallaAccessEmailsCount > 0) arParts.push(`إيميلات أكسيس سلة: ${sallaAccessEmailsCount}`);
  if (socialAccountsCount > 0) arParts.push(`سوشيال: ${socialAccountsCount}`);
  if (adAccountsCount > 0) arParts.push(`إعلانات: ${adAccountsCount}`);
  if (wordpressSitesCount > 0) arParts.push(`ووردبريس: ${wordpressSitesCount}`);
  if (hasGmail) arParts.push('جيميل: مسجل');

  const enParts: string[] = [];
  if (sallaStoresCount > 0) enParts.push(`Salla stores: ${sallaStoresCount}`);
  if (sallaApiTokensCount > 0) enParts.push(`Salla API tokens: ${sallaApiTokensCount}`);
  if (sallaAccessEmailsCount > 0) enParts.push(`access emails: ${sallaAccessEmailsCount}`);
  if (socialAccountsCount > 0) enParts.push(`social: ${socialAccountsCount}`);
  if (adAccountsCount > 0) enParts.push(`ads: ${adAccountsCount}`);
  if (wordpressSitesCount > 0) enParts.push(`WordPress: ${wordpressSitesCount}`);
  if (hasGmail) enParts.push('Gmail: configured');

  return {
    hasGmail,
    sallaStoresCount,
    sallaApiTokensCount,
    sallaAccessEmailsCount,
    socialAccountsCount,
    adAccountsCount,
    wordpressSitesCount,
    totalConfiguredAccounts,
    summaryAr: arParts.length > 0 ? arParts.join('، ') : 'لا توجد حسابات مسجلة',
    summaryEn: enParts.length > 0 ? enParts.join(', ') : 'No accounts configured',
  };
}

/**
 * Sanitizes a client record for CSV/JSON export.
 * Never outputs raw `credentials`, emails, or password values — only metadata counts.
 */
export function sanitizeClientForExport(client: Client): SanitizedExportClient {
  const stats = calculateClientProgress(client);
  const credentialsSummary = summarizeClientCredentials(client.credentials, client.gmailEmail);

  const sanitized: SanitizedExportClient = {
    id: String(client.id || ''),
    code: String(client.code || ''),
    clientName: String(client.clientName || ''),
    clientNumber: String(client.clientNumber || ''),
    groupName: String(client.groupName || ''),
    companyName: String(client.companyName || ''),
    contract: String(client.contract || ''),
    contractDate: String(client.contractDate || ''),
    caseStatus: String(client.caseStatus || ''),
    startDate: String(client.startDate || ''),
    endDate: String(client.endDate || ''),
    durationMonths: Number(client.durationMonths || 0),
    accountManager: String(client.accountManager || client.ownerName || ''),
    assignedTo: String(client.assignedTo || ''),
    assignedToName: String(client.assignedToName || ''),
    isOnHold: isClientOnHold(client),
    holdReason: String(client.holdReason || ''),
    holdStartDate: String(client.holdStartDate || ''),
    holdExpectedResumeDate: String(client.holdExpectedResumeDate || ''),
    isArchived: Boolean(client.isArchived),
    isLost: Boolean(client.isLost),
    isVip: Boolean(client.isVip),
    isDeleted: Boolean(client.isDeleted),
    deletedAt: String(client.deletedAt || ''),
    deletedBy: String(client.deletedBy || ''),
    deleteReason: String(client.deleteReason || ''),
    totalTasks: stats.totalTasks,
    completedTasks: stats.completedTasks,
    delayedTasks: stats.delayedTasks,
    completionRate: stats.progressPercent,
    credentialsSummary,
    createdAt: String(client.createdAt || ''),
    lastUpdated: String(client.lastUpdated || ''),
  };

  return stripSecretsDeep(sanitized, 'omit');
}

/**
 * Sanitizes a raw client document for Admin in-app browser backup downloads.
 * Replaces EVERY password field with `{ present: boolean, encrypted: boolean }`.
 * NEVER includes plaintext passwords or `enc:v1:...` ciphertext in browser downloads.
 */
export function sanitizeClientForBrowserBackup(
  rawData: Record<string, unknown>
): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(rawData || {})) as Record<string, unknown>;

  if (cloned.credentials && typeof cloned.credentials === 'object') {
    const creds = cloned.credentials as Record<string, unknown>;

    if ('gmailPassword' in creds) {
      creds.gmailPassword = toPasswordMarker(creds.gmailPassword);
    }

    if (Array.isArray(creds.sallaAccounts)) {
      creds.sallaAccounts = creds.sallaAccounts.map((store: any) => {
        if (!store || typeof store !== 'object') return store;
        const nextStore = { ...store };
        if ('mainPassword' in nextStore) {
          nextStore.mainPassword = toPasswordMarker(nextStore.mainPassword);
        }
        if ('apiToken' in nextStore) {
          nextStore.apiToken = toPasswordMarker(nextStore.apiToken);
        }
        if (Array.isArray(nextStore.accessEmails)) {
          nextStore.accessEmails = nextStore.accessEmails.map((acc: any) => {
            if (!acc || typeof acc !== 'object') return acc;
            const nextAcc = { ...acc };
            if ('password' in nextAcc) {
              nextAcc.password = toPasswordMarker(nextAcc.password);
            }
            return nextAcc;
          });
        }
        return nextStore;
      });
    }

    if (Array.isArray(creds.socialAccounts)) {
      creds.socialAccounts = creds.socialAccounts.map((acc: any) => {
        if (!acc || typeof acc !== 'object') return acc;
        const nextAcc = { ...acc };
        if ('password' in nextAcc) {
          nextAcc.password = toPasswordMarker(nextAcc.password);
        }
        return nextAcc;
      });
    }

    if (Array.isArray(creds.adAccessAccounts)) {
      creds.adAccessAccounts = creds.adAccessAccounts.map((acc: any) => {
        if (!acc || typeof acc !== 'object') return acc;
        const nextAcc = { ...acc };
        if ('password' in nextAcc) {
          nextAcc.password = toPasswordMarker(nextAcc.password);
        }
        return nextAcc;
      });
    }

    if (Array.isArray(creds.wordpressSites)) {
      creds.wordpressSites = creds.wordpressSites.map((site: any) => {
        if (!site || typeof site !== 'object') return site;
        const nextSite = { ...site };
        if ('password' in nextSite) {
          nextSite.password = toPasswordMarker(nextSite.password);
        }
        return nextSite;
      });
    }

    cloned.credentials = creds;
  }

  // Defense-in-depth recursive pass so any unexpected secret key or `enc:v1:` value becomes a safe marker
  return stripSecretsDeep(cloned, 'marker');
}

function matchesEmployeeNameOrUid(
  value: string | undefined,
  userUid?: string,
  userName?: string,
  userEmail?: string
): boolean {
  const target = String(value || '').trim().toLowerCase();
  if (!target) return false;
  if (userUid && target === userUid.trim().toLowerCase()) return true;
  if (userName && target === userName.trim().toLowerCase()) return true;
  if (userEmail && target === userEmail.trim().toLowerCase()) return true;
  return false;
}

function taskBelongsToEmployeeScope(
  task: TaskItem,
  userDepts: CredentialDepartment[],
  userUid?: string,
  userName?: string,
  userEmail?: string
): boolean {
  const taskDept = CATEGORY_TO_DEPT[task.category] || normalizeDepartment(task.category);
  if (userDepts.includes(taskDept)) return true;
  if (matchesEmployeeNameOrUid(task.assignedTo, userUid, userName, userEmail)) return true;
  return false;
}

/**
 * Enforces Phase 1 role/department scoping and soft-delete rules for client exports:
 * - Soft-deleted clients (`isDeleted === true`) are EXCLUDED by default.
 * - Only Admin can opt in to `includeDeleted: true`.
 * - Admin, Account Manager, and Department Head export operational clients within their scope.
 * - Employees export ONLY clients that have tasks in their own department(s) or assigned to them.
 * - Pending / Client Portal export nothing.
 */
export function filterClientsForExport(
  clients: Client[],
  options: ExportScopeOptions
): Client[] {
  const role = mapLegacyRole(options.role);
  if (role === 'pending' || role === 'client_portal') return [];

  const allowDeleted = role === 'admin' && options.includeDeleted === true;
  const baseClients = clients.filter((c) => (allowDeleted ? true : c.isDeleted !== true));

  if (role === 'admin' || role === 'account_manager' || role === 'department_head') {
    return baseClients;
  }

  // Employee scope: own department(s) or explicitly assigned
  const userDepts = getUserDepartments(role, options.userDepartments);
  return baseClients.filter((client) => {
    if (
      matchesEmployeeNameOrUid(client.assignedTo, options.userUid, options.userName, options.userEmail) ||
      matchesEmployeeNameOrUid(client.assignedToName, options.userUid, options.userName, options.userEmail)
    ) {
      return true;
    }
    const tasks = client.tasks || [];
    return tasks.some((t) =>
      taskBelongsToEmployeeScope(t, userDepts, options.userUid, options.userName, options.userEmail)
    );
  });
}

/**
 * Enforces Phase 1 role/department scoping and soft-delete rules for task exports.
 * Employees receive ONLY tasks belonging to their own department(s) or assigned to them.
 */
export function filterTasksForExport(
  clients: Client[],
  options: ExportScopeOptions,
  todayIso: string = new Date().toISOString().split('T')[0]
): SanitizedExportTask[] {
  const role = mapLegacyRole(options.role);
  if (role === 'pending' || role === 'client_portal') return [];

  const scopedClients = filterClientsForExport(clients, options);
  const userDepts = getUserDepartments(role, options.userDepartments);
  const rows: SanitizedExportTask[] = [];

  for (const client of scopedClients) {
    const clientHeld = isClientOnHold(client);
    for (const task of client.tasks || []) {
      if (
        role === 'employee' &&
        !taskBelongsToEmployeeScope(task, userDepts, options.userUid, options.userName, options.userEmail)
      ) {
        continue;
      }

      const taskHeld = clientHeld || isTaskOnHold(task);
      let status: SanitizedExportTask['status'] = 'قيد التنفيذ';
      if (task.completed) {
        status = 'مكتملة';
      } else if (taskHeld) {
        status = 'معلقة (Hold)';
      } else if (task.dueDate && task.dueDate < todayIso) {
        status = 'متأخرة';
      }

      rows.push(
        stripSecretsDeep(
          {
            clientId: String(client.id || ''),
            clientCode: String(client.code || ''),
            clientName: String(client.clientName || ''),
            companyName: String(client.companyName || ''),
            clientIsDeleted: Boolean(client.isDeleted),
            taskId: String(task.id || ''),
            taskNumber: String(task.taskNumber || ''),
            title: String(task.title || ''),
            category: task.category,
            categoryAr: CATEGORY_LABELS_AR[task.category] || String(task.category || ''),
            assignedTo: String(task.assignedTo || ''),
            priority: String(task.priority || 'medium'),
            startDate: String(task.startDate || ''),
            dueDate: String(task.dueDate || ''),
            status,
            completed: Boolean(task.completed),
            completedAt: String(task.completedAt || ''),
            isOnHold: taskHeld,
            holdReason: String(task.holdReason || (clientHeld ? client.holdReason || '' : '')),
            holdStartDate: String(task.holdStartDate || (clientHeld ? client.holdStartDate || '' : '')),
            holdExpectedResumeDate: String(
              task.holdExpectedResumeDate || (clientHeld ? client.holdExpectedResumeDate || '' : '')
            ),
            notes: String(task.notes || ''),
          },
          'omit'
        )
      );
    }
  }

  return rows;
}

/** Formats Firestore Timestamp or ISO date string safely. */
export function formatExportTimestamp(at: any): string {
  if (!at) return '';
  if (typeof at === 'string') return at;
  if (typeof at?.toDate === 'function') {
    const d = at.toDate();
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  if (typeof at?.seconds === 'number') {
    return new Date(at.seconds * 1000).toISOString();
  }
  return String(at);
}

/** Sanitizes audit log entries (Admin-only dataset). */
export function sanitizeAuditLogsForExport(
  logs: AuditLogEntry[],
  role: Role | string
): SanitizedExportAuditLog[] {
  if (mapLegacyRole(role) !== 'admin') return [];
  return logs.map((entry) =>
    stripSecretsDeep(
      {
        id: String(entry.id || ''),
        at: formatExportTimestamp(entry.at),
        actorUid: String(entry.actorUid || ''),
        actorEmail: String(entry.actorEmail || ''),
        actorRole: String(entry.actorRole || ''),
        action: String(entry.action || ''),
        clientId: String(entry.clientId || ''),
        clientName: String(entry.clientName || ''),
        field: String(entry.field || ''),
        department: String(entry.department || ''),
      },
      'omit'
    )
  );
}

/**
 * Escapes a single CSV cell safely:
 * - Neutralizes Excel/Sheets formula injection (`=`, `+`, `-`, `@`, tab, CR)
 * - Strips any `enc:v1:` ciphertext if encountered unexpectedly
 * - Quotes values containing commas, quotes, or newlines
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (isEncryptedCiphertext(str)) {
    str = '';
  }
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/** Builds a UTF-8 BOM CSV for scoped clients (strictly credential-free). */
export function buildClientsCsv(
  clients: Client[],
  options: ExportScopeOptions
): { csv: string; count: number; items: SanitizedExportClient[] } {
  const scoped = filterClientsForExport(clients, options);
  const items = scoped.map(sanitizeClientForExport);

  const headers = [
    'الكود',
    'اسم العميل',
    'رقم الجوال',
    'الشركة',
    'نوع العقد',
    'الحالة',
    'تاريخ البداية',
    'تاريخ النهاية',
    'مدير الحساب',
    'إجمالي المهام',
    'المكتمل',
    'المتأخر',
    'نسبة الإنجاز',
    'معلق (Hold)',
    'سبب التعليق',
    'ملخص الحسابات (عدد فقط)',
    'محذوف ناعماً',
  ];

  const rows = items.map((c) =>
    [
      c.code,
      c.clientName,
      c.clientNumber,
      c.companyName,
      c.contract,
      c.caseStatus,
      c.startDate,
      c.endDate,
      c.accountManager || c.assignedToName,
      c.totalTasks,
      c.completedTasks,
      c.delayedTasks,
      `${c.completionRate}%`,
      c.isOnHold ? 'نعم' : 'لا',
      c.holdReason,
      c.credentialsSummary.summaryAr,
      c.isDeleted ? 'نعم' : 'لا',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  assertNoSecretsInSerializedExport(csv);
  return { csv, count: items.length, items };
}

/** Builds a UTF-8 BOM CSV for scoped tasks (strictly credential-free). */
export function buildTasksCsv(
  clients: Client[],
  options: ExportScopeOptions,
  todayIso?: string
): { csv: string; count: number; items: SanitizedExportTask[] } {
  const items = filterTasksForExport(clients, options, todayIso);

  const headers = [
    'كود العميل',
    'اسم العميل',
    'الشركة',
    'رقم المهمة',
    'عنوان المهمة',
    'القسم',
    'المسؤول',
    'الأولوية',
    'تاريخ البداية',
    'تاريخ الاستحقاق',
    'الحالة',
    'تاريخ الإنجاز',
    'معلقة (Hold)',
    'سبب التعليق',
    'ملاحظات',
  ];

  const rows = items.map((t) =>
    [
      t.clientCode,
      t.clientName,
      t.companyName,
      t.taskNumber,
      t.title,
      t.categoryAr,
      t.assignedTo,
      t.priority,
      t.startDate,
      t.dueDate,
      t.status,
      t.completedAt,
      t.isOnHold ? 'نعم' : 'لا',
      t.holdReason,
      t.notes,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  assertNoSecretsInSerializedExport(csv);
  return { csv, count: items.length, items };
}

/** Builds a UTF-8 BOM CSV for Admin-only audit logs. */
export function buildAuditLogsCsv(
  logs: AuditLogEntry[],
  role: Role | string
): { csv: string; count: number; items: SanitizedExportAuditLog[] } {
  const items = sanitizeAuditLogsForExport(logs, role);

  const headers = [
    'المعرف',
    'التوقيت (ISO)',
    'معرف المستخدم',
    'البريد الإلكتروني',
    'الدور',
    'العملية',
    'معرف العميل',
    'اسم العميل',
    'الحقل / التفاصيل',
    'القسم',
  ];

  const rows = items.map((entry) =>
    [
      entry.id,
      entry.at,
      entry.actorUid,
      entry.actorEmail,
      entry.actorRole,
      entry.action,
      entry.clientId,
      entry.clientName,
      entry.field,
      entry.department,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  assertNoSecretsInSerializedExport(csv);
  return { csv, count: items.length, items };
}

export type ExportDatasetScope = 'clients' | 'tasks' | 'auditLogs';

/** Builds a sanitized JSON export envelope guaranteed free of all password values. */
export function buildExportJsonPayload(params: {
  scope: ExportDatasetScope;
  clients: Client[];
  auditLogs?: AuditLogEntry[];
  options: ExportScopeOptions;
  todayIso?: string;
}): { json: string; count: number; payload: Record<string, unknown> } {
  const role = mapLegacyRole(params.options.role);
  const includeDeleted = role === 'admin' && params.options.includeDeleted === true;
  const exportedAt = new Date().toISOString();

  let records: unknown[] = [];
  if (params.scope === 'clients') {
    records = filterClientsForExport(params.clients, params.options).map(sanitizeClientForExport);
  } else if (params.scope === 'tasks') {
    records = filterTasksForExport(params.clients, params.options, params.todayIso);
  } else if (params.scope === 'auditLogs') {
    records = sanitizeAuditLogsForExport(params.auditLogs || [], role);
  }

  const payload = {
    app: 'Account CRM',
    exportType: params.scope,
    sanitized: true,
    containsPasswords: false,
    exportedAt,
    exportedByRole: role,
    includeDeleted,
    count: records.length,
    records,
  };

  const json = JSON.stringify(payload, null, 2);
  assertNoSecretsInSerializedExport(json);
  return { json, count: records.length, payload };
}

/**
 * Runtime self-check guard: ensures no `enc:v1:` ciphertext (and optionally none of a list
 * of known test secrets) ever appears in serialized export output.
 */
export function assertNoSecretsInSerializedExport(
  serialized: string,
  forbiddenValues: string[] = []
): void {
  if (serialized.includes(ENCRYPTED_PREFIX)) {
    throw new Error('SECURITY_VIOLATION: Encrypted ciphertext detected in export output');
  }
  for (const secret of forbiddenValues) {
    if (secret && secret.trim().length > 0 && serialized.includes(secret)) {
      throw new Error('SECURITY_VIOLATION: Secret value detected in export output');
    }
  }
}

/** Triggers a browser file download with a clean object URL lifecycle. */
export function triggerTextFileDownload(
  content: string,
  fileName: string,
  mimeType: string
): void {
  assertNoSecretsInSerializedExport(content);
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
