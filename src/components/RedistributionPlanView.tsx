import React, { useMemo } from 'react';
import {
  GitBranch,
  Lock,
  AlertTriangle,
  Users,
  CheckCircle2,
  Clock,
  FileText,
  ShieldCheck,
  Briefcase,
  PauseCircle,
} from 'lucide-react';
import { Client } from '../types';
import { EscalationRecipient, evaluateTaskEscalations, getDepartmentLabelAr } from '../utils/escalationUtils';
import { computeTeamLoadReport } from '../utils/workloadUtils';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../utils/userStatusUtils';
import { formatDateArabic } from '../utils/dateUtils';

export interface RedistributionPlanViewProps {
  clients: Client[];
  teamMembers?: EscalationRecipient[];
  usersMap?: Record<string, string>;
  onSelectClient?: (clientId: string) => void;
}

/**
 * Strictly READ-ONLY Admin view for the Task Redistribution Plan.
 * - Zero mutation buttons, zero reassignment calls.
 * - Computes live read-only distribution across assignees, departments, and prioritized overdue tasks.
 * - Explicitly displays pending approval status (waiting for Ahmed's sign-off).
 */
export const RedistributionPlanView: React.FC<RedistributionPlanViewProps> = ({
  clients,
  teamMembers = [],
  usersMap,
  onSelectClient,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);

  const loadReport = useMemo(
    () => computeTeamLoadReport(clients, teamMembers, usersMap),
    [clients, teamMembers, usersMap]
  );

  const escalationEval = useMemo(
    () => evaluateTaskEscalations(clients, { recipients: teamMembers, usersMap }),
    [clients, teamMembers, usersMap]
  );

  // Prioritized overdue tasks (Level 3 first, then Level 2, sorted by daysOverdue desc)
  const prioritizedOverdue = useMemo(() => {
    return [...escalationEval.level3, ...escalationEval.level2];
  }, [escalationEval.level3, escalationEval.level2]);

  // Target scenario projections for 2, 3, and 4 Account Managers under dynamic cap (100% / N)
  const targetScenarios = useMemo(() => {
    const open = loadReport.totalOpenTasks;
    const overdue = loadReport.totalOverdueTasks;
    return [1, 2, 3, 4].map((amCount) => {
      const capPercent = Math.round((100 / amCount) * 10) / 10;
      const targetOpenPerAM = Math.ceil(open / amCount);
      const targetOverduePerAM = Math.ceil(overdue / amCount);
      return {
        amCount,
        capPercent,
        targetOpenPerAM,
        targetOverduePerAM,
        isCurrent: amCount === loadReport.effectiveAccountManagerDivisor,
      };
    });
  }, [loadReport.totalOpenTasks, loadReport.totalOverdueTasks, loadReport.effectiveAccountManagerDivisor]);

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-8 text-center space-y-3" dir="rtl">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-[var(--text)]">صلاحية الإدارة العليا فقط</h2>
        <p className="text-xs text-[var(--text-muted)]">
          خطة إعادة توزيع المهام متاحة للعرض من قبل مدير النظام (الأدمن) فقط.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12" dir="rtl">
      {/* Top Approval & Read-Only Governance Banner */}
      <div className="bg-amber-50/90 dark:bg-amber-950/35 border-2 border-amber-400/70 dark:border-amber-700 rounded-2xl p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <GitBranch className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black text-amber-950 dark:text-amber-100">
                  خطة إعادة توزيع المهام (للعرض فقط — Plan Only)
                </h1>
                <span className="px-2.5 py-0.5 rounded-lg text-xs font-black bg-amber-500 text-white">
                  حالة الموافقة: بانتظار موافقة أحمد (معلّق)
                </span>
              </div>
              <p className="text-xs sm:text-sm text-amber-900/90 dark:text-amber-200/90 mt-1">
                <strong>لم يتم إعادة تعيين أو تعديل أي مهمة فعلياً.</strong> هذه الشاشة للقراءة والتحليل فقط، وتستند إلى قراءة حية فورية لقاعدة البيانات لتجهيز قرار التوزيع قبل أي تنفيذ.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-900 dark:text-amber-200 shrink-0">
            <Lock className="w-4 h-4 text-amber-600" />
            <span>وضع القراءة فقط — صفر تعديل على البيانات</span>
          </div>
        </div>
      </div>

      {/* Live Snapshot Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-[var(--text-muted)]">إجمالي المهام</div>
          <div className="text-2xl font-black text-[var(--text)] mt-1 tabular-nums">{loadReport.totalTasks}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">مفتوحة نشطة</div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">{loadReport.totalOpenTasks}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-rose-300/60 dark:border-rose-800/60">
          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">متأخرة (أولوية قصوى)</div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">{loadReport.totalOverdueTasks}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">معلّقة (Hold)</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">{loadReport.totalOnHoldTasks}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">مكتملة</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{loadReport.totalCompletedTasks}</div>
        </div>
        <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-300/60 dark:border-indigo-800">
          <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">السعة الديناميكية الحالية</div>
          <div className="text-2xl font-black text-indigo-700 dark:text-indigo-300 mt-1 tabular-nums">
            {loadReport.dynamicCapPercent}%
          </div>
          <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
            100% ÷ {loadReport.accountManagerCount || 1} مدير حساب
          </div>
        </div>
      </div>

      {/* Section 1: Current Load Distribution by Assignee & Department */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* By Assignee */}
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-500" />
              التوزيع الحالي حسب المسؤول
            </h2>
            <span className="text-[11px] font-bold text-[var(--text-muted)]">قراءة حية</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <th className="py-2 font-bold">المسؤول</th>
                  <th className="py-2 font-bold text-center">مفتوحة</th>
                  <th className="py-2 font-bold text-center">متأخرة</th>
                  <th className="py-2 font-bold text-center">مكتملة</th>
                  <th className="py-2 font-bold text-center">الحصة %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {loadReport.employees.map((emp) => (
                  <tr key={emp.name} className="hover:bg-[var(--surface-hover)]/60">
                    <td className="py-2.5 font-bold text-[var(--text)]">
                      <div>{emp.name}</div>
                      {emp.isOverloaded && (
                        <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold">
                          ⚠ حمل مرتفع / تركّز
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-center font-black tabular-nums">{emp.openTasks}</td>
                    <td className="py-2.5 text-center font-black text-rose-600 dark:text-rose-400 tabular-nums">
                      {emp.overdueTasks}
                    </td>
                    <td className="py-2.5 text-center font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {emp.completedTasks}
                    </td>
                    <td className="py-2.5 text-center font-black tabular-nums">{emp.loadSharePercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* By Department */}
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-indigo-500" />
              التوزيع الحالي حسب القسم
            </h2>
            <span className="text-[11px] font-bold text-[var(--text-muted)]">إجمالي الأقسام: 4</span>
          </div>

          <div className="space-y-3">
            {loadReport.departments.map((dept) => (
              <div
                key={dept.category}
                className="p-3 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-[var(--text)]">{dept.labelAr}</span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {dept.loadSharePercent}% من الحمل المفتوح
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full"
                    style={{ width: `${Math.min(100, dept.loadSharePercent)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>مفتوحة: <strong className="text-[var(--text)]">{dept.openTasks}</strong></span>
                  <span className="text-rose-600 dark:text-rose-400">متأخرة: <strong>{dept.overdueTasks}</strong></span>
                  <span className="text-amber-600 dark:text-amber-400">معلّقة: <strong>{dept.onHoldTasks}</strong></span>
                  <span className="text-emerald-600 dark:text-emerald-400">مكتملة: <strong>{dept.completedTasks}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 2: Proposed Target Distribution under Dynamic Load Cap */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              التوزيع المستهدف المقترح وفق السعة الديناميكية (100% ÷ عدد مديري الحسابات)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              يُحسب السقف تلقائياً حسب عدد مديري الحسابات النشطين بدون أي رقم ثابت، مع فصل التنفيذ التخصصي لكل قسم (ميديا، سوشيال، سيو) عن تنسيق مدير الحساب.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[var(--text-muted)]">
            <FileText className="w-3.5 h-3.5" />
            مرجع الوثيقة: docs/task-redistribution-plan.md
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {targetScenarios.map((sc) => (
            <div
              key={sc.amCount}
              className={`p-4 rounded-xl border space-y-2 ${
                sc.isCurrent
                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-400/70'
                  : 'bg-[var(--surface-hover)] border-[var(--border)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-[var(--text)] tabular-nums">
                  {sc.amCount === 1 ? '1 مدير حساب (الوضع الحالي)' : `${sc.amCount} مديري حسابات`}
                </span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-black bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 tabular-nums">
                  السقف {sc.capPercent}%
                </span>
              </div>
              <div className="text-xs text-[var(--text-muted)] space-y-1 tabular-nums">
                <div>
                  الحمل المفتوح المستهدف/مدير:{' '}
                  <strong className="text-[var(--text)]">≤ {sc.targetOpenPerAM} مهمة</strong>
                </div>
                <div>
                  حصة معالجة المتأخرات/مدير:{' '}
                  <strong className="text-rose-600 dark:text-rose-400">≤ {sc.targetOverduePerAM} متأخرة</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Section 3: Prioritized Overdue Tasks Queue (Read-Only) */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            قائمة المهام المتأخرة ذات الأولوية في خطة إعادة التوزيع ({prioritizedOverdue.length})
          </h2>
          <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
            مرتبة من الأشد تأخراً (المستوى 3 ثم المستوى 2) — للعرض فقط
          </span>
        </div>

        {prioritizedOverdue.length === 0 ? (
          <div className="text-center py-8 text-xs text-[var(--text-muted)] flex flex-col items-center gap-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-500" />
            <span>لا توجد مهام متأخرة حالياً ضمن العملاء النشطين.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <th className="py-2 font-bold">الأولوية</th>
                  <th className="py-2 font-bold">العميل</th>
                  <th className="py-2 font-bold">المهمة</th>
                  <th className="py-2 font-bold">القسم المقترح للتنفيذ</th>
                  <th className="py-2 font-bold">المسؤول الحالي</th>
                  <th className="py-2 font-bold">الاستحقاق</th>
                  <th className="py-2 font-bold text-center">أيام التأخير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {prioritizedOverdue.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--surface-hover)]/60">
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                          item.level === 3
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                            : 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30'
                        }`}
                      >
                        {item.level === 3 ? 'حرج (L3 — أحمد)' : 'عاجل (L2 — رئيس القسم)'}
                      </span>
                    </td>
                    <td className="py-2.5 font-bold">
                      {onSelectClient ? (
                        <button
                          type="button"
                          onClick={() => onSelectClient(item.clientId)}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          {item.clientName}
                        </button>
                      ) : (
                        item.clientName
                      )}
                    </td>
                    <td className="py-2.5 text-[var(--text)] font-medium">{item.taskTitle}</td>
                    <td className="py-2.5">
                      <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold text-[11px]">
                        {getDepartmentLabelAr(item.department)}
                      </span>
                    </td>
                    <td className="py-2.5 text-[var(--text-muted)]">{item.assignee}</td>
                    <td className="py-2.5 tabular-nums text-[var(--text-muted)]">{formatDateArabic(item.dueDate)}</td>
                    <td className="py-2.5 text-center font-black text-rose-600 dark:text-rose-400 tabular-nums">
                      {item.daysOverdue} يوم
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            الخطوة التالية: مراجعة أحمد للقائمة أعلاه واعتماد التوزيع قبل تفعيل أي نقل فعلي للمهام.
          </span>
          {loadReport.totalOnHoldTasks > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold tabular-nums">
              <PauseCircle className="w-3.5 h-3.5" />
              {loadReport.totalOnHoldTasks} مهمة معلّقة (Hold) مستبعدة من المتأخرات
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
