import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { collection, query, getDocs, doc, updateDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { toast } from 'react-hot-toast';
import { db } from '../firebase';
import { Users, Mail, User as UserIcon, Shield, Loader2, ChevronRight, ChevronDown, Briefcase, Check, Trash2, UserX, Building2, UserCheck, Eye, Search, X } from 'lucide-react';
import { logError } from '../utils/errorLog';
import { getArabicErrorMessage, showArabicErrorToast, ARABIC_ERRORS } from '../utils/errorMessages';
import { matchesArabicQuery } from '../utils/searchUtils';
import { Client, CredentialDepartment, Role } from '../types';
import { ClientCard } from './ClientCard';
import { ConfirmationModal } from './ConfirmationModal';
import { TableSkeleton, EmptyStateCard, ErrorBannerCard } from './LoadingSkeletons';
import { useAuth } from '../context/AuthContext';
import { mapLegacyRole, getRoleLabelAr, isAdminUser } from '../utils/userStatusUtils';
import { CREDENTIAL_DEPARTMENTS, DEPARTMENT_LABELS } from '../utils/credentialsCrypto';
import { computeAssignedUserIds } from '../utils/assignedUsers';
import { DepartmentAccessView } from './DepartmentAccessView';

export interface SystemUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  departments: CredentialDepartment[];
  createdAt: string;
}

export interface UsersViewProps {
  clients: Client[];
  onSelectClient: (clientId: string) => void;
}

export function UsersView({ clients, onSelectClient }: UsersViewProps) {
  const { user: currentUser, profile, claimRole } = useAuth();
  const isCurrentAdmin = isAdminUser(currentUser, profile, claimRole);
  const [usersSection, setUsersSection] = useState<'directory' | 'department_access'>('directory');

  const [users, setUsers] = useState<SystemUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<SystemUser | null>(null);
  
  // Transfer state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [clientToTransferId, setClientToTransferId] = useState<string | null>(null);
  const [transferTargetUserId, setTransferTargetUserId] = useState<string>('');
  const [isTransferring, setIsTransferring] = useState(false);
  
  // Delete state
  const [userToDelete, setUserToDelete] = useState<SystemUser | null>(null);

  // Departments dropdown state (only one row open at a time)
  const [openDeptDropdownUserId, setOpenDeptDropdownUserId] = useState<string | null>(null);
  const [deptDropdownPos, setDeptDropdownPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const deptDropdownTriggerRef = useRef<HTMLButtonElement | null>(null);
  const deptDropdownMenuRef = useRef<HTMLDivElement | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | CredentialDepartment>('all');

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (departmentFilter !== 'all') {
        if (u.role !== 'admin' && !(u.departments || []).includes(departmentFilter)) return false;
      }
      if (searchQuery.trim()) {
        const matches = matchesArabicQuery(searchQuery, [
          u.name,
          u.email,
          u.role,
          getRoleLabelAr(u.role),
          ...(u.departments || []).map((d) => DEPARTMENT_LABELS[d] || d),
        ]);
        if (!matches) return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, departmentFilter]);

  const activeFilterCount =
    (searchQuery.trim() ? 1 : 0) +
    (roleFilter !== 'all' ? 1 : 0) +
    (departmentFilter !== 'all' ? 1 : 0);

  const handleClearFilters = () => {
    setSearchQuery('');
    setRoleFilter('all');
    setDepartmentFilter('all');
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const computeDeptDropdownPos = (triggerEl: HTMLButtonElement) => {
    const rect = triggerEl.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 260);
    const estimatedHeight = 240;
    const openUpward = window.innerHeight - rect.bottom < estimatedHeight && rect.top > estimatedHeight;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    if (openUpward) {
      return { bottom: window.innerHeight - rect.top + 6, left, width: menuWidth };
    }
    return { top: rect.bottom + 6, left, width: menuWidth };
  };

  const closeDeptDropdown = () => {
    setOpenDeptDropdownUserId(null);
    setDeptDropdownPos(null);
    deptDropdownTriggerRef.current = null;
  };

  const handleToggleDeptDropdown = (userId: string, triggerEl: HTMLButtonElement) => {
    if (!isCurrentAdmin) return;
    if (openDeptDropdownUserId === userId) {
      closeDeptDropdown();
      return;
    }
    deptDropdownTriggerRef.current = triggerEl;
    setDeptDropdownPos(computeDeptDropdownPos(triggerEl));
    setOpenDeptDropdownUserId(userId);
  };

  useEffect(() => {
    if (!openDeptDropdownUserId) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (deptDropdownMenuRef.current?.contains(target)) return;
      if (deptDropdownTriggerRef.current?.contains(target)) return;
      closeDeptDropdown();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDeptDropdown();
      }
    };

    const handleReposition = () => {
      const triggerEl = deptDropdownTriggerRef.current;
      if (!triggerEl || !triggerEl.isConnected) {
        closeDeptDropdown();
        return;
      }
      setDeptDropdownPos(computeDeptDropdownPos(triggerEl));
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [openDeptDropdownUserId]);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      const q = query(collection(db, 'users'));
      const querySnapshot = await getDocs(q);
      const fetchedUsers: SystemUser[] = [];
      for (const userDoc of querySnapshot.docs) {
        const data = userDoc.data();
        const role = mapLegacyRole(data.role);
        const depts: CredentialDepartment[] = Array.isArray(data.departments)
          ? data.departments.filter((d: unknown): d is CredentialDepartment => typeof d === 'string')
          : [];
        fetchedUsers.push({
          id: userDoc.id,
          name: data.name || 'مستخدم',
          email: data.email || '',
          role,
          departments: depts,
          createdAt: data.createdAt || new Date().toISOString()
        });
      }
      setUsers(fetchedUsers);
    } catch (err) {
      console.error(err);
      logError('firestore', err, 'get users');
      setError(getArabicErrorMessage(err, { context: 'load' }));
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateRole = async (userId: string, newRoleRaw: string) => {
    if (!isCurrentAdmin) {
      toast.error(ARABIC_ERRORS.PERMISSION);
      return;
    }
    try {
      const newRole = mapLegacyRole(newRoleRaw);
      const isSusp = newRole === 'pending';
      const userRef = doc(db, 'users', userId);
      const updates = {
        role: newRole,
        status: isSusp ? 'suspended' : 'active',
        isSuspended: isSusp,
        isActive: !isSusp,
        updatedAt: new Date().toISOString()
      };
      await updateDoc(userRef, updates);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, role: newRole } : u));
      toast.success(`تم تحديث الدور إلى: ${getRoleLabelAr(newRole)}`);
    } catch (err) {
      console.error(err);
      logError('firestore', err, `update users/${userId}`);
      showArabicErrorToast(err, {
        context: 'save',
        onRetry: () => handleUpdateRole(userId, newRoleRaw),
      });
    }
  };

  const handleToggleDepartment = async (targetUser: SystemUser, dept: CredentialDepartment) => {
    if (!isCurrentAdmin) {
      toast.error(ARABIC_ERRORS.PERMISSION);
      return;
    }
    try {
      const current = targetUser.departments || [];
      const exists = current.includes(dept);
      const nextDepartments: CredentialDepartment[] = exists
        ? current.filter(d => d !== dept)
        : [...current, dept];
      const userRef = doc(db, 'users', targetUser.id);
      await updateDoc(userRef, {
        departments: nextDepartments,
        updatedAt: new Date().toISOString(),
      });
      setUsers(prev => prev.map(u => u.id === targetUser.id ? { ...u, departments: nextDepartments } : u));
      toast.success('تم تحديث أقسام المستخدم بنجاح');
    } catch (err) {
      console.error(err);
      logError('firestore', err, `update users/${targetUser.id}`);
      showArabicErrorToast(err, { context: 'save' });
    }
  };

  const handleTransferClient = async () => {
    if (!clientToTransferId || !transferTargetUserId) return;
    setIsTransferring(true);
    try {
      const targetUser = users.find(u => u.id === transferTargetUserId);
      const targetUserName = targetUser?.name || targetUser?.email || 'موظف';
      const targetClient = clients.find(c => c.id === clientToTransferId);
      const clientRef = doc(db, 'clients', clientToTransferId);
      await updateDoc(clientRef, {
        createdBy: transferTargetUserId,
        assignedUserIds: computeAssignedUserIds({
          createdBy: transferTargetUserId,
          departmentAssignments: targetClient?.departmentAssignments,
        }),
        ownerName: targetUserName,
        assignedTo: targetUserName,
        assignedToName: targetUserName,
        accountManager: targetUserName
      });
      
      const clientName = targetClient?.clientName || 'عميل';
      const notifId = 'notif-' + Date.now().toString();
      const notifRef = doc(db, 'notifications', notifId);
      await setDoc(notifRef, {
        userId: transferTargetUserId,
        title: 'تم نقل عميل جديد إليك',
        message: `تم نقل العميل "${clientName}" إلى عهدتك.`,
        isRead: false,
        createdAt: new Date().toISOString(),
        type: 'transfer',
        linkToClientId: clientToTransferId
      });

      setTransferModalOpen(false);
      setClientToTransferId(null);
      setTransferTargetUserId('');
      toast.success('تم نقل العميل بنجاح');
    } catch (err) {
      console.error(err);
      logError('firestore', err, `update clients/${clientToTransferId}`);
      showArabicErrorToast(err, { context: 'save', onRetry: handleTransferClient });
    } finally {
      setIsTransferring(false);
    }
  };

  // Synchronize client owner fields in Firestore if they don't match the selectedUser
  useEffect(() => {
    if (!selectedUser) return;
    const clientsToSync = clients.filter(c => 
      c.createdBy === selectedUser.id && 
      (c.ownerName !== selectedUser.name || c.assignedTo !== selectedUser.name)
    );
    if (clientsToSync.length > 0) {
      clientsToSync.forEach(async (c) => {
        try {
          const clientRef = doc(db, 'clients', c.id);
          await updateDoc(clientRef, {
            ownerName: selectedUser.name,
            assignedTo: selectedUser.name,
            assignedToName: selectedUser.name,
            accountManager: selectedUser.name
          });
        } catch (e) {
          console.error("Error syncing client owner in UsersView", e);
        }
      });
    }
  }, [selectedUser, clients]);

  const isClientAssignedToUser = (client: Client, userId: string): boolean => {
    if (client.isDeleted || !userId) return false;
    if (client.createdBy === userId || client.assignedTo === userId) return true;
    const deptAssignments = client.departmentAssignments;
    if (!deptAssignments) return false;
    return (['account_manager', 'social_media', 'seo', 'media_buying'] as const).some((deptKey) => {
      const assignedUid = deptAssignments[deptKey]?.trim();
      return Boolean(assignedUid) && assignedUid === userId;
    });
  };

  if (selectedUser) {
    const userClients = clients.filter((c) => isClientAssignedToUser(c, selectedUser.id));
    const usersMap = users.reduce<Record<string, string>>((acc, u) => {
      acc[u.id] = u.name;
      return acc;
    }, { [selectedUser.id]: selectedUser.name });
    
    return (
      <div className="space-y-6" dir="rtl">
        <div className="flex items-center gap-4 mb-6">
          <button 
            type="button"
            onClick={() => setSelectedUser(null)} 
            className="p-2 bg-[#18181B] hover:bg-[#202024] border border-[#27272A] rounded-xl transition-colors shrink-0 cursor-pointer"
            aria-label="العودة للمستخدمين"
          >
            <ChevronRight className="w-5 h-5 text-[#A1A1AA]" />
          </button>
          <div>
            <h2 className="text-xl font-black text-[#FAFAFA] flex items-center gap-2">
              <Briefcase className="w-6 h-6 text-indigo-400" />
              <span>عملاء {selectedUser.name}</span>
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-1 flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#71717A]" />
              <span className="dir-ltr text-right font-mono">{selectedUser.email}</span>
            </p>
          </div>
          <div className="mr-auto">
            <span className="bg-[#18181B] text-[#FAFAFA] border border-[#27272A] px-3.5 py-1.5 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5">
              <span>{userClients.length}</span>
              <span className="font-normal text-[#A1A1AA]">عميل</span>
            </span>
          </div>
        </div>

        {userClients.length === 0 ? (
          <div className="bg-[#18181B] p-12 rounded-2xl border border-[#27272A] shadow-xs flex flex-col items-center justify-center text-center">
             <div className="w-16 h-16 bg-[#09090B] border border-[#27272A] rounded-2xl flex items-center justify-center mb-4">
                <Briefcase className="w-8 h-8 text-[#71717A]" />
             </div>
            <h3 className="text-base font-bold text-[#FAFAFA] mb-2">لا يوجد عملاء</h3>
            <p className="text-[#A1A1AA] text-xs font-medium max-w-md">لا يوجد عملاء مرتبطون بهذا المستخدم حتى الآن.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {userClients.map((client) => {
              const isWholeClientOwner = client.createdBy === selectedUser.id;
              const clientForUser = isWholeClientOwner
                ? {
                    ...client,
                    ownerName: selectedUser.name,
                    assignedTo: selectedUser.name,
                    assignedToName: selectedUser.name,
                  }
                : client;
              return (
                <ClientCard
                  key={client.id}
                  client={clientForUser}
                  usersMap={usersMap}
                  onSelect={() => onSelectClient(client.id)}
                  onEdit={() => {}} // User view shouldn't trigger edit directly, or it could
                  onTransfer={(id) => {
                    setClientToTransferId(id);
                    setTransferTargetUserId('');
                    setTransferModalOpen(true);
                  }}
                />
              );
            })}
          </div>
        )}

        {/* Transfer Modal */}
        {transferModalOpen && clientToTransferId && createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" dir="rtl">
            <div className="bg-[#18181B] w-full max-w-md rounded-2xl shadow-xl border border-[#27272A] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
              <div className="p-4 border-b border-[#27272A] bg-[#09090B] flex items-center justify-between">
                <h3 className="font-bold text-base text-[#FAFAFA] flex items-center gap-2">
                  <span>نقل العميل:</span>
                  <span className="text-indigo-400">
                    {clients.find(c => c.id === clientToTransferId)?.clientName || ''}
                  </span>
                </h3>
              </div>
               
              <div className="p-5 space-y-4">
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  اختر المستخدم الذي ترغب بنقل العميل إليه. بعد النقل، سيختفي العميل من قائمة المستخدم الحالي وسيظهر لدى المستخدم الجديد.
                </p>
                 
                <div>
                  <label className="block text-xs font-bold text-[#FAFAFA] mb-1.5">المستخدم الجديد</label>
                  <select
                    value={transferTargetUserId || ''}
                    onChange={(e) => setTransferTargetUserId(e.target.value)}
                    className="w-full bg-[#09090B] text-[#FAFAFA] border border-[#27272A] rounded-xl px-4 py-2.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">اختر المستخدم...</option>
                    {users.filter(u => u.id !== selectedUser.id).map(u => (
                      <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                    ))}
                  </select>
                </div>
              </div>
               
              <div className="p-4 border-t border-[#27272A] bg-[#09090B] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferModalOpen(false)}
                  disabled={isTransferring}
                  className="px-4 py-2 text-xs font-bold text-[#A1A1AA] hover:text-[#FAFAFA] bg-transparent hover:bg-[#27272A] border border-[#27272A] rounded-xl transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleTransferClient}
                  disabled={!transferTargetUserId || isTransferring}
                  className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  {isTransferring ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      جاري النقل...
                    </>
                  ) : (
                    'تأكيد النقل'
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    );
  }

  if (!isCurrentAdmin) {
    return (
      <div className="max-w-2xl mx-auto py-16 px-4 text-center" dir="rtl">
        <div className="bg-[#18181B] border border-rose-500/30 rounded-2xl p-8">
          <Shield className="w-10 h-10 text-rose-400 mx-auto mb-3" />
          <h2 className="text-lg font-black text-[#FAFAFA] mb-1">
            إدارة المستخدمين متاحة للمدير فقط (Admin Only)
          </h2>
          <p className="text-xs text-[#A1A1AA]">
            لا تملك صلاحية عرض أو تعديل حسابات المستخدمين.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-black text-[#FAFAFA] flex items-center gap-2">
            <Users className="w-6 h-6 text-indigo-400" />
            <span>المستخدمين والصلاحيات</span>
          </h2>
          {/* Integrated Admin Section Switcher: Users Directory vs Department Access */}
          <div className="inline-flex items-center gap-1 bg-[#18181B] border border-[#27272A] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setUsersSection('directory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                usersSection === 'directory'
                  ? 'bg-indigo-600 text-white'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>إدارة المستخدمين</span>
            </button>
            <button
              type="button"
              onClick={() => setUsersSection('department_access')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                usersSection === 'department_access'
                  ? 'bg-indigo-600 text-white'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>صلاحيات الأقسام</span>
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 bg-[#18181B] border border-[#27272A] px-3.5 py-1.5 rounded-xl text-xs">
            <span className="text-[#A1A1AA]">إجمالي المستخدمين:</span>
            <span className="font-mono font-bold text-[#FAFAFA]">{users.length}</span>
          </div>
        </div>
      </div>

      {usersSection === 'department_access' ? (
        <DepartmentAccessView clients={clients} />
      ) : (
        <>

      {/* Search & Filter Bar */}
      <div className="bg-[#18181B] p-4 rounded-2xl border border-[#27272A] shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#71717A] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالاسم أو البريد الإلكتروني..."
              className="w-full pr-9 pl-3 py-2 bg-[#09090B] border border-[#27272A] rounded-xl text-xs text-[#FAFAFA] placeholder-[#71717A] focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)}
            aria-label="تصفية حسب الدور"
            className="bg-[#09090B] border border-[#27272A] text-xs font-semibold text-[#FAFAFA] rounded-xl py-2 px-3 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="all">كل الأدوار</option>
            <option value="admin">مدير نظام (Admin)</option>
            <option value="department_head">رئيس قسم (Department Head)</option>
            <option value="account_manager">مدير حسابات (Account Manager)</option>
            <option value="employee">موظف (Employee)</option>
            <option value="client_portal">بوابة العميل (Client Portal)</option>
            <option value="pending">بانتظار التفعيل (Pending)</option>
          </select>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value as 'all' | CredentialDepartment)}
            aria-label="تصفية حسب القسم"
            className="bg-[#09090B] border border-[#27272A] text-xs font-semibold text-[#FAFAFA] rounded-xl py-2 px-3 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
          >
            <option value="all">كل الأقسام</option>
            {CREDENTIAL_DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {DEPARTMENT_LABELS[dept]}
              </option>
            ))}
          </select>

          {activeFilterCount > 0 && (
            <>
              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold tabular-nums">
                الفلاتر النشطة: {activeFilterCount}
              </span>
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-rose-300 hover:text-white bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/30 rounded-xl transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>مسح الفلاتر</span>
              </button>
            </>
          )}
        </div>

        <span className="text-xs text-[#A1A1AA] tabular-nums">
          النتائج: <strong className="text-[#FAFAFA] font-mono">{filteredUsers.length}</strong> من {users.length}
        </span>
      </div>

      <div className="bg-[#18181B] rounded-2xl border border-[#27272A] shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-4">
            <TableSkeleton rows={6} columns={7} />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorBannerCard message={error} onRetry={fetchUsers} />
          </div>
        ) : users.length === 0 ? (
          <div className="p-6">
            <EmptyStateCard
              icon={<Users className="w-6 h-6" />}
              title="لا يوجد مستخدمون مسجلون"
              description="لم يتم تسجيل أي حساب مستخدم في النظام بعد."
            />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-6">
            <EmptyStateCard
              icon={<Users className="w-6 h-6" />}
              title="لا توجد نتائج مطابقة"
              description="لم يتم العثور على مستخدمين يطابقون معايير البحث أو الفلاتر المحددة."
              actionLabel="مسح الفلاتر"
              onAction={handleClearFilters}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead className="text-sm font-medium text-[#A1A1AA] bg-[#09090B] border-b border-[#27272A]">
                <tr>
                  <th scope="col" className="px-5 py-4 font-medium">المستخدم</th>
                  <th scope="col" className="px-5 py-4 font-medium">البريد الإلكتروني</th>
                  <th scope="col" className="px-5 py-4 font-medium">الدور</th>
                  <th scope="col" className="px-5 py-4 font-medium">الأقسام المسؤولة (بيانات الدخول)</th>
                  <th scope="col" className="px-5 py-4 font-medium">العملاء</th>
                  <th scope="col" className="px-5 py-4 font-medium">تاريخ الانضمام</th>
                  <th scope="col" className="px-5 py-4 font-medium text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {filteredUsers.map((user) => {
                  const userClientsCount = new Set(
                    clients.filter((c) => isClientAssignedToUser(c, user.id)).map((c) => c.id)
                  ).size;
                  return (
                    <tr 
                      key={user.id} 
                      onClick={() => setSelectedUser(user)}
                      className="bg-[#18181B] hover:bg-[#202024] cursor-pointer transition-colors duration-150 group"
                    >
                      {/* Name & Avatar */}
                      <td className="px-5 py-4 text-sm font-bold text-[#FAFAFA]">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-indigo-500/15 text-indigo-400 flex items-center justify-center font-bold shrink-0 transition-transform group-hover:scale-105 border border-indigo-500/20">
                            <UserIcon className="w-4 h-4" />
                          </div>
                          <span className="group-hover:text-indigo-300 transition-colors">
                            {user.name}
                          </span>
                        </div>
                      </td>

                      {/* Email */}
                      <td className="px-5 py-4 text-xs sm:text-sm text-[#A1A1AA]">
                        <div className="flex items-center gap-2 font-mono">
                          <Mail className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                          <span className="dir-ltr text-right">{user.email}</span>
                        </div>
                      </td>

                      {/* Role Badge */}
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${
                          user.role === 'admin'
                            ? 'bg-[#F43F5E]/15 text-[#F43F5E] border border-[#F43F5E]/30'
                            : user.role === 'department_head'
                            ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                            : user.role === 'account_manager'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : user.role === 'client_portal'
                            ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
                            : user.role === 'pending'
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : 'bg-[#6366F1]/15 text-[#6366F1] border border-[#6366F1]/30'
                        }`}>
                          {user.role === 'admin' && <Shield className="w-3 h-3" />}
                          {user.role === 'department_head' && <Building2 className="w-3 h-3" />}
                          {user.role === 'account_manager' && <UserCheck className="w-3 h-3" />}
                          {user.role === 'client_portal' && <Eye className="w-3 h-3" />}
                          {user.role === 'pending' && <UserX className="w-3 h-3 text-rose-400" />}
                          {user.role === 'employee' && <UserIcon className="w-3 h-3" />}
                          {getRoleLabelAr(user.role)}
                        </span>
                      </td>

                      {/* Departments Assignment (for credential access scoping) */}
                      <td className="px-5 py-4" onClick={(e) => e.stopPropagation()}>
                        {user.role === 'admin' ? (
                          <span className="text-[11px] text-emerald-400/90 font-semibold">جميع الأقسام (مدير نظام)</span>
                        ) : (() => {
                          const grantedDepts = CREDENTIAL_DEPARTMENTS.filter((dept) => (user.departments || []).includes(dept));
                          const isOpen = openDeptDropdownUserId === user.id;
                          const compactLabel =
                            grantedDepts.length === 0
                              ? 'بدون أقسام'
                              : grantedDepts.length === 1
                              ? DEPARTMENT_LABELS[grantedDepts[0]]
                              : `${grantedDepts.length} أقسام`;
                          const fullTitle =
                            grantedDepts.length === 0
                              ? 'لا توجد أقسام ممنوحة'
                              : grantedDepts.map((dept) => DEPARTMENT_LABELS[dept]).join('، ');
                          return (
                            <button
                              type="button"
                              disabled={!isCurrentAdmin}
                              aria-haspopup="listbox"
                              aria-expanded={isOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleDeptDropdown(user.id, e.currentTarget);
                              }}
                              title={fullTitle}
                              className={`inline-flex items-center justify-between gap-2 max-w-[220px] whitespace-nowrap px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                                isOpen
                                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/50 ring-1 ring-indigo-500/40'
                                  : grantedDepts.length > 0
                                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/20 hover:border-indigo-500/50'
                                  : 'bg-[#09090B] text-[#71717A] border-[#27272A] hover:border-[#3F3F46] hover:text-[#A1A1AA]'
                              }`}
                            >
                              <span className="truncate">{compactLabel}</span>
                              <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                            </button>
                          );
                        })()}
                      </td>

                      {/* Client Count */}
                      <td className="px-5 py-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-[#09090B] text-[#FAFAFA] border border-[#27272A]">
                          <Briefcase className="w-3.5 h-3.5 text-indigo-400" />
                          <span>{userClientsCount}</span>
                        </span>
                      </td>

                      {/* Created At */}
                      <td className="px-5 py-4 text-xs sm:text-sm text-[#A1A1AA] dir-ltr text-right font-mono">
                        {new Date(user.createdAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' })}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 text-left" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-2">
                          {user.role === 'pending' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateRole(user.id, 'employee');
                              }}
                              className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-xl text-xs font-bold transition-all cursor-pointer"
                              title="تفعيل الحساب كموظف"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>تفعيل</span>
                            </button>
                          )}
                          <select
                            value={user.role || 'employee'}
                            disabled={!isCurrentAdmin}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleUpdateRole(user.id, e.target.value);
                            }}
                            className={`bg-[#09090B] border text-xs font-medium rounded-xl py-1.5 px-2.5 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer transition-colors disabled:opacity-60 ${
                              user.role === 'pending'
                                ? 'border-rose-500/40 text-rose-300'
                                : 'border-[#27272A] hover:border-[#3F3F46] text-[#FAFAFA]'
                            }`}
                          >
                            <option value="employee">موظف (Employee)</option>
                            <option value="account_manager">مدير حسابات (Account Manager)</option>
                            <option value="department_head">رئيس قسم (Department Head)</option>
                            <option value="admin">مدير نظام (Admin)</option>
                            <option value="client_portal">بوابة العميل (Client Portal)</option>
                            <option value="pending">موقوف / بانتظار التفعيل (Pending)</option>
                          </select>
                          {isCurrentAdmin && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setUserToDelete(user);
                              }}
                              className="p-1.5 text-[#71717A] hover:text-[#F43F5E] bg-transparent hover:bg-[#F43F5E]/10 border border-transparent hover:border-[#F43F5E]/30 rounded-xl transition-all cursor-pointer"
                              title="حذف المستخدم"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Departments Assignment Dropdown Portal */}
      {isCurrentAdmin && openDeptDropdownUserId && deptDropdownPos && (() => {
        const activeDropdownUser = filteredUsers.find((u) => u.id === openDeptDropdownUserId);
        if (!activeDropdownUser || activeDropdownUser.role === 'admin') return null;
        return createPortal(
          <div
            ref={deptDropdownMenuRef}
            dir="rtl"
            role="listbox"
            aria-multiselectable="true"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: deptDropdownPos.top,
              bottom: deptDropdownPos.bottom,
              left: deptDropdownPos.left,
              width: deptDropdownPos.width,
            }}
            className="z-50 bg-[#18181B] border border-[#27272A] rounded-xl shadow-2xl p-1.5 space-y-1"
          >
            {CREDENTIAL_DEPARTMENTS.map((dept) => {
              const active = (activeDropdownUser.departments || []).includes(dept);
              return (
                <button
                  key={dept}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleDepartment(activeDropdownUser, dept);
                  }}
                  title={active ? `إزالة قسم ${DEPARTMENT_LABELS[dept]}` : `منح صلاحية قسم ${DEPARTMENT_LABELS[dept]}`}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold text-right transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/40'
                      : 'text-[#A1A1AA] border border-transparent hover:bg-[#202024] hover:text-[#FAFAFA]'
                  }`}
                >
                  <span className="truncate">{DEPARTMENT_LABELS[dept]}</span>
                  <span
                    className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? 'bg-indigo-500 border-indigo-400 text-white'
                        : 'bg-[#09090B] border-[#3F3F46]'
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body
        );
      })()}

      {/* Delete User Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!userToDelete}
        onClose={() => setUserToDelete(null)}
        onConfirm={async () => {
          if (!userToDelete) return;
          const target = userToDelete;
          try {
            const userRef = doc(db, 'users', target.id);
            await deleteDoc(userRef);
            setUsers(prev => prev.filter(u => u.id !== target.id));
            if (selectedUser?.id === target.id) {
              setSelectedUser(null);
            }
            toast.success(`تم حذف المستخدم "${target.name}" بنجاح`);
          } catch (err) {
            console.error(err);
            logError('firestore', err, `delete users/${target.id}`);
            showArabicErrorToast(err, { context: 'delete' });
          } finally {
            setUserToDelete(null);
          }
        }}
        title="تأكيد حذف المستخدم"
        message={`هل أنت متأكد من حذف حساب المستخدم "${userToDelete?.name || ''}" (${userToDelete?.email || ''}) نهائياً؟ سيتم سحب صلاحياته فوراً ولا يمكن التراجع عن هذا الإجراء.`}
        confirmText="نعم، حذف المستخدم"
        cancelText="إلغاء"
        variant="danger"
      />
        </>
      )}
    </div>
  );
}
