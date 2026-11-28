import {
  Client,
  EscalatedTask,
  EscalationDryRunNotification,
  EscalationEvaluationResult,
  EscalationLevel,
  EscalationLevelKey,
  EvaluatedTaskEscalation,
  Role,
  TaskCategory,
  TaskItem,
} from '../types';
import { getDaysDifference, hasValidDueDate, parseDate } from './dateUtils';
import { isClientOnHold, isTaskOnHold } from './holdUtils';
import { mapLegacyRole } from './userStatusUtils';
import { db } from '../firebase';
import { collection, addDoc } from 'firebase/firestore';

export interface EscalationRecipient {
  id: string;
  name: string;
  role: Role | string;
  isActive: boolean;
}

export interface EscalationEvalOptions {
  /** Optional reference date for pure deterministic testing (defaults to today). */
  referenceDate?: Date | string;
  /** Optional team roster used to resolve dry-run notification recipients. */
  recipients?: EscalationRecipient[];
  /** Optional uid -> display name map for resolving assignees. */
  usersMap?: Record<string, string>;
}

const DEPARTMENT_LABELS: Record<TaskCategory, string> = {
  account_management: 'الأكونت مانجمنت',
  seo: 'السيو (SEO)',
  media_buying: 'الميديا باينج',
  social_media: 'السوشيال ميديا',
};

export function getDepartmentLabelAr(category: TaskCategory): string {
  return DEPARTMENT_LABELS[category] || category;
}

/**
 * Computes integer calendar day difference between `dueDateStr` and `refDate`:
 * - > 0: days remaining until due
 * - 0: due today
 * - < 0: overdue (Math.abs(daysToDue) = daysOverdue)
 */
function computeDaysToDue(dueDateStr: string, refDate: Date): number {
  const due = parseDate(dueDateStr);
  if (!due) return getDaysDifference(dueDateStr);
  const dueMid = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const refMid = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return Math.round((dueMid.getTime() - refMid.getTime()) / (1000 * 60 * 60 * 24));
}

function resolveAssigneeDisplay(
  client: Client,
  task: TaskItem,
  usersMap?: Record<string, string>
): string {
  if (task.assignedTo && task.assignedTo.trim()) {
    const raw = task.assignedTo.trim();
    return usersMap?.[raw] || raw;
  }
  if (client.createdBy && usersMap?.[client.createdBy]) {
    return usersMap[client.createdBy];
  }
  if (client.assignedToName && client.assignedToName.trim()) {
    return client.assignedToName.trim();
  }
  if (client.ownerName && client.ownerName.trim()) {
    return client.ownerName.trim();
  }
  if (client.accountManager && client.accountManager.trim()) {
    return client.accountManager.trim();
  }
  return 'غير محدد';
}

function classifyEscalation(daysToDue: number): {
  level: EscalationLevel;
  levelKey: EscalationLevelKey;
  levelLabel: string;
  escalatedToRole: string;
  notifyRoles: Role[];
} {
  // Level 3: Overdue by 7 days or more -> Escalated to Admin (Ahmed)
  if (daysToDue <= -7) {
    return {
      level: 3,
      levelKey: 'escalated_to_ahmed',
      levelLabel: 'المستوى 3 — تصعيد للإدارة العليا (أحمد)',
      escalatedToRole: 'الإدارة العليا (أحمد)',
      notifyRoles: ['admin', 'department_head', 'account_manager'],
    };
  }

  // Level 2: Overdue (1..6 days past due, not done, not on hold) -> Escalated to Department Head
  if (daysToDue < 0) {
    return {
      level: 2,
      levelKey: 'escalated_to_department_head',
      levelLabel: 'المستوى 2 — تصعيد لرئيس القسم',
      escalatedToRole: 'رئيس القسم',
      notifyRoles: ['department_head', 'account_manager'],
    };
  }

  // Level 1: WARNING — due within 3 days (0..3 days before due) -> Responsible employee & Account Manager
  if (daysToDue <= 3) {
    return {
      level: 1,
      levelKey: 'warning',
      levelLabel: 'المستوى 1 — تحذير مبكر (خلال 3 أيام)',
      escalatedToRole: 'الموظف المسؤول ومدير الحساب',
      notifyRoles: ['employee', 'account_manager'],
    };
  }

  // Level 0: On track (> 3 days remaining)
  return {
    level: 0,
    levelKey: 'on_track',
    levelLabel: 'على المسار الصحيح',
    escalatedToRole: 'لا يوجد تصعيد',
    notifyRoles: [],
  };
}

function resolveNotificationRecipientsForItem(
  item: EvaluatedTaskEscalation,
  recipients: EscalationRecipient[]
): EscalationRecipient[] {
  if (item.level === 0) return [];
  const activeRecipients = recipients.filter((r) => r.isActive);
  const matched = new Map<string, EscalationRecipient>();

  const taskAssigneeRaw = (item.task.assignedTo || '').trim().toLowerCase();
  const clientOwnerUid = (item.client.createdBy || item.client.assignedTo || '').trim();
  const clientOwnerName = (
    item.client.assignedToName ||
    item.client.ownerName ||
    item.client.accountManager ||
    ''
  )
    .trim()
    .toLowerCase();

  for (const r of activeRecipients) {
    const role = mapLegacyRole(r.role);
    const rName = (r.name || '').trim().toLowerCase();

    if (item.level === 1) {
      // Responsible employee and their Account Manager
      const isAssignee =
        (taskAssigneeRaw && (r.id.toLowerCase() === taskAssigneeRaw || rName === taskAssigneeRaw)) ||
        (rName && rName === item.assignee.trim().toLowerCase());
      const isClientAM =
        role === 'account_manager' &&
        (!clientOwnerUid || r.id === clientOwnerUid || (clientOwnerName && rName === clientOwnerName));
      if (isAssignee || isClientAM) {
        matched.set(r.id, r);
      }
    } else if (item.level === 2) {
      // Escalated to Department Head (+ Account Manager visibility)
      if (role === 'department_head') {
        matched.set(r.id, r);
      } else if (
        role === 'account_manager' &&
        (!clientOwnerUid || r.id === clientOwnerUid || (clientOwnerName && rName === clientOwnerName))
      ) {
        matched.set(r.id, r);
      }
    } else if (item.level === 3) {
      // Escalated to Admin (Ahmed) + Department Head
      if (role === 'admin' || role === 'department_head') {
        matched.set(r.id, r);
      }
    }
  }

  // Fallback: if level 1 had no direct employee/AM match, notify active account managers so alert is not dropped
  if (matched.size === 0 && item.level === 1) {
    activeRecipients
      .filter((r) => mapLegacyRole(r.role) === 'account_manager')
      .forEach((r) => matched.set(r.id, r));
  }

  // Fallback for level 2 if no department_head exists yet: notify active admins
  if (matched.size === 0 && item.level === 2) {
    activeRecipients
      .filter((r) => mapLegacyRole(r.role) === 'admin')
      .forEach((r) => matched.set(r.id, r));
  }

  return Array.from(matched.values());
}

/**
 * Pure, testable SLA Escalation Evaluator.
 * - Never mutates `clients` or any `task`.
 * - Excludes soft-deleted clients (`isDeleted`), archived/completed/lost clients, completed tasks,
 *   and tasks/clients on formal Hold (`isTaskOnHold(task, client)`).
 * - Computes:
 *   - Level 0: On track (daysToDue > 3)
 *   - Level 1 (WARNING): Due within 3 days (0 <= daysToDue <= 3) -> employee + AM
 *   - Level 2 (ESCALATED TO DEPARTMENT HEAD): Overdue 1..6 days -> Department Head
 *   - Level 3 (ESCALATED TO AHMED): Overdue >= 7 days -> Admin (Ahmed)
 */
export function evaluateTaskEscalations(
  clients: Client[],
  options: EscalationEvalOptions = {}
): EscalationEvaluationResult {
  const refDate =
    options.referenceDate instanceof Date
      ? options.referenceDate
      : typeof options.referenceDate === 'string' && parseDate(options.referenceDate)
        ? (parseDate(options.referenceDate) as Date)
        : new Date();

  const recipients = options.recipients || [];
  const usersMap = options.usersMap;

  const all: EvaluatedTaskEscalation[] = [];
  let heldExcludedCount = 0;
  let deletedClientsExcludedCount = 0;

  for (const client of clients) {
    if (client.isDeleted === true) {
      deletedClientsExcludedCount++;
      continue;
    }
    if (client.isArchived || client.isLost || client.caseStatus === 'مكتمل') {
      continue;
    }

    const clientHeld = isClientOnHold(client);
    const tasks = client.tasks || [];

    for (const task of tasks) {
      if (task.completed) continue;

      // Formal Hold pauses the SLA & escalation clock
      if (clientHeld || isTaskOnHold(task, client)) {
        heldExcludedCount++;
        continue;
      }

      if (!hasValidDueDate(task)) continue;

      const daysToDue = computeDaysToDue(task.dueDate, refDate);
      const daysOverdue = daysToDue < 0 ? Math.abs(daysToDue) : 0;
      const classification = classifyEscalation(daysToDue);
      const assignee = resolveAssigneeDisplay(client, task, usersMap);

      all.push({
        id: `${client.id}_${task.id}`,
        task,
        client,
        taskId: task.id,
        taskTitle: task.title,
        clientId: client.id,
        clientName: client.clientName,
        companyName: client.companyName,
        department: task.category,
        assignee,
        dueDate: task.dueDate,
        daysOverdue,
        daysToDue,
        level: classification.level,
        levelKey: classification.levelKey,
        levelLabel: classification.levelLabel,
        escalatedToRole: classification.escalatedToRole,
        notifyRoles: classification.notifyRoles,
        escalationHistory: task.escalationHistory ? [...task.escalationHistory] : [],
      });
    }
  }

  // Sort deterministically: highest level first, then most overdue / soonest due
  const sortEscalations = (a: EvaluatedTaskEscalation, b: EvaluatedTaskEscalation) => {
    if (b.level !== a.level) return b.level - a.level;
    if (b.daysOverdue !== a.daysOverdue) return b.daysOverdue - a.daysOverdue;
    return a.daysToDue - b.daysToDue;
  };

  all.sort(sortEscalations);

  const level3 = all.filter((e) => e.level === 3);
  const level2 = all.filter((e) => e.level === 2);
  const level1 = all.filter((e) => e.level === 1);
  const onTrack = all.filter((e) => e.level === 0);
  const escalated = [...level3, ...level2, ...level1];

  const dryRunNotifications: EscalationDryRunNotification[] = escalated.map((item) => {
    const targets = resolveNotificationRecipientsForItem(item, recipients);
    const deptLabel = getDepartmentLabelAr(item.department);
    const title =
      item.level === 3
        ? `🚨 تصعيد للإدارة العليا (أحمد): ${item.clientName}`
        : item.level === 2
          ? `⚠️ تصعيد لرئيس القسم (${deptLabel}): ${item.clientName}`
          : `⏰ تحذير مبكر لقرب الاستحقاق: ${item.clientName}`;

    const message =
      item.level === 3
        ? `المهمة "${item.taskTitle}" (قسم ${deptLabel} — المسؤول: ${item.assignee}) متأخرة بـ ${item.daysOverdue} يوم (تاريخ الاستحقاق: ${item.dueDate}).`
        : item.level === 2
          ? `المهمة "${item.taskTitle}" (قسم ${deptLabel} — المسؤول: ${item.assignee}) تجاوزت موعدها بـ ${item.daysOverdue} يوم (تاريخ الاستحقاق: ${item.dueDate}).`
          : item.daysToDue === 0
            ? `المهمة "${item.taskTitle}" (قسم ${deptLabel} — المسؤول: ${item.assignee}) مستحقة اليوم (${item.dueDate}).`
            : `المهمة "${item.taskTitle}" (قسم ${deptLabel} — المسؤول: ${item.assignee}) مستحقة خلال ${item.daysToDue} يوم (${item.dueDate}).`;

    return {
      taskId: item.taskId,
      taskTitle: item.taskTitle,
      clientId: item.clientId,
      clientName: item.clientName,
      department: item.department,
      level: item.level as 1 | 2 | 3,
      levelLabel: item.levelLabel,
      recipientIds: targets.map((t) => t.id),
      recipientNames: targets.map((t) => t.name || t.id),
      targetRoles: item.notifyRoles,
      title,
      message,
    };
  });

  return {
    all,
    escalated,
    level1,
    level2,
    level3,
    onTrack,
    summary: {
      evaluatedAt: refDate.toISOString(),
      totalOpenEvaluated: all.length,
      onTrackCount: onTrack.length,
      heldExcludedCount,
      deletedClientsExcludedCount,
      level1Count: level1.length,
      level2Count: level2.length,
      level3Count: level3.length,
      totalOverdueCount: level2.length + level3.length,
      totalEscalatedCount: escalated.length,
    },
    dryRunNotifications,
  };
}

/**
 * Legacy-compatible adapter returning flat `EscalatedTask[]` for existing consumers
 * (EscalationModal, Dashboard badges, etc.), backed by the Phase 3 pure evaluator.
 */
export function detectEscalatedTasks(
  clients: Client[],
  options?: EscalationEvalOptions
): EscalatedTask[] {
  const result = evaluateTaskEscalations(clients, options);
  return result.escalated.map((item) => ({
    id: item.id,
    taskId: item.taskId,
    taskTitle: item.taskTitle,
    taskCategory: item.department,
    dueDate: item.dueDate,
    daysOverdue: item.daysOverdue,
    daysToDue: item.daysToDue,
    assignedTo: item.assignee,
    clientId: item.clientId,
    clientName: item.clientName,
    companyName: item.companyName,
    escalationLevel: item.level as 1 | 2 | 3,
    levelKey: item.levelKey,
    levelLabel: item.levelLabel,
    escalatedToRole: item.escalatedToRole,
    notifyRoles: item.notifyRoles,
    escalationHistory: item.escalationHistory,
  }));
}

/**
 * Generates an official formatted escalation report message for WhatsApp / Slack / Email.
 */
export function generateEscalationReportText(
  tasks: EscalatedTask[],
  filterLevel?: 1 | 2 | 3 | 'all'
): string {
  const filtered =
    filterLevel && filterLevel !== 'all'
      ? tasks.filter((t) => t.escalationLevel === filterLevel)
      : tasks;

  if (filtered.length === 0) return 'لا توجد مهام متصاعدة حالياً ضمن الفلتر المحدد.';

  const level3 = filtered.filter((t) => t.escalationLevel === 3);
  const level2 = filtered.filter((t) => t.escalationLevel === 2);
  const level1 = filtered.filter((t) => t.escalationLevel === 1);

  let text = `🚨 *تقرير تصعيد SLA والمهام المتأخرة*\n`;
  text += `📅 تاريخ التقرير: ${new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })}\n`;
  text += `📊 الإجمالي: *${filtered.length} مهمة* (${level3.length} مستوى 3 | ${level2.length} مستوى 2 | ${level1.length} تحذير مبكر)\n`;
  text += `──────────────────────\n\n`;

  if (level3.length > 0) {
    text += `🔴 *المستوى 3 — تصعيد للإدارة العليا (أحمد) — تأخر 7 أيام فأكثر (${level3.length}):*\n`;
    level3.forEach((t, i) => {
      text += `${i + 1}. *${t.clientName}* — ${t.taskTitle} [${getDepartmentLabelAr(t.taskCategory)}] (متأخرة ${t.daysOverdue} يوم — المسؤول: ${t.assignedTo || 'غير محدد'})\n`;
    });
    text += `\n`;
  }

  if (level2.length > 0) {
    text += `🟠 *المستوى 2 — تصعيد لرئيس القسم — متأخرة 1-6 أيام (${level2.length}):*\n`;
    level2.forEach((t, i) => {
      text += `${i + 1}. *${t.clientName}* — ${t.taskTitle} [${getDepartmentLabelAr(t.taskCategory)}] (متأخرة ${t.daysOverdue} يوم — المسؤول: ${t.assignedTo || 'غير محدد'})\n`;
    });
    text += `\n`;
  }

  if (level1.length > 0) {
    text += `🟡 *المستوى 1 — تحذير مبكر (تستحق خلال 3 أيام) (${level1.length}):*\n`;
    level1.forEach((t, i) => {
      const dueNote = t.daysToDue === 0 ? 'تستحق اليوم' : `خلال ${t.daysToDue} يوم`;
      text += `${i + 1}. *${t.clientName}* — ${t.taskTitle} [${getDepartmentLabelAr(t.taskCategory)}] (${dueNote} — المسؤول: ${t.assignedTo || 'غير محدد'})\n`;
    });
    text += `\n`;
  }

  text += `──────────────────────\n`;
  text += `يرجى المتابعة وفق صلاحيات التصعيد المعتمدة (لا يتم إعادة تعيين المهام تلقائياً).`;
  return text;
}

export interface DispatchEscalationOptions {
  /**
   * Defaults to `true` (DRY-RUN) so preview / diagnostic runs NEVER write to Firestore.
   * Only set `dryRun: false` after explicit Admin confirmation in the UI.
   */
  dryRun?: boolean;
  levelFilter?: 1 | 2 | 3 | 'all';
  clients?: Client[];
}

export interface DispatchEscalationResult {
  dryRun: boolean;
  notifiedCount: number;
  notificationsPlanned: EscalationDryRunNotification[];
  error?: string;
}

/**
 * Escalation dispatch handler.
 * - Defaults to `dryRun: true` — computes the exact notification plan and writes NOTHING to Firestore.
 * - Live-run (`dryRun: false`) writes notifications to `notifications` collection ONLY when explicitly
 *   invoked after Admin confirmation.
 */
export async function dispatchAutomatedEscalation(
  escalatedTasks: EscalatedTask[],
  recipients: EscalationRecipient[],
  options: DispatchEscalationOptions = { dryRun: true }
): Promise<DispatchEscalationResult> {
  const dryRun = options.dryRun !== false; // Fail-safe: default to dry-run
  const levelFilter = options.levelFilter || 'all';
  const filteredTasks =
    levelFilter === 'all'
      ? escalatedTasks
      : escalatedTasks.filter((t) => t.escalationLevel === levelFilter);

  const activeRecipients = recipients.filter((r) => r.isActive);

  // Build exact planned notifications (pure)
  const notificationsPlanned: EscalationDryRunNotification[] = filteredTasks.map((task) => {
    const deptLabel = getDepartmentLabelAr(task.taskCategory);
    const matchingRecipients = activeRecipients.filter((r) => {
      const role = mapLegacyRole(r.role);
      if (task.escalationLevel === 3) {
        return role === 'admin' || role === 'department_head';
      }
      if (task.escalationLevel === 2) {
        return role === 'department_head' || role === 'account_manager';
      }
      return role === 'account_manager' || r.name === task.assignedTo;
    });

    const title =
      task.escalationLevel === 3
        ? `🚨 تصعيد للإدارة العليا (أحمد): ${task.clientName}`
        : task.escalationLevel === 2
          ? `⚠️ تصعيد لرئيس القسم (${deptLabel}): ${task.clientName}`
          : `⏰ تحذير مبكر لقرب الاستحقاق: ${task.clientName}`;

    const message =
      task.escalationLevel >= 2
        ? `المهمة "${task.taskTitle}" (قسم ${deptLabel}) متأخرة بـ ${task.daysOverdue} يوم.`
        : `المهمة "${task.taskTitle}" (قسم ${deptLabel}) مستحقة قريباً (${task.dueDate}).`;

    return {
      taskId: task.taskId,
      taskTitle: task.taskTitle,
      clientId: task.clientId,
      clientName: task.clientName,
      department: task.taskCategory,
      level: task.escalationLevel,
      levelLabel: task.levelLabel,
      recipientIds: matchingRecipients.map((r) => r.id),
      recipientNames: matchingRecipients.map((r) => r.name || r.id),
      targetRoles: task.notifyRoles || [],
      title,
      message,
    };
  });

  if (dryRun) {
    return {
      dryRun: true,
      notifiedCount: notificationsPlanned.reduce((sum, n) => sum + n.recipientIds.length, 0),
      notificationsPlanned,
    };
  }

  // Live dispatch path — ONLY reached when dryRun === false after explicit Admin confirmation
  try {
    const nowIso = new Date().toISOString();
    let count = 0;

    for (const plan of notificationsPlanned) {
      for (const userId of plan.recipientIds) {
        await addDoc(collection(db, 'notifications'), {
          userId,
          title: plan.title,
          message: plan.message,
          isRead: false,
          createdAt: nowIso,
          type: 'system',
          linkToClientId: plan.clientId,
        });
        count++;
      }
    }

    return {
      dryRun: false,
      notifiedCount: count,
      notificationsPlanned,
    };
  } catch (err: any) {
    console.error('Error dispatching automated escalation:', err);
    return {
      dryRun: false,
      notifiedCount: 0,
      notificationsPlanned,
      error: err?.message || 'فشل إرسال تنبيهات التصعيد.',
    };
  }
}
