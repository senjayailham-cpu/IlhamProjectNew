import React, { useState, useEffect } from 'react';
import {
  Employee,
  MaterialConsumptionLog,
  Project,
  TimesheetEntry,
  User,
  WireLog,
} from '../types';
import { useAppStore } from '../store';
import KPIView from './KPIView';
import { MaterialVarianceDashboard } from './MaterialVarianceDashboard';
import { Flame, Layers } from 'lucide-react';

export type AnalyticsFocusMode = 'usage' | 'yield';

interface MaterialAnalyticsViewProps {
  defaultFocus?: AnalyticsFocusMode;
  wireLogs?: WireLog[];
  consumptionLogs?: MaterialConsumptionLog[];
  employees?: Employee[];
  projects?: Project[];
  timesheets?: TimesheetEntry[];
  currentUser?: User | null;
  onNavigateToKiosk?: () => void;
}

export const MaterialAnalyticsView: React.FC<MaterialAnalyticsViewProps> = ({
  defaultFocus = 'usage',
  wireLogs: propWireLogs,
  consumptionLogs: propConsumptionLogs,
  employees: propEmployees,
  projects: propProjects,
  timesheets: propTimesheets,
  currentUser: propCurrentUser,
  onNavigateToKiosk,
}) => {
  const [focusMode, setFocusMode] = useState<AnalyticsFocusMode>(defaultFocus);

  useEffect(() => {
    setFocusMode(defaultFocus);
  }, [defaultFocus]);

  const storeWireLogs = useAppStore((s) => s.wireLogs);
  const storeConsumptionLogs = useAppStore((s) => s.consumptionLogs);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeProjects = useAppStore((s) => s.projects);
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const wireLogs = propWireLogs ?? storeWireLogs;
  const consumptionLogs = propConsumptionLogs ?? storeConsumptionLogs;
  const employees = propEmployees ?? storeEmployees;
  const projects = propProjects ?? storeProjects;
  const timesheets = propTimesheets ?? storeTimesheets;
  const currentUser = (propCurrentUser || storeCurrentUser || {
    id: '',
    name: 'User',
    role: 'viewer',
  }) as User;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-base-surface border border-base-border rounded-xl px-4 py-3">
        <div className="flex items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setFocusMode('usage')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              focusMode === 'usage'
                ? 'bg-base-surface text-base-text border border-base-border shadow-2xs'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-amber-500" />
            <span>Consumable &amp; Wire KPI</span>
          </button>
          <button
            type="button"
            onClick={() => setFocusMode('yield')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              focusMode === 'yield'
                ? 'bg-base-surface text-base-text border border-base-border shadow-2xs'
                : 'text-base-muted hover:text-base-text'
            }`}
          >
            <Layers className="h-3.5 w-3.5 text-emerald-500" />
            <span>Plate Yield &amp; Offcuts</span>
          </button>
        </div>

        <span className="text-xs text-base-muted">
          Unified material consumption KPIs, cutting yield metrics, and offcut reuse tracking
        </span>
      </div>

      {focusMode === 'usage' ? (
        <KPIView
          wireLogs={wireLogs}
          consumptionLogs={consumptionLogs}
          employees={employees}
          projects={projects}
          currentUser={currentUser}
          timesheets={timesheets}
        />
      ) : (
        <MaterialVarianceDashboard
          currentUser={currentUser}
          projects={projects}
          onNavigateToKiosk={onNavigateToKiosk}
        />
      )}
    </div>
  );
};

export default MaterialAnalyticsView;
