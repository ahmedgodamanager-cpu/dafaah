import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Client } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  buildClientUpdateDraftInput,
  requestClientUpdateDraft,
} from '../utils/clientUpdateDraft';
import { writeAuditLog } from '../utils/auditLog';
import { resolveEffectiveRole } from '../utils/userStatusUtils';
import toast from 'react-hot-toast';
import {
  Sparkles,
  X,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  FileText,
} from 'lucide-react';

interface ClientUpdateDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client;
}

/**
 * Editable Arabic Client-Update Drafting Modal (Phase 7).
 *
 * - Restricted to Admin and Account Manager (enforced in caller and server endpoint).
 * - Uses ONLY task data & Hold status via `buildClientUpdateDraftInput` (zero credentials).
 * - NEVER auto-sends any message to the client; staff always review/edit and copy manually.
 * - Logs draft creation (`action: 'client_update_draft'`) in `auditLogs` without credentials.
 */
export const ClientUpdateDraftModal: React.FC<ClientUpdateDraftModalProps> = ({
  isOpen,
  onClose,
  client,
}) => {
  const { user, profile, claimRole } = useAuth();
  const [draftText, setDraftText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [source, setSource] = useState<'gemini' | 'template_fallback' | null>(null);
  const [modelName, setModelName] = useState<string | undefined>(undefined);
  const [fallbackReasonAr, setFallbackReasonAr] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  const draftInput = useMemo(() => buildClientUpdateDraftInput(client), [client]);

  const generateDraft = useCallback(async () => {
    setIsLoading(true);
    setCopied(false);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const result = await requestClientUpdateDraft(draftInput, idToken);
      setDraftText(result.draftText);
      setSource(result.source);
      setModelName(result.model);
      setFallbackReasonAr(result.fallbackReasonAr);

      // Audit draft creation (metadata only — zero credentials, zero message body)
      const effectiveRole = resolveEffectiveRole(claimRole, profile?.role).role;
      await writeAuditLog({
        actorUid: user?.uid || 'unknown',
        actorEmail: user?.email || profile?.email || '',
        actorRole: effectiveRole,
        action: 'client_update_draft',
        clientId: client.id,
        clientName: client.clientName,
        field: `source:${result.source};tasks:${draftInput.summaryMetrics.totalTasks};overdue:${draftInput.summaryMetrics.overdueCount}`,
        department: 'أكونت مانجمنت',
      });
    } finally {
      setIsLoading(false);
    }
  }, [client.id, client.clientName, draftInput, user, profile, claimRole]);

  useEffect(() => {
    if (isOpen) {
      void generateDraft();
    }
  }, [isOpen, generateDraft]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    if (!draftText.trim()) return;
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      toast.success('تم نسخ مسودة التحديث بنجاح.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('تعذر النسخ التلقائي؛ يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-update-draft-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#27272A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="client-update-draft-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate"
              >
                صياغة تحديث للعميل — {client.clientName}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                راجع وعدّل النص بحرية قبل نسخه وإرساله يدوياً للعميل (لا يتم الإرسال تلقائياً)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Security & Task-Only Context Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-200">
            <div className="flex items-center gap-1.5 font-bold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>مبني على بيانات المهام وحالة التعليق فقط — بدون أي بيانات دخول أو كلمات مرور</span>
            </div>
            <div className="font-mono text-[10px] opacity-90">
              مكتمل: {draftInput.summaryMetrics.completedCount} | جاري:{' '}
              {draftInput.summaryMetrics.inProgressCount} | متأخر:{' '}
              {draftInput.summaryMetrics.overdueCount} | معلق:{' '}
              {draftInput.summaryMetrics.onHoldCount}
            </div>
          </div>

          {/* Transparent Source Banner */}
          {source === 'gemini' && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-500/30 text-xs font-bold text-violet-700 dark:text-violet-300">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>تمت الصياغة عبر Gemini ({modelName || 'gemini-4-hydrogen'})</span>
            </div>
          )}

          {source === 'template_fallback' && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">مسودة القالب الجاهز (احتياطي — بدون اتصال Gemini)</div>
                {fallbackReasonAr && <div className="text-[11px] opacity-90">{fallbackReasonAr}</div>}
              </div>
            </div>
          )}

          {/* Editable Draft Textarea */}
          <div className="space-y-1.5">
            <label
              htmlFor="client-update-draft-textarea"
              className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-indigo-500" />
              <span>نص المسودة (قابل للتعديل والمراجعة قبل النسخ)</span>
            </label>
            {isLoading ? (
              <div className="h-64 rounded-xl border border-slate-200 dark:border-[#27272A] bg-slate-50 dark:bg-[#09090B] flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                <div className="animate-spin rounded-full h-6 w-6 border-2 border-indigo-500 border-t-transparent" />
                <span>جاري صياغة مسودة التحديث من بيانات المهام...</span>
              </div>
            ) : (
              <textarea
                id="client-update-draft-textarea"
                dir="rtl"
                rows={12}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#27272A] bg-slate-50 dark:bg-[#09090B] p-3.5 text-xs sm:text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 resize-y"
              />
            )}
          </div>
        </div>

        {/* Footer Actions (Copy / Regenerate / Close — NEVER auto-send) */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#27272A] bg-slate-50/70 dark:bg-[#09090B]/60 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void generateDraft()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>إعادة الصياغة</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              إغلاق
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={isLoading || !draftText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'تم النسخ!' : 'نسخ المسودة'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
