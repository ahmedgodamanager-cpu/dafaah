import { Client, TaskCategory, TaskItem } from '../types';
import { hasValidDueDate, parseDate } from './dateUtils';
import { isClientOnHold, isTaskOnHold } from './holdUtils';
import { getDepartmentLabelAr } from './escalationUtils';

/**
 * Pure, strictly read-only recurring-delay pattern detection module (Phase 7).
 *
 * GUARANTEES:
 * - Reads ONLY task and hold status fields (NEVER reads `client.credentials`).
 * - NEVER mutates any client or task object, NEVER reassigns or reschedules anything.
 * - Excludes soft-deleted clients (`isDeleted === true`), archived/lost/completed clients,
 *   completed tasks, and tasks/clients on formal Hold (`isTaskOnHold`).
 */

export type DelayPatternType =
  | 'consecutive_months_client'
  | 'repeated_task_or_dept'
  | 'multiple_due_date_slips'
  | 'high_department_overdue_rate';

export type DelayPatternSeverity = 'high' | 'medium';

export interface DelayPatternExampleTask {
  clientId: string;
  clientName: string;
  taskId: string;
  taskTitle: string;
  department: TaskCategory;
  departmentLabelAr: string;
  dueDate: string;
  overdueDays: number;
}

export interface DelayPatternFinding {
  id: string;
  type: DelayPatternType;
  typeLabelAr: string;
  severity: DelayPatternSeverity;
  scopeLabel: string;
  clientId?: string;
  department?: TaskCategory;
  count: number;
  ratePercent?: number;
  summaryAr: string;
  exampleTasks: DelayPatternExampleTask[];
}

export interface DelayPatternDetectionOptions {
  /** Deterministic reference date for testing (defaults to today). */
  referenceDate?: Date | string;
  /** Minimum overdue percentage (0..100) for flagging a department (default: 25). */
  departmentOverdueThreshold?: number;
  /** Minimum evaluated tasks in a department before flagging its overdue rate (default: 2). */
  minDepartmentTasks?: number;
}

const PATTERN_LABELS_AR: Record<DelayPatternType, string> = {
  consecutive_months_client: 'تأخر متكرر للعميل في شهرين متتاليين أو أكثر',
  repeated_task_or_dept: 'تكرار تأخر نفس المهمة / القسم',
  multiple_due_date_slips: 'مهام تجاوزت موعد الاستحقاق أكثر من مرة',
  high_department_overdue_rate: 'قسم بمعدل تأخير مرتفع يتجاوز الحد المسموح',
};

const ALL_DEPARTMENTS: TaskCategory[] = [
  'account_management',
  'media_buying',
  'social_media',
  'seo',
];

function resolveReferenceDate(ref?: Date | string): Date {
  if (ref instanceof Date && !Number.isNaN(ref.getTime())) return ref;
  if (typeof ref === 'string') {
    const parsed = parseDate(ref);
    if (parsed) return parsed;
  }
  return new Date();
}

function daysBetweenDueAndRef(dueDateStr: string, refDate: Date): number {
  const due = parseDate(dueDateStr);
  if (!due) return 0;
  const dueMid = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const refMid = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return Math.round((dueMid.getTime() - refMid.getTime()) / (1000 * 60 * 60 * 24));
}

function monthKeyToIndex(ym: string): number {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return -1;
  return y * 12 + (m - 1);
}

function findLongestConsecutiveMonthRun(monthKeys: string[]): string[] {
  const uniqueSorted = Array.from(new Set(monthKeys)).sort();
  if (uniqueSorted.length < 2) return [];

  let bestRun: string[] = [uniqueSorted[0]];
  let currentRun: string[] = [uniqueSorted[0]];

  for (let i = 1; i < uniqueSorted.length; i++) {
    const prevIdx = monthKeyToIndex(uniqueSorted[i - 1]);
    const currIdx = monthKeyToIndex(uniqueSorted[i]);
    if (prevIdx >= 0 && currIdx === prevIdx + 1) {
      currentRun.push(uniqueSorted[i]);
    } else {
      currentRun = [uniqueSorted[i]];
    }
    if (currentRun.length > bestRun.length) {
      bestRun = [...currentRun];
    }
  }

  return bestRun.length >= 2 ? bestRun : [];
}

function normalizeTaskTitle(title: string): string {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const SLIP_MARKER_REGEX =
  /(تأجيل|تم تمديد|تعديل موعد|تعديل تاريخ|انزلاق|reschedul|slipped|postponed|pushed due)/gi;

/**
 * Counts how many times an overdue task slipped past its due date based strictly on
 * task escalation history and reschedule/delay markers (zero false positives on normal tasks).
 */
function countDueDateSlips(task: TaskItem): number {
  let slips = 0;

  // 1) Escalation history entries with action === 'escalated' or distinct overdue levels
  if (Array.isArray(task.escalationHistory) && task.escalationHistory.length > 0) {
    const escalatedEvents = task.escalationHistory.filter(
      (entry) => entry && (entry.action === 'escalated' || entry.level >= 2)
    );
    slips = Math.max(slips, escalatedEvents.length);
  }

  // 2) Explicit reschedule / due-date slip markers recorded in task comments or notes
  let commentSlipCount = 0;
  if (Array.isArray(task.comments)) {
    for (const c of task.comments) {
      if (c?.text && SLIP_MARKER_REGEX.test(c.text)) {
        commentSlipCount++;
      }
      SLIP_MARKER_REGEX.lastIndex = 0;
    }
  }
  if (task.notes) {
    const matches = task.notes.match(SLIP_MARKER_REGEX);
    if (matches) {
      commentSlipCount += matches.length;
    }
  }

  return Math.max(slips, commentSlipCount);
}

interface OverdueTaskRecord {
  clientId: string;
  clientName: string;
  task: TaskItem;
  department: TaskCategory;
  departmentLabelAr: string;
  dueDate: string;
  monthKey: string;
  overdueDays: number;
}

function toExampleTask(rec: OverdueTaskRecord): DelayPatternExampleTask {
  return {
    clientId: rec.clientId,
    clientName: rec.clientName,
    taskId: rec.task.id,
    taskTitle: rec.task.title,
    department: rec.department,
    departmentLabelAr: rec.departmentLabelAr,
    dueDate: rec.dueDate,
    overdueDays: rec.overdueDays,
  };
}

/**
 * Detects recurring delay patterns strictly from task data across scoped clients.
 */
export function detectRecurringDelayPatterns(
  clients: Client[],
  options: DelayPatternDetectionOptions = {}
): DelayPatternFinding[] {
  const refDate = resolveReferenceDate(options.referenceDate);
  const deptThreshold =
    typeof options.departmentOverdueThreshold === 'number'
      ? options.departmentOverdueThreshold
      : 25;
  const minDeptTasks =
    typeof options.minDepartmentTasks === 'number' ? options.minDepartmentTasks : 2;

  const overdueRecords: OverdueTaskRecord[] = [];
  const deptTotals = new Map<TaskCategory, { totalActive: number; overdue: OverdueTaskRecord[] }>();

  for (const dept of ALL_DEPARTMENTS) {
    deptTotals.set(dept, { totalActive: 0, overdue: [] });
  }

  for (const client of clients) {
    if (client.isDeleted === true) continue;
    if (client.isArchived || client.isLost || client.caseStatus === 'مكتمل') continue;

    const clientHeld = isClientOnHold(client);
    const tasks = client.tasks || [];

    for (const task of tasks) {
      // Formal Hold pauses SLA and must never trigger delay patterns
      if (clientHeld || isTaskOnHold(task, client)) continue;
      if (!hasValidDueDate(task)) continue;

      const deptBucket = deptTotals.get(task.category) || { totalActive: 0, overdue: [] };
      deptBucket.totalActive++;
      deptTotals.set(task.category, deptBucket);

      if (task.completed) continue;

      const daysToDue = daysBetweenDueAndRef(task.dueDate, refDate);
      if (daysToDue >= 0) continue;

      const dueDateIso = String(task.dueDate).slice(0, 10);
      const record: OverdueTaskRecord = {
        clientId: client.id,
        clientName: client.clientName,
        task,
        department: task.category,
        departmentLabelAr: getDepartmentLabelAr(task.category),
        dueDate: dueDateIso,
        monthKey: dueDateIso.slice(0, 7),
        overdueDays: Math.abs(daysToDue),
      };

      overdueRecords.push(record);
      deptBucket.overdue.push(record);
    }
  }

  const findings: DelayPatternFinding[] = [];

  // ── Pattern 1: Same client with overdue tasks in 2+ consecutive months ──
  const overdueByClient = new Map<string, OverdueTaskRecord[]>();
  for (const rec of overdueRecords) {
    const list = overdueByClient.get(rec.clientId) || [];
    list.push(rec);
    overdueByClient.set(rec.clientId, list);
  }

  for (const [clientId, recs] of overdueByClient.entries()) {
    const run = findLongestConsecutiveMonthRun(recs.map((r) => r.monthKey));
    if (run.length >= 2) {
      const runSet = new Set(run);
      const runRecs = recs
        .filter((r) => runSet.has(r.monthKey))
        .sort((a, b) => b.overdueDays - a.overdueDays);
      const clientName = runRecs[0]?.clientName || clientId;
      findings.push({
        id: `consecutive_months_${clientId}`,
        type: 'consecutive_months_client',
        typeLabelAr: PATTERN_LABELS_AR.consecutive_months_client,
        severity: run.length >= 3 ? 'high' : 'medium',
        scopeLabel: clientName,
        clientId,
        count: run.length,
        summaryAr: `العميل "${clientName}" لديه مهام متأخرة في ${run.length} أشهر متتالية (${run.join(' ← ')}).`,
        exampleTasks: runRecs.slice(0, 3).map(toExampleTask),
      });
    }
  }

  // ── Pattern 2: Same task title / department repeatedly overdue (>= 2 occurrences) ──
  const overdueByTitleDept = new Map<string, OverdueTaskRecord[]>();
  for (const rec of overdueRecords) {
    const normTitle = normalizeTaskTitle(rec.task.title);
    if (!normTitle) continue;
    const key = `${rec.department}::${normTitle}`;
    const list = overdueByTitleDept.get(key) || [];
    list.push(rec);
    overdueByTitleDept.set(key, list);
  }

  for (const [key, recs] of overdueByTitleDept.entries()) {
    if (recs.length >= 2) {
      const sorted = [...recs].sort((a, b) => b.overdueDays - a.overdueDays);
      const sample = sorted[0];
      findings.push({
        id: `repeated_task_${key}`,
        type: 'repeated_task_or_dept',
        typeLabelAr: PATTERN_LABELS_AR.repeated_task_or_dept,
        severity: recs.length >= 3 ? 'high' : 'medium',
        scopeLabel: `${sample.departmentLabelAr} — ${sample.task.title}`,
        department: sample.department,
        count: recs.length,
        summaryAr: `المهمة "${sample.task.title}" في قسم ${sample.departmentLabelAr} تكرر تأخرها ${recs.length} مرات.`,
        exampleTasks: sorted.slice(0, 3).map(toExampleTask),
      });
    }
  }

  // ── Pattern 3: Tasks that slipped past their due date more than once ──
  const multiSlipRecords = overdueRecords
    .map((rec) => ({ rec, slipCount: countDueDateSlips(rec.task) }))
    .filter((entry) => entry.slipCount >= 2)
    .sort((a, b) => b.slipCount - a.slipCount || b.rec.overdueDays - a.rec.overdueDays);

  if (multiSlipRecords.length > 0) {
    // Group per client so leadership sees clear accountability per client
    const slipsByClient = new Map<string, Array<{ rec: OverdueTaskRecord; slipCount: number }>>();
    for (const item of multiSlipRecords) {
      const list = slipsByClient.get(item.rec.clientId) || [];
      list.push(item);
      slipsByClient.set(item.rec.clientId, list);
    }

    for (const [clientId, items] of slipsByClient.entries()) {
      const clientName = items[0].rec.clientName;
      const maxSlips = Math.max(...items.map((i) => i.slipCount));
      findings.push({
        id: `multi_slip_${clientId}`,
        type: 'multiple_due_date_slips',
        typeLabelAr: PATTERN_LABELS_AR.multiple_due_date_slips,
        severity: maxSlips >= 3 || items.length >= 2 ? 'high' : 'medium',
        scopeLabel: clientName,
        clientId,
        count: items.length,
        summaryAr: `${items.length} ${items.length === 1 ? 'مهمة' : 'مهام'} لدى "${clientName}" تجاوزت موعد الاستحقاق أكثر من مرة (حتى ${maxSlips} مرات تأخير/تصعيد).`,
        exampleTasks: items.slice(0, 3).map((i) => toExampleTask(i.rec)),
      });
    }
  }

  // ── Pattern 4: Departments whose overdue rate stays above threshold ──
  for (const [dept, stats] of deptTotals.entries()) {
    if (stats.totalActive < minDeptTasks || stats.overdue.length === 0) continue;
    const ratePercent = Math.round((stats.overdue.length / stats.totalActive) * 100);
    if (ratePercent >= deptThreshold) {
      const deptLabel = getDepartmentLabelAr(dept);
      const sorted = [...stats.overdue].sort((a, b) => b.overdueDays - a.overdueDays);
      findings.push({
        id: `high_dept_overdue_${dept}`,
        type: 'high_department_overdue_rate',
        typeLabelAr: PATTERN_LABELS_AR.high_department_overdue_rate,
        severity: ratePercent >= 40 ? 'high' : 'medium',
        scopeLabel: deptLabel,
        department: dept,
        count: stats.overdue.length,
        ratePercent,
        summaryAr: `معدل التأخير في قسم ${deptLabel} وصل إلى ${ratePercent}% (${stats.overdue.length} متأخرة من أصل ${stats.totalActive} مهام نشطة — الحد المسموح ${deptThreshold}%).`,
        exampleTasks: sorted.slice(0, 3).map(toExampleTask),
      });
    }
  }

  // Deterministic ordering: high severity first, then highest count
  return findings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    return a.id.localeCompare(b.id);
  });
}
