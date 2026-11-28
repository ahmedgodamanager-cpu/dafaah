import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X, Info, CheckCircle2, Loader2 } from 'lucide-react';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info' | 'primary' | 'success';
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'تأكيد',
  cancelText = 'إلغاء',
  variant = 'danger',
}) => {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const [submitting, setSubmitting] = useState(false);

  // Safe default: focus Cancel button when opened, and close on Escape key
  useEffect(() => {
    if (!isOpen) {
      setSubmitting(false);
      return;
    }
    const timer = setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose, submitting]);

  if (!isOpen) return null;

  const variantConfig = {
    danger: {
      iconBg: 'bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400',
      confirmBg: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20',
      Icon: AlertTriangle,
    },
    warning: {
      iconBg: 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400',
      confirmBg: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20',
      Icon: AlertTriangle,
    },
    info: {
      iconBg: 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400',
      confirmBg: 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20',
      Icon: Info,
    },
    primary: {
      iconBg: 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400',
      confirmBg: 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20',
      Icon: Info,
    },
    success: {
      iconBg: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400',
      confirmBg: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20',
      Icon: CheckCircle2,
    },
  };

  const { iconBg, confirmBg, Icon } = variantConfig[variant] || variantConfig.danger;

  const handleConfirmClick = async () => {
    if (submitting) return;
    try {
      setSubmitting(true);
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-150"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="bg-[var(--surface)] w-full max-w-md rounded-2xl shadow-2xl border border-[var(--border)] overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div className={`p-3 rounded-2xl shrink-0 ${iconBg}`}>
              <Icon className="w-6 h-6" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="confirm-modal-title"
                  className="text-base font-bold text-[var(--text)] leading-snug"
                >
                  {title}
                </h3>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] rounded-xl transition-colors cursor-pointer disabled:opacity-40"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[var(--text-muted)] mt-2.5 leading-relaxed whitespace-pre-line">
                {message}
              </p>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              ref={cancelBtnRef}
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-bold text-[var(--text)] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[var(--border)] rounded-xl transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            >
              {cancelText}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmClick}
              className={`px-4 py-2.5 text-sm font-bold rounded-xl shadow-sm transition-all cursor-pointer inline-flex items-center gap-2 disabled:opacity-60 ${confirmBg}`}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{confirmText}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export default ConfirmationModal;
