#!/usr/bin/env node
/**
 * Account CRM — Staging Database Seed Script (Phase 5)
 *
 * Populates ONLY the isolated `staging` Firestore database with 100% fictional test data:
 *   - 2 fictional clients (STG-01, STG-02)
 *   - 2 fictional users (staging-admin@example.test, staging-seo@example.test)
 *   - Fictional tasks across all 4 departments
 *   - Clearly fake placeholder passwords ("test-only-not-a-real-password")
 *
 * SAFETY BARRIER:
 *   Refuses to run unless FIRESTORE_DATABASE_ID is strictly "staging" (or "staging-*").
 *   Defaults to --dry-run (prints plan, sends zero requests). Pass --apply to write via
 *   Firestore REST API using `gcloud auth print-access-token` (works on Starter Tier, $0).
 *
 * Usage:
 *   node scripts/seed-staging.mjs --dry-run
 *   FIRESTORE_DATABASE_ID=staging node scripts/seed-staging.mjs --apply
 */

import { execSync } from 'node:child_process';

const PRODUCTION_DATABASE_ID = 'ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e';
const PROJECT_ID = process.env.PROJECT_ID || 'sunlit-destiny-mds98';
const DATABASE_ID = (process.env.FIRESTORE_DATABASE_ID || 'staging').trim();

const args = new Set(process.argv.slice(2));
const applyMode = args.has('--apply');

function assertStagingOnly(dbId) {
  const norm = String(dbId || '').trim().toLowerCase();
  if (!norm || norm === PRODUCTION_DATABASE_ID.toLowerCase() || (norm !== 'staging' && !norm.startsWith('staging-'))) {
    console.error(
      `REFUSED: Database "${dbId}" is NOT a staging database. Never run seed-staging.mjs against production.`
    );
    process.exit(1);
  }
}

assertStagingOnly(DATABASE_ID);

const today = new Date().toISOString().split('T')[0];
const nowIso = new Date().toISOString();

const fictionalUsers = [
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

const fictionalClients = [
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
    },
    tasks: [
      {
        id: 'stg_task_a1',
        taskNumber: '1',
        title: '[تجربة] اجتماع الانطلاق واستلام البريف',
        category: 'account_management',
        startDate: '2026-11-01',
        dueDate: '2026-11-05',
        completed: true,
        completedAt: nowIso,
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
        order: 2,
        monthIndex: 1,
      },
      {
        id: 'stg_task_a3',
        taskNumber: '3',
        title: '[تجربة] ربط بكسلات الإعلانات لمتجر سلة',
        category: 'media_buying',
        startDate: '2026-11-18',
        dueDate: today,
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
        startDate: today,
        dueDate: '2026-11-27',
        completed: false,
        priority: 'medium',
        assignedTo: 'أدمن تجريبي (Staging Admin)',
        order: 4,
        monthIndex: 1,
      },
    ],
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
    tasks: [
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
    ],
  },
];

function encodeFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(encodeFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeDoc(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = encodeFirestoreValue(v);
  }
  return { fields };
}

const totalTasks = fictionalClients.reduce((sum, c) => sum + c.tasks.length, 0);

if (!applyMode) {
  console.log('[DRY-RUN] Staging Seed Plan (100% fictional test data)');
  console.log(`  Project ID:   ${PROJECT_ID}`);
  console.log(`  Database ID:  ${DATABASE_ID} (validated staging-only)`);
  console.log(`  Users:        ${fictionalUsers.length} (${fictionalUsers.map((u) => u.email).join(', ')})`);
  console.log(`  Clients:      ${fictionalClients.length} (${fictionalClients.map((c) => c.code).join(', ')})`);
  console.log(`  Tasks:        ${totalTasks} across account_management, seo, media_buying, social_media`);
  console.log('[DRY-RUN] Pass --apply after creating the "staging" database in Firebase Console.');
  process.exit(0);
}

const token = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
if (!token) {
  console.error('ERROR: Unable to obtain gcloud access token. Run "gcloud auth login" first.');
  process.exit(1);
}

const baseUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

async function writeRestDoc(docPath, data) {
  const res = await fetch(`${baseUrl}/${docPath}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(encodeDoc(data)),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed writing ${docPath}: HTTP ${res.status} ${text}`);
  }
}

async function runApply() {
  console.log(`Seeding staging database "${DATABASE_ID}" in project "${PROJECT_ID}"...`);
  for (const user of fictionalUsers) {
    await writeRestDoc(`users/${user.uid}`, user);
  }
  for (const client of fictionalClients) {
    const { tasks, ...clientDoc } = client;
    await writeRestDoc(`clients/${client.id}`, clientDoc);
    for (const task of tasks) {
      await writeRestDoc(`clients/${client.id}/tasks/${task.id}`, task);
    }
  }
  console.log(
    `Staging seed complete: ${fictionalUsers.length} users, ${fictionalClients.length} clients, ${totalTasks} tasks written to "${DATABASE_ID}".`
  );
}

runApply().catch((err) => {
  console.error('Staging seed failed:', err.message);
  process.exit(1);
});
