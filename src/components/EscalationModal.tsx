import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  AlertTriangle,
  ShieldAlert,
  Clock,
  Send,
  Copy,
  Check,
  User as UserIcon,
  Calendar,
  ExternalLink,
  BellRing,
  Play,
} from 'lucide-react';
import { Client } from '../types';
import {
  detectEscalatedTasks,
  generateEscalationReportText,
  dispatchAutomatedEscalation,
  EscalationRecipient,
  getDepartmentLabelAr,
} from '../utils/escalationUtils';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../utils/userStatusUtils';
import { toast } from 'react-hot-toast';
import { ConfirmationModal } from './ConfirmationModal';

interface EscalationModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  recipients: EscalationRecipient[];
  onSelectClient: (clientId: string) => void;
  currentUserId?: string;
  currentUserName?: string;
}

export const EscalationModal: React.FC<EscalationModalProps> = ({
  isOpen,
  onClose,
  clients,
  recipients,
  onSelectClient,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);

  const [levelFilter, setLevelFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [copied, setCopied] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<{ count: number; tasksCount: number } | null>(null);
  const [isConfirmLiveOpen, setIsConfirmLiveOpen] = useState(false);
  const [isDispatching, setIsDispatching] = useState(false);

  const escalatedTasks = useMemo(
    () => detectEscalatedTasks(clients, { recipients }),
    [clients, recipients]
  );

  const level3 = useMemo(() => escalatedTasks.filter((t) => t.escalationLevel === 3), [escalatedTasks]);
  const level2 = useMemo(() => escalatedTasks.filter((t) => t.escalationLevel === 2), [escalatedTasks]);
  const level1 = useMemo(() => escalatedTasks.filter((t) => t.escalationLevel === 1), [escalatedTasks]);

  const filteredTasks = useMemo(() => {
    if (levelFilter === 'all') return escalatedTasks;
    return escalatedTasks.filter((t) => t.escalationLevel === levelFilter);
  }, [escalatedTasks, levelFilter]);

  if (!isOpen) return null;

  const handleCopyReport = async () => {
    const text = generateEscalationReportText(escalatedTasks, levelFilter);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('تم نسخ تقرير التصعيد بنجاح');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('تعذّر النسخ إلى الحافظة');
    }
  };

  const handleDryRunCheck = async () => {
    const res = await dispatchAutomatedEscalation(escalatedTasks, recipients, {
      dryRun: true,
      levelFilter,
    });
    setDryRunResult({
      count: res.notifiedCount,
      tasksCount: res.notificationsPlanned.length,
    });
    toast.success(
      `فحص تجريبي (Dry-Run): ${res.notificationsPlanned.length} مهمة مرشحة للتصعيد (${res.notifiedCount} إشعار مقترح) — لم يُكتب أي شيء في قاعدة البيانات.`
    );
  };

  const handleConfirmLiveDispatch = async () => {
    if (!isAdmin) return;
    setIsDispatching(true);
    try {
      const res = await dispatchAutomatedEscalation(escalatedTasks, recipients, {
        dryRun: false,
        levelFilter,
      });
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(`تم إرسال ${res.notifiedCount} إشعار تصعيد فعلي بنجاح.`);
        setIsConfirmLiveOpen(false);
      }
    } finally {
      setIsDispatching(false);
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[1050] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        dir="rtl"
        onClick={onClose}
      >
        <div
          className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between bg-rose-50/50 dark:bg-rose-950/20 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-[var(--text)]">
                  نظام التصعيد الآلي ومراقبة SLA
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  المستوى 1: تحذير (≤3 أيام) • المستوى 2: رئيس القسم (متأخرة 1–6 أيام) • المستوى 3: أحمد (≥7 أيام)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Summary Filter Strip */}
          <div className="px-6 py-3 border-b border-[var(--border)] flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLevelFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                levelFilter === 'all'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-[var(--surface-hover)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              الكل ({escalatedTasks.length})
            </button>
            <button
              type="button"
              onClick={() => setLevelFilter(3)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                levelFilter === 3
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25'
              }`}
            >
              المستوى 3 — أحمد ({level3.length})
            </button>
            <button
              type="button"
              onClick={() => setLevelFilter(2)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                levelFilter === 2
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/25'
              }`}
            >
              المستوى 2 — رئيس القسم ({level2.length})
            </button>
            <button
              type="button"
              onClick={() => setLevelFilter(1)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                levelFilter === 1
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
              }`}
            >
              المستوى 1 — تحذير ≤3 أيام ({level1.length})
            </button>
          </div>

          {dryRunResult && (
            <div className="mx-6 mt-3 px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
              <strong>نتيجة الفحص التجريبي (Dry-Run):</strong> تم رصد{' '}
              <strong className="tabular-nums">{dryRunResult.tasksCount}</strong> مهمة تستوجب التصعيد بإجمالي{' '}
              <strong className="tabular-nums">{dryRunResult.count}</strong> تنبيه مقترح (لم يُكتب أي سجل في قاعدة البيانات).
            </div>
          )}

          {/* Tasks List */}
          <div className="p-6 overflow-y-auto flex-1 space-y-3">
            {filteredTasks.length === 0 ? (
              <div className="text-center py-12 text-sm text-[var(--text-muted)]">
                لا توجد مهام متصاعدة ضمن هذا المستوى حالياً.
              </div>
            ) : (
              filteredTasks.map((task) => {
                const badgeClass =
                  task.escalationLevel === 3
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                    : task.escalationLevel === 2
                      ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';

                return (
                  <div
                    key={task.id}
                    className="p-4 rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-black border ${badgeClass}`}>
                          {task.levelLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300">
                          {getDepartmentLabelAr(task.taskCategory)}
                        </span>
                      </div>
                      <div className="text-sm font-black text-[var(--text)]">{task.taskTitle}</div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectClient(task.clientId);
                          }}
                          className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{task.clientName}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <span className="inline-flex items-center gap-1">
                          <UserIcon className="w-3.5 h-3.5" />
                          {task.assignedTo || 'غير محدد'}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5" />
                          {task.dueDate}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-3 py-1 rounded-xl text-xs font-black border tabular-nums ${badgeClass}`}>
                        {task.daysOverdue > 0
                          ? `متأخرة ${task.daysOverdue} يوم`
                          : task.daysToDue === 0
                            ? 'مستحقة اليوم'
                            : `متبقي ${task.daysToDue} يوم`}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-6 py-4 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-hover)]/50 shrink-0">
            <button
              type="button"
              onClick={handleCopyReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--surface)] hover:bg-slate-100 dark:hover:bg-slate-800 text-[var(--text)] border border-[var(--border)] cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              {copied ? 'تم النسخ' : 'نسخ التقرير النصي'}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={handleDryRunCheck}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    فحص تجريبي (Dry-Run)
                  </button>
                  <button
                    type="button"
                    disabled={filteredTasks.length === 0}
                    onClick={() => setIsConfirmLiveOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600/10 hover:bg-rose-600/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    إرسال إشعارات فعلياً
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmationModal
        isOpen={isConfirmLiveOpen}
        onClose={() => setIsConfirmLiveOpen(false)}
        onConfirm={handleConfirmLiveDispatch}
        title="تأكيد إرسال إشعارات التصعيد الفعلية"
        message={`سيتم إنشاء وإرسال تنبيهات تصعيد فعلية في قاعدة البيانات لعدد ${filteredTasks.length} مهمة. لن يتم إعادة تعيين أو تعديل أي مهمة.`}
        confirmText="نعم، إرسال الآن"
        variant="warning"
      />
    </>,
    document.body
  );
};
