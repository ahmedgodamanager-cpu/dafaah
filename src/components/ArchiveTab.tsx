import React, { useState, useMemo } from 'react';
import { Client, FilterState, DashboardConfig } from '../types';
import { ClientCard } from './ClientCard';
import { ClientListTable } from './ClientListTable';
import { ConfirmationModal } from './ConfirmationModal';
import { EmptyStateCard } from './LoadingSkeletons';
import { Archive, LayoutGrid, List, Building2, ChevronUp, ChevronDown, Inbox, RotateCcw, Trash2, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../utils/userStatusUtils';
import { matchesArabicQuery } from '../utils/searchUtils';

export interface ArchiveTabProps {
  clients: Client[];
  deletedClients?: Client[];
  onRestoreDeletedClient?: (clientId: string) => Promise<boolean>;
  searchQuery?: string;
  onClearSearch?: () => void;
  /** Not applied: the dashboard filters are not visible on the archive page. */
  filterState?: FilterState;
  onSelectClient: (id: string) => void;
  onEditClient?: (client: Client) => void;
  onDeleteClient?: (id: string) => void;
  onArchiveToggle?: (client: Client) => void;
  onAddTask: (clientId: string) => void;
  dashboardConfig: DashboardConfig;
  setDashboardConfig?: React.Dispatch<React.SetStateAction<DashboardConfig>>;
  usersMap?: Record<string, string>;
}

export const ArchiveTab: React.FC<ArchiveTabProps> = ({
  clients,
  deletedClients = [],
  onRestoreDeletedClient,
  searchQuery = '',
  onClearSearch,
  onSelectClient,
  onEditClient,
  onDeleteClient,
  onArchiveToggle,
  onAddTask,
  dashboardConfig,
  setDashboardConfig,
  usersMap,
}) => {
  const { user, profile, claimRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>(dashboardConfig.viewMode || 'grid');
  const [expandedCompanies, setExpandedCompanies] = useState<Record<string, boolean>>({});
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [clientToRestoreDeleted, setClientToRestoreDeleted] = useState<Client | null>(null);

  const toggleCompanySection = (company: string) => {
    setExpandedCompanies(prev => ({ ...prev, [company]: !prev[company] }));
  };

  // Filter only archived / completed / lost clients
  const archivedClients = useMemo(() => {
    return clients.filter(client => {
      const isArchived = client.isArchived || client.caseStatus === 'مكتمل' || client.isLost;
      if (!isArchived) return false;

      if (searchQuery.trim()) {
        return matchesArabicQuery(
          searchQuery,
          client.clientName,
          client.companyName,
          client.code,
          client.clientNumber,
          client.groupName,
          client.contract
        );
      }

      return true;
    });
  }, [clients, searchQuery]);

  const companies = useMemo(() => {
    return Array.from(new Set<string>(archivedClients.map(c => c.companyName || 'بدون شركة'))).sort((a, b) => {
      if (a === 'بدون شركة') return 1;
      if (b === 'بدون شركة') return -1;
      return a.localeCompare(b);
    });
  }, [archivedClients]);

  const handleModeChange = (mode: 'grid' | 'table') => {
    setViewMode(mode);
    if (setDashboardConfig) {
      setDashboardConfig(prev => ({ ...prev, viewMode: mode }));
    }
  };

  return (
    <div className="space-y-6 mt-4">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-[var(--surface)] p-4 rounded-2xl border border-[var(--border)] shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
            <Archive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>أرشيف العملاء</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-[var(--text)] font-bold">
                {archivedClients.length}
              </span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              عرض العملاء المؤرشفين، العقود المنتهية، أو الحالات المكتملة
            </p>
          </div>
        </div>

        {/* View mode toggle */}
        <div className="flex items-center bg-slate-200/60 dark:bg-slate-800 p-1 rounded-xl border border-slate-300/40 dark:border-slate-700/50 print:hidden self-end sm:self-auto">
          <button
            onClick={() => handleModeChange('grid')}
            className={`p-2 sm:p-1.5 rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center ${
              viewMode === 'grid'
                ? 'bg-white dark:bg-slate-700 shadow-xs text-indigo-600 dark:text-indigo-400 font-bold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
            title="عرض البطاقات"
            aria-label="عرض البطاقات"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            onClick={() => handleModeChange('table')}
            className={`p-2 sm:p-1.5 rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center ${
              viewMode === 'table'
                ? 'bg-white dark:bg-slate-700 shadow-xs text-indigo-600 dark:text-indigo-400 font-bold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
            title="عرض الجدول/القائمة"
            aria-label="عرض الجدول/القائمة"
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Empty State */}
      {archivedClients.length === 0 ? (
        searchQuery.trim() ? (
          <EmptyStateCard
            isFilterEmpty
            title="لا توجد نتائج مطابقة"
            description="لم يتم العثور على عملاء مؤرشفين يطابقون كلمة البحث الحالية."
            actionLabel={onClearSearch ? 'مسح الفلاتر' : undefined}
            onAction={onClearSearch}
          />
        ) : (
          <EmptyStateCard
            isFilterEmpty={false}
            icon={<Inbox className="w-6 h-6" />}
            title="الأرشيف فارغ"
            description="لا توجد أي حسابات عملاء مؤرشفة أو مكتملة حالياً."
          />
        )
      ) : (
        <div className="space-y-6">
          {companies.map(company => {
            const companyClients = archivedClients.filter(c => (c.companyName || 'بدون شركة') === company);
            const isCollapsed = expandedCompanies[company] === true;

            return (
              <div
                key={company}
                className="bg-[var(--surface)] rounded-2xl border border-[var(--border)] overflow-hidden shadow-xs print:overflow-visible print:bg-white print:border-gray-300 print:shadow-none print:mb-6 print:break-inside-auto"
              >
                <button
                  onClick={() => toggleCompanySection(company)}
                  className="w-full flex items-center justify-between py-2.5 sm:py-2 px-3 sm:px-4 bg-[var(--surface-hover)]/80 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-right touch-manipulation min-h-[48px] print:bg-gray-100 print:border-b print:border-gray-300"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    <div className="flex items-center justify-center w-[36px] h-[48px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-[0_2px_8px_rgb(0,0,0,0.04)] dark:shadow-[0_2px_8px_rgb(0,0,0,0.1)] shrink-0">
                      <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    </div>
                    <h3 className="font-bold text-[var(--text)] text-sm sm:text-base truncate print:text-black">
                      {company}
                    </h3>
                    <span className="bg-white dark:bg-slate-800 text-[var(--text-muted)] text-[11px] sm:text-xs px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full font-bold border border-[var(--border)] shrink-0 print:bg-white print:border-gray-300 print:text-black">
                      {companyClients.length} عميل مؤرشف
                    </span>
                  </div>
                  {!isCollapsed ? (
                    <ChevronUp className="w-5 h-5 text-slate-400 shrink-0 print:hidden" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-slate-400 shrink-0 print:hidden" />
                  )}
                </button>

                {!isCollapsed && (
                  <div className="p-2 sm:p-4 md:p-6 border-t border-[var(--border)] bg-slate-50/30 dark:bg-slate-900/30 print:p-2 print:bg-white print:border-none print:overflow-visible">
                    {viewMode === 'table' ? (
                      <div className="w-full">
                        <ClientListTable
                          clients={companyClients}
                          onSelect={onSelectClient}
                          onEdit={onEditClient}
                          onDelete={onDeleteClient}
                          onArchiveToggle={onArchiveToggle}
                          onAddTask={onAddTask}
                          config={{ ...dashboardConfig, viewMode: 'table' }}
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
                            draggable={false}
                            usersMap={usersMap}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Admin-only Soft-Deleted Clients (Trash / Restore) */}
      {isAdmin && (
        <div className="bg-[var(--surface)] rounded-2xl border border-rose-200/70 dark:border-rose-900/50 overflow-hidden shadow-xs mt-8" dir="rtl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3.5 bg-rose-50/70 dark:bg-rose-950/30 border-b border-rose-200/60 dark:border-rose-900/40">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                  <span>سلة المحذوفات (حذف ناعم)</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                    <Shield className="w-3 h-3" />
                    مدير النظام فقط
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 font-bold font-mono border border-rose-200 dark:border-rose-800">
                    {deletedClients.length}
                  </span>
                </h3>
                <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                  العملاء المحذوفون مستبعدون من جميع القوائم والتقارير ويمكن استعادتهم هنا بدون فقدان بياناتهم.
                </p>
              </div>
            </div>
          </div>

          {deletedClients.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              لا يوجد عملاء محذوفون حالياً في سلة المحذوفات.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {deletedClients.map((client) => {
                const deletedByName =
                  (client.deletedBy && usersMap?.[client.deletedBy]) || client.deletedBy || 'غير معروف';
                const deletedDateLabel = client.deletedAt
                  ? new Date(client.deletedAt).toLocaleString('ar-EG', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'غير محدد';
                return (
                  <div
                    key={client.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-[var(--text)]">{client.clientName}</span>
                        {client.code && (
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[var(--text-muted)]">
                            {client.code}
                          </span>
                        )}
                        {client.companyName && (
                          <span className="text-[11px] text-[var(--text-muted)]">{client.companyName}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
                        <span>تاريخ الحذف: {deletedDateLabel}</span>
                        <span>بواسطة: {deletedByName}</span>
                        {client.deleteReason && <span>السبب: {client.deleteReason}</span>}
                      </div>
                    </div>
                    {onRestoreDeletedClient && (
                      <button
                        type="button"
                        disabled={restoringId === client.id}
                        onClick={() => setClientToRestoreDeleted(client)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{restoringId === client.id ? 'جاري الاستعادة...' : 'استعادة العميل'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Confirmation dialog before restoring soft-deleted client */}
      <ConfirmationModal
        isOpen={!!clientToRestoreDeleted}
        onClose={() => setClientToRestoreDeleted(null)}
        onConfirm={async () => {
          if (!clientToRestoreDeleted || !onRestoreDeletedClient) return;
          setRestoringId(clientToRestoreDeleted.id);
          try {
            await onRestoreDeletedClient(clientToRestoreDeleted.id);
          } finally {
            setRestoringId(null);
            setClientToRestoreDeleted(null);
          }
        }}
        title="تأكيد استعادة العميل"
        message={
          clientToRestoreDeleted
            ? `هل أنت متأكد من استعادة العميل "${clientToRestoreDeleted.clientName}" من سلة المحذوفات؟ سيعود العميل للظهور في القوائم والتقارير النشطة.`
            : ''
        }
        confirmText="استعادة العميل"
        cancelText="إلغاء"
        variant="success"
      />
    </div>
  );
};

export default ArchiveTab;
