import {
  Client,
  ClientCredentials,
  CredentialDepartment,
  DepartmentAssignment,
  DepartmentId,
  DepartmentType,
  Role,
  SallaStoreAccount,
  ScopedUserProfile,
  TaskCategory,
  TaskItem,
  AppNotification,
} from '../types';
import { resolveEffectiveRole } from './userStatusUtils';

/**
 * Single Source of Truth for Phase 8 Department-Scoped Access.
 *
 * Rules:
 * - Only `employee` and `department_head` are department-scoped roles.
 * - An approved department-scoped user sees ONLY tasks, clients, credentials,
 *   follow-ups, calendar events, report rows, and notifications that match BOTH:
 *     1) their single approved `department` (`social_media` | `seo` | `media_buying`), AND
 *     2) one of their assigned `clientIds`.
 * - A pending or unassigned department-scoped user sees NOTHING of that data.
 * - `admin` sees everything unchanged. `account_manager` and `client_portal`
 *   remain governed by their existing role logic.
 */

export const DEPARTMENT_IDS: readonly DepartmentId[] = [
  'social_media',
  'seo',
  'media_buying',
] as const;

export interface DepartmentMeta {
  id: DepartmentId;
  labelAr: string;
  labelEn: string;
  fullLabel: string;
  taskCategory: TaskCategory;
  credentialDepartment: CredentialDepartment;
  departmentType: DepartmentType;
  badgeClass: string;
}

export const DEPARTMENT_META: Record<DepartmentId, DepartmentMeta> = {
  social_media: {
    id: 'social_media',
    labelAr: 'سوشيال ميديا',
    labelEn: 'Social Media',
    fullLabel: 'سوشيال ميديا (Social Media)',
    taskCategory: 'social_media',
    credentialDepartment: 'سوشيال ميديا',
    departmentType: 'قسم السوشيال ميديا',
    badgeClass: 'bg-pink-50 text-pink-700 border-pink-200',
  },
  seo: {
    id: 'seo',
    labelAr: 'سيو',
    labelEn: 'SEO',
    fullLabel: 'سيو (SEO)',
    taskCategory: 'seo',
    credentialDepartment: 'سيو',
    departmentType: 'قسم السيو',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  media_buying: {
    id: 'media_buying',
    labelAr: 'ميديا باينج',
    labelEn: 'Media Buying',
    fullLabel: 'ميديا باينج (Media Buying)',
    taskCategory: 'media_buying',
    credentialDepartment: 'ميديا باينج',
    departmentType: 'قسم الميديا باينج',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

export const WAITING_APPROVAL_EMPTY_STATE_AR =
  'لا توجد بيانات صلاحية الوصول بعد — بانتظار موافقة المدير';
export const NO_DEPT_TASKS_FOR_CLIENT_AR =
  'لا توجد مهام في قسمك لهذا العميل';
export const NO_DEPT_CREDENTIALS_FOR_CLIENT_AR =
  'لا توجد بيانات حسابات مخصّصة لقسمك لهذا العميل';
export const NO_DEPT_ITEMS_AR =
  'لا توجد بيانات متاحة ضمن نطاق قسمك والعملاء المخصّصين لك';

export interface DepartmentClientOption {
  id: string;
  code: string;
  labelAr: string;
  labelEn: string;
  displayLabel: string;
  /** Alternative IDs or normalized markers that match this canonical client. */
  matchCodes: string[];
  matchNameSubstrings: string[];
}

/**
 * The exact two canonical client options for Phase 8 department scoping:
 * - Abdullah / Ramah R2 (cli-1794406164146)
 * - Soomi Land R1 (cli-soomi-land-r1)
 */
export const CANONICAL_DEPARTMENT_CLIENT_OPTIONS: readonly DepartmentClientOption[] = [
  {
    id: 'cli-1794406164146',
    code: 'R2',
    labelAr: 'عبد الله / رمّاح (R2)',
    labelEn: 'Abdullah / Ramah R2',
    displayLabel: 'Abdullah / Ramah R2 (عبد الله / رمّاح)',
    matchCodes: ['R2'],
    matchNameSubstrings: ['عبد الله', 'عبدالله', 'رمّاح', 'رماح', 'ramah', 'abdullah'],
  },
  {
    id: 'cli-soomi-land-r1',
    code: 'R1',
    labelAr: 'سومي لاند (R1)',
    labelEn: 'Soomi Land R1',
    displayLabel: 'Soomi Land R1 (سومي لاند)',
    matchCodes: ['R1'],
    matchNameSubstrings: ['soomi', 'سومي'],
  },
] as const;

export function isDepartmentId(value: unknown): value is DepartmentId {
  return value === 'social_media' || value === 'seo' || value === 'media_buying';
}

/**
 * Normalizes any existing TaskCategory, CredentialDepartment, DepartmentType,
 * or free-text label into a canonical DepartmentId (or null if outside the 3 departments).
 */
export function normalizeToDepartmentId(input: unknown): DepartmentId | null {
  if (!input || typeof input !== 'string') return null;
  const raw = input.trim();
  const lower = raw.toLowerCase();

  if (
    lower === 'social_media' ||
    lower === 'social media' ||
    raw === 'سوشيال ميديا' ||
    raw === 'قسم السوشيال ميديا' ||
    lower.includes('social')
  ) {
    return 'social_media';
  }

  if (
    lower === 'seo' ||
    raw === 'سيو' ||
    raw === 'قسم السيو' ||
    lower.includes('seo')
  ) {
    return 'seo';
  }

  if (
    lower === 'media_buying' ||
    lower === 'media buying' ||
    raw === 'ميديا باينج' ||
    raw === 'قسم الميديا باينج' ||
    lower.includes('media')
  ) {
    return 'media_buying';
  }

  return null;
}

export function departmentIdToTaskCategory(dept: DepartmentId): TaskCategory {
  return DEPARTMENT_META[dept].taskCategory;
}

export function departmentIdToCredentialDepartment(dept: DepartmentId): CredentialDepartment {
  return DEPARTMENT_META[dept].credentialDepartment;
}

export function departmentIdToDepartmentType(dept: DepartmentId): DepartmentType {
  return DEPARTMENT_META[dept].departmentType;
}

export function getDepartmentLabelAr(dept: DepartmentId | null | undefined): string {
  if (!dept || !isDepartmentId(dept)) return 'غير محدد';
  return DEPARTMENT_META[dept].labelAr;
}

export function getDepartmentLabelFull(dept: DepartmentId | null | undefined): string {
  if (!dept || !isDepartmentId(dept)) return 'غير محدد (Unassigned)';
  return DEPARTMENT_META[dept].fullLabel;
}

/**
 * Resolves the two exact canonical client options against whatever clients
 * are currently loaded (matching existing live IDs/codes when present).
 */
export function resolveDepartmentClientOptions(clients: Client[] = []): DepartmentClientOption[] {
  return CANONICAL_DEPARTMENT_CLIENT_OPTIONS.map((opt) => {
    const matched = clients.find((c) => {
      if (c.isDeleted) return false;
      if (c.id === opt.id) return true;
      const codeUpper = String(c.code || '').trim().toUpperCase();
      if (opt.matchCodes.includes(codeUpper)) return true;
      const nameLower = String(c.clientName || '').toLowerCase();
      return opt.matchNameSubstrings.some((sub) => nameLower.includes(sub));
    });

    if (matched) {
      return {
        ...opt,
        id: matched.id,
        code: matched.code || opt.code,
      };
    }
    return { ...opt };
  });
}

export function getClientDisplayLabelById(clientId: string, clients: Client[] = []): string {
  const canonical = CANONICAL_DEPARTMENT_CLIENT_OPTIONS.find((c) => c.id === clientId);
  if (canonical) return canonical.displayLabel;

  const found = clients.find((c) => c.id === clientId);
  if (found) {
    const code = found.code ? ` (${found.code})` : '';
    return `${found.clientName}${code}`;
  }
  return clientId;
}

function resolveUserRole(user: ScopedUserProfile | null | undefined): Role {
  if (!user) return 'pending';
  return resolveEffectiveRole(user.claimRole, user.role).role;
}

/**
 * Returns true ONLY for department-scoped roles (`employee` and `department_head`).
 * Returns false for `admin`, `account_manager`, `client_portal`, and `pending`.
 */
export function isDepartmentScopedUser(user: ScopedUserProfile | null | undefined): boolean {
  if (!user) return false;
  const role = resolveUserRole(user);
  return role === 'employee' || role === 'department_head';
}

/**
 * Whether the user is allowed to view a client's phone/contact number and WhatsApp link.
 * - `admin` and `account_manager`: true.
 * - Department-scoped staff (Social Media, Media Buying, SEO — `employee` / `department_head`),
 *   `client_portal`, and `pending`: false.
 */
export function canViewClientContactNumber(
  user: ScopedUserProfile | null | undefined,
  clientOrId?: ClientWithDeptAssignments | string | null
): boolean {
  if (!user) return false;
  const role = resolveUserRole(user);
  if (role === 'admin' || role === 'account_manager') return true;
  if (clientOrId !== undefined && isUserWholeClientAssignee(clientOrId, user)) {
    return true;
  }
  return false;
}

/**
 * Whether the user is allowed to view/reveal/edit a client's Social Media accounts & passwords.
 * - `admin` and `account_manager`: true.
 * - Department-scoped staff (`employee` / `department_head`): true ONLY when `'social_media'`
 *   is among their allowed departments (for `clientOrId` when provided, or their approved
 *   department assignment), OR when they are the whole-client owner / Account Manager for `clientOrId`.
 *   SEO (`سيو`) and Media Buying (`ميديا باينج`) employees always get `false`.
 * - `client_portal`, `pending`, or unassigned users: false.
 */
export function canViewSocialMediaCredentials(
  user: ScopedUserProfile | null | undefined,
  clientOrId?: ClientWithDeptAssignments | string | null
): boolean {
  if (!user) return false;
  const role = resolveUserRole(user);
  if (role === 'admin' || role === 'account_manager') return true;
  if (!isDepartmentScopedUser(user)) return false;

  const approved = getApprovedDepartmentAssignment(user);
  if (approved) {
    if (approved.department !== 'social_media') return false;
    if (clientOrId !== undefined) {
      if (
        !clientMatchesAssignedIds(clientOrId, approved.clientIds) ||
        isUserBlockedByClientDepartmentAssignment(clientOrId, user, 'social_media')
      ) {
        return false;
      }
    }
    return true;
  }

  if (hasExplicitlyPendingDepartmentAssignment(user)) return false;
  if (clientOrId !== undefined) {
    if (isUserWholeClientAssignee(clientOrId, user)) return true;
    return getAllowedDepartmentsForClient(user, clientOrId).includes('social_media');
  }
  return false;
}

/**
 * Returns the approved DepartmentAssignment ONLY when:
 * - the user is a department-scoped user (`employee` or `department_head`)
 * - `departmentAssignment.status === 'approved'`
 * - `departmentAssignment.department` is a valid canonical `DepartmentId`
 * - `departmentAssignment.clientIds` is a non-empty array of strings
 *
 * Otherwise returns null (fail-closed).
 */
export function getApprovedDepartmentAssignment(
  user: ScopedUserProfile | null | undefined
): DepartmentAssignment | null {
  if (!isDepartmentScopedUser(user)) return null;
  const assignment = user?.departmentAssignment;
  if (!assignment) return null;
  if (assignment.status !== 'approved') return null;
  if (!isDepartmentId(assignment.department)) return null;
  if (!Array.isArray(assignment.clientIds) || assignment.clientIds.length === 0) return null;
  const cleanClientIds = assignment.clientIds
    .map((id) => String(id || '').trim())
    .filter(Boolean);
  if (cleanClientIds.length === 0) return null;

  return {
    ...assignment,
    clientIds: Array.from(new Set(cleanClientIds)),
  };
}

/**
 * True when a department-scoped user (`employee` / `department_head`) does NOT yet
 * have an approved assignment (pending approval, revoked, or no clients assigned)
 * AND has no explicit per-client department assignment in `clients`.
 *
 * Strictly fail-closed:
 * - If `user.departmentAssignment.status === 'pending'`, ALWAYS returns `true`
 *   even if their UID appears in `client.departmentAssignments`.
 */
export function isPendingOrUnassignedDepartmentUser(
  user: ScopedUserProfile | null | undefined,
  clients?: readonly (ClientWithDeptAssignments & { isDeleted?: boolean })[] | null
): boolean {
  if (!isDepartmentScopedUser(user)) return false;
  if (getApprovedDepartmentAssignment(user) !== null) return false;
  if (hasExplicitlyPendingDepartmentAssignment(user)) return true;

  if (Array.isArray(clients)) {
    const hasDirectClientAssignment = clients.some(
      (c) =>
        !c.isDeleted &&
        (isUserWholeClientAssignee(c, user) ||
          getUserAssignedDepartmentsOnClient(c, user).length > 0)
    );
    if (hasDirectClientAssignment) return false;
  }

  return true;
}

/**
 * Checks whether a client (or clientId string) is included in the assigned clientIds.
 * Matches by exact ID, and also bridges canonical code equivalence (R1 / R2) when a
 * Client object is supplied so preview assignments match live client docs cleanly.
 */
export function clientMatchesAssignedIds(
  clientOrId: Pick<Client, 'id' | 'code' | 'clientName'> | string | null | undefined,
  assignedClientIds: readonly string[]
): boolean {
  if (!clientOrId || !assignedClientIds.length) return false;

  if (typeof clientOrId === 'string') {
    return assignedClientIds.includes(clientOrId);
  }

  if (assignedClientIds.includes(clientOrId.id)) return true;

  // Match canonical option alias (e.g. if a live R2/R1 client uses a different doc ID)
  const codeUpper = String(clientOrId.code || '').trim().toUpperCase();
  const nameLower = String(clientOrId.clientName || '').toLowerCase();
  for (const opt of CANONICAL_DEPARTMENT_CLIENT_OPTIONS) {
    if (!assignedClientIds.includes(opt.id)) continue;
    if (codeUpper && opt.matchCodes.includes(codeUpper)) return true;
    if (nameLower && opt.matchNameSubstrings.some((sub) => nameLower.includes(sub))) return true;
  }

  return false;
}

type ClientWithDeptAssignments = Pick<Client, 'id' | 'code' | 'clientName'> & {
  departmentAssignments?: Client['departmentAssignments'];
  createdBy?: string | null;
  assignedTo?: string | null;
};

function getScopedUserId(user: ScopedUserProfile | null | undefined): string {
  if (!user) return '';
  return String(user.uid || user.id || '').trim();
}

function hasExplicitlyPendingDepartmentAssignment(
  user: ScopedUserProfile | null | undefined
): boolean {
  return user?.departmentAssignment?.status === 'pending';
}

/**
 * Returns true when an active (non-pending) user without a single-department
 * `user.departmentAssignment` is explicitly assigned as the whole-client owner or
 * Account Management responsible on `client`:
 *   - `client.departmentAssignments?.account_manager === userUid`, OR
 *   - `client.createdBy === userUid`, OR
 *   - `client.assignedTo === userUid`.
 *
 * Strictly fail-closed:
 * - Always `false` for pending users (`departmentAssignment.status === 'pending'`).
 * - Always `false` when the user has an approved single-department `user.departmentAssignment`.
 * - Never matches Social Media / SEO / Media Buying specialist assignments.
 */
export function isUserWholeClientAssignee(
  client: ClientWithDeptAssignments | string | null | undefined,
  user: ScopedUserProfile | null | undefined
): boolean {
  if (!client || typeof client === 'string' || !user) return false;
  if (hasExplicitlyPendingDepartmentAssignment(user)) return false;
  if (getApprovedDepartmentAssignment(user) !== null) return false;
  const userUid = getScopedUserId(user);
  if (!userUid) return false;

  const amUid =
    typeof client.departmentAssignments?.account_manager === 'string'
      ? client.departmentAssignments.account_manager.trim()
      : '';
  if (amUid && amUid === userUid) return true;

  const creatorUid = typeof client.createdBy === 'string' ? client.createdBy.trim() : '';
  if (creatorUid && creatorUid === userUid) return true;

  const assignedToUid = typeof client.assignedTo === 'string' ? client.assignedTo.trim() : '';
  if (assignedToUid && assignedToUid === userUid) return true;

  return false;
}

/**
 * Reads the explicit per-client department assignee UID from `client.departmentAssignments`
 * for a given canonical `DepartmentId`, or null if none is recorded.
 */
export function getClientDepartmentAssignedUid(
  client: ClientWithDeptAssignments | string | null | undefined,
  department: DepartmentId
): string | null {
  if (!client || typeof client === 'string') return null;
  const raw = client.departmentAssignments?.[department];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/**
 * Returns the canonical `DepartmentId`s (`social_media` | `seo` | `media_buying`)
 * that `user` is explicitly assigned to on `client` via `client.departmentAssignments`.
 * Returns `[]` if `user.departmentAssignment.status === 'pending'` (fail-closed).
 */
export function getUserAssignedDepartmentsOnClient(
  client: ClientWithDeptAssignments | string | null | undefined,
  user: ScopedUserProfile | null | undefined
): DepartmentId[] {
  if (!client || typeof client === 'string' || !user) return [];
  if (hasExplicitlyPendingDepartmentAssignment(user)) return [];
  const userUid = getScopedUserId(user);
  if (!userUid) return [];

  const assigned: DepartmentId[] = [];
  for (const deptId of DEPARTMENT_IDS) {
    if (getClientDepartmentAssignedUid(client, deptId) === userUid) {
      assigned.push(deptId);
    }
  }
  return assigned;
}

/**
 * Resolves the allowed canonical `DepartmentId`s for a department-scoped user on a given client:
 * 1. If the user has an approved `user.departmentAssignment`, checks assigned `clientIds`
 *    and ensures they are not blocked by `client.departmentAssignments`.
 * 2. If `user.departmentAssignment.status === 'pending'`, always returns `[]` (fail-closed).
 * 3. Otherwise (active `employee` / `department_head` with no `user.departmentAssignment`),
 *    honors explicit per-client assignments recorded in `client.departmentAssignments`.
 */
function getAllowedDepartmentsForClient(
  user: ScopedUserProfile | null | undefined,
  clientOrId: ClientWithDeptAssignments | string | null | undefined
): DepartmentId[] {
  if (!user || !isDepartmentScopedUser(user)) return [];

  const approved = getApprovedDepartmentAssignment(user);
  if (approved) {
    if (!clientMatchesAssignedIds(clientOrId, approved.clientIds)) return [];
    if (isUserBlockedByClientDepartmentAssignment(clientOrId, user, approved.department)) {
      return [];
    }
    return [approved.department];
  }

  if (hasExplicitlyPendingDepartmentAssignment(user)) return [];
  return getUserAssignedDepartmentsOnClient(clientOrId, user);
}

/**
 * Returns true if an `employee` is explicitly blocked from viewing `client` for `department`
 * because `client.departmentAssignments[department]` is explicitly assigned to a DIFFERENT user ID.
 *
 * Strictly narrows access (never broadens):
 * - Pending/unassigned users remain blocked by `getApprovedDepartmentAssignment`.
 * - `department_head`, `admin`, `account_manager`, `client_portal` visibility rules are untouched.
 * - If `client.departmentAssignments[department]` is unset/empty, falls back to existing approved assignment.
 */
export function isUserBlockedByClientDepartmentAssignment(
  clientOrId: ClientWithDeptAssignments | string | null | undefined,
  user: ScopedUserProfile | null | undefined,
  department: DepartmentId
): boolean {
  if (!user || !clientOrId || typeof clientOrId === 'string') return false;
  const role = resolveUserRole(user);
  if (role !== 'employee') return false;

  const assignedUid = getClientDepartmentAssignedUid(clientOrId, department);
  if (!assignedUid) return false;

  const userUid = getScopedUserId(user);
  if (!userUid) return true;
  return assignedUid !== userUid;
}

/**
 * Returns true if `user` is explicitly listed as the assignee for `department` on `client`.
 */
export function isUserAssignedToClientDepartment(
  client: ClientWithDeptAssignments | null | undefined,
  user: ScopedUserProfile | null | undefined,
  department: DepartmentId
): boolean {
  if (!client || !user) return false;
  const assignedUid = getClientDepartmentAssignedUid(client, department);
  const userUid = getScopedUserId(user);
  return Boolean(assignedUid && userUid && assignedUid === userUid);
}

/**
 * Can the user view data belonging to `department`?
 * - Admin / Account Manager: true (not department-scoped).
 * - Department-scoped user: true ONLY if they have an approved assignment matching `department`,
 *   OR (when `clientOrId` is provided and user is not pending) they are explicitly assigned to
 *   `department` on that client via `client.departmentAssignments`.
 * - Pending / unassigned department user: false.
 */
export function canViewDepartment(
  user: ScopedUserProfile | null | undefined,
  department: DepartmentId | TaskCategory | CredentialDepartment | DepartmentType | string | null | undefined,
  clientOrId?: ClientWithDeptAssignments | string | null
): boolean {
  if (!user) return false;
  if (!isDepartmentScopedUser(user)) {
    const role = resolveUserRole(user);
    return role === 'admin' || role === 'account_manager';
  }

  const normalized = normalizeToDepartmentId(department);
  if (!normalized) return false;

  const approved = getApprovedDepartmentAssignment(user);
  if (approved) {
    if (clientOrId !== undefined && isUserBlockedByClientDepartmentAssignment(clientOrId, user, approved.department)) {
      return false;
    }
    return approved.department === normalized;
  }

  if (hasExplicitlyPendingDepartmentAssignment(user)) return false;
  if (clientOrId !== undefined) {
    if (isUserWholeClientAssignee(clientOrId, user)) return true;
    return getUserAssignedDepartmentsOnClient(clientOrId, user).includes(normalized);
  }
  return false;
}

/**
 * Can the user view the given client under department scoping?
 */
export function canViewClientInDepartmentScope(
  user: ScopedUserProfile | null | undefined,
  clientOrId: ClientWithDeptAssignments | string | null | undefined
): boolean {
  if (!user) return false;
  if (!isDepartmentScopedUser(user)) {
    const role = resolveUserRole(user);
    return role === 'admin' || role === 'account_manager' || role === 'client_portal';
  }

  if (isUserWholeClientAssignee(clientOrId, user)) return true;
  return getAllowedDepartmentsForClient(user, clientOrId).length > 0;
}

/**
 * Filters tasks by department scope (and optional client context).
 * - Non-department-scoped users (Admin, Account Manager): returns all tasks unchanged.
 * - Pending/unassigned department user: returns [].
 * - Whole-client assignee (owner / Account Manager on `client`): returns all tasks for that client.
 * - Approved department user (or active employee explicitly assigned to a department on `client`):
 *   returns ONLY tasks whose `category` matches their allowed department(s) for that client.
 */
export function filterTasksByDepartmentScope<
  T extends Pick<TaskItem, 'category'> & { clientId?: string }
>(
  tasks: readonly T[] | null | undefined,
  user: ScopedUserProfile | null | undefined,
  clientOrId?: ClientWithDeptAssignments | string
): T[] {
  if (!Array.isArray(tasks)) return [];
  if (!isDepartmentScopedUser(user)) {
    return [...tasks];
  }

  const approved = getApprovedDepartmentAssignment(user);
  if (approved) {
    if (clientOrId !== undefined) {
      if (!clientMatchesAssignedIds(clientOrId, approved.clientIds)) return [];
      if (isUserBlockedByClientDepartmentAssignment(clientOrId, user, approved.department)) {
        return [];
      }
    }

    return tasks.filter((task) => {
      const taskDept = normalizeToDepartmentId(task.category);
      if (taskDept !== approved.department) return false;

      if (clientOrId === undefined && task.clientId) {
        if (!clientMatchesAssignedIds(task.clientId, approved.clientIds)) return false;
      }

      return true;
    });
  }

  if (isUserWholeClientAssignee(clientOrId, user)) {
    return [...tasks];
  }

  const allowedDepts = getAllowedDepartmentsForClient(user, clientOrId);
  if (allowedDepts.length === 0) return [];

  return tasks.filter((task) => {
    const taskDept = normalizeToDepartmentId(task.category);
    return taskDept !== null && allowedDepts.includes(taskDept);
  });
}

/**
 * Filters a client's credentials object so a department-scoped user sees ONLY
 * credential entries explicitly tagged with their allowed department(s) on that client.
 *
 * - Admin / Account Manager: returns credentials unchanged.
 * - Pending/unassigned department user OR unassigned client: returns empty credentials object.
 * - Allowed department user:
 *   - `gmailEmail`/`gmailPassword`/`gmailRecovery`: kept ONLY if `gmailDepartment` matches allowed dept.
 *   - `socialAccounts`: kept ONLY where `department` matches allowed dept.
 *   - `adAccessAccounts`: kept ONLY where `department` matches allowed dept.
 *   - `wordpressSites`: kept ONLY where `department` matches allowed dept.
 *   - `sallaAccounts`: if store-level `department` matches allowed dept, keep store + matching accessEmails;
 *     otherwise strip `mainEmailOrPhone`, `mainPassword`, `apiToken`, `notes` and keep ONLY matching `accessEmails`
 *     (omit store entirely if it has neither matching store dept nor matching accessEmails).
 *   - `notes`: hidden from department-scoped users (shared/account-level note).
 */
export function filterCredentialsByDepartmentScope(
  credentials: ClientCredentials | null | undefined,
  user: ScopedUserProfile | null | undefined,
  clientOrId?: ClientWithDeptAssignments | string
): ClientCredentials {
  if (!credentials) {
    return {
      socialAccounts: [],
      adAccessAccounts: [],
      sallaAccounts: [],
      wordpressSites: [],
    };
  }

  if (!isDepartmentScopedUser(user)) {
    return credentials;
  }

  const emptyCreds: ClientCredentials = {
    socialAccounts: [],
    adAccessAccounts: [],
    sallaAccounts: [],
    wordpressSites: [],
  };

  if (isUserWholeClientAssignee(clientOrId, user)) {
    return credentials;
  }

  let allowedDepts: DepartmentId[] = [];
  const approved = getApprovedDepartmentAssignment(user);
  if (approved) {
    if (clientOrId !== undefined) {
      if (
        !clientMatchesAssignedIds(clientOrId, approved.clientIds) ||
        isUserBlockedByClientDepartmentAssignment(clientOrId, user, approved.department)
      ) {
        return emptyCreds;
      }
    }
    allowedDepts = [approved.department];
  } else {
    allowedDepts = getAllowedDepartmentsForClient(user, clientOrId);
    if (allowedDepts.length === 0) {
      return emptyCreds;
    }
  }

  const matchesAllowedDept = (rawDept: unknown): boolean => {
    const normalized = normalizeToDepartmentId(rawDept);
    return normalized !== null && allowedDepts.includes(normalized);
  };

  const gmailMatches =
    !credentials.gmailIsDeleted &&
    matchesAllowedDept(credentials.gmailDepartment);

  // Social media passwords/accounts are NEVER visible to SEO or Media Buying employees,
  // even if an entry was mis-tagged with another department.
  const canSeeSocial = allowedDepts.includes('social_media');
  const socialAccounts = canSeeSocial
    ? (credentials.socialAccounts || []).filter(
        (acc) => !acc.isDeleted && matchesAllowedDept(acc.department ?? 'سوشيال ميديا')
      )
    : [];

  const adAccessAccounts = (credentials.adAccessAccounts || []).filter(
    (acc) => !acc.isDeleted && matchesAllowedDept(acc.department)
  );

  const wordpressSites = (credentials.wordpressSites || []).filter(
    (site) => !site.isDeleted && matchesAllowedDept(site.department)
  );

  const sallaAccounts: SallaStoreAccount[] = [];
  for (const store of credentials.sallaAccounts || []) {
    if (store.isDeleted) continue;
    const storeDeptMatches = matchesAllowedDept(store.department);
    const matchingAccessEmails = (store.accessEmails || []).filter(
      (ae) => !ae.isDeleted && matchesAllowedDept(ae.department)
    );

    if (storeDeptMatches) {
      sallaAccounts.push({
        ...store,
        accessEmails: matchingAccessEmails,
      });
    } else if (matchingAccessEmails.length > 0) {
      // Strip store owner main credentials when store-level department is not the user's department
      sallaAccounts.push({
        id: store.id,
        storeName: store.storeName,
        storeUrl: store.storeUrl,
        department: store.department,
        accessEmails: matchingAccessEmails,
      });
    }
  }

  return {
    ...(gmailMatches
      ? {
          gmailEmail: credentials.gmailEmail,
          gmailPassword: credentials.gmailPassword,
          gmailRecovery: credentials.gmailRecovery,
          gmailDepartment: credentials.gmailDepartment,
          gmailLastChangedAt: credentials.gmailLastChangedAt,
          gmailExpiresAt: credentials.gmailExpiresAt,
          gmailMigratedAt: credentials.gmailMigratedAt,
        }
      : {}),
    socialAccounts,
    adAccessAccounts,
    sallaAccounts,
    wordpressSites,
  };
}

/**
 * Counts how many visible credential records exist in a filtered ClientCredentials object.
 */
export function countVisibleCredentials(credentials: ClientCredentials | null | undefined): number {
  if (!credentials) return 0;
  let count = 0;
  if (credentials.gmailEmail || credentials.gmailPassword) count += 1;
  count += (credentials.socialAccounts || []).length;
  count += (credentials.adAccessAccounts || []).length;
  count += (credentials.wordpressSites || []).length;
  for (const store of credentials.sallaAccounts || []) {
    const hasMain = Boolean(store.mainEmailOrPhone || store.mainPassword || store.apiToken);
    const accessCount = (store.accessEmails || []).length;
    count += (hasMain ? 1 : 0) + accessCount;
  }
  return count;
}

/**
 * Filters a list of clients for department-scoped users at the DATA SELECTOR level.
 * Each returned client also has its `tasks`, `credentials`, `dailyActivations`, and top-level
 * legacy `gmailEmail` scoped to the user's allowed department(s) for that client so no
 * cross-department data leaks into any downstream table, board, chart, or modal.
 */
export function filterClientsByDepartmentScope(
  clients: readonly Client[] | null | undefined,
  user: ScopedUserProfile | null | undefined
): Client[] {
  if (!Array.isArray(clients)) return [];
  if (!isDepartmentScopedUser(user)) {
    return [...clients];
  }

  const scoped: Client[] = [];
  for (const client of clients) {
    if (isUserWholeClientAssignee(client, user)) {
      scoped.push(client);
      continue;
    }

    const allowedDepts = getAllowedDepartmentsForClient(user, client);
    if (allowedDepts.length === 0) continue;

    const stripContact = !canViewClientContactNumber(user, client);
    const scopedTasks = filterTasksByDepartmentScope(client.tasks || [], user, client);
    const scopedCredentials = filterCredentialsByDepartmentScope(client.credentials, user, client);
    const scopedActivations = (client.dailyActivations || []).filter((act) => {
      const normalized = normalizeToDepartmentId(act.department);
      return normalized !== null && allowedDepts.includes(normalized);
    });

    scoped.push({
      ...client,
      ...(stripContact ? { clientNumber: '' } : {}),
      tasks: scopedTasks,
      credentials: scopedCredentials,
      gmailEmail: scopedCredentials.gmailEmail || '',
      dailyActivations: scopedActivations,
    });
  }
  return scoped;
}

/**
 * Filters follow-up items (FocusView / overdue lists / escalations) by department & client scope.
 */
export function filterFollowUpsByDepartmentScope<
  T extends {
    clientId?: string;
    client?: ClientWithDeptAssignments;
    category?: TaskCategory | string;
    department?: DepartmentId | TaskCategory | CredentialDepartment | DepartmentType | string;
    task?: Pick<TaskItem, 'category'>;
  }
>(
  items: readonly T[] | null | undefined,
  user: ScopedUserProfile | null | undefined
): T[] {
  if (!Array.isArray(items)) return [];
  if (!isDepartmentScopedUser(user)) return [...items];

  return items.filter((item) => {
    const clientTarget = item.client ?? item.clientId;
    if (isUserWholeClientAssignee(clientTarget, user)) return true;

    const allowedDepts = getAllowedDepartmentsForClient(user, clientTarget);
    if (allowedDepts.length === 0) return false;

    const deptRaw = item.task?.category ?? item.category ?? item.department;
    const normalized = normalizeToDepartmentId(deptRaw);
    return normalized !== null && allowedDepts.includes(normalized);
  });
}

/**
 * Filters calendar events by department & client scope.
 */
export function filterCalendarEventsByDepartmentScope<
  T extends {
    clientId?: string;
    client?: ClientWithDeptAssignments;
    category?: TaskCategory | string;
    department?: DepartmentId | TaskCategory | CredentialDepartment | DepartmentType | string;
    type?: string;
  }
>(
  events: readonly T[] | null | undefined,
  user: ScopedUserProfile | null | undefined
): T[] {
  if (!Array.isArray(events)) return [];
  if (!isDepartmentScopedUser(user)) return [...events];

  return events.filter((event) => {
    const clientTarget = event.client ?? event.clientId;
    if (isUserWholeClientAssignee(clientTarget, user)) return true;

    const allowedDepts = getAllowedDepartmentsForClient(user, clientTarget);
    if (allowedDepts.length === 0) return false;

    const deptRaw = event.category ?? event.department;
    const normalized = normalizeToDepartmentId(deptRaw);
    return normalized !== null && allowedDepts.includes(normalized);
  });
}

/**
 * Filters report rows (monthly reports, export tables, recurring delay rows) by department & client scope.
 */
export function filterReportRowsByDepartmentScope<
  T extends {
    clientId?: string;
    client?: ClientWithDeptAssignments;
    category?: TaskCategory | string;
    department?: DepartmentId | TaskCategory | CredentialDepartment | DepartmentType | string;
  }
>(
  rows: readonly T[] | null | undefined,
  user: ScopedUserProfile | null | undefined
): T[] {
  if (!Array.isArray(rows)) return [];
  if (!isDepartmentScopedUser(user)) return [...rows];

  const approved = getApprovedDepartmentAssignment(user);

  return rows.filter((row) => {
    const clientTarget = row.client ?? row.clientId;
    const deptRaw = row.category ?? row.department;

    if (clientTarget) {
      if (isUserWholeClientAssignee(clientTarget, user)) return true;

      const allowedDepts = getAllowedDepartmentsForClient(user, clientTarget);
      if (allowedDepts.length === 0) return false;
      if (deptRaw) {
        const normalized = normalizeToDepartmentId(deptRaw);
        return normalized !== null && allowedDepts.includes(normalized);
      }
      // Client-level summary row without department tag is allowed when client itself is in scope
      return true;
    }

    if (!approved) return false;
    if (deptRaw) {
      return normalizeToDepartmentId(deptRaw) === approved.department;
    }
    return false;
  });
}

/**
 * Filters in-app notifications for department-scoped users so they only see notifications
 * linked to their assigned clients (and, when a department/category is mentioned or attached,
 * matching their allowed department(s)). Pending/unassigned users see [].
 */
export function filterNotificationsByDepartmentScope<
  T extends Pick<AppNotification, 'linkToClientId' | 'title' | 'message'> & {
    department?: DepartmentId | TaskCategory | CredentialDepartment | DepartmentType | string;
    category?: TaskCategory | string;
  }
>(
  notifications: readonly T[] | null | undefined,
  user: ScopedUserProfile | null | undefined,
  clients: readonly Client[] = []
): T[] {
  if (!Array.isArray(notifications)) return [];
  if (!isDepartmentScopedUser(user)) return [...notifications];

  return notifications.filter((notif) => {
    if (!notif.linkToClientId) return false;

    const matchedClient = clients.find((c) => c.id === notif.linkToClientId);
    const target = matchedClient ?? notif.linkToClientId;
    if (isUserWholeClientAssignee(target, user)) return true;

    const allowedDepts = getAllowedDepartmentsForClient(user, target);
    if (allowedDepts.length === 0) return false;

    const explicitDept = notif.department ?? notif.category;
    if (explicitDept) {
      const normalized = normalizeToDepartmentId(explicitDept);
      return normalized !== null && allowedDepts.includes(normalized);
    }

    // If the notification mentions another department explicitly in title/message, hide it
    const combinedText = `${notif.title || ''} ${notif.message || ''}`;
    const mentionedDepts = DEPARTMENT_IDS.filter((deptId) => {
      const meta = DEPARTMENT_META[deptId];
      return (
        combinedText.includes(meta.labelAr) ||
        combinedText.toLowerCase().includes(meta.labelEn.toLowerCase())
      );
    });

    if (mentionedDepts.length > 0 && !mentionedDepts.some((d) => allowedDepts.includes(d))) {
      return false;
    }

    return true;
  });
}
