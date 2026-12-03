import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Filter,
  Loader2,
  Search,
  ShieldAlert,
  Table2,
  Users,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Client, ClientDepartmentKey } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  getRoleLabelAr,
  isAdminUser,
  resolveEffectiveRole,
} from '../utils/userStatusUtils';
import {
  CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS,
  NOT_ASSIGNED_LABEL_AR,
  TransferCandidateUser,
  filterAllowedTransferUsers,
  getClientDepartmentLabelAr,
  sanitizeClientDepartmentAssignments,
} from '../utils/clientManagement';
import {
  ALL_DEPARTMENT_KEYS,
  ClientReassignmentPlan,
  TRANSFER_SCOPE_OPTIONS,
  TransferScope,
  UNASSIGNED_SOURCE_ID,
  UNASSIGN_TARGET_ID,
  buildClientReassignmentPlan,
  computeTeamTransferSummary,
  describeUserRolesOnClient,
  getClientEffectiveOwnerUid,
  getMatchingClientsForTransfer,
  getTransferScopeLabelAr,
  resolveUserDisplayName,
} from '../utils/bulkTransfer';
import { executeClientReassignment } from '../utils/clientTransfer';
import { writeAuditLog } from '../utils/auditLog';
import { matchesArabicQuery } from '../utils/searchUtils';
import { showArabicErrorToast } from '../utils/errorMessages';

interface AdminClientTransferPageProps {
  clients: Client[];
  existingUsers: TransferCandidateUser[];
  usersMap?: Record<string, string>;
  onSelectClient: (clientId: string) => void;
}

type PageMode = 'bulk' | 'matrix' | 'team';

interface BulkResultSummary {
  movedClients: number;
  updatedTasks: number;
  sourceLabel: string;
  targetLabel: string;
  scopeLabel: string;
}

export const AdminClientTransferPage: React.FC<AdminClientTransferPageProps> = ({
  clients,
  existingUsers,
  usersMap,
  onSelectClient,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const effectiveRole = resolveEffectiveRole(claimRole, profile?.role).role;
  const performedBy = profile?.name || user?.displayName || user?.email || 'مدير النظام';

  const [mode, setMode] = useState<PageMode>('bulk');

  // --- Mode 1: Guided / Bulk Transfer state ---
  const [scope, setScope] = useState<TransferScope>('all');
  const [sourceUserId, setSourceUserId] = useState<string>('');
  const [targetUserId, setTargetUserId] = useState<string>('');
  const [bulkSearch, setBulkSearch] = useState<string>('');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);
  const [isConfirmOpen, setIsConfirmOpen] = useState<boolean>(false);
  const [isExecutingBulk, setIsExecutingBulk] = useState<boolean>(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastBulkSummary, setLastBulkSummary] = useState<BulkResultSummary | null>(null);

  // --- Mode 2: All-Clients Quick Matrix state ---
  const [matrixSearch, setMatrixSearch] = useState<string>('');
  const [matrixCompany, setMatrixCompany] = useState<string>('all');
  const [matrixEmployee, setMatrixEmployee] = useState<string>('all');
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);

  // --- Mode 3: Team Load state ---
  const [teamSearch, setTeamSearch] = useState<string>('');

  const allowedUsers = useMemo(
    () =>
      filterAllowedTransferUsers(existingUsers).sort((a, b) =>
        a.name.localeCompare(b.name, 'ar')
      ),
    [existingUsers]
  );

  const activeClients = useMemo(
    () =>
      clients
        .filter((c) => c && c.isDeleted !== true)
        .sort((a, b) => (a.clientName || '').localeCompare(b.clientName || '', 'ar')),
    [clients]
  );

  const companies = useMemo(() => {
    const set = new Set<string>();
    activeClients.forEach((c) => {
      if (c.companyName && c.companyName.trim()) set.add(c.companyName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [activeClients]);

  const clientsMissingAnyDept = useMemo(() => {
    return activeClients.filter((c) => {
      const deptMap = sanitizeClientDepartmentAssignments(c.departmentAssignments);
      return ALL_DEPARTMENT_KEYS.some((k) => !deptMap[k]);
    }).length;
  }, [activeClients]);

  const currentScopeOption = useMemo(
    () => TRANSFER_SCOPE_OPTIONS.find((o) => o.value === scope) || TRANSFER_SCOPE_OPTIONS[0],
    [scope]
  );

  // Reset target if switching to a scope that does not allow unassigning
  useEffect(() => {
    if (targetUserId === UNASSIGN_TARGET_ID && !currentScopeOption.allowUnassignTarget) {
      setTargetUserId('');
    }
  }, [currentScopeOption.allowUnassignTarget, targetUserId]);

  // Precompute live match counts for every source option under the current scope
  const sourceCountsMap = useMemo(() => {
    const map = new Map<string, number>();
    map.set(
      UNASSIGNED_SOURCE_ID,
      getMatchingClientsForTransfer(
        activeClients,
        UNASSIGNED_SOURCE_ID,
        scope,
        allowedUsers,
        usersMap
      ).length
    );
    for (const u of allowedUsers) {
      map.set(
        u.id,
        getMatchingClientsForTransfer(activeClients, u.id, scope, allowedUsers, usersMap).length
      );
    }
    return map;
  }, [activeClients, scope, allowedUsers, usersMap]);

  // Matching clients for current source + scope
  const matchingClients = useMemo(() => {
    if (!sourceUserId) return [];
    return getMatchingClientsForTransfer(
      activeClients,
      sourceUserId,
      scope,
      allowedUsers,
      usersMap
    );
  }, [activeClients, sourceUserId, scope, allowedUsers, usersMap]);

  const filteredMatchingClients = useMemo(() => {
    if (!bulkSearch.trim()) return matchingClients;
    return matchingClients.filter((c) =>
      matchesArabicQuery(bulkSearch, [c.clientName, c.code, c.companyName, c.accountManager])
    );
  }, [matchingClients, bulkSearch]);

  // Keep selectedClientIds valid whenever matchingClients changes
  useEffect(() => {
    const validSet = new Set(matchingClients.map((c) => c.id));
    setSelectedClientIds((prev) => prev.filter((id) => validSet.has(id)));
  }, [matchingClients]);

  const targetUser = useMemo(
    () => allowedUsers.find((u) => u.id === targetUserId) || null,
    [allowedUsers, targetUserId]
  );

  const isTargetValid = useMemo(() => {
    if (!targetUserId) return false;
    if (targetUserId === UNASSIGN_TARGET_ID) {
      return currentScopeOption.allowUnassignTarget && sourceUserId !== UNASSIGNED_SOURCE_ID;
    }
    if (!targetUser) return false;
    if (sourceUserId && sourceUserId !== UNASSIGNED_SOURCE_ID && targetUser.id === sourceUserId) {
      return false;
    }
    return true;
  }, [targetUserId, targetUser, sourceUserId, currentScopeOption.allowUnassignTarget]);

  // Build live preview plans for every matching client so we can display exact affected task counts
  const previewPlansById = useMemo(() => {
    const map = new Map<string, ClientReassignmentPlan>();
    if (!isTargetValid) return map;
    for (const client of matchingClients) {
      const plan = buildClientReassignmentPlan({
        client,
        sourceUserId,
        targetUserId,
        targetUserName: targetUser ? targetUser.name : null,
        scope,
        existingUsers: allowedUsers,
        usersMap,
      });
      map.set(client.id, plan);
    }
    return map;
  }, [
    isTargetValid,
    matchingClients,
    sourceUserId,
    targetUserId,
    targetUser,
    scope,
    allowedUsers,
    usersMap,
  ]);

  const selectedPlans = useMemo(() => {
    const list: ClientReassignmentPlan[] = [];
    for (const id of selectedClientIds) {
      const plan = previewPlansById.get(id);
      if (plan && plan.hasChanges) {
        list.push(plan);
      }
    }
    return list;
  }, [selectedClientIds, previewPlansById]);

  const totalSelectedAffectedTasks = useMemo(
    () => selectedPlans.reduce((sum, p) => sum + p.affectedTaskCount, 0),
    [selectedPlans]
  );

  const sourceLabelAr = useMemo(() => {
    if (!sourceUserId) return '';
    if (sourceUserId === UNASSIGNED_SOURCE_ID) return 'عملاء بدون تعيين';
    return resolveUserDisplayName(sourceUserId, allowedUsers, usersMap);
  }, [sourceUserId, allowedUsers, usersMap]);

  const targetLabelAr = useMemo(() => {
    if (!targetUserId) return '';
    if (targetUserId === UNASSIGN_TARGET_ID) return `${NOT_ASSIGNED_LABEL_AR} (إلغاء التعيين)`;
    return targetUser?.name || resolveUserDisplayName(targetUserId, allowedUsers, usersMap);
  }, [targetUserId, targetUser, allowedUsers, usersMap]);

  const handleToggleClient = useCallback((clientId: string) => {
    setSelectedClientIds((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]
    );
  }, []);

  const handleToggleSelectAllVisible = useCallback(() => {
    const visibleIds = filteredMatchingClients.map((c) => c.id);
    if (visibleIds.length === 0) return;
    const allSelected = visibleIds.every((id) => selectedClientIds.includes(id));
    if (allSelected) {
      setSelectedClientIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedClientIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  }, [filteredMatchingClients, selectedClientIds]);

  const handleSwapUsers = useCallback(() => {
    if (
      !sourceUserId ||
      sourceUserId === UNASSIGNED_SOURCE_ID ||
      !targetUserId ||
      targetUserId === UNASSIGN_TARGET_ID
    ) {
      return;
    }
    const prevSource = sourceUserId;
    setSourceUserId(targetUserId);
    setTargetUserId(prevSource);
    setSelectedClientIds([]);
  }, [sourceUserId, targetUserId]);

  const handleExecuteBulkTransfer = async () => {
    if (!isAdmin || selectedPlans.length === 0 || !isTargetValid) return;

    setIsExecutingBulk(true);
    setBulkProgress({ done: 0, total: selectedPlans.length });

    let movedCount = 0;
    let totalTasksUpdated = 0;
    const failedNames: string[] = [];
    const scopeLabel = getTransferScopeLabelAr(scope);

    for (let i = 0; i < selectedPlans.length; i++) {
      const plan = selectedPlans[i];
      try {
        const res = await executeClientReassignment({
          plan,
          targetUserId: targetUserId === UNASSIGN_TARGET_ID ? '' : targetUserId,
          targetUserName: targetUser ? targetUser.name : null,
          sourceLabelAr,
          scopeLabelAr: scopeLabel,
          performedBy,
        });

        if (res.changed) {
          movedCount++;
          totalTasksUpdated += res.updatedTaskCount;

          if (user?.uid) {
            const nowIso = new Date().toISOString();
            const movedScopeText = [
              plan.transferWholeClient ? 'whole_client' : '',
              ...plan.changedDepartments,
            ]
              .filter(Boolean)
              .join(',');

            await writeAuditLog({
              actorUid: user.uid,
              actorEmail: user.email || '',
              actorRole: effectiveRole,
              action: plan.transferWholeClient
                ? 'client_transfer'
                : 'client_department_assignment',
              clientId: plan.clientId,
              clientName: plan.clientName,
              field: [
                `client=${plan.clientName} (${plan.clientCode})`,
                `scope=${movedScopeText || scope}`,
                `from=${sourceLabelAr}`,
                `to=${targetLabelAr}`,
                `tasksUpdated=${res.updatedTaskCount}`,
                `at=${nowIso}`,
              ].join(' | '),
              department: scopeLabel,
            });
          }
        }
      } catch (err) {
        console.error('Bulk client transfer failed for client:', plan.clientId, err);
        failedNames.push(plan.clientName);
      }
      setBulkProgress({ done: i + 1, total: selectedPlans.length });
    }

    setIsExecutingBulk(false);
    setBulkProgress(null);
    setIsConfirmOpen(false);
    setSelectedClientIds([]);

    if (movedCount > 0) {
      setLastBulkSummary({
        movedClients: movedCount,
        updatedTasks: totalTasksUpdated,
        sourceLabel: sourceLabelAr,
        targetLabel: targetLabelAr,
        scopeLabel,
      });
      toast.success(
        `تم نقل ${movedCount} عميل${totalTasksUpdated > 0 ? ` وتحديث ${totalTasksUpdated} مهمة` : ''} بنجاح.`
      );
    }

    if (failedNames.length > 0) {
      toast.error(`تعذر نقل ${failedNames.length} عميل: ${failedNames.slice(0, 3).join('، ')}`);
    }
  };

  // --- Mode 2: Matrix cell update ---
  const handleMatrixCellChange = async (
    client: Client,
    slot: 'whole_client' | ClientDepartmentKey,
    nextUid: string
  ) => {
    if (!isAdmin) return;
    const cellKey = `${client.id}:${slot}`;
    if (savingCellKey) return;

    const currentOwnerUid = getClientEffectiveOwnerUid(client, allowedUsers, usersMap);
    const currentDeptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);

    if (slot === 'whole_client') {
      if (!nextUid || nextUid === currentOwnerUid) return;
    } else {
      const currentSlotUid = currentDeptMap[slot] || '';
      if (nextUid === currentSlotUid) return;
    }

    const nextUser = nextUid ? allowedUsers.find((u) => u.id === nextUid) || null : null;
    if (nextUid && !nextUser) {
      toast.error('الموظف المختار غير متاح ضمن المستخدمين النشطين.');
      return;
    }

    const oldUid = slot === 'whole_client' ? currentOwnerUid : currentDeptMap[slot] || '';
    const oldName = oldUid
      ? resolveUserDisplayName(oldUid, allowedUsers, usersMap)
      : NOT_ASSIGNED_LABEL_AR;

    const plan = buildClientReassignmentPlan({
      client,
      sourceUserId: oldUid || UNASSIGNED_SOURCE_ID,
      targetUserId: nextUid || UNASSIGN_TARGET_ID,
      targetUserName: nextUser ? nextUser.name : null,
      scope: slot,
      existingUsers: allowedUsers,
      usersMap,
    });

    if (!plan.hasChanges) return;

    const scopeLabel =
      slot === 'whole_client'
        ? 'المسؤول الكلي للعميل'
        : getClientDepartmentLabelAr(slot);

    setSavingCellKey(cellKey);
    try {
      const res = await executeClientReassignment({
        plan,
        targetUserId: nextUid,
        targetUserName: nextUser ? nextUser.name : null,
        sourceLabelAr: oldName,
        scopeLabelAr: scopeLabel,
        performedBy,
      });

      if (user?.uid) {
        const nowIso = new Date().toISOString();
        await writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action:
            slot === 'whole_client' ? 'client_transfer' : 'client_department_assignment',
          clientId: client.id,
          clientName: client.clientName,
          field: [
            `client=${client.clientName} (${client.code})`,
            `slot=${slot}`,
            `from=${oldName}`,
            `to=${nextUser ? nextUser.name : NOT_ASSIGNED_LABEL_AR}`,
            `tasksUpdated=${res.updatedTaskCount}`,
            `at=${nowIso}`,
          ].join(' | '),
          department: scopeLabel,
        });
      }

      toast.success(
        `تم تحديث ${scopeLabel} للعميل "${client.clientName}"${
          res.updatedTaskCount > 0 ? ` (${res.updatedTaskCount} مهمة)` : ''
        }.`
      );
    } catch (err) {
      console.error('Matrix assignment update failed:', err);
      showArabicErrorToast(err, { context: 'save' });
    } finally {
      setSavingCellKey(null);
    }
  };

  const filteredMatrixClients = useMemo(() => {
    return activeClients.filter((client) => {
      if (matrixCompany !== 'all' && (client.companyName || '').trim() !== matrixCompany) {
        return false;
      }
      if (matrixEmployee !== 'all') {
        const ownerUid = getClientEffectiveOwnerUid(client, allowedUsers, usersMap);
        const deptMap = sanitizeClientDepartmentAssignments(client.departmentAssignments);
        if (matrixEmployee === UNASSIGNED_SOURCE_ID) {
          const hasMissing = !ownerUid || ALL_DEPARTMENT_KEYS.some((k) => !deptMap[k]);
          if (!hasMissing) return false;
        } else {
          const isAssigned =
            ownerUid === matrixEmployee ||
            ALL_DEPARTMENT_KEYS.some((k) => deptMap[k] === matrixEmployee);
          if (!isAssigned) return false;
        }
      }
      if (matrixSearch.trim()) {
        return matchesArabicQuery(matrixSearch, [
          client.clientName,
          client.code,
          client.companyName,
          client.accountManager,
        ]);
      }
      return true;
    });
  }, [activeClients, matrixCompany, matrixEmployee, matrixSearch, allowedUsers, usersMap]);

  // --- Mode 3: Team Summary ---
  const teamSummary = useMemo(
    () => computeTeamTransferSummary(activeClients, allowedUsers, usersMap),
    [activeClients, allowedUsers, usersMap]
  );

  const filteredTeamSummary = useMemo(() => {
    if (!teamSearch.trim()) return teamSummary;
    return teamSummary.filter((row) =>
      matchesArabicQuery(teamSearch, [
        row.user.name,
        row.user.email,
        getRoleLabelAr(row.user.role),
      ])
    );
  }, [teamSummary, teamSearch]);

  const jumpToTransferFromUser = useCallback(
    (uid: string, initialScope: TransferScope = 'all') => {
      setScope(initialScope);
      setSourceUserId(uid);
      setTargetUserId('');
      setBulkSearch('');
      setLastBulkSummary(null);
      const matched = getMatchingClientsForTransfer(
        activeClients,
        uid,
        initialScope,
        allowedUsers,
        usersMap
      );
      setSelectedClientIds(matched.map((c) => c.id));
      setMode('bulk');
    },
    [activeClients, allowedUsers, usersMap]
  );

  // Strict Admin Gate
  if (!isAdmin) {
    return (
      <div
        dir="rtl"
        className="mx-auto max-w-xl rounded-2xl border border-rose-200/80 bg-white p-8 text-center dark:border-rose-900/50 dark:bg-[#111318]"
      >
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          صلاحية مدير النظام مطلوبة
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          صفحة نقل وتوزيع العملاء بين الموظفين والأقسام مخصصة لمدير النظام فقط.
        </p>
      </div>
    );
  }

  const allVisibleSelected =
    filteredMatchingClients.length > 0 &&
    filteredMatchingClients.every((c) => selectedClientIds.includes(c.id));

  return (
    <div dir="rtl" className="space-y-5">
      {/* Page Header + Segmented Mode Switcher */}
      <section className="rounded-2xl border border-slate-200/80 bg-[var(--surface)] p-5 dark:border-slate-800">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <ArrowLeftRight className="h-4 w-4" />
              </div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">
                مركز نقل وتوزيع العملاء
              </h1>
            </div>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              انقل العملاء بالكامل أو انقل قسماً محدداً (أكونت، سوشيال ميديا، سيو، ميديا باينج) من موظف لآخر مع تحديث المهام والصلاحيات تلقائياً.
            </p>
          </div>

          {/* Inline Key Counts */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200/70 pt-3 text-sm dark:border-slate-800 lg:border-t-0 lg:pt-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {activeClients.length}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                عميل نشط
              </span>
            </div>
            <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-800 sm:inline-block" />
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                {allowedUsers.length}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                موظف نشط
              </span>
            </div>
            <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-800 sm:inline-block" />
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                {clientsMissingAnyDept}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ينقصه تعيين قسم
              </span>
            </div>
          </div>
        </div>

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="أوضاع نقل العملاء"
          className="mt-5 inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900/70"
        >
          <button
            role="tab"
            aria-selected={mode === 'bulk'}
            onClick={() => setMode('bulk')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
              mode === 'bulk'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
            <span>نقل من موظف / قسم</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === 'matrix'}
            onClick={() => setMode('matrix')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
              mode === 'matrix'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Table2 className="h-3.5 w-3.5 shrink-0" />
            <span>جدول التوزيع السريع</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === 'team'}
            onClick={() => setMode('team')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
              mode === 'team'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>حمل كل موظف</span>
          </button>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* MODE 1: GUIDED / BULK TRANSFER                                        */}
      {/* ===================================================================== */}
      {mode === 'bulk' && (
        <div className="space-y-4">
          {lastBulkSummary && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <span className="font-bold">
                    تم نقل{' '}
                    <span className="font-mono tabular-nums">{lastBulkSummary.movedClients}</span>{' '}
                    عميل بنجاح
                  </span>
                  <span className="mx-1.5 text-emerald-600/70 dark:text-emerald-400/70">·</span>
                  <span>
                    النطاق: {lastBulkSummary.scopeLabel} · من {lastBulkSummary.sourceLabel} إلى{' '}
                    {lastBulkSummary.targetLabel}
                    {lastBulkSummary.updatedTasks > 0
                      ? ` · تحديث ${lastBulkSummary.updatedTasks} مهمة`
                      : ''}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setLastBulkSummary(null)}
                className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                aria-label="إغلاق الرسالة"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Transfer Configuration Panel */}
          <section className="rounded-2xl border border-slate-200/80 bg-[var(--surface)] p-5 dark:border-slate-800 space-y-5">
            {/* Step 1: Scope */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  1. اختر نطاق النقل (الأكونت بالكامل أو قسم محدد)
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {TRANSFER_SCOPE_OPTIONS.map((opt) => {
                  const active = scope === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setScope(opt.value);
                        setSelectedClientIds([]);
                      }}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500/60'
                      }`}
                    >
                      {opt.labelAr}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {currentScopeOption.descriptionAr}
              </p>
            </div>

            {/* Step 2: Source -> Target */}
            <div className="grid grid-cols-1 items-end gap-3 border-t border-slate-200/70 pt-4 dark:border-slate-800 md:grid-cols-[1fr_auto_1fr]">
              <div>
                <label
                  htmlFor="transfer-source-select"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  2. نقل من (الموظف الحالي أو بدون تعيين)
                </label>
                <select
                  id="transfer-source-select"
                  value={sourceUserId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSourceUserId(val);
                    if (val && val === targetUserId) {
                      setTargetUserId('');
                    }
                    setSelectedClientIds([]);
                  }}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">اختر الموظف أو المصدر...</option>
                  <option value={UNASSIGNED_SOURCE_ID}>
                    غير معيّن — عملاء بدون مسؤول ({sourceCountsMap.get(UNASSIGNED_SOURCE_ID) ?? 0})
                  </option>
                  {allowedUsers.map((u) => {
                    const count = sourceCountsMap.get(u.id) ?? 0;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.name} ({getRoleLabelAr(u.role)}) — {count} عميل
                      </option>
                    );
                  })}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSwapUsers}
                disabled={
                  !sourceUserId ||
                  sourceUserId === UNASSIGNED_SOURCE_ID ||
                  !targetUserId ||
                  targetUserId === UNASSIGN_TARGET_ID
                }
                title="تبديل المصدر والوجهة"
                aria-label="تبديل المصدر والوجهة"
                className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-indigo-300 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 md:inline-flex"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>

              <div>
                <label
                  htmlFor="transfer-target-select"
                  className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  3. نقل إلى (الموظف المستلم)
                </label>
                <select
                  id="transfer-target-select"
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">اختر الموظف الجديد...</option>
                  {currentScopeOption.allowUnassignTarget &&
                    sourceUserId !== UNASSIGNED_SOURCE_ID && (
                      <option value={UNASSIGN_TARGET_ID}>
                        إلغاء التعيين (ترك القسم بدون مسؤول)
                      </option>
                    )}
                  {allowedUsers
                    .filter((u) => u.id !== sourceUserId)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({getRoleLabelAr(u.role)})
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </section>

          {/* Step 3: Matching Clients Checklist Table */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-[var(--surface)] dark:border-slate-800">
            <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  العملاء المطابقون
                </h2>
                <span className="font-mono text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400">
                  {matchingClients.length} عميل
                  {selectedClientIds.length > 0 ? ` · محدد ${selectedClientIds.length}` : ''}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {matchingClients.length > 0 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={bulkSearch}
                      onChange={(e) => setBulkSearch(e.target.value)}
                      placeholder="بحث باسم العميل أو الكود..."
                      className="h-9 w-52 rounded-xl border border-slate-200 bg-white pr-8 pl-3 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <button
                  type="button"
                  disabled={!isTargetValid || selectedPlans.length === 0 || isExecutingBulk}
                  onClick={() => setIsConfirmOpen(true)}
                  className="inline-flex h-9 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-bold text-white whitespace-nowrap transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    مراجعة وتنفيذ النقل
                    {selectedPlans.length > 0 ? ` (${selectedPlans.length})` : ''}
                  </span>
                </button>
              </div>
            </div>

            {!sourceUserId ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  اختر الموظف المصدر من الأعلى لعرض عملائه القابلين للنقل.
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  يمكنك أيضاً اختيار "غير معيّن" لتوزيع العملاء الذين لا يوجد لهم مسؤول في أي قسم.
                </p>
              </div>
            ) : matchingClients.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  لا يوجد عملاء مطابقون لهذا المصدر ضمن نطاق "{currentScopeOption.shortLabelAr}".
                </p>
                {scope !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-indigo-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400"
                  >
                    عرض كل عملاء هذا الموظف في جميع الأقسام
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-right text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                      <th className="w-11 px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={handleToggleSelectAllVisible}
                          aria-label="تحديد جميع العملاء الظاهرين"
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                      </th>
                      <th className="px-4 py-3">العميل</th>
                      <th className="px-4 py-3">الدور الحالي للمصدر</th>
                      <th className="px-4 py-3">توزيع الأقسام الحالي</th>
                      <th className="px-4 py-3 text-center">المهام المتأثرة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                    {filteredMatchingClients.map((client) => {
                      const isChecked = selectedClientIds.includes(client.id);
                      const rolesOnClient = describeUserRolesOnClient(
                        client,
                        sourceUserId,
                        allowedUsers,
                        usersMap
                      );
                      const deptMap = sanitizeClientDepartmentAssignments(
                        client.departmentAssignments
                      );
                      const ownerUid = getClientEffectiveOwnerUid(client, allowedUsers, usersMap);
                      const ownerName = resolveUserDisplayName(ownerUid, allowedUsers, usersMap);
                      const plan = previewPlansById.get(client.id);

                      return (
                        <tr
                          key={client.id}
                          onClick={() => handleToggleClient(client.id)}
                          className={`cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-indigo-50/50 dark:bg-indigo-950/25'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/40'
                          }`}
                        >
                          <td
                            className="px-4 py-3 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleClient(client.id)}
                              aria-label={`تحديد العميل ${client.clientName}`}
                              className="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {client.clientName}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectClient(client.id);
                                }}
                                title="فتح ملف العميل"
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono tabular-nums">{client.code}</span>
                              {client.companyName ? ` · ${client.companyName}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                            {rolesOnClient.length > 0 ? rolesOnClient.join(' · ') : '—'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                              <span>
                                <strong className="text-slate-700 dark:text-slate-300">
                                  الأكونت:
                                </strong>{' '}
                                {ownerName}
                              </span>
                              <span>
                                <strong className="text-slate-700 dark:text-slate-300">
                                  سوشيال:
                                </strong>{' '}
                                {resolveUserDisplayName(
                                  deptMap.social_media,
                                  allowedUsers,
                                  usersMap
                                )}
                              </span>
                              <span>
                                <strong className="text-slate-700 dark:text-slate-300">سيو:</strong>{' '}
                                {resolveUserDisplayName(deptMap.seo, allowedUsers, usersMap)}
                              </span>
                              <span>
                                <strong className="text-slate-700 dark:text-slate-300">
                                  ميديا:
                                </strong>{' '}
                                {resolveUserDisplayName(
                                  deptMap.media_buying,
                                  allowedUsers,
                                  usersMap
                                )}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300">
                            {plan ? `${plan.affectedTaskCount} / ${plan.totalTaskCount}` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 2: QUICK ALL-CLIENTS MATRIX                                      */}
      {/* ===================================================================== */}
      {mode === 'matrix' && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-[var(--surface)] dark:border-slate-800">
          <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="بحث باسم العميل أو الكود..."
                  className="h-9 w-56 rounded-xl border border-slate-200 bg-white pr-8 pl-3 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="inline-flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                <select
                  value={matrixCompany}
                  onChange={(e) => setMatrixCompany(e.target.value)}
                  aria-label="تصفية حسب الشركة"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">كل الشركات</option>
                  {companies.map((comp) => (
                    <option key={comp} value={comp}>
                      {comp}
                    </option>
                  ))}
                </select>
              </div>

              <select
                value={matrixEmployee}
                onChange={(e) => setMatrixEmployee(e.target.value)}
                aria-label="تصفية حسب الموظف"
                className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">كل الموظفين</option>
                <option value={UNASSIGNED_SOURCE_ID}>عملاء ينقصهم تعيين قسم</option>
                {allowedUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              عرض{' '}
              <span className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {filteredMatrixClients.length}
              </span>{' '}
              من{' '}
              <span className="font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {activeClients.length}
              </span>{' '}
              عميل · أي تغيير يُحفظ فوراً في قاعدة البيانات
            </div>
          </div>

          {filteredMatrixClients.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              لا توجد نتائج مطابقة للفلاتر الحالية.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/70 font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                    <th className="w-[220px] px-4 py-3">العميل</th>
                    <th className="px-3 py-3">المسؤول الكلي (الأكونت)</th>
                    {CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((opt) => (
                      <th key={opt.key} className="px-3 py-3">
                        {opt.labelAr}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                  {filteredMatrixClients.map((client) => {
                    const ownerUid = getClientEffectiveOwnerUid(client, allowedUsers, usersMap);
                    const deptMap = sanitizeClientDepartmentAssignments(
                      client.departmentAssignments
                    );
                    const ownerCellKey = `${client.id}:whole_client`;

                    return (
                      <tr
                        key={client.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-900/35"
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onSelectClient(client.id)}
                            className="text-right font-bold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                          >
                            {client.clientName}
                          </button>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono tabular-nums">{client.code}</span>
                            {client.companyName ? ` · ${client.companyName}` : ''}
                          </div>
                        </td>

                        {/* Whole-Client Owner Cell */}
                        <td className="px-3 py-2.5">
                          <div className="relative flex items-center gap-1.5">
                            <select
                              value={ownerUid}
                              disabled={savingCellKey !== null}
                              onChange={(e) =>
                                handleMatrixCellChange(client, 'whole_client', e.target.value)
                              }
                              aria-label={`المسؤول الكلي للعميل ${client.clientName}`}
                              className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              {!ownerUid && <option value="">{NOT_ASSIGNED_LABEL_AR}</option>}
                              {ownerUid && !allowedUsers.some((u) => u.id === ownerUid) && (
                                <option value={ownerUid}>
                                  {resolveUserDisplayName(ownerUid, allowedUsers, usersMap)}
                                </option>
                              )}
                              {allowedUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name}
                                </option>
                              ))}
                            </select>
                            {savingCellKey === ownerCellKey && (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
                            )}
                          </div>
                        </td>

                        {/* 4 Department Cells */}
                        {CLIENT_DEPARTMENT_ASSIGNMENT_OPTIONS.map((opt) => {
                          const currentVal = deptMap[opt.key] || '';
                          const cellKey = `${client.id}:${opt.key}`;
                          return (
                            <td key={opt.key} className="px-3 py-2.5">
                              <div className="relative flex items-center gap-1.5">
                                <select
                                  value={currentVal}
                                  disabled={savingCellKey !== null}
                                  onChange={(e) =>
                                    handleMatrixCellChange(client, opt.key, e.target.value)
                                  }
                                  aria-label={`${opt.labelAr} للعميل ${client.clientName}`}
                                  className={`h-8 w-full rounded-lg border px-2 text-xs font-medium outline-none focus:border-indigo-500 disabled:opacity-60 ${
                                    currentVal
                                      ? 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                                      : 'border-dashed border-slate-300 bg-slate-50/70 text-slate-500 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400'
                                  }`}
                                >
                                  <option value="">{NOT_ASSIGNED_LABEL_AR}</option>
                                  {currentVal &&
                                    !allowedUsers.some((u) => u.id === currentVal) && (
                                      <option value={currentVal}>
                                        {resolveUserDisplayName(currentVal, allowedUsers, usersMap)}
                                      </option>
                                    )}
                                  {allowedUsers.map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.name}
                                    </option>
                                  ))}
                                </select>
                                {savingCellKey === cellKey && (
                                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600" />
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODE 3: TEAM WORKLOAD & ONE-CLICK TRANSFER                            */}
      {/* ===================================================================== */}
      {mode === 'team' && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-[var(--surface)] dark:border-slate-800">
          <div className="flex flex-col gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                توزيع العملاء على فريق العمل
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                اضغط على أي رقم لنقل عملاء ذلك القسم مباشرة، أو استخدم زر "نقل عملائه" لنقل كل عهدة الموظف.
              </p>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={teamSearch}
                onChange={(e) => setTeamSearch(e.target.value)}
                placeholder="بحث باسم الموظف أو الدور..."
                className="h-9 w-56 rounded-xl border border-slate-200 bg-white pr-8 pl-3 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <th className="px-5 py-3">الموظف</th>
                  <th className="px-3 py-3 text-center">المسؤول الكلي</th>
                  <th className="px-3 py-3 text-center">أكونت مانجمنت</th>
                  <th className="px-3 py-3 text-center">سوشيال ميديا</th>
                  <th className="px-3 py-3 text-center">سيو</th>
                  <th className="px-3 py-3 text-center">ميديا باينج</th>
                  <th className="px-3 py-3 text-center">إجمالي العملاء</th>
                  <th className="px-5 py-3 text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {filteredTeamSummary.map((row) => (
                  <tr
                    key={row.user.id}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-900/35"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {row.user.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {getRoleLabelAr(row.user.role)}
                        {row.user.email ? ` · ${row.user.email}` : ''}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 text-center">
                      <CountJumpButton
                        count={row.wholeClientCount}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'whole_client')}
                        title="نقل العملاء الذين يديرهم كمسؤول كلي"
                      />
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <CountJumpButton
                        count={row.accountManagerCount}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'whole_client')}
                        title="نقل عملاء الأكونت مانجمنت"
                      />
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <CountJumpButton
                        count={row.socialMediaCount}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'social_media')}
                        title="نقل عملاء السوشيال ميديا فقط"
                      />
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <CountJumpButton
                        count={row.seoCount}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'seo')}
                        title="نقل عملاء السيو فقط"
                      />
                    </td>
                    <td className="px-3 py-3.5 text-center">
                      <CountJumpButton
                        count={row.mediaBuyingCount}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'media_buying')}
                        title="نقل عملاء الميديا باينج فقط"
                      />
                    </td>
                    <td className="px-3 py-3.5 text-center font-mono text-sm font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                      {row.totalDistinctClients}
                    </td>
                    <td className="px-5 py-3.5 text-left">
                      <button
                        type="button"
                        disabled={row.totalDistinctClients === 0}
                        onClick={() => jumpToTransferFromUser(row.user.id, 'all')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-600 whitespace-nowrap transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400 dark:hover:border-indigo-500/60"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                        <span>نقل عملائه</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* BULK TRANSFER CONFIRMATION MODAL                                      */}
      {/* ===================================================================== */}
      {isConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => !isExecutingBulk && setIsConfirmOpen(false)}
        >
          <div
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#12141a]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-50">
                  تأكيد نقل العملاء
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  راجع التفاصيل التالية قبل حفظ التغييرات في قاعدة البيانات.
                </p>
              </div>
              {!isExecutingBulk && (
                <button
                  type="button"
                  onClick={() => setIsConfirmOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">نطاق النقل</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {getTransferScopeLabelAr(scope)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">من</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {sourceLabelAr}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">إلى</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  {targetLabelAr}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">عدد العملاء والمهام</span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedPlans.length} عميل · {totalSelectedAffectedTasks} مهمة متأثرة
                </span>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                العملاء المشمولون في العملية:
              </div>
              <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200/80 divide-y divide-slate-100 dark:border-slate-800 dark:divide-slate-800/70">
                {selectedPlans.map((plan) => (
                  <div
                    key={plan.clientId}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {plan.clientName}{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        ({plan.clientCode})
                      </span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {plan.affectedTaskCount} مهمة
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {isExecutingBulk && bulkProgress && (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs font-bold text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span className="font-mono tabular-nums">
                  جاري تنفيذ النقل ({bulkProgress.done} / {bulkProgress.total})...
                </span>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isExecutingBulk}
                onClick={() => setIsConfirmOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isExecutingBulk}
                onClick={handleExecuteBulkTransfer}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {isExecutingBulk ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>تأكيد وتنفيذ النقل</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface CountJumpButtonProps {
  count: number;
  onClick: () => void;
  title: string;
}

const CountJumpButton: React.FC<CountJumpButtonProps> = ({ count, onClick, title }) => {
  if (count === 0) {
    return (
      <span className="font-mono text-xs tabular-nums text-slate-300 dark:text-slate-700">0</span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="inline-flex min-w-7 items-center justify-center rounded-lg px-2 py-1 font-mono text-xs font-bold tabular-nums text-indigo-700 transition-colors hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
    >
      {count}
    </button>
  );
};
