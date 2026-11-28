import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  MessageCircle,
  SlidersHorizontal,
  ArrowUpRight,
  Users,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  Search,
  Trash2,
  X,
  User as UserIcon,
  Phone,
  Building2,
  FileText,
  Calendar,
} from 'lucide-react';
import { Client, TaskItem } from '../types';
import { CATEGORIES_INFO } from '../data/initialClients';
import { formatDateArabic, getDaysDifference, getTodayStr } from '../utils/dateUtils';
import {
  NO_CONTACT_NUMBER_LABEL,
  getClientContactNumber,
  getClientContactWhatsAppHref,
  resolveTaskOrClientAssignee,
} from '../utils/clientContact';
import {
  DepartmentResponsibleResolution,
  RecordedContractInfo,
  getRecordedContractInfo,
  resolveDepartmentResponsibleForTask,
} from '../utils/clientManagement';
import { isTaskOnHold } from '../utils/holdUtils';
import { matchesArabicQuery } from '../utils/searchUtils';
import { ConfirmationModal } from './ConfirmationModal';
import { EmptyStateCard } from './LoadingSkeletons';
import { useAuth } from '../context/AuthContext';
import {
  WAITING_APPROVAL_EMPTY_STATE_AR,
  canViewClientContactNumber,
  filterFollowUpsByDepartmentScope,
  isPendingOrUnassignedDepartmentUser,
} from '../utils/departmentScope';

type FocusItem = {
  client: Client;
  task: TaskItem;
  daysDiff: number;
  isOnHold: boolean;
  assigneeName: string;
  wholeClientAssigneeName: string;
  departmentResponsible: DepartmentResponsibleResolution;
  companyLabel: string;
  contractTypeLabel: string;
  contractInfo: RecordedContractInfo;
  contactNumber: string;
  whatsAppHref: string | null;
};
type FocusFilter = 'all' | 'overdue' | 'today' | 'soon';

interface FocusViewProps {
  clients: Client[];
  onSelectClient: (clientId: string) => void;
  onCompleteTask: (clientId: string, task: Partial<TaskItem> & { id: string }) => Promise<boolean | void>;
  onDeleteTask?: (clientId: string, taskId: string) => Promise<boolean | void> | void;
  usersMap?: Record<string, string>;
  initialFilter?: FocusFilter;
}


export const FocusView: React.FC<FocusViewProps> = ({ 
  clients, 
  onSelectClient, 
  onCompleteTask, 
  onDeleteTask,
  usersMap,
  initialFilter = 'all'
}) => {
  const { profile } = useAuth();
  const canSeeContactNumber = useMemo(() => canViewClientContactNumber(profile), [profile]);
  const isPendingDeptUser = useMemo(
    () => isPendingOrUnassignedDepartmentUser(profile, clients),
    [profile, clients]
  );
  const [filter, setFilter] = useState<FocusFilter>(initialFilter);
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmText: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  // Sync when initialFilter prop changes
  React.useEffect(() => {
    if (initialFilter) {
      setFilter(initialFilter);
      setCurrentPage(1);
    }
  }, [initialFilter]);

  // All open tasks due within 7 days or overdue (excluding soft-deleted clients, held tasks, and outside department scope)
  const allTasks = useMemo<FocusItem[]>(() => {
    const rawItems = clients
      .filter(client => !client.isDeleted)
      .flatMap(client => {
        const contactNumber = canSeeContactNumber ? getClientContactNumber(client) : '';
        const whatsAppHref = canSeeContactNumber ? getClientContactWhatsAppHref(client) : null;
        const wholeClientAssigneeName = resolveTaskOrClientAssignee(client, null, usersMap);
        const contractInfo = getRecordedContractInfo(client);
        const companyLabel = (client.companyName || client.groupName || '').trim() || 'بدون شركة';
        const contractTypeLabel = (client.contract || '').trim() || 'عقد غير محدد';
        return (client.tasks || [])
          .filter(task => !task.completed && !isTaskOnHold(task, client))
          .map(task => ({
            client,
            task,
            daysDiff: getDaysDifference(task.dueDate),
            isOnHold: false,
            assigneeName: resolveTaskOrClientAssignee(client, task, usersMap),
            wholeClientAssigneeName,
            departmentResponsible: resolveDepartmentResponsibleForTask(
              client,
              task.category,
              usersMap
            ),
            companyLabel,
            contractTypeLabel,
            contractInfo,
            contactNumber,
            whatsAppHref,
          }));
      })
      .filter(item => item.daysDiff <= 7);
    return filterFollowUpsByDepartmentScope(rawItems, profile);
  }, [clients, profile, usersMap]);

  // Clients options list with stats for client selector
  const clientOptionsList = useMemo(() => {
    // Map clients with their task counts within focus view
    const clientMap = new Map<string, { client: Client; overdueCount: number; todayCount: number; totalFocusTasks: number }>();

    allTasks.forEach(item => {
      const existing = clientMap.get(item.client.id) || {
        client: item.client,
        overdueCount: 0,
        todayCount: 0,
        totalFocusTasks: 0
      };
      existing.totalFocusTasks += 1;
      if (item.daysDiff < 0) existing.overdueCount += 1;
      if (item.daysDiff === 0) existing.todayCount += 1;
      clientMap.set(item.client.id, existing);
    });

    return Array.from(clientMap.values()).sort((a, b) => {
      if (a.overdueCount !== b.overdueCount) return b.overdueCount - a.overdueCount;
      if (a.todayCount !== b.todayCount) return b.todayCount - a.todayCount;
      return b.totalFocusTasks - a.totalFocusTasks;
    });
  }, [allTasks]);

  const selectedClientData = useMemo(() => {
    if (selectedClientId === 'all') return null;
    return clientOptionsList.find(c => c.client.id === selectedClientId) || null;
  }, [clientOptionsList, selectedClientId]);

  // Global counts
  const counts = useMemo(() => ({
    overdue: allTasks.filter(item => item.daysDiff < 0).length,
    today: allTasks.filter(item => item.daysDiff === 0).length,
    soon: allTasks.filter(item => item.daysDiff > 0 && item.daysDiff <= 3).length,
  }), [allTasks]);

  // Filtered tasks by client, department, filter status, and search query
  const filteredTasks = useMemo(() => {
    const list = allTasks.filter(item => {
      // Filter by selected client
      if (selectedClientId !== 'all' && item.client.id !== selectedClientId) {
        return false;
      }

      // Filter by department
      if (selectedCategory !== 'all' && item.task.category !== selectedCategory) {
        return false;
      }

      // Filter by status category
      if (filter === 'overdue' && item.daysDiff >= 0) return false;
      if (filter === 'today' && item.daysDiff !== 0) return false;
      if (filter === 'soon' && (item.daysDiff <= 0 || item.daysDiff > 3)) return false;

      // Filter by search query (Arabic-aware, case-insensitive)
      if (searchQuery.trim()) {
        const matches = matchesArabicQuery(searchQuery, [
          item.task.title,
          item.task.taskNumber,
          item.client.code,
          item.client.clientName,
          item.companyLabel,
          item.contractTypeLabel,
          item.contractInfo.displayLabel,
          item.wholeClientAssigneeName,
          item.departmentResponsible.displayName,
          item.assigneeName,
          item.contactNumber,
          item.task.assignedTo,
          item.task.notes,
        ]);
        if (!matches) return false;
      }

      return true;
    });

    // Priority sorting:
    // 1. Overdue tasks (most days overdue on top, e.g. -10 before -1)
    // 2. Due today (daysDiff === 0)
    // 3. Due soonest (1, 2, 3 days...)
    return list.sort((a, b) => a.daysDiff - b.daysDiff);
  }, [allTasks, selectedClientId, selectedCategory, filter, searchQuery]);

  const activeFilterCount =
    (filter !== 'all' ? 1 : 0) +
    (selectedClientId !== 'all' ? 1 : 0) +
    (selectedCategory !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const handleClearFilters = () => {
    setFilter('all');
    setSelectedClientId('all');
    setSelectedCategory('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const PAGE_SIZE = 8;
  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE));
  // Never past the last page: when the list shrinks (e.g. the only task on the last page is
  // completed) the stored page could point at an empty page with no page buttons left.
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTasks.slice(start, start + PAGE_SIZE);
  }, [filteredTasks, safePage, PAGE_SIZE]);

  const getTaskBadge = (daysDiff: number) => {
    if (daysDiff < 0) {
      return {
        label: `متأخرة ${Math.abs(daysDiff)} يوم`,
        className: 'bg-[#F43F5E]/15 border-[#F43F5E]/30 text-[#F43F5E]'
      };
    }
    if (daysDiff === 0) {
      return {
        label: 'موعدها اليوم',
        className: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
      };
    }
    if (daysDiff === 1) {
      return {
        label: 'موعدها غداً',
        className: 'bg-amber-500/15 border-amber-500/30 text-amber-300'
      };
    }
    return {
      label: `خلال ${daysDiff} أيام`,
      className: 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300'
    };
  };

  const complete = async (item: FocusItem) => {
    setCompletingId(item.task.id);
    try {
      // Send complete task with completed status
      await onCompleteTask(item.client.id, { ...item.task, completed: true, completedAt: getTodayStr() });
    } finally {
      setCompletingId(null);
    }
  };

  const handleDelete = (item: FocusItem) => {
    if (!onDeleteTask) return;
    setPendingConfirm({
      title: 'حذف المهمة',
      message: `هل أنت متأكد من حذف المهمة "${item.task.title}" الخاصة بالعميل "${item.client.clientName}" نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`,
      confirmText: 'حذف المهمة',
      onConfirm: async () => {
        setDeletingId(item.task.id);
        try {
          await onDeleteTask(item.client.id, item.task.id);
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  const handleBulkDeleteFiltered = () => {
    if (!onDeleteTask || filteredTasks.length === 0) return;
    const itemsToDelete = [...filteredTasks];
    setPendingConfirm({
      title: 'حذف المهام المعروضة',
      message: `هل أنت متأكد من حذف جميع المهام المعروضة حالياً (${itemsToDelete.length} مهمة) نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`,
      confirmText: `حذف ${itemsToDelete.length} مهمة`,
      onConfirm: async () => {
        for (const item of itemsToDelete) {
          await onDeleteTask(item.client.id, item.task.id);
        }
      },
    });
  };

  if (isPendingDeptUser) {
    return (
      <div className="py-6" dir="rtl">
        <EmptyStateCard
          title={WAITING_APPROVAL_EMPTY_STATE_AR}
          description="لا توجد مهام متابعة معروضة قبل اعتماد المدير لصلاحية قسمك والعملاء المخصّصين لك."
        />
      </div>
    );
  }

  return (
    <section className="space-y-5">
      {/* Top Header Card */}
      <div className="rounded-2xl border border-[#27272A] bg-[#18181B] p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-semibold text-indigo-400 bg-indigo-500/10 border border-indigo-500/20 px-2.5 py-0.5 rounded-full">
                مركز المتابعة
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#FAFAFA] tracking-tight">
              أولوياتك للأيام السبعة القادمة
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#A1A1AA]">
              أنهِ المهام أو تواصل مع العملاء مباشرة من مكان واحد.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-[#09090B] border border-[#27272A] px-3.5 py-2 rounded-xl">
            <span className="text-xs text-[#A1A1AA]">المهام المفتوحة:</span>
            <span className="font-mono font-bold text-sm text-[#FAFAFA]">{allTasks.length} مهمة</span>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setFilter(filter === 'overdue' ? 'all' : 'overdue');
            setCurrentPage(1);
          }}
          className={`rounded-2xl border p-4 text-right transition-all cursor-pointer ${
            filter === 'overdue'
              ? 'border-[#F43F5E]/50 bg-[#202024] shadow-xs'
              : 'border-[#27272A] bg-[#18181B] hover:bg-[#202024] hover:border-[#3F3F46]'
          }`}
        >
          <div className="flex items-center justify-between">
            <CircleAlert className="h-5 w-5 text-[#F43F5E]" />
            <span className="text-2xl font-black text-[#FAFAFA] font-mono">{counts.overdue}</span>
          </div>
          <div className="mt-2 flex items-center justify-between">
            <p className="text-xs sm:text-sm font-bold text-[#A1A1AA]">مهام متأخرة</p>
            {filter === 'overdue' && (
              <span className="text-[10px] text-[#F43F5E] bg-[#F43F5E]/15 px-1.5 py-0.5 rounded-md font-medium border border-[#F43F5E]/30">
                مفلتر
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter(filter === 'today' ? 'all' : 'today');
            setCurrentPage(1);
          }}
          className={`rounded-2xl border p-4 text-right transition-all cursor-pointer ${
            filter === 'today'
              ? 'border-indigo-500/50 bg-[#202024] shadow-xs'
              : 'border-[#27272A] bg-[#18181B] hover:bg-[#202024] hover:border-[#3F3F46]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Clock3 className="h-5 w-5 text-indigo-400" />
            <span className="text-2xl font-black text-[#FAFAFA] font-mono">{counts.today}</span>
          </div>
          <div className="mt-2 flex items-center justify-between">
            <p className="text-xs sm:text-sm font-bold text-[#A1A1AA]">مواعيد اليوم</p>
            {filter === 'today' && (
              <span className="text-[10px] text-indigo-400 bg-indigo-500/15 px-1.5 py-0.5 rounded-md font-medium border border-indigo-500/30">
                مفلتر
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter(filter === 'soon' ? 'all' : 'soon');
            setCurrentPage(1);
          }}
          className={`rounded-2xl border p-4 text-right transition-all cursor-pointer ${
            filter === 'soon'
              ? 'border-indigo-500/50 bg-[#202024] shadow-xs'
              : 'border-[#27272A] bg-[#18181B] hover:bg-[#202024] hover:border-[#3F3F46]'
          }`}
        >
          <div className="flex items-center justify-between">
            <SlidersHorizontal className="h-5 w-5 text-indigo-400" />
            <span className="text-2xl font-black text-[#FAFAFA] font-mono">{counts.soon}</span>
          </div>
          <div className="mt-2 flex items-center justify-between">
            <p className="text-xs sm:text-sm font-bold text-[#A1A1AA]">قريبة خلال 3 أيام</p>
            {filter === 'soon' && (
              <span className="text-[10px] text-indigo-400 bg-indigo-500/15 px-1.5 py-0.5 rounded-md font-medium border border-indigo-500/30">
                مفلتر
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Task List Container with Client-Selection Header */}
      <div id="focus-tasks-section" className="overflow-hidden rounded-2xl border border-[#27272A] bg-[#18181B] shadow-xs">
        {/* Header and Client Selector Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4 border-b border-[#27272A] px-3.5 sm:px-5 py-4 bg-[#18181B]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-[#FAFAFA] text-sm sm:text-base">قائمة الأولويات والمهام</h2>
              <span className="text-xs font-mono text-[#A1A1AA] bg-[#09090B] px-2 py-0.5 rounded-md border border-[#27272A]">
                {filteredTasks.length} مهمة
              </span>
            </div>
            <p className="text-xs text-[#A1A1AA] mt-1">
              اختر العميل لعرض مهامه العاجلة والمتأخرة بدقة وبدون إطالة
            </p>
          </div>

          {/* Client Selector */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-[#09090B] border border-indigo-500/30 p-1.5 rounded-xl w-full sm:w-auto min-w-0">
              <div className="flex items-center gap-1.5 shrink-0">
                <Users className="w-4 h-4 text-indigo-400 mr-1 shrink-0" />
                <span className="text-xs font-bold text-[#FAFAFA] whitespace-nowrap">اختيار العميل:</span>
              </div>
              <select
                value={selectedClientId}
                onChange={(e) => {
                  setSelectedClientId(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-[#18181B] text-[#FAFAFA] text-xs font-bold py-2 px-3 rounded-lg border border-[#27272A] outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer w-full sm:w-auto sm:max-w-[280px] min-w-0"
              >
                <option value="all">جميع العملاء ({clientOptionsList.length} عميل)</option>
                {clientOptionsList.map(({ client, overdueCount, todayCount, totalFocusTasks }) => (
                  <option key={client.id} value={client.id}>
                    {client.clientName} ({client.companyName || 'بدون شركة'}) • {totalFocusTasks} مهام {overdueCount > 0 ? `[⚠️ ${overdueCount} متأخر]` : todayCount > 0 ? `[📅 اليوم ${todayCount}]` : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedClientId !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedClientId('all');
                  setCurrentPage(1);
                }}
                className="px-3 py-2 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] bg-[#09090B] hover:bg-[#27272A] border border-[#27272A] rounded-xl transition-colors cursor-pointer"
              >
                عرض كل العملاء
              </button>
            )}
          </div>
        </div>

        {/* Selected Client Overview Card */}
        {selectedClientData && (
          <div className="mx-5 my-4 bg-[#09090B] border border-indigo-500/20 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0 font-black text-sm">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-black text-sm sm:text-base text-[#FAFAFA]">
                    {selectedClientData.client.clientName}
                  </h4>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#27272A] text-[#A1A1AA]">
                    {selectedClientData.client.code}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA] mt-0.5">
                  <span>{selectedClientData.client.companyName || 'بدون شركة'}</span>
                  <span className="text-[#3F3F46]">•</span>
                  <span className="inline-flex items-center gap-1 text-[#FAFAFA] font-semibold">
                    <UserIcon className="w-3 h-3 text-indigo-400 shrink-0" />
                    <span>{resolveTaskOrClientAssignee(selectedClientData.client, null, usersMap)}</span>
                  </span>
                  {canSeeContactNumber && (
                    <>
                      <span className="text-[#3F3F46]">•</span>
                      {(() => {
                        const num = getClientContactNumber(selectedClientData.client);
                        const wa = getClientContactWhatsAppHref(selectedClientData.client);
                        if (!num) {
                          return (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#71717A]">
                              <Phone className="w-3 h-3 shrink-0" />
                              <span>{NO_CONTACT_NUMBER_LABEL}</span>
                            </span>
                          );
                        }
                        return (
                          <span className="inline-flex items-center gap-1.5">
                            <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                            <span dir="ltr" className="font-mono font-semibold text-[#FAFAFA] select-all">
                              {num}
                            </span>
                            {wa && (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 transition-colors"
                              >
                                <MessageCircle className="w-3 h-3 shrink-0" />
                                <span>واتساب</span>
                              </a>
                            )}
                          </span>
                        );
                      })()}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="px-3 py-1 rounded-lg bg-[#18181B] border border-[#27272A] flex items-center gap-1.5">
                <span className="text-[11px] text-[#A1A1AA]">المهام في المتابعة:</span>
                <span className="text-xs font-bold text-[#FAFAFA] font-mono">{selectedClientData.totalFocusTasks}</span>
                {selectedClientData.overdueCount > 0 && (
                  <span className="text-[10px] font-bold text-[#F43F5E] bg-[#F43F5E]/15 px-1.5 py-0.5 rounded-sm mr-1">
                    {selectedClientData.overdueCount} متأخرة
                  </span>
                )}
                {selectedClientData.todayCount > 0 && (
                  <span className="text-[10px] font-bold text-indigo-400 bg-indigo-500/15 px-1.5 py-0.5 rounded-sm mr-1">
                    {selectedClientData.todayCount} اليوم
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => onSelectClient(selectedClientData.client.id)}
                className="px-3 py-1 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <span>فتح ملف العميل</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Quick Search and Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 sm:px-5 py-3 border-b border-[#27272A] bg-[#141416]">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 absolute right-3 top-2.5 text-[#71717A]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="بحث في المهمة، الكود، أو العميل..."
                className="pr-8 pl-3 py-1.5 text-xs bg-[#09090B] border border-[#27272A] rounded-xl text-[#FAFAFA] placeholder-[#71717A] outline-none focus:ring-1 focus:ring-indigo-500 w-full sm:w-64"
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="تصفية حسب القسم"
              className="py-1.5 px-3 text-xs bg-[#09090B] border border-[#27272A] rounded-xl text-[#FAFAFA] font-semibold outline-none cursor-pointer focus:ring-1 focus:ring-indigo-500"
            >
              <option value="all">جميع الأقسام</option>
              {CATEGORIES_INFO.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.nameAr}</option>
              ))}
            </select>

            {activeFilterCount > 0 && (
              <>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold tabular-nums">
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

          <div className="flex items-center gap-2">
            {onDeleteTask && filteredTasks.length > 0 && (
              <button
                type="button"
                onClick={handleBulkDeleteFiltered}
                className="flex items-center gap-1.5 text-xs font-bold text-[#F43F5E] hover:text-[#FAFAFA] bg-[#F43F5E]/10 hover:bg-[#F43F5E] border border-[#F43F5E]/30 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-xs"
                title="حذف جميع المهام المعروضة حالياً نهائياً"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="tabular-nums">حذف كل المعروض ({filteredTasks.length})</span>
              </button>
            )}
            <span className="text-xs text-[#A1A1AA]">
              النتائج: <strong className="text-[#FAFAFA] font-mono tabular-nums">{filteredTasks.length}</strong>
            </span>
          </div>
        </div>

        {/* Tasks List Content with Max Height Scroll */}
        {filteredTasks.length === 0 ? (
          <div className="p-6">
            <EmptyStateCard
              icon={<CheckCircle2 className="w-6 h-6" />}
              title={activeFilterCount > 0 ? 'لا توجد نتائج مطابقة' : 'لا توجد مهام عاجلة حالياً'}
              description={
                activeFilterCount > 0
                  ? 'لم يتم العثور على مهام تطابق الفلاتر أو كلمة البحث الحالية.'
                  : 'ممتاز! لا توجد مهام متأخرة أو مستحقة خلال الأيام السبعة القادمة.'
              }
              actionLabel={activeFilterCount > 0 ? 'مسح الفلاتر' : undefined}
              onAction={activeFilterCount > 0 ? handleClearFilters : undefined}
            />
          </div>
        ) : (
          <div>
            <div className="divide-y divide-[#27272A] max-h-[480px] overflow-y-auto">
              {paginatedTasks.map(item => {
                const isDelayed = item.daysDiff < 0;
                const isToday = item.daysDiff === 0;
                const badge = getTaskBadge(item.daysDiff);

                return (
                  <div
                    key={`${item.client.id}-${item.task.id}`}
                    className="group relative flex flex-col gap-3 p-4 pr-5 sm:flex-row sm:items-center sm:justify-between bg-[#18181B] hover:bg-[#202024] transition-colors duration-150"
                  >
                    {/* Status Accent Indicator */}
                    <div
                      className={`absolute top-0 right-0 bottom-0 w-1 transition-colors ${
                        isDelayed
                          ? 'bg-[#F43F5E]'
                          : isToday
                          ? 'bg-indigo-500'
                          : 'bg-transparent group-hover:bg-[#3F3F46]'
                      }`}
                    />

                    {/* Task & Client Info */}
                    <div className="flex min-w-0 items-start gap-3 text-right relative z-10">
                      <div className="min-w-0">
                        <span className="block truncate font-bold text-[#FAFAFA] text-xs sm:text-sm group-hover:text-indigo-300 transition-colors">
                          {item.task.title}
                        </span>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                          <span className="bg-[#09090B] border border-[#27272A] px-1.5 py-0.5 rounded text-[10px] text-[#A1A1AA] font-mono uppercase tracking-wider">
                            {item.client.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClientId(item.client.id);
                              setCurrentPage(1);
                            }}
                            className="text-[#FAFAFA] font-sans font-semibold hover:text-indigo-400 hover:underline transition-colors cursor-pointer text-right"
                            title="تصفية مهام هذا العميل"
                          >
                            {item.client.clientName}
                          </button>
                          <span className="text-[#3F3F46]">•</span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4D4D8]">
                            <Building2 className="w-3 h-3 text-[#71717A] shrink-0" />
                            <span>{item.companyLabel}</span>
                          </span>
                          <span className="text-[#3F3F46]">•</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/10 border border-indigo-500/25 text-[10px] font-bold text-indigo-300">
                            <FileText className="w-3 h-3 shrink-0" />
                            <span>{item.contractTypeLabel}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                              item.contractInfo.hasRecordedDuration
                                ? 'bg-[#09090B] border-[#27272A] text-[#D4D4D8]'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            }`}
                          >
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{item.contractInfo.displayLabel}</span>
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                              item.departmentResponsible.isAssigned
                                ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                            }`}
                          >
                            <UserCheck className="w-3 h-3 shrink-0" />
                            <span>
                              مسؤول {item.departmentResponsible.departmentLabelAr}:{' '}
                              {item.departmentResponsible.displayName}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#09090B] border border-[#27272A] text-[11px] font-semibold text-[#E4E4E7]">
                            <UserIcon className="w-3 h-3 text-indigo-400 shrink-0" />
                            <span>مدير الحساب: {item.wholeClientAssigneeName}</span>
                          </span>
                          {canSeeContactNumber && (
                            <>
                              <span className="text-[#3F3F46]">•</span>
                              {item.contactNumber ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#09090B] border border-[#27272A] text-[11px]">
                                  <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                                  <span dir="ltr" className="font-mono font-semibold text-[#FAFAFA] select-all">
                                    {item.contactNumber}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#09090B] border border-[#27272A] text-[10px] text-[#71717A]">
                                  <Phone className="w-3 h-3 opacity-60 shrink-0" />
                                  <span>{NO_CONTACT_NUMBER_LABEL}</span>
                                </span>
                              )}
                            </>
                          )}
                          <span className="text-[#3F3F46]">•</span>
                          <span className="text-[#A1A1AA] font-mono">{formatDateArabic(item.task.dueDate)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Badges & Actions */}
                    <div className="flex flex-wrap sm:flex-nowrap sm:shrink-0 items-center gap-2 relative z-10">
                      <span className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border ${badge.className}`}>
                        {badge.label}
                      </span>

                      {item.whatsAppHref && (
                        <a
                          href={item.whatsAppHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`فتح واتساب العميل (${item.contactNumber})`}
                          className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all cursor-pointer"
                        >
                          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>واتساب</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectClient(item.client.id)}
                        className="px-2.5 py-1.5 text-xs font-bold text-[#A1A1AA] hover:text-indigo-300 bg-transparent hover:bg-indigo-500/10 border border-[#27272A] hover:border-indigo-500/30 rounded-xl transition-all inline-flex items-center gap-1 cursor-pointer"
                        title="عرض التفاصيل"
                      >
                        <span>عرض التفاصيل</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={completingId === item.task.id}
                        onClick={() => complete(item)}
                        className="flex items-center gap-1.5 rounded-xl bg-transparent border border-[#27272A] hover:border-indigo-500/40 hover:bg-indigo-500/15 px-3 py-1.5 text-xs font-bold text-[#FAFAFA] hover:text-indigo-300 transition-all disabled:opacity-50 cursor-pointer shadow-xs"
                      >
                        <CheckCircle2 className="h-4 w-4 text-indigo-400" strokeWidth={2} />
                        <span>{completingId === item.task.id ? 'جارٍ الحفظ...' : 'تم'}</span>
                      </button>

                      {onDeleteTask && (
                        <button
                          type="button"
                          disabled={deletingId === item.task.id}
                          onClick={() => handleDelete(item)}
                          className="p-1.5 text-[#71717A] hover:text-[#F43F5E] bg-transparent hover:bg-[#F43F5E]/10 border border-transparent hover:border-[#F43F5E]/30 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                          title="حذف المهمة نهائياً"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-3 border-t border-[#27272A] bg-[#141416] text-xs">
                <span className="text-[#A1A1AA]">
                  الصفحة <strong className="text-[#FAFAFA] font-mono">{safePage}</strong> من <strong className="text-[#FAFAFA] font-mono">{totalPages}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage === 1}
                    onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                    className="px-3 py-1 rounded-lg bg-[#09090B] border border-[#27272A] text-[#FAFAFA] disabled:opacity-30 disabled:cursor-not-allowed hover:bg-[#27272A] transition-colors cursor-pointer"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
                    className="px-3 py-1 rounded-lg bg-[#09090B] border border-[#27272A] text-[#FAFAFA] disabled:opacity-30 disabled:cursor-not-allowed hover:bg-[#27272A] transition-colors cursor-pointer"
                  >
                    التالي
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmationModal
        isOpen={!!pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => pendingConfirm?.onConfirm()}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmText={pendingConfirm?.confirmText || 'تأكيد'}
        cancelText="إلغاء"
        variant="danger"
      />
    </section>
  );
};


