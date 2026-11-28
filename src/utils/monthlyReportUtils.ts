import { Client } from '../types';
import { hasValidDueDate, parseDate } from './dateUtils';
import { isClientOnHold, isTaskOnHold } from './holdUtils';
import {
  assertNoSecretsInSerializedExport,
  escapeCsvCell,
  stripSecretsDeep,
} from './exportSanitizer';

export const ARABIC_MONTH_NAMES: readonly string[] = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function formatArabicMonthYear(year: number, month: number): string {
  const safeMonth = Math.min(12, Math.max(1, Math.floor(month)));
  return `${ARABIC_MONTH_NAMES[safeMonth - 1]} ${year}`;
}

export function getMonthPrefix(year: number, month: number): string {
  const m = String(Math.min(12, Math.max(1, Math.floor(month)))).padStart(2, '0');
  return `${year}-${m}`;
}

export function getNextMonthYear(year: number, month: number): { year: number; month: number } {
  if (month >= 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

export function getPreviousMonthYear(year: number, month: number): { year: number; month: number } {
  if (month <= 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

export interface PerClientMonthlyReportRow {
  clientId: string;
  clientCode: string;
  clientName: string;
  companyName: string;
  accountManager: string;
  monthPrefix: string;
  monthLabelAr: string;
  completedInMonth: number;
  overdueAtMonthEnd: number;
  dueNextMonth: number;
  evaluatedInMonth: number;
  slaPercent: number;
  isClientOnHold: boolean;
  onHoldTasksCount: number;
  holdDaysInMonth: number;
  holdDurationLabelAr: string;
  statusSummaryAr: string;
}

function toLocalMidnight(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Computes inclusive overlapping days between a Hold interval `[holdStart, holdEnd]`
 * and the selected month window `[monthStart, monthEndCap]`.
 */
function computeOverlapDaysInMonth(
  holdStartStr: string | undefined,
  holdExpectedResumeStr: string | null | undefined,
  monthStart: Date,
  monthEndCap: Date
): number {
  const parsedStart = holdStartStr ? parseDate(holdStartStr) : null;
  const start = parsedStart ? toLocalMidnight(parsedStart) : monthStart;

  const parsedEnd = holdExpectedResumeStr ? parseDate(holdExpectedResumeStr) : null;
  const rawEnd = parsedEnd ? toLocalMidnight(parsedEnd) : monthEndCap;

  const effectiveStart = start > monthStart ? start : monthStart;
  const effectiveEnd = rawEnd < monthEndCap ? rawEnd : monthEndCap;

  if (effectiveEnd < effectiveStart) return 0;
  const diffMs = effectiveEnd.getTime() - effectiveStart.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
}

function formatHoldDurationAr(holdDays: number, isHeld: boolean, heldTasksCount: number): string {
  if (holdDays > 0) {
    const dayWord = holdDays === 1 ? 'يوم واحد' : holdDays === 2 ? 'يومان' : `${holdDays} أيام`;
    if (isHeld) return `${dayWord} (الحساب معلق)`;
    return `${dayWord} (${heldTasksCount} ${heldTasksCount === 1 ? 'مهمة معلقة' : 'مهام معلقة'})`;
  }
  if (isHeld) return 'الحساب معلق (Hold)';
  if (heldTasksCount > 0) {
    return `${heldTasksCount} ${heldTasksCount === 1 ? 'مهمة معلقة' : 'مهام معلقة'}`;
  }
  return 'لا يوجد تعليق';
}

function buildArabicStatusSummary(params: {
  completedInMonth: number;
  overdueAtMonthEnd: number;
  dueNextMonth: number;
  slaPercent: number;
  isClientHeld: boolean;
  onHoldTasksCount: number;
  evaluatedInMonth: number;
}): string {
  const {
    completedInMonth,
    overdueAtMonthEnd,
    dueNextMonth,
    slaPercent,
    isClientHeld,
    onHoldTasksCount,
    evaluatedInMonth,
  } = params;

  if (isClientHeld) {
    return `الحساب في حالة تعليق رسمي (Hold)؛ أُنجزت ${completedInMonth} مهام هذا الشهر وبانتظار الاستئناف.`;
  }

  if (evaluatedInMonth === 0 && completedInMonth === 0 && overdueAtMonthEnd === 0) {
    if (dueNextMonth > 0) {
      return `لا توجد مهام مستحقة في هذا الشهر؛ توجد ${dueNextMonth} مهام مجدولة للشهر القادم.`;
    }
    return 'لا توجد مهام مسجلة خلال هذا الشهر.';
  }

  if (overdueAtMonthEnd === 0 && slaPercent >= 90) {
    return `أداء ممتاز (${slaPercent}% التزام بالـ SLA)؛ تم إنجاز ${completedInMonth} مهام دون أي تأخير بنهاية الشهر.`;
  }

  if (overdueAtMonthEnd > 0 && slaPercent < 80) {
    return `يتطلب متابعة عاجلة: ${overdueAtMonthEnd} مهام متأخرة بنهاية الشهر ونسبة SLA تبلغ ${slaPercent}%.`;
  }

  if (overdueAtMonthEnd > 0) {
    const holdNote = onHoldTasksCount > 0 ? ` مع ${onHoldTasksCount} مهام معلقة` : '';
    return `أُنجزت ${completedInMonth} مهام مع وجود ${overdueAtMonthEnd} مهام متأخرة بنهاية الشهر (SLA ${slaPercent}%)${holdNote}.`;
  }

  return `أداء مستقر: أُنجزت ${completedInMonth} مهام بنسبة التزام SLA ${slaPercent}%، و${dueNextMonth} مهام مستحقة الشهر القادم.`;
}

/**
 * Pure per-client monthly report computation.
 * - Ignores soft-deleted clients (`isDeleted === true`).
 * - Never accesses or emits any client credentials.
 * - Computes completed in month, overdue at month end, due next month, monthly SLA,
 *   time on Hold, and a concise Arabic status summary.
 */
export function computePerClientMonthlyReports(
  clients: Client[],
  year: number,
  month: number,
  referenceDate: Date = new Date()
): PerClientMonthlyReportRow[] {
  const monthPrefix = getMonthPrefix(year, month);
  const next = getNextMonthYear(year, month);
  const nextMonthPrefix = getMonthPrefix(next.year, next.month);
  const monthLabelAr = formatArabicMonthYear(year, month);

  const monthStart = new Date(year, month - 1, 1);
  const monthEnd = new Date(year, month, 0); // last calendar day of selected month
  const refMid = toLocalMidnight(referenceDate);

  // For the current/future month, cap "overdue at month end" evaluation at referenceDate
  // so future tasks in the current month are not falsely marked overdue.
  const isCurrentOrFutureMonth =
    year > refMid.getFullYear() ||
    (year === refMid.getFullYear() && month >= refMid.getMonth() + 1);
  const evaluationEnd = isCurrentOrFutureMonth && refMid < monthEnd ? refMid : monthEnd;
  const evaluationEndIso = toIsoDate(evaluationEnd);

  const rows: PerClientMonthlyReportRow[] = [];

  for (const client of clients) {
    if (client.isDeleted === true) continue;

    const tasks = client.tasks || [];
    const clientHeld = isClientOnHold(client);

    let completedInMonth = 0;
    let overdueAtMonthEnd = 0;
    let dueNextMonth = 0;
    let dueInSelectedMonthActive = 0;
    let onTrackInSelectedMonth = 0;
    let onHoldTasksCount = 0;
    let holdDaysInMonth = 0;

    if (clientHeld) {
      holdDaysInMonth = computeOverlapDaysInMonth(
        client.holdStartDate,
        client.holdExpectedResumeDate,
        monthStart,
        evaluationEnd
      );
    }

    for (const task of tasks) {
      const completedDateStr = task.completedAt ? String(task.completedAt).slice(0, 10) : '';
      const dueDateStr = hasValidDueDate(task) ? String(task.dueDate).slice(0, 10) : '';
      const taskHeld = clientHeld || isTaskOnHold(task, client);

      // 1) Completed in selected month
      const completedThisMonth =
        task.completed &&
        (completedDateStr.startsWith(monthPrefix) ||
          (!completedDateStr && dueDateStr.startsWith(monthPrefix)));
      if (completedThisMonth) {
        completedInMonth++;
      }

      // 2) Hold tracking
      if (!task.completed && taskHeld) {
        onHoldTasksCount++;
        if (!clientHeld) {
          const tDays = computeOverlapDaysInMonth(
            task.holdStartDate,
            task.holdExpectedResumeDate,
            monthStart,
            evaluationEnd
          );
          holdDaysInMonth = Math.max(holdDaysInMonth, tDays);
        }
      }

      // 3) Due next month (open tasks scheduled for next month)
      if (!task.completed && dueDateStr.startsWith(nextMonthPrefix)) {
        dueNextMonth++;
      }

      // 4) Overdue at month end (active non-held tasks due on/before evaluationEnd and not completed by month end)
      const completedAfterMonthEnd =
        task.completed && completedDateStr && completedDateStr > evaluationEndIso;
      const openAtEvaluationEnd = !task.completed || completedAfterMonthEnd;

      if (openAtEvaluationEnd && !taskHeld && dueDateStr && dueDateStr < evaluationEndIso) {
        overdueAtMonthEnd++;
      }

      // 5) Monthly SLA calculation for tasks whose due date falls in the selected month (excluding held tasks)
      if (!taskHeld && dueDateStr.startsWith(monthPrefix)) {
        dueInSelectedMonthActive++;
        const doneOnTimeOrInMonth =
          task.completed && (!completedDateStr || completedDateStr <= dueDateStr);
        const notYetPastDue = !task.completed && dueDateStr >= evaluationEndIso;
        if (doneOnTimeOrInMonth || notYetPastDue) {
          onTrackInSelectedMonth++;
        }
      }
    }

    // If a client had overdue tasks carried into this month end even with 0 tasks due in this month,
    // reflect that honestly in monthly SLA denominator.
    const slaDenominator = Math.max(dueInSelectedMonthActive, overdueAtMonthEnd + completedInMonth);
    const slaNumerator =
      dueInSelectedMonthActive > 0
        ? onTrackInSelectedMonth
        : Math.max(0, slaDenominator - overdueAtMonthEnd);
    const slaPercent =
      slaDenominator > 0 ? Math.round((slaNumerator / slaDenominator) * 100) : 100;

    const holdDurationLabelAr = formatHoldDurationAr(holdDaysInMonth, clientHeld, onHoldTasksCount);
    const statusSummaryAr = buildArabicStatusSummary({
      completedInMonth,
      overdueAtMonthEnd,
      dueNextMonth,
      slaPercent,
      isClientHeld: clientHeld,
      onHoldTasksCount,
      evaluatedInMonth: dueInSelectedMonthActive,
    });

    rows.push(
      stripSecretsDeep(
        {
          clientId: String(client.id || ''),
          clientCode: String(client.code || ''),
          clientName: String(client.clientName || ''),
          companyName: String(client.companyName || 'عام'),
          accountManager: String(
            client.assignedToName || client.accountManager || client.ownerName || 'غير محدد'
          ),
          monthPrefix,
          monthLabelAr,
          completedInMonth,
          overdueAtMonthEnd,
          dueNextMonth,
          evaluatedInMonth: dueInSelectedMonthActive,
          slaPercent,
          isClientOnHold: clientHeld,
          onHoldTasksCount,
          holdDaysInMonth,
          holdDurationLabelAr,
          statusSummaryAr,
        },
        'omit'
      )
    );
  }

  return rows.sort((a, b) => {
    if (b.overdueAtMonthEnd !== a.overdueAtMonthEnd) {
      return b.overdueAtMonthEnd - a.overdueAtMonthEnd;
    }
    return a.clientName.localeCompare(b.clientName, 'ar');
  });
}

/**
 * Credential-free CSV export for Monthly Client Reports.
 * Passes strictly through `exportSanitizer` (`stripSecretsDeep`, `escapeCsvCell`, `assertNoSecretsInSerializedExport`).
 */
export function buildMonthlyReportCsv(
  rows: PerClientMonthlyReportRow[],
  meta: { year: number; month: number }
): { csv: string; count: number; fileName: string } {
  const safeRows = stripSecretsDeep(rows, 'omit');
  const monthPrefix = getMonthPrefix(meta.year, meta.month);

  const headers = [
    'الشهر',
    'كود العميل',
    'اسم العميل',
    'الشركة',
    'مدير الحساب',
    'المهام المكتملة خلال الشهر',
    'المهام المتأخرة بنهاية الشهر',
    'المهام المستحقة الشهر القادم',
    'نسبة الالتزام بالـ SLA',
    'مدة التعليق (Hold)',
    'ملخص الحالة الشهري',
  ];

  const csvRows = safeRows.map((row) =>
    [
      row.monthLabelAr,
      row.clientCode,
      row.clientName,
      row.companyName,
      row.accountManager,
      row.completedInMonth,
      row.overdueAtMonthEnd,
      row.dueNextMonth,
      `${row.slaPercent}%`,
      row.holdDurationLabelAr,
      row.statusSummaryAr,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...csvRows].join('\n');
  assertNoSecretsInSerializedExport(csv);

  return {
    csv,
    count: safeRows.length,
    fileName: `monthly-client-report-${monthPrefix}.csv`,
  };
}

/**
 * Credential-free JSON export for Monthly Client Reports.
 * Passes strictly through `exportSanitizer` (`stripSecretsDeep`, `assertNoSecretsInSerializedExport`).
 */
export function buildMonthlyReportJson(
  rows: PerClientMonthlyReportRow[],
  meta: { year: number; month: number; exportedByRole: string }
): { json: string; count: number; fileName: string; payload: Record<string, unknown> } {
  const safeRows = stripSecretsDeep(rows, 'omit');
  const monthPrefix = getMonthPrefix(meta.year, meta.month);

  const payload = {
    app: 'Account CRM',
    exportType: 'monthly_client_report',
    sanitized: true,
    containsPasswords: false,
    containsCredentials: false,
    month: monthPrefix,
    monthLabelAr: formatArabicMonthYear(meta.year, meta.month),
    exportedAt: new Date().toISOString(),
    exportedByRole: meta.exportedByRole,
    count: safeRows.length,
    reports: safeRows,
  };

  const json = JSON.stringify(payload, null, 2);
  assertNoSecretsInSerializedExport(json);

  return {
    json,
    count: safeRows.length,
    fileName: `monthly-client-report-${monthPrefix}.json`,
    payload,
  };
}
