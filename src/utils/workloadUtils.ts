import { Client, TaskCategory, TaskItem } from '../types';
import { getDaysDifference, hasValidDueDate } from './dateUtils';
import { isClientOnHold, isTaskOnHold } from './holdUtils';
import { mapLegacyRole } from './userStatusUtils';
import type { EscalationRecipient } from './escalationUtils';

export interface EmployeeLoadMetrics {
  name: string;
  userId?: string;
  role?: string;
  totalTasks: number;
  openTasks: number;
  overdueTasks: number;
  dueTodayTasks: number;
  onHoldTasks: number;
  completedTasks: number;
  completionRate: number; // 0..100
  /** Share of all active (non-held) open tasks across the team, 0..100. */
  loadSharePercent: number;
  /** Ratio of loadSharePercent to dynamicCapPercent (e.g. 100 = at cap, >100 = overloaded). */
  capUtilizationPercent: number;
  /** True when employee exceeds the dynamic cap or holds 100% single-manager concentration with overdue backlog. */
  isOverloaded: boolean;
  overloadReason?: string;
  clientsCount: number;
}

export interface DepartmentLoadMetrics {
  category: TaskCategory;
  labelAr: string;
  totalTasks: number;
  openTasks: number;
  overdueTasks: number;
  dueTodayTasks: number;
  onHoldTasks: number;
  completedTasks: number;
  completionRate: number;
  loadSharePercent: number;
}

export interface TeamLoadReport {
  /** Number of active users whose normalized role is 'account_manager'. */
  accountManagerCount: number;
  /** Effective divisor used in `100 / N` (at least 1 to avoid division by zero). */
  effectiveAccountManagerDivisor: number;
  /** Dynamic load cap percentage = 100% / number of Account Managers (never hard-coded). */
  dynamicCapPercent: number;
  totalClientsEvaluated: number;
  totalTasks: number;
  totalOpenTasks: number;
  totalOverdueTasks: number;
  totalDueTodayTasks: number;
  totalOnHoldTasks: number;
  totalCompletedTasks: number;
  overallCompletionRate: number;
  employees: EmployeeLoadMetrics[];
  departments: DepartmentLoadMetrics[];
  overloadedEmployees: EmployeeLoadMetrics[];
}

const DEPT_LABELS: Record<TaskCategory, string> = {
  account_management: 'الأكونت مانجمنت',
  seo: 'السيو (SEO)',
  media_buying: 'الميديا باينج',
  social_media: 'السوشيال ميديا',
};

const ALL_DEPARTMENTS: TaskCategory[] = [
  'account_management',
  'media_buying',
  'social_media',
  'seo',
];

/**
 * Pure, testable dynamic load cap calculator:
 * `100% / number of active Account Managers` (never hard-coded).
 */
export function computeDynamicLoadCap(teamMembers: EscalationRecipient[] = []): {
  accountManagerCount: number;
  effectiveDivisor: number;
  dynamicCapPercent: number;
} {
  const accountManagers = teamMembers.filter(
    (m) => m.isActive && mapLegacyRole(m.role) === 'account_manager'
  );
  const accountManagerCount = accountManagers.length;
  const effectiveDivisor = Math.max(1, accountManagerCount);
  const dynamicCapPercent = Math.round((100 / effectiveDivisor) * 10) / 10;
  return { accountManagerCount, effectiveDivisor, dynamicCapPercent };
}

function resolveEmployeeKey(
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
  return 'غير معيّن';
}

/**
 * Computes full team load metrics per employee and per department.
 * - Excludes soft-deleted, archived, completed, and lost clients.
 * - Excludes tasks/clients on formal Hold from overdue & due-today counts (tracks them in `onHoldTasks`).
 * - Applies the dynamic load cap (`100% / number of Account Managers`).
 */
export function computeTeamLoadReport(
  clients: Client[],
  teamMembers: EscalationRecipient[] = [],
  usersMap?: Record<string, string>
): TeamLoadReport {
  const { accountManagerCount, effectiveDivisor, dynamicCapPercent } =
    computeDynamicLoadCap(teamMembers);

  // Map display name -> member metadata for enrichment
  const memberByName = new Map<string, EscalationRecipient>();
  for (const m of teamMembers) {
    if (m.name) memberByName.set(m.name.trim().toLowerCase(), m);
    memberByName.set(m.id.trim().toLowerCase(), m);
  }

  const empMap = new Map<
    string,
    {
      name: string;
      totalTasks: number;
      openTasks: number;
      overdueTasks: number;
      dueTodayTasks: number;
      onHoldTasks: number;
      completedTasks: number;
      clientIds: Set<string>;
    }
  >();

  const deptMap = new Map<
    TaskCategory,
    {
      totalTasks: number;
      openTasks: number;
      overdueTasks: number;
      dueTodayTasks: number;
      onHoldTasks: number;
      completedTasks: number;
    }
  >();

  for (const cat of ALL_DEPARTMENTS) {
    deptMap.set(cat, {
      totalTasks: 0,
      openTasks: 0,
      overdueTasks: 0,
      dueTodayTasks: 0,
      onHoldTasks: 0,
      completedTasks: 0,
    });
  }

  let totalClientsEvaluated = 0;
  let totalTasks = 0;
  let totalOpenTasks = 0;
  let totalOverdueTasks = 0;
  let totalDueTodayTasks = 0;
  let totalOnHoldTasks = 0;
  let totalCompletedTasks = 0;

  for (const client of clients) {
    if (client.isDeleted === true) continue;
    if (client.isArchived || client.isLost || client.caseStatus === 'مكتمل') continue;
    totalClientsEvaluated++;

    const clientHeld = isClientOnHold(client);
    const tasks = client.tasks || [];

    for (const task of tasks) {
      totalTasks++;
      const empName = resolveEmployeeKey(client, task, usersMap);
      if (!empMap.has(empName)) {
        empMap.set(empName, {
          name: empName,
          totalTasks: 0,
          openTasks: 0,
          overdueTasks: 0,
          dueTodayTasks: 0,
          onHoldTasks: 0,
          completedTasks: 0,
          clientIds: new Set<string>(),
        });
      }
      const emp = empMap.get(empName)!;
      emp.totalTasks++;
      emp.clientIds.add(client.id);

      const dept = deptMap.get(task.category) || {
        totalTasks: 0,
        openTasks: 0,
        overdueTasks: 0,
        dueTodayTasks: 0,
        onHoldTasks: 0,
        completedTasks: 0,
      };
      dept.totalTasks++;
      deptMap.set(task.category, dept);

      if (task.completed) {
        totalCompletedTasks++;
        emp.completedTasks++;
        dept.completedTasks++;
        continue;
      }

      if (clientHeld || isTaskOnHold(task, client)) {
        totalOnHoldTasks++;
        emp.onHoldTasks++;
        dept.onHoldTasks++;
        continue;
      }

      // Active open task (SLA active)
      totalOpenTasks++;
      emp.openTasks++;
      dept.openTasks++;

      if (hasValidDueDate(task)) {
        const diff = getDaysDifference(task.dueDate);
        if (diff < 0) {
          totalOverdueTasks++;
          emp.overdueTasks++;
          dept.overdueTasks++;
        } else if (diff === 0) {
          totalDueTodayTasks++;
          emp.dueTodayTasks++;
          dept.dueTodayTasks++;
        }
      }
    }
  }

  const employees: EmployeeLoadMetrics[] = Array.from(empMap.values())
    .map((emp) => {
      const completionRate =
        emp.totalTasks > 0 ? Math.round((emp.completedTasks / emp.totalTasks) * 100) : 0;
      const loadSharePercent =
        totalOpenTasks > 0 ? Math.round((emp.openTasks / totalOpenTasks) * 1000) / 10 : 0;
      const capUtilizationPercent =
        dynamicCapPercent > 0 ? Math.round((loadSharePercent / dynamicCapPercent) * 100) : 0;

      const exceedsCap = loadSharePercent > dynamicCapPercent;
      const singleManagerConcentrationRisk =
        effectiveDivisor === 1 && loadSharePercent >= 95 && emp.overdueTasks > 0;
      const isOverloaded = exceedsCap || singleManagerConcentrationRisk;

      let overloadReason: string | undefined;
      if (exceedsCap) {
        overloadReason = `يتجاوز السعة الديناميكية (${loadSharePercent}% مقابل سقف ${dynamicCapPercent}%)`;
      } else if (singleManagerConcentrationRisk) {
        overloadReason = `تركّز كامل للحمل (${loadSharePercent}%) لدى مدير حساب واحد مع ${emp.overdueTasks} مهمة متأخرة`;
      }

      const matchedMember = memberByName.get(emp.name.trim().toLowerCase());

      return {
        name: emp.name,
        userId: matchedMember?.id,
        role: matchedMember?.role ? mapLegacyRole(matchedMember.role) : undefined,
        totalTasks: emp.totalTasks,
        openTasks: emp.openTasks,
        overdueTasks: emp.overdueTasks,
        dueTodayTasks: emp.dueTodayTasks,
        onHoldTasks: emp.onHoldTasks,
        completedTasks: emp.completedTasks,
        completionRate,
        loadSharePercent,
        capUtilizationPercent,
        isOverloaded,
        overloadReason,
        clientsCount: emp.clientIds.size,
      };
    })
    .sort((a, b) => {
      if (b.overdueTasks !== a.overdueTasks) return b.overdueTasks - a.overdueTasks;
      return b.openTasks - a.openTasks;
    });

  const departments: DepartmentLoadMetrics[] = ALL_DEPARTMENTS.map((cat) => {
    const d = deptMap.get(cat)!;
    return {
      category: cat,
      labelAr: DEPT_LABELS[cat],
      totalTasks: d.totalTasks,
      openTasks: d.openTasks,
      overdueTasks: d.overdueTasks,
      dueTodayTasks: d.dueTodayTasks,
      onHoldTasks: d.onHoldTasks,
      completedTasks: d.completedTasks,
      completionRate: d.totalTasks > 0 ? Math.round((d.completedTasks / d.totalTasks) * 100) : 0,
      loadSharePercent:
        totalOpenTasks > 0 ? Math.round((d.openTasks / totalOpenTasks) * 1000) / 10 : 0,
    };
  }).sort((a, b) => b.openTasks - a.openTasks);

  const overallCompletionRate =
    totalTasks > 0 ? Math.round((totalCompletedTasks / totalTasks) * 100) : 0;

  return {
    accountManagerCount,
    effectiveAccountManagerDivisor: effectiveDivisor,
    dynamicCapPercent,
    totalClientsEvaluated,
    totalTasks,
    totalOpenTasks,
    totalOverdueTasks,
    totalDueTodayTasks,
    totalOnHoldTasks,
    totalCompletedTasks,
    overallCompletionRate,
    employees,
    departments,
    overloadedEmployees: employees.filter((e) => e.isOverloaded),
  };
}
