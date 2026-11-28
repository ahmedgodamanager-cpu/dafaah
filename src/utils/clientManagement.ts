import {
  Client,
  ClientDepartmentAssignments,
  ClientDepartmentKey,
  ClientTransferDepartmentRole,
  DepartmentAssignment,
  DepartmentId,
  Role,
  TaskCategory,
  TaskItem,
} from '../types';
import { resolveTaskOrClientAssignee } from './clientContact';
import { formatDateArabic } from './dateUtils';
import {
  DEPARTMENT_META,
  isDepartmentId,
  normalizeToDepartmentId,
} from './departmentScope';
import { mapLegacyRole } from './userStatusUtils';

export const NO_CONTRACT_DURATION_LABEL = 'مدة العقد غير مسجلة';

export interface TransferDepartmentRoleOption {
  value: ClientTransferDepartmentRole;
  labelAr: string;
  labelEn: string;
  fullLabel: string;
  scopedDepartment: DepartmentId | null;
}

/**
 * Exact canonical roles & departments allowed during Admin client transfer.
 * Strictly maps to the existing Roles + Departments model in src/types.ts.
 */
export const TRANSFER_DEPARTMENT_ROLE_OPTIONS: readonly TransferDepartmentRoleOption[] = [
  {
    value: 'admin',
    labelAr: 'مدير نظام',
    labelEn: 'Admin',
    fullLabel: 'مدير نظام (Admin)',
    scopedDepartment: null,
  },
  {
    value: 'account_manager',
    labelAr: 'مدير حسابات',
    labelEn: 'Account Manager',
    fullLabel: 'مدير حسابات (Account Manager)',
    scopedDepartment: null,
  },
  {
    value: 'social_media',
    labelAr: 'سوشيال ميديا',
    labelEn: 'Social Media',
    fullLabel: 'سوشيال ميديا (Social Media)',
    scopedDepartment: 'social_media',
  },
  {
    value: 'seo',
    labelAr: 'سيو',
    labelEn: 'SEO',
    fullLabel: 'سيو (SEO)',
    scopedDepartment: 'seo',
  },
  {
    value: 'media_buying',
    labelAr: 'ميديا باينج',
    labelEn: 'Media Buying',
    fullLabel: 'ميديا باينج (Media Buying)',
    scopedDepartment: 'media_buying',
  },
  {
    value: 'employee',
    labelAr: 'موظف',
    labelEn: 'Employee',
    fullLabel: 'موظف (Employee)',
    scopedDepartment: null,
  },
] as const;

const ALLOWED_TRANSFER_ROLE_SET = new Set<string>(
  TRANSFER_DEPARTMENT_ROLE_OPTIONS.map((opt) => opt.value)
);

export function isAllowedTransferDepartmentRole(
  value: unknown
): value is ClientTransferDepartmentRole {
  return typeof value === 'string' && ALLOWED_TRANSFER_ROLE_SET.has(value);
}

export function getTransferDepartmentRoleLabel(
  value: ClientTransferDepartmentRole | string | null | undefined
): string {
  if (!value) return 'غير محدد';
  const exact = TRANSFER_DEPARTMENT_ROLE_OPTIONS.find((opt) => opt.value === value);
  if (exact) return exact.fullLabel;
  const asDept = normalizeToDepartmentId(value);
  if (asDept) return DEPARTMENT_META[asDept].fullLabel;
  const mappedRole = mapLegacyRole(value);
  const byRole = TRANSFER_DEPARTMENT_ROLE_OPTIONS.find((opt) => opt.value === mappedRole);
  if (byRole) return byRole.fullLabel;
  if (mappedRole === 'department_head') return 'رئيس قسم (Department Head)';
  return String(value);
}

export interface TransferCandidateUser {
  id: string;
  name: string;
  email: string;
  role: Role | string;
  rawRole?: string;
  departments?: string[];
  departmentAssignment?: DepartmentAssignment | null;
  isActive: boolean;
  isSuspended?: boolean;
  disabled?: boolean;
  isFictionalPreviewUser?: boolean;
}

/**
 * Returns ONLY real, active existing staff users from Firestore `users`.
 * Excludes pending, client_portal, suspended/disabled, and any fictional preview users.
 * Never invents or fabricates staff members.
 */
export function filterAllowedTransferUsers(
  users: readonly TransferCandidateUser[] | null | undefined
): TransferCandidateUser[] {
  if (!Array.isArray(users)) return [];
  const seen = new Set<string>();
  const allowed: TransferCandidateUser[] = [];

  for (const user of users) {
    if (!user || typeof user.id !== 'string' || !user.id.trim()) continue;
    if (seen.has(user.id)) continue;
    if (user.isFictionalPreviewUser) continue;
    if (user.isActive === false || user.isSuspended === true || user.disabled === true) continue;

    const mappedRole = mapLegacyRole(user.role);
    if (mappedRole === 'pending' || mappedRole === 'client_portal') continue;

    const displayName = (user.name || user.email || '').trim();
    if (!displayName) continue;

    seen.add(user.id);
    allowed.push({
      ...user,
      name: displayName,
      role: mappedRole,
    });
  }

  return allowed;
}

/**
 * Infers the default transfer department/role option for an existing user
 * strictly from their real Firestore profile (never invents).
 */
export function getDefaultTransferDepartmentRoleForUser(
  user: TransferCandidateUser | null | undefined
): ClientTransferDepartmentRole {
  if (!user) return 'employee';

  if (
    user.departmentAssignment?.status === 'approved' &&
    isDepartmentId(user.departmentAssignment.department)
  ) {
    return user.departmentAssignment.department;
  }

  const firstDept = (user.departments || [])
    .map((d) => normalizeToDepartmentId(d))
    .find((d): d is DepartmentId => d !== null);
  if (firstDept) return firstDept;

  const mappedRole = mapLegacyRole(user.role);
  if (mappedRole === 'admin') return 'admin';
  if (mappedRole === 'account_manager') return 'account_manager';
  return 'employee';
}

export interface RecordedContractInfo {
  /** True ONLY when at least one genuine contract duration/period value is recorded on the client. */
  hasRecordedDuration: boolean;
  /** Recorded contract start date (YYYY-MM-DD), verbatim or null if absent. */
  startDate: string | null;
  /** Recorded contract end date (YYYY-MM-DD), verbatim or null if absent. */
  endDate: string | null;
  /** Recorded contract duration in days (positive integer), verbatim or null if absent. */
  durationDays: number | null;
  /** Recorded contract duration in months (only when explicitly stored, NOT normalizeClientDoc's fallback 1). */
  durationMonths: number | null;
  /** Work start date shown separately when contract duration itself is not recorded. */
  workStartDateOnly: string | null;
  /** Single-line summary label, or NO_CONTRACT_DURATION_LABEL when nothing is recorded. */
  displayLabel: string;
}

/**
 * Extracts ONLY genuinely recorded contract duration / period fields from a Client.
 * Never invents contract dates, end dates, renewal dates, or durations (and never mistakes
 * normalizeClientDoc's fallback `durationMonths: 1` or the derived 30-day first-month badge
 * for recorded contract duration).
 */
export function getRecordedContractInfo(
  client: Partial<Client> | null | undefined
): RecordedContractInfo {
  if (!client) {
    return {
      hasRecordedDuration: false,
      startDate: null,
      endDate: null,
      durationDays: null,
      durationMonths: null,
      workStartDateOnly: null,
      displayLabel: NO_CONTRACT_DURATION_LABEL,
    };
  }

  const explicitStart =
    typeof client.contractStartDate === 'string' && client.contractStartDate.trim()
      ? client.contractStartDate.trim()
      : null;
  const explicitEnd =
    typeof client.contractEndDate === 'string' && client.contractEndDate.trim()
      ? client.contractEndDate.trim()
      : null;
  const rawExplicitDays = Number(client.contractDurationDays);
  const explicitDays =
    client.contractDurationDays !== undefined &&
    client.contractDurationDays !== null &&
    Number.isFinite(rawExplicitDays) &&
    rawExplicitDays > 0
      ? Math.round(rawExplicitDays)
      : null;

  const legacyStart =
    typeof client.startDate === 'string' && client.startDate.trim()
      ? client.startDate.trim()
      : null;
  const rawLegacyEnd =
    typeof client.endDate === 'string' && client.endDate.trim()
      ? client.endDate.trim()
      : null;

  const isVerifiedLegacyDuration = client.hasRecordedDurationMonths === true;
  const legacyEnd = isVerifiedLegacyDuration ? rawLegacyEnd : null;

  const rawLegacyMonths = Number(client.durationMonths);
  const legacyMonths =
    isVerifiedLegacyDuration &&
    client.durationMonths !== undefined &&
    client.durationMonths !== null &&
    Number.isFinite(rawLegacyMonths) &&
    rawLegacyMonths > 0
      ? rawLegacyMonths
      : null;

  // Genuine recorded contract period exists if any explicit contract* field is set,
  // OR if legacy endDate / durationMonths is genuinely recorded (hasRecordedDurationMonths === true).
  // Having ONLY work `startDate` or an unverified default `durationMonths: 1` does NOT constitute a recorded contract duration.
  const hasRecordedDuration = Boolean(
    explicitStart ||
      explicitEnd ||
      explicitDays !== null ||
      legacyEnd ||
      legacyMonths !== null
  );

  if (!hasRecordedDuration) {
    return {
      hasRecordedDuration: false,
      startDate: null,
      endDate: null,
      durationDays: null,
      durationMonths: null,
      workStartDateOnly: legacyStart,
      displayLabel: NO_CONTRACT_DURATION_LABEL,
    };
  }

  const startDate = explicitStart || legacyStart || null;
  const endDate = explicitEnd || legacyEnd || null;
  const parts: string[] = [];

  if (explicitDays !== null) {
    parts.push(`${explicitDays} يوم`);
  } else if (legacyMonths !== null) {
    parts.push(`${legacyMonths} ${legacyMonths === 1 ? 'شهر' : 'أشهر'}`);
  }

  if (startDate && endDate) {
    parts.push(`من ${formatDateArabic(startDate)} إلى ${formatDateArabic(endDate)}`);
  } else if (startDate) {
    parts.push(`يبدأ ${formatDateArabic(startDate)}`);
  } else if (endDate) {
    parts.push(`ينتهي ${formatDateArabic(endDate)}`);
  }

  return {
    hasRecordedDuration: true,
    startDate,
    endDate,
    durationDays: explicitDays,
    durationMonths: legacyMonths,
    workStartDateOnly: null,
    displayLabel: parts.join(' • ') || NO_CONTRACT_DURATION_LABEL,
  };
}

export interface AssigneeSnapshot {
  uid: string;
  name: string;
  email?: string;
  departmentRole: ClientTransferDepartmentRole | null;
  departmentLabel: string;
}

/**
 * Resolves the client's current responsible person and their department/role
 * strictly from existing client fields and existing Firestore users.
 */
export function resolveClientCurrentAssignee(
  client: Client,
  existingUsers: readonly TransferCandidateUser[] = [],
  usersMap?: Record<string, string>
): AssigneeSnapshot {
  const name = resolveTaskOrClientAssignee(client, null, usersMap);
  const nameLower = name.trim().toLowerCase();

  const matchedUser =
    existingUsers.find((u) => client.createdBy && u.id === client.createdBy) ||
    existingUsers.find(
      (u) =>
        (u.name && u.name.trim().toLowerCase() === nameLower) ||
        (u.email && u.email.trim().toLowerCase() === nameLower)
    ) ||
    null;

  const uid = client.createdBy || matchedUser?.id || '';

  let departmentRole: ClientTransferDepartmentRole | null = null;
  if (isAllowedTransferDepartmentRole(client.assignedDepartment)) {
    departmentRole = client.assignedDepartment;
  } else if (matchedUser) {
    departmentRole = getDefaultTransferDepartmentRoleForUser(matchedUser);
  }

  return {
    uid,
    name,
    email: matchedUser?.email,
    departmentRole,
    departmentLabel: departmentRole
      ? getTransferDepartmentRoleLabel(departmentRole)
      : client.assignedDepartment
        ? getTransferDepartmentRoleLabel(client.assignedDepartment)
        : 'غير محدد',
  };
}

export interface ClientTransferConfirmationData {
  clientId: string;
  clientName: string;
  clientCode: string;
  oldAssignee: AssigneeSnapshot;
  newAssignee: AssigneeSnapshot & { departmentRole: ClientTransferDepartmentRole };
  affectedTaskCount: number;
  totalTaskCount: number;
  scopedDepartment: DepartmentId | null;
}

export type BuildTransferConfirmationResult =
  | { ok: true; confirmation: ClientTransferConfirmationData }
  | { ok: false; error: string };

/**
 * Updates a client's task assignees to follow the transferred client assignee while
 * respecting department scoping:
 * - For whole-client roles (`admin` | `account_manager` | `employee`): all client tasks follow the new assignee.
 * - For department roles (`social_media` | `seo` | `media_buying`): only tasks matching that department
 *   update their assignee; tasks belonging to other departments keep their existing assignee untouched.
 */
export function applyClientTransferToTasks(
  tasks: readonly TaskItem[] | null | undefined,
  params: {
    targetUserName: string;
    targetDepartmentRole: ClientTransferDepartmentRole;
  }
): {
  tasks: TaskItem[];
  updatedTasks: TaskItem[];
  updatedCount: number;
} {
  const list = Array.isArray(tasks) ? tasks : [];
  const scopedDept = isDepartmentId(params.targetDepartmentRole)
    ? params.targetDepartmentRole
    : null;
  const updatedTasks: TaskItem[] = [];

  const nextTasks = list.map((task) => {
    const shouldFollow =
      scopedDept === null || normalizeToDepartmentId(task.category) === scopedDept;
    if (!shouldFollow) return task;
    if ((task.assignedTo || '').trim() === params.targetUserName.trim()) {
      return task;
    }
    const updated: TaskItem = {
      ...task,
      assignedTo: params.targetUserName.trim(),
    };
    updatedTasks.push(updated);
    return updated;
  });

  return {
    tasks: nextTasks,
    updatedTasks,
    updatedCount: updatedTasks.length,
  };
}

/**
 * Validates transfer parameters against ONLY existing active users and the 6 canonical
 * roles/departments, and constructs the confirmation dialog payload showing OLD vs NEW
 * assignee and department/role.
 */
export function buildTransferConfirmationData(params: {
  client: Client;
  targetUserId: string;
  targetDepartmentRole: string;
  existingUsers: readonly TransferCandidateUser[];
  usersMap?: Record<string, string>;
}): BuildTransferConfirmationResult {
  const { client, targetUserId, targetDepartmentRole, existingUsers, usersMap } = params;

  const allowedUsers = filterAllowedTransferUsers(existingUsers);
  const targetUser = allowedUsers.find((u) => u.id === targetUserId);
  if (!targetUser) {
    return {
      ok: false,
      error: 'الموظف المختار غير موجود ضمن المستخدمين المعتمدين في النظام.',
    };
  }

  if (!isAllowedTransferDepartmentRole(targetDepartmentRole)) {
    return {
      ok: false,
      error: 'القسم أو الدور المختار غير صالح ضمن قائمة الأدوار والأقسام المعتمدة.',
    };
  }

  const oldAssignee = resolveClientCurrentAssignee(client, allowedUsers, usersMap);
  const newAssignee: AssigneeSnapshot & { departmentRole: ClientTransferDepartmentRole } = {
    uid: targetUser.id,
    name: targetUser.name,
    email: targetUser.email,
    departmentRole: targetDepartmentRole,
    departmentLabel: getTransferDepartmentRoleLabel(targetDepartmentRole),
  };

  const taskResult = applyClientTransferToTasks(client.tasks || [], {
    targetUserName: targetUser.name,
    targetDepartmentRole,
  });

  return {
    ok: true,
    confirmation: {
      clientId: client.id,
      clientName: client.clientName,
      clientCode: client.code,
      oldAssignee,
      newAssignee,
      affectedTaskCount: taskResult.updatedCount,
      totalTaskCount: (client.tasks || []).length,
      scopedDepartment: isDepartmentId(targetDepartmentRole) ? targetDepartmentRole : null,
    },
  };
}

/**
 * Formats a concise, complete audit-log `field` description for a client transfer.
 */
export function buildTransferAuditField(
  confirmation: ClientTransferConfirmationData,
  timestampIso: string
): string {
  return [
    `client=${confirmation.clientName} (${confirmation.clientCode})`,
    `from=${confirmation.oldAssignee.name} [${confirmation.oldAssignee.departmentLabel}]`,
    `to=${confirmation.newAssignee.name} [${confirmation.newAssignee.departmentLabel}]`,
    `tasksUpdated=${confirmation.affectedTaskCount}/${confirmation.totalTaskCount}`,
    `at=${timestampIso}`,
  ].join(' | ');
}

/**
 * Formats an audit-log `field` description when Admin saves/updates recorded contract dates/duration.
 */
export function buildContractUpdateAuditField(params: {
  clientName: string;
  clientCode: string;
  oldInfo: RecordedContractInfo;
  contractStartDate?: string;
  contractEndDate?: string;
  contractDurationDays?: number;
  timestampIso: string;
}): string {
  const newParts: string[] = [];
  if (params.contractStartDate) newParts.push(`start=${params.contractStartDate}`);
  if (params.contractEndDate) newParts.push(`end=${params.contractEndDate}`);
  if (params.contractDurationDays) newParts.push(`days=${params.contractDurationDays}`);
  const newSummary = newParts.length > 0 ? newParts.join(', ') : NO_CONTRACT_DURATION_LABEL;

  return [
    `client=${params.clientName} (${params.clientCode})`,
    `from=${params.oldInfo.displayLabel}`,
    `to=${newSummary}`,
    `at=${params.timestampIso}`,
  ].join(' | ');
}

// =============================================================================
// PER-CLIENT, PER-DEPARTMENT ASSIGNMENT HELPERS
// =============================================================================

export const NOT_ASSIGNED_LABEL_AR = 'غير معيّن';
export const NOT_ASSIGNED_OPTION_LABEL = 'غير معيّن / Not assigned';

export interface ClientDepartmentAssignmentOption {
  key: ClientDepartmentKey;
  labelAr: string;
  labelEn: string;
  fullLabel: string;
  taskCategory: TaskCategory;
}

/**
 * Exact 4 per-client department assignment slots shown in Admin Client Management
 * and resolved per-task on Operations views.
 */
export const CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS: readonly ClientDepartmentAssignmentOption[] = [
  {
    key: 'account_manager',
    labelAr: 'الأكونت مانجمنت',
    labelEn: 'Account Management',
    fullLabel: 'الأكونت مانجمنت (Account Management)',
    taskCategory: 'account_management',
  },
  {
    key: 'social_media',
    labelAr: 'السوشيال ميديا',
    labelEn: 'Social Media',
    fullLabel: 'السوشيال ميديا (Social Media)',
    taskCategory: 'social_media',
  },
  {
    key: 'seo',
    labelAr: 'السيو',
    labelEn: 'SEO',
    fullLabel: 'السيو (SEO)',
    taskCategory: 'seo',
  },
  {
    key: 'media_buying',
    labelAr: 'الميديا باينج',
    labelEn: 'Media Buying',
    fullLabel: 'الميديا باينج (Media Buying)',
    taskCategory: 'media_buying',
  },
] as const;

const CLIENT_DEPT_KEY_SET = new Set<string>(
  CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((o) => o.key)
);

export function isClientDepartmentKey(value: unknown): value is ClientDepartmentKey {
  return typeof value === 'string' && CLIENT_DEPT_KEY_SET.has(value);
}

export function clientDepartmentKeyToTaskCategory(dept: ClientDepartmentKey): TaskCategory {
  const found = CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.find((o) => o.key === dept);
  return found ? found.taskCategory : 'account_management';
}

export function taskCategoryToClientDepartmentKey(
  category: TaskCategory | ClientDepartmentKey | string | null | undefined
): ClientDepartmentKey | null {
  if (!category || typeof category !== 'string') return null;
  const trimmed = category.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower === 'account_management' ||
    lower === 'account_manager' ||
    lower === 'account management' ||
    trimmed === 'أكونت مانجمنت' ||
    trimmed === 'الأكونت مانجمنت' ||
    trimmed === 'قسم الأكونت مانجمنت'
  ) {
    return 'account_manager';
  }
  const deptId = normalizeToDepartmentId(trimmed);
  if (deptId) return deptId;
  return null;
}

export function getClientDepartmentLabelAr(
  deptOrCategory: ClientDepartmentKey | TaskCategory | string | null | undefined
): string {
  const key = taskCategoryToClientDepartmentKey(deptOrCategory);
  if (!key) return 'عام';
  const found = CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.find((o) => o.key === key);
  return found ? found.labelAr : 'عام';
}

/**
 * Cleans a raw `departmentAssignments` map, retaining only the 4 canonical keys
 * with non-empty string user IDs. Never invents values.
 */
export function sanitizeClientDepartmentAssignments(
  raw: unknown
): ClientDepartmentAssignments {
  const clean: ClientDepartmentAssignments = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const opt of CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS) {
    const val = (raw as Record<string, unknown>)[opt.key];
    if (typeof val === 'string' && val.trim()) {
      clean[opt.key] = val.trim();
    }
  }
  return clean;
}

/**
 * Updates ONLY the tasks belonging to a single department (`department`) on a client.
 * - Never modifies tasks belonging to any other department.
 * - When `targetUserName` is a non-empty string: sets `assignedTo` to that user's name.
 * - When `targetUserName` is null/empty (cleared to Not assigned): clears `assignedTo` to ''
 *   and NEVER invents a fallback assignee.
 */
export function applyDepartmentAssignmentToTasks(
  tasks: readonly TaskItem[] | null | undefined,
  params: {
    department: ClientDepartmentKey;
    targetUserName: string | null;
  }
): {
  tasks: TaskItem[];
  updatedTasks: TaskItem[];
  updatedCount: number;
} {
  const list = Array.isArray(tasks) ? tasks : [];
  const targetCategory = clientDepartmentKeyToTaskCategory(params.department);
  const nextAssignee =
    typeof params.targetUserName === 'string' && params.targetUserName.trim()
      ? params.targetUserName.trim()
      : '';
  const updatedTasks: TaskItem[] = [];

  const nextTasks = list.map((task) => {
    const taskDeptKey = taskCategoryToClientDepartmentKey(task.category);
    if (taskDeptKey !== params.department && task.category !== targetCategory) {
      return task;
    }
    const currentAssignee = (task.assignedTo || '').trim();
    if (currentAssignee === nextAssignee) {
      return task;
    }
    const updated: TaskItem = {
      ...task,
      assignedTo: nextAssignee,
    };
    updatedTasks.push(updated);
    return updated;
  });

  return {
    tasks: nextTasks,
    updatedTasks,
    updatedCount: updatedTasks.length,
  };
}

export interface ValidatedDepartmentAssignmentChange {
  clientId: string;
  clientName: string;
  clientCode: string;
  department: ClientDepartmentKey;
  departmentLabelAr: string;
  oldUserId: string;
  oldUserName: string;
  newUserId: string;
  newUserName: string | null;
  nextDepartmentAssignments: ClientDepartmentAssignments;
  affectedTaskCount: number;
}

export type ValidateDepartmentAssignmentResult =
  | { ok: true; change: ValidatedDepartmentAssignmentChange }
  | { ok: false; error: string };

/**
 * Validates a single per-department assignment change for a client:
 * - `department` must be one of the 4 canonical keys.
 * - `targetUserId` must be EITHER `''` (Not assigned) OR an active non-fictional
 *   user from `filterAllowedTransferUsers(existingUsers)` (never invented staff).
 * - Produces the next `departmentAssignments` map changing ONLY that one department.
 */
export function validateClientDepartmentAssignmentChange(params: {
  client: Client;
  department: string;
  targetUserId: string;
  existingUsers: readonly TransferCandidateUser[];
  usersMap?: Record<string, string>;
}): ValidateDepartmentAssignmentResult {
  const { client, department, targetUserId, existingUsers, usersMap } = params;

  if (!isClientDepartmentKey(department)) {
    return {
      ok: false,
      error: 'القسم المختار غير صالح ضمن قائمة الأقسام المعتمدة.',
    };
  }

  const allowedUsers = filterAllowedTransferUsers(existingUsers);
  const trimmedTargetId = (targetUserId || '').trim();

  let targetUser: TransferCandidateUser | null = null;
  if (trimmedTargetId) {
    targetUser = allowedUsers.find((u) => u.id === trimmedTargetId) || null;
    if (!targetUser) {
      return {
        ok: false,
        error: 'المستخدم المختار غير موجود ضمن المستخدمين المعتمدين في النظام.',
      };
    }
  }

  const currentMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
  const oldUserId = currentMap[department] || '';
  const oldMatched = oldUserId
    ? allowedUsers.find((u) => u.id === oldUserId)
    : null;
  const oldUserName = oldUserId
    ? oldMatched?.name || usersMap?.[oldUserId] || oldUserId
    : NOT_ASSIGNED_LABEL_AR;

  const nextDepartmentAssignments: ClientDepartmentAssignments = { ...currentMap };
  if (targetUser) {
    nextDepartmentAssignments[department] = targetUser.id;
  } else {
    delete nextDepartmentAssignments[department];
  }

  const taskResult = applyDepartmentAssignmentToTasks(client.tasks || [], {
    department,
    targetUserName: targetUser ? targetUser.name : null,
  });

  return {
    ok: true,
    change: {
      clientId: client.id,
      clientName: client.clientName,
      clientCode: client.code,
      department,
      departmentLabelAr: getClientDepartmentLabelAr(department),
      oldUserId,
      oldUserName,
      newUserId: targetUser ? targetUser.id : '',
      newUserName: targetUser ? targetUser.name : null,
      nextDepartmentAssignments,
      affectedTaskCount: taskResult.updatedCount,
    },
  };
}

export interface DepartmentResponsibleResolution {
  departmentKey: ClientDepartmentKey | null;
  departmentLabelAr: string;
  isAssigned: boolean;
  uid: string | null;
  displayName: string;
}

/**
 * Resolves the responsible person for a specific task's department on a client,
 * strictly from `client.departmentAssignments`.
 * - Never falls back to whole-client `assignedTo` (which is displayed separately as مدير الحساب).
 * - Returns `isAssigned: false` and `displayName: 'غير معيّن'` when no assignee is recorded for that department.
 */
export function resolveDepartmentResponsibleForTask(
  client: Pick<Client, 'departmentAssignments'> | null | undefined,
  taskCategory: TaskCategory | ClientDepartmentKey | string | null | undefined,
  usersMap?: Record<string, string>,
  existingUsers?: readonly TransferCandidateUser[]
): DepartmentResponsibleResolution {
  const departmentKey = taskCategoryToClientDepartmentKey(taskCategory);
  const departmentLabelAr = getClientDepartmentLabelAr(departmentKey);

  if (!client || !departmentKey) {
    return {
      departmentKey,
      departmentLabelAr,
      isAssigned: false,
      uid: null,
      displayName: NOT_ASSIGNED_LABEL_AR,
    };
  }

  const rawUid = client.departmentAssignments?.[departmentKey];
  const uid = typeof rawUid === 'string' && rawUid.trim() ? rawUid.trim() : null;
  if (!uid) {
    return {
      departmentKey,
      departmentLabelAr,
      isAssigned: false,
      uid: null,
      displayName: NOT_ASSIGNED_LABEL_AR,
    };
  }

  const fromList = existingUsers?.find((u) => u.id === uid)?.name;
  const fromMap = usersMap?.[uid];
  const displayName = (fromList || fromMap || uid).trim();

  return {
    departmentKey,
    departmentLabelAr,
    isAssigned: true,
    uid,
    displayName,
  };
}

/**
 * Formats a concise audit-log `field` description for a single-department client assignment change.
 */
export function buildDepartmentAssignmentAuditField(
  change: ValidatedDepartmentAssignmentChange,
  timestampIso: string
): string {
  return [
    `client=${change.clientName} (${change.clientCode})`,
    `dept=${change.department} (${change.departmentLabelAr})`,
    `from=${change.oldUserName}`,
    `to=${change.newUserName || NOT_ASSIGNED_LABEL_AR}`,
    `tasksUpdated=${change.affectedTaskCount}`,
    `at=${timestampIso}`,
  ].join(' | ');
}
