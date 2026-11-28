import React, { useEffect, useState } from 'react';
import { Kanban, ListTodo } from 'lucide-react';
import { OperationsView, OperationsViewProps } from './OperationsView';
import { FocusView } from './FocusView';
import { TaskItem } from '../types';

export type OperationsSubMode = 'kanban' | 'followup';

export interface OperationsTabProps extends OperationsViewProps {
  onCompleteTask?: (clientId: string, task: Partial<TaskItem> & { id: string }) => Promise<boolean | void>;
  initialSubMode?: OperationsSubMode;
  focusInitialFilter?: 'all' | 'overdue' | 'today' | 'soon';
}

export const OperationsTab: React.FC<OperationsTabProps> = ({
  onCompleteTask,
  initialSubMode = 'kanban',
  focusInitialFilter = 'all',
  ...opsProps
}) => {
  const [subMode, setSubMode] = useState<OperationsSubMode>(initialSubMode);

  useEffect(() => {
    setSubMode(initialSubMode);
  }, [initialSubMode]);

  const handleCompleteForFocus = async (
    clientId: string,
    task: Partial<TaskItem> & { id: string }
  ) => {
    if (onCompleteTask) return onCompleteTask(clientId, task);
    if (opsProps.onUpdateTask) return opsProps.onUpdateTask(clientId, task);
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Unified Operations Mode Switcher: Kanban Board + Follow-up List */}
      <div className="bg-[var(--surface)] border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="inline-flex items-center gap-1.5 bg-slate-100/90 dark:bg-[#141416] p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSubMode('kanban')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              subMode === 'kanban'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Kanban className="w-4 h-4" />
            <span>لوحة المهام (Kanban)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('followup')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              subMode === 'followup'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ListTodo className="w-4 h-4" />
            <span>قائمة المتابعة (Follow-up)</span>
          </button>
        </div>

        <span className="text-[11px] text-[var(--text-muted)] px-2">
          {subMode === 'kanban'
            ? 'عرض المهام عبر أعمدة الأوبريشن وقائمة التشغيل اليومي'
            : 'عرض قائمة المتابعة السريعة للمهام المتأخرة والمستحقة اليوم والقريبة'}
        </span>
      </div>

      {subMode === 'kanban' ? (
        <OperationsView {...opsProps} />
      ) : (
        <FocusView
          clients={opsProps.clients}
          onSelectClient={opsProps.onSelectClient}
          onCompleteTask={handleCompleteForFocus}
          onDeleteTask={opsProps.onDeleteTask}
          usersMap={opsProps.usersMap}
          initialFilter={focusInitialFilter}
        />
      )}
    </div>
  );
};

export default OperationsTab;
