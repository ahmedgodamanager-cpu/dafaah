import { Client, HoldRequest, Role, TaskItem } from '../types';
import { addBusinessDays, formatDateToYYYYMMDD, getTodayStr, parseDate } from './dateUtils';
import { mapLegacyRole } from './userStatusUtils';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * How long a client has been paused since `holdStartDate` up to `today` (default now).
 * Calendar days extend the contract end date; working days (Fri/Sat off) shift open tasks.
 */
export function getHoldPause(holdStartDate?: string, today: Date | string = new Date()): { calendarDays: number; businessDays: number } {
  if (!holdStartDate) return { calendarDays: 0, businessDays: 0 };
  const start = parseDate(holdStartDate);
  if (!start) return { calendarDays: 0, businessDays: 0 };

  const refDate = typeof today === 'string' ? (parseDate(today) || new Date()) : today;
  const end = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  if (end <= start) return { calendarDays: 0, businessDays: 0 };

  const calendarDays = Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
  let businessDays = 0;
  const cursor = new Date(start);
  while (cursor < end) {
    const day = cursor.getDay();
    if (day !== 5 && day !== 6) businessDays++;
    cursor.setDate(cursor.getDate() + 1);
  }
  return { calendarDays, businessDays };
}

export function addCalendarDays(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  if (!d || !days) return dateStr;
  d.setDate(d.getDate() + days);
  return formatDateToYYYYMMDD(d);
}

/** Shifts every incomplete task's start/due dates forward by `businessDays` working days. */
export function shiftOpenTasks(tasks: TaskItem[], businessDays: number): TaskItem[] {
  if (!businessDays || businessDays <= 0) return tasks;
  return tasks.map(t => {
    if (t.completed) return t;
    const due = parseDate(t.dueDate);
    if (!due) return t;
    const start = parseDate(t.startDate);
    return {
      ...t,
      startDate: start ? formatDateToYYYYMMDD(addBusinessDays(start, businessDays)) : t.startDate,
      dueDate: formatDateToYYYYMMDD(addBusinessDays(due, businessDays)),
    };
  });
}

// ============================================================================
// Phase 3: Formal Hold / Waiting Status Helpers (Client & Task level)
// ============================================================================

/**
 * Returns true if the client is formally on Hold (SLA / escalation clock paused).
 */
export function isClientOnHold(client?: Pick<Client, 'caseStatus' | 'isOnHold'> | null): boolean {
  if (!client) return false;
  return client.isOnHold === true || client.caseStatus === 'hold';
}

/**
 * Returns true if a task is formally on Hold — either directly on the task
 * OR inherited from its parent client being on formal Hold.
 * Held tasks pause the SLA & escalation clock and are excluded from overdue counts.
 */
export function isTaskOnHold(
  task?: Pick<TaskItem, 'isOnHold'> | null,
  client?: Pick<Client, 'caseStatus' | 'isOnHold'> | null
): boolean {
  if (!task) return false;
  return task.isOnHold === true || isClientOnHold(client);
}

/**
 * Returns true if a task or client has a pending employee hold request awaiting AM/Admin review.
 */
export function hasPendingHoldRequest(
  item?: { holdRequest?: HoldRequest | null } | null
): boolean {
  return item?.holdRequest?.status === 'pending';
}

/**
 * Resolves the effective hold reason for display (task reason takes precedence over client reason).
 */
export function getEffectiveHoldReason(
  task?: Pick<TaskItem, 'isOnHold' | 'holdReason'> | null,
  client?: Pick<Client, 'caseStatus' | 'isOnHold' | 'holdReason'> | null
): string {
  if (task?.isOnHold && task.holdReason?.trim()) return task.holdReason.trim();
  if (isClientOnHold(client) && client?.holdReason?.trim()) return client.holdReason.trim();
  if (task?.isOnHold) return 'مهمة معلّقة بانتظار استئناف التنفيذ';
  if (isClientOnHold(client)) return 'حساب العميل في حالة تعليق مؤقت (Hold)';
  return '';
}

/**
 * Role permissions for formal Hold management:
 * - Admin & Account Manager: can directly place/resume a Hold and approve/reject employee requests.
 * - Employees (and Department Heads): can submit a formal Hold Request with a reason.
 */
export function canDirectlyManageHold(role?: Role | string | null): boolean {
  const normalized = mapLegacyRole(role);
  return normalized === 'admin' || normalized === 'account_manager';
}

export function canRequestHold(role?: Role | string | null): boolean {
  const normalized = mapLegacyRole(role);
  return normalized === 'employee' || normalized === 'department_head';
}

export interface HoldInput {
  reason: string;
  startDate?: string;
  expectedResumeDate?: string | null;
}

export interface HoldValidationResult {
  valid: boolean;
  error?: string;
  normalizedReason: string;
  normalizedStartDate: string;
  normalizedExpectedResumeDate: string | null;
}

/**
 * Pure validator for Hold / Hold Request input.
 * Requires a meaningful Arabic/text reason (>= 3 chars) and valid dates.
 */
export function validateHoldInput(input: HoldInput): HoldValidationResult {
  const normalizedReason = (input.reason || '').trim();
  const normalizedStartDate = (input.startDate || getTodayStr()).trim();
  const normalizedExpectedResumeDate =
    input.expectedResumeDate && input.expectedResumeDate.trim()
      ? input.expectedResumeDate.trim()
      : null;

  if (normalizedReason.length < 3) {
    return {
      valid: false,
      error: 'يرجى إدخال سبب التعليق (3 أحرف على الأقل) قبل المتابعة.',
      normalizedReason,
      normalizedStartDate,
      normalizedExpectedResumeDate,
    };
  }

  const startParsed = parseDate(normalizedStartDate);
  if (!startParsed) {
    return {
      valid: false,
      error: 'تاريخ بداية التعليق غير صالح.',
      normalizedReason,
      normalizedStartDate,
      normalizedExpectedResumeDate,
    };
  }

  if (normalizedExpectedResumeDate) {
    const resumeParsed = parseDate(normalizedExpectedResumeDate);
    if (!resumeParsed) {
      return {
        valid: false,
        error: 'تاريخ الاستئناف المتوقع غير صالح.',
        normalizedReason,
        normalizedStartDate,
        normalizedExpectedResumeDate,
      };
    }
    if (resumeParsed < startParsed) {
      return {
        valid: false,
        error: 'تاريخ الاستئناف المتوقع يجب أن يكون بعد تاريخ بداية التعليق أو مساوياً له.',
        normalizedReason,
        normalizedStartDate,
        normalizedExpectedResumeDate,
      };
    }
  }

  return {
    valid: true,
    normalizedReason,
    normalizedStartDate,
    normalizedExpectedResumeDate,
  };
}

export interface HoldActor {
  uid: string;
  name: string;
}

/**
 * Builds an immutable partial update object for placing a Client on formal Hold.
 */
export function buildClientHoldUpdate(
  input: HoldInput,
  actor: HoldActor
): Partial<Client> {
  const checked = validateHoldInput(input);
  if (!checked.valid) {
    throw new Error(checked.error || 'بيانات التعليق غير مكتملة');
  }
  return {
    caseStatus: 'hold',
    isOnHold: true,
    holdReason: checked.normalizedReason,
    holdStartDate: checked.normalizedStartDate,
    holdExpectedResumeDate: checked.normalizedExpectedResumeDate,
    holdBy: actor.name,
    holdByUid: actor.uid,
    holdRequest: null,
  };
}

/**
 * Builds an immutable partial update object for resuming a Client from formal Hold.
 * Shifts contract endDate & open tasks by the paused duration (preserving existing Hold math).
 */
export function buildClientResumeUpdate(
  client: Client,
  today: Date = new Date()
): Partial<Client> {
  const pause = getHoldPause(client.holdStartDate, today);
  const nextEndDate = pause.calendarDays > 0 && client.endDate
    ? addCalendarDays(client.endDate, pause.calendarDays)
    : client.endDate;
  const nextTasks = pause.businessDays > 0 && Array.isArray(client.tasks)
    ? shiftOpenTasks(client.tasks, pause.businessDays)
    : client.tasks;

  return {
    caseStatus: 'نشط',
    isOnHold: false,
    holdReason: '',
    holdStartDate: '',
    holdExpectedResumeDate: null,
    holdRequest: null,
    endDate: nextEndDate,
    accumulatedHoldDays: (client.accumulatedHoldDays || 0) + pause.calendarDays,
    accumulatedHoldBusinessDays: (client.accumulatedHoldBusinessDays || 0) + pause.businessDays,
    ...(nextTasks ? { tasks: nextTasks } : {}),
  };
}

/**
 * Builds an immutable partial update object for placing a Task on formal Hold.
 */
export function buildTaskHoldUpdate(
  taskId: string,
  input: HoldInput,
  actor: HoldActor
): Partial<TaskItem> & { id: string } {
  const checked = validateHoldInput(input);
  if (!checked.valid) {
    throw new Error(checked.error || 'بيانات التعليق غير مكتملة');
  }
  return {
    id: taskId,
    isOnHold: true,
    holdReason: checked.normalizedReason,
    holdStartDate: checked.normalizedStartDate,
    holdExpectedResumeDate: checked.normalizedExpectedResumeDate,
    holdBy: actor.name,
    holdByUid: actor.uid,
    holdRequest: null,
  };
}

/**
 * Builds an immutable partial update object for resuming a Task from formal Hold.
 * Shifts the task's due date by the business days spent on Hold so SLA stays fair.
 */
export function buildTaskResumeUpdate(
  task: TaskItem,
  today: Date = new Date()
): Partial<TaskItem> & { id: string } {
  const pause = getHoldPause(task.holdStartDate, today);
  const dueParsed = parseDate(task.dueDate);
  const nextDueDate =
    !task.completed && pause.businessDays > 0 && dueParsed
      ? formatDateToYYYYMMDD(addBusinessDays(dueParsed, pause.businessDays))
      : task.dueDate;

  return {
    id: task.id,
    isOnHold: false,
    holdReason: '',
    holdStartDate: '',
    holdExpectedResumeDate: null,
    holdRequest: null,
    dueDate: nextDueDate,
  };
}

/**
 * Builds a formal Employee Hold Request payload (cannot unilaterally activate Hold).
 */
export function buildHoldRequest(
  input: HoldInput,
  actor: HoldActor,
  now: Date = new Date()
): HoldRequest {
  const checked = validateHoldInput(input);
  if (!checked.valid) {
    throw new Error(checked.error || 'بيانات طلب التعليق غير مكتملة');
  }
  return {
    reason: checked.normalizedReason,
    requestedAt: now.toISOString(),
    requestedBy: actor.name,
    requestedByUid: actor.uid,
    expectedResumeDate: checked.normalizedExpectedResumeDate,
    status: 'pending',
  };
}
