import { describe, expect, it } from 'vitest';
import { Client, TaskItem } from '../src/types';
import { detectRecurringDelayPatterns } from '../src/utils/delayPatterns';

const REF_DATE = '2026-11-20';

function makeTask(overrides: Partial<TaskItem>): TaskItem {
  return {
    id: overrides.id || 't-1',
    taskNumber: overrides.taskNumber || 'T-01',
    title: overrides.title || 'مهمة تجريبية',
    category: overrides.category || 'account_management',
    startDate: overrides.startDate || '2026-10-01',
    dueDate: overrides.dueDate || '2026-11-25',
    completed: overrides.completed ?? false,
    ...overrides,
  };
}

function makeClient(overrides: Partial<Client>): Client {
  return {
    id: overrides.id || 'fictional-cli-1',
    code: overrides.code || 'TST-01',
    clientName: overrides.clientName || 'متجر تجريبي',
    clientNumber: '0500000000',
    groupName: 'تجريبي',
    companyName: 'رمّاح - Ramah',
    contract: 'باقة تجريبية',
    contractDate: '2026-09-01',
    caseStatus: overrides.caseStatus || 'نشط',
    startDate: '2026-09-01',
    endDate: '2027-03-01',
    durationMonths: 6,
    createdAt: '2026-09-01T00:00:00Z',
    tasks: overrides.tasks || [],
    ...overrides,
  };
}

describe('Phase 7 — Recurring Delay Pattern Detection (fictional data)', () => {
  it('produces zero false positives when all tasks are on track, completed, or formally on Hold', () => {
    const clients: Client[] = [
      makeClient({
        id: 'fictional-ontrack',
        clientName: 'عميل منضبط (تجريبي)',
        tasks: [
          makeTask({
            id: 'ok-1',
            title: 'تقرير الأداء الشهري',
            category: 'account_management',
            dueDate: '2026-11-28',
            completed: false,
          }),
          makeTask({
            id: 'ok-2',
            title: 'مراجعة كلمات السيو',
            category: 'seo',
            dueDate: '2026-10-15',
            completed: true,
            completedAt: '2026-10-14',
          }),
          makeTask({
            id: 'held-1',
            title: 'تجهيز الحملة الإعلانية',
            category: 'media_buying',
            dueDate: '2026-09-10',
            completed: false,
            isOnHold: true,
            holdReason: 'بانتظار اعتماد الميزانية من العميل',
          }),
        ],
      }),
      makeClient({
        id: 'fictional-deleted',
        clientName: 'عميل محذوف (تجريبي)',
        isDeleted: true,
        tasks: [
          makeTask({
            id: 'del-1',
            title: 'مهمة قديمة',
            category: 'seo',
            dueDate: '2026-09-01',
            completed: false,
          }),
          makeTask({
            id: 'del-2',
            title: 'مهمة قديمة',
            category: 'seo',
            dueDate: '2026-10-01',
            completed: false,
          }),
        ],
      }),
    ];

    const findings = detectRecurringDelayPatterns(clients, { referenceDate: REF_DATE });
    expect(findings).toHaveLength(0);
  });

  it('detects Pattern 1: same client with overdue tasks in 2 or more consecutive months', () => {
    const client = makeClient({
      id: 'fictional-consec',
      clientName: 'متجر المدار (تجريبي)',
      tasks: [
        makeTask({
          id: 'c-sep',
          title: 'إعداد خطة سبتمبر',
          category: 'account_management',
          dueDate: '2026-09-15',
          completed: false,
        }),
        makeTask({
          id: 'c-oct',
          title: 'تقرير أكتوبر',
          category: 'account_management',
          dueDate: '2026-10-18',
          completed: false,
        }),
        makeTask({
          id: 'c-nov',
          title: 'مراجعة نوفمبر',
          category: 'account_management',
          dueDate: '2026-11-10',
          completed: false,
        }),
      ],
    });

    const findings = detectRecurringDelayPatterns([client], { referenceDate: REF_DATE });
    const consec = findings.find((f) => f.type === 'consecutive_months_client');
    expect(consec).toBeDefined();
    expect(consec?.clientId).toBe('fictional-consec');
    expect(consec?.count).toBe(3);
    expect(consec?.exampleTasks.length).toBeGreaterThanOrEqual(2);
  });

  it('detects Pattern 2: same task title and department repeatedly overdue', () => {
    const clients: Client[] = [
      makeClient({
        id: 'fictional-a',
        clientName: 'عميل أ (تجريبي)',
        tasks: [
          makeTask({
            id: 'rep-1',
            title: 'تقرير السيو الشهري',
            category: 'seo',
            dueDate: '2026-10-25',
            completed: false,
          }),
        ],
      }),
      makeClient({
        id: 'fictional-b',
        clientName: 'عميل ب (تجريبي)',
        tasks: [
          makeTask({
            id: 'rep-2',
            title: 'تقرير السيو الشهري',
            category: 'seo',
            dueDate: '2026-11-05',
            completed: false,
          }),
        ],
      }),
    ];

    const findings = detectRecurringDelayPatterns(clients, { referenceDate: REF_DATE });
    const repeated = findings.find((f) => f.type === 'repeated_task_or_dept');
    expect(repeated).toBeDefined();
    expect(repeated?.department).toBe('seo');
    expect(repeated?.count).toBe(2);
    expect(repeated?.exampleTasks).toHaveLength(2);
  });

  it('detects Pattern 3: tasks that slipped past their due date more than once', () => {
    const client = makeClient({
      id: 'fictional-slip',
      clientName: 'عميل انزلاق المواعيد (تجريبي)',
      tasks: [
        makeTask({
          id: 'slip-1',
          title: 'إطلاق حملة سناب شات',
          category: 'media_buying',
          dueDate: '2026-11-01',
          completed: false,
          escalationHistory: [
            { id: 'e1', level: 2, at: '2026-11-03T09:00:00Z', action: 'escalated' },
            { id: 'e2', level: 3, at: '2026-11-10T09:00:00Z', action: 'escalated' },
          ],
        }),
        makeTask({
          id: 'slip-2',
          title: 'تصميم بنرات الموسم',
          category: 'social_media',
          dueDate: '2026-11-12',
          completed: false,
          comments: [
            { id: 'cm1', text: 'تم تأجيل الموعد للأسبوع القادم', createdBy: 'tester', createdAt: '2026-11-02' },
            { id: 'cm2', text: 'تعديل موعد التسليم مرة أخرى', createdBy: 'tester', createdAt: '2026-11-09' },
          ],
        }),
      ],
    });

    const findings = detectRecurringDelayPatterns([client], { referenceDate: REF_DATE });
    const slips = findings.find((f) => f.type === 'multiple_due_date_slips');
    expect(slips).toBeDefined();
    expect(slips?.clientId).toBe('fictional-slip');
    expect(slips?.count).toBe(2);
  });

  it('detects Pattern 4: departments whose overdue rate stays above threshold', () => {
    const client = makeClient({
      id: 'fictional-dept',
      clientName: 'عميل قسم السوشيال (تجريبي)',
      tasks: [
        makeTask({ id: 'sm-1', title: 'خطة محتوى 1', category: 'social_media', dueDate: '2026-11-01', completed: false }),
        makeTask({ id: 'sm-2', title: 'تصميم ريلز 2', category: 'social_media', dueDate: '2026-11-04', completed: false }),
        makeTask({ id: 'sm-3', title: 'جدولة نشر 3', category: 'social_media', dueDate: '2026-11-29', completed: false }),
        makeTask({ id: 'seo-1', title: 'مهمة سيو منجزة 1', category: 'seo', dueDate: '2026-11-05', completed: true }),
        makeTask({ id: 'seo-2', title: 'مهمة سيو قادمة 2', category: 'seo', dueDate: '2026-11-28', completed: false }),
      ],
    });

    const findings = detectRecurringDelayPatterns([client], {
      referenceDate: REF_DATE,
      departmentOverdueThreshold: 25,
      minDepartmentTasks: 2,
    });

    const deptFinding = findings.find((f) => f.type === 'high_department_overdue_rate');
    expect(deptFinding).toBeDefined();
    expect(deptFinding?.department).toBe('social_media');
    expect(deptFinding?.ratePercent).toBe(67);
    // SEO has 0% overdue and must not be flagged
    expect(findings.some((f) => f.type === 'high_department_overdue_rate' && f.department === 'seo')).toBe(false);
  });
});
