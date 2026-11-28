import { Client, Role, TaskItem } from '../types';

/**
 * Pure fictional dataset builder for the Staging environment (Phase 5).
 * Contains 100% fictional test data ONLY — zero real client names, emails, phones, or passwords.
 */

export interface StagingSeedUser {
  uid: string;
  name: string;
  email: string;
  role: Role;
  status: 'active';
  departments: string[];
  createdAt: string;
}

export interface StagingSeedDataset {
  meta: {
    environment: 'staging';
    fictionalDataOnly: true;
    generatedAt: string;
  };
  users: StagingSeedUser[];
  clients: Client[];
}

export function buildStagingSeedDataset(referenceDateIso: string = '2026-11-20'): StagingSeedDataset {
  const nowIso = `${referenceDateIso}T09:00:00.000Z`;

  const users: StagingSeedUser[] = [
    {
      uid: 'stg_user_admin',
      name: 'أدمن تجريبي (Staging Admin)',
      email: 'staging-admin@example.test',
      role: 'admin',
      status: 'active',
      departments: ['أكونت مانجمنت', 'سيو', 'ميديا باينج', 'سوشيال ميديا'],
      createdAt: nowIso,
    },
    {
      uid: 'stg_user_employee',
      name: 'موظف سيو تجريبي (Staging SEO)',
      email: 'staging-seo@example.test',
      role: 'employee',
      status: 'active',
      departments: ['سيو'],
      createdAt: nowIso,
    },
  ];

  const alphaTasks: TaskItem[] = [
    {
      id: 'stg_task_a1',
      taskNumber: '1',
      title: '[تجربة] اجتماع الانطلاق واستلام البريف',
      category: 'account_management',
      startDate: '2026-11-01',
      dueDate: '2026-11-05',
      completed: true,
      completedAt: '2026-11-04T12:00:00.000Z',
      priority: 'high',
      assignedTo: 'أدمن تجريبي (Staging Admin)',
      order: 1,
      monthIndex: 1,
    },
    {
      id: 'stg_task_a2',
      taskNumber: '2',
      title: '[تجربة] التدقيق التقني لمحركات البحث (SEO Audit)',
      category: 'seo',
      startDate: '2026-11-10',
      dueDate: '2026-11-12',
      completed: false,
      priority: 'high',
      assignedTo: 'موظف سيو تجريبي (Staging SEO)',
      notes: 'مهمة اختبارية متأخرة لتجربة التصعيد ولوحة العمليات.',
      order: 2,
      monthIndex: 1,
    },
    {
      id: 'stg_task_a3',
      taskNumber: '3',
      title: '[تجربة] ربط بكسلات الإعلانات لمتجر سلة',
      category: 'media_buying',
      startDate: '2026-11-18',
      dueDate: referenceDateIso,
      completed: false,
      priority: 'high',
      assignedTo: 'أدمن تجريبي (Staging Admin)',
      order: 3,
      monthIndex: 1,
    },
    {
      id: 'stg_task_a4',
      taskNumber: '4',
      title: '[تجربة] إعداد خطة المحتوى الشهرية',
      category: 'social_media',
      startDate: '2026-11-20',
      dueDate: '2026-11-27',
      completed: false,
      priority: 'medium',
      assignedTo: 'أدمن تجريبي (Staging Admin)',
      order: 4,
      monthIndex: 1,
    },
  ];

  const betaTasks: TaskItem[] = [
    {
      id: 'stg_task_b1',
      taskNumber: '1',
      title: '[تجربة] مراجعة كلمات مفتاحية للمتجر الاختباري',
      category: 'seo',
      startDate: '2026-11-15',
      dueDate: '2026-11-22',
      completed: false,
      priority: 'medium',
      assignedTo: 'موظف سيو تجريبي (Staging SEO)',
      order: 1,
      monthIndex: 1,
    },
    {
      id: 'stg_task_b2',
      taskNumber: '2',
      title: '[تجربة] مهمة معلّقة بانتظار اعتماد العميل',
      category: 'media_buying',
      startDate: '2026-11-05',
      dueDate: '2026-11-10',
      completed: false,
      priority: 'low',
      assignedTo: 'أدمن تجريبي (Staging Admin)',
      isOnHold: true,
      holdReason: 'بيانات تجريبية — بانتظار اعتماد الميزانية الاختبارية',
      holdStartDate: '2026-11-09',
      holdExpectedResumeDate: '2026-11-28',
      holdBy: 'أدمن تجريبي (Staging Admin)',
      holdByUid: 'stg_user_admin',
      order: 2,
      monthIndex: 1,
    },
  ];

  const clients: Client[] = [
    {
      id: 'stg_client_alpha',
      code: 'STG-01',
      clientName: 'شركة الأفق التجريبي للتجارة (Staging Alpha)',
      clientNumber: '966500000101',
      groupName: 'مجموعة الأفق التجريبية',
      companyName: 'رمّاح - Ramah',
      contract: 'فل باكدج',
      contractDate: '2026-11-01',
      startDate: '2026-11-01',
      durationMonths: 3,
      endDate: '2027-02-01',
      caseStatus: 'نشط',
      notes: 'عميل وهمي بالكامل لأغراض اختبار بيئة Staging فقط.',
      accountManager: 'أدمن تجريبي (Staging Admin)',
      assignedTo: 'stg_user_admin',
      assignedToName: 'أدمن تجريبي (Staging Admin)',
      ownerName: 'أدمن تجريبي (Staging Admin)',
      tasksMaterialized: true,
      tasks: alphaTasks,
      createdAt: nowIso,
      createdBy: 'stg_user_admin',
      lastUpdated: nowIso,
      credentials: {
        gmailEmail: 'staging-alpha-demo@example.test',
        gmailPassword: 'test-only-not-a-real-password',
        gmailDepartment: 'أكونت مانجمنت',
        gmailLastChangedAt: nowIso,
        sallaAccounts: [
          {
            id: 'stg_salla_1',
            storeName: 'متجر الأفق التجريبي (Salla Demo)',
            storeUrl: 'https://staging-alpha.example.test',
            mainEmailOrPhone: 'store-alpha@example.test',
            mainPassword: 'test-only-not-a-real-password',
            department: 'أكونت مانجمنت',
            lastChangedAt: nowIso,
            accessEmails: [
              {
                id: 'stg_salla_access_1',
                email: 'seo-access@example.test',
                password: 'test-only-not-a-real-password',
                department: 'سيو',
                assignedPerson: 'موظف سيو تجريبي (Staging SEO)',
                lastChangedAt: nowIso,
              },
            ],
          },
        ],
        socialAccounts: [
          {
            id: 'stg_social_1',
            platform: 'إنستجرام',
            username: '@staging_alpha_demo',
            password: 'test-only-not-a-real-password',
            department: 'سوشيال ميديا',
            lastChangedAt: nowIso,
          },
        ],
        adAccessAccounts: [
          {
            id: 'stg_ads_1',
            platform: 'Meta Ads (فيسبوك/إنستجرام)',
            email: 'ads-alpha@example.test',
            password: 'test-only-not-a-real-password',
            department: 'ميديا باينج',
            roleOrAccessLevel: 'معلن (Advertiser)',
            lastChangedAt: nowIso,
          },
        ],
        wordpressSites: [
          {
            id: 'stg_wp_1',
            siteUrl: 'https://wp-alpha.example.test',
            adminUrl: 'https://wp-alpha.example.test/wp-admin',
            username: 'staging_wp_user',
            password: 'test-only-not-a-real-password',
            department: 'سيو',
            lastChangedAt: nowIso,
          },
        ],
      },
    },
    {
      id: 'stg_client_beta',
      code: 'STG-02',
      clientName: 'متجر النخبة الاختباري (Staging Beta)',
      clientNumber: '966500000202',
      groupName: 'مجموعة النخبة الاختبارية',
      companyName: 'SYT',
      contract: 'سيو فقط',
      contractDate: '2026-11-05',
      startDate: '2026-11-05',
      durationMonths: 6,
      endDate: '2027-05-05',
      caseStatus: 'نشط',
      notes: 'عميل اختباري ثاني لبيئة Staging فقط.',
      accountManager: 'أدمن تجريبي (Staging Admin)',
      assignedTo: 'stg_user_admin',
      assignedToName: 'أدمن تجريبي (Staging Admin)',
      ownerName: 'أدمن تجريبي (Staging Admin)',
      tasksMaterialized: true,
      tasks: betaTasks,
      createdAt: nowIso,
      createdBy: 'stg_user_admin',
      lastUpdated: nowIso,
      credentials: {
        sallaAccounts: [
          {
            id: 'stg_salla_beta_1',
            storeName: 'متجر النخبة التجريبي',
            storeUrl: 'https://staging-beta.example.test',
            mainEmailOrPhone: 'store-beta@example.test',
            mainPassword: 'test-only-not-a-real-password',
            department: 'أكونت مانجمنت',
            lastChangedAt: nowIso,
            accessEmails: [],
          },
        ],
      },
    },
  ];

  return {
    meta: {
      environment: 'staging',
      fictionalDataOnly: true,
      generatedAt: nowIso,
    },
    users,
    clients,
  };
}
