import React, { useState, useEffect, useMemo, useCallback, Suspense, lazy } from 'react';
import { Client, TaskItem, FilterState, TaskAlert, DailyActivation, DashboardConfig } from './types';
import { generateAlertsForClients, calculateClientProgress, getDaysDifference, getRemainingContractDays, addBusinessDays } from './utils/dateUtils';
import { Toaster, toast } from 'react-hot-toast';
import { AppHeader, AppPageTransition, type AppView } from './components/AppExperience';
import { StatsOverview } from './components/StatsOverview';
import { ClientCard } from './components/ClientCard';
import { ClientListTable } from './components/ClientListTable';
import { ClientDetailPage } from './components/ClientDetailPage';
import { AlertsDrawer } from './components/AlertsDrawer';
import { ClientFormModal } from './components/ClientFormModal';
import { AddTaskModal } from './components/AddTaskModal';
import { AddActivationModal } from './components/AddActivationModal';
import { TaskAlertModal } from './components/TaskAlertModal';
import { TasksListModal } from './components/TasksListModal';
import { Clock, AlertTriangle } from 'lucide-react';
import { DashboardCustomizerModal } from './components/DashboardCustomizerModal';
import { Building2, ChevronUp, ChevronDown, Database, LayoutGrid, List, Archive, ChevronLeft, Home, ArrowLeftRight } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { Login } from './components/Login';
import { SuspendedUserScreen } from './components/SuspendedUserScreen';
import { isUserSuspended, isAdminUser, isLeadershipUser, isManagerUser, mapLegacyRole } from './utils/userStatusUtils';
import { useFirestoreData } from './hooks/useFirestoreData';
import { PortalLinkProvider } from './context/PortalLinkContext';
import type { EscalationRecipient } from './utils/escalationUtils';
import type { TransferCandidateUser } from './utils/clientManagement';
import { portalDocToClient, sanitizeClientForPortal } from './utils/portalUtils';
import { useSlaNotifications } from './utils/notificationUtils';
import { ConfirmationModal } from './components/ConfirmationModal';
import { checkClientDuplication } from './utils/clientValidation';
import { collection, onSnapshot, query, getDocs, doc, getDoc } from 'firebase/firestore';
import { db, waitForSavesToFinish } from './firebase';
import { ClientPortalView } from './components/ClientPortalView';
import { EscalationModal } from './components/EscalationModal';
import { ExecutiveReportModal } from './components/ExecutiveReportModal';
import { Footer } from './components/Footer';
import { matchesArabicQuery } from './utils/searchUtils';
import {
  DashboardSkeleton,
  KanbanBoardSkeleton,
  TableSkeleton,
  ClientDetailSkeleton,
  CalendarSkeleton,
  ReportsSkeleton,
  EmptyStateCard,
} from './components/LoadingSkeletons';

import {
  WAITING_APPROVAL_EMPTY_STATE_AR,
  filterClientsByDepartmentScope,
  filterNotificationsByDepartmentScope,
  isDepartmentScopedUser,
  isPendingOrUnassignedDepartmentUser,
} from './utils/departmentScope';

// استيراد الصفحات والتبويبات بشكل كسول (Lazy Loading & Code Splitting)
const OperationsTab = lazy(() => import('./components/OperationsTab'));
const ArchiveTab = lazy(() => import('./components/ArchiveTab'));
const GlobalActivationsView = lazy(() => import('./components/GlobalActivationsView').then(m => ({ default: m.GlobalActivationsView })));
const ReportsHubView = lazy(() => import('./components/ReportsHubView').then(m => ({ default: m.ReportsHubView })));
const UsersView = lazy(() => import('./components/UsersView').then(m => ({ default: m.UsersView })));
const CalendarView = lazy(() => import('./components/CalendarView').then(m => ({ default: m.CalendarView })));
const AuditLogView = lazy(() => import('./components/AuditLogView').then(m => ({ default: m.AuditLogView })));
const ExportCenterView = lazy(() => import('./components/ExportCenterView').then(m => ({ default: m.ExportCenterView })));
const ClientManagementSection = lazy(() => import('./components/ClientManagementSection').then(m => ({ default: m.ClientManagementSection })));
const AdminClientTransferPage = lazy(() => import('./components/AdminClientTransferPage').then(m => ({ default: m.AdminClientTransferPage })));

interface CompanyAccordionSectionProps {
  company: string;
  companyClients: Client[];
  isCollapsed: boolean;
  onToggle: (company: string) => void;
  dashboardConfig: DashboardConfig;
  usersMap?: Record<string, string>;
  onSelectClient: (id: string) => void;
  onEditClient?: (client: Client) => void;
  onDeleteClient?: (id: string) => void;
  onArchiveToggle?: (client: Client) => void;
  onAddTask: (id: string) => void;
  onUpdateClient?: (client: Partial<Client> & { id: string }) => Promise<boolean>;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDragEnd: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, id: string) => void;
  draggedClientId: string | null;
  dragOverClientId: string | null;
}

const CompanyAccordionSection = React.memo<CompanyAccordionSectionProps>(({
  company,
  companyClients,
  isCollapsed,
  onToggle,
  dashboardConfig,
  usersMap,
  onSelectClient,
  onEditClient,
  onDeleteClient,
  onArchiveToggle,
  onAddTask,
  onUpdateClient,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  draggedClientId,
  dragOverClientId,
}) => {
  const handleToggleClick = useCallback(() => {
    onToggle(company);
  }, [onToggle, company]);

  return (
    <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-xs print:overflow-visible print:bg-white print:border-gray-300 print:shadow-none print:mb-6 print:break-inside-auto">
      <button
        onClick={handleToggleClick}
        className="w-full flex items-center justify-between py-2.5 sm:py-2 px-3 sm:px-4 bg-[var(--surface-hover)]/80 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-right touch-manipulation min-h-[48px] print:bg-gray-100 print:border-b print:border-gray-300"
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {company === 'رمّاح - Ramah' ? (
            <div className="flex items-center justify-center h-11 sm:h-12 w-16 sm:w-20 rounded-xl bg-white/95 dark:bg-slate-900 overflow-hidden border border-slate-200/90 dark:border-slate-800 shadow-sm shrink-0 p-1">
              <img
                src="/companies/ramah-light.png"
                alt="رمّاح - Ramah"
                className="dark:hidden w-full h-full object-contain filter drop-shadow-xs"
                onError={(e) => {
                  const t = e.currentTarget;
                  if (t.dataset.fallback !== '1') {
                    t.dataset.fallback = '1';
                    t.src = 'https://i.ibb.co/0pPzF0vq/Ramah-Agency-Arabic-Calligraphy-Logo.png';
                  }
                }}
              />
              <img
                src="/companies/ramah-dark.png"
                alt="رمّاح - Ramah"
                className="hidden dark:block w-full h-full object-contain filter drop-shadow-xs"
                onError={(e) => {
                  const t = e.currentTarget;
                  if (t.dataset.fallback !== '1') {
                    t.dataset.fallback = '1';
                    t.src = 'https://i.ibb.co/q3DZckq2/Ramah-Agency-White-and-Red-Logo.png';
                  }
                }}
              />
            </div>
          ) : company === 'AL - Ahly' ? (
            <div className="flex items-center justify-center w-[36px] h-[48px] rounded-lg bg-white dark:bg-transparent overflow-hidden border border-slate-200 dark:border-transparent dark:shadow-none shadow-sm shrink-0">
              <img src="https://i.ibb.co/d0KGfwr0/Chat-GPT-Image-Aug-8-2026-05-18-21-PM.png" alt="AL - Ahly" className="dark:hidden w-full h-full object-contain scale-90" />
              <img src="https://i.ibb.co/RGwxNcLQ/image.png" alt="AL - Ahly" className="hidden dark:block w-full h-full object-contain scale-90" />
            </div>
          ) : company === 'Herak' ? (
            <div className="flex items-center justify-center w-[36px] h-[48px] rounded-lg bg-white dark:bg-transparent overflow-hidden border border-slate-200 dark:border-transparent dark:shadow-none shadow-sm shrink-0">
              <img src="https://i.ibb.co/8nZzHJfw/image.png" alt="Herak" className="dark:hidden w-full h-full object-contain scale-90" />
              <img src="https://i.ibb.co/39625k7S/image.png" alt="Herak" className="hidden dark:block w-full h-full object-contain scale-90" />
            </div>
          ) : company === 'SYT' ? (
            <div className="flex items-center justify-center w-[36px] h-[48px] rounded-lg bg-white dark:bg-transparent overflow-hidden border border-slate-200 dark:border-transparent dark:shadow-none shadow-sm shrink-0">
              <img src="https://i.ibb.co/SDtvxvbQ/image.png" alt="SYT" className="dark:hidden w-full h-full object-contain scale-90" />
              <img src="https://i.ibb.co/d0j14h76/image.png" alt="SYT" className="hidden dark:block w-full h-full object-contain scale-90" />
            </div>
          ) : (
            <div className="flex items-center justify-center w-[36px] h-[48px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-[0_2px_8px_rgb(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgb(0,0,0,0.1)] shrink-0">
              <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            </div>
          )}
          <h3 className="font-bold text-[var(--text)] text-sm sm:text-base truncate print:text-black">{company}</h3>
          <span className="bg-white dark:bg-slate-800 text-[var(--text-muted)] text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold border border-[var(--border)] shrink-0 print:bg-white print:border-gray-300 print:text-black">
            {companyClients.length} عميل
          </span>
        </div>
        {!isCollapsed ? <ChevronUp className="w-5 h-5 text-slate-400 shrink-0 print:hidden" /> : <ChevronDown className="w-5 h-5 text-slate-400 shrink-0 print:hidden" />}
      </button>
      
      {!isCollapsed && (
        <div className="p-2 sm:p-4 md:p-6 border-t border-[var(--border)] bg-slate-50/30 dark:bg-slate-900/30 print:p-2 print:bg-white print:border-none print:overflow-visible">
          {dashboardConfig.viewMode === 'table' ? (
            <div className="w-full">
              <ClientListTable
                clients={companyClients}
                onSelect={onSelectClient}
                onEdit={onEditClient}
                onDelete={onDeleteClient}
                onArchiveToggle={onArchiveToggle}
                onAddTask={onAddTask}
                config={dashboardConfig}
                usersMap={usersMap}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6 print:grid print:grid-cols-2 print:gap-4 print:w-full">
              {companyClients.map(client => (
                <ClientCard
                  key={client.id}
                  client={client}
                  onSelect={onSelectClient}
                  onEdit={onEditClient}
                  onDelete={onDeleteClient}
                  onArchiveToggle={onArchiveToggle}
                  onAddTask={onAddTask}
                  onUpdateClient={onUpdateClient}
                  draggable={dashboardConfig.enableDragAndDrop}
                  onClientDragStart={onDragStart}
                  onClientDragOver={onDragOver}
                  onClientDragEnd={onDragEnd}
                  onClientDrop={onDrop}
                  isDragging={draggedClientId === client.id}
                  isDragOver={dragOverClientId === client.id}
                  dashboardConfig={dashboardConfig}
                  usersMap={usersMap}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
CompanyAccordionSection.displayName = 'CompanyAccordionSection';

export default function App() {
  const {
    user,
    profile,
    claimRole,
    effectiveRole,
    loading: authLoading,
    logout,
  } = useAuth();
  const { 
    clients, 
    deletedClients,
    allClients,
    notifications, 
    markNotificationAsRead,
    markNotificationsAsRead,
    loading: dataLoading, 
    updateClient, 
    addClient, 
    addTask, 
    updateTask, 
    deleteTask, 
    saveActivation, 
    deleteActivation, 
    deleteClient, 
    restoreClient,
    syncSingleClientTasks,
    reorderTasks,
    clearClientTasks,
    getPortalLink,
    flushPortalRefreshes,
    dataSynced,
    connectionStatus 
  } = useFirestoreData();
  
  const isActiveStaff = !!user && !isUserSuspended(profile, user, claimRole);
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isLeadership = isLeadershipUser(user, profile, claimRole);
  const isManager = isManagerUser(user, profile, claimRole);
  const [clientToArchive, setClientToArchive] = useState<Client | null>(null);
  const [bulkArchiveTargets, setBulkArchiveTargets] = useState<Client[] | null>(null);
  // Client portal links (نسخ رابط العميل) and the shared pages come from useFirestoreData above.

  // Client portal opened from a shared link: ?view=portal&token=<32 characters>
  const [sharedPortalToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('view') === 'portal' ? (params.get('token') || '').trim() : '';
    return /^[0-9a-f]{32}$/i.test(token) ? token : null;
  });
  const [sharedPortalClient, setSharedPortalClient] = useState<Client | null>(null);
  const [sharedPortalError, setSharedPortalError] = useState<string | null>(null);
  useEffect(() => {
    if (!sharedPortalToken) return;
    return onSnapshot(
      doc(db, 'portals', sharedPortalToken),
      snap => {
        if (snap.exists()) {
          setSharedPortalClient(portalDocToClient(sharedPortalToken, snap.data()));
          setSharedPortalError(null);
        } else {
          setSharedPortalClient(null);
          setSharedPortalError('عفواً، رابط البوابة غير صحيح أو لم يعد متاحاً');
        }
      },
      () => setSharedPortalError('عفواً، حدث خطأ أثناء تحميل بيانات العميل أو الرابط غير صحيح')
    );
  }, [sharedPortalToken]);
  
  // Executive Report & Escalation Modal States
  const [isEscalationOpen, setIsEscalationOpen] = useState<boolean>(false);
  const [isExecutiveReportOpen, setIsExecutiveReportOpen] = useState<boolean>(false);
  
  // Register background notifications for SLA delays
  // dataSynced: only after the server's data arrived (not an old copy kept in the browser).
  useSlaNotifications(clients, isActiveStaff && dataSynced);

  const DARK_MODE_KEY = 'client_followup_dark_mode';

  // Dark mode state
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DARK_MODE_KEY);
      if (saved !== null) {
        return JSON.parse(saved);
      }
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) {
      return false;
    }
  });

  // Removed all automatic task resets and self-healing migrations to protect completed tasks and prevent data loss

  // System users mapping from Firestore users collection
  const [systemUsers, setSystemUsers] = useState<Record<string, string>>({});
  const [teamMembers, setTeamMembers] = useState<EscalationRecipient[]>([]);
  const [existingUsersList, setExistingUsersList] = useState<TransferCandidateUser[]>([]);

  // Subscribe only once the user is signed in and active. This listener used to start on the
  // login screen, got rejected (not signed in yet) and was never retried, so the names map
  // stayed empty until a full page reload.
  useEffect(() => {
    if (!isActiveStaff) {
      setSystemUsers({});
      setTeamMembers([]);
      setExistingUsersList([]);
      return;
    }
    const unsub = onSnapshot(query(collection(db, 'users')), (snapshot) => {
      const map: Record<string, string> = {};
      const members: EscalationRecipient[] = [];
      const candidates: TransferCandidateUser[] = [];
      snapshot.forEach(docSnap => {
        const d = docSnap.data();
        if (d.name) {
          map[docSnap.id] = d.name;
        }
        const role = mapLegacyRole(d.role);
        const isActive = !(
          role === 'pending' ||
          ['pending', 'suspended', 'disabled', 'inactive'].includes(String(d.status || '').toLowerCase()) ||
          d.isSuspended === true || d.disabled === true || d.isActive === false
        );
        members.push({ id: docSnap.id, name: d.name || d.email || '', role, isActive });
        candidates.push({
          id: docSnap.id,
          name: d.name || d.email || '',
          email: d.email || '',
          role,
          rawRole: typeof d.role === 'string' ? d.role : undefined,
          departments: Array.isArray(d.departments) ? d.departments.filter((x: unknown): x is string => typeof x === 'string') : [],
          departmentAssignment: d.departmentAssignment || null,
          isActive,
          isSuspended: d.isSuspended === true,
          disabled: d.disabled === true,
        });
      });
      setSystemUsers(map);
      setTeamMembers(members);
      setExistingUsersList(candidates);
    }, (err) => {
      console.error('Error fetching system users in App', err);
    });
    return () => unsub();
  }, [isActiveStaff]);

  // Sync dark mode class
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem(DARK_MODE_KEY, JSON.stringify(isDarkMode));
    } catch (e) {}
  }, [isDarkMode]);

  const toggleDarkMode = useCallback(() => {
    setIsDarkMode(prev => !prev);
  }, []);

  // UI state
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [homeSection, setHomeSection] = useState<'clients' | 'management'>('clients');
  const [operationsSubMode, setOperationsSubMode] = useState<'kanban' | 'followup'>('kanban');
  const [portalClientId, setPortalClientId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'portal') {
        return params.get('clientId');
      }
    } catch {}
    return null;
  });
  const [standalonePortalClient, setStandalonePortalClient] = useState<Client | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const cId = params.get('clientId');
      if (params.get('view') === 'portal' && cId) {
        const cached = sessionStorage.getItem('portal_client_' + cId.trim());
        if (cached) {
          return sanitizeClientForPortal(JSON.parse(cached));
        }
      }
    } catch {}
    return null;
  });
  const [portalLoading, setPortalLoading] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const cId = params.get('clientId');
      if (params.get('view') === 'portal' && cId) {
        const cached = sessionStorage.getItem('portal_client_' + cId.trim());
        return !cached;
      }
    } catch {}
    return false;
  });
  const [portalError, setPortalError] = useState<string | null>(null);
  const hasFetchedPortalRef = React.useRef<string | null>(null);
  const [focusInitialFilter, setFocusInitialFilter] = useState<'all' | 'overdue' | 'today' | 'soon'>('all');
  const [clientToDelete, setClientToDelete] = useState<string | null>(null);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterState, setFilterState] = useState<FilterState>({
    search: '',
    company: '',
    contract: '',
    status: '',
    delayFilter: 'all'
  });

  // Customizer Configuration State
  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [dashboardConfig, setDashboardConfig] = useState<DashboardConfig>(() => {
    try {
      const saved = localStorage.getItem('crm_dashboard_config');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      showStatsCards: true,
      showFilterBar: true,
      enableTaskAlerts: true,
      enableDragAndDrop: false,
      visibleDepartments: ['Account Management', 'SEO', 'Media Buying', 'Social Media'],
      viewMode: 'grid'
    };
  });

  const handleUpdateDashboardConfig = useCallback((newConfig: Partial<DashboardConfig>) => {
    setDashboardConfig(prev => {
      const updated = { ...prev, ...newConfig };
      try {
        localStorage.setItem('crm_dashboard_config', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  }, []);

  // Custom drag ordering state
  const [customClientOrder, setCustomClientOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('crm_client_order');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  });

  const [draggedClientId, setDraggedClientId] = useState<string | null>(null);
  const [dragOverClientId, setDragOverClientId] = useState<string | null>(null);

  const handleResetCardOrder = useCallback(() => {
    setCustomClientOrder([]);
    try {
      localStorage.removeItem('crm_client_order');
    } catch (e) {}
  }, []);

  // Expanded/collapsed state for companies
  const [expandedCompanies, setExpandedCompanies] = useState<Record<string, boolean>>({});

  const toggleCompanySection = useCallback((company: string) => {
    setExpandedCompanies(prev => ({
      ...prev,
      [company]: !prev[company]
    }));
  }, []);

  // Modal visibility states
  const userDismissedAlertModalRef = React.useRef(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [showTaskAlertModal, setShowTaskAlertModal] = useState(false);
  const [isUpcomingModalOpen, setIsUpcomingModalOpen] = useState(false);
  const [isDelayedModalOpen, setIsDelayedModalOpen] = useState(false);
  const [isAddClientOpen, setIsAddClientOpen] = useState(false);
  const [isAddTaskOpen, setIsAddTaskOpen] = useState(false);
  const [addTaskClientId, setAddTaskClientId] = useState<string>('');
  const [editingClient, setEditingClient] = useState<Client | null>(null);

  // Daily Activation modal state
  const [isAddActivationOpen, setIsAddActivationOpen] = useState(false);
  const [activationClientId, setActivationClientId] = useState<string>('');
  const [activationClientLocked, setActivationClientLocked] = useState(false);
  const [editingActivation, setEditingActivation] = useState<DailyActivation | null>(null);

  // Clear any previous sessionStorage/localStorage restrictions
  useEffect(() => {
    try {
      sessionStorage.removeItem('crm_has_seen_task_alerts');
      localStorage.removeItem('crm_has_seen_task_alerts');
    } catch {
      // ignore
    }
  }, []);

  // Phase 8: Data-selector-level department scoping (single source of truth).
  const isDeptScopedUser = useMemo(() => isDepartmentScopedUser(profile), [profile]);
  const isPendingDeptUser = useMemo(
    () => isPendingOrUnassignedDepartmentUser(profile, clients),
    [profile, clients]
  );

  const scopedClients = useMemo(
    () => filterClientsByDepartmentScope(clients, profile),
    [clients, profile]
  );

  const scopedNotifications = useMemo(
    () => filterNotificationsByDepartmentScope(notifications, profile, clients),
    [notifications, profile, clients]
  );

  const activeClientsList = useMemo(() => {
    return scopedClients.filter(c => !c.isArchived && c.caseStatus !== 'مكتمل' && !c.isLost);
  }, [scopedClients]);

  // Compute Alerts across all scoped active clients
  const alerts = useMemo(() => {
    return generateAlertsForClients(activeClientsList);
  }, [activeClientsList]);

  // Support URL parameters on initial load (?view=portal&clientId=XXX, ?view=focus&filter=overdue, etc.)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view');
      const filterParam = params.get('filter');
      const clientIdParam = params.get('clientId');

      if (viewParam === 'portal' && clientIdParam) {
        setActiveView('portal');
        setPortalClientId(clientIdParam);
      } else if (viewParam === 'focus' || filterParam === 'overdue' || filterParam === 'today') {
        setOperationsSubMode('followup');
        setActiveView('operations');
        if (filterParam === 'overdue' || filterParam === 'today' || filterParam === 'soon') {
          setFocusInitialFilter(filterParam as any);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Fetch portal client data when requested via URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    const rawCId = portalClientId || params.get('clientId');
    const cId = rawCId ? rawCId.trim() : null;

    if ((view === 'portal' || activeView === 'portal') && cId) {
      // 1. Check if client is already in the loaded clients list (staff preview only)
      const existing = clients.find(c => 
        !c.isDeleted && (
          c.id === cId || 
          (c.code && c.code.toLowerCase() === cId.toLowerCase())
        )
      );
      if (existing) {
        const safePortalClient = sanitizeClientForPortal(existing, { preserveIdForStaffShare: true });
        setStandalonePortalClient(safePortalClient);
        try {
          if (safePortalClient) {
            sessionStorage.setItem('portal_client_' + cId, JSON.stringify(safePortalClient));
          }
        } catch {}
        setPortalError(null);
        setPortalLoading(false);
        return;
      }

      // 2. If already loaded in standalonePortalClient, avoid refetching
      if (standalonePortalClient && (standalonePortalClient.id === cId || standalonePortalClient.code?.toLowerCase() === cId.toLowerCase())) {
        setPortalLoading(false);
        return;
      }

      // 3. Avoid duplicate concurrent fetches for the same ID
      if (hasFetchedPortalRef.current === cId) {
        return;
      }
      hasFetchedPortalRef.current = cId;

      // 4. Legacy ?view=portal&clientId=... lookup: fetch ONLY the single document by ID
      //    (never scan collection('clients')!) and immediately strip all credentials/internal fields.
      const fetchClientDirectly = async () => {
        setPortalLoading(true);
        setPortalError(null);

        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('REQUEST_TIMEOUT')), 6000)
        );

        const fetchWork = async () => {
          const clientRef = doc(db, 'clients', cId);
          const clientSnap = await getDoc(clientRef);

          if (clientSnap.exists()) {
            const rawClientData = { id: clientSnap.id, ...clientSnap.data() } as Client;
            const tasksSnap = await getDocs(collection(db, 'clients', clientSnap.id, 'tasks'));
            const tasksList: TaskItem[] = [];
            tasksSnap.forEach(tDoc => {
              tasksList.push({ id: tDoc.id, ...tDoc.data() } as TaskItem);
            });
            rawClientData.tasks = tasksList;

            const safePortalClient = sanitizeClientForPortal(rawClientData, {
              expectedClientId: clientSnap.id,
            });
            if (safePortalClient) {
              setStandalonePortalClient(safePortalClient);
              try {
                sessionStorage.setItem('portal_client_' + cId, JSON.stringify(safePortalClient));
              } catch {}
              setPortalError(null);
              return;
            }
          }

          setPortalError('عفواً، بيانات العميل غير متوفرة أو الرابط غير صحيح');
          setStandalonePortalClient(null);
        };

        try {
          await Promise.race([fetchWork(), timeoutPromise]);
        } catch (err: any) {
          console.error('Error fetching portal client from Firestore:', err);
          if (err?.message === 'REQUEST_TIMEOUT') {
            setPortalError('استغرق جلب بيانات العميل وقتاً أطول من المتوقع. يرجى إعادة المحاولة.');
          } else {
            setPortalError('عفواً، بيانات العميل غير متوفرة أو الرابط غير صحيح');
          }
          try {
            const cached = sessionStorage.getItem('portal_client_' + cId);
            if (cached) {
              setStandalonePortalClient(sanitizeClientForPortal(JSON.parse(cached)));
              setPortalError(null);
            } else {
              setStandalonePortalClient(null);
            }
          } catch {}
        } finally {
          setPortalLoading(false);
        }
      };

      fetchClientDirectly();
    }
  }, [portalClientId, activeView, clients, standalonePortalClient]);

  useEffect(() => {
    if (dashboardConfig.enableTaskAlerts && !dataLoading && clients.length > 0 && !userDismissedAlertModalRef.current) {
      const overdueCount = alerts.filter(a => a.alertType === 'overdue').length;
      const dueTodayCount = alerts.filter(a => a.alertType === 'due_today').length;
      
      if (overdueCount > 0 || dueTodayCount > 0) {
        setShowTaskAlertModal(true);
      }
    }
  }, [dataLoading, clients.length, dashboardConfig.enableTaskAlerts, alerts]);

  // Find currently selected client object (enforced against department-scoped clients)
  const selectedClient = useMemo(() => {
    if (!selectedClientId) return null;
    return scopedClients.find(c => c.id === selectedClientId) || null;
  }, [scopedClients, selectedClientId]);

  // Filter clients for dashboard
  const filteredClients = useMemo(() => {
    const filteredList = scopedClients.filter(client => {
      // Archive filter
      if (activeView === 'archive') {
        if (!client.isArchived && client.caseStatus !== 'مكتمل' && !client.isLost) return false;
      } else {
        if (client.isArchived || client.caseStatus === 'مكتمل' || client.isLost) return false;
      }

      // Search text match (Arabic-aware & case-insensitive)
      if (searchQuery.trim()) {
        const matchesSearch = matchesArabicQuery(
          searchQuery,
          client.clientName,
          client.companyName,
          client.code,
          client.clientNumber,
          client.groupName,
          client.contract,
          client.assignedToName,
          client.accountManager
        );

        if (!matchesSearch) return false;
      }

      // Company filter
      if (filterState.company && client.companyName !== filterState.company) {
        return false;
      }

      // Contract filter
      if (filterState.contract && client.contract !== filterState.contract) {
        return false;
      }

      // Status filter
      if (filterState.status && client.caseStatus !== filterState.status) {
        return false;
      }

      // Delay / Milestone filter
      if (filterState.delayFilter && filterState.delayFilter !== 'all') {
        const stats = calculateClientProgress(client);
        if (filterState.delayFilter === 'delayed_only' && stats.delayedTasks === 0) {
          return false;
        }
        if (filterState.delayFilter === 'upcoming_only' && stats.dueSoonTasks === 0) {
          return false;
        }
        if (filterState.delayFilter === 'completed_only' && (stats.progressPercent < 100 || !client.tasks || client.tasks.length === 0)) {
          return false;
        }
      }

      // Assigned Employee filter
      if (filterState.assignedEmployee) {
        const emp = filterState.assignedEmployee;
        const matchesClient = client.assignedToName === emp || client.accountManager === emp;
        const matchesTasks = (client.tasks || []).some(t => t.assignedTo === emp);
        if (!matchesClient && !matchesTasks) {
          return false;
        }
      }

      return true;
    });

    if (customClientOrder.length > 0 && activeView !== 'archive') {
      return filteredList.sort((a, b) => {
        const indexA = customClientOrder.indexOf(a.id);
        const indexB = customClientOrder.indexOf(b.id);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;

        const aExpired = getRemainingContractDays(a) < 0 || a.isLost;
        const bExpired = getRemainingContractDays(b) < 0 || b.isLost;
        
        if (aExpired && !bExpired) return 1;
        if (!aExpired && bExpired) return -1;

        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
    }

    return filteredList.sort((a, b) => {
      const aExpired = getRemainingContractDays(a) < 0 || a.isLost;
      const bExpired = getRemainingContractDays(b) < 0 || b.isLost;
      
      if (aExpired && !bExpired) return 1;
      if (!aExpired && bExpired) return -1;
      
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [scopedClients, searchQuery, filterState, customClientOrder, activeView]);

  // Memoized company groups
  const companyGroups = useMemo(() => {
    const companies = Array.from(new Set<string>(filteredClients.map(c => c.companyName || 'بدون شركة'))).sort((a: string, b: string) => {
      if (a === 'بدون شركة') return 1;
      if (b === 'بدون شركة') return -1;
      return a.localeCompare(b);
    });

    return companies.map(company => ({
      company,
      clients: filteredClients.filter(c => (c.companyName || 'بدون شركة') === company)
    }));
  }, [filteredClients]);

  const activeDashboardFilterCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count++;
    if (filterState.company) count++;
    if (filterState.contract) count++;
    if (filterState.status) count++;
    if (filterState.delayFilter && filterState.delayFilter !== 'all') count++;
    if (filterState.assignedEmployee) count++;
    return count;
  }, [searchQuery, filterState]);

  const ownClientIds = useMemo(() => {
    if (!user?.uid) return [];
    const myName = (profile?.name || user.displayName || '').trim().toLowerCase();
    return clients
      .filter((c) => c.createdBy === user.uid || (myName && (c.ownerName || '').trim().toLowerCase() === myName))
      .map((c) => c.id);
  }, [clients, user?.uid, user?.displayName, profile?.name]);

  const clientToDeleteObj = useMemo(
    () => (clientToDelete ? clients.find((c) => c.id === clientToDelete) || null : null),
    [clientToDelete, clients]
  );

  // Memoized handlers using useCallback
  const handleSelectClient = useCallback((id: string) => {
    setSelectedClientId(id);
  }, []);

  const handleBackFromDetail = useCallback(() => {
    setSelectedClientId(null);
  }, []);

  const handleSetClientToDelete = useCallback((id: string) => {
    if (!isAdmin) {
      toast.error('حذف العميل متاح لمدير النظام (Admin) فقط.', { id: 'admin-only-delete' });
      return;
    }
    setClientToDelete(id);
  }, [isAdmin]);

  const handleCloseDeleteConfirm = useCallback(() => {
    setClientToDelete(null);
  }, []);

  const handleConfirmDeleteClient = useCallback(async () => {
    if (clientToDelete) {
      await deleteClient(clientToDelete);
      setClientToDelete(null);
    }
  }, [clientToDelete, deleteClient]);

  const handleOpenAddTask = useCallback((id: string) => {
    setAddTaskClientId(id);
    setIsAddTaskOpen(true);
  }, []);

  const handleCloseAddTask = useCallback(() => {
    setIsAddTaskOpen(false);
  }, []);

  const handleEditClient = useCallback((client: Client) => {
    if (!isManager) {
      toast.error('تعديل بيانات العقد والعميل متاح للإدارة ومديري الحسابات ورؤساء الأقسام فقط.');
      return;
    }
    setEditingClient(client);
  }, [isManager]);

  const handleCloseEditClient = useCallback(() => {
    setEditingClient(null);
  }, []);

  // Open confirmation dialog before archiving or restoring a client
  const handleArchiveToggle = useCallback((client: Client) => {
    if (!isManager) {
      toast.error('أرشفة العميل متاحة للإدارة ومديري الحسابات ورؤساء الأقسام فقط.');
      return;
    }
    setClientToArchive(client);
  }, [isManager]);

  const handleConfirmArchiveToggle = useCallback(async () => {
    if (!clientToArchive) return;
    const client = clientToArchive;
    const isInArchive = !!client.isArchived || client.caseStatus === 'مكتمل' || !!client.isLost;
    const ok = await updateClient(
      isInArchive
        ? { id: client.id, isArchived: false, isLost: false, ...(client.caseStatus === 'مكتمل' ? { caseStatus: 'نشط' as const } : {}) }
        : { id: client.id, isArchived: true }
    );
    if (ok) {
      toast.success(isInArchive ? `تم استعادة العميل "${client.clientName}" بنجاح` : `تم أرشفة العميل "${client.clientName}" بنجاح`);
    }
    setClientToArchive(null);
  }, [clientToArchive, updateClient]);

  // Receives only the fields that changed (plus id). Returns false when the save failed, so the
  // screens do not say "saved".
  const handleUpdateClient = useCallback(async (changes: Partial<Client> & { id: string }) => {
    return updateClient(changes);
  }, [updateClient]);

  const handleAddTask = useCallback(async (clientId: string, newTask: TaskItem) => {
    await addTask(clientId, {
      ...newTask,
      createdBy: user!.uid
    });
  }, [addTask, user]);

  const handleOpenAddActivation = useCallback((clientId?: string, activation?: DailyActivation) => {
    // From a client's page the client is fixed. From the header / Activations page the open client
    // (if any) is only suggested and the user can change it. It used to default to clients[0], so
    // activations added from there could go to the first client by mistake.
    setActivationClientId(clientId || selectedClientId || '');
    setActivationClientLocked(!!clientId);
    setEditingActivation(activation || null);
    setIsAddActivationOpen(true);
  }, [selectedClientId]);

  // Sign out after the last changes reached the server and the clients' shared pages.
  const handleLogout = useCallback(async () => {
    const slow = setTimeout(() => toast.loading('جاري حفظ آخر التعديلات قبل تسجيل الخروج...', { id: 'signing-out' }), 800);
    try {
      await waitForSavesToFinish(8000);
      await Promise.race([flushPortalRefreshes(), new Promise(resolve => setTimeout(resolve, 3000))]);
    } catch {}
    clearTimeout(slow);
    await logout();
    toast.dismiss('signing-out');
  }, [flushPortalRefreshes, logout]);

  const handleCloseAddActivation = useCallback(() => {
    setIsAddActivationOpen(false);
    setEditingActivation(null);
  }, []);

  const handleSaveActivation = useCallback(async (targetClientId: string, activationOrList: DailyActivation | DailyActivation[]) => {
    const items = Array.isArray(activationOrList) ? activationOrList : [activationOrList];
    for (const item of items) {
      await saveActivation(targetClientId, {
        ...item,
        createdBy: item.createdBy || user?.displayName || user?.email || 'مستخدم غير محدد',
        createdAt: item.createdAt || new Date().toISOString()
      });
    }
  }, [saveActivation, user]);

  const handleBackToDashboard = useCallback(() => {
    setFocusInitialFilter('all');
    setPortalClientId(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('view') === 'portal') {
        url.searchParams.delete('view');
        url.searchParams.delete('clientId');
        window.history.pushState({}, '', url.toString());
      }
    } catch {}
    setHomeSection('clients');
    setActiveView('dashboard');
  }, []);

  const handleDeleteActivationCallback = useCallback(async (cId: string, actId: string) => {
    try {
      await deleteActivation(cId, actId);
    } catch (e) {
      console.error(e);
    }
  }, [deleteActivation]);

  const handleCompleteTaskCallback = useCallback(async (clientId: string, task: Partial<TaskItem> & { id: string }) => {
    return updateTask(clientId, task);
  }, [updateTask]);

  const handleStatsFilterChange = useCallback((newF: Partial<FilterState>) => {
    setFilterState(prev => ({ ...prev, ...newF }));
  }, []);

  const handleOpenCustomizer = useCallback(() => {
    setIsCustomizerOpen(true);
  }, []);

  const handleCloseCustomizer = useCallback(() => {
    setIsCustomizerOpen(false);
  }, []);

  const handleOpenUpcomingTasksModal = useCallback(() => {
    setIsUpcomingModalOpen(true);
  }, []);

  const handleCloseUpcomingTasksModal = useCallback(() => {
    setIsUpcomingModalOpen(false);
  }, []);

  const handleOpenDelayedTasksModal = useCallback(() => {
    setIsDelayedModalOpen(true);
  }, []);

  const handleCloseDelayedTasksModal = useCallback(() => {
    setIsDelayedModalOpen(false);
  }, []);

  const handleCloseTaskAlertModal = useCallback(() => {
    userDismissedAlertModalRef.current = true;
    setShowTaskAlertModal(false);
  }, []);

  const handleNavigateToOverdueTasks = useCallback(() => {
    userDismissedAlertModalRef.current = true;
    setShowTaskAlertModal(false);
    setSelectedClientId(null);
    setFocusInitialFilter('overdue');
    setOperationsSubMode('followup');
    setActiveView('operations');
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'focus');
      url.searchParams.set('filter', 'overdue');
      window.history.pushState({}, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleNavigateToTodayTasks = useCallback(() => {
    userDismissedAlertModalRef.current = true;
    setShowTaskAlertModal(false);
    setSelectedClientId(null);
    setFocusInitialFilter('today');
    setOperationsSubMode('followup');
    setActiveView('operations');
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'focus');
      url.searchParams.set('filter', 'today');
      window.history.pushState({}, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const handleOpenAlertsDrawer = useCallback(() => {
    setIsAlertsOpen(true);
  }, []);

  const handleCloseAlertsDrawer = useCallback(() => {
    setIsAlertsOpen(false);
  }, []);

  const handleOpenAddClient = useCallback(() => {
    if (!isManager) {
      toast.error('إضافة عميل جديد متاحة لمدير النظام ومدير الحسابات ورئيس القسم فقط.');
      return;
    }
    setIsAddClientOpen(true);
  }, [isManager]);

  const handleCloseAddClient = useCallback(() => {
    setIsAddClientOpen(false);
  }, []);

  const handleAddClient = useCallback(async (newClient: Client) => {
    const validation = checkClientDuplication(newClient, clients);

    if (validation.isDuplicate && validation.errorMessage) {
      toast.error(validation.errorMessage);
      return false;
    }

    const creatorStaff = newClient.ownerName || newClient.assignedTo || profile?.name || user?.displayName || user?.email || 'موظف أكونت مانجمنت';
    return addClient({
      ...newClient,
      ownerName: creatorStaff,
      assignedTo: creatorStaff,
      assignedToName: newClient.assignedToName || creatorStaff,
      createdBy: user?.uid || newClient.createdBy,
      createdAt: new Date().toISOString()
    });
  }, [addClient, user, profile, clients]);

  const handleViewChange = useCallback((view: AppView) => {
    if (view !== 'operations') {
      setFocusInitialFilter('all');
      setOperationsSubMode('kanban');
    } else {
      setOperationsSubMode('kanban');
    }
    if (view !== 'portal') {
      setPortalClientId(null);
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.get('view') === 'portal') {
          url.searchParams.delete('view');
          url.searchParams.delete('clientId');
          window.history.pushState({}, '', url.toString());
        }
      } catch {}
    }
    if (view === 'dashboard') {
      setHomeSection('clients');
    }
    setActiveView(view);
  }, []);

  const handleOpenAddActivationHeader = useCallback(() => {
    handleOpenAddActivation();
  }, [handleOpenAddActivation]);

  const handleSetGridViewMode = useCallback(() => {
    setDashboardConfig(prev => ({ ...prev, viewMode: 'grid' }));
  }, []);

  const handleSetTableViewMode = useCallback(() => {
    setDashboardConfig(prev => ({ ...prev, viewMode: 'table' }));
  }, []);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setFilterState({ search: '', company: '', contract: '', status: '', delayFilter: 'all', assignedEmployee: '' });
  }, []);

  const handleBulkArchive = useCallback(() => {
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    const oneMonthAgoStr = oneMonthAgo.toISOString().split('T')[0];
    
    const clientsToArchive = clients.filter(c => !c.isArchived && c.endDate && c.endDate < oneMonthAgoStr);
    
    if (clientsToArchive.length === 0) {
      toast.success('لا يوجد عملاء انتهت عقودهم منذ أكثر من شهر.');
      return;
    }

    setBulkArchiveTargets(clientsToArchive);
  }, [clients]);

  const handleConfirmBulkArchive = useCallback(async () => {
    if (!bulkArchiveTargets || bulkArchiveTargets.length === 0) return;
    try {
      let failed = 0;
      for (const c of bulkArchiveTargets) {
        const ok = await updateClient({ id: c.id, isArchived: true });
        if (!ok) failed++;
      }
      if (failed > 0) {
        toast.error(`تعذر الحفظ لعدد ${failed} من ${bulkArchiveTargets.length} عميل، حاول مرة أخرى`);
        return;
      }
      toast.success(`تمت أرشفة ${bulkArchiveTargets.length} عميل بنجاح`);
    } catch {
      toast.error('تعذر الحفظ، حاول مرة أخرى');
    } finally {
      setBulkArchiveTargets(null);
    }
  }, [bulkArchiveTargets, updateClient]);

  // Drag and drop handlers
  const handleDragStart = useCallback((e: React.DragEvent, id: string) => {
    setDraggedClientId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, id: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverClientId(prev => (prev !== id ? id : prev));
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggedClientId(null);
    setDragOverClientId(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = draggedClientId || e.dataTransfer.getData('text/plain');
    if (!sourceId || sourceId === targetId) {
      setDraggedClientId(null);
      setDragOverClientId(null);
      return;
    }

    const currentIds = filteredClients.map(c => c.id);
    const sourceIndex = currentIds.indexOf(sourceId);
    const targetIndex = currentIds.indexOf(targetId);

    if (sourceIndex !== -1 && targetIndex !== -1) {
      const newOrder = [...currentIds];
      const [moved] = newOrder.splice(sourceIndex, 1);
      newOrder.splice(targetIndex, 0, moved);

      setCustomClientOrder(newOrder);
      try {
        localStorage.setItem('crm_client_order', JSON.stringify(newOrder));
      } catch (err) {}
    }

    setDraggedClientId(null);
    setDragOverClientId(null);
  }, [draggedClientId, filteredClients]);

  const upcomingDisplayTasks = useMemo(() => {
    return alerts.filter(a => a.alertType === 'due_soon').map(a => ({
      id: a.id,
      taskTitle: a.taskTitle,
      category: a.category,
      clientName: a.clientName,
      clientId: a.clientId,
      dueDate: a.dueDate,
      daysDiff: a.daysDiff
    }));
  }, [alerts]);

  const delayedDisplayTasks = useMemo(() => {
    return alerts.filter(a => a.alertType === 'overdue').map(a => ({
      id: a.id,
      taskTitle: a.taskTitle,
      category: a.category,
      clientName: a.clientName,
      clientId: a.clientId,
      dueDate: a.dueDate,
      daysDiff: a.daysDiff
    }));
  }, [alerts]);

  const overdueAlertsCount = useMemo(() => alerts.filter(a => a.alertType === 'overdue').length, [alerts]);
  const dueTodayAlertsCount = useMemo(() => alerts.filter(a => a.alertType === 'due_today').length, [alerts]);

  const renderBreadcrumbs = () => {
    const isHomeManagement = !selectedClient && activeView === 'dashboard' && homeSection === 'management' && isAdmin;
    const breadcrumbs = [
      {
        label: 'الرئيسية',
        onClick: () => { handleBackFromDetail(); handleBackToDashboard(); },
        isLast: !selectedClient && activeView === 'dashboard' && !isHomeManagement,
      }
    ];

    if (selectedClient) {
      if (activeView === 'archive') {
        breadcrumbs.push({ label: 'أرشيف العملاء', onClick: handleBackFromDetail, isLast: false });
      } else if (activeView === 'transfers' && isAdmin) {
        breadcrumbs.push({ label: 'مركز نقل وتوزيع العملاء', onClick: handleBackFromDetail, isLast: false });
      } else if (activeView === 'dashboard' && homeSection === 'management' && isAdmin) {
        breadcrumbs.push({ label: 'إدارة العملاء', onClick: handleBackFromDetail, isLast: false });
      }
      breadcrumbs.push({ label: selectedClient.clientName, onClick: undefined, isLast: true });
    } else if (isHomeManagement) {
      breadcrumbs.push({ label: 'إدارة العملاء', onClick: undefined, isLast: true });
    } else if (activeView === 'transfers' && isAdmin) {
      breadcrumbs.push({ label: 'مركز نقل وتوزيع العملاء', onClick: undefined, isLast: true });
    } else if (activeView === 'activations') {
      breadcrumbs.push({ label: 'التفعيلات اليومية', onClick: undefined, isLast: true });
    } else if (activeView === 'reports') {
      breadcrumbs.push({ label: 'التقارير ومؤشرات الأداء', onClick: undefined, isLast: true });
    } else if (activeView === 'calendar') {
      breadcrumbs.push({ label: 'التقويم وتسليمات المهام', onClick: undefined, isLast: true });
    } else if (activeView === 'users') {
      breadcrumbs.push({ label: 'المستخدمين والصلاحيات', onClick: undefined, isLast: true });
    } else if (activeView === 'operations') {
      breadcrumbs.push({ label: 'الأوبريشن والمتابعة', onClick: undefined, isLast: true });
    } else if (activeView === 'archive') {
      breadcrumbs.push({ label: 'الأرشيف', onClick: undefined, isLast: true });
    } else if (activeView === 'portal') {
      breadcrumbs.push({ label: 'بوابة العميل (Client Portal)', onClick: undefined, isLast: true });
    } else if (activeView === 'audit') {
      breadcrumbs.push({ label: 'سجل التدقيق (Audit Log)', onClick: undefined, isLast: true });
    } else if (activeView === 'exports') {
      breadcrumbs.push({ label: 'مركز التصدير والنسخ الاحتياطي', onClick: undefined, isLast: true });
    }

    return (
      <nav className="flex items-center text-sm text-[var(--text-muted)] mb-6 bg-[var(--surface)] px-4 py-3 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs print:hidden" aria-label="Breadcrumb">
        <ol className="flex items-center gap-2 w-full">
          {breadcrumbs.map((item, index) => (
            <li key={index} className="flex items-center">
              {index > 0 && <ChevronLeft className="w-4 h-4 mx-2 text-[var(--text-muted)] shrink-0" />}
              {item.isLast ? (
                <span className="font-semibold text-indigo-600 dark:text-indigo-400 truncate max-w-[200px] sm:max-w-md" aria-current="page" title={item.label}>
                  {item.label}
                </span>
              ) : (
                <button
                  onClick={item.onClick}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors font-medium flex items-center gap-1.5 shrink-0"
                  title={item.label}
                >
                  {index === 0 && <Home className="w-4 h-4 shrink-0" />}
                  <span>{item.label}</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>
    );
  };

  if (sharedPortalToken) {
    if (!sharedPortalClient && !sharedPortalError) {
      return (
        <div className="min-h-screen flex items-center justify-center" dir="rtl">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
        </div>
      );
    }
    return <ClientPortalView client={sharedPortalClient} errorMessage={sharedPortalError} isStaffLoggedIn={false} />;
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!user) {
    const params = new URLSearchParams(window.location.search);
    const isPortalUrl = (params.get('view') === 'portal' || activeView === 'portal') && (portalClientId || params.get('clientId'));
    if (isPortalUrl) {
      if (portalLoading) {
        return (
          <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B0F19] gap-4">
            <div className="flex items-center">
              <img src="/logo-light.png" alt="دفة - DEFFA CRM" className="block dark:hidden h-14 w-auto object-contain drop-shadow-sm" />
              <img src="/logo-dark.png" alt="دفة - DEFFA CRM" className="hidden dark:block h-14 w-auto object-contain drop-shadow-sm" />
            </div>
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#593BFE]"></div>
            <span className="text-xs font-bold text-slate-500">جاري فتح بوابة العميل...</span>
          </div>
        );
      }
      const rawPortalClient = standalonePortalClient || (portalClientId ? clients.find(c => c.id === portalClientId || c.code === portalClientId) : null);
      const clientForPortal = sanitizeClientForPortal(rawPortalClient);
      if (clientForPortal) {
        return <ClientPortalView client={clientForPortal} isStaffLoggedIn={false} />;
      }
      // If client not found or error occurred, render friendly error screen
      return (
        <ClientPortalView 
          client={null} 
          errorMessage={portalError || 'عفواً، بيانات العميل غير متوفرة أو الرابط غير صحيح'} 
          isStaffLoggedIn={false} 
        />
      );
    }
    return <Login />;
  }

  // ACCESS GATE: Strict verification of user status immediately after profile loads
  // Prevent suspended, disabled, or pending accounts from accessing the dashboard view
  if (isUserSuspended(profile, user, claimRole)) {
    return (
      <SuspendedUserScreen 
        user={user} 
        profile={profile} 
        onLogout={logout} 
      />
    );
  }

  return (
    <PortalLinkProvider value={getPortalLink}>
      <div className="min-h-screen overflow-x-hidden bg-[var(--bg)] text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200 print:min-h-0 print:h-auto print:overflow-visible print:bg-white print:text-black flex flex-col">
      <Toaster position="top-left" reverseOrder={false} toastOptions={{ style: { direction: 'rtl' } }} />
      {/* App Top Navigation Bar */}
      <AppHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        alerts={alerts}
        notifications={scopedNotifications}
        onOpenAlerts={handleOpenAlertsDrawer}
        onOpenAddClient={handleOpenAddClient}
        onOpenAddActivation={handleOpenAddActivationHeader}
        selectedClientId={selectedClientId}
        onBackToDashboard={handleBackFromDetail}
        activeView={activeView}
        onViewChange={handleViewChange}
        isDarkMode={isDarkMode}
        onToggleDarkMode={toggleDarkMode}
        onLogout={handleLogout}
        userRole={effectiveRole}
        connectionStatus={connectionStatus}
        onOpenEscalation={() => setIsEscalationOpen(true)}
      />

      {/* Main Page Body Container */}
      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 print:w-full print:max-w-none print:p-0 print:m-0 print:overflow-visible flex-1 w-full min-w-0">
        
        {renderBreadcrumbs()}

        <AppPageTransition viewKey={selectedClient ? `client-${selectedClient.id}` : activeView}>
        {dataLoading ? (
          selectedClientId ? (
            <ClientDetailSkeleton />
          ) : activeView === 'operations' ? (
            <KanbanBoardSkeleton />
          ) : activeView === 'calendar' ? (
            <CalendarSkeleton />
          ) : activeView === 'reports' ? (
            <ReportsSkeleton />
          ) : activeView === 'users' || activeView === 'audit' || activeView === 'transfers' ? (
            <TableSkeleton rows={6} columns={5} />
          ) : (
            <DashboardSkeleton />
          )
        ) : (
          <Suspense fallback={
            selectedClient ? (
              <ClientDetailSkeleton />
            ) : activeView === 'operations' ? (
              <KanbanBoardSkeleton />
            ) : activeView === 'calendar' ? (
              <CalendarSkeleton />
            ) : activeView === 'reports' ? (
              <ReportsSkeleton />
            ) : (
              <TableSkeleton rows={6} columns={5} />
            )
          }>
            {selectedClient ? (
              <ClientDetailPage
                client={selectedClient}
                onBack={handleBackFromDetail}
                onUpdateClient={handleUpdateClient}
                onUpdateTask={updateTask}
                onDeleteTask={deleteTask}
                onReorderTasks={reorderTasks}
                onSyncClientTasks={syncSingleClientTasks}
                onClearClientTasks={isAdmin ? clearClientTasks : undefined}
                onDeleteActivation={handleDeleteActivationCallback}
                onDeleteClient={deleteClient}
                onOpenAddTask={handleOpenAddTask}
                onAddTask={handleAddTask}
                onOpenEditClient={handleEditClient}
                onOpenAddActivation={handleOpenAddActivation}
                isReadingMode={false}
                dashboardConfig={dashboardConfig}
              />
            ) : activeView === 'operations' ? (
              <OperationsTab 
                clients={activeClientsList}
                onSelectClient={handleSelectClient}
                onUpdateTask={updateTask}
                onCompleteTask={handleCompleteTaskCallback}
                onDeleteTask={deleteTask}
                usersMap={systemUsers}
                loading={dataLoading}
                initialSubMode={operationsSubMode}
                focusInitialFilter={focusInitialFilter}
              />
            ) : activeView === 'archive' ? (
              <ArchiveTab
                clients={scopedClients}
                deletedClients={isAdmin ? deletedClients : []}
                onRestoreDeletedClient={restoreClient}
                searchQuery={searchQuery}
                onClearSearch={() => setSearchQuery('')}
                filterState={filterState}
                onSelectClient={handleSelectClient}
                onEditClient={isManager ? handleEditClient : undefined}
                onDeleteClient={isAdmin ? handleSetClientToDelete : undefined}
                onArchiveToggle={isManager ? handleArchiveToggle : undefined}
                onAddTask={handleOpenAddTask}
                dashboardConfig={dashboardConfig}
                setDashboardConfig={setDashboardConfig}
                usersMap={systemUsers}
              />
            ) : activeView === 'activations' ? (
              <GlobalActivationsView
                clients={activeClientsList}
                onOpenAddActivation={handleOpenAddActivation}
                onSelectClient={handleSelectClient}
                onBackToDashboard={handleBackToDashboard}
                onDeleteActivation={handleDeleteActivationCallback}
              />
            ) : activeView === 'reports' ? (
              <ReportsHubView
                activeClients={activeClientsList}
                scopedClients={scopedClients}
                teamMembers={teamMembers}
                usersMap={systemUsers}
                onSelectClient={handleSelectClient}
                onOpenExecutiveReport={() => setIsExecutiveReportOpen(true)}
                loading={dataLoading}
              />
            ) : activeView === 'calendar' ? (
              <CalendarView 
                clients={activeClientsList}
                onSelectClient={handleSelectClient}
              />
            ) : activeView === 'transfers' && isAdmin ? (
              <AdminClientTransferPage
                clients={clients}
                existingUsers={existingUsersList}
                usersMap={systemUsers}
                onSelectClient={handleSelectClient}
              />
            ) : activeView === 'users' && isAdmin ? (
              <UsersView 
                clients={activeClientsList}
                onSelectClient={handleSelectClient}
              />
            ) : activeView === 'audit' && isAdmin ? (
              <AuditLogView
                clients={clients}
                allClients={allClients}
              />
            ) : activeView === 'exports' ? (
              <ExportCenterView
                clients={scopedClients}
                allClients={isAdmin ? allClients : scopedClients}
              />
            ) : activeView === 'portal' ? (
              portalLoading ? (
                <ClientDetailSkeleton />
              ) : (() => {
                const rawStaffPreviewClient =
                  (portalClientId ? clients.find(c => c.id === portalClientId || c.code === portalClientId) : null) ||
                  standalonePortalClient;
                const safeStaffPreviewClient = sanitizeClientForPortal(rawStaffPreviewClient, {
                  preserveIdForStaffShare: true,
                });
                return (
                  <ClientPortalView
                    client={safeStaffPreviewClient}
                    errorMessage={portalError || (!safeStaffPreviewClient ? 'عفواً، بيانات العميل غير متوفرة أو الرابط غير صحيح' : null)}
                    onBackToApp={handleBackToDashboard}
                    isStaffLoggedIn={true}
                  />
                );
              })()
            ) : (
          <div>
            <StatsOverview
              clients={activeClientsList}
              filterState={filterState}
              onFilterChange={handleStatsFilterChange}
              config={dashboardConfig}
              onOpenCustomizer={handleOpenCustomizer}
              onOpenUpcomingTasks={handleOpenUpcomingTasksModal}
              onOpenDelayedTasks={handleOpenDelayedTasksModal}
              onSelectClient={handleSelectClient}
              activeFilterCount={activeDashboardFilterCount}
              onClearFilters={handleClearFilters}
            />

            <div className="space-y-6 mt-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span>{isAdmin && homeSection === 'management' ? 'إدارة العملاء' : 'قائمة العملاء'}</span>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-[var(--text)] font-bold">
                      {isAdmin && homeSection === 'management' ? clients.length : filteredClients.length}
                    </span>
                  </h2>

                  {isAdmin && (
                    <div
                      className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-1 print:hidden"
                      role="tablist"
                      aria-label="أقسام الرئيسية"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={homeSection === 'clients'}
                        onClick={() => setHomeSection('clients')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          homeSection === 'clients'
                            ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        قائمة العملاء
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={homeSection === 'management'}
                        onClick={() => setHomeSection('management')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          homeSection === 'management'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>إدارة العملاء</span>
                      </button>
                    </div>
                  )}
                </div>

                {!(isAdmin && homeSection === 'management') && (
                <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-4 w-full sm:w-auto print:hidden">
                  {isLeadership && (
                    <button
                      onClick={handleBulkArchive}
                      className="text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 px-3 py-2 sm:py-1.5 rounded-xl flex items-center gap-1.5 transition-all min-h-[38px] active:scale-95 shadow-xs"
                    >
                      <Archive className="w-4 h-4 text-slate-500" />
                      <span>أرشفة القديم (&gt; شهر)</span>
                    </button>
                  )}
                  {dashboardConfig.enableDragAndDrop && (
                    <span className="text-[11px] font-medium text-[var(--text-muted)] hidden md:inline-block">
                      💡 يمكنك سحب البطاقات وتغيير ترتيبها مباشرة
                    </span>
                  )}
                  <div className="flex items-center bg-slate-200/60 dark:bg-slate-800 p-1 rounded-xl border border-slate-300/40 dark:border-slate-700/50">
                    <button
                      onClick={handleSetGridViewMode}
                      className={`p-2 sm:p-1.5 rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center ${(!dashboardConfig.viewMode || dashboardConfig.viewMode === 'grid') ? 'bg-white dark:bg-slate-700 shadow-xs text-indigo-600 dark:text-indigo-400 font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                      title="عرض البطاقات"
                      aria-label="عرض البطاقات"
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      onClick={handleSetTableViewMode}
                      className={`p-2 sm:p-1.5 rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center ${dashboardConfig.viewMode === 'table' ? 'bg-white dark:bg-slate-700 shadow-xs text-indigo-600 dark:text-indigo-400 font-bold' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'}`}
                      title="عرض الجدول/القائمة"
                      aria-label="عرض الجدول/القائمة"
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                )}
              </div>

              {isAdmin && homeSection === 'management' ? (
                <ClientManagementSection
                  clients={clients}
                  existingUsers={existingUsersList}
                  usersMap={systemUsers}
                  onSelectClient={handleSelectClient}
                  onUpdateClient={handleUpdateClient}
                  onBackToClientsList={() => setHomeSection('clients')}
                />
              ) : isPendingDeptUser ? (
                <EmptyStateCard
                  title={WAITING_APPROVAL_EMPTY_STATE_AR}
                  description="لم يعتمد المدير (أحمد) صلاحية قسمك والعملاء المخصّصين لك بعد. بمجرد الاعتماد ستظهر مهام وعملاء قسمك هنا تلقائياً."
                />
              ) : isDeptScopedUser && scopedClients.length === 0 ? (
                <EmptyStateCard
                  title="لا توجد بيانات متاحة ضمن نطاق قسمك"
                  description="لا يوجد عملاء مخصّصون لقسمك حالياً. تواصل مع المدير لإضافة العملاء المخصّصين لك."
                />
              ) : scopedClients.length === 0 ? (
                <div className="text-center py-16 bg-[var(--surface)] rounded-2xl border border-dashed border-[var(--border)] p-8 shadow-xs">
                  <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Database className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-bold text-[var(--text)]">مرحباً بك في المنصة</h3>
                  <p className="text-sm text-[var(--text-muted)] mt-2 max-w-sm mx-auto">
                    {isManager
                      ? 'لا يوجد عملاء مسجلون حالياً. يمكنك البدء بإضافة أول عميل جديد.'
                      : 'لا يوجد عملاء مسندون إليك حالياً. تواصل مع مدير الحساب أو مدير النظام لتعيين العملاء المخصّصين لك.'}
                  </p>
                  {isManager && (
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                      <button
                        onClick={handleOpenAddClient}
                        className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition-colors shadow-sm"
                      >
                        إضافة عميل جديد
                      </button>
                    </div>
                  )}
                </div>
              ) : filteredClients.length === 0 ? (
                <EmptyStateCard
                  isFilterEmpty
                  title="لا توجد نتائج مطابقة"
                  description="جرّب تعديل كلمات البحث أو مسح الفلاتر النشطة لإظهار كافة العملاء."
                  actionLabel="مسح الفلاتر"
                  onAction={handleClearFilters}
                />
              ) : (
                <div className="space-y-6">
                  {companyGroups.map(({ company, clients: companyClients }) => (
                    <CompanyAccordionSection
                      key={company}
                      company={company}
                      companyClients={companyClients}
                      isCollapsed={expandedCompanies[company] === true}
                      onToggle={toggleCompanySection}
                      dashboardConfig={dashboardConfig}
                      usersMap={systemUsers}
                      onSelectClient={handleSelectClient}
                      onEditClient={isManager ? handleEditClient : undefined}
                      onDeleteClient={isAdmin ? handleSetClientToDelete : undefined}
                      onArchiveToggle={isManager ? handleArchiveToggle : undefined}
                      onAddTask={handleOpenAddTask}
                      onUpdateClient={handleUpdateClient}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDragEnd={handleDragEnd}
                      onDrop={handleDrop}
                      draggedClientId={draggedClientId}
                      dragOverClientId={dragOverClientId}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        </Suspense>
        )}
        </AppPageTransition>

      </main>

      {/* App Footer */}
      <Footer />

      {/* Modals & Drawers */}
      <DashboardCustomizerModal
        isOpen={isCustomizerOpen}
        onClose={handleCloseCustomizer}
        config={dashboardConfig}
        onUpdateConfig={handleUpdateDashboardConfig}
        onResetCardOrder={handleResetCardOrder}
        clients={activeClientsList}
      />
      <TaskAlertModal
        isOpen={showTaskAlertModal}
        onClose={handleCloseTaskAlertModal}
        overdueCount={overdueAlertsCount}
        dueTodayCount={dueTodayAlertsCount}
        onNavigateToOverdue={handleNavigateToOverdueTasks}
        onNavigateToToday={handleNavigateToTodayTasks}
      />
      <AlertsDrawer
        isOpen={isAlertsOpen}
        onClose={handleCloseAlertsDrawer}
        alerts={alerts}
        notifications={scopedNotifications}
        markNotificationAsRead={markNotificationAsRead}
        markNotificationsAsRead={markNotificationsAsRead}
        onSelectClient={handleSelectClient}
        ownClientIds={isManager ? ownClientIds : undefined}
      />
      
      <TasksListModal
        isOpen={isUpcomingModalOpen}
        onClose={handleCloseUpcomingTasksModal}
        title="المهام القريبة"
        description="مهام يتبقى على تسليمها 3 أيام أو أقل"
        headerIcon={<Clock className="w-5 h-5" />}
        headerIconBgClass="bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800/50"
        tasks={upcomingDisplayTasks}
        onSelectClient={handleSelectClient}
      />

      <TasksListModal
        isOpen={isDelayedModalOpen}
        onClose={handleCloseDelayedTasksModal}
        title="المهام المتأخرة"
        description="مهام تجاوزت تاريخ الاستحقاق وتتطلب متابعة فورية"
        headerIcon={<AlertTriangle className="w-5 h-5" />}
        headerIconBgClass="bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/50"
        tasks={delayedDisplayTasks}
        onSelectClient={handleSelectClient}
      />

      <ClientFormModal
        isOpen={isAddClientOpen}
        onClose={handleCloseAddClient}
        onAddClient={handleAddClient}
        clients={activeClientsList}
        usersMap={systemUsers}
      />

      <AddTaskModal
        isOpen={isAddTaskOpen}
        onClose={handleCloseAddTask}
        clientId={addTaskClientId}
        onAddTask={handleAddTask}
      />

      <ClientFormModal
        isOpen={!!editingClient}
        onClose={handleCloseEditClient}
        clientToEdit={editingClient}
        onEditClient={handleUpdateClient}
        staffOptions={teamMembers}
        onAddClient={handleAddClient} 
        clients={activeClientsList} 
        usersMap={systemUsers}
      />

      <AddActivationModal
        isOpen={isAddActivationOpen}
        onClose={handleCloseAddActivation}
        clients={activeClientsList}
        initialClientId={activationClientId}
        lockClient={activationClientLocked}
        initialActivation={editingActivation}
        onSaveActivation={handleSaveActivation}
      />

      <ConfirmationModal
        isOpen={!!clientToDelete}
        onClose={handleCloseDeleteConfirm}
        onConfirm={handleConfirmDeleteClient}
        title="حذف العميل (نقل إلى سلة المحذوفات)"
        message={
          clientToDeleteObj
            ? `هل أنت متأكد من حذف العميل "${clientToDeleteObj.clientName}"؟ سيتم نقله إلى سلة المحذوفات (حذف ناعم) وإخفاؤه من جميع القوائم والتقارير، ويمكن لمدير النظام استعادته لاحقاً من صفحة الأرشيف.`
            : 'سيتم نقل هذا العميل إلى سلة المحذوفات (حذف ناعم) وإخفاؤه من جميع القوائم والتقارير. يمكن لمدير النظام استعادته لاحقاً من صفحة الأرشيف.'
        }
        confirmText="نقل إلى سلة المحذوفات"
        cancelText="إلغاء"
        variant="danger"
      />

      <ConfirmationModal
        isOpen={!!clientToArchive}
        onClose={() => setClientToArchive(null)}
        onConfirm={handleConfirmArchiveToggle}
        title={
          clientToArchive && (clientToArchive.isArchived || clientToArchive.caseStatus === 'مكتمل' || clientToArchive.isLost)
            ? 'تأكيد استعادة العميل من الأرشيف'
            : 'تأكيد أرشفة العميل'
        }
        message={
          clientToArchive
            ? clientToArchive.isArchived || clientToArchive.caseStatus === 'مكتمل' || clientToArchive.isLost
              ? `هل أنت متأكد من استعادة العميل "${clientToArchive.clientName}" إلى قائمة العملاء النشطين؟ سيعود العميل للظهور في لوحة التحكم ومتابعة المهام.`
              : `هل أنت متأكد من أرشفة العميل "${clientToArchive.clientName}"؟ سيتم إخفاء العميل من لوحة التحكم الرئيسية ونقله إلى صفحة الأرشيف، ويمكن استعادته في أي وقت.`
            : ''
        }
        confirmText={
          clientToArchive && (clientToArchive.isArchived || clientToArchive.caseStatus === 'مكتمل' || clientToArchive.isLost)
            ? 'استعادة العميل'
            : 'أرشفة العميل'
        }
        cancelText="إلغاء"
        variant={
          clientToArchive && (clientToArchive.isArchived || clientToArchive.caseStatus === 'مكتمل' || clientToArchive.isLost)
            ? 'success'
            : 'warning'
        }
      />

      <ConfirmationModal
        isOpen={!!bulkArchiveTargets && bulkArchiveTargets.length > 0}
        onClose={() => setBulkArchiveTargets(null)}
        onConfirm={handleConfirmBulkArchive}
        title="تأكيد الأرشفة الجماعية"
        message={
          bulkArchiveTargets
            ? `هل أنت متأكد من أرشفة عدد (${bulkArchiveTargets.length}) عميل انتهت عقودهم منذ أكثر من شهر؟ سيتم نقلهم إلى صفحة الأرشيف وإخفاؤهم من لوحة التحكم الرئيسية.`
            : ''
        }
        confirmText="تأكيد الأرشفة"
        cancelText="إلغاء"
        variant="warning"
      />

      <EscalationModal
        isOpen={isEscalationOpen}
        onClose={() => setIsEscalationOpen(false)}
        clients={clients}
        onSelectClient={handleSelectClient}
        currentUserId={user?.uid}
        currentUserName={profile?.name}
        recipients={teamMembers}
      />

      <ExecutiveReportModal
        isOpen={isExecutiveReportOpen}
        onClose={() => setIsExecutiveReportOpen(false)}
        clients={clients}
      />
    </div>
    </PortalLinkProvider>
  );
}
