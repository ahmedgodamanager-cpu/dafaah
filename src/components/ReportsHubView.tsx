import React, { Suspense, lazy, useState } from 'react';
import {
  BarChart3,
  ShieldAlert,
  Gauge,
  Sparkles,
  Briefcase,
  GitBranch,
  FileText,
  Printer,
  Info,
} from 'lucide-react';
import { Client } from '../types';
import type { EscalationRecipient } from '../utils/escalationUtils';
import { useAuth } from '../context/AuthContext';
import { isAdminUser, isLeadershipUser, resolveEffectiveRole } from '../utils/userStatusUtils';
import { ReportsSkeleton } from './LoadingSkeletons';

const MonthlyReportsView = lazy(() =>
  import('./MonthlyReportsView').then((m) => ({ default: m.MonthlyReportsView }))
);
const EscalationsView = lazy(() =>
  import('./EscalationsView').then((m) => ({ default: m.EscalationsView }))
);
const SlaDashboardView = lazy(() =>
  import('./SlaDashboardView').then((m) => ({ default: m.SlaDashboardView }))
);
const LeadershipDashboardView = lazy(() =>
  import('./LeadershipDashboardView').then((m) => ({ default: m.LeadershipDashboardView }))
);
const WorkloadDashboardView = lazy(() =>
  import('./WorkloadDashboardView').then((m) => ({ default: m.WorkloadDashboardView }))
);
const RedistributionPlanView = lazy(() =>
  import('./RedistributionPlanView').then((m) => ({ default: m.RedistributionPlanView }))
);

export type ReportsSectionId =
  | 'monthly'
  | 'escalations'
  | 'sla'
  | 'leadership'
  | 'workload'
  | 'redistribution';

export interface ReportsHubViewProps {
  /** Active (non-archived, non-deleted) scoped clients. */
  activeClients: Client[];
  /** All scoped non-deleted clients (used for Leadership Dashboard). */
  scopedClients: Client[];
  teamMembers: EscalationRecipient[];
  usersMap: Record<string, string>;
  onSelectClient: (clientId: string) => void;
  onOpenExecutiveReport?: () => void;
  loading?: boolean;
}

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({
  activeClients,
  scopedClients,
  teamMembers,
  usersMap,
  onSelectClient,
  onOpenExecutiveReport,
  loading = false,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isLeadership = isLeadershipUser(user, profile, claimRole);
  const effectiveRole = resolveEffectiveRole(claimRole, profile?.role).role;
  const canViewLeadership = isAdmin || effectiveRole === 'account_manager';

  const [activeSection, setActiveSection] = useState<ReportsSectionId>('monthly');

  const sections: Array<{
    id: ReportsSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    readOnlyNote?: boolean;
  }> = [
    { id: 'monthly', label: 'التقارير الشهرية', icon: BarChart3 },
    { id: 'escalations', label: 'التصعيد', icon: ShieldAlert },
    ...(isLeadership ? [{ id: 'sla' as const, label: 'أداء الـ SLA', icon: Gauge }] : []),
    ...(canViewLeadership
      ? [{ id: 'leadership' as const, label: 'لوحة القيادة', icon: Sparkles }]
      : []),
    { id: 'workload', label: 'حمل الفريق', icon: Briefcase, readOnlyNote: true },
    ...(isAdmin
      ? [
          {
            id: 'redistribution' as const,
            label: 'خطة إعادة التوزيع',
            icon: GitBranch,
            readOnlyNote: true,
          },
        ]
      : []),
  ];

  // Ensure activeSection always remains authorized if role changes
  const safeSection: ReportsSectionId = sections.some((s) => s.id === activeSection)
    ? activeSection
    : 'monthly';

  return (
    <div className="space-y-5" dir="rtl">
      {/* Compact Reports Section Switcher + Report Print/PDF Controls */}
      <div className="bg-[var(--surface)] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          {sections.map((sec) => {
            const Icon = sec.icon;
            const isActive = safeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/25'
                    : 'bg-slate-100/80 dark:bg-[#141416] text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenExecutiveReport && (
            <button
              type="button"
              onClick={onOpenExecutiveReport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>ملخص الأداء التنفيذي (PDF)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة التقرير</span>
          </button>
        </div>
      </div>

      {/* Subtle Read-Only Reference Notice for Team Load & Redistribution Plan */}
      {(safeSection === 'workload' || safeSection === 'redistribution') && (
        <div className="bg-slate-50 dark:bg-[#141416] border border-slate-200/80 dark:border-slate-800 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 print:hidden">
          <Info className="w-4 h-4 text-indigo-500 shrink-0" />
          <span>
            {safeSection === 'workload'
              ? 'قسم قراءة مرجعي لمتابعة توزيع حمل الفريق مقابل السعة الديناميكية (100% ÷ عدد مديري الحسابات).'
              : 'قسم قراءة استرشادي لخطة إعادة توزيع المهام — محفوظ للرجوع إليه عند توسّع فريق مديري الحسابات (دون تعديل تلقائي).'}
          </span>
        </div>
      )}

      {/* Active Report Section Content */}
      <Suspense fallback={<ReportsSkeleton />}>
        {safeSection === 'monthly' && (
          <MonthlyReportsView clients={activeClients} onSelectClient={onSelectClient} />
        )}
        {safeSection === 'escalations' && (
          <EscalationsView
            clients={activeClients}
            teamMembers={teamMembers}
            usersMap={usersMap}
            onSelectClient={onSelectClient}
            loading={loading}
          />
        )}
        {safeSection === 'sla' && isLeadership && (
          <SlaDashboardView clients={activeClients} onSelectClient={onSelectClient} />
        )}
        {safeSection === 'leadership' && canViewLeadership && (
          <LeadershipDashboardView
            clients={scopedClients}
            teamMembers={teamMembers}
            usersMap={usersMap}
            loading={loading}
          />
        )}
        {safeSection === 'workload' && (
          <WorkloadDashboardView
            clients={activeClients}
            teamMembers={teamMembers}
            usersMap={usersMap}
            onSelectClient={onSelectClient}
            loading={loading}
          />
        )}
        {safeSection === 'redistribution' && isAdmin && (
          <RedistributionPlanView
            clients={activeClients}
            teamMembers={teamMembers}
            usersMap={usersMap}
            onSelectClient={onSelectClient}
          />
        )}
      </Suspense>
    </div>
  );
};

export default ReportsHubView;
