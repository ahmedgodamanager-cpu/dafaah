import React, { useMemo, useState } from 'react';
import {
  Users,
  AlertTriangle,
  Clock,
  CheckCircle2,
  PauseCircle,
  Gauge,
  Briefcase,
  Search,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { Client } from '../types';
import { EscalationRecipient } from '../utils/escalationUtils';
import { computeTeamLoadReport } from '../utils/workloadUtils';
import { useAuth } from '../context/AuthContext';
import {
  isAdminUser,
  isDepartmentHeadUser,
  isAccountManagerUser,
  getRoleLabelAr,
} from '../utils/userStatusUtils';
import { matchesArabicQuery } from '../utils/searchUtils';
import { EmptyStateCard, TableSkeleton } from './LoadingSkeletons';

export interface WorkloadDashboardViewProps {
  clients: Client[];
  teamMembers?: EscalationRecipient[];
  usersMap?: Record<string, string>;
  onSelectClient?: (clientId: string) => void;
  loading?: boolean;
}

export const WorkloadDashboardView: React.FC<WorkloadDashboardViewProps> = ({
  clients,
  teamMembers = [],
  usersMap,
  loading = false,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isDeptHead = isDepartmentHeadUser(user, profile, claimRole);
  const isAM = isAccountManagerUser(user, profile, claimRole);
  const canViewFullTeam = isAdmin || isDeptHead || isAM;

  const [searchQuery, setSearchQuery] = useState('');
  const [onlyOverloaded, setOnlyOverloaded] = useState(false);

  const report = useMemo(
    () => computeTeamLoadReport(clients, teamMembers, usersMap),
    [clients, teamMembers, usersMap]
  );

  // Scope employee list if current user is an individual employee
  const scopedEmployees = useMemo(() => {
    let list = report.employees;
    if (!canViewFullTeam) {
      const myName = (profile?.name || user?.displayName || '').trim().toLowerCase();
      const myUid = (user?.uid || '').trim().toLowerCase();
      list = list.filter(
        (e) =>
          (myName && e.name.trim().toLowerCase() === myName) ||
          (myUid && e.userId?.toLowerCase() === myUid)
      );
    }
    if (onlyOverloaded) {
      list = list.filter((e) => e.isOverloaded);
    }
    if (searchQuery.trim()) {
      list = list.filter((e) =>
        matchesArabicQuery(searchQuery, [e.name, e.role ? getRoleLabelAr(e.role as any) : ''])
      );
    }
    return list;
  }, [report.employees, canViewFullTeam, profile?.name, user?.displayName, user?.uid, onlyOverloaded, searchQuery]);

  if (loading) {
    return (
      <div className="space-y-6" dir="rtl">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12" dir="rtl">
      {/* Header & Dynamic Load Cap Highlight */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-500/25 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Gauge className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[var(--text)]">
                لوحة حمل الفريق والسعة الديناميكية
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
                توزيع المهام المفتوحة والمتأخرة والمستحقة اليوم عبر الموظفين والأقسام، مع استثناء المهام المعلّقة رسمياً (Hold) والعملاء المحذوفين.
              </p>
            </div>
          </div>

          {/* Dynamic Load Cap Formula Pill */}
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 shrink-0">
            <div>
              <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                السعة القصوى الديناميكية (Dynamic Cap)
              </div>
              <div className="text-2xl font-black text-indigo-700 dark:text-indigo-300 tabular-nums">
                {report.dynamicCapPercent}%
              </div>
              <div className="text-[11px] text-indigo-900/75 dark:text-indigo-200/75 tabular-nums">
                100% ÷ {report.accountManagerCount > 0 ? report.accountManagerCount : 1} مدير حساب نشط
                {report.accountManagerCount === 0 && ' (افتراضي عند عدم وجود مدير حساب)'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Overload Warning Banner */}
      {report.overloadedEmployees.length > 0 && canViewFullTeam && (
        <div className="bg-rose-50/90 dark:bg-rose-950/35 border-2 border-rose-400/70 dark:border-rose-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-black text-rose-900 dark:text-rose-200">
                تنبيه ضغط وتجاوز السعة الديناميكية ({report.overloadedEmployees.length} موظف)
              </h2>
              <p className="text-xs text-rose-800/90 dark:text-rose-300/90 mt-1">
                {report.overloadedEmployees
                  .map((e) => `${e.name}: ${e.overloadReason || `${e.loadSharePercent}%`}`)
                  .join(' • ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyOverloaded((v) => !v)}
            className={`px-3.5 py-2 rounded-xl text-xs font-black border transition-colors shrink-0 cursor-pointer ${
              onlyOverloaded
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-white/90 dark:bg-slate-900/80 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700'
            }`}
          >
            {onlyOverloaded ? 'عرض جميع الموظفين' : 'تصفية المتجاوزين للسعة'}
          </button>
        </div>
      )}

      {/* Top Summary Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-[var(--text-muted)]">إجمالي المهام</div>
          <div className="text-2xl font-black text-[var(--text)] mt-1 tabular-nums">{report.totalTasks}</div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">{report.totalClientsEvaluated} عميل نشط</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">مهام مفتوحة</div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
            {report.totalOpenTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">SLA نشط</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-rose-200 dark:border-rose-900/60">
          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            متأخرة
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {report.totalOverdueTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">باستثناء المعلّقة</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-amber-200 dark:border-amber-900/60">
          <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            مستحقة اليوم
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {report.totalDueTodayTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">تتطلب تسليم اليوم</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
            <PauseCircle className="w-3.5 h-3.5 text-amber-500" />
            معلّقة (Hold)
          </div>
          <div className="text-2xl font-black text-[var(--text)] mt-1 tabular-nums">
            {report.totalOnHoldTasks}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">عدّاد SLA متوقف</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-emerald-200 dark:border-emerald-900/60">
          <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            معدل الإنجاز
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {report.overallCompletionRate}%
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {report.totalCompletedTasks} مكتملة
          </div>
        </div>
      </div>

      {/* Per-Department Breakdown */}
      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-500" />
            توزيع الحمل حسب القسم
          </h2>
          <span className="text-[11px] text-[var(--text-muted)] font-bold">
            حصة كل قسم من إجمالي المهام المفتوحة ({report.totalOpenTasks})
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {report.departments.map((dept) => (
            <div
              key={dept.category}
              className="p-4 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black text-[var(--text)]">{dept.labelAr}</h3>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-black bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 tabular-nums">
                  {dept.loadSharePercent}%
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    dept.overdueTasks > 0 ? 'bg-rose-500' : 'bg-indigo-500'
                  }`}
                  style={{ width: `${Math.min(100, dept.loadSharePercent)}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                <div className="bg-[var(--surface)] rounded-lg px-2.5 py-1.5 border border-[var(--border)]">
                  <div className="text-[var(--text-muted)]">مفتوحة</div>
                  <div className="font-black text-[var(--text)] text-sm">{dept.openTasks}</div>
                </div>
                <div className="bg-[var(--surface)] rounded-lg px-2.5 py-1.5 border border-[var(--border)]">
                  <div className="text-rose-600 dark:text-rose-400">متأخرة</div>
                  <div className="font-black text-rose-600 dark:text-rose-400 text-sm">{dept.overdueTasks}</div>
                </div>
                <div className="bg-[var(--surface)] rounded-lg px-2.5 py-1.5 border border-[var(--border)]">
                  <div className="text-amber-600 dark:text-amber-400">اليوم / معلّقة</div>
                  <div className="font-black text-[var(--text)] text-sm">
                    {dept.dueTodayTasks} / {dept.onHoldTasks}
                  </div>
                </div>
                <div className="bg-[var(--surface)] rounded-lg px-2.5 py-1.5 border border-[var(--border)]">
                  <div className="text-emerald-600 dark:text-emerald-400">الإنجاز</div>
                  <div className="font-black text-emerald-600 dark:text-emerald-400 text-sm">
                    {dept.completionRate}%
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Per-Employee Workload Table */}
      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-[var(--text)] flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-500" />
              حمل العمل لكل موظف مقابل السعة الديناميكية ({report.dynamicCapPercent}%)
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              يُقارن نصيب كل موظف من المهام المفتوحة بالسقف الديناميكي المحسوب تلقائياً (100% ÷ عدد مديري الحسابات).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم الموظف..."
                className="pr-8 pl-3 py-1.5 text-xs bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            {(searchQuery || onlyOverloaded) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setOnlyOverloaded(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-600 bg-rose-500/10 hover:bg-rose-500/20 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                مسح
              </button>
            )}
          </div>
        </div>

        {scopedEmployees.length === 0 ? (
          <EmptyStateCard
            isFilterEmpty={!!(searchQuery || onlyOverloaded)}
            title="لا توجد بيانات حمل مطابقة"
            description="جرّب مسح الفلاتر لعرض جميع الموظفين."
            actionLabel={searchQuery || onlyOverloaded ? 'مسح الفلاتر' : undefined}
            onAction={() => {
              setSearchQuery('');
              setOnlyOverloaded(false);
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <th className="py-2.5 font-bold">الموظف</th>
                  <th className="py-2.5 font-bold text-center">مفتوحة</th>
                  <th className="py-2.5 font-bold text-center">متأخرة</th>
                  <th className="py-2.5 font-bold text-center">اليوم</th>
                  <th className="py-2.5 font-bold text-center">معلّقة</th>
                  <th className="py-2.5 font-bold text-center">مكتملة</th>
                  <th className="py-2.5 font-bold text-center">نسبة الإنجاز</th>
                  <th className="py-2.5 font-bold min-w-[200px]">الحمل مقابل السعة ({report.dynamicCapPercent}%)</th>
                  <th className="py-2.5 font-bold text-center">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {scopedEmployees.map((emp) => {
                  const barWidth = Math.min(100, emp.capUtilizationPercent);
                  return (
                    <tr
                      key={emp.name}
                      className={`hover:bg-[var(--surface-hover)]/60 transition-colors ${
                        emp.isOverloaded ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''
                      }`}
                    >
                      <td className="py-3">
                        <div className="font-black text-[var(--text)]">{emp.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
                          {emp.role && <span>{getRoleLabelAr(emp.role as any)}</span>}
                          <span className="tabular-nums">• {emp.clientsCount} عميل</span>
                        </div>
                      </td>
                      <td className="py-3 text-center font-black text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {emp.openTasks}
                      </td>
                      <td className="py-3 text-center font-black text-rose-600 dark:text-rose-400 tabular-nums">
                        {emp.overdueTasks}
                      </td>
                      <td className="py-3 text-center font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        {emp.dueTodayTasks}
                      </td>
                      <td className="py-3 text-center font-bold text-slate-500 tabular-nums">
                        {emp.onHoldTasks}
                      </td>
                      <td className="py-3 text-center font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {emp.completedTasks}
                      </td>
                      <td className="py-3 text-center">
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          <TrendingUp className="w-3 h-3" />
                          {emp.completionRate}%
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-black text-[var(--text)]">{emp.loadSharePercent}% من الحمل</span>
                            <span className="text-[var(--text-muted)]">
                              ({emp.capUtilizationPercent}% من السقف)
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                emp.isOverloaded
                                  ? 'bg-rose-500'
                                  : emp.capUtilizationPercent >= 80
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-center">
                        {emp.isOverloaded ? (
                          <span
                            title={emp.overloadReason}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            حمل زائد
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                            <CheckCircle2 className="w-3 h-3" />
                            ضمن السعة
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
