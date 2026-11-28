import React, { useState, useMemo, useCallback } from 'react';
import {
  Kanban,
  ListChecks,
  Search,
  Filter,
  Calendar,
  AlertTriangle,
  Clock,
  CheckCircle2,
  CalendarClock,
  User as UserIcon,
  Briefcase,
  Building2,
  Eye,
  Trash2,
  GripVertical,
  ArrowLeftRight,
  RotateCcw,
  X,
  Check,
  Loader2,
  PauseCircle,
  Phone,
  MessageCircle,
  FileText,
  UserCheck,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Client, TaskCategory, TaskItem } from '../types';
import { CATEGORIES_INFO } from '../data/initialClients';
import { formatDateArabic, getDaysDifference, getTodayStr, hasValidDueDate } from '../utils/dateUtils';
import {
  NO_CONTACT_NUMBER_LABEL,
  getClientContactNumber,
  getClientContactWhatsAppHref,
  resolveTaskOrClientAssignee,
} from '../utils/clientContact';
import {
  DepartmentResponsibleResolution,
  RecordedContractInfo,
  getClientDepartmentLabelAr,
  getRecordedContractInfo,
  resolveDepartmentResponsibleForTask,
} from '../utils/clientManagement';
import { isTaskOnHold, getEffectiveHoldReason } from '../utils/holdUtils';
import { matchesArabicQuery } from '../utils/searchUtils';
import { useAuth } from '../context/AuthContext';
import { isManagerUser, isAdminUser } from '../utils/userStatusUtils';
import { showArabicErrorToast } from '../utils/errorMessages';
import { KanbanBoardSkeleton, EmptyStateCard } from './LoadingSkeletons';
import { ConfirmationModal } from './ConfirmationModal';
import {
  WAITING_APPROVAL_EMPTY_STATE_AR,
  canViewClientContactNumber,
  filterClientsByDepartmentScope,
  filterTasksByDepartmentScope,
  isDepartmentScopedUser,
  isPendingOrUnassignedDepartmentUser,
} from '../utils/departmentScope';

export type OperationsColumnId = 'overdue' | 'today' | 'upcoming' | 'done';
export type OperationsViewMode = 'board' | 'daily';
export type DueDateFilter = 'all' | 'today' | 'this_week' | 'overdue';

export interface OperationsViewProps {
  clients: Client[];
  onSelectClient: (clientId: string) => void;
  onUpdateTask?: (clientId: string, task: Partial<TaskItem> & { id: string }) => Promise<boolean | void>;
  onDeleteTask?: (clientId: string, taskId: string) => Promise<boolean | void>;
  usersMap?: Record<string, string>;
  loading?: boolean;
}

interface BoardTaskEntry {
  client: Client;
  task: TaskItem;
  column: OperationsColumnId;
  daysDiff: number;
  assigneeName: string;
  wholeClientAssigneeName: string;
  departmentResponsible: DepartmentResponsibleResolution;
  companyLabel: string;
  contractTypeLabel: string;
  contractInfo: RecordedContractInfo;
  contactNumber: string;
  whatsAppHref: string | null;
  departmentLabel: string;
  isOnHold: boolean;
  holdReason: string;
}

const COLUMNS: Array<{
  id: OperationsColumnId;
  title: string;
  subtitle: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
  badgeClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overdue',
    title: 'متأخرة',
    subtitle: 'تجاوزت موعد التسليم',
    accentText: 'text-rose-600 dark:text-rose-400',
    accentBg: 'bg-rose-50/70 dark:bg-rose-950/25',
    accentBorder: 'border-rose-200/80 dark:border-rose-900/50',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
    Icon: AlertTriangle,
  },
  {
    id: 'today',
    title: 'اليوم',
    subtitle: 'مستحقة التنفيذ اليوم',
    accentText: 'text-amber-600 dark:text-amber-400',
    accentBg: 'bg-amber-50/70 dark:bg-amber-950/25',
    accentBorder: 'border-amber-200/80 dark:border-amber-900/50',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
    Icon: Clock,
  },
  {
    id: 'upcoming',
    title: 'قادمة',
    subtitle: 'مجدولة خلال الأيام القادمة',
    accentText: 'text-indigo-600 dark:text-indigo-400',
    accentBg: 'bg-indigo-50/60 dark:bg-indigo-950/25',
    accentBorder: 'border-indigo-200/80 dark:border-indigo-900/50',
    badgeClass: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
    Icon: CalendarClock,
  },
  {
    id: 'done',
    title: 'مكتملة',
    subtitle: 'تم تنفيذها وإغلاقها',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    accentBg: 'bg-emerald-50/60 dark:bg-emerald-950/25',
    accentBorder: 'border-emerald-200/80 dark:border-emerald-900/50',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    Icon: CheckCircle2,
  },
];

function getOffsetDateStr(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function resolveAssigneeName(
  client: Client,
  task: TaskItem,
  usersMap?: Record<string, string>
): string {
  return resolveTaskOrClientAssignee(client, task, usersMap);
}

export const OperationsView: React.FC<OperationsViewProps> = ({
  clients,
  onSelectClient,
  onUpdateTask,
  onDeleteTask,
  usersMap,
  loading = false,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isManager = isManagerUser(user, profile, claimRole);
  const isAdmin = isAdminUser(user, profile, claimRole);

  // Mode toggle: Kanban board vs Daily run list
  const [viewMode, setViewMode] = useState<OperationsViewMode>('board');
  const [includeOverdueInDaily, setIncludeOverdueInDaily] = useState<boolean>(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [departmentFilter, setDepartmentFilter] = useState<TaskCategory | 'all'>('all');
  const [dueDateFilter, setDueDateFilter] = useState<DueDateFilter>('all');

  // Drag-and-drop & mutation state
  const [dragPayload, setDragPayload] = useState<{ clientId: string; taskId: string; fromColumn: OperationsColumnId } | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<OperationsColumnId | null>(null);
  const [updatingTaskKey, setUpdatingTaskKey] = useState<string | null>(null);

  // Delete confirmation state
  const [taskToDelete, setTaskToDelete] = useState<{ clientId: string; clientName: string; task: TaskItem } | null>(null);

  const isDeptScoped = useMemo(() => isDepartmentScopedUser(profile), [profile]);
  const canSeeContactNumber = useMemo(() => canViewClientContactNumber(profile), [profile]);
  const isPendingDeptUser = useMemo(
    () => isPendingOrUnassignedDepartmentUser(profile, clients),
    [profile, clients]
  );

  // Respect Phase 1 soft-delete, role model, and Phase 8 department scoping
  const visibleClients = useMemo(() => {
    const active = clients.filter((c) => c.isDeleted !== true);
    if (isDeptScoped) {
      return filterClientsByDepartmentScope(active, profile);
    }
    return active.filter((c) => {
      if (isManager) return true;
      // Non-managers see clients they own / are assigned to, or clients having tasks assigned to them
      const myUid = user?.uid || '';
      const myName = (profile?.name || user?.displayName || '').trim().toLowerCase();
      const ownsClient =
        c.createdBy === myUid ||
        (myName &&
          [c.ownerName, c.assignedToName, c.assignedTo, c.accountManager].some(
            (v) => (v || '').trim().toLowerCase() === myName
          ));
      if (ownsClient) return true;
      return (c.tasks || []).some(
        (t) =>
          t.createdBy === myUid ||
          t.assignedTo === myUid ||
          (myName && (t.assignedTo || '').trim().toLowerCase() === myName)
      );
    });
  }, [clients, isDeptScoped, isManager, user?.uid, user?.displayName, profile]);

  // Flatten all tasks with computed Kanban column (enforcing department scope)
  const allEntries = useMemo<BoardTaskEntry[]>(() => {
    const list: BoardTaskEntry[] = [];
    for (const client of visibleClients) {
      let refDate = new Date();
      if (client.caseStatus === 'hold' && client.holdStartDate) {
        refDate = new Date(client.holdStartDate);
      }

      const scopedClientTasks = filterTasksByDepartmentScope(client.tasks || [], profile, client);
      for (const task of scopedClientTasks) {
        const hasDate = hasValidDueDate(task);
        const daysDiff = hasDate ? getDaysDifference(task.dueDate, refDate) : 999;
        const taskHeld = !task.completed && isTaskOnHold(task, client);
        const holdReason = taskHeld ? getEffectiveHoldReason(task, client) : '';
        let column: OperationsColumnId;
        if (task.completed) {
          column = 'done';
        } else if (taskHeld) {
          // Formal Hold pauses SLA — held tasks are never counted as overdue
          column = 'upcoming';
        } else if (hasDate && daysDiff < 0) {
          column = 'overdue';
        } else if (hasDate && daysDiff === 0) {
          column = 'today';
        } else {
          column = 'upcoming';
        }

        const catInfo = CATEGORIES_INFO.find((c) => c.id === task.category);
        const contactNumber = canSeeContactNumber ? getClientContactNumber(client) : '';
        const whatsAppHref = canSeeContactNumber ? getClientContactWhatsAppHref(client) : null;
        const wholeClientAssigneeName = resolveTaskOrClientAssignee(client, null, usersMap);
        const departmentResponsible = resolveDepartmentResponsibleForTask(
          client,
          task.category,
          usersMap
        );
        const contractInfo = getRecordedContractInfo(client);
        const companyLabel = (client.companyName || client.groupName || '').trim() || 'بدون شركة';
        const contractTypeLabel = (client.contract || '').trim() || 'عقد غير محدد';
        list.push({
          client,
          task,
          column,
          daysDiff,
          assigneeName: resolveAssigneeName(client, task, usersMap),
          wholeClientAssigneeName,
          departmentResponsible,
          companyLabel,
          contractTypeLabel,
          contractInfo,
          contactNumber,
          whatsAppHref,
          departmentLabel: catInfo?.nameAr || getClientDepartmentLabelAr(task.category),
          isOnHold: taskHeld,
          holdReason,
        });
      }
    }

    // Sort: earliest due date first, then title
    return list.sort((a, b) => {
      const da = a.task.dueDate || '9999-12-31';
      const db = b.task.dueDate || '9999-12-31';
      if (da !== db) return da.localeCompare(db);
      return (a.task.title || '').localeCompare(b.task.title || '', 'ar');
    });
  }, [visibleClients, usersMap, profile]);

  // Filter dropdown options
  const employeeOptions = useMemo(() => {
    const set = new Set<string>();
    allEntries.forEach((e) => {
      if (e.assigneeName && e.assigneeName !== 'غير محدد') set.add(e.assigneeName);
    });
    if (usersMap) {
      Object.values(usersMap).forEach((name) => {
        if (name && name.trim()) set.add(name.trim());
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [allEntries, usersMap]);

  const clientOptions = useMemo(() => {
    return [...visibleClients].sort((a, b) => a.clientName.localeCompare(b.clientName, 'ar'));
  }, [visibleClients]);

  // Count active filters
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count++;
    if (employeeFilter !== 'all') count++;
    if (clientFilter !== 'all') count++;
    if (departmentFilter !== 'all') count++;
    if (dueDateFilter !== 'all') count++;
    return count;
  }, [searchQuery, employeeFilter, clientFilter, departmentFilter, dueDateFilter]);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setEmployeeFilter('all');
    setClientFilter('all');
    setDepartmentFilter('all');
    setDueDateFilter('all');
  }, []);

  // Apply all filters
  const filteredEntries = useMemo(() => {
    return allEntries.filter((entry) => {
      if (
        employeeFilter !== 'all' &&
        entry.assigneeName !== employeeFilter &&
        entry.wholeClientAssigneeName !== employeeFilter &&
        (!entry.departmentResponsible.isAssigned ||
          entry.departmentResponsible.displayName !== employeeFilter)
      ) {
        return false;
      }
      if (clientFilter !== 'all' && entry.client.id !== clientFilter) {
        return false;
      }
      if (departmentFilter !== 'all' && entry.task.category !== departmentFilter) {
        return false;
      }
      if (dueDateFilter !== 'all') {
        const hasDate = hasValidDueDate(entry.task);
        if (!hasDate) return false;
        if (dueDateFilter === 'today' && (entry.isOnHold || entry.daysDiff !== 0)) return false;
        if (dueDateFilter === 'overdue' && (entry.task.completed || entry.isOnHold || entry.daysDiff >= 0)) return false;
        if (dueDateFilter === 'this_week' && (entry.daysDiff < 0 || entry.daysDiff > 7)) return false;
      }
      if (searchQuery.trim()) {
        const matched = matchesArabicQuery(
          searchQuery,
          entry.task.title,
          entry.task.notes,
          entry.client.clientName,
          entry.client.code,
          entry.companyLabel,
          entry.contractTypeLabel,
          entry.contractInfo.displayLabel,
          entry.contactNumber,
          entry.wholeClientAssigneeName,
          entry.departmentResponsible.displayName,
          entry.assigneeName,
          entry.departmentLabel
        );
        if (!matched) return false;
      }
      return true;
    });
  }, [allEntries, employeeFilter, clientFilter, departmentFilter, dueDateFilter, searchQuery]);

  // Group into Kanban columns
  const columnGroups = useMemo<Record<OperationsColumnId, BoardTaskEntry[]>>(() => {
    const groups: Record<OperationsColumnId, BoardTaskEntry[]> = {
      overdue: [],
      today: [],
      upcoming: [],
      done: [],
    };
    filteredEntries.forEach((entry) => {
      groups[entry.column].push(entry);
    });
    return groups;
  }, [filteredEntries]);

  // Daily Run List: today's tasks (completed today OR due today, plus optional overdue carry-overs) grouped by employee
  const dailyGroups = useMemo(() => {
    const todayStr = getTodayStr();
    const dailyTasks = filteredEntries.filter((entry) => {
      const isDueToday = hasValidDueDate(entry.task) && entry.daysDiff === 0;
      const isCompletedToday = entry.task.completed && entry.task.completedAt === todayStr;
      const isOverdue = !entry.task.completed && hasValidDueDate(entry.task) && entry.daysDiff < 0;
      return isDueToday || isCompletedToday || (includeOverdueInDaily && isOverdue);
    });

    const map = new Map<string, BoardTaskEntry[]>();
    dailyTasks.forEach((entry) => {
      const key = entry.assigneeName || 'غير محدد';
      const arr = map.get(key) || [];
      arr.push(entry);
      map.set(key, arr);
    });

    return Array.from(map.entries())
      .map(([employee, items]) => {
        // Order: incomplete overdue first, then incomplete today by due time/date, then completed
        const sorted = [...items].sort((a, b) => {
          if (a.task.completed !== b.task.completed) return a.task.completed ? 1 : -1;
          if (a.daysDiff !== b.daysDiff) return a.daysDiff - b.daysDiff;
          return (a.task.dueDate || '').localeCompare(b.task.dueDate || '');
        });
        const completed = sorted.filter((i) => i.task.completed).length;
        return {
          employee,
          items: sorted,
          total: sorted.length,
          completed,
          progressPercent: sorted.length > 0 ? Math.round((completed / sorted.length) * 100) : 0,
        };
      })
      .sort((a, b) => b.total - a.total || a.employee.localeCompare(b.employee, 'ar'));
  }, [filteredEntries, includeOverdueInDaily]);

  // Move task between columns (uses existing updateTask flow -> keeps audit trail & activities)
  const moveTaskToColumn = useCallback(
    async (entry: BoardTaskEntry, targetColumn: OperationsColumnId) => {
      if (!onUpdateTask || entry.column === targetColumn) return;

      const todayStr = getTodayStr();
      const tomorrowStr = getOffsetDateStr(1);
      const yesterdayStr = getOffsetDateStr(-1);

      let updates: Partial<TaskItem> & { id: string };
      let feedbackMsg = '';

      if (targetColumn === 'done') {
        updates = {
          ...entry.task,
          id: entry.task.id,
          completed: true,
          completedAt: todayStr,
        };
        feedbackMsg = `تم إكمال المهمة "${entry.task.title}"`;
      } else if (targetColumn === 'today') {
        updates = {
          ...entry.task,
          id: entry.task.id,
          completed: false,
          completedAt: undefined,
          dueDate: todayStr,
        };
        feedbackMsg = `تم نقل المهمة "${entry.task.title}" إلى قائمة اليوم`;
      } else if (targetColumn === 'upcoming') {
        updates = {
          ...entry.task,
          id: entry.task.id,
          completed: false,
          completedAt: undefined,
          dueDate: entry.daysDiff > 0 && hasValidDueDate(entry.task) ? entry.task.dueDate : tomorrowStr,
        };
        feedbackMsg = `تمت جدولة المهمة "${entry.task.title}" ضمن المهام القادمة`;
      } else {
        updates = {
          ...entry.task,
          id: entry.task.id,
          completed: false,
          completedAt: undefined,
          dueDate: entry.daysDiff < 0 && hasValidDueDate(entry.task) ? entry.task.dueDate : yesterdayStr,
        };
        feedbackMsg = `تم نقل المهمة "${entry.task.title}" إلى المتأخرة`;
      }

      const key = `${entry.client.id}:${entry.task.id}`;
      setUpdatingTaskKey(key);
      try {
        const res = await onUpdateTask(entry.client.id, updates);
        if (res !== false) {
          toast.success(feedbackMsg, { id: `ops-move-${entry.task.id}` });
        }
      } catch (err) {
        showArabicErrorToast(err, {
          context: 'save',
          onRetry: () => {
            moveTaskToColumn(entry, targetColumn);
          },
        });
      } finally {
        setUpdatingTaskKey(null);
      }
    },
    [onUpdateTask]
  );

  const handleToggleDoneQuick = useCallback(
    async (entry: BoardTaskEntry) => {
      if (!onUpdateTask) return;
      const nextCompleted = !entry.task.completed;
      const targetColumn: OperationsColumnId = nextCompleted
        ? 'done'
        : entry.daysDiff < 0
        ? 'overdue'
        : entry.daysDiff === 0
        ? 'today'
        : 'upcoming';

      const key = `${entry.client.id}:${entry.task.id}`;
      setUpdatingTaskKey(key);
      try {
        const res = await onUpdateTask(entry.client.id, {
          ...entry.task,
          id: entry.task.id,
          completed: nextCompleted,
          completedAt: nextCompleted ? getTodayStr() : undefined,
        });
        if (res !== false) {
          toast.success(
            nextCompleted
              ? `تم إنجاز المهمة "${entry.task.title}"`
              : `تمت إعادة فتح المهمة "${entry.task.title}" (${COLUMNS.find((c) => c.id === targetColumn)?.title || ''})`,
            { id: `ops-toggle-${entry.task.id}` }
          );
        }
      } catch (err) {
        showArabicErrorToast(err, {
          context: 'save',
          onRetry: () => {
            handleToggleDoneQuick(entry);
          },
        });
      } finally {
        setUpdatingTaskKey(null);
      }
    },
    [onUpdateTask]
  );

  // Drag handlers
  const handleDragStart = (e: React.DragEvent, entry: BoardTaskEntry) => {
    setDragPayload({ clientId: entry.client.id, taskId: entry.task.id, fromColumn: entry.column });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${entry.client.id}::${entry.task.id}`);
  };

  const handleDragOverColumn = (e: React.DragEvent, colId: OperationsColumnId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== colId) {
      setDragOverColumn(colId);
    }
  };

  const handleDropOnColumn = (e: React.DragEvent, targetColId: OperationsColumnId) => {
    e.preventDefault();
    setDragOverColumn(null);

    let clientId = dragPayload?.clientId;
    let taskId = dragPayload?.taskId;
    if (!clientId || !taskId) {
      const raw = e.dataTransfer.getData('text/plain');
      if (raw && raw.includes('::')) {
        [clientId, taskId] = raw.split('::');
      }
    }
    setDragPayload(null);

    if (!clientId || !taskId) return;
    const entry = allEntries.find((x) => x.client.id === clientId && x.task.id === taskId);
    if (entry && entry.column !== targetColId) {
      moveTaskToColumn(entry, targetColId);
    }
  };

  const handleConfirmDeleteTask = useCallback(async () => {
    if (!taskToDelete || !onDeleteTask) return;
    try {
      await onDeleteTask(taskToDelete.clientId, taskToDelete.task.id);
    } catch (err) {
      showArabicErrorToast(err, { context: 'delete' });
    } finally {
      setTaskToDelete(null);
    }
  }, [taskToDelete, onDeleteTask]);

  if (loading) {
    return <KanbanBoardSkeleton />;
  }

  if (isPendingDeptUser) {
    return (
      <div className="py-6" dir="rtl">
        <EmptyStateCard
          title={WAITING_APPROVAL_EMPTY_STATE_AR}
          description="لم يعتمد المدير صلاحية قسمك والعملاء المخصّصين لك بعد. ستظهر مهام قسمك هنا فور الاعتماد."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header & Mode Switcher */}
      <div className="bg-[var(--surface)] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 flex items-center justify-center shrink-0">
              <Kanban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-[var(--text)] flex items-center gap-2 flex-wrap">
                <span>لوحة مهام الأوبريشن</span>
                <span className="text-xs font-mono font-bold tabular-nums px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                  {filteredEntries.length} مهمة
                </span>
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                إدارة وتوزيع المهام اليومية عبر الأعمدة مع السحب والإفلات أو النقل السريع وقائمة تشغيل اليوم حسب الموظف.
              </p>
            </div>
          </div>

          {/* Board / Daily Run List View Toggle */}
          <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto">
            <div className="flex sm:inline-flex w-full sm:w-auto items-center bg-slate-100 dark:bg-[#121215] p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                  viewMode === 'board'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Kanban className="w-3.5 h-3.5 shrink-0" />
                <span>لوحة المهام (Board)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('daily')}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                  viewMode === 'daily'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5 shrink-0" />
                <span>قائمة تشغيل اليوم</span>
              </button>
            </div>
          </div>
        </div>

        {/* Summary KPIs Strip (Single-Elevation, Tabular Numerals) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          {COLUMNS.map((col) => {
            const count = columnGroups[col.id].length;
            const ColIcon = col.Icon;
            return (
              <div
                key={col.id}
                className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${col.accentBg} ${col.accentBorder}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ColIcon className={`w-4 h-4 shrink-0 ${col.accentText}`} />
                  <span className="text-xs font-bold text-[var(--text)] truncate">{col.title}</span>
                </div>
                <span className={`text-base font-black font-mono tabular-nums ${col.accentText}`}>
                  {count}
                </span>
              </div>
            );
          })}
        </div>

        {/* Filters Bar */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {/* Text search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم المهمة أو العميل أو الكود..."
                aria-label="بحث في مهام الأوبريشن"
                className="w-full pr-9 pl-3 py-2 bg-slate-50 dark:bg-[#141416] border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-[var(--text)] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            {/* Employee filter */}
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              aria-label="تصفية حسب الموظف"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              <option value="all">كل الموظفين ({employeeOptions.length})</option>
              {employeeOptions.map((emp) => (
                <option key={emp} value={emp}>
                  {emp}
                </option>
              ))}
            </select>

            {/* Client filter */}
            <select
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              aria-label="تصفية حسب العميل"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              <option value="all">كل العملاء ({clientOptions.length})</option>
              {clientOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clientName} ({c.code})
                </option>
              ))}
            </select>

            {/* Department filter */}
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value as TaskCategory | 'all')}
              aria-label="تصفية حسب القسم"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              <option value="all">كل الأقسام</option>
              {CATEGORIES_INFO.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.nameAr}
                </option>
              ))}
            </select>

            {/* Due date filter */}
            <select
              value={dueDateFilter}
              onChange={(e) => setDueDateFilter(e.target.value as DueDateFilter)}
              aria-label="تصفية حسب تاريخ الاستحقاق"
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#141416] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              <option value="all">كل المواعيد</option>
              <option value="today">اليوم فقط</option>
              <option value="this_week">هذا الأسبوع (7 أيام)</option>
              <option value="overdue">المتأخرة فقط</option>
            </select>
          </div>

          {/* Active filter count + clear action + Daily toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              {activeFilterCount > 0 ? (
                <>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 font-bold tabular-nums">
                    <Filter className="w-3 h-3" />
                    <span>الفلاتر النشطة: {activeFilterCount}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 font-bold transition-colors cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>مسح الفلاتر</span>
                  </button>
                </>
              ) : (
                <span className="text-[11px] text-[var(--text-muted)]">
                  اسحب البطاقات بين الأعمدة أو استخدم أزرار النقل السريع لتحديث حالة المهمة مباشرة.
                </span>
              )}
            </div>

            {viewMode === 'daily' && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeOverdueInDaily}
                  onChange={(e) => setIncludeOverdueInDaily(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
                />
                <span>تضمين المهام المتأخرة مع تشغيل اليوم</span>
              </label>
            )}
          </div>
        </div>
      </div>

      {/* Content Area */}
      {allEntries.length === 0 ? (
        <EmptyStateCard
          isFilterEmpty={false}
          title="لا توجد مهام مسجلة في الأوبريشن حالياً"
          description="ستظهر جميع مهام العملاء النشطين هنا فور إضافتها من صفحة أي عميل."
        />
      ) : filteredEntries.length === 0 ? (
        <EmptyStateCard
          isFilterEmpty
          title="لا توجد نتائج مطابقة"
          description="لم يتم العثور على مهام تطابق الفلاتر المحددة حالياً. يمكنك مسح الفلاتر لعرض جميع المهام."
          actionLabel="مسح الفلاتر"
          onAction={handleClearFilters}
        />
      ) : viewMode === 'board' ? (
        /* KANBAN BOARD VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col) => {
            const colTasks = columnGroups[col.id];
            const ColIcon = col.Icon;
            const isDropTarget = dragOverColumn === col.id && dragPayload?.fromColumn !== col.id;

            return (
              <section
                key={col.id}
                aria-label={`عمود ${col.title}`}
                onDragOver={(e) => handleDragOverColumn(e, col.id)}
                onDragLeave={() => {
                  if (dragOverColumn === col.id) setDragOverColumn(null);
                }}
                onDrop={(e) => handleDropOnColumn(e, col.id)}
                className={`bg-[var(--surface)] rounded-2xl border transition-all flex flex-col md:min-h-[420px] md:max-h-[75vh] ${
                  isDropTarget
                    ? 'border-indigo-500 ring-2 ring-indigo-500/30 bg-indigo-50/30 dark:bg-indigo-950/20'
                    : 'border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {/* Column Header */}
                <div className="px-4 py-3.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 sticky top-0 bg-[var(--surface)] rounded-t-2xl z-10">
                  <div className="flex items-center gap-2 min-w-0">
                    <ColIcon className={`w-4 h-4 shrink-0 ${col.accentText}`} />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--text)] truncate">{col.title}</h3>
                      <p className="text-[10px] text-[var(--text-muted)] truncate">{col.subtitle}</p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-black font-mono tabular-nums border shrink-0 ${col.badgeClass}`}
                  >
                    {colTasks.length}
                  </span>
                </div>

                {/* Column Cards */}
                <div className="p-3 space-y-2.5 overflow-y-auto flex-1 custom-scrollbar">
                  {colTasks.length === 0 ? (
                    <div className="py-10 px-3 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-[11px] text-[var(--text-muted)]">
                      لا توجد مهام في هذا العمود
                    </div>
                  ) : (
                    colTasks.map((entry) => {
                      const taskKey = `${entry.client.id}:${entry.task.id}`;
                      const isBusy = updatingTaskKey === taskKey;

                      return (
                        <article
                          key={taskKey}
                          draggable={!!onUpdateTask && !isBusy}
                          onDragStart={(e) => handleDragStart(e, entry)}
                          onDragEnd={() => {
                            setDragPayload(null);
                            setDragOverColumn(null);
                          }}
                          className={`p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#141416] hover:border-indigo-400/60 dark:hover:border-indigo-500/50 transition-all space-y-2.5 ${
                            isBusy ? 'opacity-60 pointer-events-none' : 'cursor-grab active:cursor-grabbing'
                          }`}
                        >
                          {/* Top row: Client badge + drag handle + View Details */}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectClient(entry.client.id)}
                              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline min-w-0 cursor-pointer text-right"
                              title={`فتح تفاصيل ${entry.client.clientName}`}
                            >
                              <Briefcase className="w-3 h-3 shrink-0" />
                              <span className="truncate">{entry.client.clientName}</span>
                              {entry.client.code && (
                                <span className="font-mono text-[10px] opacity-75 shrink-0">
                                  ({entry.client.code})
                                </span>
                              )}
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSelectClient(entry.client.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer whitespace-nowrap"
                                title="عرض تفاصيل العميل"
                              >
                                <Eye className="w-3 h-3" />
                                <span>عرض التفاصيل</span>
                              </button>
                              <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            </div>
                          </div>

                          {/* Task Title */}
                          <p
                            className={`text-xs font-bold leading-snug ${
                              entry.task.completed
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {entry.task.title}
                          </p>

                          {/* Formal Hold Badge & Reason (SLA Paused) */}
                          {entry.isOnHold && (
                            <div
                              className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px]"
                              title={entry.holdReason}
                            >
                              <PauseCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                              <div className="min-w-0">
                                <span className="font-black">معلق (SLA متوقف)</span>
                                {entry.holdReason && (
                                  <span className="block text-[10px] opacity-90 truncate">
                                    {entry.holdReason}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Client Basic Info: Company + Contract Type + Recorded Duration */}
                          <div className="rounded-lg bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 px-2.5 py-2 space-y-1 text-[10px]">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                                <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{entry.companyLabel}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold">
                                <FileText className="w-2.5 h-2.5 shrink-0" />
                                <span>{entry.contractTypeLabel}</span>
                              </span>
                            </div>
                            <div className="flex items-center gap-1 text-[10px]">
                              <Calendar className="w-2.5 h-2.5 shrink-0 text-slate-400" />
                              <span className="text-[var(--text-muted)]">العقد:</span>
                              <span
                                className={
                                  entry.contractInfo.hasRecordedDuration
                                    ? 'font-semibold text-slate-700 dark:text-slate-200'
                                    : 'font-bold text-amber-700 dark:text-amber-300'
                                }
                              >
                                {entry.contractInfo.displayLabel}
                              </span>
                            </div>
                          </div>

                          {/* Meta Badges: Department Responsible, Whole-Client Manager, Due Date */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold border ${
                                entry.departmentResponsible.isAssigned
                                  ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25'
                                  : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25'
                              }`}
                              title={`مسؤول ${entry.departmentResponsible.departmentLabelAr}`}
                            >
                              <UserCheck className="w-2.5 h-2.5 shrink-0" />
                              <span>
                                مسؤول {entry.departmentResponsible.departmentLabelAr}:{' '}
                                {entry.departmentResponsible.displayName}
                              </span>
                            </span>
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300 font-semibold border border-slate-200/70 dark:border-slate-700/70 max-w-full truncate"
                              title={`مدير الحساب (العميل بالكامل): ${entry.wholeClientAssigneeName}`}
                            >
                              <UserIcon className="w-2.5 h-2.5 opacity-70 shrink-0" />
                              <span className="truncate">
                                مدير الحساب: {entry.wholeClientAssigneeName}
                              </span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono font-bold tabular-nums border ${
                                entry.column === 'overdue'
                                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
                                  : entry.column === 'today'
                                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                                  : 'bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-slate-700/70'
                              }`}
                            >
                              <Calendar className="w-2.5 h-2.5 shrink-0" />
                              <span>
                                {hasValidDueDate(entry.task)
                                  ? formatDateArabic(entry.task.dueDate)
                                  : 'بدون موعد'}
                              </span>
                            </span>
                          </div>

                          {/* Visible Client Contact Number + WhatsApp Link (Admin & Account Manager only) */}
                          {canSeeContactNumber && (
                            <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                              {entry.contactNumber ? (
                                <>
                                  <span
                                    className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-mono font-semibold min-w-0 truncate"
                                    title={`رقم تواصل العميل: ${entry.contactNumber}`}
                                  >
                                    <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span dir="ltr" className="truncate select-all">
                                      {entry.contactNumber}
                                    </span>
                                  </span>
                                  {entry.whatsAppHref && (
                                    <a
                                      href={entry.whatsAppHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors shrink-0"
                                      title={`مراسلة ${entry.client.clientName} عبر واتساب (${entry.contactNumber})`}
                                    >
                                      <MessageCircle className="w-3 h-3 shrink-0" />
                                      <span>واتساب</span>
                                    </a>
                                  )}
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                  <Phone className="w-3 h-3 opacity-60 shrink-0" />
                                  <span>{NO_CONTACT_NUMBER_LABEL}</span>
                                </span>
                              )}
                            </div>
                          )}

                          {/* Quick Move & Status Controls (Accessible without drag-and-drop) */}
                          {onUpdateTask && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1.5 flex-wrap">
                              <div className="flex items-center gap-1 flex-wrap">
                                {entry.column !== 'done' ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => moveTaskToColumn(entry, 'done')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                                    title="تحديد كمكتملة"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    )}
                                    <span>إكمال</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => moveTaskToColumn(entry, 'today')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 transition-colors cursor-pointer"
                                    title="إعادة فتح المهمة لليوم"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>إعادة فتح</span>
                                  </button>
                                )}

                                {entry.column !== 'today' && entry.column !== 'done' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => moveTaskToColumn(entry, 'today')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/15 hover:text-amber-700 dark:hover:text-amber-300 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                    title="نقل إلى عمود اليوم"
                                  >
                                    <ArrowLeftRight className="w-2.5 h-2.5" />
                                    <span>لليوم</span>
                                  </button>
                                )}

                                {entry.column !== 'upcoming' && entry.column !== 'done' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => moveTaskToColumn(entry, 'upcoming')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-500/15 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                                    title="تأجيل إلى القادمة"
                                  >
                                    <ArrowLeftRight className="w-2.5 h-2.5" />
                                    <span>قادمة</span>
                                  </button>
                                )}
                              </div>

                              {onDeleteTask && isAdmin && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setTaskToDelete({
                                      clientId: entry.client.id,
                                      clientName: entry.client.clientName,
                                      task: entry.task,
                                    })
                                  }
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                  title="حذف المهمة"
                                  aria-label={`حذف المهمة ${entry.task.title}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* DAILY RUN LIST VIEW ('قائمة تشغيل اليوم') */
        <div className="space-y-4">
          {dailyGroups.length === 0 ? (
            <EmptyStateCard
              isFilterEmpty={activeFilterCount > 0}
              title={activeFilterCount > 0 ? 'لا توجد نتائج مطابقة' : 'لا توجد مهام مجدولة لتشغيل اليوم'}
              description={
                activeFilterCount > 0
                  ? 'لا توجد مهام تشغيل لليوم تطابق الفلاتر النشطة.'
                  : 'رائع! جميع مهام اليوم منجزة أو لا توجد استحقاقات مجدولة لتاريخ اليوم.'
              }
              actionLabel={activeFilterCount > 0 ? 'مسح الفلاتر' : undefined}
              onAction={activeFilterCount > 0 ? handleClearFilters : undefined}
            />
          ) : (
            dailyGroups.map((group) => (
              <section
                key={group.employee}
                className="bg-[var(--surface)] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-xs"
              >
                {/* Employee Header with Progress Count */}
                <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-[#141416] border-b border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--text)] truncate">{group.employee}</h3>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                        أنجز {group.completed} من {group.total} مهام اليوم ({group.progressPercent}%)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 w-full sm:w-56">
                    <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          group.progressPercent === 100 ? 'bg-emerald-500' : 'bg-indigo-500'
                        }`}
                        style={{ width: `${group.progressPercent}%` }}
                      />
                    </div>
                    <span className="text-xs font-black font-mono tabular-nums text-[var(--text)] shrink-0">
                      {group.completed}/{group.total}
                    </span>
                  </div>
                </div>

                {/* Employee Tasks Rows */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {group.items.map((entry) => {
                    const taskKey = `${entry.client.id}:${entry.task.id}`;
                    const isBusy = updatingTaskKey === taskKey;
                    const isOverdue = !entry.task.completed && entry.daysDiff < 0;

                    return (
                      <div
                        key={taskKey}
                        className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#1C1C20]/70 transition-colors ${
                          isBusy ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <button
                            type="button"
                            disabled={!onUpdateTask || isBusy}
                            onClick={() => handleToggleDoneQuick(entry)}
                            aria-label={entry.task.completed ? 'إعادة فتح المهمة' : 'تحديد المهمة كمكتملة'}
                            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                              entry.task.completed
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600 hover:border-indigo-500'
                            }`}
                          >
                            {entry.task.completed && <Check className="w-3.5 h-3.5" />}
                          </button>

                          <div className="min-w-0 space-y-1">
                            <p
                              className={`text-sm font-bold leading-snug ${
                                entry.task.completed
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-[var(--text)]'
                              }`}
                            >
                              {entry.task.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                {entry.client.clientName} ({entry.client.code})
                              </span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                                <Building2 className="w-3 h-3 opacity-75 shrink-0" />
                                <span>{entry.companyLabel}</span>
                              </span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                <FileText className="w-2.5 h-2.5 shrink-0" />
                                <span>{entry.contractTypeLabel}</span>
                              </span>
                              <span
                                className={`text-[10px] font-bold ${
                                  entry.contractInfo.hasRecordedDuration
                                    ? 'text-slate-700 dark:text-slate-300'
                                    : 'text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                ({entry.contractInfo.displayLabel})
                              </span>
                              <span>•</span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  entry.departmentResponsible.isAssigned
                                    ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25'
                                    : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25'
                                }`}
                              >
                                <UserCheck className="w-3 h-3 shrink-0" />
                                <span>
                                  مسؤول {entry.departmentResponsible.departmentLabelAr}:{' '}
                                  {entry.departmentResponsible.displayName}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold">
                                <UserIcon className="w-3 h-3 opacity-75 shrink-0" />
                                <span>مدير الحساب: {entry.wholeClientAssigneeName}</span>
                              </span>
                              {canSeeContactNumber && (
                                <>
                                  <span>•</span>
                                  {entry.contactNumber ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span dir="ltr" className="font-mono font-semibold text-slate-700 dark:text-slate-300 select-all">
                                        {entry.contactNumber}
                                      </span>
                                      {entry.whatsAppHref && (
                                        <a
                                          href={entry.whatsAppHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors"
                                          title={`واتساب ${entry.client.clientName}`}
                                        >
                                          <MessageCircle className="w-3 h-3 shrink-0" />
                                          <span>واتساب</span>
                                        </a>
                                      )}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                      <Phone className="w-3 h-3 opacity-60 shrink-0" />
                                      <span>{NO_CONTACT_NUMBER_LABEL}</span>
                                    </span>
                                  )}
                                </>
                              )}
                              <span>•</span>
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  isOverdue
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : entry.task.completed
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isOverdue
                                  ? `متأخرة (${Math.abs(entry.daysDiff)} يوم) — ${formatDateArabic(entry.task.dueDate)}`
                                  : entry.task.completed
                                  ? 'مكتملة'
                                  : `اليوم — ${formatDateArabic(entry.task.dueDate)}`}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            onClick={() => onSelectClient(entry.client.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض التفاصيل</span>
                          </button>
                          {onDeleteTask && isAdmin && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setTaskToDelete({
                                  clientId: entry.client.id,
                                  clientName: entry.client.clientName,
                                  task: entry.task,
                                })
                              }
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                              title="حذف المهمة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* Delete Task Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!taskToDelete}
        onClose={() => setTaskToDelete(null)}
        onConfirm={handleConfirmDeleteTask}
        title="تأكيد حذف المهمة"
        message={
          taskToDelete
            ? `هل أنت متأكد من حذف المهمة "${taskToDelete.task.title}" التابعة للعميل "${taskToDelete.clientName}"؟ لا يمكن التراجع عن هذا الإجراء.`
            : ''
        }
        confirmText="حذف المهمة"
        cancelText="إلغاء"
        variant="danger"
      />
    </div>
  );
};

export default OperationsView;
