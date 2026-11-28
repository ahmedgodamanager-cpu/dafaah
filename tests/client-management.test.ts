import { describe, expect, it } from 'vitest';
import type { Client, ScopedUserProfile, TaskItem } from '../src/types';
import { normalizeClientDoc } from '../src/utils/taskStore';
import { resolveTaskOrClientAssignee } from '../src/utils/clientContact';
import {
  canViewClientInDepartmentScope,
  countVisibleCredentials,
  filterClientsByDepartmentScope,
  filterCredentialsByDepartmentScope,
  filterTasksByDepartmentScope,
} from '../src/utils/departmentScope';
import {
  CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS,
  NO_CONTRACT_DURATION_LABEL,
  NOT_ASSIGNED_LABEL_AR,
  NOT_ASSIGNED_OPTION_LABEL,
  TRANSFER_DEPARTMENT_ROLE_OPTIONS,
  TransferCandidateUser,
  applyClientTransferToTasks,
  applyDepartmentAssignmentToTasks,
  buildDepartmentAssignmentAuditField,
  buildTransferAuditField,
  buildTransferConfirmationData,
  filterAllowedTransferUsers,
  getRecordedContractInfo,
  isAllowedTransferDepartmentRole,
  resolveDepartmentResponsibleForTask,
  validateClientDepartmentAssignmentChange,
} from '../src/utils/clientManagement';

const EXISTING_USERS: TransferCandidateUser[] = [
  {
    id: 'uid-ahmed',
    name: 'Ahmed Goda',
    email: 'ahmedgoda.manager@gmail.com',
    role: 'admin',
    departments: [],
    isActive: true,
  },
  {
    id: 'uid-ikon',
    name: 'Ikonaccountmanager1',
    email: 'ikon@ramah.example',
    role: 'employee',
    rawRole: 'member',
    departments: [],
    isActive: true,
  },
];

const USERS_MAP: Record<string, string> = {
  'uid-ahmed': 'Ahmed Goda',
  'uid-ikon': 'Ikonaccountmanager1',
};

function makeClient(overrides: Partial<Client> = {}): Client {
  return {
    id: 'cli-1794406164146',
    code: 'R2',
    clientName: 'عبد الله',
    clientNumber: '+966546226600',
    groupName: 'عبد الله - R2',
    companyName: 'رمّاح - Ramah',
    contract: 'فل باكدج',
    startDate: '2026-11-12',
    durationMonths: 1,
    hasRecordedDurationMonths: false,
    endDate: '',
    caseStatus: 'جديد',
    createdAt: '2026-11-12',
    createdBy: 'uid-ikon',
    ownerName: 'Ikonaccountmanager1',
    assignedTo: 'Ikonaccountmanager1',
    assignedToName: 'Ikonaccountmanager1',
    accountManager: 'Ikonaccountmanager1',
    tasks: [
      {
        id: 't-acc-1',
        taskNumber: 'W1-ACC-01',
        title: 'استلام البريف',
        category: 'account_management',
        startDate: '2026-11-12',
        dueDate: '2026-11-14',
        completed: false,
        assignedTo: 'Ikonaccountmanager1',
      },
      {
        id: 't-sm-1',
        taskNumber: 'W1-SM-01',
        title: 'خطة السوشيال ميديا',
        category: 'social_media',
        startDate: '2026-11-12',
        dueDate: '2026-11-15',
        completed: false,
        assignedTo: 'Ikonaccountmanager1',
      },
      {
        id: 't-seo-1',
        taskNumber: 'W1-SEO-01',
        title: 'فحص السيو',
        category: 'seo',
        startDate: '2026-11-12',
        dueDate: '2026-11-16',
        completed: false,
        assignedTo: 'Ikonaccountmanager1',
      },
      {
        id: 't-mb-1',
        taskNumber: 'W1-MB-01',
        title: 'إطلاق الحملة الإعلانية',
        category: 'media_buying',
        startDate: '2026-11-12',
        dueDate: '2026-11-17',
        completed: false,
        assignedTo: 'Ikonaccountmanager1',
      },
    ],
    ...overrides,
  };
}

describe('Client Management — (a) Contract duration display', () => {
  it('displays recorded contractStartDate, contractEndDate, and contractDurationDays verbatim', () => {
    const client = makeClient({
      contractStartDate: '2026-11-10',
      contractEndDate: '2026-12-10',
      contractDurationDays: 30,
    });
    const info = getRecordedContractInfo(client);
    expect(info.hasRecordedDuration).toBe(true);
    expect(info.startDate).toBe('2026-11-10');
    expect(info.endDate).toBe('2026-12-10');
    expect(info.durationDays).toBe(30);
    expect(info.displayLabel).toContain('30 يوم');
    expect(info.displayLabel).toContain('2026/11/10');
    expect(info.displayLabel).toContain('2026/12/10');
  });

  it('displays legacy recorded startDate/endDate/durationMonths verbatim when explicitly stored', () => {
    const normalized = normalizeClientDoc(
      {
        code: 'R1',
        clientName: 'Soomi land English',
        startDate: '2026-11-10',
        endDate: '2026-12-10',
        durationMonths: 1,
      },
      'cli-soomi-land-r1'
    );
    expect(normalized).not.toBeNull();
    expect(normalized?.hasRecordedDurationMonths).toBe(true);
    const info = getRecordedContractInfo(normalized);
    expect(info.hasRecordedDuration).toBe(true);
    expect(info.startDate).toBe('2026-11-10');
    expect(info.endDate).toBe('2026-12-10');
    expect(info.durationMonths).toBe(1);
    expect(info.durationDays).toBeNull();
  });

  it('shows explicit "مدة العقد غير مسجلة" and never invents dates when raw Firestore doc has no contract duration', () => {
    // Even though normalizeClientDoc defaults durationMonths to 1 for legacy matrix compatibility,
    // hasRecordedDurationMonths is false so contract duration MUST NOT be fabricated.
    const normalized = normalizeClientDoc(
      {
        code: 'R2',
        clientName: 'عبد الله',
        clientNumber: '+966546226600',
        startDate: '2026-11-12',
      },
      'cli-1794406164146'
    );
    expect(normalized).not.toBeNull();
    expect(normalized?.hasRecordedDurationMonths).toBe(false);

    const info = getRecordedContractInfo(normalized);
    expect(info.hasRecordedDuration).toBe(false);
    expect(info.startDate).toBeNull();
    expect(info.endDate).toBeNull();
    expect(info.durationDays).toBeNull();
    expect(info.durationMonths).toBeNull();
    expect(info.workStartDateOnly).toBe('2026-11-12');
    expect(info.displayLabel).toBe(NO_CONTRACT_DURATION_LABEL);
  });
});

describe('Client Management — (b) Transfer confirmation data', () => {
  it('builds complete confirmation payload with client name/code, OLD assignee+dept, and NEW assignee+dept', () => {
    const client = makeClient();
    const result = buildTransferConfirmationData({
      client,
      targetUserId: 'uid-ahmed',
      targetDepartmentRole: 'admin',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.confirmation.clientId).toBe('cli-1794406164146');
    expect(result.confirmation.clientName).toBe('عبد الله');
    expect(result.confirmation.clientCode).toBe('R2');
    expect(result.confirmation.oldAssignee.name).toBe('Ikonaccountmanager1');
    expect(result.confirmation.oldAssignee.departmentRole).toBe('employee');
    expect(result.confirmation.newAssignee.name).toBe('Ahmed Goda');
    expect(result.confirmation.newAssignee.departmentRole).toBe('admin');
    expect(result.confirmation.affectedTaskCount).toBe(4);

    const auditField = buildTransferAuditField(result.confirmation, '2026-11-22T10:00:00.000Z');
    expect(auditField).toContain('عبد الله (R2)');
    expect(auditField).toContain('from=Ikonaccountmanager1');
    expect(auditField).toContain('to=Ahmed Goda');
    expect(auditField).toContain('2026-11-22T10:00:00.000Z');
  });
});

describe('Client Management — (c) Allowed users & roles/departments enforcement', () => {
  it('filters strictly to existing active non-fictional staff users (Ahmed Goda & Ikonaccountmanager1)', () => {
    const mixed: TransferCandidateUser[] = [
      ...EXISTING_USERS,
      {
        id: 'uid-pending',
        name: 'Pending User',
        email: 'pending@example.com',
        role: 'pending',
        isActive: false,
      },
      {
        id: 'uid-portal',
        name: 'Portal Visitor',
        email: 'portal@example.com',
        role: 'client_portal',
        isActive: true,
      },
      {
        id: 'uid-fictional',
        name: 'Preview Fake User',
        email: 'fake@preview.local',
        role: 'employee',
        isActive: true,
        isFictionalPreviewUser: true,
      },
    ];

    const allowed = filterAllowedTransferUsers(mixed);
    expect(allowed.map((u) => u.id)).toEqual(['uid-ahmed', 'uid-ikon']);
  });

  it('rejects transfers to non-existent / invented users and rejects invalid roles/departments', () => {
    const client = makeClient();

    const invalidUser = buildTransferConfirmationData({
      client,
      targetUserId: 'uid-invented-staff',
      targetDepartmentRole: 'account_manager',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(invalidUser.ok).toBe(false);

    const invalidRole = buildTransferConfirmationData({
      client,
      targetUserId: 'uid-ahmed',
      targetDepartmentRole: 'super_ceo_invented',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(invalidRole.ok).toBe(false);

    expect(TRANSFER_DEPARTMENT_ROLE_OPTIONS.map((o) => o.value)).toEqual([
      'admin',
      'account_manager',
      'social_media',
      'seo',
      'media_buying',
      'employee',
    ]);
    expect(isAllowedTransferDepartmentRole('social_media')).toBe(true);
    expect(isAllowedTransferDepartmentRole('seo')).toBe(true);
    expect(isAllowedTransferDepartmentRole('media_buying')).toBe(true);
    expect(isAllowedTransferDepartmentRole('unknown_dept')).toBe(false);
  });
});

describe('Client Management — (d) Task assignee follows client transfer & preserves department scoping', () => {
  it('updates ALL client tasks to follow new assignee on whole-client transfer (Admin / Account Manager / Employee)', () => {
    const client = makeClient();
    const { tasks, updatedCount } = applyClientTransferToTasks(client.tasks, {
      targetUserName: 'Ahmed Goda',
      targetDepartmentRole: 'admin',
    });

    expect(updatedCount).toBe(4);
    expect(tasks.every((t) => t.assignedTo === 'Ahmed Goda')).toBe(true);

    const transferredClient: Client = {
      ...client,
      createdBy: 'uid-ahmed',
      ownerName: 'Ahmed Goda',
      assignedTo: 'Ahmed Goda',
      assignedToName: 'Ahmed Goda',
      accountManager: 'Ahmed Goda',
      assignedDepartment: 'admin',
      tasks,
    };

    // Operations Kanban & Follow-up resolve the new assignee for every task
    for (const task of transferredClient.tasks) {
      expect(resolveTaskOrClientAssignee(transferredClient, task, USERS_MAP)).toBe('Ahmed Goda');
    }
  });

  it('scopes task reassignment to only matching department tasks when transferring with a specific department, and preserves department-scoped visibility', () => {
    const client = makeClient();
    const { tasks, updatedCount } = applyClientTransferToTasks(client.tasks, {
      targetUserName: 'Ahmed Goda',
      targetDepartmentRole: 'social_media',
    });

    // Only the social_media task updates; other departments keep their existing assignee
    expect(updatedCount).toBe(1);
    const smTask = tasks.find((t) => t.id === 't-sm-1') as TaskItem;
    const seoTask = tasks.find((t) => t.id === 't-seo-1') as TaskItem;
    const mbTask = tasks.find((t) => t.id === 't-mb-1') as TaskItem;
    expect(smTask.assignedTo).toBe('Ahmed Goda');
    expect(seoTask.assignedTo).toBe('Ikonaccountmanager1');
    expect(mbTask.assignedTo).toBe('Ikonaccountmanager1');

    // Approved Social Media department employee assigned to R2 sees ONLY social_media tasks
    const transferredClient: Client = { ...client, tasks };
    const approvedSocialEmp: ScopedUserProfile = {
      uid: 'uid-ikon',
      role: 'employee',
      departmentAssignment: {
        department: 'social_media',
        clientIds: ['cli-1794406164146'],
        status: 'approved',
      },
    };
    const scopedClients = filterClientsByDepartmentScope([transferredClient], approvedSocialEmp);
    expect(scopedClients).toHaveLength(1);
    expect(scopedClients[0].tasks.map((t) => t.category)).toEqual(['social_media']);
    expect(
      filterTasksByDepartmentScope(transferredClient.tasks, approvedSocialEmp, transferredClient).map(
        (t) => t.id
      )
    ).toEqual(['t-sm-1']);

    // Pending department employee still sees NOTHING (pending-approval flow intact)
    const pendingSocialEmp: ScopedUserProfile = {
      uid: 'uid-pending-sm',
      role: 'employee',
      departmentAssignment: {
        department: 'social_media',
        clientIds: ['cli-1794406164146'],
        status: 'pending',
      },
    };
    expect(filterClientsByDepartmentScope([transferredClient], pendingSocialEmp)).toEqual([]);
  });
});

describe('Client Management — (e) Contract "not recorded" handling for unverified default 1 month', () => {
  it('never displays Abdullah default 1 month without endDate as recorded, while showing Soomi legacy 1 month with endDate as recorded', () => {
    // Abdullah with bare default durationMonths: 1 and no endDate -> NOT verified
    const abdullahDefault = normalizeClientDoc(
      {
        code: 'R2',
        clientName: 'عبد الله',
        clientNumber: '+966546226600',
        startDate: '2026-11-12',
        durationMonths: 1,
        endDate: '',
      },
      'cli-1794406164146'
    );
    expect(abdullahDefault?.hasRecordedDurationMonths).toBe(false);
    const abdullahInfo = getRecordedContractInfo(abdullahDefault);
    expect(abdullahInfo.hasRecordedDuration).toBe(false);
    expect(abdullahInfo.displayLabel).toBe(NO_CONTRACT_DURATION_LABEL);
    expect(abdullahInfo.workStartDateOnly).toBe('2026-11-12');

    // Unverified raw object where hasRecordedDurationMonths is omitted
    const unverifiedClient = makeClient({
      durationMonths: 1,
      hasRecordedDurationMonths: undefined,
      endDate: '2026-12-12',
    });
    expect(getRecordedContractInfo(unverifiedClient).hasRecordedDuration).toBe(false);
    expect(getRecordedContractInfo(unverifiedClient).displayLabel).toBe(NO_CONTRACT_DURATION_LABEL);

    // Soomi legacy 1 month 2026-11-10 to 2026-12-10 IS recorded
    const soomiRecorded = normalizeClientDoc(
      {
        code: 'R1',
        clientName: 'Soomi land English',
        clientNumber: '+966 53 641 3541',
        startDate: '2026-11-10',
        endDate: '2026-12-10',
        durationMonths: 1,
      },
      'cli-soomi-land-r1'
    );
    expect(soomiRecorded?.hasRecordedDurationMonths).toBe(true);
    const soomiInfo = getRecordedContractInfo(soomiRecorded);
    expect(soomiInfo.hasRecordedDuration).toBe(true);
    expect(soomiInfo.durationMonths).toBe(1);
    expect(soomiInfo.startDate).toBe('2026-11-10');
    expect(soomiInfo.endDate).toBe('2026-12-10');
    expect(soomiInfo.displayLabel).toContain('1 شهر');
  });
});

describe('Client Management — (f) Per-client, per-department assignment helpers & allowlist', () => {
  it('defines the exact 4 departments with Arabic labels and empty Not assigned option', () => {
    expect(CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((o) => o.key)).toEqual([
      'account_manager',
      'social_media',
      'seo',
      'media_buying',
    ]);
    expect(CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((o) => o.labelAr)).toEqual([
      'الأكونت مانجمنت',
      'السوشيال ميديا',
      'السيو',
      'الميديا باينج',
    ]);
    expect(NOT_ASSIGNED_LABEL_AR).toBe('غير معيّن');
    expect(NOT_ASSIGNED_OPTION_LABEL).toBe('غير معيّن / Not assigned');
  });

  it('enforces picker allowlist (only existing active users + Not assigned) and saves ONLY the changed department', () => {
    const client = makeClient({
      departmentAssignments: {
        seo: 'uid-ikon',
      },
    });

    // Rejects invented user
    const invalidUser = validateClientDepartmentAssignmentChange({
      client,
      department: 'social_media',
      targetUserId: 'uid-invented-person',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(invalidUser.ok).toBe(false);

    // Rejects invalid department
    const invalidDept = validateClientDepartmentAssignmentChange({
      client,
      department: 'design_invented',
      targetUserId: 'uid-ahmed',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(invalidDept.ok).toBe(false);

    // Valid assignment to existing user changes ONLY social_media, preserves seo, and logs audit field
    const validAssign = validateClientDepartmentAssignmentChange({
      client,
      department: 'social_media',
      targetUserId: 'uid-ahmed',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(validAssign.ok).toBe(true);
    if (!validAssign.ok) return;

    expect(validAssign.change.department).toBe('social_media');
    expect(validAssign.change.oldUserName).toBe(NOT_ASSIGNED_LABEL_AR);
    expect(validAssign.change.newUserName).toBe('Ahmed Goda');
    expect(validAssign.change.nextDepartmentAssignments).toEqual({
      seo: 'uid-ikon',
      social_media: 'uid-ahmed',
    });
    expect(validAssign.change.affectedTaskCount).toBe(1);

    const auditField = buildDepartmentAssignmentAuditField(
      validAssign.change,
      '2026-11-22T12:00:00.000Z'
    );
    expect(auditField).toContain('dept=social_media (السوشيال ميديا)');
    expect(auditField).toContain('from=غير معيّن');
    expect(auditField).toContain('to=Ahmed Goda');

    // Valid clearing to empty ('') removes ONLY seo key and never invents a fallback
    const validClear = validateClientDepartmentAssignmentChange({
      client: { ...client, departmentAssignments: validAssign.change.nextDepartmentAssignments },
      department: 'seo',
      targetUserId: '',
      existingUsers: EXISTING_USERS,
      usersMap: USERS_MAP,
    });
    expect(validClear.ok).toBe(true);
    if (!validClear.ok) return;
    expect(validClear.change.newUserId).toBe('');
    expect(validClear.change.newUserName).toBeNull();
    expect(validClear.change.nextDepartmentAssignments).toEqual({
      social_media: 'uid-ahmed',
    });
  });

  it('resolves Operations department responsible per task department and shows "غير معيّن" when unassigned (distinct from whole-client assignee)', () => {
    const client = makeClient({
      departmentAssignments: {
        social_media: 'uid-ahmed',
        seo: 'uid-ikon',
      },
    });

    const sm = resolveDepartmentResponsibleForTask(client, 'social_media', USERS_MAP);
    expect(sm.isAssigned).toBe(true);
    expect(sm.departmentLabelAr).toBe('السوشيال ميديا');
    expect(sm.displayName).toBe('Ahmed Goda');

    const seo = resolveDepartmentResponsibleForTask(client, 'seo', USERS_MAP);
    expect(seo.isAssigned).toBe(true);
    expect(seo.departmentLabelAr).toBe('السيو');
    expect(seo.displayName).toBe('Ikonaccountmanager1');

    // Unassigned departments MUST show 'غير معيّن' and NEVER fall back to whole-client assignee
    const mb = resolveDepartmentResponsibleForTask(client, 'media_buying', USERS_MAP);
    expect(mb.isAssigned).toBe(false);
    expect(mb.departmentLabelAr).toBe('الميديا باينج');
    expect(mb.displayName).toBe(NOT_ASSIGNED_LABEL_AR);

    const acc = resolveDepartmentResponsibleForTask(client, 'account_management', USERS_MAP);
    expect(acc.isAssigned).toBe(false);
    expect(acc.departmentLabelAr).toBe('الأكونت مانجمنت');
    expect(acc.displayName).toBe(NOT_ASSIGNED_LABEL_AR);

    // Whole-client assignee remains distinct
    expect(resolveTaskOrClientAssignee(client, null, USERS_MAP)).toBe('Ikonaccountmanager1');
  });

  it('distinguishes whole-client transfer (all 4 tasks) from per-department assignment (only 1 department tasks, and clear leaves no fallback)', () => {
    const client = makeClient();

    // 1) Whole-client transfer moves ALL 4 tasks
    const whole = applyClientTransferToTasks(client.tasks, {
      targetUserName: 'Ahmed Goda',
      targetDepartmentRole: 'account_manager',
    });
    expect(whole.updatedCount).toBe(4);
    expect(whole.tasks.every((t) => t.assignedTo === 'Ahmed Goda')).toBe(true);

    // 2) Per-department assignment moves ONLY seo tasks; other 3 departments stay unchanged
    const perDept = applyDepartmentAssignmentToTasks(client.tasks, {
      department: 'seo',
      targetUserName: 'Ahmed Goda',
    });
    expect(perDept.updatedCount).toBe(1);
    expect(perDept.tasks.find((t) => t.id === 't-seo-1')?.assignedTo).toBe('Ahmed Goda');
    expect(perDept.tasks.find((t) => t.id === 't-acc-1')?.assignedTo).toBe('Ikonaccountmanager1');
    expect(perDept.tasks.find((t) => t.id === 't-sm-1')?.assignedTo).toBe('Ikonaccountmanager1');
    expect(perDept.tasks.find((t) => t.id === 't-mb-1')?.assignedTo).toBe('Ikonaccountmanager1');

    // 3) Clearing per-department assignment clears ONLY that department's tasks without inventing a fallback
    const cleared = applyDepartmentAssignmentToTasks(perDept.tasks, {
      department: 'seo',
      targetUserName: null,
    });
    expect(cleared.updatedCount).toBe(1);
    expect(cleared.tasks.find((t) => t.id === 't-seo-1')?.assignedTo).toBe('');
    expect(cleared.tasks.find((t) => t.id === 't-sm-1')?.assignedTo).toBe('Ikonaccountmanager1');
  });

  it('enforces client.departmentAssignments in department scoping without broadening access', () => {
    const clientWithDeptAssignments = makeClient({
      departmentAssignments: {
        social_media: 'uid-ikon',
      },
      credentials: {
        socialAccounts: [
          { id: 'c-sm', platform: 'إنستجرام', username: 'r2_sm', department: 'سوشيال ميديا' },
        ],
        wordpressSites: [
          { id: 'c-seo', siteUrl: 'https://r2.example', username: 'seo', department: 'سيو' },
        ],
        adAccessAccounts: [
          { id: 'c-mb', platform: 'Meta Ads', email: 'ads@r2.example', department: 'ميديا باينج' },
        ],
      },
    });

    // Approved social_media employee matching departmentAssignments.social_media sees ONLY social_media tasks + credentials
    const matchingEmp: ScopedUserProfile = {
      uid: 'uid-ikon',
      role: 'employee',
      departmentAssignment: {
        department: 'social_media',
        clientIds: ['cli-1794406164146'],
        status: 'approved',
      },
    };
    const scoped = filterClientsByDepartmentScope([clientWithDeptAssignments], matchingEmp);
    expect(scoped).toHaveLength(1);
    expect(scoped[0].tasks.map((t) => t.category)).toEqual(['social_media']);
    expect(countVisibleCredentials(scoped[0].credentials)).toBe(1);
    expect(scoped[0].credentials?.socialAccounts?.map((a) => a.id)).toEqual(['c-sm']);
    expect(scoped[0].credentials?.wordpressSites).toEqual([]);
    expect(scoped[0].credentials?.adAccessAccounts).toEqual([]);

    // Different approved social_media employee is blocked because R2 social_media is assigned to uid-ikon
    const otherEmp: ScopedUserProfile = {
      uid: 'uid-other-emp',
      role: 'employee',
      departmentAssignment: {
        department: 'social_media',
        clientIds: ['cli-1794406164146'],
        status: 'approved',
      },
    };
    expect(canViewClientInDepartmentScope(otherEmp, clientWithDeptAssignments)).toBe(false);
    expect(filterClientsByDepartmentScope([clientWithDeptAssignments], otherEmp)).toEqual([]);
    expect(
      filterTasksByDepartmentScope(clientWithDeptAssignments.tasks, otherEmp, clientWithDeptAssignments)
    ).toEqual([]);
    expect(
      countVisibleCredentials(
        filterCredentialsByDepartmentScope(
          clientWithDeptAssignments.credentials,
          otherEmp,
          clientWithDeptAssignments
        )
      )
    ).toBe(0);

    // Pending employee still sees NOTHING even if their uid is listed in client.departmentAssignments
    const pendingEmp: ScopedUserProfile = {
      uid: 'uid-ikon',
      role: 'employee',
      departmentAssignment: {
        department: 'social_media',
        clientIds: ['cli-1794406164146'],
        status: 'pending',
      },
    };
    expect(filterClientsByDepartmentScope([clientWithDeptAssignments], pendingEmp)).toEqual([]);
  });
});
