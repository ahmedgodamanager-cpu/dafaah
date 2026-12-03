import React, { useMemo, useCallback, useState } from 'react';
import { 
  Folder, 
  MessageSquare, 
  Clock, 
  PlusCircle, 
  Edit3, 
  ArrowRightLeft, 
  CalendarDays, 
  Trash2, 
  Archive, 
  ArchiveRestore,
  Link as LinkIcon,
  Eye,
  Key,
  PauseCircle,
  Phone,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Client, DashboardConfig } from '../types';
import { getWhatsAppLink, getDaysDifference, getRemainingContractDays, formatDateArabic } from '../utils/dateUtils';
import { NO_CONTACT_NUMBER_LABEL, getClientContactNumber, getClientContactWhatsAppHref } from '../utils/clientContact';
import { isClientOnHold, isTaskOnHold, getEffectiveHoldReason } from '../utils/holdUtils';
import { usePortalLink } from '../context/PortalLinkContext';
import { VipBadge } from './VipBadge';
import { useAuth } from '../context/AuthContext';
import { isManagerUser, mapLegacyRole } from '../utils/userStatusUtils';
import { canViewClientContactNumber } from '../utils/departmentScope';
import { ClientCredentialsModal } from './ClientCredentialsModal';
import { getClientDriveUrl } from '../utils/portalUtils';

export interface ClientCardProps {
  client: Client;
  currentUserRole?: string;
  usersMap?: Record<string, string>;
  onSelect: (clientId: string) => void;
  /** Leave out to hide the edit button (e.g. on the Users page). */
  onEdit?: (client: Client) => void;
  onDelete?: (clientId: string) => void;
  onArchiveToggle?: (client: Client) => void;
  onAddTask?: (clientId: string) => void;
  onTransfer?: (clientId: string) => void;
  onUpdateClient?: (client: Partial<Client> & { id: string }) => Promise<boolean>;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onClientDragStart?: (e: React.DragEvent, clientId: string) => void;
  onClientDragOver?: (e: React.DragEvent, clientId: string) => void;
  onClientDragEnd?: (e: React.DragEvent) => void;
  onClientDrop?: (e: React.DragEvent, clientId: string) => void;
  isDragging?: boolean;
  isDragOver?: boolean;
  dashboardConfig?: DashboardConfig;
}

export const ClientCard: React.FC<ClientCardProps> = React.memo(({
  client,
  currentUserRole,
  onSelect,
  onEdit,
  onDelete,
  onArchiveToggle,
  onAddTask,
  onTransfer,
  onUpdateClient,
  draggable = false,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  onClientDragStart,
  onClientDragOver,
  onClientDragEnd,
  onClientDrop,
  isDragging = false,
  isDragOver = false,
  dashboardConfig,
  usersMap,
}) => {
  const { user, profile, claimRole, effectiveRole } = useAuth();
  const [isCredentialsOpen, setIsCredentialsOpen] = useState(false);
  const canSeeContactNumber = canViewClientContactNumber(profile, client);
  const resolvedRole = currentUserRole ? mapLegacyRole(currentUserRole) : undefined;
  const canShowAssignedBadge = resolvedRole
    ? (resolvedRole === 'admin' || resolvedRole === 'department_head' || resolvedRole === 'account_manager')
    : isManagerUser(user, profile, claimRole);
  const activeRoleForPortal = resolvedRole || effectiveRole;
  const canManagePortals =
    activeRoleForPortal === 'admin' || activeRoleForPortal === 'account_manager';

  const assignedPersonName = useMemo(() => {
    // 1. If createdBy matches a registered user in usersMap, that is the true owner/creator
    if (client.createdBy && usersMap && usersMap[client.createdBy]) {
      return usersMap[client.createdBy];
    }
    // 2. Explicit owner name
    if (client.ownerName && client.ownerName.trim() !== '') {
      return client.ownerName.trim();
    }
    // 3. Assigned to name
    if (client.assignedToName && client.assignedToName.trim() !== '') {
      return client.assignedToName.trim();
    }
    // 4. Assigned to
    if (client.assignedTo && client.assignedTo.trim() !== '') {
      if (usersMap && usersMap[client.assignedTo]) {
        return usersMap[client.assignedTo];
      }
      return client.assignedTo.trim();
    }
    // 5. Account manager
    if (client.accountManager && client.accountManager.trim() !== '') {
      return client.accountManager.trim();
    }
    // 6. Created by (if already a name instead of an id)
    if (client.createdBy && client.createdBy.trim() !== '') {
      return client.createdBy.trim();
    }
    return 'غير محدد';
  }, [client.ownerName, client.assignedToName, client.assignedTo, client.accountManager, client.createdBy, usersMap]);

  // Memoize client progress percentage, remaining tasks, and task breakdown based strictly on client.tasks
  const stats = useMemo(() => {
    const tasks = client.tasks || [];
    const total = tasks.length;
    if (total === 0) {
      return {
        totalTasks: 0,
        completedTasks: 0,
        remainingTasks: 0,
        delayedTasks: 0,
        dueSoonTasks: 0,
        progressPercent: 0,
      };
    }

    let refDate = new Date();
    if (client.caseStatus === 'hold' && client.holdStartDate) {
      refDate = new Date(client.holdStartDate);
    }

    let completed = 0;
    let delayed = 0;
    let dueSoon = 0;

    const clientHeld = isClientOnHold(client);
    for (let i = 0; i < total; i++) {
      const task = tasks[i];
      if (task.completed) {
        completed++;
      } else if (!clientHeld && !isTaskOnHold(task, client)) {
        const daysDiff = getDaysDifference(task.dueDate, refDate);
        if (daysDiff < 0) {
          delayed++;
        } else if (daysDiff <= 3) {
          dueSoon++;
        }
      }
    }

    const remaining = total - completed;
    const progress = Math.round((completed / total) * 100);

    return {
      totalTasks: total,
      completedTasks: completed,
      remainingTasks: remaining,
      delayedTasks: delayed,
      dueSoonTasks: dueSoon,
      progressPercent: progress,
    };
  }, [client.tasks, client.caseStatus, client.isOnHold, client.holdStartDate]);

  const overdueTasks = useMemo(() => {
    if (isClientOnHold(client)) return [];
    const tasks = client.tasks || [];
    let refDate = new Date();
    if (client.caseStatus === 'hold' && client.holdStartDate) {
      refDate = new Date(client.holdStartDate);
    }
    return tasks.filter(t => !t.completed && !isTaskOnHold(t, client) && getDaysDifference(t.dueDate, refDate) < 0);
  }, [client.tasks, client.caseStatus, client.isOnHold, client.holdStartDate]);

  const waOverdueLink = useMemo(() => {
    if (!client.clientNumber) return '#';
    const overdueCount = overdueTasks.length;
    let message = '';
    
    if (overdueCount > 0) {
      const taskListPreview = overdueTasks
        .slice(0, 5)
        .map(t => `• ${t.title}${t.dueDate ? ` (موعد الاستحقاق: ${formatDateArabic(t.dueDate)})` : ''}`)
        .join('\n');
      const moreTasksText = overdueTasks.length > 5 ? `\n• و ${overdueTasks.length - 5} مهام أخرى...` : '';

      message = `السلام عليكم ورحمة الله وبركاته،
أهلاً بك أستاذ/ة ${client.clientName} 🌸

نود إحاطتكم بخصوص متابعة سير العمل لمشروعكم (${client.companyName || 'رمّاح - Ramah'}):
يوجد لدينا حالياً (${overdueCount}) ${overdueCount === 1 ? 'مهمة متأخرة تتطلب' : overdueCount === 2 ? 'مهمتان متأخرتان تتطلبان' : 'مهام متأخرة تتطلب'} المتابعة والاعتماد:

${taskListPreview}${moreTasksText}

يرجى التكرم بالاطلاع والمتابعة ليتسنى لفريق العمل مواصلة التنفيذ وفق الجدول المحدد.

شاكرين ومقدرين حسن تعاونكم الدائم 🙏`;
    } else {
      message = `السلام عليكم ورحمة الله وبركاته،
أهلاً بك أستاذ/ة ${client.clientName} 🌸

نود إحاطتكم بخصوص متابعة سير العمل لمشروعكم (${client.companyName || 'رمّاح - Ramah'}):
نحيطكم علماً بأن جميع مهام العمل تسير وفق الجدول الزمني المحدد دون أي تأخير، وفريق العمل مستمر في التنفيذ بأعلى جودة.

شاكرين ومقدرين حسن تعاونكم الدائم 🙏`;
    }

    return getWhatsAppLink(client.clientNumber, message);
  }, [client.clientNumber, client.clientName, client.companyName, overdueTasks]);

  const contractDaysDiff = useMemo(() => {
    return getRemainingContractDays(client);
  }, [client.endDate, client.startDate, client.durationMonths, client.caseStatus, client.isLost]);

  const isExpired = contractDaysDiff < 0 || client.isLost;
  const isUrgent = !isExpired && contractDaysDiff <= 5;

  const elapsedContractDaysSinceStart = useMemo(() => {
    return client.startDate ? -getDaysDifference(client.startDate) : -1;
  }, [client.startDate]);

  const isFirstMonth = elapsedContractDaysSinceStart >= 0 && elapsedContractDaysSinceStart <= 30;

  // Memoized action handlers
  const handleCardClick = useCallback(() => {
    onSelect(client.id);
  }, [onSelect, client.id]);

  const handleCardKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target as HTMLElement | null;
      if (target && target !== e.currentTarget && target.closest('button, a, input, select, textarea')) {
        return;
      }
      e.preventDefault();
      onSelect(client.id);
    }
  }, [onSelect, client.id]);

  const handleViewDetailsClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect(client.id);
  }, [onSelect, client.id]);

  const handleOpenCredentialsClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setIsCredentialsOpen(true);
  }, []);

  const safeDriveUrl = useMemo(() => getClientDriveUrl(client), [client]);

  const handleDriveClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!safeDriveUrl) e.preventDefault();
  }, [safeDriveUrl]);

  const handleWhatsAppClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!client.clientNumber) {
      e.preventDefault();
      toast.error('لا يوجد رقم هاتف مسجل لهذا العميل');
    }
  }, [client.clientNumber]);

  const handleAddTaskClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onAddTask?.(client.id);
  }, [onAddTask, client.id]);

  const handleTransferClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onTransfer?.(client.id);
  }, [onTransfer, client.id]);

  const handleArchiveToggleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onArchiveToggle?.(client);
  }, [onArchiveToggle, client]);

  const handleEditClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onEdit?.(client);
  }, [onEdit, client]);

  const handleDeleteClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete?.(client.id);
  }, [onDelete, client.id]);

  const getPortalLink = usePortalLink();
  const handleCopyPortalLink = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const publicUrl = getPortalLink?.(client.id);
    if (!publicUrl) {
      toast.error('تعذّر تجهيز رابط بوابة العميل');
      return;
    }
    try {
      navigator.clipboard.writeText(publicUrl).then(
        () => toast.success('تم نسخ رابط العميل بنجاح'),
        () => toast.error('حدث خطأ أثناء نسخ الرابط')
      );
    } catch {
      toast.error('حدث خطأ أثناء نسخ الرابط');
    }
  }, [getPortalLink, client.id]);

  // Drag and drop handlers
  const handleDragStartInternal = useCallback((e: React.DragEvent) => {
    if (onClientDragStart) {
      onClientDragStart(e, client.id);
    } else if (onDragStart) {
      onDragStart(e);
    }
  }, [onClientDragStart, onDragStart, client.id]);

  const handleDragOverInternal = useCallback((e: React.DragEvent) => {
    if (onClientDragOver) {
      onClientDragOver(e, client.id);
    } else if (onDragOver) {
      onDragOver(e);
    }
  }, [onClientDragOver, onDragOver, client.id]);

  const handleDragEndInternal = useCallback((e: React.DragEvent) => {
    if (onClientDragEnd) {
      onClientDragEnd(e);
    } else if (onDragEnd) {
      onDragEnd(e);
    }
  }, [onClientDragEnd, onDragEnd]);

  const handleDropInternal = useCallback((e: React.DragEvent) => {
    if (onClientDrop) {
      onClientDrop(e, client.id);
    } else if (onDrop) {
      onDrop(e);
    }
  }, [onClientDrop, onDrop, client.id]);

  return (
    <>
    <div 
      role="button"
      tabIndex={0}
      aria-label={`عرض تفاصيل العميل ${client.clientName}`}
      draggable={draggable}
      onDragStart={handleDragStartInternal}
      onDragOver={handleDragOverInternal}
      onDragEnd={handleDragEndInternal}
      onDrop={handleDropInternal}
      onClick={handleCardClick}
      onKeyDown={handleCardKeyDown}
      data-client-card
      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
      className={`relative p-5 flex flex-col justify-between overflow-hidden group cursor-pointer transition-all duration-300 ease-out gap-4.5 min-w-[320px]
      bg-[#F8F8F8] dark:bg-[#121212] border border-gray-200 dark:border-gray-800 rounded-2xl shadow-sm hover:shadow-md
      hover:border-[#593BFE]/40 hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#593BFE]
      print:break-inside-avoid print:w-full print:bg-white print:border-gray-300 print:text-black print:shadow-none print:transform-none print:m-0 print:p-4 print:overflow-visible
      ${
        client.isVip
          ? 'ring-1 ring-amber-400/50 border-amber-400/70 shadow-amber-500/10'
          : isDragOver
            ? 'ring-2 ring-[#593BFE] border-[#593BFE] scale-[1.01]'
            : isExpired 
              ? 'border-rose-300 dark:border-rose-900/40 opacity-80' 
              : ''
      } ${
        isDragging ? 'opacity-30 border-dashed border-gray-400 dark:border-gray-700' : ''
      }`}
    >
      {/* Top Header Section */}
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 
                className="flex-1 min-w-0 text-base font-bold text-[#593BFE] hover:text-[#492de0] print:text-black transition-colors leading-snug truncate overflow-hidden text-ellipsis whitespace-nowrap"
                title={client.clientName}
              >
                {client.clientName}
              </h3>
              {client.isVip && <VipBadge size="sm" />}
            </div>

            {/* Sub-label: First Month & Formal Hold Badge */}
            {(isFirstMonth || isClientOnHold(client)) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {isFirstMonth && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-white bg-[#593BFE] shadow-xs print:bg-white print:border print:border-[#593BFE] print:text-[#593BFE] shrink-0 whitespace-nowrap">
                    <img 
                      src="/star-3d.png" 
                      alt="نجمة الشهر الأول" 
                      className="w-3.5 h-3.5 object-contain inline-block drop-shadow-xs select-none" 
                    />
                    <span>الشهر الأول</span>
                  </span>
                )}
                {isClientOnHold(client) && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 shrink-0 max-w-full truncate"
                    title={getEffectiveHoldReason(null, client)}
                  >
                    <PauseCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="truncate">
                      معلق{client.holdReason ? `: ${client.holdReason}` : ' (SLA متوقف)'}
                    </span>
                  </span>
                )}
              </div>
            )}

            {/* Group Name Badge - In a separate line below First Month */}
            {client.groupName && (
              <div className="mt-2 flex items-center">
                <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-[#1A1A1A] px-2 py-0.5 rounded-md shrink-0 border border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black whitespace-nowrap">
                  {client.groupName}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Tags / Data Badges: Code & Contract Type & Company & Assigned */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-medium bg-white dark:bg-[#1A1A1A] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black">
            {client.code}
          </span>
          {client.contract && (
            <span 
              className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white dark:bg-[#1A1A1A] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black max-w-[200px] truncate"
              title={client.contract}
            >
              {client.contract}
            </span>
          )}
          {client.companyName && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-white dark:bg-[#1A1A1A] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black">
              {client.companyName}
            </span>
          )}
          {canShowAssignedBadge && (
            <span 
              className="inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-full bg-[#593BFE] text-white shadow-xs print:bg-white print:border-gray-400 print:text-black whitespace-nowrap leading-none"
              title={`الموظف المسؤول: ${assignedPersonName}`}
            >
              <img 
                src="/person-icon.png" 
                alt="الموظف المسؤول" 
                className="w-4 h-4 rounded-full object-contain shrink-0 select-none shadow-2xs brightness-110" 
              />
              <span className="text-xs font-medium text-white print:text-black leading-none tracking-normal">
                {assignedPersonName}
              </span>
            </span>
          )}
        </div>

        {/* Visible Contact Number Row (Admin & Account Manager only) */}
        {canSeeContactNumber && (() => {
          const contactNumber = getClientContactNumber(client);
          const directWaHref = getClientContactWhatsAppHref(client);
          return (
            <div className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-gray-700/80">
              {contactNumber ? (
                <>
                  <span className="inline-flex items-center gap-1.5 text-gray-700 dark:text-gray-200 font-mono font-semibold min-w-0 truncate">
                    <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span dir="ltr" className="truncate select-all">
                      {contactNumber}
                    </span>
                  </span>
                  {directWaHref && (
                    <a
                      href={directWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shrink-0"
                      title={`مراسلة ${client.clientName} عبر واتساب (${contactNumber})`}
                    >
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      <span>واتساب</span>
                    </a>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                  <Phone className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <span>{NO_CONTACT_NUMBER_LABEL}</span>
                </span>
              )}
            </div>
          );
        })()}

      </div>

      {/* Dates & Duration (Flexbox Row) */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3 sm:px-3.5 rounded-xl bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black text-xs shadow-2xs">
        <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 print:text-gray-700">
          <CalendarDays className="w-3.5 h-3.5 text-[#593BFE] print:text-gray-500 shrink-0" />
          <span>البداية:</span>
          <span className="text-gray-800 dark:text-gray-100 print:text-black font-mono font-medium">
            {client.startDate ? formatDateArabic(client.startDate) : 'غير محدد'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono">
          {isExpired ? (
            <span className="text-red-600 dark:text-rose-400 font-bold bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-900/40 print:bg-rose-50 print:border-rose-300 print:text-rose-700 px-2.5 py-0.5 rounded-md text-xs">
              العقد منتهي
            </span>
          ) : (
            <span className={`font-bold px-2.5 py-0.5 rounded-md text-xs border ${
              isUrgent 
                ? 'text-red-500 dark:text-rose-400 bg-red-50 dark:bg-rose-950/40 border-red-200 dark:border-rose-900/40 shadow-2xs print:bg-rose-50 print:border-rose-300 print:text-rose-700' 
                : 'text-gray-800 dark:text-gray-100 bg-gray-50 dark:bg-[#121212] border-gray-200 dark:border-gray-700 print:bg-white print:border-gray-300 print:text-black'
            }`}>
              متبقي {contractDaysDiff} يوم
            </span>
          )}
        </div>
      </div>

      {/* Hero: Tasks Progress Bar */}
      <div className="flex flex-col gap-2 pt-0.5">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-gray-800 dark:text-gray-100 font-medium">إنجاز المهام</span>
            {stats.delayedTasks > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-red-500 dark:text-rose-400 font-bold print:text-rose-600 text-[11px] font-mono">
                  ({stats.delayedTasks} متأخر)
                </span>
                {canSeeContactNumber && (
                  <a
                    href={client.clientNumber ? waOverdueLink : '#'}
                    target={client.clientNumber ? '_blank' : '_self'}
                    rel="noopener noreferrer"
                    onClick={handleWhatsAppClick}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shadow-2xs group/wa"
                    title="فتح محادثة واتساب مع رسالة جاهزة بالمهام المتأخرة"
                  >
                    <MessageSquare className="w-3 h-3 text-emerald-600 dark:text-emerald-400 group-hover/wa:scale-110 transition-transform" />
                    <span>تنبيه واتساب</span>
                  </a>
                )}
              </div>
            ) : stats.totalTasks > 0 && stats.progressPercent === 100 ? (
              <span className="text-[#593BFE] font-bold print:text-emerald-700 text-[11px]">
                (مكتمل ✨)
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 print:text-gray-700 font-mono text-xs">
            <span className="text-gray-800 dark:text-gray-100 print:text-black font-bold">{stats.completedTasks}/{stats.totalTasks}</span>
            <span className="text-gray-500 dark:text-gray-400 print:text-gray-500">({Math.round(stats.progressPercent)}%)</span>
          </div>
        </div>

        {/* Electric Purple Progress Bar */}
        <div className="w-full bg-gray-200 dark:bg-gray-800 print:bg-gray-200 print:border print:border-gray-300 h-2 rounded-full overflow-hidden">
          <div 
            className={`h-full rounded-full transition-all duration-500 ease-out ${
              stats.delayedTasks > 0 
                ? 'bg-red-500 dark:bg-rose-500' 
                : 'bg-[#593BFE]'
            }`}
            style={{ width: `${Math.min(100, Math.max(0, stats.progressPercent))}%` }}
          />
        </div>
      </div>

      {/* Action Buttons & Management */}
      <div className="pt-3 border-t border-gray-200 dark:border-gray-800 print:hidden flex flex-wrap items-center justify-between gap-2">
        {/* Quick Action Icons */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {safeDriveUrl && (
            <a
              href={safeDriveUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDriveClick}
              className="p-2 rounded-xl transition-colors text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-gray-200 dark:border-gray-800"
              title="فتح مجلد Google Drive"
            >
              <Folder className="w-4 h-4" />
            </a>
          )}

          {canSeeContactNumber && (
            <a
              href={client.clientNumber ? waOverdueLink : '#'}
              target={client.clientNumber ? '_blank' : '_self'}
              rel="noopener noreferrer"
              onClick={handleWhatsAppClick}
              className={`p-2 rounded-xl transition-colors relative ${
                client.clientNumber
                  ? stats.delayedTasks > 0
                    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800/60 shadow-2xs'
                    : 'text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 border border-gray-200 dark:border-gray-800'
                  : 'text-gray-300 dark:text-gray-600 bg-gray-100 dark:bg-[#1A1A1A] cursor-not-allowed border border-gray-200 dark:border-gray-800'
              }`}
              title={
                !client.clientNumber
                  ? 'لا يوجد رقم هاتف مسجل لهذا العميل'
                  : stats.delayedTasks > 0
                  ? `واتساب: إرسال تنبيه بـ (${stats.delayedTasks}) مهام متأخرة`
                  : 'واتساب: إرسال رسالة متابعة حالة المهام'
              }
            >
              <MessageSquare className="w-4 h-4" />
              {stats.delayedTasks > 0 && client.clientNumber && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                </span>
              )}
            </a>
          )}

          {/* Copy Client Portal Link Button (Admin & Account Manager only) */}
          {canManagePortals && (
            <button
              type="button"
              onClick={handleCopyPortalLink}
              className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-gray-200 dark:border-gray-800 rounded-xl transition-colors cursor-pointer group/portal"
              title="نسخ رابط العميل (بوابة العميل للمشاركة)"
            >
              <LinkIcon className="w-4 h-4 text-slate-400 group-hover/portal:text-[#593BFE] transition-colors" />
            </button>
          )}

          {/* Quick Credentials Button */}
          <button
            type="button"
            onClick={handleOpenCredentialsClick}
            className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-gray-200 dark:border-gray-800 rounded-xl transition-colors cursor-pointer"
            title="حسابات سلة والسوشيال والأكسيس"
            aria-label="حسابات سلة والسوشيال والأكسيس"
          >
            <Key className="w-4 h-4" />
          </button>

          {onAddTask && (
            <button
              type="button"
              onClick={handleAddTaskClick}
              className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-gray-200 dark:border-gray-800 rounded-xl transition-colors cursor-pointer"
              title="إضافة مهمة جديدة"
            >
              <PlusCircle className="w-4 h-4" />
            </button>
          )}

          {onTransfer && (
            <button
              type="button"
              onClick={handleTransferClick}
              className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-gray-200 dark:border-gray-800 rounded-xl transition-colors cursor-pointer"
              title="نقل العميل لمستخدم آخر"
            >
              <ArrowRightLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Archive / Delete Actions */}
        <div className="flex items-center gap-1.5">
          {onArchiveToggle && (
            <button
              type="button"
              onClick={handleArchiveToggleClick}
              className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-transparent hover:border-purple-200 dark:hover:border-[#593BFE]/30 rounded-xl transition-colors cursor-pointer"
              title={client.isArchived ? "استعادة من الأرشيف" : "أرشفة العميل"}
            >
              {client.isArchived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
            </button>
          )}

          {onEdit && (
            <button
              type="button"
              onClick={handleEditClick}
              className="p-2 text-gray-400 hover:text-[#593BFE] hover:bg-purple-50 dark:hover:bg-[#593BFE]/20 border border-transparent hover:border-purple-200 dark:hover:border-[#593BFE]/30 rounded-xl transition-colors cursor-pointer"
              title="تعديل بيانات العميل"
            >
              <Edit3 className="w-4 h-4" />
            </button>
          )}

          {onDelete && (
            <button
              type="button"
              onClick={handleDeleteClick}
              className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 border border-transparent hover:border-red-200 dark:hover:border-red-900/40 rounded-xl transition-colors cursor-pointer"
              title="حذف العميل"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Dedicated Clean Footer: View Details CTA + Last Updated */}
      <div className="border-t border-gray-100 dark:border-gray-800 pt-3 mt-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleViewDetailsClick}
          className="print:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#593BFE] hover:bg-[#492de0] text-white text-xs font-bold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>عرض التفاصيل</span>
        </button>

        {client.lastUpdated ? (
          <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400 font-mono truncate">
            <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500 shrink-0" />
            <span className="font-medium text-gray-600 dark:text-gray-300 truncate tabular-nums">
              {new Date(client.lastUpdated).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-gray-400 dark:text-gray-500 font-mono tabular-nums">{client.code}</span>
        )}
      </div>

    </div>

    {isCredentialsOpen && (
      <ClientCredentialsModal
        isOpen={isCredentialsOpen}
        onClose={() => setIsCredentialsOpen(false)}
        client={client}
        onSave={async () => true}
      />
    )}
    </>
  );
});

ClientCard.displayName = 'ClientCard';
export default ClientCard;
