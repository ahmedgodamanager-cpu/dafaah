import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import { db } from '../firebase';
import { AuditAction, AuditLogEntry, Client } from '../types';
import { useAuth } from '../context/AuthContext';
import { isAdminUser, getRoleLabelAr } from '../utils/userStatusUtils';
import {
  Shield,
  Search,
  Filter,
  Clock,
  User as UserIcon,
  Briefcase,
  Key,
  Eye,
  Copy,
  Edit3,
  Trash2,
  RotateCcw,
  Calendar,
  Lock,
  X,
  ShieldAlert,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  XCircle,
  Clock3,
  Download,
  Sparkles,
  ArrowLeftRight,
  UserCheck,
} from 'lucide-react';
import { matchesArabicQuery } from '../utils/searchUtils';
import { getArabicErrorMessage } from '../utils/errorMessages';
import { TableSkeleton, EmptyStateCard, ErrorBannerCard } from './LoadingSkeletons';

interface AuditLogViewProps {
  clients: Client[];
  allClients?: Client[];
}

const ACTION_META: Record<AuditAction, { label: string; color: string; icon: React.ComponentType<{ className?: string }> }> = {
  credential_view: {
    label: 'عرض قسم الحسابات',
    color: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25',
    icon: Eye,
  },
  credential_reveal: {
    label: 'كشف كلمة مرور',
    color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    icon: Key,
  },
  credential_copy: {
    label: 'نسخ كلمة مرور',
    color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    icon: Copy,
  },
  credential_edit: {
    label: 'تعديل بيانات حساب',
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    icon: Edit3,
  },
  credential_delete: {
    label: 'حذف بيانات حساب (ناعم)',
    color: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
    icon: Trash2,
  },
  client_delete: {
    label: 'حذف عميل (ناعم)',
    color: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
    icon: Trash2,
  },
  client_restore: {
    label: 'استعادة عميل',
    color: 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/30',
    icon: RotateCcw,
  },
  escalation_acknowledge: {
    label: 'استلام تصعيد SLA',
    color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    icon: ShieldAlert,
  },
  hold_start: {
    label: 'تفعيل تعليق (Hold)',
    color: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
    icon: PauseCircle,
  },
  hold_resume: {
    label: 'استئناف من التعليق',
    color: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
    icon: PlayCircle,
  },
  hold_request: {
    label: 'طلب تعليق (موظف)',
    color: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    icon: Clock3,
  },
  hold_approve: {
    label: 'اعتماد طلب تعليق',
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    icon: CheckCircle2,
  },
  hold_reject: {
    label: 'رفض طلب تعليق',
    color: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
    icon: XCircle,
  },
  export: {
    label: 'تصدير بيانات / نسخة احتياطية',
    color: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    icon: Download,
  },
  client_update_draft: {
    label: 'صياغة مسودة تحديث عميل',
    color: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
    icon: Sparkles,
  },
  client_transfer: {
    label: 'نقل مسؤولية عميل',
    color: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
    icon: ArrowLeftRight,
  },
  client_contract_update: {
    label: 'تحديث مدة العقد',
    color: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/35',
    icon: Calendar,
  },
  client_department_assignment: {
    label: 'تعيين مسؤول قسم لعميل',
    color: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35',
    icon: UserCheck,
  },
  backfill_assigned_users: {
    label: 'تحديث فهرس صلاحيات العملاء (assignedUserIds)',
    color: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
    icon: Shield,
  },
};

const ALL_ACTIONS: AuditAction[] = [
  'credential_view',
  'credential_reveal',
  'credential_copy',
  'credential_edit',
  'credential_delete',
  'client_delete',
  'client_restore',
  'client_transfer',
  'client_contract_update',
  'client_department_assignment',
  'backfill_assigned_users',
  'escalation_acknowledge',
  'hold_start',
  'hold_resume',
  'hold_request',
  'hold_approve',
  'hold_reject',
  'export',
  'client_update_draft',
];

function parseAuditTimestamp(at: any): Date | null {
  if (!at) return null;
  if (typeof at?.toDate === 'function') return at.toDate();
  if (typeof at?.seconds === 'number') return new Date(at.seconds * 1000);
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Admin-only, append-only Audit Log view.
 * Intentionally provides ZERO delete/edit buttons — audit entries are immutable.
 */
export const AuditLogView: React.FC<AuditLogViewProps> = ({ clients, allClients }) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Filters
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [actorFilter, setActorFilter] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const clientList = allClients && allClients.length > 0 ? allClients : clients;

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const q = query(collection(db, 'auditLogs'), orderBy('at', 'desc'), limit(500));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: AuditLogEntry[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
        }));
        setEntries(list);
        setLoading(false);
      },
      (err) => {
        console.error('Error reading auditLogs:', err);
        setError(getArabicErrorMessage(err, { context: 'load' }));
        setLoading(false);
      }
    );

    return () => unsub();
  }, [isAdmin, reloadKey]);

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (clientFilter !== 'all' && entry.clientId !== clientFilter) return false;
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (actorFilter.trim()) {
        const matches = matchesArabicQuery(actorFilter, [
          entry.actorEmail,
          entry.actorUid,
          entry.actorRole,
          getRoleLabelAr(entry.actorRole),
          entry.clientName,
          entry.field,
          entry.department,
        ]);
        if (!matches) return false;
      }
      if (dateFrom || dateTo) {
        const d = parseAuditTimestamp(entry.at);
        if (!d) return false;
        const isoDate = d.toISOString().slice(0, 10);
        if (dateFrom && isoDate < dateFrom) return false;
        if (dateTo && isoDate > dateTo) return false;
      }
      return true;
    });
  }, [entries, clientFilter, actionFilter, actorFilter, dateFrom, dateTo]);

  const activeFilterCount =
    (clientFilter !== 'all' ? 1 : 0) +
    (actionFilter !== 'all' ? 1 : 0) +
    (actorFilter.trim() ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const handleClearFilters = () => {
    setClientFilter('all');
    setActionFilter('all');
    setActorFilter('');
    setDateFrom('');
    setDateTo('');
  };

  if (!isAdmin) {
    return (
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-10 text-center space-y-3" dir="rtl">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto border border-rose-500/20">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-[var(--text)]">صلاحية مقيدة — مدير النظام فقط</h2>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
          سجل التدقيق الأمني (Audit Log) متاح حصرياً لمدير النظام (Admin) ولا يمكن عرضه أو تعديله من قبل الأدوار الأخرى.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-500/20">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-[var(--text)] flex items-center gap-2">
              <span>سجل التدقيق الأمني (Audit Log)</span>
              <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                {filteredEntries.length} سجل
              </span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              سجل غير قابل للتعديل أو الحذف لجميع عمليات عرض وكشف ونسخ وتعديل بيانات الحسابات وحذف واستعادة العملاء.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-xs font-bold shrink-0">
          <Lock className="w-3.5 h-3.5" />
          <span>سجل محمي (للقراءة فقط)</span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Client filter */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
            <Briefcase className="w-3 h-3" />
            <span>العميل</span>
          </label>
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">كل العملاء</option>
            {clientList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.clientName} ({c.code}){c.isDeleted ? ' [محذوف]' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Action filter */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
            <Filter className="w-3 h-3" />
            <span>نوع الإجراء</span>
          </label>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">كل الإجراءات</option>
            {ALL_ACTIONS.map((act) => (
              <option key={act} value={act}>
                {ACTION_META[act].label} ({act})
              </option>
            ))}
          </select>
        </div>

        {/* Actor filter */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
            <UserIcon className="w-3 h-3" />
            <span>المستخدم (البريد أو المعرّف)</span>
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              placeholder="ابحث بالبريد الإلكتروني..."
              className="w-full pr-8 pl-3 py-2 bg-slate-50 dark:bg-[#141416] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Date From */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            <span>من تاريخ</span>
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Date To */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            <span>إلى تاريخ</span>
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-[var(--border)] rounded-xl text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {activeFilterCount > 0 && (
          <div className="sm:col-span-2 lg:col-span-5 flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold tabular-nums">
              الفلاتر النشطة: {activeFilterCount}
            </span>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>مسح الفلاتر</span>
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-4">
            <TableSkeleton rows={8} columns={6} />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorBannerCard message={error} onRetry={() => setReloadKey((k) => k + 1)} />
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="p-6">
            <EmptyStateCard
              icon={<Shield className="w-6 h-6" />}
              title={activeFilterCount > 0 ? 'لا توجد نتائج مطابقة' : 'لا توجد سجلات بعد'}
              description={
                activeFilterCount > 0
                  ? 'لم يتم العثور على عمليات تدقيق تطابق الفلاتر أو التواريخ المحددة.'
                  : 'سيتم تسجيل عمليات عرض وكشف وتعديل بيانات الدخول وحذف العملاء تلقائياً هنا.'
              }
              actionLabel={activeFilterCount > 0 ? 'مسح الفلاتر' : undefined}
              onAction={activeFilterCount > 0 ? handleClearFilters : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead className="text-xs font-bold text-[var(--text-muted)] bg-slate-50 dark:bg-[#09090B] border-b border-[var(--border)]">
                <tr>
                  <th className="px-4 py-3.5">التوقيت</th>
                  <th className="px-4 py-3.5">المستخدم</th>
                  <th className="px-4 py-3.5">الإجراء</th>
                  <th className="px-4 py-3.5">العميل</th>
                  <th className="px-4 py-3.5">الحقل</th>
                  <th className="px-4 py-3.5">القسم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {filteredEntries.map((entry) => {
                  const meta = ACTION_META[entry.action] || {
                    label: entry.action,
                    color: 'bg-slate-500/10 text-slate-600 border-slate-500/25',
                    icon: Shield,
                  };
                  const Icon = meta.icon;
                  const dt = parseAuditTimestamp(entry.at);
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-[#202024]/70 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                        <div className="flex items-center justify-end gap-1.5">
                          <Clock className="w-3 h-3 opacity-60" />
                          <span>
                            {dt
                              ? dt.toLocaleString('ar-EG', {
                                  year: 'numeric',
                                  month: '2-digit',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-[var(--text)]" dir="ltr">
                          {entry.actorEmail || entry.actorUid}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                          {getRoleLabelAr(entry.actorRole)}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${meta.color}`}>
                          <Icon className="w-3 h-3" />
                          <span>{meta.label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-bold text-[var(--text)]">
                        <div>{entry.clientName || '—'}</div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)] font-normal">{entry.clientId}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                        {entry.field || '—'}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-muted)]">
                        {entry.department || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuditLogView;
