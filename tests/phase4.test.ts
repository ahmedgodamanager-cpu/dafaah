import { describe, it, expect } from 'vitest';
import {
  assertNoSecretsInSerializedExport,
  buildAuditLogsCsv,
  buildClientsCsv,
  buildExportJsonPayload,
  buildTasksCsv,
  escapeCsvCell,
  filterClientsForExport,
  filterTasksForExport,
  sanitizeClientForBrowserBackup,
  sanitizeClientForExport,
  summarizeClientCredentials,
} from '../src/utils/exportSanitizer';
import {
  buildDryRunRestorePlan,
  decodeFirestoreRestFields,
  EXPECTED_BACKUP_COLLECTIONS,
  validateBackupSnapshot,
} from '../src/utils/restoreBackup';
import type { AuditLogEntry, Client } from '../src/types';

const SECRETS = {
  gmailPlain: 'PlainGmailSecret#2026!',
  sallaMainPlain: 'SallaMainPass$991',
  sallaAccessCipher: 'enc:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  socialPlain: 'InstaSuperSecret!77',
  adCipher: 'enc:v1:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
  wpPlain: 'WpAdminPass@2026',
  unexpectedSecret: 'HiddenApiSecretToken999',
};

const clientWithAllSecrets: Client = {
  id: 'cli_demo_export',
  code: 'T1',
  clientName: 'Demo Store Client',
  clientNumber: '966500000001',
  groupName: 'Demo Group',
  companyName: 'رمّاح - Ramah',
  contract: 'فل باكدج',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  durationMonths: 12,
  caseStatus: 'نشط',
  accountManager: 'Demo AM',
  assignedTo: 'Demo AM',
  assignedToName: 'Demo AM',
  createdAt: '2026-01-01T00:00:00.000Z',
  tasks: [
    {
      id: 't_seo_1',
      taskNumber: 'T-01',
      title: 'تحسين محركات البحث للمتجر',
      category: 'seo',
      startDate: '2026-11-01',
      dueDate: '2026-11-15',
      completed: false,
      assignedTo: 'SEO Specialist',
    },
    {
      id: 't_media_1',
      taskNumber: 'T-02',
      title: 'إطلاق حملة سناب شات',
      category: 'media_buying',
      startDate: '2026-11-01',
      dueDate: '2026-11-25',
      completed: false,
      assignedTo: 'Media Buyer',
    },
  ],
  credentials: {
    gmailEmail: 'demo@example.test',
    gmailPassword: SECRETS.gmailPlain,
    sallaAccounts: [
      {
        id: 's1',
        storeName: 'متجر تجريبي 1',
        mainEmailOrPhone: 'owner@example.test',
        mainPassword: SECRETS.sallaMainPlain,
        accessEmails: [
          {
            id: 'sa1',
            email: 'media@example.test',
            password: SECRETS.sallaAccessCipher,
            department: 'ميديا باينج',
          },
          {
            id: 'sa2',
            email: 'empty@example.test',
            password: '',
            department: 'سيو',
          },
        ],
      },
      {
        id: 's2',
        storeName: 'متجر فرعي',
        mainPassword: '',
        accessEmails: [],
      },
    ],
    socialAccounts: [
      {
        id: 'soc1',
        platform: 'إنستجرام',
        username: '@demo_store',
        password: SECRETS.socialPlain,
      },
    ],
    adAccessAccounts: [
      {
        id: 'ad1',
        platform: 'Meta Ads',
        email: 'ads@example.test',
        password: SECRETS.adCipher,
      },
    ],
    wordpressSites: [
      {
        id: 'wp1',
        siteUrl: 'https://demo.example.test',
        username: 'wpadmin',
        password: SECRETS.wpPlain,
      },
    ],
  },
};

const softDeletedClient: Client = {
  id: 'cli_deleted',
  code: 'T99',
  clientName: 'عميل محذوف ناعماً',
  clientNumber: '966500000099',
  groupName: 'Deleted Group',
  companyName: 'SYT',
  contract: 'سيو',
  startDate: '2026-01-01',
  endDate: '2026-06-01',
  durationMonths: 6,
  caseStatus: 'مؤجل',
  isDeleted: true,
  deletedAt: '2026-11-10T10:00:00.000Z',
  deletedBy: 'admin-uid',
  deleteReason: 'طلب العميل',
  createdAt: '2026-01-01T00:00:00.000Z',
  tasks: [
    {
      id: 't_del_1',
      taskNumber: 'T-99',
      title: 'مهمة لعميل محذوف',
      category: 'seo',
      startDate: '2026-02-01',
      dueDate: '2026-02-15',
      completed: false,
    },
  ],
};

const sampleAuditLogs: AuditLogEntry[] = [
  {
    id: 'aud_1',
    actorUid: 'u_admin',
    actorEmail: 'admin@example.test',
    actorRole: 'admin',
    action: 'credential_reveal',
    clientId: 'cli_demo_export',
    clientName: 'Demo Store Client',
    field: 'sallaAccounts.s1.mainPassword',
    department: 'أكونت مانجمنت',
    at: '2026-11-20T12:00:00.000Z',
  },
];

function makePhase0RestBundle(): Record<string, { documents: any[] }> {
  const prefix =
    'projects/sunlit-destiny-mds98/databases/ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e/documents';

  const makeDocs = (colPath: string, count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      name: `${prefix}/${colPath}/doc_${idx + 1}`,
      fields: {
        title: { stringValue: `Item ${idx + 1}` },
        order: { integerValue: String(idx + 1) },
        active: { booleanValue: true },
      },
      createTime: '2026-11-20T00:00:00Z',
      updateTime: '2026-11-20T00:00:00Z',
    }));

  return {
    'clients.json': { documents: makeDocs('clients', 12) },
    'users.json': { documents: makeDocs('users', 8) },
    'notifications.json': { documents: makeDocs('notifications', 15) },
    'presence.json': { documents: makeDocs('presence', 4) },
    'auditLogs.json': { documents: makeDocs('auditLogs', 5) },
    'portals.json': { documents: makeDocs('portals', 12) },
    'clients_tasks.json': { documents: makeDocs('clients/doc_1/tasks', 91) },
    'clients_activities.json': { documents: makeDocs('clients/doc_1/activities', 5) },
  };
}

describe('Phase 4 — Credential-Free Export Sanitizer', () => {
  it('summarizes credentials strictly as metadata counts with zero secret strings', () => {
    const summary = summarizeClientCredentials(clientWithAllSecrets.credentials);
    expect(summary.hasGmail).toBe(true);
    expect(summary.sallaStoresCount).toBe(2);
    expect(summary.sallaAccessEmailsCount).toBe(2);
    expect(summary.socialAccountsCount).toBe(1);
    expect(summary.adAccountsCount).toBe(1);
    expect(summary.wordpressSitesCount).toBe(1);
    expect(summary.summaryEn).toMatch(/Salla stores: 2/);
    expect(summary.summaryAr).toMatch(/متاجر سلة: 2/);

    expect(() =>
      assertNoSecretsInSerializedExport(JSON.stringify(summary), Object.values(SECRETS))
    ).not.toThrow();
  });

  it('excludes all plaintext & enc:v1: passwords from CSV and includes metadata counts', () => {
    const res = buildClientsCsv([clientWithAllSecrets, softDeletedClient], {
      role: 'admin',
      includeDeleted: false,
    });
    expect(res.count).toBe(1);
    expect(res.csv.startsWith('\uFEFF')).toBe(true);
    expect(res.csv).toMatch(/متاجر سلة: 2/);
    expect(() =>
      assertNoSecretsInSerializedExport(res.csv, Object.values(SECRETS))
    ).not.toThrow();
  });

  it('strips all passwords and unexpected secret keys from JSON exports', () => {
    const dirtyClient = {
      ...clientWithAllSecrets,
      extraNested: {
        apiKey: SECRETS.unexpectedSecret,
        cipherLeak: SECRETS.sallaAccessCipher,
      },
    } as unknown as Client;

    const clientsJson = buildExportJsonPayload({
      scope: 'clients',
      clients: [dirtyClient],
      options: { role: 'admin' },
    });
    expect(clientsJson.count).toBe(1);
    expect(clientsJson.payload.containsPasswords).toBe(false);
    expect(clientsJson.payload.sanitized).toBe(true);
    expect(() =>
      assertNoSecretsInSerializedExport(clientsJson.json, Object.values(SECRETS))
    ).not.toThrow();

    const tasksJson = buildExportJsonPayload({
      scope: 'tasks',
      clients: [dirtyClient],
      options: { role: 'admin' },
      todayIso: '2026-11-20',
    });
    expect(tasksJson.count).toBe(2);
    expect(() =>
      assertNoSecretsInSerializedExport(tasksJson.json, Object.values(SECRETS))
    ).not.toThrow();

    const auditJson = buildExportJsonPayload({
      scope: 'auditLogs',
      clients: [],
      auditLogs: sampleAuditLogs,
      options: { role: 'admin' },
    });
    expect(auditJson.count).toBe(1);

    const auditCsv = buildAuditLogsCsv(sampleAuditLogs, 'admin');
    expect(auditCsv.count).toBe(1);
  });

  it('replaces every password slot with { present, encrypted } markers in browser backups', () => {
    const rawDoc = {
      clientName: 'Demo Store Client',
      credentials: clientWithAllSecrets.credentials,
      unexpectedSecretKey: SECRETS.unexpectedSecret,
    };
    const sanitized = sanitizeClientForBrowserBackup(rawDoc);
    const serialized = JSON.stringify(sanitized);

    expect(() =>
      assertNoSecretsInSerializedExport(serialized, Object.values(SECRETS))
    ).not.toThrow();

    const creds = sanitized.credentials as any;
    expect(creds.gmailPassword).toEqual({ present: true, encrypted: false });
    expect(creds.sallaAccounts[0].mainPassword).toEqual({ present: true, encrypted: false });
    expect(creds.sallaAccounts[0].accessEmails[0].password).toEqual({ present: true, encrypted: true });
    expect(creds.sallaAccounts[0].accessEmails[1].password).toEqual({ present: false, encrypted: false });
    expect(creds.sallaAccounts[1].mainPassword).toEqual({ present: false, encrypted: false });
    expect(creds.socialAccounts[0].password).toEqual({ present: true, encrypted: false });
    expect(creds.adAccessAccounts[0].password).toEqual({ present: true, encrypted: true });
    expect(creds.wordpressSites[0].password).toEqual({ present: true, encrypted: false });
    expect(sanitized.unexpectedSecretKey).toEqual({ present: true, encrypted: false });
  });

  it('excludes soft-deleted clients by default and restricts opt-in strictly to Admin', () => {
    const all = [clientWithAllSecrets, softDeletedClient];
    expect(filterClientsForExport(all, { role: 'admin' })).toHaveLength(1);
    expect(filterClientsForExport(all, { role: 'admin', includeDeleted: true })).toHaveLength(2);
    expect(filterClientsForExport(all, { role: 'account_manager', includeDeleted: true })).toHaveLength(1);
    expect(
      filterClientsForExport(all, { role: 'employee', userDepartments: ['سيو'], includeDeleted: true })
    ).toHaveLength(1);
  });

  it('scopes employee task exports to own department and blocks non-Admin audit exports', () => {
    const seoTasks = filterTasksForExport(
      [clientWithAllSecrets],
      { role: 'employee', userDepartments: ['سيو'] },
      '2026-11-20'
    );
    expect(seoTasks).toHaveLength(1);
    expect(seoTasks[0].category).toBe('seo');

    const seoCsv = buildTasksCsv(
      [clientWithAllSecrets],
      { role: 'employee', userDepartments: ['سيو'] },
      '2026-11-20'
    );
    expect(seoCsv.count).toBe(1);

    const nonAdminAudit = buildAuditLogsCsv(sampleAuditLogs, 'account_manager');
    expect(nonAdminAudit.count).toBe(0);
  });

  it('neutralizes CSV formula injection and omits raw credentials field', () => {
    expect(escapeCsvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe(`"'+SUM(A1:A2)"`);
    expect(escapeCsvCell(SECRETS.sallaAccessCipher)).toBe(`""`);

    const exported = sanitizeClientForExport(clientWithAllSecrets);
    expect('credentials' in exported).toBe(false);
    expect(exported.credentialsSummary.sallaStoresCount).toBe(2);
  });
});

describe('Phase 4 — Backup Snapshot Validator & Dry-Run Restore Planner', () => {
  it('validates an 8-file Phase 0 REST JSON bundle (152 docs) and decodes REST fields', () => {
    const result = validateBackupSnapshot(makePhase0RestBundle());
    expect(result.valid).toBe(true);
    expect(result.format).toBe('rest_api_snapshot');
    expect(result.totalDocuments).toBe(152);
    expect(result.collections).toHaveLength(EXPECTED_BACKUP_COLLECTIONS.length);
    expect(result.missingCollections).toHaveLength(0);

    const decoded = decodeFirestoreRestFields({
      name: { stringValue: 'Demo Client' },
      months: { integerValue: '12' },
      active: { booleanValue: true },
      tags: { arrayValue: { values: [{ stringValue: 'vip' }] } },
      meta: { mapValue: { fields: { score: { doubleValue: 98.5 } } } },
    });
    expect(decoded).toEqual({
      name: 'Demo Client',
      months: 12,
      active: true,
      tags: ['vip'],
      meta: { score: 98.5 },
    });
  });

  it('classifies create/update/skip accurately and emits overwrite + staging warnings', () => {
    const validation = validateBackupSnapshot(makePhase0RestBundle());
    const existing = new Set<string>([
      'clients/doc_1',
      'clients/doc_2',
      'auditLogs/doc_1',
      'auditLogs/doc_2',
    ]);
    const plan = buildDryRunRestorePlan(validation, existing);

    expect(plan.dryRun).toBe(true);
    expect(plan.existingStateChecked).toBe(true);
    expect(plan.totalDocuments).toBe(152);
    expect(plan.counts).toEqual({ create: 148, update: 2, skip: 2 });
    expect(plan.warningEn).toMatch(/overwrites live Firestore data/i);
    expect(plan.warningAr).toMatch(/تكتب فوق البيانات الحية/);
    expect(plan.stagingNoteEn).toMatch(/Phase 5 staging/i);
  });

  it('validates sanitized browser snapshots and flags credential marker preservation', () => {
    const sanitizedClient = sanitizeClientForBrowserBackup({
      clientName: 'Demo Store Client',
      credentials: clientWithAllSecrets.credentials,
    });
    const inAppSnapshot = {
      app: 'Account CRM',
      version: 2,
      format: 'sanitized_browser_snapshot',
      sanitized: true,
      collections: {
        clients: [{ id: 'cli_demo_export', docPath: 'clients/cli_demo_export', ...sanitizedClient }],
        users: [{ id: 'u1', email: 'admin@example.test', role: 'admin' }],
      },
    };

    const validation = validateBackupSnapshot(inAppSnapshot);
    expect(validation.valid).toBe(true);
    expect(validation.format).toBe('in_app_snapshot');
    expect(validation.sanitizedBrowserSnapshot).toBe(true);

    const plan = buildDryRunRestorePlan(validation, new Set(['clients/cli_demo_export']));
    expect(plan.counts).toEqual({ create: 1, update: 1, skip: 0 });
    expect(plan.perCollection.find((c) => c.collection === 'clients')?.preserveCredentialMarkers).toBe(1);
  });

  it('strictly refuses malformed snapshots and prototype pollution keys', () => {
    expect(validateBackupSnapshot('{not valid json').valid).toBe(false);
    expect(validateBackupSnapshot({}).valid).toBe(false);
    expect(
      validateBackupSnapshot({
        'clients.json': { documents: [{ fields: { clientName: { stringValue: 'X' } } }] },
      }).valid
    ).toBe(false);
    expect(
      validateBackupSnapshot({
        'clients.json': {
          documents: [{ name: 'projects/p/databases/d/documents/clients/c1/tasks', fields: {} }],
        },
      }).valid
    ).toBe(false);
    expect(validateBackupSnapshot({ 'clients.json': { documents: 'oops' } }).valid).toBe(false);
    expect(validateBackupSnapshot({ collections: { clients: [{ clientName: 'No ID' }] } }).valid).toBe(false);
    expect(
      validateBackupSnapshot({ collections: { clients_tasks: [{ id: 't1', title: 'No parent' }] } }).valid
    ).toBe(false);
    expect(
      validateBackupSnapshot('{"collections": {"clients": [{"id": "c1", "__proto__": {"polluted": true}}]}}').valid
    ).toBe(false);
  });
});
