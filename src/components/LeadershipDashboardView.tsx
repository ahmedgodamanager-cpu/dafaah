import React, { useMemo } from 'react';
import { Client } from '../types';
import { useAuth } from '../context/AuthContext';
import { isAdminUser, resolveEffectiveRole } from '../utils/userStatusUtils';
import { evaluateTaskEscalations, EscalationRecipient } from '../utils/escalationUtils';
import { computeTeamLoadReport } from '../utils/workloadUtils';
import { detectRecurringDelayPatterns, DelayPatternFinding } from '../utils/delayPatterns';
import { isClientOnHold, isTaskOnHold } from '../utils/holdUtils';
import { getDaysDifference, hasValidDueDate } from '../utils/dateUtils';
import {
  ShieldAlert,
  Gauge,
  AlertTriangle,
  CheckCircle2,
  Clock,
  PauseCircle,
  Users,
  Layers,
  Building2,
  Repeat,
  Lock,
  TrendingUp,
  TrendingDown,
  Eye,
} from 'lucide-react';
import { ReportsSkeleton } from './LoadingSkeletons';

interface LeadershipDashboardViewProps {
  clients: Client[];
  teamMembers: EscalationRecipient[];
  usersMap: Record<string, string>;
  loading?: boolean;
}

const SLA_TARGET_PERCENT = 90;

interface ClientAggregateRow {
  clientId: string;
  clientCode: string;
  clientName: string;
  companyName: string;
  accountManager: string;
  isOnHold: boolean;
  totalTasks: number;
  openTasks: number;
  overdueTasks: number;
  onHoldTasks: number;
  completedTasks: number;
  completionRate: number;
  slaPercent: number;
  escalationCount: number;
}

function matchesAccountManagerScope(
  client: Client,
  uid?: string,
  displayName?: string,
  email?: string
): boolean {
  const candidates = [
    client.assignedTo,
    client.createdBy,
    client.assignedToName,
    client.accountManager,
    client.ownerName,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  if (uid && candidates.includes(uid.trim().toLowerCase())) return true;
  if (displayName && candidates.includes(displayName.trim().toLowerCase())) return true;
  if (email && candidates.includes(email.trim().toLowerCase())) return true;
  return false;
}

/**
 * Strictly read-only Leadership Dashboard (Phase 7).
 *
 * - Distinct aggregate executive view (NOT a duplicate of SlaDashboardView or WorkloadDashboardView).
 * - Role-scoped: Admin sees all non-deleted clients; Account Manager sees their own scoped clients.
 * - ZERO buttons or actions that mutate tasks, assignments, holds, or clients.
 * - Surfaces Recurring Delay Patterns from `src/utils/delayPatterns.ts` in read-only mode.
 */
export const LeadershipDashboardView: React.FC<LeadershipDashboardViewProps> = ({
  clients,
  teamMembers,
  usersMap,
  loading = false,
}) => {
  const { user, profile, claimRole } = useAuth();
  const effectiveRole = resolveEffectiveRole(claimRole, profile?.role).role;
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isAllowed = isAdmin || effectiveRole === 'account_manager';

  // Role-scoped active (non-deleted) clients
  const scopedClients = useMemo(() => {
    const active = clients.filter((c) => c.isDeleted !== true);
    if (isAdmin) return active;
    if (effectiveRole === 'account_manager') {
      const uid = user?.uid;
      const name = profile?.displayName || profile?.name || user?.displayName || '';
      const email = user?.email || profile?.email || '';
      return active.filter((c) => matchesAccountManagerScope(c, uid, name, email));
    }
    return [];
  }, [clients, isAdmin, effectiveRole, user, profile]);

  const teamLoad = useMemo(
    () => computeTeamLoadReport(scopedClients, teamMembers, usersMap),
    [scopedClients, teamMembers, usersMap]
  );

  const escalationReport = useMemo(
    () =>
      evaluateTaskEscalations(scopedClients, {
        recipients: teamMembers,
        usersMap,
      }),
    [scopedClients, teamMembers, usersMap]
  );

  const delayPatterns = useMemo(
    () => detectRecurringDelayPatterns(scopedClients),
    [scopedClients]
  );

  // Aggregate SLA % (matching SlaDashboardView methodology: non-held tasks with valid due dates or completed)
  const slaOverview = useMemo(() => {
    let evaluatedTotal = 0;
    let onTrackTotal = 0;

    for (const client of scopedClients) {
      if (client.isArchived || client.isLost || client.caseStatus === 'مكتمل') continue;
      const clientHeld = isClientOnHold(client);
      for (const task of client.tasks || []) {
        if (!task.completed && (clientHeld || isTaskOnHold(task, client))) continue;
        evaluatedTotal++;
        const overdue =
          !task.completed &&
          hasValidDueDate(task) &&
          getDaysDifference(task.dueDate) < 0;
        if (!overdue) {
          onTrackTotal++;
        }
      }
    }

    const overallSlaPercent =
      evaluatedTotal > 0 ? Math.round((onTrackTotal / evaluatedTotal) * 100) : 100;
    const deltaFromTarget = overallSlaPercent - SLA_TARGET_PERCENT;

    return {
      evaluatedTotal,
      onTrackTotal,
      overallSlaPercent,
      deltaFromTarget,
      meetsTarget: overallSlaPercent >= SLA_TARGET_PERCENT,
    };
  }, [scopedClients]);

  // Per-client read-only aggregate summary table
  const clientSummaryRows = useMemo<ClientAggregateRow[]>(() => {
    const escalationsByClient = new Map<string, number>();
    for (const esc of escalationReport.escalated) {
      escalationsByClient.set(
        esc.clientId,
        (escalationsByClient.get(esc.clientId) || 0) + 1
      );
    }

    return scopedClients
      .filter((c) => !c.isArchived && !c.isLost && c.caseStatus !== 'مكتمل')
      .map((client) => {
        const clientHeld = isClientOnHold(client);
        const tasks = client.tasks || [];
        let openTasks = 0;
        let overdueTasks = 0;
        let onHoldTasks = 0;
        let completedTasks = 0;
        let slaEvaluated = 0;
        let slaOnTrack = 0;

        for (const t of tasks) {
          if (t.completed) {
            completedTasks++;
            slaEvaluated++;
            slaOnTrack++;
            continue;
          }
          if (clientHeld || isTaskOnHold(t, client)) {
            onHoldTasks++;
            continue;
          }
          openTasks++;
          slaEvaluated++;
          const isOverdue = hasValidDueDate(t) && getDaysDifference(t.dueDate) < 0;
          if (isOverdue) {
            overdueTasks++;
          } else {
            slaOnTrack++;
          }
        }

        const totalTasks = tasks.length;
        return {
          clientId: client.id,
          clientCode: client.code || '—',
          clientName: client.clientName,
          companyName: client.companyName || 'عام',
          accountManager:
            client.assignedToName || client.accountManager || client.ownerName || 'غير محدد',
          isOnHold: clientHeld,
          totalTasks,
          openTasks,
          overdueTasks,
          onHoldTasks,
          completedTasks,
          completionRate: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
          slaPercent: slaEvaluated > 0 ? Math.round((slaOnTrack / slaEvaluated) * 100) : 100,
          escalationCount: escalationsByClient.get(client.id) || 0,
        };
      })
      .sort((a, b) => {
        if (b.overdueTasks !== a.overdueTasks) return b.overdueTasks - a.overdueTasks;
        return a.slaPercent - b.slaPercent;
      });
  }, [scopedClients, escalationReport.escalated]);

  if (!isAllowed) {
    return (
      <div
        dir="rtl"
        className="max-w-xl mx-auto mt-12 p-8 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#18181B] text-center space-y-3 shadow-xs"
      >
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">
          لوحة القيادة متاحة للإدارة ومديري الحسابات فقط
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          لا تملك صلاحية عرض المؤشرات القيادية المجمّعة. تواصل مع مدير النظام عند الحاجة.
        </p>
      </div>
    );
  }

  if (loading) {
    return <ReportsSkeleton />;
  }

  const maxLoadShare = teamLoad.employees.reduce(
    (max, e) => Math.max(max, e.loadSharePercent),
    0
  );

  return (
    <div dir="rtl" className="space-y-6 pb-16">
      {/* Executive Read-Only Header */}
      <div className="bg-[var(--surface)] p-5 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-[#27272A] shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-md shadow-indigo-900/20 shrink-0">
            <Gauge className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
                لوحة القيادة التنفيذية
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <Eye className="w-3 h-3" />
                عرض قيادي للقراءة فقط
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {isAdmin
                ? `نظرة شاملة على جميع العملاء النشطين (${teamLoad.totalClientsEvaluated} عميل) ومؤشرات الـ SLA والتصعيد وأنماط التأخير المتكررة.`
                : `نظرة مجمّعة على نطاق عملائك (${teamLoad.totalClientsEvaluated} عميل) ومؤشرات الـ SLA وأنماط التأخير.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div
            className={`px-3.5 py-2 rounded-xl border font-bold flex items-center gap-2 ${
              slaOverview.meetsTarget
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {slaOverview.meetsTarget ? (
              <TrendingUp className="w-4 h-4" />
            ) : (
              <TrendingDown className="w-4 h-4" />
            )}
            <span>
              الـ SLA العام: {slaOverview.overallSlaPercent}% (المستهدف {SLA_TARGET_PERCENT}%)
            </span>
          </div>

          <div className="px-3.5 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold">
            السعة الديناميكية: {teamLoad.dynamicCapPercent}% ({teamLoad.effectiveAccountManagerDivisor}{' '}
            {teamLoad.accountManagerCount === 1 ? 'مدير حساب' : 'مديري حسابات'})
          </div>
        </div>
      </div>

      {/* Overload Warning Banner (Read-Only Alert) */}
      {teamLoad.overloadedEmployees.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-400/70 dark:border-amber-600/70 bg-amber-50/90 dark:bg-amber-950/30 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <p className="font-black text-amber-950 dark:text-amber-100">
              تنبيه ضغط حمل الفريق مقارنة بالسعة الديناميكية (100% ÷ {teamLoad.effectiveAccountManagerDivisor} = {teamLoad.dynamicCapPercent}%)
            </p>
            <ul className="space-y-0.5 text-amber-900/90 dark:text-amber-200/90 list-disc list-inside">
              {teamLoad.overloadedEmployees.map((emp) => (
                <li key={emp.name}>
                  <strong>{emp.name}</strong>: حصة الحمل {emp.loadSharePercent}% ({emp.openTasks} مفتوحة،{' '}
                  {emp.overdueTasks} متأخرة) — {emp.overloadReason}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Primary Aggregate KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-slate-200/80 dark:border-[#27272A]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-semibold mb-1.5">
            <span>المهام المفتوحة</span>
            <Layers className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {teamLoad.totalOpenTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            من إجمالي {teamLoad.totalTasks} مهمة
          </div>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-rose-200/80 dark:border-rose-900/50">
          <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 font-semibold mb-1.5">
            <span>المتأخرة</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 tabular-nums">
            {teamLoad.totalOverdueTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            مستحقة اليوم: {teamLoad.totalDueTodayTasks}
          </div>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50">
          <div className="flex items-center justify-between text-xs text-emerald-600 dark:text-emerald-400 font-semibold mb-1.5">
            <span>المكتملة</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
            {teamLoad.totalCompletedTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            نسبة الإنجاز: {teamLoad.overallCompletionRate}%
          </div>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-slate-200/80 dark:border-[#27272A]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-semibold mb-1.5">
            <span>الالتزام بالـ SLA</span>
            <Gauge className="w-4 h-4 text-indigo-500" />
          </div>
          <div
            className={`text-2xl font-black tabular-nums ${
              slaOverview.meetsTarget
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {slaOverview.overallSlaPercent}%
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            {slaOverview.deltaFromTarget >= 0
              ? `+${slaOverview.deltaFromTarget}% فوق المستهدف (${SLA_TARGET_PERCENT}%)`
              : `${slaOverview.deltaFromTarget}% عن المستهدف (${SLA_TARGET_PERCENT}%)`}
          </div>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/50">
          <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 font-semibold mb-1.5">
            <span>معلّقة (Hold)</span>
            <PauseCircle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
            {teamLoad.totalOnHoldTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            عدّاد SLA متوقف لها
          </div>
        </div>

        <div className="bg-[var(--surface)] p-4 rounded-2xl border border-slate-200/80 dark:border-[#27272A]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-semibold mb-1.5">
            <span>حمل الفريق / السقف</span>
            <Users className="w-4 h-4 text-violet-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {maxLoadShare}%
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">
            السقف الديناميكي: {teamLoad.dynamicCapPercent}%
          </div>
        </div>
      </div>

      {/* Escalations by Level (0–3) & Team Load Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Escalations Breakdown 0..3 */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-[#27272A] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              <span>توزيع التصعيد حسب المستوى (0 – 3)</span>
            </h2>
            <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums">
              {escalationReport.summary.totalOpenEvaluated} مهمة مقيّمة
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                المستوى 0 (آمن)
              </div>
              <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                {escalationReport.summary.onTrackCount}
              </div>
              <div className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                على المسار الصحيح
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                المستوى 1 (تحذير)
              </div>
              <div className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
                {escalationReport.summary.level1Count}
              </div>
              <div className="text-[10px] text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                خلال 3 أيام
              </div>
            </div>

            <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/25">
              <div className="text-[11px] font-bold text-orange-700 dark:text-orange-300">
                المستوى 2 (رئيس القسم)
              </div>
              <div className="text-2xl font-black text-orange-700 dark:text-orange-300 mt-1 tabular-nums">
                {escalationReport.summary.level2Count}
              </div>
              <div className="text-[10px] text-orange-700/80 dark:text-orange-300/80 mt-0.5">
                متأخرة 1–6 أيام
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
              <div className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                المستوى 3 (الإدارة العليا)
              </div>
              <div className="text-2xl font-black text-rose-700 dark:text-rose-300 mt-1 tabular-nums">
                {escalationReport.summary.level3Count}
              </div>
              <div className="text-[10px] text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                متأخرة 7+ أيام
              </div>
            </div>
          </div>
        </div>

        {/* Team Load vs Dynamic Cap (Read-Only) */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-[#27272A] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-500" />
              <span>توزيع حمل الفريق مقابل السعة الديناميكية</span>
            </h2>
            <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
              السقف: {teamLoad.dynamicCapPercent}%
            </span>
          </div>

          {teamLoad.employees.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6 text-center">
              لا توجد مهام نشطة موزعة على الفريق ضمن النطاق الحالي.
            </p>
          ) : (
            <div className="space-y-3 max-h-56 overflow-y-auto pl-1">
              {teamLoad.employees.map((emp) => {
                const barWidth = Math.min(100, Math.max(4, emp.loadSharePercent));
                return (
                  <div key={emp.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {emp.name}
                      </span>
                      <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0 tabular-nums">
                        {emp.openTasks} مفتوحة • {emp.overdueTasks} متأخرة •{' '}
                        <strong
                          className={
                            emp.isOverloaded
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-indigo-600 dark:text-indigo-400'
                          }
                        >
                          {emp.loadSharePercent}%
                        </strong>
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          emp.isOverloaded ? 'bg-rose-500' : 'bg-indigo-500'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recurring Delays Section (Read-Only Pattern Detection) */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-[#27272A] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-[#27272A]">
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Repeat className="w-4 h-4 text-rose-500" />
              <span>أنماط التأخير المتكررة (Recurring Delays)</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              تحليل تلقائي للقراءة فقط من بيانات المهام (بدون بيانات دخول ودون تعديل أي مهمة)
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-xl text-xs font-bold border self-start sm:self-auto ${
              delayPatterns.length > 0
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {delayPatterns.length > 0
              ? `تم رصد ${delayPatterns.length} نمط تأخير`
              : 'لا توجد أنماط تأخير متكررة'}
          </span>
        </div>

        {delayPatterns.length === 0 ? (
          <div className="p-6 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-center space-y-1">
            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              ممتاز — لم يتم رصد أي أنماط تأخير متكررة حالياً ضمن نطاق العرض.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {delayPatterns.map((finding: DelayPatternFinding) => (
              <div
                key={finding.id}
                className={`p-4 rounded-xl border space-y-2.5 ${
                  finding.severity === 'high'
                    ? 'bg-rose-500/5 border-rose-500/30'
                    : 'bg-amber-500/5 border-amber-500/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                        finding.severity === 'high'
                          ? 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {finding.typeLabelAr}
                    </span>
                    <h3 className="text-xs font-black text-slate-900 dark:text-white">
                      {finding.scopeLabel}
                    </h3>
                  </div>
                  <div className="text-left shrink-0">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white dark:bg-[#09090B] border border-slate-200 dark:border-[#27272A] text-xs font-black text-slate-900 dark:text-white tabular-nums">
                      {finding.ratePercent !== undefined
                        ? `${finding.ratePercent}% (${finding.count})`
                        : `العدد: ${finding.count}`}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {finding.summaryAr}
                </p>

                {finding.exampleTasks.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/70 dark:border-[#27272A] space-y-1">
                    <div className="text-[10px] font-bold text-[var(--text-muted)]">
                      أمثلة على المهام المتأخرة:
                    </div>
                    {finding.exampleTasks.map((ex, idx) => (
                      <div
                        key={`${finding.id}-ex-${ex.taskId}-${idx}`}
                        className="flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-300"
                      >
                        <span className="truncate">
                          • <strong>{ex.clientName}</strong> — {ex.taskTitle}
                        </span>
                        <span className="text-[10px] font-mono text-rose-600 dark:text-rose-400 shrink-0">
                          {ex.dueDate} (-{ex.overdueDays} يوم)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Department Summary Table (Read-Only) */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-[#27272A] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-500" />
            <span>ملخص الأداء حسب القسم</span>
          </h2>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-[#27272A]">
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#09090B] text-[var(--text-muted)] border-b border-slate-200/80 dark:border-[#27272A]">
                <th className="py-3 px-4 font-bold whitespace-nowrap">القسم</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">الإجمالي</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">المفتوحة</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">المتأخرة</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">معلّقة (Hold)</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">المكتملة</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">نسبة التأخير</th>
                <th className="py-3 px-4 font-bold whitespace-nowrap">الالتزام بالـ SLA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-[#27272A]">
              {teamLoad.departments.map((dept) => {
                const activeEvaluated = dept.openTasks + dept.completedTasks;
                const overdueRate =
                  activeEvaluated > 0
                    ? Math.round((dept.overdueTasks / activeEvaluated) * 100)
                    : 0;
                const deptSla = Math.max(0, 100 - overdueRate);
                return (
                  <tr
                    key={dept.category}
                    className="hover:bg-slate-50/70 dark:hover:bg-[#18181B]/70 transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {dept.labelAr}
                    </td>
                    <td className="py-3 px-4 tabular-nums">{dept.totalTasks}</td>
                    <td className="py-3 px-4 tabular-nums">{dept.openTasks}</td>
                    <td className="py-3 px-4 font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      {dept.overdueTasks}
                    </td>
                    <td className="py-3 px-4 text-amber-600 dark:text-amber-400 tabular-nums">
                      {dept.onHoldTasks}
                    </td>
                    <td className="py-3 px-4 text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                      {dept.completedTasks}
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-lg font-bold ${
                          overdueRate >= 25
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {overdueRate}%
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-lg font-bold ${
                          deptSla >= SLA_TARGET_PERCENT
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {deptSla}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Client Summary Table (Read-Only) */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-[#27272A] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-500" />
            <span>ملخص الأداء لكل عميل</span>
          </h2>
          <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums">
            {clientSummaryRows.length} عميل نشط
          </span>
        </div>

        {clientSummaryRows.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            لا توجد بيانات عملاء نشطين ضمن نطاق العرض.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-[#27272A]">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#09090B] text-[var(--text-muted)] border-b border-slate-200/80 dark:border-[#27272A]">
                  <th className="py-3 px-4 font-bold whitespace-nowrap">العميل</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">الشركة</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">مدير الحساب</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">المفتوحة</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">المتأخرة</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">معلّقة</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">المكتملة</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">نسبة الإنجاز</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">الـ SLA</th>
                  <th className="py-3 px-4 font-bold whitespace-nowrap">التصعيدات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-[#27272A]">
                {clientSummaryRows.map((row) => (
                  <tr
                    key={row.clientId}
                    className="hover:bg-slate-50/70 dark:hover:bg-[#18181B]/70 transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      <span>{row.clientName}</span>
                      <span className="mr-1.5 text-[10px] font-mono text-indigo-500">
                        {row.clientCode}
                      </span>
                      {row.isOnHold && (
                        <span className="mr-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px]">
                          Hold
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {row.companyName}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {row.accountManager}
                    </td>
                    <td className="py-3 px-4 tabular-nums">{row.openTasks}</td>
                    <td className="py-3 px-4 font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      {row.overdueTasks}
                    </td>
                    <td className="py-3 px-4 text-amber-600 dark:text-amber-400 tabular-nums">
                      {row.onHoldTasks}
                    </td>
                    <td className="py-3 px-4 text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
                      {row.completedTasks}
                    </td>
                    <td className="py-3 px-4 tabular-nums font-bold">{row.completionRate}%</td>
                    <td className="py-3 px-4 tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-lg font-bold ${
                          row.slaPercent >= SLA_TARGET_PERCENT
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {row.slaPercent}%
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          row.escalationCount > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {row.escalationCount}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
