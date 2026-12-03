import { describe, it, expect } from 'vitest';
import type { Client, TaskItem } from '../src/types';
import type { TransferCandidateUser } from '../src/utils/clientManagement';
import {
  UNASSIGNED_SOURCE_ID,
  UNASSIGN_TARGET_ID,
  buildClientReassignmentPlan,
  computeTeamTransferSummary,
  describeUserRolesOnClient,
  getMatchingClientsForTransfer,
} from '../src/utils/bulkTransfer';

const USERS: TransferCandidateUser[] = [
  {
    id: 'uid-admin',
    name: 'Ahmed Goda',
    email: 'admin@ikon.com',
    role: 'admin',
    isActive: true,
  },
  {
    id: 'uid-am1',
    name: 'Ikonaccountmanager1',
    email: 'am1@ikon.com',
    role: 'account_manager',
    isActive: true,
  },
  {
    id: 'uid-am2',
    name: 'Mona Account',
    email: 'am2@ikon.com',
    role: 'account_manager',
    isActive: true,
  },
  {
    id: 'uid-sm1',
    name: 'Sara Social',
    email: 'sara@ikon.com',
    role: 'employee',
    departments: ['social_media'],
    isActive: true,
  },
  {
    id: 'uid-sm2',
    name: 'Omar Social',
    email: 'omar@ikon.com',
    role: 'employee',
    departments: ['social_media'],
    isActive: true,
  },
  {
    id: 'uid-seo1',
    name: 'Kareem SEO',
    email: 'kareem@ikon.com',
    role: 'employee',
    departments: ['seo'],
    isActive: true,
  },
  {
    id: 'uid-pending',
    name: 'Pending User',
    email: 'pending@ikon.com',
    role: 'pending',
    isActive: true,
  },
];

function makeTask(partial: Partial<TaskItem> & { id: string }): TaskItem {
  return {
    id: partial.id,
    taskNumber: partial.taskNumber || 'T-1',
    title: partial.title || 'مهمة',
    category: partial.category || 'account_management',
    startDate: partial.startDate || '2026-12-01',
    dueDate: partial.dueDate || '2026-12-10',
    completed: partial.completed ?? false,
    assignedTo: partial.assignedTo ?? '',
    priority: partial.priority || 'medium',
  };
}

function makeClient(partial: Partial<Client> & { id: string }): Client {
  return {
    id: partial.id,
    code: partial.code || 'CL-001',
    clientName: partial.clientName || 'عميل تجريبي',
    clientNumber: partial.clientNumber || '0500000000',
    groupName: partial.groupName || 'Group A',
    contract: partial.contract || 'شهري',
    companyName: partial.companyName || 'IKON',
    accountManager: partial.accountManager || '',
    startDate: partial.startDate || '2026-01-01',
    durationMonths: partial.durationMonths || 1,
    endDate: partial.endDate || '2026-02-01',
    caseStatus: partial.caseStatus || 'نشط',
    tasks: partial.tasks || [],
    dailyActivations: [],
    activities: [],
    createdAt: partial.createdAt || '2026-01-01T00:00:00.000Z',
    createdBy: partial.createdBy,
    ownerName: partial.ownerName,
    assignedTo: partial.assignedTo,
    departmentAssignments: partial.departmentAssignments,
    assignedUserIds: partial.assignedUserIds,
    isDeleted: partial.isDeleted,
  };
}

describe('bulkTransfer utilities', () => {
  const clientA = makeClient({
    id: 'c1',
    code: 'CL-101',
    clientName: 'Abdullah',
    createdBy: 'uid-am1',
    ownerName: 'Ikonaccountmanager1',
    departmentAssignments: {
      account_manager: 'uid-am1',
      social_media: 'uid-sm1',
      seo: 'uid-seo1',
    },
    tasks: [
      makeTask({ id: 't1', category: 'account_management', assignedTo: 'Ikonaccountmanager1' }),
      makeTask({ id: 't2', category: 'social_media', assignedTo: 'Sara Social' }),
      makeTask({ id: 't3', category: 'seo', assignedTo: 'Kareem SEO' }),
      makeTask({ id: 't4', category: 'media_buying', assignedTo: 'Ikonaccountmanager1' }),
    ],
  });

  const clientB = makeClient({
    id: 'c2',
    code: 'CL-102',
    clientName: 'Soomi land English',
    createdBy: 'uid-admin',
    ownerName: 'Ahmed Goda',
    departmentAssignments: {
      account_manager: 'uid-am1',
      social_media: 'uid-sm1',
    },
    tasks: [
      makeTask({ id: 't5', category: 'social_media', assignedTo: 'Sara Social' }),
      makeTask({ id: 't6', category: 'seo', assignedTo: '' }),
    ],
  });

  const deletedClient = makeClient({
    id: 'c3',
    code: 'CL-103',
    clientName: 'Deleted Client',
    createdBy: 'uid-am1',
    departmentAssignments: {
      account_manager: 'uid-am1',
      social_media: 'uid-sm1',
    },
    isDeleted: true,
  });

  const allClients = [clientA, clientB, deletedClient];

  it('filters matching clients per scope and excludes soft-deleted clients', () => {
    // whole_client matches both createdBy AND departmentAssignments.account_manager
    const am1Whole = getMatchingClientsForTransfer(allClients, 'uid-am1', 'whole_client', USERS);
    expect(am1Whole.map((c) => c.id)).toEqual(['c1', 'c2']);

    // social_media matches only active clients where uid-sm1 holds social_media
    const sm1Clients = getMatchingClientsForTransfer(allClients, 'uid-sm1', 'social_media', USERS);
    expect(sm1Clients.map((c) => c.id)).toEqual(['c1', 'c2']);

    // seo matches only c1
    const seo1Clients = getMatchingClientsForTransfer(allClients, 'uid-seo1', 'seo', USERS);
    expect(seo1Clients.map((c) => c.id)).toEqual(['c1']);

    // UNASSIGNED_SOURCE_ID for seo matches c2 (missing seo)
    const unassignedSeo = getMatchingClientsForTransfer(
      allClients,
      UNASSIGNED_SOURCE_ID,
      'seo',
      USERS
    );
    expect(unassignedSeo.map((c) => c.id)).toEqual(['c2']);

    // UNASSIGNED_SOURCE_ID for media_buying matches both c1 and c2 (not deleted c3)
    const unassignedMb = getMatchingClientsForTransfer(
      allClients,
      UNASSIGNED_SOURCE_ID,
      'media_buying',
      USERS
    );
    expect(unassignedMb.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('transfers a single department without touching whole-client owner or other departments', () => {
    const plan = buildClientReassignmentPlan({
      client: clientA,
      sourceUserId: 'uid-sm1',
      targetUserId: 'uid-sm2',
      targetUserName: 'Omar Social',
      scope: 'social_media',
      existingUsers: USERS,
    });

    expect(plan.hasChanges).toBe(true);
    expect(plan.transferWholeClient).toBe(false);
    expect(plan.changedDepartments).toEqual(['social_media']);
    expect(plan.nextCreatedBy).toBe('uid-am1');
    expect(plan.nextDepartmentAssignments).toEqual({
      account_manager: 'uid-am1',
      social_media: 'uid-sm2',
      seo: 'uid-seo1',
    });
    expect(plan.nextAssignedUserIds.sort()).toEqual(['uid-am1', 'uid-seo1', 'uid-sm2'].sort());
    // ONLY social_media task t2 is updated
    expect(plan.updatedTasks.map((t) => t.id)).toEqual(['t2']);
    expect(plan.updatedTasks[0].assignedTo).toBe('Omar Social');
  });

  it('allows unassigning a single department and clears only that department tasks', () => {
    const plan = buildClientReassignmentPlan({
      client: clientA,
      sourceUserId: 'uid-sm1',
      targetUserId: UNASSIGN_TARGET_ID,
      targetUserName: null,
      scope: 'social_media',
      existingUsers: USERS,
    });

    expect(plan.hasChanges).toBe(true);
    expect(plan.isUnassignAction).toBe(true);
    expect(plan.nextDepartmentAssignments.social_media).toBeUndefined();
    expect(plan.nextDepartmentAssignments.seo).toBe('uid-seo1');
    expect(plan.nextAssignedUserIds).not.toContain('uid-sm1');
    expect(plan.updatedTasks.map((t) => t.id)).toEqual(['t2']);
    expect(plan.updatedTasks[0].assignedTo).toBe('');
  });

  it('transfers whole_client owner and keeps other assigned departments tasks untouched', () => {
    const plan = buildClientReassignmentPlan({
      client: clientA,
      sourceUserId: 'uid-am1',
      targetUserId: 'uid-am2',
      targetUserName: 'Mona Account',
      scope: 'whole_client',
      existingUsers: USERS,
    });

    expect(plan.hasChanges).toBe(true);
    expect(plan.transferWholeClient).toBe(true);
    expect(plan.nextCreatedBy).toBe('uid-am2');
    expect(plan.nextDepartmentAssignments).toEqual({
      account_manager: 'uid-am2',
      social_media: 'uid-sm1',
      seo: 'uid-seo1',
    });
    // assignedUserIds replaces uid-am1 with uid-am2 while retaining Sara & Kareem
    expect(plan.nextAssignedUserIds.sort()).toEqual(['uid-am2', 'uid-seo1', 'uid-sm1'].sort());
    // t1 (account_management) and t4 (unassigned media_buying) follow Mona; t2 (Sara) & t3 (Kareem) stay untouched
    expect(plan.updatedTasks.map((t) => t.id).sort()).toEqual(['t1', 't4']);
    expect(plan.updatedTasks.every((t) => t.assignedTo === 'Mona Account')).toBe(true);
  });

  it('transfers scope="all" moving every slot held by source without clobbering other staff', () => {
    const multiRoleClient = makeClient({
      id: 'c4',
      code: 'CL-104',
      clientName: 'Multi Role Client',
      createdBy: 'uid-am1',
      departmentAssignments: {
        account_manager: 'uid-am1',
        social_media: 'uid-am1',
        seo: 'uid-seo1',
      },
      tasks: [
        makeTask({ id: 't10', category: 'account_management', assignedTo: 'Ikonaccountmanager1' }),
        makeTask({ id: 't11', category: 'social_media', assignedTo: 'Ikonaccountmanager1' }),
        makeTask({ id: 't12', category: 'seo', assignedTo: 'Kareem SEO' }),
      ],
    });

    const plan = buildClientReassignmentPlan({
      client: multiRoleClient,
      sourceUserId: 'uid-am1',
      targetUserId: 'uid-am2',
      targetUserName: 'Mona Account',
      scope: 'all',
      existingUsers: USERS,
    });

    expect(plan.hasChanges).toBe(true);
    expect(plan.transferWholeClient).toBe(true);
    expect(plan.changedDepartments.sort()).toEqual(['account_manager', 'social_media']);
    expect(plan.nextCreatedBy).toBe('uid-am2');
    expect(plan.nextDepartmentAssignments).toEqual({
      account_manager: 'uid-am2',
      social_media: 'uid-am2',
      seo: 'uid-seo1',
    });
    expect(plan.nextAssignedUserIds.sort()).toEqual(['uid-am2', 'uid-seo1']);
    expect(plan.updatedTasks.map((t) => t.id).sort()).toEqual(['t10', 't11']);
  });

  it('computes accurate team workload summary without double-counting or pending users', () => {
    const summary = computeTeamTransferSummary(allClients, USERS);
    expect(summary.some((r) => r.user.id === 'uid-pending')).toBe(false);

    const am1 = summary.find((r) => r.user.id === 'uid-am1');
    expect(am1).toBeDefined();
    expect(am1?.wholeClientCount).toBe(1); // c1 (c3 is deleted)
    expect(am1?.accountManagerCount).toBe(2); // c1 and c2
    expect(am1?.totalDistinctClients).toBe(2); // distinct across c1 and c2

    const sm1 = summary.find((r) => r.user.id === 'uid-sm1');
    expect(sm1?.socialMediaCount).toBe(2);
    expect(sm1?.totalDistinctClients).toBe(2);

    const seo1 = summary.find((r) => r.user.id === 'uid-seo1');
    expect(seo1?.seoCount).toBe(1);
    expect(seo1?.totalDistinctClients).toBe(1);
  });

  it('describes user roles on a client accurately', () => {
    const roles = describeUserRolesOnClient(clientA, 'uid-am1', USERS);
    expect(roles).toContain('المسؤول الكلي');
    expect(roles).toContain('الأكونت مانجمنت');
    expect(roles).not.toContain('السوشيال ميديا');
  });
});
