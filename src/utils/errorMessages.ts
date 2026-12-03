import React from 'react';
import { toast } from 'react-hot-toast';

export type ErrorContext = 'save' | 'load' | 'delete' | 'auth' | 'credential' | 'generic';

export const ARABIC_ERRORS = {
  NETWORK: 'تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مرة أخرى',
  PERMISSION: 'ليس لديك صلاحية لتنفيذ هذا الإجراء',
  SAVE: 'تعذر الحفظ، حاول مرة أخرى',
  NOT_FOUND: 'العنصر غير موجود أو تم حذفه',
  ENCRYPTION_NOT_CONFIGURED: 'التشفير غير مفعّل بعد — تواصل مع المسؤول',
  UNENCRYPTED_PENDING: 'كلمة المرور غير مشفّرة حالياً وبانتظار الترحيل — تواصل مع المسؤول',
  SESSION_EXPIRED: 'انتهت جلسة تسجيل الدخول، يرجى تسجيل الدخول مرة أخرى',
} as const;

/**
 * Maps any error (Firestore error, fetch/HTTP status, API error code, Error instance, string)
 * to a clear, consistent Arabic user-facing message.
 * Never returns raw English error strings.
 */
export function getArabicErrorMessage(
  error: unknown,
  options?: { context?: ErrorContext; status?: number; code?: string }
): string {
  const errObj = error as { code?: string; error?: string; message?: string; status?: number } | null | undefined;
  const code = String(options?.code || errObj?.code || errObj?.error || '').toLowerCase();
  const status = options?.status ?? errObj?.status;
  const rawMsg = String(errObj?.message || (typeof error === 'string' ? error : '')).toLowerCase();

  // 1. Encryption not configured (Phase 1 fail-closed 503)
  if (
    code === 'encryption_not_configured' ||
    status === 503 ||
    rawMsg.includes('encryption_not_configured')
  ) {
    return ARABIC_ERRORS.ENCRYPTION_NOT_CONFIGURED;
  }

  // 2. Unencrypted legacy password pending migration
  if (code === 'unencrypted_migration_pending' || status === 409) {
    return ARABIC_ERRORS.UNENCRYPTED_PENDING;
  }

  // 3. Permission denied
  if (
    status === 403 ||
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    code === 'forbidden' ||
    code === 'forbidden_department' ||
    code === 'admin_only_delete' ||
    rawMsg.includes('permission-denied') ||
    rawMsg.includes('permission denied') ||
    rawMsg.includes('missing or insufficient permissions') ||
    rawMsg.includes('unauthorized')
  ) {
    return ARABIC_ERRORS.PERMISSION;
  }

  // 4. Auth / popup / session expired
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'تم إلغاء نافذة تسجيل الدخول قبل إتمام العملية';
  }
  if (code === 'auth/popup-blocked') {
    return 'تم حظر نافذة تسجيل الدخول من المتصفح، يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى';
  }
  if (
    status === 401 ||
    code === 'unauthenticated' ||
    code === 'invalid_token' ||
    code === 'not_authenticated' ||
    code === 'auth/user-token-expired'
  ) {
    return ARABIC_ERRORS.SESSION_EXPIRED;
  }

  // 5. Not found
  if (
    status === 404 ||
    code === 'not-found' ||
    code === 'client_not_found' ||
    code === 'field_not_found' ||
    rawMsg.includes('not-found') ||
    rawMsg.includes('not found') ||
    rawMsg.includes('no document to update')
  ) {
    return ARABIC_ERRORS.NOT_FOUND;
  }

  // 6. Network / offline / timeout
  if (
    status === 0 ||
    code === 'unavailable' ||
    code === 'network_error' ||
    code === 'deadline-exceeded' ||
    code === 'failed-precondition' ||
    code === 'auth/network-request-failed' ||
    rawMsg.includes('network') ||
    rawMsg.includes('failed to fetch') ||
    rawMsg.includes('offline') ||
    rawMsg.includes('timeout') ||
    rawMsg.includes('unavailable') ||
    rawMsg.includes('internet') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return ARABIC_ERRORS.NETWORK;
  }

  // 7. Save failure or context-specific fallback
  if (options?.context === 'save' || options?.context === 'delete' || options?.context === 'credential') {
    return ARABIC_ERRORS.SAVE;
  }

  return ARABIC_ERRORS.NETWORK;
}

/**
 * Displays an Arabic error toast, with an optional Retry button ('إعادة المحاولة')
 * when a retry handler is supplied.
 */
export function showArabicErrorToast(
  error: unknown,
  options?: {
    context?: ErrorContext;
    status?: number;
    code?: string;
    onRetry?: () => void;
    id?: string;
    customMessage?: string;
  }
): string {
  const message = options?.customMessage || getArabicErrorMessage(error, options);

  if (!options?.onRetry) {
    return toast.error(message, { id: options?.id, duration: 5000 });
  }

  const onRetry = options.onRetry;
  return toast.custom(
    (t) =>
      React.createElement(
        'div',
        {
          dir: 'rtl',
          className: `max-w-md w-full bg-white dark:bg-[#18181B] border border-rose-200 dark:border-rose-800/70 shadow-xl rounded-2xl p-3.5 flex items-center justify-between gap-3 transition-all ${
            t.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
          }`,
        },
        React.createElement(
          'div',
          { className: 'flex items-center gap-2.5 min-w-0' },
          React.createElement('span', { className: 'w-2 h-2 rounded-full bg-rose-500 shrink-0' }),
          React.createElement('p', { className: 'text-xs font-bold text-slate-800 dark:text-slate-100 leading-relaxed' }, message)
        ),
        React.createElement(
          'div',
          { className: 'flex items-center gap-1.5 shrink-0' },
          React.createElement(
            'button',
            {
              type: 'button',
              onClick: () => {
                toast.dismiss(t.id);
                onRetry();
              },
              className:
                'px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer',
            },
            'إعادة المحاولة'
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              onClick: () => toast.dismiss(t.id),
              className:
                'px-2 py-1.5 rounded-xl text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 text-[11px] font-bold transition-colors cursor-pointer',
            },
            'إغلاق'
          )
        )
      ),
    { id: options?.id, duration: 7000 }
  );
}
