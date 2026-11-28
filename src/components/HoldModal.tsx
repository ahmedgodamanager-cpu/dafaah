import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { PauseCircle, PlayCircle, X, Calendar, AlertCircle, ShieldCheck, Clock } from 'lucide-react';
import { getTodayStr } from '../utils/dateUtils';
import { validateHoldInput } from '../utils/holdUtils';
import { ConfirmationModal } from './ConfirmationModal';

export type HoldModalMode = 'place_hold' | 'request_hold' | 'resume_hold';

export interface HoldModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: HoldModalMode;
  targetType: 'client' | 'task';
  targetLabel: string;
  currentReason?: string;
  currentStartDate?: string;
  currentExpectedResumeDate?: string | null;
  onConfirmHold?: (payload: {
    reason: string;
    startDate: string;
    expectedResumeDate: string | null;
  }) => Promise<void> | void;
  onConfirmResume?: () => Promise<void> | void;
}

export const HoldModal: React.FC<HoldModalProps> = ({
  isOpen,
  onClose,
  mode,
  targetType,
  targetLabel,
  currentReason,
  currentStartDate,
  currentExpectedResumeDate,
  onConfirmHold,
  onConfirmResume,
}) => {
  const [reason, setReason] = useState(currentReason || '');
  const [startDate, setStartDate] = useState(currentStartDate || getTodayStr());
  const [expectedResumeDate, setExpectedResumeDate] = useState(currentExpectedResumeDate || '');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason(mode === 'resume_hold' ? currentReason || '' : '');
      setStartDate(currentStartDate || getTodayStr());
      setExpectedResumeDate(currentExpectedResumeDate || '');
      setValidationError(null);
      setIsConfirmOpen(false);
    }
  }, [isOpen, mode, currentReason, currentStartDate, currentExpectedResumeDate]);

  if (!isOpen) return null;

  const targetAr = targetType === 'client' ? 'العميل' : 'المهمة';

  const handlePrimarySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== 'resume_hold') {
      const check = validateHoldInput({
        reason,
        startDate,
        expectedResumeDate: expectedResumeDate || null,
      });
      if (!check.valid) {
        setValidationError(check.error || 'يرجى استكمال البيانات المطلوبة');
        return;
      }
    }
    setValidationError(null);
    setIsConfirmOpen(true);
  };

  const handleFinalConfirm = async () => {
    setIsSubmitting(true);
    try {
      if (mode === 'resume_hold') {
        await onConfirmResume?.();
      } else {
        const check = validateHoldInput({
          reason,
          startDate,
          expectedResumeDate: expectedResumeDate || null,
        });
        if (!check.valid) {
          setValidationError(check.error || 'بيانات غير صالحة');
          setIsConfirmOpen(false);
          return;
        }
        await onConfirmHold?.({
          reason: check.normalizedReason,
          startDate: check.normalizedStartDate,
          expectedResumeDate: check.normalizedExpectedResumeDate,
        });
      }
      setIsConfirmOpen(false);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const titleText =
    mode === 'resume_hold'
      ? `استئناف ${targetAr} من حالة التعليق`
      : mode === 'request_hold'
        ? `طلب تعليق ${targetAr} (بانتظار الاعتماد)`
        : `تعليق ${targetAr} رسمياً (Hold)`;

  const confirmTitle =
    mode === 'resume_hold'
      ? `تأكيد استئناف ${targetAr}`
      : mode === 'request_hold'
        ? 'تأكيد إرسال طلب التعليق'
        : `تأكيد وضع ${targetAr} في حالة تعليق (Hold)`;

  const confirmDesc =
    mode === 'resume_hold'
      ? `سيتم إنهاء حالة التعليق لـ "${targetLabel}"، وإعادة تشغيل عدّاد SLA تلقائياً مع ترحيل المواعيد وفق أيام التوقف، وتوثيق الإجراء في سجل المراجعة.`
      : mode === 'request_hold'
        ? `سيتم إرسال طلب تعليق لـ "${targetLabel}" بالسبب المذكور لمراجعته واعتماده من مدير الحساب أو الإدارة. لن يتغير وضع SLA حتى يتم الاعتماد.`
        : `سيتم وضع "${targetLabel}" في حالة تعليق رسمي (Hold) وإيقاف عدّاد SLA والتصعيد مؤقتاً، مع تسجيل الإجراء في سجل المراجعة.`;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[1050] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        dir="rtl"
        onClick={onClose}
      >
        <div
          className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  mode === 'resume_hold'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}
              >
                {mode === 'resume_hold' ? (
                  <PlayCircle className="w-5 h-5" />
                ) : (
                  <PauseCircle className="w-5 h-5" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-black text-[var(--text)]">{titleText}</h3>
                <p className="text-xs text-[var(--text-muted)] truncate max-w-[300px]">{targetLabel}</p>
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

          <form onSubmit={handlePrimarySubmit} className="p-5 space-y-4">
            {/* SLA Pause Rule Notice */}
            <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">قاعدة إيقاف SLA أثناء التعليق (Hold):</div>
                <p className="leading-relaxed opacity-90">
                  {mode === 'resume_hold'
                    ? 'عند الاستئناف، يُعاد تفعيل عدّاد SLA تلقائياً ويتم ترحيل المواعيد بمقدار أيام العمل المتوقفة وتوثيق الاستئناف في سجل المراجعة.'
                    : mode === 'request_hold'
                      ? 'طلب التعليق يُرسل لمدير الحساب أو الإدارة للاعتماد. بعد الاعتماد يتوقف عدّاد SLA ولا تُحتسب المهمة ضمن المتأخرات طوال فترة التعليق.'
                      : 'أثناء التعليق الرسمي، يتوقف عدّاد SLA والتصعيد تماماً ولا تُحتسب الأيام المعلّقة كـ تأخير، ويظهر وسم «معلق» مع السبب في جميع الشاشات.'}
                </p>
              </div>
            </div>

            {mode === 'resume_hold' ? (
              <div className="space-y-2 text-xs bg-[var(--surface-hover)] p-3.5 rounded-xl border border-[var(--border)]">
                <div>
                  <span className="text-[var(--text-muted)]">سبب التعليق الحالي: </span>
                  <strong className="text-[var(--text)]">{currentReason || 'غير محدد'}</strong>
                </div>
                {currentStartDate && (
                  <div className="tabular-nums">
                    <span className="text-[var(--text-muted)]">تاريخ بداية التعليق: </span>
                    <strong className="text-[var(--text)]">{currentStartDate}</strong>
                  </div>
                )}
                {currentExpectedResumeDate && (
                  <div className="tabular-nums">
                    <span className="text-[var(--text-muted)]">الاستئناف المتوقع: </span>
                    <strong className="text-[var(--text)]">{currentExpectedResumeDate}</strong>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-[var(--text)] mb-1.5">
                    سبب التعليق <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="مثال: بانتظار اعتماد العميل للخطة والمواد الإبداعية، أو إيقاف موسمي بطلب العميل..."
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-[var(--border)] rounded-xl text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[var(--text)] mb-1.5 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      تاريخ بداية التعليق
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-[var(--border)] rounded-xl text-[var(--text)] tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[var(--text)] mb-1.5 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      تاريخ الاستئناف المتوقع (اختياري)
                    </label>
                    <input
                      type="date"
                      value={expectedResumeDate}
                      onChange={(e) => setExpectedResumeDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-[var(--border)] rounded-xl text-[var(--text)] tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              </>
            )}

            {validationError && (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{validationError}</span>
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white shadow-sm transition-colors cursor-pointer ${
                  mode === 'resume_hold'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                {mode === 'resume_hold'
                  ? 'متابعة الاستئناف'
                  : mode === 'request_hold'
                    ? 'إرسال طلب التعليق'
                    : 'تطبيق التعليق (Hold)'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ConfirmationModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleFinalConfirm}
        title={confirmTitle}
        message={confirmDesc}
        confirmText={
          mode === 'resume_hold'
            ? 'نعم، استئناف الآن'
            : mode === 'request_hold'
              ? 'نعم، إرسال الطلب'
              : 'نعم، تفعيل التعليق'
        }
        variant={mode === 'resume_hold' ? 'info' : 'warning'}
      />
    </>,
    document.body
  );
};
