import { Client } from '../types';
import { hasValidDueDate, parseDate } from './dateUtils';
import { getEffectiveHoldReason, isClientOnHold, isTaskOnHold } from './holdUtils';
import { getDepartmentLabelAr } from './escalationUtils';
import { ENCRYPTED_PREFIX } from './credentialsCrypto';
import { stripSecretsDeep } from './exportSanitizer';

/**
 * Pure, strictly credential-free client-update drafting utilities (Phase 7).
 *
 * SECURITY GUARANTEES:
 * - `buildClientUpdateDraftInput` reads ONLY task metadata + client display name/company/contract
 *   + formal Hold status & reason.
 * - NEVER reads or emits `credentials`, `gmailEmail`, `gmailPassword`, `sallaAccounts`,
 *   `apiToken`, `socialAccounts`, `adAccessAccounts`, `wordpressSites`, `clientNumber`,
 *   or `portalToken`.
 * - NEVER auto-sends any message — callers always display the generated Arabic draft
 *   in an editable review dialog before the staff member chooses to copy it.
 */

export interface DraftTaskSummary {
  title: string;
  departmentAr: string;
  dueDate?: string;
  completedAt?: string;
  overdueDays?: number;
  reason?: string;
}

export interface ClientUpdateDraftInput {
  clientName: string;
  companyName: string;
  contract: string;
  generatedDate: string;
  holdStatus: {
    isClientOnHold: boolean;
    reason?: string;
    startDate?: string;
    expectedResumeDate?: string | null;
    heldTasks: Array<{ title: string; departmentAr: string; reason: string }>;
  };
  completedTasks: DraftTaskSummary[];
  inProgressTasks: DraftTaskSummary[];
  overdueTasks: DraftTaskSummary[];
  upcomingTasks: DraftTaskSummary[];
  summaryMetrics: {
    totalTasks: number;
    completedCount: number;
    inProgressCount: number;
    overdueCount: number;
    onHoldCount: number;
    upcomingCount: number;
    completionRate: number;
  };
}

export interface ClientUpdateDraftResult {
  draftText: string;
  source: 'gemini' | 'template_fallback';
  model?: string;
  fallbackReasonAr?: string;
}

const FORBIDDEN_CREDENTIAL_KEY_REGEX =
  /(credentials|password|passwd|pwd|api[_-]?token|secret|sallaAccounts|socialAccounts|adAccessAccounts|wordpressSites|gmailEmail|gmailPassword|gmailRecovery|portalToken|clientNumber|mainPassword|accessEmails)/i;

function sanitizeFreeTextForDraft(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';
  // Strip any accidental ciphertext tokens if ever pasted into a note
  if (text.includes(ENCRYPTED_PREFIX)) {
    text = text.replace(/enc:v1:[A-Za-z0-9+/=_-]+/g, '[محذوف]');
  }
  return text.slice(0, 220);
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeDaysToDue(dueDateStr: string, refDate: Date): number {
  const due = parseDate(dueDateStr);
  if (!due) return 0;
  const dueMid = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const refMid = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return Math.round((dueMid.getTime() - refMid.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Pure input builder for Gemini / template client-update drafting.
 * Strictly reads ONLY task data and Hold status — ZERO credential fields ever enter the output.
 */
export function buildClientUpdateDraftInput(
  client: Client,
  referenceDate: Date = new Date()
): ClientUpdateDraftInput {
  const clientHeld = isClientOnHold(client);
  const tasks = client.tasks || [];

  const completedTasks: DraftTaskSummary[] = [];
  const inProgressTasks: DraftTaskSummary[] = [];
  const overdueTasks: DraftTaskSummary[] = [];
  const upcomingTasks: DraftTaskSummary[] = [];
  const heldTasks: Array<{ title: string; departmentAr: string; reason: string }> = [];

  for (const task of tasks) {
    const departmentAr = getDepartmentLabelAr(task.category);
    const safeTitle = sanitizeFreeTextForDraft(task.title) || 'مهمة بدون عنوان';

    if (task.completed) {
      completedTasks.push({
        title: safeTitle,
        departmentAr,
        completedAt: task.completedAt ? String(task.completedAt).slice(0, 10) : undefined,
      });
      continue;
    }

    if (clientHeld || isTaskOnHold(task, client)) {
      heldTasks.push({
        title: safeTitle,
        departmentAr,
        reason: sanitizeFreeTextForDraft(getEffectiveHoldReason(task, client)) || 'بانتظار رد/اعتماد العميل',
      });
      continue;
    }

    const dueDate = hasValidDueDate(task) ? String(task.dueDate).slice(0, 10) : undefined;
    const daysToDue = dueDate ? computeDaysToDue(dueDate, referenceDate) : null;

    if (daysToDue !== null && daysToDue < 0) {
      const recordedReason = sanitizeFreeTextForDraft(task.notes);
      overdueTasks.push({
        title: safeTitle,
        departmentAr,
        dueDate,
        overdueDays: Math.abs(daysToDue),
        reason: recordedReason || undefined,
      });
    } else if (daysToDue !== null && daysToDue > 7) {
      upcomingTasks.push({
        title: safeTitle,
        departmentAr,
        dueDate,
      });
    } else {
      inProgressTasks.push({
        title: safeTitle,
        departmentAr,
        dueDate,
      });
    }
  }

  // Sort deterministically for clean output
  overdueTasks.sort((a, b) => (b.overdueDays || 0) - (a.overdueDays || 0));
  upcomingTasks.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
  inProgressTasks.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));

  const totalTasks = tasks.length;
  const completionRate =
    totalTasks > 0 ? Math.round((completedTasks.length / totalTasks) * 100) : 0;

  const rawPayload: ClientUpdateDraftInput = {
    clientName: sanitizeFreeTextForDraft(client.clientName) || 'العميل',
    companyName: sanitizeFreeTextForDraft(client.companyName) || '',
    contract: sanitizeFreeTextForDraft(client.contract) || '',
    generatedDate: toIsoDate(referenceDate),
    holdStatus: {
      isClientOnHold: clientHeld,
      reason: clientHeld ? sanitizeFreeTextForDraft(getEffectiveHoldReason(null, client)) : undefined,
      startDate: clientHeld && client.holdStartDate ? String(client.holdStartDate).slice(0, 10) : undefined,
      expectedResumeDate:
        clientHeld && client.holdExpectedResumeDate
          ? String(client.holdExpectedResumeDate).slice(0, 10)
          : null,
      heldTasks: heldTasks.slice(0, 15),
    },
    completedTasks: completedTasks.slice(0, 20),
    inProgressTasks: inProgressTasks.slice(0, 20),
    overdueTasks: overdueTasks.slice(0, 20),
    upcomingTasks: upcomingTasks.slice(0, 15),
    summaryMetrics: {
      totalTasks,
      completedCount: completedTasks.length,
      inProgressCount: inProgressTasks.length,
      overdueCount: overdueTasks.length,
      onHoldCount: heldTasks.length,
      upcomingCount: upcomingTasks.length,
      completionRate,
    },
  };

  const sanitized = stripSecretsDeep(rawPayload, 'omit');
  assertDraftInputHasNoCredentials(sanitized);
  return sanitized;
}

/**
 * Runtime self-check asserting that a draft input object contains ZERO credential keys
 * and ZERO `enc:v1:` ciphertext strings.
 */
export function assertDraftInputHasNoCredentials(
  input: unknown,
  forbiddenValues: string[] = []
): void {
  const walk = (node: unknown) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (node.includes(ENCRYPTED_PREFIX)) {
        throw new Error('SECURITY_VIOLATION: Encrypted ciphertext detected in draft input');
      }
      for (const forbidden of forbiddenValues) {
        if (forbidden && forbidden.trim().length > 0 && node.includes(forbidden)) {
          throw new Error('SECURITY_VIOLATION: Credential value detected in draft input');
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (FORBIDDEN_CREDENTIAL_KEY_REGEX.test(k)) {
          throw new Error(`SECURITY_VIOLATION: Forbidden credential key "${k}" in draft input`);
        }
        walk(v);
      }
    }
  };
  walk(input);
}

/**
 * Clean Arabic template-based fallback draft when Gemini is unavailable in preview.
 * Explicitly structured for review and editing by Admin / Account Manager before sending.
 */
export function buildFallbackArabicClientUpdateDraft(input: ClientUpdateDraftInput): string {
  assertDraftInputHasNoCredentials(input);

  const lines: string[] = [];
  lines.push(`السلام عليكم ورحمة الله وبركاته، فريق ${input.clientName} الكرام،`);
  lines.push(`نشارككم ملخص تحديث حالة الأعمال حتى تاريخ ${input.generatedDate} (نسبة الإنجاز الحالية: ${input.summaryMetrics.completionRate}%):`);
  lines.push('');

  if (input.holdStatus.isClientOnHold) {
    lines.push('⏸️ حالة الحساب الحالية: معلق مؤقتاً (Hold)');
    if (input.holdStatus.reason) {
      lines.push(`• سبب التعليق: ${input.holdStatus.reason}`);
    }
    if (input.holdStatus.expectedResumeDate) {
      lines.push(`• تاريخ الاستئناف المتوقع: ${input.holdStatus.expectedResumeDate}`);
    }
    lines.push('');
  }

  if (input.completedTasks.length > 0) {
    lines.push(`✅ الأعمال المنجزة (${input.summaryMetrics.completedCount}):`);
    input.completedTasks.slice(0, 8).forEach((t) => {
      lines.push(`• ${t.title} (${t.departmentAr})`);
    });
    if (input.summaryMetrics.completedCount > 8) {
      lines.push(`• و${input.summaryMetrics.completedCount - 8} مهام أخرى مكتملة بنجاح.`);
    }
    lines.push('');
  }

  if (input.inProgressTasks.length > 0) {
    lines.push(`🔄 الأعمال الجارية حالياً (${input.summaryMetrics.inProgressCount}):`);
    input.inProgressTasks.slice(0, 8).forEach((t) => {
      const duePart = t.dueDate ? ` — الموعد المتوقع: ${t.dueDate}` : '';
      lines.push(`• ${t.title} (${t.departmentAr})${duePart}`);
    });
    lines.push('');
  }

  if (input.overdueTasks.length > 0) {
    lines.push(`⚠️ المهام قيد المتابعة المتأخرة (${input.summaryMetrics.overdueCount}):`);
    input.overdueTasks.slice(0, 8).forEach((t) => {
      const reasonPart = t.reason ? ` — الملاحظة: ${t.reason}` : '';
      lines.push(`• ${t.title} (${t.departmentAr})${reasonPart}`);
    });
    lines.push('');
  }

  if (!input.holdStatus.isClientOnHold && input.holdStatus.heldTasks.length > 0) {
    lines.push(`⏸️ مهام معلقة بانتظار المراجعة أو الاعتماد (${input.holdStatus.heldTasks.length}):`);
    input.holdStatus.heldTasks.slice(0, 6).forEach((t) => {
      lines.push(`• ${t.title} (${t.departmentAr}) — السبب: ${t.reason}`);
    });
    lines.push('');
  }

  if (input.upcomingTasks.length > 0) {
    lines.push(`📅 الخطوات والمهام القادمة (${input.summaryMetrics.upcomingCount}):`);
    input.upcomingTasks.slice(0, 6).forEach((t) => {
      const duePart = t.dueDate ? ` (${t.dueDate})` : '';
      lines.push(`• ${t.title} — ${t.departmentAr}${duePart}`);
    });
    lines.push('');
  }

  lines.push('نرحب بأي استفسارات أو ملاحظات لديكم، ونسعد دائماً بالتعاون معكم.');
  lines.push('مع خالص التحية،');
  lines.push('فريق إدارة الحسابات');

  return lines.join('\n');
}

/**
 * Calls the server-side Gemini drafting route (`POST /api/ai/client-update-draft`).
 * Never imports `@google/genai` or reads `GEMINI_API_KEY` on the client.
 * When Gemini is not configured or unavailable in preview, transparently falls back
 * to `buildFallbackArabicClientUpdateDraft` with `source: 'template_fallback'`.
 */
export async function requestClientUpdateDraft(
  input: ClientUpdateDraftInput,
  idToken: string | null
): Promise<ClientUpdateDraftResult> {
  assertDraftInputHasNoCredentials(input);

  if (!idToken) {
    return {
      draftText: buildFallbackArabicClientUpdateDraft(input),
      source: 'template_fallback',
      fallbackReasonAr:
        'تعذر التحقق من جلسة المستخدم لاستدعاء Gemini؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.',
    };
  }

  try {
    const res = await fetch('/api/ai/client-update-draft', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ draftInput: input }),
    });

    const data = await res.json().catch(() => ({}));

    if (res.ok && typeof data?.draftText === 'string' && data.draftText.trim().length > 0) {
      return {
        draftText: data.draftText.trim(),
        source: 'gemini',
        model: typeof data.model === 'string' ? data.model : 'gemini-4-hydrogen',
      };
    }

    const reasonAr =
      typeof data?.messageAr === 'string' && data.messageAr.trim()
        ? data.messageAr.trim()
        : res.status === 503
          ? 'خدمة Gemini غير مفعّلة في هذه البيئة حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.'
          : 'تعذر الاتصال بخدمة Gemini حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.';

    return {
      draftText: buildFallbackArabicClientUpdateDraft(input),
      source: 'template_fallback',
      fallbackReasonAr: reasonAr,
    };
  } catch {
    return {
      draftText: buildFallbackArabicClientUpdateDraft(input),
      source: 'template_fallback',
      fallbackReasonAr:
        'تعذر الوصول لخادم الصياغة حالياً؛ تم تجهيز مسودة القالب الجاهز للمراجعة والتعديل.',
    };
  }
}
