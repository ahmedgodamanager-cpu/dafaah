import { Client, DepartmentAssignment, ScopedUserProfile, TaskItem } from '../types';

/**
 * Phase 8 Preview-Only Fictional Test Data (IN-MEMORY ONLY).
 *
 * - Zero Firestore writes.
 * - Zero Firebase Auth accounts created.
 * - Zero real staff names, emails, or real credentials invented.
 * - Uses ONLY the two exact canonical clients:
 *     1) Abdullah / Ramah R2 (cli-1794406164146)
 *     2) Soomi Land R1 (cli-soomi-land-r1)
 */

export const PREVIEW_CLIENT_ID_RAMAH_R2 = 'cli-1794406164146';
export const PREVIEW_CLIENT_ID_SOOMI_R1 = 'cli-soomi-land-r1';

export interface FictionalPreviewUser extends ScopedUserProfile {
  id: string;
  uid: string;
  name: string;
  labelAr: string;
  labelEn: string;
  email: string;
  role: 'employee';
  isFictionalPreviewUser: true;
  defaultAssignment: DepartmentAssignment;
}

const PREVIEW_ASSIGNED_AT = '2026-11-21T09:00:00.000Z';
const PREVIEW_APPROVED_AT = '2026-11-21T09:05:00.000Z';

export const FICTIONAL_PREVIEW_USERS: readonly FictionalPreviewUser[] = [
  {
    id: 'preview-test-social-media',
    uid: 'preview-test-social-media',
    name: 'موظف تجريبي — سوشيال ميديا',
    labelAr: 'موظف تجريبي — سوشيال ميديا',
    labelEn: 'Test Employee — Social Media (fictional)',
    email: 'preview-social-media@fictional.local',
    role: 'employee',
    departments: ['قسم السوشيال ميديا'],
    isActive: true,
    isSuspended: false,
    isFictionalPreviewUser: true,
    defaultAssignment: {
      department: 'social_media',
      clientIds: [PREVIEW_CLIENT_ID_RAMAH_R2],
      status: 'approved',
      assignedBy: 'Ahmed (Admin — Preview)',
      assignedAt: PREVIEW_ASSIGNED_AT,
      approvedBy: 'Ahmed (Admin — Preview)',
      approvedAt: PREVIEW_APPROVED_AT,
    },
  },
  {
    id: 'preview-test-seo',
    uid: 'preview-test-seo',
    name: 'موظف تجريبي — سيو',
    labelAr: 'موظف تجريبي — سيو',
    labelEn: 'Test Employee — SEO (fictional)',
    email: 'preview-seo@fictional.local',
    role: 'employee',
    departments: ['قسم السيو'],
    isActive: true,
    isSuspended: false,
    isFictionalPreviewUser: true,
    defaultAssignment: {
      department: 'seo',
      clientIds: [PREVIEW_CLIENT_ID_SOOMI_R1],
      status: 'approved',
      assignedBy: 'Ahmed (Admin — Preview)',
      assignedAt: PREVIEW_ASSIGNED_AT,
      approvedBy: 'Ahmed (Admin — Preview)',
      approvedAt: PREVIEW_APPROVED_AT,
    },
  },
  {
    id: 'preview-test-media-buying',
    uid: 'preview-test-media-buying',
    name: 'موظف تجريبي — ميديا باينج',
    labelAr: 'موظف تجريبي — ميديا باينج',
    labelEn: 'Test Employee — Media Buying (fictional)',
    email: 'preview-media-buying@fictional.local',
    role: 'employee',
    departments: ['قسم الميديا باينج'],
    isActive: true,
    isSuspended: false,
    isFictionalPreviewUser: true,
    defaultAssignment: {
      department: 'media_buying',
      clientIds: [PREVIEW_CLIENT_ID_RAMAH_R2],
      status: 'approved',
      assignedBy: 'Ahmed (Admin — Preview)',
      assignedAt: PREVIEW_ASSIGNED_AT,
      approvedBy: 'Ahmed (Admin — Preview)',
      approvedAt: PREVIEW_APPROVED_AT,
    },
  },
] as const;

export const INITIAL_PREVIEW_ASSIGNMENTS: Record<string, DepartmentAssignment> =
  FICTIONAL_PREVIEW_USERS.reduce<Record<string, DepartmentAssignment>>((acc, u) => {
    acc[u.id] = {
      ...u.defaultAssignment,
      clientIds: [...u.defaultAssignment.clientIds],
    };
    return acc;
  }, {});

/**
 * Fictional preview tasks covering all 3 departments on both canonical clients.
 * Used ONLY in memory during preview-test mode and in Vitest unit tests.
 */
export const FICTIONAL_PREVIEW_TASKS_BY_CLIENT: Record<string, TaskItem[]> = {
  [PREVIEW_CLIENT_ID_RAMAH_R2]: [
    {
      id: 'preview-task-r2-sm-1',
      taskNumber: 'SM-R2-01',
      title: '[تجريبي] خطة محتوى إنستجرام وسناب — عبدالله / رمّاح R2',
      category: 'social_media',
      startDate: '2026-11-18',
      dueDate: '2026-11-25',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف تجريبي — سوشيال ميديا',
      notes: 'مهمة معاينة تجريبية لقسم السوشيال ميديا فقط (fictional preview task)',
    },
    {
      id: 'preview-task-r2-sm-2',
      taskNumber: 'SM-R2-02',
      title: '[تجريبي] تصميم ريلز الأسبوع الثاني — عبدالله / رمّاح R2',
      category: 'social_media',
      startDate: '2026-11-19',
      dueDate: '2026-11-28',
      completed: true,
      completedAt: '2026-11-20T12:00:00.000Z',
      priority: 'medium',
      assignedTo: 'موظف تجريبي — سوشيال ميديا',
    },
    {
      id: 'preview-task-r2-seo-1',
      taskNumber: 'SEO-R2-01',
      title: '[تجريبي] تدقيق كلمات مفتاحية — عبدالله / رمّاح R2',
      category: 'seo',
      startDate: '2026-11-18',
      dueDate: '2026-11-26',
      completed: false,
      priority: 'medium',
      assignedTo: 'موظف تجريبي — سيو',
    },
    {
      id: 'preview-task-r2-mb-1',
      taskNumber: 'MB-R2-01',
      title: '[تجريبي] إطلاق حملة سناب شات إعلانية — عبدالله / رمّاح R2',
      category: 'media_buying',
      startDate: '2026-11-17',
      dueDate: '2026-11-24',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف تجريبي — ميديا باينج',
    },
    {
      id: 'preview-task-r2-mb-2',
      taskNumber: 'MB-R2-02',
      title: '[تجريبي] تحسين تكلفة الاستحواذ Meta Ads — عبدالله / رمّاح R2',
      category: 'media_buying',
      startDate: '2026-11-15',
      dueDate: '2026-11-19',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف تجريبي — ميديا باينج',
    },
  ],
  [PREVIEW_CLIENT_ID_SOOMI_R1]: [
    {
      id: 'preview-task-r1-sm-1',
      taskNumber: 'SM-R1-01',
      title: '[تجريبي] جدول نشر تيك توك — سومي لاند R1',
      category: 'social_media',
      startDate: '2026-11-18',
      dueDate: '2026-11-27',
      completed: false,
      priority: 'medium',
      assignedTo: 'موظف تجريبي — سوشيال ميديا',
    },
    {
      id: 'preview-task-r1-seo-1',
      taskNumber: 'SEO-R1-01',
      title: '[تجريبي] تحسين صفحات المنتجات والـ Meta Tags — سومي لاند R1',
      category: 'seo',
      startDate: '2026-11-16',
      dueDate: '2026-11-25',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف تجريبي — سيو',
    },
    {
      id: 'preview-task-r1-seo-2',
      taskNumber: 'SEO-R1-02',
      title: '[تجريبي] إصلاح الروابط الداخلية وخريطة الموقع — سومي لاند R1',
      category: 'seo',
      startDate: '2026-11-10',
      dueDate: '2026-11-19',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف تجريبي — سيو',
    },
    {
      id: 'preview-task-r1-mb-1',
      taskNumber: 'MB-R1-01',
      title: '[تجريبي] مراجعة ميزانية حملات جوجل الإعلانية — سومي لاند R1',
      category: 'media_buying',
      startDate: '2026-11-18',
      dueDate: '2026-11-26',
      completed: false,
      priority: 'medium',
      assignedTo: 'موظف تجريبي — ميديا باينج',
    },
  ],
};

/**
 * Fictional preview clients (strictly Abdullah / Ramah R2 and Soomi Land R1)
 * with clearly-marked fictional credentials across all 3 departments (NO real passwords).
 */
export const FICTIONAL_PREVIEW_CLIENTS: Client[] = [
  {
    id: PREVIEW_CLIENT_ID_RAMAH_R2,
    code: 'R2',
    clientName: 'Abdullah / Ramah R2',
    clientNumber: 'R2',
    groupName: 'رمّاح - Ramah',
    companyName: 'رمّاح - Ramah',
    contract: 'باقة كاملة',
    startDate: '2026-10-01',
    durationMonths: 3,
    endDate: '2027-01-01',
    caseStatus: 'نشط',
    createdAt: '2026-10-01T00:00:00.000Z',
    accountManager: 'Ikonaccountmanager1',
    tasks: FICTIONAL_PREVIEW_TASKS_BY_CLIENT[PREVIEW_CLIENT_ID_RAMAH_R2],
    credentials: {
      socialAccounts: [
        {
          id: 'preview-cred-r2-sm-ig',
          platform: 'إنستجرام',
          username: '@ramah_r2_fictional_preview',
          department: 'سوشيال ميديا',
          notes: 'حساب معاينة تجريبي لقسم السوشيال ميديا (fictional — no real secret)',
        },
      ],
      adAccessAccounts: [
        {
          id: 'preview-cred-r2-mb-snap',
          platform: 'Snapchat Ads',
          email: 'ads-r2@fictional-preview.local',
          department: 'ميديا باينج',
          roleOrAccessLevel: 'معلن (Advertiser)',
          notes: 'حساب إعلانات تجريبي لقسم الميديا باينج (fictional — no real secret)',
        },
      ],
      wordpressSites: [
        {
          id: 'preview-cred-r2-seo-wp',
          siteUrl: 'https://ramah-r2.fictional.local',
          username: 'seo_r2_preview',
          department: 'سيو',
          notes: 'حساب معاينة تجريبي لقسم السيو (fictional — no real secret)',
        },
      ],
      sallaAccounts: [
        {
          id: 'preview-cred-r2-salla',
          storeName: 'متجر رمّاح R2 (معاينة تجريبية)',
          storeUrl: 'https://ramah-r2-store.fictional.local',
          department: 'أكونت مانجمنت',
          mainEmailOrPhone: 'owner-r2@fictional-preview.local',
          accessEmails: [
            {
              id: 'preview-cred-r2-salla-sm',
              email: 'salla-sm-r2@fictional-preview.local',
              department: 'سوشيال ميديا',
              notes: 'بريد أكسيس تجريبي لقسم السوشيال ميديا',
            },
            {
              id: 'preview-cred-r2-salla-mb',
              email: 'salla-mb-r2@fictional-preview.local',
              department: 'ميديا باينج',
              notes: 'بريد أكسيس تجريبي لقسم الميديا باينج',
            },
            {
              id: 'preview-cred-r2-salla-seo',
              email: 'salla-seo-r2@fictional-preview.local',
              department: 'سيو',
              notes: 'بريد أكسيس تجريبي لقسم السيو',
            },
          ],
        },
      ],
    },
  },
  {
    id: PREVIEW_CLIENT_ID_SOOMI_R1,
    code: 'R1',
    clientName: 'Soomi Land R1',
    clientNumber: 'R1',
    groupName: 'رمّاح - Ramah',
    companyName: 'رمّاح - Ramah',
    contract: 'باقة كاملة',
    startDate: '2026-10-01',
    durationMonths: 3,
    endDate: '2027-01-01',
    caseStatus: 'نشط',
    createdAt: '2026-10-01T00:00:00.000Z',
    accountManager: 'Ikonaccountmanager1',
    tasks: FICTIONAL_PREVIEW_TASKS_BY_CLIENT[PREVIEW_CLIENT_ID_SOOMI_R1],
    credentials: {
      socialAccounts: [
        {
          id: 'preview-cred-r1-sm-tt',
          platform: 'تيك توك',
          username: '@soomi_r1_fictional_preview',
          department: 'سوشيال ميديا',
          notes: 'حساب معاينة تجريبي لقسم السوشيال ميديا (fictional — no real secret)',
        },
      ],
      adAccessAccounts: [
        {
          id: 'preview-cred-r1-mb-meta',
          platform: 'Meta Ads (فيسبوك/إنستجرام)',
          email: 'ads-r1@fictional-preview.local',
          department: 'ميديا باينج',
          roleOrAccessLevel: 'معلن (Advertiser)',
          notes: 'حساب إعلانات تجريبي لقسم الميديا باينج (fictional — no real secret)',
        },
      ],
      wordpressSites: [
        {
          id: 'preview-cred-r1-seo-wp',
          siteUrl: 'https://soomi-r1.fictional.local',
          username: 'seo_r1_preview',
          department: 'سيو',
          notes: 'حساب معاينة تجريبي لقسم السيو (fictional — no real secret)',
        },
      ],
      sallaAccounts: [
        {
          id: 'preview-cred-r1-salla',
          storeName: 'متجر سومي لاند R1 (معاينة تجريبية)',
          storeUrl: 'https://soomi-r1-store.fictional.local',
          department: 'أكونت مانجمنت',
          mainEmailOrPhone: 'owner-r1@fictional-preview.local',
          accessEmails: [
            {
              id: 'preview-cred-r1-salla-seo',
              email: 'salla-seo-r1@fictional-preview.local',
              department: 'سيو',
              notes: 'بريد أكسيس تجريبي لقسم السيو',
            },
            {
              id: 'preview-cred-r1-salla-sm',
              email: 'salla-sm-r1@fictional-preview.local',
              department: 'سوشيال ميديا',
              notes: 'بريد أكسيس تجريبي لقسم السوشيال ميديا',
            },
          ],
        },
      ],
    },
  },
];

/**
 * Merges live in-memory clients with the clearly-marked fictional preview tasks & credentials
 * ONLY while Ahmed is actively previewing a fictional test user.
 * Never mutates the input array and NEVER writes to Firestore.
 */
export function mergePreviewTestClients(liveClients: readonly Client[]): Client[] {
  const result: Client[] = liveClients.map((client) => {
    const previewMatch = FICTIONAL_PREVIEW_CLIENTS.find(
      (pc) =>
        pc.id === client.id ||
        (pc.code && String(client.code || '').trim().toUpperCase() === pc.code)
    );

    if (!previewMatch) return client;

    const existingTaskIds = new Set((client.tasks || []).map((t) => t.id));
    const mergedTasks = [
      ...(client.tasks || []),
      ...previewMatch.tasks.filter((pt) => !existingTaskIds.has(pt.id)),
    ];

    const liveCreds = client.credentials || {};
    const previewCreds = previewMatch.credentials || {};

    return {
      ...client,
      tasks: mergedTasks,
      credentials: {
        ...liveCreds,
        socialAccounts: [
          ...(liveCreds.socialAccounts || []),
          ...(previewCreds.socialAccounts || []),
        ],
        adAccessAccounts: [
          ...(liveCreds.adAccessAccounts || []),
          ...(previewCreds.adAccessAccounts || []),
        ],
        wordpressSites: [
          ...(liveCreds.wordpressSites || []),
          ...(previewCreds.wordpressSites || []),
        ],
        sallaAccounts: [
          ...(liveCreds.sallaAccounts || []),
          ...(previewCreds.sallaAccounts || []),
        ],
      },
    };
  });

  // If either of the two canonical clients is not present in liveClients, include its fictional seed in memory
  for (const previewClient of FICTIONAL_PREVIEW_CLIENTS) {
    const alreadyPresent = result.some(
      (c) =>
        c.id === previewClient.id ||
        (previewClient.code && String(c.code || '').trim().toUpperCase() === previewClient.code)
    );
    if (!alreadyPresent) {
      result.push({
        ...previewClient,
        tasks: [...previewClient.tasks],
      });
    }
  }

  return result;
}
