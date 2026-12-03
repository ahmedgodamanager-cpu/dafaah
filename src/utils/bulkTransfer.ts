import {
  Client,
  ClientDepartmentAssignments,
  ClientDepartmentKey,
  TaskItem,
} from '../types';
import { computeAssignedUserIds } from './assignedUsers';
import {
  CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS,
  NOT_ASSIGNED_LABEL_AR,
  TransferCandidateUser,
  applyDepartmentAssignmentToTasks,
  filterAllowedTransferUsers,
  getClientDepartmentLabelAr,
  isClientDepartmentKey,
  resolveClientCurrentAssignee,
  sanitizeClientDepartmentAssignments,
  taskCategoryToClientDepartmentKey,
} from './clientManagement';

export type TransferScope =
  | 'all'
  | 'whole_client'
  | 'account_manager'
  | 'social_media'
  | 'seo'
  | 'media_buying';

export const UNASSIGNED_SOURCE_ID = '__unassigned__';
export const UNASSIGN_TARGET_ID = '__unassign__';

export interface TransferScopeOption {
  value: TransferScope;
  labelAr: string;
  shortLabelAr: string;
  descriptionAr: string;
  allowUnassignTarget: boolean;
}

export const TRANSFER_SCOPE_OPTIONS: readonly TransferScopeOption[] = [
  {
    value: 'all',
    labelAr: 'الكل (الأكونت + كل الأقسام)',
    shortLabelAr: 'الكل',
    descriptionAr:
      'ينقل كل ما يخص الموظف المختار على العميل (ملكية الأكونت وأي قسم معيّن عليه) مع الحفاظ على باقي الأقسام التي يديرها موظفون آخرون.',
    allowUnassignTarget: false,
  },
  {
    value: 'whole_client',
    labelAr: 'الأكونت مانجر / المسؤول الكلي',
    shortLabelAr: 'الأكونت',
    descriptionAr:
      'ينقل المسؤول الكلي للعميل وقسم الأكونت مانجمنت ومهامه دون التأثير على مسؤولي السوشيال أو السيو أو الميديا باينج.',
    allowUnassignTarget: false,
  },
  {
    value: 'social_media',
    labelAr: 'سوشيال ميديا (Social Media)',
    shortLabelAr: 'سوشيال ميديا',
    descriptionAr: 'ينقل مسؤولية قسم السوشيال ميديا ومهامه فقط على العملاء المختارين.',
    allowUnassignTarget: true,
  },
  {
    value: 'seo',
    labelAr: 'سيو (SEO)',
    shortLabelAr: 'سيو',
    descriptionAr: 'ينقل مسؤولية قسم السيو ومهامه فقط على العملاء المختارين.',
    allowUnassignTarget: true,
  },
  {
    value: 'media_buying',
    labelAr: 'ميديا باينج (Media Buying)',
    shortLabelAr: 'ميديا باينج',
    descriptionAr: 'ينقل مسؤولية قسم الميديا باينج ومهامه فقط على العملاء المختارين.',
    allowUnassignTarget: true,
  },
] as const;

export const ALL_DEPARTMENT_KEYS: readonly ClientDepartmentKey[] = [
  'account_manager',
  'social_media',
  'seo',
  'media_buying',
] as const;

export function getTransferScopeLabelAr(scope: TransferScope): string {
  if (scope === 'account_manager') return 'الأكونت مانجمنت';
  const opt = TRANSFER_SCOPE_OPTIONS.find((o) => o.value === scope);
  return opt ? opt.labelAr : scope;
}

/**
 * Resolves the canonical UID of a client's whole-client owner (`createdBy`, or fallback
 * matched against `existingUsers`). Returns empty string if no owner UID is recorded.
 */
export function getClientEffectiveOwnerUid(
  client: Client,
  existingUsers: readonly TransferCandidateUser[] = [],
  usersMap?: Record<string, string>
): string {
  const createdBy = typeof client.createdBy === 'string' ? client.createdBy.trim() : '';
  if (createdBy) return createdBy;

  if (existingUsers.length > 0) {
    const resolved = resolveClientCurrentAssignee(client, existingUsers, usersMap);
    if (resolved.uid) return resolved.uid;
  }

  return '';
}

/**
 * Resolves a human-readable display name for a user UID from active users list or usersMap.
 */
export function resolveUserDisplayName(
  uid: string | null | undefined,
  existingUsers: readonly TransferCandidateUser[] = [],
  usersMap?: Record<string, string>
): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  if (!clean) return NOT_ASSIGNED_LABEL_AR;
  const fromList = existingUsers.find((u) => u.id === clean)?.name;
  if (fromList && fromList.trim()) return fromList.trim();
  const fromMap = usersMap?.[clean];
  if (fromMap && fromMap.trim()) return fromMap.trim();
  return clean;
}

/**
 * Returns non-deleted clients matching a given `sourceUserId` (or `UNASSIGNED_SOURCE_ID`)
 * and `scope`.
 */
export function getMatchingClientsForTransfer(
  clients: readonly Client[],
  sourceUserId: string,
  scope: TransferScope,
  existingUsers: readonly TransferCandidateUser[] = [],
  usersMap?: Record<string, string>
): Client[] {
  const cleanSource = (sourceUserId || '').trim();
  if (!cleanSource) return [];

  const isUnassignedSource = cleanSource === UNASSIGNED_SOURCE_ID;

  return clients.filter((client) => {
    if (!client || client.isDeleted === true) return false;

    const deptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
    const ownerUid = getClientEffectiveOwnerUid(client, existingUsers, usersMap);

    if (isUnassignedSource) {
      if (scope === 'whole_client') {
        return !ownerUid && !deptMap.account_manager;
      }
      if (scope === 'all') {
        return !ownerUid || ALL_DEPARTMENT_KEYS.some((k) => !deptMap[k]);
      }
      if (isClientDepartmentKey(scope)) {
        return !deptMap[scope];
      }
      return false;
    }

    if (scope === 'whole_client') {
      return ownerUid === cleanSource || deptMap.account_manager === cleanSource;
    }

    if (scope === 'all') {
      if (ownerUid === cleanSource) return true;
      return ALL_DEPARTMENT_KEYS.some((k) => deptMap[k] === cleanSource);
    }

    if (isClientDepartmentKey(scope)) {
      return deptMap[scope] === cleanSource;
    }

    return false;
  });
}

export interface ClientReassignmentPlan {
  clientId: string;
  clientName: string;
  clientCode: string;
  scope: TransferScope;
  hasChanges: boolean;
  transferWholeClient: boolean;
  changedDepartments: ClientDepartmentKey[];
  previousOwnerUid: string;
  previousOwnerName: string;
  nextCreatedBy: string | undefined;
  nextOwnerName: string | undefined;
  nextDepartmentAssignments: ClientDepartmentAssignments;
  nextAssignedUserIds: string[];
  updatedTasks: TaskItem[];
  affectedTaskCount: number;
  totalTaskCount: number;
  isUnassignAction: boolean;
}

/**
 * Builds a deterministic, side-effect-free reassignment plan for a single client.
 *
 * Guarantees:
 * - Always recomputes `nextAssignedUserIds` via `computeAssignedUserIds`.
 * - Never touches unrelated departments held by other employees.
 * - Updates only tasks matching changed departments (plus unassigned/general tasks when
 *   whole-client ownership transfers), leaving other assigned departments' tasks intact.
 * - Unassigning (`targetUserId === ''` or `UNASSIGN_TARGET_ID`) is strictly limited to
 *   single-department scopes (`account_manager` | `social_media` | `seo` | `media_buying`).
 */
export function buildClientReassignmentPlan(params: {
  client: Client;
  sourceUserId: string;
  targetUserId: string;
  targetUserName: string | null;
  scope: TransferScope;
  existingUsers?: readonly TransferCandidateUser[];
  usersMap?: Record<string, string>;
}): ClientReassignmentPlan {
  const {
    client,
    sourceUserId,
    targetUserId,
    targetUserName,
    scope,
    existingUsers = [],
    usersMap,
  } = params;

  const cleanSource = (sourceUserId || '').trim();
  const isUnassignedSource = cleanSource === UNASSIGNED_SOURCE_ID;
  const rawTarget = (targetUserId || '').trim();
  const isUnassignTarget = !rawTarget || rawTarget === UNASSIGN_TARGET_ID;
  const cleanTargetId = isUnassignTarget ? '' : rawTarget;
  const cleanTargetName =
    !isUnassignTarget && typeof targetUserName === 'string' && targetUserName.trim()
      ? targetUserName.trim()
      : null;

  const currentDeptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
  const nextDeptMap: ClientDepartmentAssignments = { ...currentDeptMap };

  const previousOwnerUid = getClientEffectiveOwnerUid(client, existingUsers, usersMap);
  const previousOwnerName = previousOwnerUid
    ? resolveUserDisplayName(previousOwnerUid, existingUsers, usersMap)
    : resolveClientCurrentAssignee(client, existingUsers, usersMap).name || NOT_ASSIGNED_LABEL_AR;

  let transferWholeClient = false;
  let nextCreatedBy: string | undefined = client.createdBy;
  let nextOwnerName: string | undefined = client.ownerName;
  const changedDepartments: ClientDepartmentKey[] = [];

  if (isClientDepartmentKey(scope)) {
    const currentSlotUid = currentDeptMap[scope] || '';
    if (isUnassignTarget) {
      if (currentSlotUid) {
        delete nextDeptMap[scope];
        changedDepartments.push(scope);
      }
    } else if (cleanTargetId && currentSlotUid !== cleanTargetId) {
      nextDeptMap[scope] = cleanTargetId;
      changedDepartments.push(scope);
    }
  } else if (scope === 'whole_client') {
    if (!isUnassignTarget && cleanTargetId && cleanTargetName) {
      if (previousOwnerUid !== cleanTargetId || (client.createdBy || '').trim() !== cleanTargetId) {
        transferWholeClient = true;
        nextCreatedBy = cleanTargetId;
        nextOwnerName = cleanTargetName;
      }
      // Keep departmentAssignments.account_manager aligned with whole-client owner
      if (currentDeptMap.account_manager !== cleanTargetId) {
        nextDeptMap.account_manager = cleanTargetId;
        changedDepartments.push('account_manager');
      }
    }
  } else if (scope === 'all') {
    if (!isUnassignTarget && cleanTargetId && cleanTargetName) {
      const shouldMoveOwner = isUnassignedSource
        ? !previousOwnerUid
        : previousOwnerUid === cleanSource;

      if (shouldMoveOwner && previousOwnerUid !== cleanTargetId) {
        transferWholeClient = true;
        nextCreatedBy = cleanTargetId;
        nextOwnerName = cleanTargetName;
      }

      for (const deptKey of ALL_DEPARTMENT_KEYS) {
        const slotUid = currentDeptMap[deptKey] || '';
        const shouldMoveSlot = isUnassignedSource
          ? !slotUid
          : slotUid === cleanSource ||
            (deptKey === 'account_manager' && transferWholeClient && !slotUid);

        if (shouldMoveSlot && slotUid !== cleanTargetId) {
          nextDeptMap[deptKey] = cleanTargetId;
          changedDepartments.push(deptKey);
        }
      }
    }
  }

  const sanitizedNextDept = sanitizeClientDepartmentAssignments(nextDeptMap);
  const nextAssignedUserIds = computeAssignedUserIds({
    createdBy: nextCreatedBy,
    departmentAssignments: sanitizedNextDept,
  });

  // Compute updated tasks without overwriting departments held by other employees
  const originalTasks = Array.isArray(client.tasks) ? client.tasks : [];
  const updatedTaskMap = new Map<string, TaskItem>();

  // 1. Update tasks for every changed department slot
  for (const deptKey of changedDepartments) {
    const { updatedTasks } = applyDepartmentAssignmentToTasks(originalTasks, {
      department: deptKey,
      targetUserName: isUnassignTarget ? null : cleanTargetName,
    });
    for (const t of updatedTasks) {
      updatedTaskMap.set(t.id, t);
    }
  }

  // 2. If whole-client owner transferred, also move general/uncategorized tasks and tasks in
  //    departments that do NOT have a different dedicated assignee.
  if (transferWholeClient && cleanTargetName) {
    for (const task of originalTasks) {
      if (updatedTaskMap.has(task.id)) continue;
      const taskDept = taskCategoryToClientDepartmentKey(task.category);
      const deptHolderUid = taskDept ? sanitizedNextDept[taskDept] : undefined;
      const heldBySomeoneElse = Boolean(deptHolderUid && deptHolderUid !== cleanTargetId);
      if (heldBySomeoneElse) continue;

      const currentAssignee = (task.assignedTo || '').trim();
      if (currentAssignee === cleanTargetName) continue;

      updatedTaskMap.set(task.id, {
        ...task,
        assignedTo: cleanTargetName,
      });
    }
  }

  const updatedTasks = Array.from(updatedTaskMap.values());
  const hasChanges = transferWholeClient || changedDepartments.length > 0;

  return {
    clientId: client.id,
    clientName: client.clientName,
    clientCode: client.code,
    scope,
    hasChanges,
    transferWholeClient,
    changedDepartments,
    previousOwnerUid,
    previousOwnerName,
    nextCreatedBy,
    nextOwnerName,
    nextDepartmentAssignments: sanitizedNextDept,
    nextAssignedUserIds,
    updatedTasks,
    affectedTaskCount: updatedTasks.length,
    totalTaskCount: originalTasks.length,
    isUnassignAction: isUnassignTarget,
  };
}

export interface TeamTransferUserSummary {
  user: TransferCandidateUser;
  wholeClientCount: number;
  accountManagerCount: number;
  socialMediaCount: number;
  seoCount: number;
  mediaBuyingCount: number;
  totalDistinctClients: number;
}

/**
 * Computes per-employee client workload across whole-client ownership and all 4 departments
 * (excluding soft-deleted clients), without double-counting in `totalDistinctClients`.
 */
export function computeTeamTransferSummary(
  clients: readonly Client[],
  existingUsers: readonly TransferCandidateUser[],
  usersMap?: Record<string, string>
): TeamTransferUserSummary[] {
  const allowedUsers = filterAllowedTransferUsers(existingUsers);
  const activeClients = clients.filter((c) => c && c.isDeleted !== true);

  return allowedUsers
    .map((user) => {
      let wholeClientCount = 0;
      let accountManagerCount = 0;
      let socialMediaCount = 0;
      let seoCount = 0;
      let mediaBuyingCount = 0;
      const distinctIds = new Set<string>();

      for (const client of activeClients) {
        const ownerUid = getClientEffectiveOwnerUid(client, allowedUsers, usersMap);
        const deptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);

        if (ownerUid === user.id) {
          wholeClientCount++;
          distinctIds.add(client.id);
        }
        if (deptMap.account_manager === user.id) {
          accountManagerCount++;
          distinctIds.add(client.id);
        }
        if (deptMap.social_media === user.id) {
          socialMediaCount++;
          distinctIds.add(client.id);
        }
        if (deptMap.seo === user.id) {
          seoCount++;
          distinctIds.add(client.id);
        }
        if (deptMap.media_buying === user.id) {
          mediaBuyingCount++;
          distinctIds.add(client.id);
        }
      }

      return {
        user,
        wholeClientCount,
        accountManagerCount,
        socialMediaCount,
        seoCount,
        mediaBuyingCount,
        totalDistinctClients: distinctIds.size,
      };
    })
    .sort((a, b) => {
      if (b.totalDistinctClients !== a.totalDistinctClients) {
        return b.totalDistinctClients - a.totalDistinctClients;
      }
      return a.user.name.localeCompare(b.user.name, 'ar');
    });
}

/**
 * Formats a concise Arabic list of which roles/departments a given user currently holds
 * on a specific client (for display inside the transfer preview checklist).
 */
export function describeUserRolesOnClient(
  client: Client,
  userId: string,
  existingUsers: readonly TransferCandidateUser[] = [],
  usersMap?: Record<string, string>
): string[] {
  const labels: string[] = [];
  if (!userId || userId === UNASSIGNED_SOURCE_ID) {
    const ownerUid = getClientEffectiveOwnerUid(client, existingUsers, usersMap);
    const deptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
    if (!ownerUid) labels.push('بدون مسؤول كلي');
    for (const opt of CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS) {
      if (!deptMap[opt.key]) {
        labels.push(`بدون ${opt.labelAr}`);
      }
    }
    return labels;
  }

  const ownerUid = getClientEffectiveOwnerUid(client, existingUsers, usersMap);
  const deptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
  if (ownerUid === userId) {
    labels.push('المسؤول الكلي');
  }
  for (const opt of CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS) {
    if (deptMap[opt.key] === userId) {
      labels.push(getClientDepartmentLabelAr(opt.key));
    }
  }
  return labels;
}
