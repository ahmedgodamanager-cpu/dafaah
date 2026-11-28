import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Building2,
  Calendar,
  CheckCircle2,
  Edit3,
  Eye,
  MessageCircle,
  Phone,
  Search,
  Shield,
  User as UserIcon,
  Users,
  X,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Info,
  Layers,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Client, ClientDepartmentKey, ClientTransferDepartmentRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { isAdminUser, resolveEffectiveRole } from '../utils/userStatusUtils';
import {
  NO_CONTACT_NUMBER_LABEL,
  getClientContactNumber,
  getClientContactWhatsAppHref,
} from '../utils/clientContact';
import { formatDateArabic, isPlausibleDateStr } from '../utils/dateUtils';
import { matchesArabicQuery } from '../utils/searchUtils';
import { transferClientToUser, updateClientDepartmentAssignment } from '../utils/clientTransfer';
import { writeAuditLog, backfillAssignedUserIds } from '../utils/auditLog';
import { showArabicErrorToast } from '../utils/errorMessages';
import {
  CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS,
  NO_CONTRACT_DURATION_LABEL,
  NOT_ASSIGNED_LABEL_AR,
  NOT_ASSIGNED_OPTION_LABEL,
  TRANSFER_DEPARTMENT_ROLE_OPTIONS,
  TransferCandidateUser,
  ClientTransferConfirmationData,
  buildContractUpdateAuditField,
  buildDepartmentAssignmentAuditField,
  buildTransferAuditField,
  buildTransferConfirmationData,
  filterAllowedTransferUsers,
  getDefaultTransferDepartmentRoleForUser,
  getRecordedContractInfo,
  resolveClientCurrentAssignee,
  validateClientDepartmentAssignmentChange,
} from '../utils/clientManagement';

export interface ClientManagementSectionProps {
  clients: Client[];
  existingUsers: TransferCandidateUser[];
  usersMap: Record<string, string>;
  onSelectClient: (clientId: string) => void;
  onUpdateClient: (changes: Partial<Client> & { id: string }) => Promise<boolean>;
  onBackToClientsList?: () => void;
}

export const ClientManagementSection: React.FC<ClientManagementSectionProps> = ({
  clients,
  existingUsers,
  usersMap,
  onSelectClient,
  onUpdateClient,
  onBackToClientsList,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const effectiveRole = resolveEffectiveRole(claimRole, profile?.role).role;

  const allowedUsers = useMemo(
    () => filterAllowedTransferUsers(existingUsers),
    [existingUsers]
  );

  const nonDeletedClients = useMemo(
    () => clients.filter((c) => c.isDeleted !== true),
    [clients]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Transfer modal state (Step 1: select user + department/role -> Step 2: confirm dialog)
  const [transferClient, setTransferClient] = useState<Client | null>(null);
  const [selectedTargetUserId, setSelectedTargetUserId] = useState<string>('');
  const [selectedTargetDeptRole, setSelectedTargetDeptRole] =
    useState<ClientTransferDepartmentRole>('account_manager');
  const [transferStep, setTransferStep] = useState<'select' | 'confirm'>('select');
  const [transferConfirmData, setTransferConfirmData] =
    useState<ClientTransferConfirmationData | null>(null);
  const [transferValidationError, setTransferValidationError] = useState<string | null>(null);
  const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);

  // Contract duration edit modal state (Admin-only)
  const [contractEditClient, setContractEditClient] = useState<Client | null>(null);
  const [contractStartInput, setContractStartInput] = useState('');
  const [contractEndInput, setContractEndInput] = useState('');
  const [contractDaysInput, setContractDaysInput] = useState('');
  const [isSavingContract, setIsSavingContract] = useState(false);

  // Per-department assignment saving state (`${clientId}:${department}`)
  const [savingDeptKey, setSavingDeptKey] = useState<string | null>(null);
  const [isBackfillingAssignedUsers, setIsBackfillingAssignedUsers] = useState(false);

  const handleRunBackfillAssignedUsers = async () => {
    if (!isAdmin || isBackfillingAssignedUsers) return;
    setIsBackfillingAssignedUsers(true);
    try {
      const res = await backfillAssignedUserIds({
        expectedClientCount: clients.length,
      });
      if (!res.ok) {
        toast.error(
          res.message || 'تعذّر تحديث فهرس صلاحيات العملاء (assignedUserIds).'
        );
        return;
      }
      const scanned = res.scanned ?? 0;
      const updated = res.updated ?? 0;
      const unchanged = res.unchanged ?? 0;
      const summary = `اكتمل تحديث فهرس صلاحيات العملاء (assignedUserIds) — تم الفحص: ${scanned} | تم التحديث: ${updated} | بدون تغيير: ${unchanged}`;
      setSuccessBanner(summary);
      toast.success(summary, { duration: 6000 });
    } finally {
      setIsBackfillingAssignedUsers(false);
    }
  };

  const rows = useMemo(() => {
    return nonDeletedClients
      .map((client) => {
        const contactNumber = getClientContactNumber(client);
        const whatsAppHref = getClientContactWhatsAppHref(client);
        const assignee = resolveClientCurrentAssignee(client, allowedUsers, usersMap);
        const contractInfo = getRecordedContractInfo(client);
        return {
          client,
          contactNumber,
          whatsAppHref,
          assignee,
          contractInfo,
        };
      })
      .filter((row) => {
        if (!searchQuery.trim()) return true;
        return matchesArabicQuery(
          searchQuery,
          row.client.clientName,
          row.client.code,
          row.client.companyName,
          row.contactNumber,
          row.assignee.name,
          row.assignee.departmentLabel,
          row.contractInfo.displayLabel
        );
      });
  }, [nonDeletedClients, allowedUsers, usersMap, searchQuery]);

  const recordedDurationCount = useMemo(
    () => rows.filter((r) => r.contractInfo.hasRecordedDuration).length,
    [rows]
  );
  const missingDurationCount = rows.length - recordedDurationCount;

  // Open Transfer modal for a specific client
  const handleOpenTransfer = (client: Client) => {
    const currentAssignee = resolveClientCurrentAssignee(client, allowedUsers, usersMap);
    // Pre-select another existing user if available, otherwise first allowed user
    const suggestedUser =
      allowedUsers.find((u) => u.id !== currentAssignee.uid) || allowedUsers[0] || null;

    setTransferClient(client);
    setSelectedTargetUserId(suggestedUser?.id || '');
    setSelectedTargetDeptRole(
      suggestedUser ? getDefaultTransferDepartmentRoleForUser(suggestedUser) : 'account_manager'
    );
    setTransferStep('select');
    setTransferConfirmData(null);
    setTransferValidationError(null);
  };

  const handleCloseTransfer = () => {
    if (isSubmittingTransfer) return;
    setTransferClient(null);
    setTransferStep('select');
    setTransferConfirmData(null);
    setTransferValidationError(null);
  };

  const handleTargetUserChange = (newUserId: string) => {
    setSelectedTargetUserId(newUserId);
    setTransferValidationError(null);
    const chosen = allowedUsers.find((u) => u.id === newUserId);
    if (chosen) {
      setSelectedTargetDeptRole(getDefaultTransferDepartmentRoleForUser(chosen));
    }
  };

  const handleProceedToConfirm = () => {
    if (!transferClient) return;
    const result = buildTransferConfirmationData({
      client: transferClient,
      targetUserId: selectedTargetUserId,
      targetDepartmentRole: selectedTargetDeptRole,
      existingUsers: allowedUsers,
      usersMap,
    });

    if ('error' in result) {
      setTransferValidationError(result.error);
      return;
    }

    setTransferValidationError(null);
    setTransferConfirmData(result.confirmation);
    setTransferStep('confirm');
  };

  const handleConfirmTransfer = async () => {
    if (!transferClient || !transferConfirmData || !isAdmin || !user) return;
    setIsSubmittingTransfer(true);

    const performedByName =
      profile?.name || user.displayName || user.email || 'مدير النظام';
    const timestampIso = new Date().toISOString();

    try {
      const { updatedTaskCount } = await transferClientToUser({
        clientId: transferConfirmData.clientId,
        clientName: transferConfirmData.clientName,
        clientCode: transferConfirmData.clientCode,
        targetUserId: transferConfirmData.newAssignee.uid,
        targetUserName: transferConfirmData.newAssignee.name,
        targetDepartmentRole: transferConfirmData.newAssignee.departmentRole,
        oldAssigneeName: transferConfirmData.oldAssignee.name,
        oldDepartmentLabel: transferConfirmData.oldAssignee.departmentLabel,
        departmentAssignments: transferClient.departmentAssignments,
        clientTasks: transferClient.tasks || [],
        tasksMaterialized: transferClient.tasksMaterialized,
        performedBy: performedByName,
      });

      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: user.email || profile?.email || '',
        actorRole: effectiveRole,
        action: 'client_transfer',
        clientId: transferConfirmData.clientId,
        clientName: transferConfirmData.clientName,
        field: buildTransferAuditField(
          { ...transferConfirmData, affectedTaskCount: updatedTaskCount },
          timestampIso
        ),
        department: transferConfirmData.newAssignee.departmentLabel,
      });

      const msg = `تم نقل العميل "${transferConfirmData.clientName} (${transferConfirmData.clientCode})" من ${transferConfirmData.oldAssignee.name} (${transferConfirmData.oldAssignee.departmentLabel}) إلى ${transferConfirmData.newAssignee.name} (${transferConfirmData.newAssignee.departmentLabel}) وتحديث ${updatedTaskCount} مهمة.`;
      setSuccessBanner(msg);
      toast.success('تم نقل مسؤولية العميل وتسجيل العملية في سجل التدقيق بنجاح');
      setTransferClient(null);
      setTransferStep('select');
      setTransferConfirmData(null);
    } catch (err) {
      console.error('Client transfer failed:', err);
      showArabicErrorToast(err, { context: 'save' });
    } finally {
      setIsSubmittingTransfer(false);
    }
  };

  // Open Contract Duration editor modal (Admin-only)
  const handleOpenContractEdit = (client: Client) => {
    setContractEditClient(client);
    setContractStartInput(client.contractStartDate || '');
    setContractEndInput(client.contractEndDate || '');
    setContractDaysInput(
      client.contractDurationDays && client.contractDurationDays > 0
        ? String(client.contractDurationDays)
        : ''
    );
  };

  const handleCloseContractEdit = () => {
    if (isSavingContract) return;
    setContractEditClient(null);
  };

  const handleSaveContractDuration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contractEditClient || !isAdmin || !user) return;

    const trimmedStart = contractStartInput.trim();
    const trimmedEnd = contractEndInput.trim();
    const trimmedDays = contractDaysInput.trim();

    if (trimmedStart && !isPlausibleDateStr(trimmedStart)) {
      toast.error('تاريخ بداية العقد غير صحيح (الصيغة المطلوبة: YYYY-MM-DD)');
      return;
    }
    if (trimmedEnd && !isPlausibleDateStr(trimmedEnd)) {
      toast.error('تاريخ نهاية العقد غير صحيح (الصيغة المطلوبة: YYYY-MM-DD)');
      return;
    }
    if (trimmedStart && trimmedEnd && trimmedEnd < trimmedStart) {
      toast.error('تاريخ نهاية العقد لا يمكن أن يكون قبل تاريخ البداية');
      return;
    }

    let parsedDays: number | undefined = undefined;
    if (trimmedDays) {
      const n = Number(trimmedDays);
      if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
        toast.error('مدة العقد بالأيام يجب أن تكون رقماً صحيحاً أكبر من صفر');
        return;
      }
      parsedDays = n;
    }

    setIsSavingContract(true);
    const oldInfo = getRecordedContractInfo(contractEditClient);
    const timestampIso = new Date().toISOString();

    try {
      const ok = await onUpdateClient({
        id: contractEditClient.id,
        contractStartDate: trimmedStart || undefined,
        contractEndDate: trimmedEnd || undefined,
        contractDurationDays: parsedDays,
      });

      if (!ok) {
        setIsSavingContract(false);
        return;
      }

      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: user.email || profile?.email || '',
        actorRole: effectiveRole,
        action: 'client_contract_update',
        clientId: contractEditClient.id,
        clientName: contractEditClient.clientName,
        field: buildContractUpdateAuditField({
          clientName: contractEditClient.clientName,
          clientCode: contractEditClient.code,
          oldInfo,
          contractStartDate: trimmedStart || undefined,
          contractEndDate: trimmedEnd || undefined,
          contractDurationDays: parsedDays,
          timestampIso,
        }),
        department: 'إدارة النظام',
      });

      const msg = `تم تحديث مدة العقد المسجّلة للعميل "${contractEditClient.clientName} (${contractEditClient.code})" وتسجيل التعديل في سجل التدقيق.`;
      setSuccessBanner(msg);
      toast.success('تم حفظ بيانات مدة العقد بنجاح');
      setContractEditClient(null);
    } catch (err) {
      console.error('Failed saving contract duration:', err);
      showArabicErrorToast(err, { context: 'save' });
    } finally {
      setIsSavingContract(false);
    }
  };

  // Save a single per-department assignment for a client (never touches whole-client assignee or other departments)
  const handleDepartmentAssignmentChange = async (
    client: Client,
    department: ClientDepartmentKey,
    targetUserId: string
  ) => {
    if (!isAdmin || !user) return;

    const validated = validateClientDepartmentAssignmentChange({
      client,
      department,
      targetUserId,
      existingUsers: allowedUsers,
      usersMap,
    });

    if ('error' in validated) {
      toast.error(validated.error);
      return;
    }

    const { change } = validated;
    if (change.oldUserId === change.newUserId) return;

    const key = `${client.id}:${department}`;
    setSavingDeptKey(key);
    const performedByName =
      profile?.name || user.displayName || user.email || 'مدير النظام';
    const timestampIso = new Date().toISOString();

    try {
      const { updatedTaskCount } = await updateClientDepartmentAssignment({
        clientId: change.clientId,
        clientName: change.clientName,
        department: change.department,
        targetUserId: change.newUserId,
        targetUserName: change.newUserName,
        oldUserName: change.oldUserName,
        createdBy: client.createdBy,
        nextDepartmentAssignments: change.nextDepartmentAssignments,
        clientTasks: client.tasks || [],
        performedBy: performedByName,
      });

      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: user.email || profile?.email || '',
        actorRole: effectiveRole,
        action: 'client_department_assignment',
        clientId: change.clientId,
        clientName: change.clientName,
        field: buildDepartmentAssignmentAuditField(
          { ...change, affectedTaskCount: updatedTaskCount },
          timestampIso
        ),
        department: change.departmentLabelAr,
      });

      const targetDisplay = change.newUserName || NOT_ASSIGNED_LABEL_AR;
      const msg = `تم تحديث مسؤول قسم ${change.departmentLabelAr} للعميل "${change.clientName} (${change.clientCode})" إلى "${targetDisplay}"${
        updatedTaskCount > 0 ? ` وتحديث ${updatedTaskCount} مهمة في هذا القسم فقط` : ''
      } (دون تغيير مدير الحساب الكلي أو مهام الأقسام الأخرى).`;
      setSuccessBanner(msg);
      toast.success(`تم حفظ مسؤول قسم ${change.departmentLabelAr} بنجاح`);
    } catch (err) {
      console.error('Failed updating department assignment:', err);
      showArabicErrorToast(err, { context: 'save' });
    } finally {
      setSavingDeptKey(null);
    }
  };

  // Hard Admin gate: non-Admins must never see this view or its actions
  if (!isAdmin) {
    return null;
  }

  return (
    <section className="space-y-6" dir="rtl" aria-label="إدارة العملاء ونقل المسؤولية">
      {/* Section Header */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                <Shield className="w-3.5 h-3.5" />
                <span>صلاحية مدير النظام (Admin) فقط</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-[var(--text-muted)]">
                <Users className="w-3.5 h-3.5" />
                <span>{nonDeletedClients.length} عميل</span>
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-[var(--text)] flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>إدارة العملاء ونقل المسؤولية</span>
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-muted)]">
              استعراض بيانات التواصل ومدة العقد المسجّلة لكل عميل، وتعديل مدة العقد، ونقل مسؤولية العميل ومهامه إلى أحد مستخدمي النظام المعتمدين مع تسجيل كامل في سجل التدقيق.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isAdmin && (
              <button
                type="button"
                onClick={handleRunBackfillAssignedUsers}
                disabled={isBackfillingAssignedUsers}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-bold text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                title="إعادة حساب وتحديث حقل assignedUserIds لجميع العملاء بناءً على المسؤولين الحاليين"
              >
                {isBackfillingAssignedUsers ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Shield className="w-3.5 h-3.5" />
                )}
                <span>
                  {isBackfillingAssignedUsers
                    ? 'جاري مزامنة صلاحيات العملاء...'
                    : 'مزامنة assignedUserIds للعملاء'}
                </span>
              </button>
            )}
            {onBackToClientsList && (
              <button
                type="button"
                onClick={onBackToClientsList}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-hover)] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-xs font-bold text-[var(--text)] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>العودة لقائمة العملاء</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-[var(--border)]">
          <div className="rounded-xl bg-[var(--surface-hover)]/70 border border-[var(--border)] p-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[var(--text-muted)]">إجمالي العملاء</p>
              <p className="text-lg font-black text-[var(--text)] font-mono tabular-nums mt-0.5">
                {rows.length}
              </p>
            </div>
            <Users className="w-5 h-5 text-indigo-500" />
          </div>
          <div className="rounded-xl bg-[var(--surface-hover)]/70 border border-[var(--border)] p-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[var(--text-muted)]">عقود بمدة مسجّلة / غير مسجّلة</p>
              <p className="text-sm font-black text-[var(--text)] mt-0.5 flex items-center gap-2">
                <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                  {recordedDurationCount} مسجّلة
                </span>
                <span className="text-slate-400">/</span>
                <span className="text-amber-600 dark:text-amber-400 font-mono">
                  {missingDurationCount} غير مسجّلة
                </span>
              </p>
            </div>
            <Calendar className="w-5 h-5 text-amber-500" />
          </div>
          <div className="rounded-xl bg-[var(--surface-hover)]/70 border border-[var(--border)] p-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-[var(--text-muted)]">المستخدمون المعتمدون للنقل</p>
              <p className="text-lg font-black text-[var(--text)] font-mono tabular-nums mt-0.5">
                {allowedUsers.length}
              </p>
            </div>
            <UserIcon className="w-5 h-5 text-emerald-500" />
          </div>
        </div>

        {/* Explainer: Whole-client transfer vs Per-department assignment */}
        <div className="mt-4 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/25 p-3.5 flex items-start gap-2.5 text-xs text-indigo-950 dark:text-indigo-200">
          <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-black text-indigo-900 dark:text-indigo-100">
              الفرق بين نقل العميل بالكامل وتعيين المسؤولين حسب القسم:
            </p>
            <p>
              <strong className="font-bold">نقل المسؤولية (العميل بالكامل):</strong> ينقل العميل وكافة مهامه في جميع الأقسام إلى مدير حساب / مسؤول جديد.
            </p>
            <p>
              <strong className="font-bold">المسؤولون حسب القسم:</strong> يحدّد المسؤول لقسم واحد فقط من أقسام العميل، ويحدّث مهام ذلك القسم فقط دون تغيير مدير الحساب الكلي للعميل ودون التأثير على مهام الأقسام الأخرى.
            </p>
          </div>
        </div>
      </div>

      {/* Success Banner */}
      {successBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex items-start justify-between gap-3 text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-start gap-2.5 text-xs sm:text-sm font-bold leading-relaxed">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>{successBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="p-1 rounded-lg hover:bg-emerald-200/50 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer shrink-0"
            aria-label="إغلاق الإشعار"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="ابحث بالعميل، الكود، الشركة، رقم التواصل، أو المسؤول..."
          className="w-full h-10 pr-10 pl-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {/* Clients Management Table (Desktop) + Stacked Cards (Mobile) */}
      {rows.length === 0 ? (
        <div className="bg-[var(--surface)] rounded-2xl border border-dashed border-[var(--border)] p-10 text-center text-sm text-[var(--text-muted)]">
          لا يوجد عملاء مطابقون لبحثك.
        </div>
      ) : (
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-xs">
          {/* Desktop Table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-900/70 border-b border-[var(--border)] text-xs font-bold text-[var(--text-muted)]">
                <tr>
                  <th className="py-3.5 px-4">العميل / الكود</th>
                  <th className="py-3.5 px-4">الشركة</th>
                  <th className="py-3.5 px-4">رقم التواصل والواتساب</th>
                  <th className="py-3.5 px-4">المسؤول الحالي والقسم</th>
                  <th className="py-3.5 px-4">مدة العقد المسجّلة</th>
                  <th className="py-3.5 px-4 text-center">إجراءات الإدارة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {rows.map(({ client, contactNumber, whatsAppHref, assignee, contractInfo }) => (
                  <React.Fragment key={client.id}>
                    <tr className="hover:bg-[var(--surface-hover)]/60 transition-colors align-top">
                      {/* Name & Code */}
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectClient(client.id)}
                            className="font-extrabold text-sm text-[var(--text)] hover:text-indigo-600 dark:hover:text-indigo-400 text-right cursor-pointer transition-colors"
                          >
                            {client.clientName}
                          </button>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[var(--text-muted)] font-bold">
                              {client.code}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--text-muted)] font-semibold">
                              {client.isArchived ? 'مؤرشف' : client.caseStatus}
                            </span>
                            {client.contract && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold">
                                {client.contract}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Company */}
                      <td className="py-4 px-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{client.companyName || 'بدون شركة'}</span>
                        </span>
                      </td>

                      {/* Contact Number + WhatsApp */}
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1.5">
                          {contactNumber ? (
                            <>
                              <div className="flex items-center gap-1.5">
                                <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span
                                  dir="ltr"
                                  className="font-mono font-bold text-xs text-[var(--text)] select-all"
                                >
                                  {contactNumber}
                                </span>
                              </div>
                              {whatsAppHref && (
                                <a
                                  href={whatsAppHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 w-fit px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/25 transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>واتساب</span>
                                </a>
                              )}
                            </>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              {NO_CONTACT_NUMBER_LABEL}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Current Assignee + Department */}
                      <td className="py-4 px-4">
                        <div className="flex flex-col gap-1">
                          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                            مدير الحساب (العميل بالكامل)
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-bold text-xs text-[var(--text)]">
                            <UserIcon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span>{assignee.name}</span>
                          </span>
                          <span className="inline-flex w-fit items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                            {assignee.departmentLabel}
                          </span>
                        </div>
                      </td>

                      {/* Recorded Contract Duration */}
                      <td className="py-4 px-4">
                        {contractInfo.hasRecordedDuration ? (
                          <div className="space-y-1 text-[11px]">
                            {contractInfo.durationDays !== null && (
                              <div className="font-bold text-emerald-700 dark:text-emerald-300">
                                المدة: {contractInfo.durationDays} يوم
                              </div>
                            )}
                            {contractInfo.durationMonths !== null && (
                              <div className="font-bold text-[var(--text)]">
                                المدة: {contractInfo.durationMonths}{' '}
                                {contractInfo.durationMonths === 1 ? 'شهر' : 'أشهر'}
                              </div>
                            )}
                            {contractInfo.startDate && (
                              <div className="text-[var(--text-muted)]">
                                البداية:{' '}
                                <span className="font-mono font-bold text-[var(--text)]">
                                  {formatDateArabic(contractInfo.startDate)}
                                </span>
                              </div>
                            )}
                            {contractInfo.endDate && (
                              <div className="text-[var(--text-muted)]">
                                النهاية:{' '}
                                <span className="font-mono font-bold text-[var(--text)]">
                                  {formatDateArabic(contractInfo.endDate)}
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{NO_CONTRACT_DURATION_LABEL}</span>
                            </span>
                            {contractInfo.workStartDateOnly && (
                              <div className="text-[10px] text-[var(--text-muted)]">
                                بداية العمل المسجّلة:{' '}
                                <span className="font-mono font-semibold">
                                  {formatDateArabic(contractInfo.workStartDateOnly)}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Admin Actions */}
                      <td className="py-4 px-4">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleOpenTransfer(client)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>نقل المسؤولية</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenContractEdit(client)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border border-[var(--border)] bg-[var(--surface-hover)] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[var(--text)] transition-colors cursor-pointer"
                            title="تعديل مدة العقد المسجّلة"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>مدة العقد</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectClient(client.id)}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-[var(--border)] bg-[var(--surface-hover)] hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[var(--text-muted)] hover:text-indigo-600 transition-colors cursor-pointer"
                            title="عرض ملف العميل"
                            aria-label={`عرض ملف العميل ${client.clientName}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Per-Department Assignment Sub-Row ('المسؤولون حسب القسم') */}
                    <tr className="bg-slate-50/70 dark:bg-slate-900/40">
                      <td colSpan={6} className="px-4 py-3 border-t border-dashed border-[var(--border)]">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--text)]">
                              <Layers className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                              <span>المسؤولون حسب القسم — {client.clientName} ({client.code})</span>
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              يعدّل القسم المحدد فقط دون تغيير مدير الحساب الكلي أو الأقسام الأخرى
                            </span>
                          </div>
                          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
                            {CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((deptOpt) => {
                              const currentUid = client.departmentAssignments?.[deptOpt.key] || '';
                              const busyKey = `${client.id}:${deptOpt.key}`;
                              const isSavingThis = savingDeptKey === busyKey;
                              return (
                                <div
                                  key={deptOpt.key}
                                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 space-y-1.5"
                                >
                                  <label
                                    htmlFor={`dept-assign-${client.id}-${deptOpt.key}`}
                                    className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--text)]"
                                  >
                                    <span>{deptOpt.labelAr}</span>
                                    <span className="text-[10px] font-normal text-[var(--text-muted)]">
                                      {isSavingThis ? (
                                        <Loader2 className="w-3 h-3 animate-spin text-indigo-500 inline" />
                                      ) : (
                                        deptOpt.labelEn
                                      )}
                                    </span>
                                  </label>
                                  <select
                                    id={`dept-assign-${client.id}-${deptOpt.key}`}
                                    value={currentUid}
                                    disabled={isSavingThis || allowedUsers.length === 0}
                                    onChange={(e) =>
                                      handleDepartmentAssignmentChange(
                                        client,
                                        deptOpt.key,
                                        e.target.value
                                      )
                                    }
                                    aria-label={`مسؤول ${deptOpt.labelAr} للعميل ${client.clientName}`}
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-white dark:bg-slate-900 text-[11px] font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60 cursor-pointer"
                                  >
                                    <option value="">{NOT_ASSIGNED_OPTION_LABEL}</option>
                                    {allowedUsers.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.name} — {u.role === 'admin' ? 'Admin' : u.rawRole || u.role}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile / Tablet Card List */}
          <div className="lg:hidden divide-y divide-[var(--border)]">
            {rows.map(({ client, contactNumber, whatsAppHref, assignee, contractInfo }) => (
              <div key={client.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectClient(client.id)}
                      className="font-extrabold text-sm text-[var(--text)] hover:text-indigo-600 text-right cursor-pointer"
                    >
                      {client.clientName}
                    </button>
                    <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-[var(--text-muted)]">
                      <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        {client.code}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Building2 className="w-3 h-3" />
                        {client.companyName || 'بدون شركة'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--text-muted)] font-bold shrink-0">
                    {client.isArchived ? 'مؤرشف' : client.caseStatus}
                  </span>
                </div>

                {/* Contact Row */}
                <div className="flex items-center justify-between gap-2 flex-wrap bg-[var(--surface-hover)]/60 rounded-xl p-2.5 text-xs">
                  {contactNumber ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        <span dir="ltr" className="font-mono font-bold text-[var(--text)] select-all">
                          {contactNumber}
                        </span>
                      </div>
                      {whatsAppHref && (
                        <a
                          href={whatsAppHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>واتساب</span>
                        </a>
                      )}
                    </>
                  ) : (
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      {NO_CONTACT_NUMBER_LABEL}
                    </span>
                  )}
                </div>

                {/* Assignee & Contract */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-[var(--border)] p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-[var(--text-muted)]">المسؤول الحالي</div>
                    <div className="font-bold text-[var(--text)]">{assignee.name}</div>
                    <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                      {assignee.departmentLabel}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-[var(--text-muted)]">مدة العقد المسجّلة</div>
                    {contractInfo.hasRecordedDuration ? (
                      <div className="space-y-0.5 text-[11px] font-semibold text-[var(--text)]">
                        {contractInfo.durationDays !== null && (
                          <div className="text-emerald-700 dark:text-emerald-300 font-bold">
                            {contractInfo.durationDays} يوم
                          </div>
                        )}
                        {contractInfo.durationMonths !== null && (
                          <div>
                            {contractInfo.durationMonths}{' '}
                            {contractInfo.durationMonths === 1 ? 'شهر' : 'أشهر'}
                          </div>
                        )}
                        {contractInfo.startDate && (
                          <div className="text-[10px] text-[var(--text-muted)]">
                            من {formatDateArabic(contractInfo.startDate)}
                            {contractInfo.endDate ? ` إلى ${formatDateArabic(contractInfo.endDate)}` : ''}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{NO_CONTRACT_DURATION_LABEL}</span>
                        </span>
                        {contractInfo.workStartDateOnly && (
                          <div className="text-[10px] text-[var(--text-muted)]">
                            بداية العمل: {formatDateArabic(contractInfo.workStartDateOnly)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Per-Department Assignment Block (Mobile / Tablet) */}
                <div className="rounded-xl border border-[var(--border)] bg-slate-50/70 dark:bg-slate-900/40 p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[var(--text)]">
                    <Layers className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span>المسؤولون حسب القسم</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((deptOpt) => {
                      const currentUid = client.departmentAssignments?.[deptOpt.key] || '';
                      const busyKey = `${client.id}:${deptOpt.key}`;
                      const isSavingThis = savingDeptKey === busyKey;
                      return (
                        <div key={deptOpt.key} className="space-y-1">
                          <label
                            htmlFor={`dept-assign-mobile-${client.id}-${deptOpt.key}`}
                            className="flex items-center justify-between text-[11px] font-bold text-[var(--text)]"
                          >
                            <span>{deptOpt.labelAr}</span>
                            <span className="text-[10px] font-normal text-[var(--text-muted)]">
                              {isSavingThis ? (
                                <Loader2 className="w-3 h-3 animate-spin text-indigo-500 inline" />
                              ) : (
                                deptOpt.labelEn
                              )}
                            </span>
                          </label>
                          <select
                            id={`dept-assign-mobile-${client.id}-${deptOpt.key}`}
                            value={currentUid}
                            disabled={isSavingThis || allowedUsers.length === 0}
                            onChange={(e) =>
                              handleDepartmentAssignmentChange(
                                client,
                                deptOpt.key,
                                e.target.value
                              )
                            }
                            aria-label={`مسؤول ${deptOpt.labelAr} للعميل ${client.clientName}`}
                            className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-white dark:bg-slate-900 text-xs font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60 cursor-pointer"
                          >
                            <option value="">{NOT_ASSIGNED_OPTION_LABEL}</option>
                            {allowedUsers.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} — {u.role === 'admin' ? 'Admin' : u.rawRole || u.role}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleOpenTransfer(client)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>نقل المسؤولية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenContractEdit(client)}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-hover)] text-[var(--text)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                    <span>مدة العقد</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TRANSFER MODAL (Step 1: Select User + Department/Role, Step 2: Explicit Confirmation Dialog) */}
      {transferClient &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            dir="rtl"
          >
            <div className="w-full max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-sm sm:text-base font-black text-[var(--text)]">
                    {transferStep === 'select'
                      ? 'نقل مسؤولية العميل'
                      : 'تأكيد نقل مسؤولية العميل'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleCloseTransfer}
                  disabled={isSubmittingTransfer}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {transferStep === 'select' ? (
                <div className="p-5 space-y-4 text-xs">
                  {/* Target Client Banner */}
                  <div className="rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] p-3 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)] font-semibold">العميل</div>
                      <div className="text-sm font-black text-[var(--text)] mt-0.5">
                        {transferClient.clientName}{' '}
                        <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400">
                          ({transferClient.code})
                        </span>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-[10px] text-[var(--text-muted)]">المسؤول الحالي</div>
                      <div className="font-bold text-[var(--text)]">
                        {resolveClientCurrentAssignee(transferClient, allowedUsers, usersMap).name}
                      </div>
                    </div>
                  </div>

                  {/* Select Existing User ONLY */}
                  <div>
                    <label className="block font-bold text-[var(--text)] mb-1.5">
                      اختر المسؤول الجديد (من مستخدمي النظام الفعليين فقط)
                    </label>
                    {allowedUsers.length === 0 ? (
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-semibold">
                        لا يوجد مستخدمون نشطون متاحون للنقل حالياً.
                      </div>
                    ) : (
                      <select
                        value={selectedTargetUserId}
                        onChange={(e) => handleTargetUserChange(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-white dark:bg-slate-900 text-[var(--text)] font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">— اختر مستخدماً —</option>
                        {allowedUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} {u.email ? `(${u.email})` : ''} — {u.role === 'admin' ? 'Admin' : u.role}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Select Department / Role from canonical 6 options */}
                  <div>
                    <label className="block font-bold text-[var(--text)] mb-1.5">
                      القسم / الدور المسؤول للعميل
                    </label>
                    <select
                      value={selectedTargetDeptRole}
                      onChange={(e) =>
                        setSelectedTargetDeptRole(e.target.value as ClientTransferDepartmentRole)
                      }
                      className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-white dark:bg-slate-900 text-[var(--text)] font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {TRANSFER_DEPARTMENT_ROLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.fullLabel}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
                      {['social_media', 'seo', 'media_buying'].includes(selectedTargetDeptRole)
                        ? 'سيتم تحديث مسؤولية مهام هذا القسم فقط لتتبع المسؤول الجديد، مع الحفاظ على نطاق الأقسام الأخرى كما هو.'
                        : 'سيتم تحديث مسؤولية العميل وكافة مهامه لتتبع المسؤول الجديد في الأوبريشن والمتابعة والرئيسية.'}
                    </p>
                  </div>

                  {transferValidationError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold">
                      {transferValidationError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={handleCloseTransfer}
                      className="px-4 py-2 rounded-xl border border-[var(--border)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleProceedToConfirm}
                      disabled={!selectedTargetUserId || allowedUsers.length === 0}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                    >
                      مراجعة وتأكيد النقل
                    </button>
                  </div>
                </div>
              ) : (
                /* Step 2: Confirmation Dialog showing OLD vs NEW assignee & department/role */
                transferConfirmData && (
                  <div className="p-5 space-y-4 text-xs">
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 p-3 text-amber-900 dark:text-amber-200 font-semibold leading-relaxed">
                      يرجى مراجعة بيانات نقل العميل التالية قبل التأكيد. سيتم حفظ التعديل وتسجيله في سجل التدقيق (Audit Log).
                    </div>

                    <div className="rounded-xl border border-[var(--border)] p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)] font-semibold">العميل:</span>
                        <span className="font-black text-sm text-[var(--text)]">
                          {transferConfirmData.clientName} ({transferConfirmData.clientCode})
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)] font-semibold">
                          المهام التي ستتبع المسؤول الجديد:
                        </span>
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {transferConfirmData.affectedTaskCount} / {transferConfirmData.totalTaskCount} مهمة
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* OLD Assignee */}
                      <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/20 p-3 space-y-1">
                        <div className="text-[10px] font-extrabold text-rose-700 dark:text-rose-300">
                          المسؤول السابق (OLD)
                        </div>
                        <div className="text-sm font-black text-[var(--text)]">
                          {transferConfirmData.oldAssignee.name}
                        </div>
                        <div className="text-[11px] font-bold text-[var(--text-muted)]">
                          {transferConfirmData.oldAssignee.departmentLabel}
                        </div>
                      </div>

                      {/* NEW Assignee */}
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-1">
                        <div className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                          المسؤول الجديد (NEW)
                        </div>
                        <div className="text-sm font-black text-[var(--text)]">
                          {transferConfirmData.newAssignee.name}
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          {transferConfirmData.newAssignee.departmentLabel}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => setTransferStep('select')}
                        disabled={isSubmittingTransfer}
                        className="px-3.5 py-2 rounded-xl border border-[var(--border)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
                      >
                        رجوع للتعديل
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCloseTransfer}
                          disabled={isSubmittingTransfer}
                          className="px-4 py-2 rounded-xl border border-[var(--border)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmTransfer}
                          disabled={isSubmittingTransfer}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold cursor-pointer"
                        >
                          {isSubmittingTransfer && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>تأكيد النقل</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ADMIN-ONLY CONTRACT DURATION EDIT MODAL */}
      {contractEditClient &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            dir="rtl"
          >
            <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
                <div className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-amber-500" />
                  <h3 className="text-sm sm:text-base font-black text-[var(--text)]">
                    تعديل مدة العقد المسجّلة
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleCloseContractEdit}
                  disabled={isSavingContract}
                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveContractDuration} className="p-5 space-y-4 text-xs">
                <div className="rounded-xl bg-[var(--surface-hover)] border border-[var(--border)] p-3">
                  <div className="font-black text-sm text-[var(--text)]">
                    {contractEditClient.clientName}{' '}
                    <span className="font-mono text-xs text-indigo-600 dark:text-indigo-400">
                      ({contractEditClient.code})
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    اترك الحقول فارغة إذا لم تكن مدة العقد مسجّلة بعد — لن يتم افتراض أي تواريخ تلقائياً.
                  </p>
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">
                    تاريخ بداية العقد (contractStartDate)
                  </label>
                  <input
                    type="date"
                    value={contractStartInput}
                    onChange={(e) => setContractStartInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-white dark:bg-slate-900 text-[var(--text)] font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">
                    تاريخ نهاية العقد (contractEndDate)
                  </label>
                  <input
                    type="date"
                    value={contractEndInput}
                    onChange={(e) => setContractEndInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-white dark:bg-slate-900 text-[var(--text)] font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[var(--text)] mb-1">
                    مدة العقد بالأيام (contractDurationDays)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={contractDaysInput}
                    onChange={(e) => setContractDaysInput(e.target.value)}
                    placeholder="مثال: 30 أو 90 (اتركه فارغاً إن لم يكن مسجلاً)"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-white dark:bg-slate-900 text-[var(--text)] font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
                  <button
                    type="button"
                    onClick={handleCloseContractEdit}
                    disabled={isSavingContract}
                    className="px-4 py-2 rounded-xl border border-[var(--border)] text-[var(--text)] font-bold hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingContract}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold cursor-pointer"
                  >
                    {isSavingContract && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>حفظ مدة العقد</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};

export default ClientManagementSection;
