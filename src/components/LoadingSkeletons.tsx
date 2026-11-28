import React from 'react';
import { RefreshCw, AlertTriangle, Inbox, FilterX } from 'lucide-react';

const pulseBar = 'animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800/80';

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6" dir="rtl" aria-busy="true" aria-label="جاري تحميل لوحة التحكم">
    {/* 4 Stat cards */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="bg-[var(--surface)] p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
        >
          <div className="space-y-2.5 flex-1">
            <div className={`h-3 w-24 ${pulseBar}`} />
            <div className={`h-6 w-14 ${pulseBar}`} />
            <div className={`h-2.5 w-28 ${pulseBar}`} />
          </div>
          <div className={`w-10 h-10 rounded-xl shrink-0 ${pulseBar}`} />
        </div>
      ))}
    </div>

    {/* Filter bar skeleton */}
    <div className="bg-[var(--surface)] p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-8 w-24 rounded-lg ${pulseBar}`} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-8 w-28 rounded-lg ${pulseBar}`} />
        ))}
      </div>
    </div>

    {/* Client cards grid */}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className={`h-4 w-40 ${pulseBar}`} />
              <div className={`h-3 w-28 ${pulseBar}`} />
            </div>
            <div className={`h-6 w-16 rounded-full ${pulseBar}`} />
          </div>
          <div className="flex items-center gap-2">
            <div className={`h-5 w-14 rounded-md ${pulseBar}`} />
            <div className={`h-5 w-20 rounded-md ${pulseBar}`} />
            <div className={`h-5 w-24 rounded-md ${pulseBar}`} />
          </div>
          <div className={`h-10 w-full rounded-xl ${pulseBar}`} />
          <div className="space-y-2">
            <div className="flex justify-between">
              <div className={`h-3 w-20 ${pulseBar}`} />
              <div className={`h-3 w-12 ${pulseBar}`} />
            </div>
            <div className={`h-2 w-full rounded-full ${pulseBar}`} />
          </div>
          <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              {[0, 1, 2].map((b) => (
                <div key={b} className={`w-8 h-8 rounded-xl ${pulseBar}`} />
              ))}
            </div>
            <div className={`h-8 w-24 rounded-xl ${pulseBar}`} />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const KanbanBoardSkeleton: React.FC = () => (
  <div className="space-y-5" dir="rtl" aria-busy="true" aria-label="جاري تحميل لوحة المهام">
    {/* Header + Filters skeleton */}
    <div className="bg-[var(--surface)] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className={`h-5 w-44 ${pulseBar}`} />
          <div className={`h-3 w-64 ${pulseBar}`} />
        </div>
        <div className={`h-9 w-52 rounded-xl ${pulseBar}`} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`h-9 w-full rounded-xl ${pulseBar}`} />
        ))}
      </div>
    </div>

    {/* 4 Kanban columns */}
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((col) => (
        <div
          key={col}
          className="bg-[var(--surface)] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3 min-h-[420px]"
        >
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
            <div className={`h-4 w-24 ${pulseBar}`} />
            <div className={`h-5 w-8 rounded-full ${pulseBar}`} />
          </div>
          {[0, 1, 2].map((card) => (
            <div
              key={card}
              className="p-3.5 rounded-xl border border-slate-200/70 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#141416] space-y-2.5"
            >
              <div className={`h-3.5 w-3/4 ${pulseBar}`} />
              <div className={`h-3 w-1/2 ${pulseBar}`} />
              <div className="flex items-center justify-between pt-1.5">
                <div className={`h-5 w-20 rounded-md ${pulseBar}`} />
                <div className={`h-5 w-16 rounded-md ${pulseBar}`} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 6,
  columns = 5,
}) => (
  <div
    className="bg-[var(--surface)] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden"
    dir="rtl"
    aria-busy="true"
    aria-label="جاري تحميل الجدول"
  >
    <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3">
      <div className={`h-4 w-36 ${pulseBar}`} />
      <div className={`h-8 w-44 rounded-xl ${pulseBar}`} />
    </div>
    <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="px-5 py-4 flex items-center justify-between gap-4">
          {Array.from({ length: columns }).map((__, c) => (
            <div
              key={c}
              className={`h-3.5 ${c === 0 ? 'w-36' : c === columns - 1 ? 'w-20' : 'w-24'} ${pulseBar}`}
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const ClientDetailSkeleton: React.FC = () => (
  <div className="space-y-6" dir="rtl" aria-busy="true" aria-label="جاري تحميل تفاصيل العميل">
    <div className="bg-[var(--surface)] p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={`w-14 h-14 rounded-2xl ${pulseBar}`} />
          <div className="space-y-2">
            <div className={`h-5 w-48 ${pulseBar}`} />
            <div className={`h-3.5 w-32 ${pulseBar}`} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className={`h-9 w-24 rounded-xl ${pulseBar}`} />
          <div className={`h-9 w-24 rounded-xl ${pulseBar}`} />
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-16 rounded-xl ${pulseBar}`} />
        ))}
      </div>
    </div>
    <TableSkeleton rows={5} columns={4} />
  </div>
);

export const CalendarSkeleton: React.FC = () => (
  <div
    className="bg-[var(--surface)] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-4"
    dir="rtl"
    aria-busy="true"
  >
    <div className="flex items-center justify-between">
      <div className={`h-5 w-44 ${pulseBar}`} />
      <div className={`h-9 w-40 rounded-xl ${pulseBar}`} />
    </div>
    <div className="grid grid-cols-7 gap-2">
      {Array.from({ length: 28 }).map((_, i) => (
        <div key={i} className={`h-24 rounded-xl ${pulseBar}`} />
      ))}
    </div>
  </div>
);

export const ReportsSkeleton: React.FC = () => (
  <div className="space-y-5" dir="rtl" aria-busy="true">
    <div className="bg-[var(--surface)] p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
      <div className="space-y-2">
        <div className={`h-5 w-52 ${pulseBar}`} />
        <div className={`h-3.5 w-72 ${pulseBar}`} />
      </div>
      <div className="flex items-center gap-2">
        <div className={`h-9 w-28 rounded-xl ${pulseBar}`} />
        <div className={`h-9 w-24 rounded-xl ${pulseBar}`} />
      </div>
    </div>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={`h-24 rounded-2xl ${pulseBar}`} />
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className={`h-72 rounded-2xl ${pulseBar}`} />
      <div className={`h-72 rounded-2xl ${pulseBar}`} />
    </div>
  </div>
);

interface EmptyStateCardProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
  isFilterEmpty?: boolean;
}

export const EmptyStateCard: React.FC<EmptyStateCardProps> = ({
  title = 'لا توجد نتائج مطابقة',
  description = 'جرّب تعديل معايير البحث أو مسح الفلاتر النشطة لعرض كافة العناصر.',
  actionLabel = 'مسح الفلاتر',
  onAction,
  icon,
  isFilterEmpty = true,
}) => (
  <div
    className="text-center py-14 px-6 bg-[var(--surface)] rounded-2xl border border-dashed border-slate-300/80 dark:border-slate-700/80 flex flex-col items-center justify-center gap-2.5"
    dir="rtl"
  >
    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 flex items-center justify-center mb-1">
      {icon || (isFilterEmpty ? <FilterX className="w-6 h-6" /> : <Inbox className="w-6 h-6" />)}
    </div>
    <h3 className="text-sm font-bold text-[var(--text)]">{title}</h3>
    {description && (
      <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">{description}</p>
    )}
    {onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors shadow-xs cursor-pointer"
      >
        <span>{actionLabel}</span>
      </button>
    )}
  </div>
);

interface ErrorBannerCardProps {
  message: string;
  onRetry?: () => void;
}

export const ErrorBannerCard: React.FC<ErrorBannerCardProps> = ({ message, onRetry }) => (
  <div
    className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-right"
    dir="rtl"
    role="alert"
  >
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
      <p className="text-xs font-bold text-rose-700 dark:text-rose-300 leading-relaxed">{message}</p>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shrink-0 whitespace-nowrap cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>إعادة المحاولة</span>
      </button>
    )}
  </div>
);
