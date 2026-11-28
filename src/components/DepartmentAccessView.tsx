import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import {
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  Users,
  Lock,
  FlaskConical,
  Save,
} from 'lucide-react';
import { db } from '../firebase';
import { Client, DepartmentAssignment, DepartmentId } from '../types';
import { useAuth } from '../context/AuthContext';
import { getRoleLabelAr, isAdminUser, mapLegacyRole } from '../utils/userStatusUtils';
import {
  DEPARTMENT_IDS,
  DEPARTMENT_META,
  getClientDisplayLabelById,
  resolveDepartmentClientOptions,
} from '../utils/departmentScope';

interface DepartmentAccessViewProps {
  clients: Client[];
}

interface DirectoryUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface DraftState {
  department: DepartmentId;
  clientIds: string[];
}

function formatIsoShort(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const DepartmentAccessView: React.FC<DepartmentAccessViewProps> = ({ clients }) => {
  const {
    user,
    profile,
    claimRole,
    departmentAssignments,
    savePendingDepartmentAssignment,
    approveDepartmentAssignment,
    rejectOrRevokeDepartmentAssignment,
  } = useAuth();

  const isAdmin = isAdminUser(user, profile, claimRole);
  const [liveUsers, setLiveUsers] = useState<DirectoryUserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [activeTab, setActiveTab] = useState<'manage' | 'pending' | 'approved'>('manage');
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);

  const clientOptions = useMemo(() => resolveDepartmentClientOptions(clients), [clients]);

  // Read-only fetch of existing Firestore users (ZERO writes, ZERO user creation)
  useEffect(() => {
    if (!isAdmin) {
      setLoadingUsers(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingUsers(true);
      try {
        const snap = await getDocs(collection(db, 'users'));
        if (cancelled) return;
        const rows: DirectoryUserRow[] = snap.docs.map((d) => {
          const data = d.data() as any;
          return {
            id: d.id,
            name: data.name || data.email || 'مستخدم بدون اسم',
            email: data.email || '',
            role: mapLegacyRole(data.role),
          };
        });
        setLiveUsers(rows);
      } catch (err) {
        console.warn('Could not load existing users (preview read-only):', err);
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const getDraft = (userId: string): DraftState => {
    if (drafts[userId]) return drafts[userId];
    const existing = departmentAssignments[userId];
    if (existing) {
      return {
        department: existing.department,
        clientIds: [...existing.clientIds],
      };
    }
    return {
      department: 'social_media',
      clientIds: [],
    };
  };

  const updateDraftDepartment = (userId: string, department: DepartmentId) => {
    const current = getDraft(userId);
    setDrafts((prev) => ({
      ...prev,
      [userId]: { ...current, department },
    }));
  };

  const toggleDraftClient = (userId: string, clientId: string) => {
    const current = getDraft(userId);
    const exists = current.clientIds.includes(clientId);
    const nextClientIds = exists
      ? current.clientIds.filter((id) => id !== clientId)
      : [...current.clientIds, clientId];
    setDrafts((prev) => ({
      ...prev,
      [userId]: { ...current, clientIds: nextClientIds },
    }));
  };

  const handleSaveAsPending = (row: DirectoryUserRow) => {
    const draft = getDraft(row.id);
    if (draft.clientIds.length === 0) {
      setFeedbackBanner({
        type: 'warning',
        text: 'يرجى اختيار عميل واحد على الأقل قبل الحفظ كمعلّق (Select at least one client).',
      });
      return;
    }
    savePendingDepartmentAssignment(row.id, draft.department, draft.clientIds);
    setFeedbackBanner({
      type: 'info',
      text: `تم حفظ صلاحية "${row.name}" بحالة «بانتظار الموافقة (Pending)» في ذاكرة المعاينة المحلية. اضغط «اعتماد» لتفعيلها.`,
    });
  };

  const handleApprove = (row: DirectoryUserRow) => {
    const existing = departmentAssignments[row.id];
    if (!existing) {
      setFeedbackBanner({
        type: 'warning',
        text: 'احفظ الصلاحية كمعلّق أولاً قبل الاعتماد (Save as Pending first).',
      });
      return;
    }
    approveDepartmentAssignment(row.id);
    setFeedbackBanner({
      type: 'success',
      text: `تم اعتماد صلاحية "${row.name}" لقسم ${DEPARTMENT_META[existing.department].fullLabel} (في ذاكرة المعاينة فقط).`,
    });
  };

  const handleRejectOrRevoke = (row: DirectoryUserRow) => {
    rejectOrRevokeDepartmentAssignment(row.id);
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setFeedbackBanner({
      type: 'info',
      text: `تم رفض / إلغاء صلاحية "${row.name}" (سيظهر له شاشة انتظار الموافقة بدون بيانات).`,
    });
  };

  const pendingEntries = useMemo(() => {
    return liveUsers
      .map((row) => ({ row, assignment: departmentAssignments[row.id] }))
      .filter(
        (entry): entry is { row: DirectoryUserRow; assignment: DepartmentAssignment } =>
          Boolean(entry.assignment && entry.assignment.status === 'pending')
      );
  }, [liveUsers, departmentAssignments]);

  const approvedEntries = useMemo(() => {
    return liveUsers
      .map((row) => ({ row, assignment: departmentAssignments[row.id] }))
      .filter(
        (entry): entry is { row: DirectoryUserRow; assignment: DepartmentAssignment } =>
          Boolean(entry.assignment && entry.assignment.status === 'approved')
      );
  }, [liveUsers, departmentAssignments]);

  // Hard Admin-only guard
  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto py-16 px-4 text-center" dir="rtl">
        <div className="bg-white dark:bg-[#18181B] border border-rose-200 dark:border-rose-500/30 rounded-2xl p-8 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-black text-slate-900 dark:text-[#FAFAFA] mb-2">
            صلاحيات الأقسام متاحة للمدير فقط (Admin Only)
          </h2>
          <p className="text-sm text-slate-500 dark:text-[#A1A1AA]">
            لا تملك صلاحية عرض أو تعديل تخصيصات الأقسام والعملاء.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header + Preview-only safety notice */}
      <div className="bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-black text-slate-900 dark:text-[#FAFAFA]">
                  صلاحيات الأقسام (Department Access)
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  <FlaskConical className="w-3.5 h-3.5" />
                  معاينة محلية فقط (Preview-Local In-Memory)
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-[#A1A1AA] mt-1">
                تحديد قسم واحد لكل موظف أو رئيس قسم والعملاء المخصّصين له، مع اشتراط موافقة المدير (أحمد) قبل ظهور أي بيانات.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-center">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">بانتظار الموافقة (Pending)</div>
              <div className="text-lg font-black text-amber-900 dark:text-amber-200">{pendingEntries.length}</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-center">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">معتمدة (Approved)</div>
              <div className="text-lg font-black text-emerald-900 dark:text-emerald-200">{approvedEntries.length}</div>
            </div>
          </div>
        </div>

        <div className="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-[#09090B] border border-slate-200 dark:border-[#27272A] text-xs text-slate-600 dark:text-[#A1A1AA] flex flex-wrap items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            <strong>حماية البيانات الحية:</strong> جميع التعديلات هنا تُحفظ في الذاكرة المحلية للمعاينة فقط — لا يتم كتابة أي بيانات إلى Firestore الحي ولا يتم إنشاء أي حسابات Firebase Auth.
          </span>
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : feedbackBanner.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
              : 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-xs font-bold underline cursor-pointer shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Navigation Tabs: Manage / Pending / Approved */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-[#27272A] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('manage')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'manage'
              ? 'bg-slate-900 dark:bg-indigo-600 text-white'
              : 'bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#202024]'
          }`}
        >
          <Users className="w-4 h-4" />
          تخصيص المستخدمين (Assign Users)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('pending')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'pending'
              ? 'bg-amber-600 text-white'
              : 'bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#202024]'
          }`}
        >
          <Clock className="w-4 h-4" />
          بانتظار الموافقة (Pending)
          <span className="px-1.5 py-0.5 rounded-md text-xs bg-black/10">{pendingEntries.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('approved')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'approved'
              ? 'bg-emerald-600 text-white'
              : 'bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#202024]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          معتمدة (Approved)
          <span className="px-1.5 py-0.5 rounded-md text-xs bg-black/10">{approvedEntries.length}</span>
        </button>
      </div>

      {/* Tab 1: Assign / Edit Existing Users */}
      {activeTab === 'manage' && (
        <div className="space-y-4">
          {loadingUsers ? (
            <div className="p-4 rounded-xl bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-sm text-slate-500 dark:text-[#A1A1AA]">
              جاري قراءة قائمة المستخدمين الحاليين (قراءة فقط)...
            </div>
          ) : liveUsers.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-center text-sm text-slate-500 dark:text-[#A1A1AA]">
              لا يوجد مستخدمون مسجلون حالياً لعرضهم.
            </div>
          ) : (
            liveUsers.map((row) => {
              const assignment = departmentAssignments[row.id];
              const draft = getDraft(row.id);
              const isRowAdmin = row.role === 'admin';

              return (
                <div
                  key={row.id}
                  className="bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-slate-900 dark:text-[#FAFAFA]">{row.name}</h3>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-[#27272A] text-slate-700 dark:text-slate-200">
                          {getRoleLabelAr(row.role)}
                        </span>

                        {assignment?.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            معتمدة (Approved)
                          </span>
                        )}
                        {assignment?.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            <Clock className="w-3 h-3" />
                            بانتظار الموافقة (Pending)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#A1A1AA] mt-0.5" dir="ltr">
                        {row.email || row.id}
                      </div>
                    </div>

                    {isRowAdmin && (
                      <span className="text-xs font-bold text-slate-500 dark:text-[#A1A1AA] bg-slate-50 dark:bg-[#09090B] border border-slate-200 dark:border-[#27272A] px-3 py-1.5 rounded-lg">
                        المدير (Admin) يرى جميع الأقسام والعملاء تلقائياً
                      </span>
                    )}
                  </div>

                  {!isRowAdmin && (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-[#27272A]">
                        {/* Single Department Picker */}
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                            القسم الواحد المسموح به (Select ONE Department)
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {DEPARTMENT_IDS.map((deptId) => {
                              const meta = DEPARTMENT_META[deptId];
                              const selected = draft.department === deptId;
                              return (
                                <button
                                  key={deptId}
                                  type="button"
                                  onClick={() => updateDraftDepartment(row.id, deptId)}
                                  className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all text-right cursor-pointer ${
                                    selected
                                      ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-500 shadow-sm'
                                      : 'bg-slate-50 dark:bg-[#09090B] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#27272A] hover:bg-slate-100 dark:hover:bg-[#202024]'
                                  }`}
                                >
                                  <div>{meta.labelAr}</div>
                                  <div className={`text-[10px] ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                                    ({meta.labelEn})
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Exact Two Client Checkboxes */}
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                            العملاء المخصّصون (Assigned Clients)
                          </label>
                          <div className="space-y-2">
                            {clientOptions.map((opt) => {
                              const checked = draft.clientIds.includes(opt.id);
                              return (
                                <label
                                  key={opt.id}
                                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-600 text-indigo-950 dark:text-indigo-200 font-bold'
                                      : 'bg-white dark:bg-[#09090B] border-slate-200 dark:border-[#27272A] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#202024]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleDraftClient(row.id, opt.id)}
                                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <span>{opt.displayLabel}</span>
                                  </div>
                                  <span className="text-[10px] font-mono text-slate-500">{opt.code}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons + Metadata */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-[#27272A]">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveAsPending(row)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            حفظ كمعلّق (Save as Pending)
                          </button>

                          {assignment && assignment.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleApprove(row)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              اعتماد (Approve)
                            </button>
                          )}

                          {assignment && (
                            <button
                              type="button"
                              onClick={() => handleRejectOrRevoke(row)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#09090B] border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold transition-colors cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              {assignment.status === 'approved'
                                ? 'إلغاء الصلاحية (Revoke)'
                                : 'رفض (Reject)'}
                            </button>
                          )}
                        </div>

                        {assignment && (
                          <div className="text-[11px] text-slate-500 dark:text-[#A1A1AA] flex flex-wrap items-center gap-x-4 gap-y-1">
                            {assignment.assignedBy && (
                              <span>
                                تخصيص بواسطة (Assigned by): <strong>{assignment.assignedBy}</strong> ({formatIsoShort(assignment.assignedAt)})
                              </span>
                            )}
                            {assignment.approvedBy && (
                              <span>
                                اعتماد بواسطة (Approved by): <strong>{assignment.approvedBy}</strong> ({formatIsoShort(assignment.approvedAt)})
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Pending Assignments */}
      {activeTab === 'pending' && (
        <div className="bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] rounded-2xl p-5 shadow-xs">
          <h3 className="text-base font-black text-slate-900 dark:text-[#FAFAFA] mb-4">
            التخصيصات بانتظار الموافقة (Pending Assignments)
          </h3>
          {pendingEntries.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-[#A1A1AA]">
              لا توجد تخصيصات معلّقة حالياً (No pending assignments).
            </div>
          ) : (
            <div className="space-y-3">
              {pendingEntries.map(({ row, assignment }) => (
                <div
                  key={row.id}
                  className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-900 dark:text-[#FAFAFA]">{row.name}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200">
                        بانتظار الموافقة (Pending)
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${DEPARTMENT_META[assignment.department].badgeClass}`}>
                        {DEPARTMENT_META[assignment.department].fullLabel}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      العملاء (Clients):{' '}
                      <strong>
                        {assignment.clientIds
                          .map((cid) => getClientDisplayLabelById(cid, clients))
                          .join('، ')}
                      </strong>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#A1A1AA]">
                      خُصِّص بواسطة (Assigned by): {assignment.assignedBy || '—'} • {formatIsoShort(assignment.assignedAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApprove(row)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      اعتماد (Approve)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectOrRevoke(row)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#09090B] border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      رفض (Reject)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Approved Assignments */}
      {activeTab === 'approved' && (
        <div className="bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] rounded-2xl p-5 shadow-xs">
          <h3 className="text-base font-black text-slate-900 dark:text-[#FAFAFA] mb-4">
            التخصيصات المعتمدة (Approved Assignments)
          </h3>
          {approvedEntries.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-[#A1A1AA]">
              لا توجد تخصيصات معتمدة بعد (No approved assignments).
            </div>
          ) : (
            <div className="space-y-3">
              {approvedEntries.map(({ row, assignment }) => (
                <div
                  key={row.id}
                  className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/20 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-900 dark:text-[#FAFAFA]">{row.name}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200">
                        معتمد (Approved)
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${DEPARTMENT_META[assignment.department].badgeClass}`}>
                        {DEPARTMENT_META[assignment.department].fullLabel}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      العملاء (Clients):{' '}
                      <strong>
                        {assignment.clientIds
                          .map((cid) => getClientDisplayLabelById(cid, clients))
                          .join('، ')}
                      </strong>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#A1A1AA]">
                      خُصِّص بواسطة (Assigned by): {assignment.assignedBy || '—'} ({formatIsoShort(assignment.assignedAt)}) • اعتمد بواسطة (Approved by): {assignment.approvedBy || '—'} ({formatIsoShort(assignment.approvedAt)})
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRejectOrRevoke(row)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#09090B] border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      إلغاء الصلاحية (Revoke)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
