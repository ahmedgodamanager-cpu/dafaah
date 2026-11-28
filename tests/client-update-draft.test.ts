import { describe, expect, it } from 'vitest';
import { Client } from '../src/types';
import {
  assertDraftInputHasNoCredentials,
  buildClientUpdateDraftInput,
  buildFallbackArabicClientUpdateDraft,
} from '../src/utils/clientUpdateDraft';

const SECRET_FIXTURES = [
  'SallaMainPass#9988!',
  'SallaAccessPass#7766!',
  'salla_live_api_token_secret_XYZ_999',
  'enc:v1:ZmFrZUNpcGhlcnRleHRQYXlsb2FkMTIzNDU2Nzg5MA==',
  'GmailSuperSecret#2026',
  'SocialPass#4455',
  'AdPass#3344',
  'WpAdminPass#2233',
  'secret-store@example.test',
  'owner-private@gmail.test',
  '0559998877',
  'portal-secret-token-12345678901234567890123456789012',
];

function buildClientWithFullCredentials(): Client {
  return {
    id: 'fictional-cred-client',
    code: 'FCT-99',
    clientName: 'متجر الأفق التجريبي',
    clientNumber: '0559998877',
    groupName: 'مجموعة تجريبية',
    companyName: 'رمّاح - Ramah',
    contract: 'باقة شاملة',
    contractDate: '2026-09-01',
    caseStatus: 'نشط',
    startDate: '2026-09-01',
    endDate: '2027-03-01',
    durationMonths: 6,
    createdAt: '2026-09-01T00:00:00Z',
    gmailEmail: 'owner-private@gmail.test',
    portalToken: 'portal-secret-token-12345678901234567890123456789012',
    credentials: {
      gmailEmail: 'owner-private@gmail.test',
      gmailPassword: 'GmailSuperSecret#2026',
      gmailRecovery: 'recovery@example.test',
      sallaAccounts: [
        {
          id: 'salla-1',
          storeName: 'متجر الأفق سلة',
          authMethod: 'api_token',
          mainEmailOrPhone: 'secret-store@example.test',
          mainPassword: 'SallaMainPass#9988!',
          apiToken: 'enc:v1:ZmFrZUNpcGhlcnRleHRQYXlsb2FkMTIzNDU2Nzg5MA==',
          accessEmails: [
            {
              id: 'acc-1',
              email: 'secret-store@example.test',
              password: 'SallaAccessPass#7766!',
              department: 'أكونت مانجمنت',
            },
          ],
        },
        {
          id: 'salla-2',
          storeName: 'متجر الأفق الاحتياطي',
          authMethod: 'api_token',
          apiToken: 'salla_live_api_token_secret_XYZ_999',
        },
      ],
      socialAccounts: [
        {
          id: 'soc-1',
          platform: 'إنستجرام',
          username: 'ofoq_secret_user',
          password: 'SocialPass#4455',
        },
      ],
      adAccessAccounts: [
        {
          id: 'ad-1',
          platform: 'Snapchat Ads',
          email: 'ads@example.test',
          password: 'AdPass#3344',
        },
      ],
      wordpressSites: [
        {
          id: 'wp-1',
          siteUrl: 'https://ofoq.example.test',
          username: 'wp_admin_secret',
          password: 'WpAdminPass#2233',
        },
      ],
    },
    tasks: [
      {
        id: 't-done',
        taskNumber: 'T-01',
        title: 'إعداد خطة المحتوى الشهرية',
        category: 'social_media',
        startDate: '2026-11-01',
        dueDate: '2026-11-10',
        completed: true,
        completedAt: '2026-11-09',
      },
      {
        id: 't-progress',
        taskNumber: 'T-02',
        title: 'تحسين سرعة صفحات المنتجات',
        category: 'seo',
        startDate: '2026-11-15',
        dueDate: '2026-11-23',
        completed: false,
      },
      {
        id: 't-overdue',
        taskNumber: 'T-03',
        title: 'إطلاق حملة المبيعات الموسمية',
        category: 'media_buying',
        startDate: '2026-11-01',
        dueDate: '2026-11-12',
        completed: false,
        notes: 'بانتظار تحديث العروض والأسعار النهائية',
      },
      {
        id: 't-hold',
        taskNumber: 'T-04',
        title: 'تصوير المنتجات الجديدة',
        category: 'social_media',
        startDate: '2026-11-05',
        dueDate: '2026-11-14',
        completed: false,
        isOnHold: true,
        holdReason: 'بانتظار وصول العينات من المستودع',
      },
      {
        id: 't-upcoming',
        taskNumber: 'T-05',
        title: 'تقرير الأداء الشهري ليناير',
        category: 'account_management',
        startDate: '2026-11-25',
        dueDate: '2026-12-05',
        completed: false,
      },
    ],
  };
}

describe('Phase 7 — Client Update Draft Input & Fallback (strictly credential-free)', () => {
  it('builds draft input strictly from task data with ZERO credentials, passwords, apiTokens, or enc:v1: strings', () => {
    const client = buildClientWithFullCredentials();
    const draftInput = buildClientUpdateDraftInput(client, new Date('2026-11-20T10:00:00Z'));

    // Runtime security guard must pass with all secrets explicitly listed
    expect(() => assertDraftInputHasNoCredentials(draftInput, SECRET_FIXTURES)).not.toThrow();

    const serialized = JSON.stringify(draftInput);
    for (const secret of SECRET_FIXTURES) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toContain('credentials');
    expect(serialized).not.toContain('sallaAccounts');
    expect(serialized).not.toContain('apiToken');
    expect(serialized).not.toContain('enc:v1:');

    // Task data must be accurately categorized
    expect(draftInput.completedTasks).toHaveLength(1);
    expect(draftInput.inProgressTasks).toHaveLength(1);
    expect(draftInput.overdueTasks).toHaveLength(1);
    expect(draftInput.overdueTasks[0].reason).toContain('تحديث العروض');
    expect(draftInput.holdStatus.heldTasks).toHaveLength(1);
    expect(draftInput.holdStatus.heldTasks[0].reason).toContain('وصول العينات');
    expect(draftInput.upcomingTasks).toHaveLength(1);
    expect(draftInput.summaryMetrics.totalTasks).toBe(5);
  });

  it('generates a clean, structured Arabic fallback draft containing task status & hold reasons with ZERO credentials', () => {
    const client = buildClientWithFullCredentials();
    const draftInput = buildClientUpdateDraftInput(client, new Date('2026-11-20T10:00:00Z'));
    const arabicDraft = buildFallbackArabicClientUpdateDraft(draftInput);

    expect(arabicDraft).toContain('متجر الأفق التجريبي');
    expect(arabicDraft).toContain('إعداد خطة المحتوى الشهرية');
    expect(arabicDraft).toContain('تحسين سرعة صفحات المنتجات');
    expect(arabicDraft).toContain('إطلاق حملة المبيعات الموسمية');
    expect(arabicDraft).toContain('بانتظار تحديث العروض');
    expect(arabicDraft).toContain('تصوير المنتجات الجديدة');
    expect(arabicDraft).toContain('بانتظار وصول العينات');
    expect(arabicDraft).toContain('تقرير الأداء الشهري ليناير');

    for (const secret of SECRET_FIXTURES) {
      expect(arabicDraft).not.toContain(secret);
    }
  });

  it('rejects any object that tries to smuggle credential keys or enc:v1: ciphertext', () => {
    expect(() =>
      assertDraftInputHasNoCredentials({
        clientName: 'test',
        apiToken: 'secret',
      })
    ).toThrow(/SECURITY_VIOLATION/);

    expect(() =>
      assertDraftInputHasNoCredentials({
        clientName: 'test',
        note: 'enc:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      })
    ).toThrow(/SECURITY_VIOLATION/);
  });
});
