import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Layers, X, Calendar, CheckCircle2, Sparkles, User as UserIcon } from 'lucide-react';
import {
  TASK_TEMPLATES,
  TaskTemplateId,
  generateTasksFromTemplate,
  getPriorityLabelAr,
} from '../data/taskTemplates';
import { TaskItem } from '../types';
import { getDepartmentLabelAr } from '../utils/escalationUtils';
import { formatDateArabic, getTodayStr } from '../utils/dateUtils';
import { ConfirmationModal } from './ConfirmationModal';

export interface TaskTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientName: string;
  defaultStartDate?: string;
  existingTaskCount?: number;
  defaultAssignee?: string;
  onApplyTemplate: (tasks: TaskItem[], templateNameAr: string) => Promise<void> | void;
}

export const TaskTemplateModal: React.FC<TaskTemplateModalProps> = ({
  isOpen,
  onClose,
  clientName,
  defaultStartDate,
  existingTaskCount = 0,
  defaultAssignee = '',
  onApplyTemplate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<TaskTemplateId>('media_social');
  const [startDate, setStartDate] = useState<string>(defaultStartDate || getTodayStr());
  const [assignee, setAssignee] = useState<string>(defaultAssignee);
  const [isConfirmOpen, setIsConfirmOpen] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setStartDate(defaultStartDate || getTodayStr());
      setAssignee(defaultAssignee);
      setIsConfirmOpen(false);
    }
  }, [isOpen, defaultStartDate, defaultAssignee]);

  const selectedTemplate = useMemo(
    () => TASK_TEMPLATES.find((t) => t.id === selectedTemplateId) || TASK_TEMPLATES[0],
    [selectedTemplateId]
  );

  const previewTasks = useMemo(() => {
    return generateTasksFromTemplate(selectedTemplate.id, startDate, {
      assignee: assignee || undefined,
      existingTaskCount,
      idPrefix: `preview_${selectedTemplate.id}`,
    });
  }, [selectedTemplate.id, startDate, assignee, existingTaskCount]);

  if (!isOpen) return null;

  const handleConfirmApply = async () => {
    setIsApplying(true);
    try {
      const freshTasks = generateTasksFromTemplate(selectedTemplate.id, startDate, {
        assignee: assignee || undefined,
        existingTaskCount,
      });
      await onApplyTemplate(freshTasks, selectedTemplate.nameAr);
      setIsConfirmOpen(false);
      onClose();
    } finally {
      setIsApplying(false);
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
          className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[var(--text)]">تطبيق قالب مهام قياسي</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  العميل: <strong className="text-[var(--text)]">{clientName}</strong> — اختر الباقة وعاين المهام المولّدة قبل الاعتماد.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 overflow-y-auto space-y-5 flex-1">
            {/* Template Selector Cards */}
            <div>
              <label className="block text-xs font-bold text-[var(--text)] mb-2">
                1. اختر قالب الباقة:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {TASK_TEMPLATES.map((tpl) => {
                  const isSelected = tpl.id === selectedTemplate.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`text-right p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-500/10 border-indigo-500 ring-2 ring-indigo-500/25'
                          : 'bg-[var(--surface-hover)] border-[var(--border)] hover:border-indigo-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-[var(--text)]">{tpl.nameAr}</span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0">
                          {tpl.tasks.length} مهام
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                        {tpl.descriptionAr}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Start Date & Default Assignee */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[var(--surface-hover)] p-3.5 rounded-xl border border-[var(--border)]">
              <div>
                <label className="block text-xs font-bold text-[var(--text)] mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                  تاريخ بداية العقد / الحساب
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-[var(--border)] rounded-xl text-[var(--text)] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[var(--text)] mb-1 flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5 text-indigo-500" />
                  المسؤول الافتراضي (اختياري)
                </label>
                <input
                  type="text"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  placeholder="اتركه فارغاً لاستخدام مدير الحساب"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-[var(--border)] rounded-xl text-[var(--text)]"
                />
              </div>
            </div>

            {/* Live Preview List */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-[var(--text)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  2. معاينة المهام التي سيتم إنشاؤها ({previewTasks.length} مهمة — لم يتم الحفظ بعد):
                </label>
              </div>

              <div className="rounded-xl border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]">
                {previewTasks.map((task, index) => {
                  const tplItem = selectedTemplate.tasks[index];
                  const priorityColor =
                    task.priority === 'high'
                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20'
                      : task.priority === 'medium'
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20'
                        : 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20';

                  return (
                    <div
                      key={task.id}
                      className="p-3 bg-[var(--surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold text-[var(--text-muted)]">
                            #{index + 1}
                          </span>
                          <span className="font-bold text-[var(--text)]">{task.title}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold">
                            {getDepartmentLabelAr(task.category)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border font-bold ${priorityColor}`}>
                            {getPriorityLabelAr(task.priority)}
                          </span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            +{tplItem?.dayOffset ?? 0} يوم عمل من البداية
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-left tabular-nums text-[11px] font-bold text-[var(--text)] bg-[var(--surface-hover)] px-2.5 py-1 rounded-lg border border-[var(--border)]">
                        الاستحقاق: {formatDateArabic(task.dueDate)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center justify-between gap-3 shrink-0 bg-[var(--surface-hover)]/50">
            <span className="text-[11px] text-[var(--text-muted)]">
              يُحسب الاستحقاق تلقائياً بأيام العمل (باستثناء الجمعة والسبت).
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => setIsConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                تأكيد وإضافة {previewTasks.length} مهام
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmationModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleConfirmApply}
        title="تأكيد تطبيق قالب المهام"
        message={`سيتم إضافة ${previewTasks.length} مهام من "${selectedTemplate.nameAr}" إلى العميل "${clientName}" بدءاً من تاريخ ${startDate}.`}
        confirmText="نعم، إضافة المهام"
        variant="info"
      />
    </>,
    document.body
  );
};
