import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Search,
  Filter,
  RotateCcw,
  Play,
  Send,
  Eye,
  User as UserIcon,
  Calendar,
  Briefcase,
  PauseCircle,
  Check,
  History,
  Info,
  Lock,
} from 'lucide-react';
import { collection, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { toast } from 'react-hot-toast';
import { db } from '../firebase';
import { AuditLogEntry, Client, EvaluatedTaskEscalation, TaskCategory } from '../types';
import {
  dispatchAutomatedEscalation,
  EscalationRecipient,
  evaluateTaskEscalations,
  generateEscalationReportText,
  getDepartmentLabelAr,
} from '../utils/escalationUtils';
import { useAuth } from '../context/AuthContext';
import {
  isAdminUser,
  isDepartmentHeadUser,
  isAccountManagerUser,
  resolveEffectiveRole,
} from '../utils/userStatusUtils';
import { writeAuditLog } from '../utils/auditLog';
import { matchesArabicQuery } from '../utils/searchUtils';
import { formatDateArabic } from '../utils/dateUtils';
import { showArabicErrorToast } from '../utils/errorMessages';
import { EmptyStateCard, TableSkeleton } from './LoadingSkeletons';
import { ConfirmationModal } from './ConfirmationModal';

export interface EscalationsViewProps {
  clients: Client[];
  teamMembers?: EscalationRecipient[];
  usersMap?: Record<string, string>;
  onSelectClient: (clientId: string) => void;
  loading?: boolean;
}

const DEPARTMENTS: Array<{ id: TaskCategory | 'all'; label: string }> = [
  { id: 'all', label: 'كل الأقسام' },
  { id: 'account_management', label: 'الأكونت مانجمنت' },
  { id: 'media_buying', label: 'الميديا باينج' },
  { id: 'social_media', label: 'السوشيال ميديا' },
  { id: 'seo', label: 'السيو (SEO)' },
];

export const EscalationsView: React.FC<EscalationsViewProps> = ({
  clients,
  teamMembers = [],
  usersMap,
  onSelectClient,
  loading = false,
}) => {
  const { user, profile, claimRole } = useAuth();
  const role = resolveEffectiveRole(claimRole, profile?.role).role;
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isDeptHead = isDepartmentHeadUser(user, profile, claimRole);
  const isAM = isAccountManagerUser(user, profile, claimRole);
  const canAcknowledge = isAdmin || isDeptHead;

  // Filters
  const [levelFilter, setLevelFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [departmentFilter, setDepartmentFilter] = useState<TaskCategory | 'all'>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Dry-run & gated live dispatch state (Admin only)
  const [showDryRunPreview, setShowDryRunPreview] = useState<boolean>(false);
  const [dryRunExecutedAt, setDryRunExecutedAt] = useState<string | null>(null);
  const [isLiveConfirmOpen, setIsLiveConfirmOpen] = useState<boolean>(false);
  const [isDispatchingLive, setIsDispatchingLive] = useState<boolean>(false);

  // Local optimistic acknowledgements + Admin Firestore audit log acknowledgements
  const [localAcks, setLocalAcks] = useState<Record<string, { by: string; at: string }>>({});
  const [ackAuditLogs, setAckAuditLogs] = useState<AuditLogEntry[]>([]);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  // Load recent escalation_acknowledge audit logs (Admin can read auditLogs)
  useEffect(() => {
    if (!isAdmin) return;
    const q = query(
      collection(db, 'auditLogs'),
      where('action', '==', 'escalation_acknowledge'),
      orderBy('at', 'desc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: AuditLogEntry[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
        }));
        setAckAuditLogs(list);
      },
      () => {
        // Non-blocking if composite index isn't deployed yet
      }
    );
    return () => unsub();
  }, [isAdmin]);

  // Pure SLA evaluation (never mutates client/task data; excludes formal Hold & soft-deleted clients)
  const evaluation = useMemo(() => {
    return evaluateTaskEscalations(clients, {
      recipients: teamMembers,
      usersMap,
    });
  }, [clients, teamMembers, usersMap]);

  // Scope escalated items by role:
  // - Admin & Department Head: see all escalated items
  // - Account Manager: see items belonging to clients they own / manage or tasks assigned to them
  // - Employee: see only their own escalated items
  const roleScopedItems = useMemo(() => {
    if (isAdmin || isDeptHead) return evaluation.escalated;
    const myUid = user?.uid || '';
    const myName = (profile?.name || user?.displayName || '').trim().toLowerCase();

    return evaluation.escalated.filter((item) => {
      const assigneeNorm = item.assignee.trim().toLowerCase();
      const rawAssignee = (item.task.assignedTo || '').trim().toLowerCase();
      const isMine =
        (myUid && rawAssignee === myUid.toLowerCase()) ||
        (myName && (assigneeNorm === myName || rawAssignee === myName));

      if (isAM) {
        const ownsClient =
          item.client.createdBy === myUid ||
          item.client.assignedTo === myUid ||
          (myName && (item.client.ownerName || '').trim().toLowerCase() === myName) ||
          (myName && (item.client.accountManager || '').trim().toLowerCase() === myName);
        return isMine || ownsClient;
      }

      // Employee sees only their own escalated items
      return isMine;
    });
  }, [evaluation.escalated, isAdmin, isDeptHead, isAM, user?.uid, user?.displayName, profile?.name]);

  // Unique client filter options from scoped items
  const clientOptions = useMemo(() => {
    const map = new Map<string, string>();
    roleScopedItems.forEach((item) => {
      map.set(item.clientId, item.clientName);
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [roleScopedItems]);

  // Apply interactive filters
  const filteredItems = useMemo(() => {
    return roleScopedItems.filter((item) => {
      if (levelFilter !== 'all' && item.level !== levelFilter) return false;
      if (departmentFilter !== 'all' && item.department !== departmentFilter) return false;
      if (clientFilter !== 'all' && item.clientId !== clientFilter) return false;
      if (searchQuery.trim()) {
        const matched = matchesArabicQuery(searchQuery, [
          item.taskTitle,
          item.clientName,
          item.assignee,
          getDepartmentLabelAr(item.department),
          item.companyName,
        ]);
        if (!matched) return false;
      }
      return true;
    });
  }, [roleScopedItems, levelFilter, departmentFilter, clientFilter, searchQuery]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (levelFilter !== 'all') count++;
    if (departmentFilter !== 'all') count++;
    if (clientFilter !== 'all') count++;
    if (searchQuery.trim()) count++;
    return count;
  }, [levelFilter, departmentFilter, clientFilter, searchQuery]);

  const handleClearFilters = () => {
    setLevelFilter('all');
    setDepartmentFilter('all');
    setClientFilter('all');
    setSearchQuery('');
  };

  // Group filtered items by level (3 -> 2 -> 1)
  const groupedByLevel = useMemo(() => {
    return {
      level3: filteredItems.filter((i) => i.level === 3),
      level2: filteredItems.filter((i) => i.level === 2),
      level1: filteredItems.filter((i) => i.level === 1),
    };
  }, [filteredItems]);

  // Build lookup of acknowledgements per task key (`taskId`)
  const ackByTaskId = useMemo(() => {
    const map: Record<string, Array<{ by: string; at: string; note?: string }>> = {};
    for (const log of ackAuditLogs) {
      const key = log.field || '';
      if (!key) continue;
      if (!map[key]) map[key] = [];
      const ts =
        typeof log.at?.toDate === 'function'
          ? log.at.toDate().toISOString()
          : typeof log.at === 'string'
            ? log.at
            : new Date().toISOString();
      map[key].push({ by: log.actorEmail || log.actorUid, at: ts });
    }
    for (const [taskId, ack] of Object.entries(localAcks)) {
      if (!map[taskId]) map[taskId] = [];
      map[taskId].unshift(ack);
    }
    return map;
  }, [ackAuditLogs, localAcks]);

  // Admin Dry-Run Check (writes NOTHING to Firestore)
  const handleRunDryRunCheck = () => {
    setShowDryRunPreview(true);
    setDryRunExecutedAt(new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    toast.success(
      `تم تشغيل الفحص التجريبي (Dry-Run): ${evaluation.summary.totalEscalatedCount} مهمة مرشحة للتصعيد — لم يتم تعديل أو كتابة أي بيانات.`
    );
  };

  // Admin Gated Live Dispatch (requires explicit ConfirmationModal approval)
  const handleConfirmLiveDispatch = async () => {
    if (!isAdmin) return;
    setIsDispatchingLive(true);
    try {
      const legacyItems = evaluation.escalated.map((item) => ({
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
      }));
      const res = await dispatchAutomatedEscalation(legacyItems, teamMembers, {
        dryRun: false,
        levelFilter: levelFilter,
      });
      if (res.error) {
        showArabicErrorToast(res.error, { customMessage: 'تعذّر إرسال تنبيهات التصعيد' });
      } else {
        toast.success(`تم إرسال ${res.notifiedCount} تنبيه تصعيد فعلي للمستلمين المحددين.`);
        setIsLiveConfirmOpen(false);
      }
    } catch (err) {
      showArabicErrorToast(err, { customMessage: 'تعذّر إرسال تنبيهات التصعيد' });
    } finally {
      setIsDispatchingLive(false);
    }
  };

  // Acknowledge an escalated task -> writes to auditLogs (`escalation_acknowledge`)
  const handleAcknowledge = async (item: EvaluatedTaskEscalation) => {
    if (!canAcknowledge || !user) return;
    setAcknowledgingId(item.id);
    try {
      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: user.email || profile?.email || profile?.name || 'unknown',
        actorRole: role,
        action: 'escalation_acknowledge',
        clientId: item.clientId,
        clientName: item.clientName,
        field: `task:${item.taskId} | L${item.level} | ${item.taskTitle}`,
        department: getDepartmentLabelAr(item.department),
      });
      setLocalAcks((prev) => ({
        ...prev,
        [`task:${item.taskId} | L${item.level} | ${item.taskTitle}`]: {
          by: profile?.name || user.email || 'الإدارة',
          at: new Date().toISOString(),
        },
        [item.taskId]: {
          by: profile?.name || user.email || 'الإدارة',
          at: new Date().toISOString(),
        },
      }));
      toast.success(`تم توثيق استلام التصعيد للمهمة "${item.taskTitle}" في سجل المراجعة.`);
    } catch (err) {
      showArabicErrorToast(err, { customMessage: 'تعذّر تسجيل استلام التصعيد' });
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleCopySummaryReport = async () => {
    const legacyList = filteredItems.map((item) => ({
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
    }));
    const text = generateEscalationReportText(legacyList, levelFilter);
    try {
      await navigator.clipboard.writeText(text);
      toast.success('تم نسخ تقرير التصعيد بنجاح');
    } catch {
      toast.error('تعذّر النسخ إلى الحافظة');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" dir="rtl">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  const renderEscalationCard = (item: EvaluatedTaskEscalation) => {
    const fieldKey = `task:${item.taskId} | L${item.level} | ${item.taskTitle}`;
    const acks = [...(ackByTaskId[fieldKey] || []), ...(ackByTaskId[item.taskId] || [])];
    const isAcknowledged = acks.length > 0;

    const accent =
      item.level === 3
        ? {
            border: 'border-rose-300/80 dark:border-rose-800/70',
            badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
            bar: 'bg-rose-500',
          }
        : item.level === 2
          ? {
              border: 'border-orange-300/80 dark:border-orange-800/70',
              badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
              bar: 'bg-orange-500',
            }
          : {
              border: 'border-amber-300/80 dark:border-amber-800/70',
              badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
              bar: 'bg-amber-500',
            };

    return (
      <div
        key={item.id}
        className={`relative bg-[var(--surface)] rounded-2xl border ${accent.border} p-4 shadow-xs hover:shadow-md transition-all overflow-hidden`}
      >
        <div className={`absolute right-0 top-0 bottom-0 w-1.5 ${accent.bar}`} />
        <div className="pr-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Task & Client Details */}
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${accent.badge}`}>
                {item.levelLabel}
              </span>
              <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                {getDepartmentLabelAr(item.department)}
              </span>
              <span className="text-[11px] font-bold text-[var(--text-muted)]">
                جهة التصعيد: <strong className="text-[var(--text)]">{item.escalatedToRole}</strong>
              </span>
              {isAcknowledged && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                  <Check className="w-3 h-3" />
                  تم الاستلام والمتابعة
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-black text-[var(--text)]">{item.taskTitle}</h4>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-muted)]">
              <button
                type="button"
                onClick={() => onSelectClient(item.clientId)}
                className="inline-flex items-center gap-1.5 font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5" />
                <span>{item.clientName}</span>
                {item.companyName && <span className="text-[11px] opacity-75">({item.companyName})</span>}
              </button>

              <span className="inline-flex items-center gap-1 font-medium">
                <UserIcon className="w-3.5 h-3.5" />
                المسؤول: <strong className="text-[var(--text)]">{item.assignee}</strong>
              </span>

              <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                الاستحقاق: <strong className="text-[var(--text)]">{formatDateArabic(item.dueDate)}</strong>
              </span>
            </div>

            {/* Escalation History & Acknowledgements */}
            {(item.escalationHistory.length > 0 || acks.length > 0) && (
              <div className="mt-2 pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                <History className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-bold">سجل التصعيد:</span>
                {acks.slice(0, 2).map((a, idx) => (
                  <span
                    key={`ack-${idx}`}
                    className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                  >
                    استلام بواسطة {a.by} ({new Date(a.at).toLocaleDateString('ar-EG')})
                  </span>
                ))}
                {item.escalationHistory.slice(0, 2).map((h) => (
                  <span
                    key={h.id}
                    className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    {h.action === 'acknowledged' ? 'استلام' : `تصعيد L${h.level}`} — {new Date(h.at).toLocaleDateString('ar-EG')}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Right Metric + Actions (NO Reassignment Button) */}
          <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0">
            <div
              className={`px-3 py-1.5 rounded-xl font-black text-xs tabular-nums border ${accent.badge}`}
            >
              {item.daysOverdue > 0
                ? `متأخرة ${item.daysOverdue} يوم`
                : item.daysToDue === 0
                  ? 'مستحقة اليوم'
                  : `متبقي ${item.daysToDue} يوم`}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectClient(item.clientId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--surface-hover)] hover:bg-indigo-500/10 text-[var(--text)] hover:text-indigo-600 dark:hover:text-indigo-400 border border-[var(--border)] transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                عرض العميل
              </button>

              {canAcknowledge && (
                <button
                  type="button"
                  disabled={acknowledgingId === item.id}
                  onClick={() => handleAcknowledge(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                  title="تسجيل استلام ومراجعة هذا التصعيد في سجل المراجعة (بدون إعادة تعيين)"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {acknowledgingId === item.id ? 'جاري التسجيل...' : 'تأكيد الاستلام'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12" dir="rtl">
      {/* Header Banner */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[var(--text)]">
                مركز التصعيد ومراقبة SLA
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
                {isAdmin || isDeptHead
                  ? 'رصد آلي فوري لجميع المهام المتأخرة والموشكة على الاستحقاق وفق مستويات التصعيد المعتمدة (تُستثنى المهام المعلّقة رسمياً والعملاء المحذوفون).'
                  : isAM
                    ? 'عرض المهام المتصاعدة والتحذيرات المبكرة الخاصة بعملائك وفريقك.'
                    : 'عرض المهام المتصاعدة والتحذيرات المبكرة المسندة إليك فقط.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopySummaryReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--surface-hover)] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[var(--text)] border border-[var(--border)] transition-colors cursor-pointer"
            >
              نسخ التقرير النصي
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleRunDryRunCheck}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  تشغيل فحص التصعيد (تجريبي Dry-Run)
                </button>

                <button
                  type="button"
                  disabled={evaluation.summary.totalEscalatedCount === 0}
                  onClick={() => setIsLiveConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600/10 hover:bg-rose-600/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-colors disabled:opacity-50 cursor-pointer"
                  title="إرسال إشعارات التصعيد الفعلية (يتطلب تأكيداً صريحاً من الإدارة)"
                >
                  <Send className="w-3.5 h-3.5" />
                  إرسال إشعارات فعلياً
                </button>
              </>
            )}
          </div>
        </div>

        {/* Policy Notice: No Reassignment from Escalations View */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-[var(--border)] text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>
              <strong>ضابط الحوكمة:</strong> لا يُسمح بإعادة تعيين المهام من شاشة التصعيد؛ أي إعادة توزيع تتطلب خطة إعادة التوزيع المعتمدة من أحمد.
            </span>
          </div>
          {evaluation.summary.heldExcludedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-bold tabular-nums">
              <PauseCircle className="w-3.5 h-3.5" />
              تم استبعاد {evaluation.summary.heldExcludedCount} مهمة معلّقة (Hold) من حسابات التأخير
            </span>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setLevelFilter(levelFilter === 3 ? 'all' : 3)}
          className={`text-right p-4 rounded-2xl border transition-all cursor-pointer ${
            levelFilter === 3
              ? 'bg-rose-500/15 border-rose-500 ring-2 ring-rose-500/30'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-rose-400/60'
          }`}
        >
          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">المستوى 3 — تصعيد لأحمد</div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {roleScopedItems.filter((i) => i.level === 3).length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">متأخرة 7 أيام فأكثر</div>
        </button>

        <button
          type="button"
          onClick={() => setLevelFilter(levelFilter === 2 ? 'all' : 2)}
          className={`text-right p-4 rounded-2xl border transition-all cursor-pointer ${
            levelFilter === 2
              ? 'bg-orange-500/15 border-orange-500 ring-2 ring-orange-500/30'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-orange-400/60'
          }`}
        >
          <div className="text-[11px] font-bold text-orange-600 dark:text-orange-400">المستوى 2 — رئيس القسم</div>
          <div className="text-2xl font-black text-orange-600 dark:text-orange-400 mt-1 tabular-nums">
            {roleScopedItems.filter((i) => i.level === 2).length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">متأخرة 1 إلى 6 أيام</div>
        </button>

        <button
          type="button"
          onClick={() => setLevelFilter(levelFilter === 1 ? 'all' : 1)}
          className={`text-right p-4 rounded-2xl border transition-all cursor-pointer ${
            levelFilter === 1
              ? 'bg-amber-500/15 border-amber-500 ring-2 ring-amber-500/30'
              : 'bg-[var(--surface)] border-[var(--border)] hover:border-amber-400/60'
          }`}
        >
          <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">المستوى 1 — تحذير مبكر</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {roleScopedItems.filter((i) => i.level === 1).length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">تستحق خلال 3 أيام</div>
        </button>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-[var(--text-muted)]">إجمالي المتأخرات (L2+L3)</div>
          <div className="text-2xl font-black text-[var(--text)] mt-1 tabular-nums">
            {roleScopedItems.filter((i) => i.level === 2 || i.level === 3).length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">مهمة تجاوزت الموعد</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)]">
          <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">على المسار (المستوى 0)</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {evaluation.summary.onTrackCount}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            {evaluation.summary.heldExcludedCount} معلّقة (SLA متوقف)
          </div>
        </div>
      </div>

      {/* Admin Dry-Run Preview Panel (Zero Firestore writes) */}
      {isAdmin && showDryRunPreview && (
        <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border-2 border-indigo-400/60 dark:border-indigo-700/70 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Info className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-indigo-950 dark:text-indigo-200">
                  نتيجة الفحص التجريبي (Dry-Run Mode — قراءة فقط، صفر كتابة في قاعدة البيانات)
                </h3>
                <p className="text-xs text-indigo-800/80 dark:text-indigo-300/80">
                  تم التشغيل الساعة {dryRunExecutedAt} — إجمالي المهام المفحوصة: <strong className="tabular-nums">{evaluation.summary.totalOpenEvaluated}</strong> | المرشحة للتصعيد: <strong className="tabular-nums">{evaluation.summary.totalEscalatedCount}</strong> | إشعارات مقترحة: <strong className="tabular-nums">{evaluation.dryRunNotifications.length}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowDryRunPreview(false)}
              className="text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:underline self-start sm:self-center cursor-pointer"
            >
              إخفاء المعاينة
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-white/80 dark:bg-slate-900/70 rounded-xl p-3 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="text-[var(--text-muted)]">المستوى 3 (أحمد ≥7 أيام)</div>
              <div className="text-lg font-black text-rose-600 tabular-nums">{evaluation.summary.level3Count}</div>
            </div>
            <div className="bg-white/80 dark:bg-slate-900/70 rounded-xl p-3 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="text-[var(--text-muted)]">المستوى 2 (رئيس القسم 1-6 أيام)</div>
              <div className="text-lg font-black text-orange-600 tabular-nums">{evaluation.summary.level2Count}</div>
            </div>
            <div className="bg-white/80 dark:bg-slate-900/70 rounded-xl p-3 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="text-[var(--text-muted)]">المستوى 1 (تحذير ≤3 أيام)</div>
              <div className="text-lg font-black text-amber-600 tabular-nums">{evaluation.summary.level1Count}</div>
            </div>
            <div className="bg-white/80 dark:bg-slate-900/70 rounded-xl p-3 border border-indigo-200/70 dark:border-indigo-800/50">
              <div className="text-[var(--text-muted)]">مهام مستثناة (معلّقة Hold)</div>
              <div className="text-lg font-black text-slate-600 dark:text-slate-300 tabular-nums">{evaluation.summary.heldExcludedCount}</div>
            </div>
          </div>

          {evaluation.dryRunNotifications.length > 0 && (
            <div className="max-h-60 overflow-y-auto rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 bg-white dark:bg-slate-900/90 divide-y divide-[var(--border)]">
              {evaluation.dryRunNotifications.map((n, idx) => (
                <div key={`${n.taskId}-${idx}`} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--text)]">{n.title}</div>
                    <div className="text-[var(--text-muted)] mt-0.5">{n.message}</div>
                  </div>
                  <div className="shrink-0 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800">
                    المستلمون المقترحون: {n.recipientNames.length > 0 ? n.recipientNames.join('، ') : n.targetRoles.join('، ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم العميل، المهمة، أو المسؤول..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value === 'all' ? 'all' : (Number(e.target.value) as 1 | 2 | 3))}
            aria-label="تصفية حسب مستوى التصعيد"
            className="px-3 py-2 text-xs font-bold bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-[var(--text)]"
          >
            <option value="all">كل المستويات</option>
            <option value="3">المستوى 3 — أحمد (≥ 7 أيام)</option>
            <option value="2">المستوى 2 — رئيس القسم (1-6 أيام)</option>
            <option value="1">المستوى 1 — تحذير (خلال 3 أيام)</option>
          </select>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value as TaskCategory | 'all')}
            aria-label="تصفية حسب القسم"
            className="px-3 py-2 text-xs font-bold bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-[var(--text)]"
          >
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>

          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            aria-label="تصفية حسب العميل"
            className="px-3 py-2 text-xs font-bold bg-[var(--surface-hover)] border border-[var(--border)] rounded-xl text-[var(--text)] max-w-[210px]"
          >
            <option value="all">كل العملاء</option>
            {clientOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              مسح الفلاتر ({activeFilterCount})
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" />
            عرض <strong className="text-[var(--text)] tabular-nums">{filteredItems.length}</strong> من أصل{' '}
            <strong className="text-[var(--text)] tabular-nums">{roleScopedItems.length}</strong> مهمة متصاعدة
          </span>
        </div>
      </div>

      {/* Grouped Escalation Sections */}
      {filteredItems.length === 0 ? (
        <EmptyStateCard
          isFilterEmpty={activeFilterCount > 0}
          title={activeFilterCount > 0 ? 'لا توجد تصعيدات مطابقة للفلاتر' : 'لا توجد مهام متصاعدة حالياً'}
          description={
            activeFilterCount > 0
              ? 'جرّب تعديل معايير البحث أو مسح الفلاتر لعرض جميع المهام.'
              : 'جميع المهام المفتوحة وغير المعلّقة تسير ضمن اتفاقية مستوى الخدمة (SLA).'
          }
          actionLabel={activeFilterCount > 0 ? 'مسح الفلاتر' : undefined}
          onAction={activeFilterCount > 0 ? handleClearFilters : undefined}
        />
      ) : (
        <div className="space-y-6">
          {/* Level 3 Group */}
          {groupedByLevel.level3.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-rose-700 dark:text-rose-400 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4" />
                  المستوى 3 — تصعيد للإدارة العليا (أحمد) — متأخرة 7 أيام فأكثر
                  <span className="px-2 py-0.5 rounded-full text-xs bg-rose-500/15 tabular-nums">
                    {groupedByLevel.level3.length}
                  </span>
                </h2>
              </div>
              <div className="space-y-3">{groupedByLevel.level3.map(renderEscalationCard)}</div>
            </section>
          )}

          {/* Level 2 Group */}
          {groupedByLevel.level2.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-orange-700 dark:text-orange-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  المستوى 2 — تصعيد لرئيس القسم — متأخرة من 1 إلى 6 أيام
                  <span className="px-2 py-0.5 rounded-full text-xs bg-orange-500/15 tabular-nums">
                    {groupedByLevel.level2.length}
                  </span>
                </h2>
              </div>
              <div className="space-y-3">{groupedByLevel.level2.map(renderEscalationCard)}</div>
            </section>
          )}

          {/* Level 1 Group */}
          {groupedByLevel.level1.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-amber-700 dark:text-amber-400 flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  المستوى 1 — تحذير مبكر (تستحق خلال 3 أيام) — الموظف ومدير الحساب
                  <span className="px-2 py-0.5 rounded-full text-xs bg-amber-500/15 tabular-nums">
                    {groupedByLevel.level1.length}
                  </span>
                </h2>
              </div>
              <div className="space-y-3">{groupedByLevel.level1.map(renderEscalationCard)}</div>
            </section>
          )}
        </div>
      )}

      {/* Separate Admin Confirmation Gate for Live Notification Dispatch */}
      <ConfirmationModal
        isOpen={isLiveConfirmOpen}
        onClose={() => setIsLiveConfirmOpen(false)}
        onConfirm={handleConfirmLiveDispatch}
        title="تأكيد إرسال إشعارات التصعيد الفعلية"
        message={`سيتم إنشاء وإرسال إشعارات فعلية إلى قاعدة البيانات لعدد ${evaluation.summary.totalEscalatedCount} مهمة متصاعدة (${evaluation.dryRunNotifications.reduce((s, n) => s + n.recipientIds.length, 0)} تنبيه للمستلمين). لن يتم تعديل أي مهمة أو إعادة تعيينها.`}
        confirmText="نعم، إرسال الإشعارات الآن"
        cancelText="إلغاء والبقاء في الوضع التجريبي"
        variant="warning"
      />
    </div>
  );
};
