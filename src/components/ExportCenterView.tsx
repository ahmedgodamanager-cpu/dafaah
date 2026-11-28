import React, { useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { toast } from 'react-hot-toast';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  DatabaseBackup,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderUp,
  Info,
  Lock,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { auth, db } from '../firebase';
import { AuditLogEntry, Client } from '../types';
import { useAuth } from '../context/AuthContext';
import { getRoleLabelAr, isAdminUser } from '../utils/userStatusUtils';
import { getUserDepartments } from '../utils/credentialsCrypto';
import { writeAuditLog } from '../utils/auditLog';
import {
  buildAuditLogsCsv,
  buildClientsCsv,
  buildExportJsonPayload,
  buildTasksCsv,
  ExportDatasetScope,
  filterClientsForExport,
  filterTasksForExport,
  triggerTextFileDownload,
} from '../utils/exportSanitizer';
import { BackupProgress, buildFullBackup, downloadJsonFile } from '../utils/backup';
import {
  buildDryRunRestorePlan,
  DryRunRestorePlan,
  SnapshotValidationResult,
  validateBackupSnapshot,
} from '../utils/restoreBackup';
import { getArabicErrorMessage } from '../utils/errorMessages';
import {
  filterClientsByDepartmentScope,
  isDepartmentScopedUser,
} from '../utils/departmentScope';

interface ExportCenterViewProps {
  /** Active + archived (non-deleted) clients. */
  clients: Client[];
  /** All clients including soft-deleted ones (used only when Admin enables includeDeleted). */
  allClients?: Client[];
}

type ExportTab = 'export' | 'backup' | 'restore';

export const ExportCenterView: React.FC<ExportCenterViewProps> = ({
  clients,
  allClients,
}) => {
  const { user, profile, claimRole, effectiveRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const [activeTab, setActiveTab] = useState<ExportTab>('export');

  // ───────── Tab 1: Credential-Free Export State ─────────
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const sourceClients = useMemo(() => {
    const raw = allClients && allClients.length > 0 ? allClients : clients;
    if (isDepartmentScopedUser(profile)) {
      return filterClientsByDepartmentScope(raw, profile);
    }
    return raw;
  }, [allClients, clients, profile]);

  const userDepts = useMemo(
    () => getUserDepartments(effectiveRole, profile?.departments),
    [effectiveRole, profile?.departments]
  );

  const scopeOptions = useMemo(
    () => ({
      role: effectiveRole,
      userUid: user?.uid,
      userName: profile?.name || user?.displayName || '',
      userEmail: user?.email || '',
      userDepartments: profile?.departments,
      includeDeleted: isAdmin ? includeDeleted : false,
    }),
    [effectiveRole, user, profile, isAdmin, includeDeleted]
  );

  const scopedClientsPreview = useMemo(
    () => filterClientsForExport(sourceClients, scopeOptions),
    [sourceClients, scopeOptions]
  );

  const scopedTasksPreview = useMemo(
    () => filterTasksForExport(sourceClients, scopeOptions),
    [sourceClients, scopeOptions]
  );

  const softDeletedCount = useMemo(
    () => sourceClients.filter((c) => c.isDeleted === true).length,
    [sourceClients]
  );

  const fetchAuditLogsForAdmin = async (): Promise<AuditLogEntry[]> => {
    const q = query(collection(db, 'auditLogs'), orderBy('at', 'desc'), limit(1000));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
  };

  const handleRunExport = async (
    scope: ExportDatasetScope,
    format: 'csv' | 'json'
  ) => {
    if (scope === 'auditLogs' && !isAdmin) {
      toast.error('تصدير سجل التدقيق متاح لمدير النظام (Admin) فقط');
      return;
    }

    const busyKey = `${scope}_${format}`;
    setExportingKey(busyKey);
    try {
      const today = new Date().toISOString().split('T')[0];
      let auditLogsData: AuditLogEntry[] = [];
      if (scope === 'auditLogs') {
        auditLogsData = await fetchAuditLogsForAdmin();
      }

      let count = 0;
      const scopeNameAr =
        scope === 'clients'
          ? 'العملاء'
          : scope === 'tasks'
            ? 'المهام'
            : 'سجل التدقيق';

      if (format === 'csv') {
        if (scope === 'clients') {
          const res = buildClientsCsv(sourceClients, scopeOptions);
          count = res.count;
          triggerTextFileDownload(
            res.csv,
            `crm_clients_sanitized_${today}.csv`,
            'text/csv;charset=utf-8;'
          );
        } else if (scope === 'tasks') {
          const res = buildTasksCsv(sourceClients, scopeOptions);
          count = res.count;
          triggerTextFileDownload(
            res.csv,
            `crm_tasks_sanitized_${today}.csv`,
            'text/csv;charset=utf-8;'
          );
        } else {
          const res = buildAuditLogsCsv(auditLogsData, effectiveRole);
          count = res.count;
          triggerTextFileDownload(
            res.csv,
            `crm_audit_logs_${today}.csv`,
            'text/csv;charset=utf-8;'
          );
        }
      } else {
        const res = buildExportJsonPayload({
          scope,
          clients: sourceClients,
          auditLogs: auditLogsData,
          options: scopeOptions,
        });
        count = res.count;
        triggerTextFileDownload(
          res.json,
          `crm_${scope}_sanitized_${today}.json`,
          'application/json;charset=utf-8'
        );
      }

      // Log export metadata only (format, scope, includeDeleted, record count) — NEVER contents
      if (user?.uid) {
        await writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action: 'export',
          clientId: 'system',
          clientName: `تصدير ${scopeNameAr} (${format.toUpperCase()})`,
          field: `format:${format};scope:${scope};includeDeleted:${Boolean(isAdmin && includeDeleted)};count:${count}`,
          department: isAdmin ? 'admin' : userDepts.join(',') || 'عام',
        });
      }

      toast.success(`تم تصدير ${count} سجل من ${scopeNameAr} بصيغة ${format.toUpperCase()} (خالٍ من كلمات المرور)`);
    } catch (err) {
      toast.error(getArabicErrorMessage(err));
    } finally {
      setExportingKey(null);
    }
  };

  // ───────── Tab 2: Free Backup State (Admin-only) ─────────
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(null);
  const [lastBackupSummary, setLastBackupSummary] = useState<{
    fileName: string;
    totalDocuments: number;
    counts: Record<string, number>;
    exportedAt: string;
  } | null>(null);

  const handleBackupNow = async () => {
    if (!isAdmin) {
      toast.error('النسخ الاحتياطي متاح لمدير النظام (Admin) فقط');
      return;
    }
    setBackupRunning(true);
    setBackupProgress({ done: 0, total: 1, stage: 'جاري تهيئة النسخة الاحتياطية...' });
    try {
      const snapshot = await buildFullBackup(
        user?.email || profile?.name || 'admin',
        (prog) => setBackupProgress(prog),
        user?.uid
          ? { uid: user.uid, email: user.email || '', role: effectiveRole }
          : undefined
      );
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `account-crm-sanitized-snapshot-${stamp}.json`;
      downloadJsonFile(snapshot, fileName);
      setLastBackupSummary({
        fileName,
        totalDocuments: snapshot.manifest.totalDocuments,
        counts: snapshot.manifest.counts,
        exportedAt: snapshot.manifest.exportedAt,
      });
      toast.success(`تم تنزيل النسخة الاحتياطية المنقاة بنجاح (${snapshot.manifest.totalDocuments} مستند)`);
    } catch (err) {
      toast.error(getArabicErrorMessage(err));
    } finally {
      setBackupRunning(false);
      setBackupProgress(null);
    }
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      toast.success('تم نسخ الأمر بنجاح');
    } catch {
      toast.error('تعذر النسخ التلقائي، يمكنك النسخ يدوياً');
    }
  };

  // ───────── Tab 3: Restore Dry-Run Validator State (Admin-only) ─────────
  const [restoreJsonInput, setRestoreJsonInput] = useState('');
  const [loadedFileNames, setLoadedFileNames] = useState<string[]>([]);
  const [loadedBundle, setLoadedBundle] = useState<Record<string, unknown> | null>(null);
  const [validationResult, setValidationResult] = useState<SnapshotValidationResult | null>(null);
  const [dryRunPlan, setDryRunPlan] = useState<DryRunRestorePlan | null>(null);
  const [serverDryRunLoading, setServerDryRunLoading] = useState(false);
  const [serverDryRunNote, setServerDryRunNote] = useState<string | null>(null);

  const handleSnapshotFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    try {
      if (files.length === 1) {
        const text = await files[0].text();
        setRestoreJsonInput(text);
        setLoadedFileNames([files[0].name]);
        setLoadedBundle(null);
        runLocalDryRun(text);
      } else {
        const bundle: Record<string, unknown> = {};
        const names: string[] = [];
        for (const f of files) {
          if (f.name.toLowerCase() === 'manifest.txt') continue;
          names.push(f.name);
          bundle[f.name] = await f.text();
        }
        setLoadedFileNames(names);
        setLoadedBundle(bundle);
        setRestoreJsonInput('');
        runLocalDryRun(bundle);
      }
    } catch (err) {
      toast.error(getArabicErrorMessage(err));
    } finally {
      e.target.value = '';
    }
  };

  const runLocalDryRun = (inputOverride?: unknown) => {
    const target = inputOverride !== undefined ? inputOverride : loadedBundle ?? restoreJsonInput;
    const validation = validateBackupSnapshot(target);
    setValidationResult(validation);
    setServerDryRunNote(null);

    if (validation.valid) {
      const plan = buildDryRunRestorePlan(validation, null);
      setDryRunPlan(plan);
      toast.success(`اللقطة صالحة (${validation.totalDocuments} مستند) — تم تجهيز خطة المحاكاة`);
    } else {
      setDryRunPlan(null);
      toast.error('تم رفض اللقطة لوجود أخطاء في البنية');
    }
  };

  const handleServerDryRun = async () => {
    if (!isAdmin) return;
    const target = loadedBundle ?? restoreJsonInput;
    if (!target || (typeof target === 'string' && !target.trim())) {
      toast.error('يرجى رفع ملفات اللقطة أو لصق محتوى JSON أولاً');
      return;
    }

    setServerDryRunLoading(true);
    setServerDryRunNote(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error('يرجى تسجيل الدخول أولاً');
        return;
      }
      const res = await fetch('/api/admin/restore-backup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          snapshot: target,
          dryRun: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.error === 'invalid_backup_snapshot' && Array.isArray(data?.errors)) {
          setValidationResult({
            valid: false,
            format: data.format || 'unknown',
            sanitizedBrowserSnapshot: false,
            errors: data.errors,
            warnings: data.warnings || [],
            totalDocuments: 0,
            collections: [],
            missingCollections: [],
            extraCollections: [],
            documentsByCollection: {},
          });
          setDryRunPlan(null);
          toast.error('رفض الخادم اللقطة بسبب أخطاء في البنية');
          return;
        }
        setServerDryRunNote(
          data?.message ||
            'تعذر التحقق عبر الخادم (قد يتطلب صلاحيات IAM غير متاحة على Starter Tier) — تم الإبقاء على نتيجة الفحص المحلي.'
        );
        return;
      }

      if (data?.plan) {
        setDryRunPlan(data.plan);
        setServerDryRunNote(
          'تم التحقق بنجاح عبر نقطة النهاية POST /api/admin/restore-backup بوضع Dry-Run (لم يتم تعديل أي بيانات حية).'
        );
        toast.success('نجحت المحاكاة عبر الخادم (Dry-Run)');
      }
    } catch (err) {
      setServerDryRunNote(getArabicErrorMessage(err));
    } finally {
      setServerDryRunLoading(false);
    }
  };

  const clearRestoreState = () => {
    setRestoreJsonInput('');
    setLoadedFileNames([]);
    setLoadedBundle(null);
    setValidationResult(null);
    setDryRunPlan(null);
    setServerDryRunNote(null);
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 border border-indigo-500/20">
              <DatabaseBackup className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                مركز التصدير والنسخ الاحتياطي
              </h1>
              <p className="text-sm text-[var(--text-muted)] mt-1">
                تصدير بيانات خالٍ تماماً من كلمات المرور (CSV / JSON)، نسخ احتياطي مجاني، وأداة محاكاة الاستعادة (Dry-Run).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              <ShieldCheck className="w-4 h-4" />
              تصدير خالٍ من كلمات المرور 100%
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[var(--border)]">
              <Shield className="w-3.5 h-3.5 text-indigo-500" />
              الدور: {getRoleLabelAr(effectiveRole)}
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
              activeTab === 'export'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800'
            }`}
          >
            <Download className="w-4 h-4" />
            تصدير البيانات (CSV / JSON)
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('backup')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  activeTab === 'backup'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800'
                }`}
              >
                <DatabaseBackup className="w-4 h-4" />
                النسخ الاحتياطي المجاني (Admin)
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('restore')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  activeTab === 'restore'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800'
                }`}
              >
                <RefreshCw className="w-4 h-4" />
                أداة الاستعادة والتحقق (Dry-Run)
              </button>
            </>
          )}
        </div>
      </div>

      {/* ═══════════════════ TAB 1: CREDENTIAL-FREE EXPORT CENTER ═══════════════════ */}
      {activeTab === 'export' && (
        <div className="space-y-5">
          {/* Zero-Secret Guarantee & Role Scope Banner */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm leading-6">
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  ضمان مطلق: لا يتم تصدير أي كلمة مرور نهائياً
                </p>
                <p className="text-emerald-800/85 dark:text-emerald-300/85 mt-0.5">
                  تمر جميع ملفات CSV و JSON عبر معقّم مشترك يمنع تضمين أي كلمة مرور نصية أو مشفّرة (<code className="font-mono">enc:v1:...</code>). تظهر بيانات الحسابات كملخص أعداد فقط (مثل: متاجر سلة: 1، إيميلات أكسيس: 1).
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/5 p-4 flex items-start gap-3">
              <Info className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm leading-6">
                <p className="font-bold text-indigo-900 dark:text-indigo-200">
                  نطاق الصلاحيات وتسجيل التدقيق
                </p>
                <p className="text-indigo-800/85 dark:text-indigo-300/85 mt-0.5">
                  {isAdmin
                    ? 'بصفتك مدير نظام (Admin)، يمكنك تصدير جميع العملاء والمهام وسجل التدقيق مع خيار تضمين المحذوفين ناعماً.'
                    : effectiveRole === 'account_manager' || effectiveRole === 'department_head'
                      ? 'بصفتك مدير حسابات / رئيس قسم، يمكنك تصدير العملاء والمهام النشطة ضمن نطاق صلاحياتك (تصدير سجل التدقيق لمدير النظام فقط).'
                      : `بصفتك موظفاً، يقتصر التصدير تلقائياً على عملاء ومهام قسمك (${userDepts.join('، ') || 'المهام المسندة إليك'}) فقط.`}
                  {' '}يتم تسجيل كل عملية تصدير تلقائياً في سجل التدقيق (النوع والنطاق والعدد فقط).
                </p>
              </div>
            </div>
          </div>

          {/* Soft-Delete Filter Bar */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <Trash2 className="w-4 h-4 text-slate-400" />
              <span className="font-bold text-slate-800 dark:text-slate-200">
                العملاء المحذوفون ناعماً (Soft-Deleted):
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                مستبعدون افتراضياً من جميع ملفات التصدير ({softDeletedCount} عميل محذوف ناعماً).
              </span>
            </div>

            {isAdmin ? (
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none px-3 py-1.5 rounded-xl border border-[var(--border)] bg-slate-50 dark:bg-slate-800/60 hover:border-indigo-400 transition-colors">
                <input
                  type="checkbox"
                  checked={includeDeleted}
                  onChange={(e) => setIncludeDeleted(e.target.checked)}
                  className="w-4 h-4 rounded accent-indigo-600"
                />
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  تضمين العملاء المحذوفين ناعماً في التصدير (Admin فقط)
                </span>
              </label>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Lock className="w-3.5 h-3.5" />
                خيار تضمين المحذوفين متاح لمدير النظام فقط
              </span>
            )}
          </div>

          {/* 3 Export Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Card 1: Clients */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                    <FileSpreadsheet className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {scopedClientsPreview.length} عميل
                  </span>
                </div>
                <h2 className="text-base font-black text-slate-900 dark:text-white mt-3">
                  تصدير العملاء (Clients)
                </h2>
                <p className="text-xs text-[var(--text-muted)] leading-5 mt-1.5">
                  يشمل بيانات العقد، الحالة، مدير الحساب، التعليق (Hold)، نسب الإنجاز، وملخص أعداد الحسابات بدون أي كلمات مرور.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => handleRunExport('clients', 'csv')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exportingKey === 'clients_csv' ? 'جاري التصدير...' : 'تصدير CSV'}
                </button>
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => handleRunExport('clients', 'json')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 disabled:opacity-50 transition-colors"
                >
                  <FileJson className="w-4 h-4" />
                  {exportingKey === 'clients_json' ? 'جاري التصدير...' : 'تصدير JSON'}
                </button>
              </div>
            </div>

            {/* Card 2: Tasks */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <Clock className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {scopedTasksPreview.length} مهمة
                  </span>
                </div>
                <h2 className="text-base font-black text-slate-900 dark:text-white mt-3">
                  تصدير المهام (Tasks)
                </h2>
                <p className="text-xs text-[var(--text-muted)] leading-5 mt-1.5">
                  يشمل جميع المهام ضمن نطاقك مع العميل، القسم، المسؤول، تاريخ الاستحقاق، الحالة (متأخرة/مكتملة/معلقة)، وسبب التعليق.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => handleRunExport('tasks', 'csv')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {exportingKey === 'tasks_csv' ? 'جاري التصدير...' : 'تصدير CSV'}
                </button>
                <button
                  type="button"
                  disabled={exportingKey !== null}
                  onClick={() => handleRunExport('tasks', 'json')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 disabled:opacity-50 transition-colors"
                >
                  <FileJson className="w-4 h-4" />
                  {exportingKey === 'tasks_json' ? 'جاري التصدير...' : 'تصدير JSON'}
                </button>
              </div>
            </div>

            {/* Card 3: Audit Logs (Admin-only) */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
                    <Shield className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-purple-500/10 text-purple-700 dark:text-purple-300">
                    Admin فقط
                  </span>
                </div>
                <h2 className="text-base font-black text-slate-900 dark:text-white mt-3">
                  تصدير سجل التدقيق (Audit Log)
                </h2>
                <p className="text-xs text-[var(--text-muted)] leading-5 mt-1.5">
                  سجل العمليات الحساسة (كشف/نسخ/تعديل الحسابات، الحذف الناعم، التعليق، والتصدير) حتى آخر 1000 عملية.
                </p>
              </div>
              {isAdmin ? (
                <div className="flex items-center gap-2 pt-2 border-t border-[var(--border)]">
                  <button
                    type="button"
                    disabled={exportingKey !== null}
                    onClick={() => handleRunExport('auditLogs', 'csv')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    {exportingKey === 'auditLogs_csv' ? 'جاري التصدير...' : 'تصدير CSV'}
                  </button>
                  <button
                    type="button"
                    disabled={exportingKey !== null}
                    onClick={() => handleRunExport('auditLogs', 'json')}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 disabled:opacity-50 transition-colors"
                  >
                    <FileJson className="w-4 h-4" />
                    {exportingKey === 'auditLogs_json' ? 'جاري التصدير...' : 'تصدير JSON'}
                  </button>
                </div>
              ) : (
                <div className="pt-2 border-t border-[var(--border)] flex items-center gap-2 text-xs font-bold text-slate-500">
                  <Lock className="w-4 h-4" />
                  متاح لمدير النظام (Admin) فقط
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ TAB 2: FREE SCHEDULED BACKUP (ADMIN-ONLY) ═══════════════════ */}
      {activeTab === 'backup' && isAdmin && (
        <div className="space-y-5">
          {/* Starter Tier Free-Only Notice */}
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5 flex items-start gap-3.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm leading-6 space-y-1">
              <p className="font-black text-amber-900 dark:text-amber-200">
                ملاحظة باقة Starter Tier المجانية (بدون فوترة)
              </p>
              <p className="text-amber-900/85 dark:text-amber-200/85">
                التصدير المُدار لـ Firestore إلى Cloud Storage (<code className="font-mono">gcloud firestore export</code>) وإنشاء Cloud Scheduler غير متاحين على هذا المشروع المجاني بدون ترقية الفوترة (يعيدان <code className="font-mono">PERMISSION_DENIED</code> / <code className="font-mono">403</code>). لذلك نعتمد طريقة <strong>لقطات JSON عبر REST API</strong> المجانية بالكامل، ويمكن لمالك المشروع لاحقاً التحول للتصدير المُدار عند الترقية دون تغيير بنية اللقطات.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* In-App Backup Now Card */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <DatabaseBackup className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                    نسخ احتياطي الآن (من المتصفح)
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-1 leading-5">
                    يقرأ جميع المجموعات المتاحة لمدير النظام مباشرةً من الخادم (العملاء، المهام، الأنشطة، المستخدمون، الإشعارات، البوابات، سجل التدقيق) بنفس بنية لقطة المرحلة 0.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 leading-5">
                <strong>حماية كلمات المرور في تنزيل المتصفح:</strong> يتم استبدال كل حقل كلمة مرور تلقائياً بعلامة{' '}
                <code className="font-mono">{'{ present: true/false, encrypted: true/false }'}</code>{' '}
                — لا يتم تنزيل أي كلمة مرور نصية أو مشفرة في المتصفح مطلقاً.
              </div>

              {backupProgress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    <span>{backupProgress.stage || 'جاري إنشاء النسخة...'}</span>
                    <span>
                      {backupProgress.done} / {Math.max(1, backupProgress.total)}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((backupProgress.done / Math.max(1, backupProgress.total)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={backupRunning}
                onClick={handleBackupNow}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-black bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors shadow-xs"
              >
                <Download className="w-4 h-4" />
                {backupRunning ? 'جاري تجهيز النسخة الاحتياطية...' : 'نسخ احتياطي الآن (Backup Now)'}
              </button>

              {lastBackupSummary && (
                <div className="rounded-xl border border-[var(--border)] bg-slate-50 dark:bg-slate-900/50 p-3.5 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    آخر نسخة تم تنزيلها: {lastBackupSummary.totalDocuments} مستند
                  </div>
                  <div className="font-mono text-[11px] text-[var(--text-muted)] break-all">
                    {lastBackupSummary.fileName}
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {Object.entries(lastBackupSummary.counts).map(([k, v]) => (
                      <span
                        key={k}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-[var(--border)] font-mono text-[11px]"
                      >
                        {k}: {v}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Cloud Shell Full-Fidelity Script & Sunday Cadence Card */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
              <div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Terminal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  النسخة الأسبوعية الكاملة عبر Cloud Shell (كل أحد)
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1 leading-5">
                  للنسخ الاحتياطي الكامل (Full-Fidelity) المحفوظ في Cloud Shell والمطابق تماماً لنسخة المرحلة 0 (8 ملفات + <code className="font-mono">MANIFEST.txt</code>):
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-[var(--border)] p-3 bg-slate-50/70 dark:bg-slate-900/40">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <Calendar className="w-4 h-4 text-indigo-500" />
                    الجدول الأسبوعي
                  </div>
                  <p className="text-[var(--text-muted)] mt-1">كل يوم أحد (تشغيل يدوي — Admin)</p>
                </div>
                <div className="rounded-xl border border-[var(--border)] p-3 bg-slate-50/70 dark:bg-slate-900/40">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    سياسة الاحتفاظ
                  </div>
                  <p className="text-[var(--text-muted)] mt-1">الاحتفاظ بآخر 4 نسخ أسبوعية</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>أمر التشغيل في Google Cloud Shell:</span>
                  <button
                    type="button"
                    onClick={() => handleCopyCommand('./scripts/backup-firestore.sh')}
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    نسخ
                  </button>
                </div>
                <pre
                  dir="ltr"
                  className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-xs font-mono overflow-x-auto border border-slate-800"
                >
{`chmod +x scripts/backup-firestore.sh
./scripts/backup-firestore.sh
# Saves 8 JSON files + MANIFEST.txt to ~/firestore-backup-YYYY-MM-DD`}
                </pre>
              </div>

              <p className="text-xs text-[var(--text-muted)] leading-5">
                الدليل التفصيلي لإجراءات النسخ الاحتياطي والاستعادة متوفر في الملف{' '}
                <code className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  docs/backup-schedule.md
                </code>{' '}
                داخل المستودع.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ TAB 3: RESTORE DRY-RUN TOOLING (ADMIN-ONLY) ═══════════════════ */}
      {activeTab === 'restore' && isAdmin && (
        <div className="space-y-5">
          {/* Mandatory Overwrite Warning Banner */}
          <div className="rounded-2xl border-2 border-rose-500/40 bg-rose-500/5 p-4 sm:p-5 flex items-start gap-3.5">
            <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs sm:text-sm leading-6">
              <p className="font-black text-rose-900 dark:text-rose-200">
                تحذير حرج: الاستعادة الفعلية تكتب فوق البيانات الحية — يتطلب نسخة احتياطية جديدة أولاً
              </p>
              <p className="text-rose-800/90 dark:text-rose-300/90">
                تعمل هذه الشاشة في <strong>وضع المحاكاة والتحقق فقط (Dry-Run)</strong> ولا تعدّل أي مستند في قاعدة البيانات الحية. اختبار الاستعادة الفعلية يُنفّذ حصرياً على بيئة الاختبار (<strong>Staging</strong>) في المرحلة 5 بعد أخذ نسخة احتياطية جديدة كاملة أولاً.
              </p>
            </div>
          </div>

          {/* Input Section */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                  تحميل أو لصق لقطة النسخة الاحتياطية للفحص (Dry-Run)
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  يدعم ملفات المرحلة 0 (اختر ملفات <code className="font-mono">*.json</code> الثمانية معاً) أو ملف لقطة المتصفح الموحّد.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer transition-colors">
                  <FolderUp className="w-4 h-4" />
                  اختيار ملفات JSON
                  <input
                    type="file"
                    accept=".json,application/json"
                    multiple
                    onChange={handleSnapshotFilesSelected}
                    className="hidden"
                  />
                </label>
                {(loadedFileNames.length > 0 || restoreJsonInput || validationResult) && (
                  <button
                    type="button"
                    onClick={clearRestoreState}
                    className="px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    مسح
                  </button>
                )}
              </div>
            </div>

            {loadedFileNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-[var(--border)]">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 ml-1">
                  الملفات المحمّلة ({loadedFileNames.length}):
                </span>
                {loadedFileNames.map((name) => (
                  <span
                    key={name}
                    className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-[var(--border)] text-[11px] font-mono"
                  >
                    {name}
                  </span>
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                أو الصق محتوى JSON للقطة مباشرةً:
              </label>
              <textarea
                dir="ltr"
                rows={5}
                value={restoreJsonInput}
                onChange={(e) => {
                  setRestoreJsonInput(e.target.value);
                  setLoadedBundle(null);
                  setLoadedFileNames([]);
                }}
                placeholder='{"clients.json": {"documents": [...]}, "users.json": {"documents": [...]}}'
                className="w-full rounded-xl border border-[var(--border)] bg-slate-50 dark:bg-slate-900/60 p-3 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => runLocalDryRun()}
                disabled={!loadedBundle && !restoreJsonInput.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition-colors"
              >
                <Play className="w-4 h-4" />
                تشغيل التحقق والمحاكاة المحلية (Dry-Run)
              </button>

              <button
                type="button"
                onClick={handleServerDryRun}
                disabled={serverDryRunLoading || (!loadedBundle && !restoreJsonInput.trim())}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 disabled:opacity-50 transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                {serverDryRunLoading ? 'جاري التحقق عبر الخادم...' : 'تحقق عبر الخادم (POST /api/admin/restore-backup)'}
              </button>
            </div>

            {serverDryRunNote && (
              <div className="p-3 rounded-xl border border-indigo-500/25 bg-indigo-500/5 text-xs text-indigo-900 dark:text-indigo-200">
                {serverDryRunNote}
              </div>
            )}
          </div>

          {/* Validation Errors */}
          {validationResult && !validationResult.valid && (
            <div className="rounded-2xl border border-rose-500/35 bg-rose-500/5 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-black text-sm">
                <XCircle className="w-5 h-5" />
                تم رفض اللقطة — بنية غير صالحة ({validationResult.errors.length} خطأ)
              </div>
              <ul className="list-disc list-inside space-y-1 text-xs text-rose-800 dark:text-rose-200">
                {validationResult.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Dry-Run Restore Plan Result */}
          {validationResult?.valid && dryRunPlan && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                      نتيجة المحاكاة (Dry-Run Plan) — اللقطة سليمة
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      التنسيق: <code className="font-mono">{dryRunPlan.format}</code> • إجمالي المستندات: {dryRunPlan.totalDocuments} • لم يتم تعديل أي بيانات حية
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-xl text-xs font-black bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                  DRY-RUN ONLY
                </span>
              </div>

              {/* KPI Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[var(--border)] p-3.5 bg-slate-50/70 dark:bg-slate-900/40">
                  <div className="text-xs text-[var(--text-muted)]">إجمالي المستندات</div>
                  <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                    {dryRunPlan.totalDocuments}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-500/25 p-3.5 bg-emerald-500/5">
                  <div className="text-xs text-emerald-700 dark:text-emerald-300">إنشاء (Create)</div>
                  <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-1">
                    {dryRunPlan.counts.create}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/25 p-3.5 bg-amber-500/5">
                  <div className="text-xs text-amber-700 dark:text-amber-300">تحديث (Update)</div>
                  <div className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-1">
                    {dryRunPlan.counts.update}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 p-3.5 bg-slate-100/70 dark:bg-slate-800/50">
                  <div className="text-xs text-[var(--text-muted)]">تخطي (Skip)</div>
                  <div className="text-2xl font-black text-slate-700 dark:text-slate-200 mt-1">
                    {dryRunPlan.counts.skip}
                  </div>
                </div>
              </div>

              {dryRunPlan.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-1">
                  <div className="text-xs font-black text-amber-800 dark:text-amber-300">
                    ملاحظات وتحذيرات المحاكاة:
                  </div>
                  <ul className="list-disc list-inside text-xs text-amber-900/85 dark:text-amber-200/85 space-y-1">
                    {dryRunPlan.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Per-Collection Breakdown Table */}
              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 font-bold border-b border-[var(--border)]">
                    <tr>
                      <th className="px-4 py-2.5">المجموعة (Collection)</th>
                      <th className="px-4 py-2.5">الإجمالي</th>
                      <th className="px-4 py-2.5">إنشاء</th>
                      <th className="px-4 py-2.5">تحديث</th>
                      <th className="px-4 py-2.5">تخطي</th>
                      <th className="px-4 py-2.5">حماية كلمات المرور</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {dryRunPlan.perCollection.map((row) => (
                      <tr key={row.collection} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-900 dark:text-white">
                          {row.collection}
                        </td>
                        <td className="px-4 py-2.5 font-bold">{row.total}</td>
                        <td className="px-4 py-2.5 text-emerald-600 dark:text-emerald-400 font-bold">
                          {row.create}
                        </td>
                        <td className="px-4 py-2.5 text-amber-600 dark:text-amber-400 font-bold">
                          {row.update}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500 font-bold">{row.skip}</td>
                        <td className="px-4 py-2.5">
                          {row.preserveCredentialMarkers > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              حفظ كلمات المرور الحالية ({row.preserveCredentialMarkers})
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="text-xs text-[var(--text-muted)] pt-1">
                {dryRunPlan.stagingNoteAr}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ExportCenterView;
