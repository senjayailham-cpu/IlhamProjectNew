import React, { useState, useMemo } from 'react';
import { Project, User, OrgSettings, TimesheetEntry, ProblemReport, InspectionRequest } from '../types';
import { GanttPage } from './GanttPage';
import SchedulingRiskDashboard from '../components/SchedulingRiskDashboard';
import { getPredictiveScheduleDelaySummary } from '../utils/predictiveDelay';
import { BarChart2, TrendingUp, ShieldAlert } from 'lucide-react';

export interface ProjectSchedulePageProps {
  projects: Project[];
  timesheets?: TimesheetEntry[];
  problemReports?: ProblemReport[];
  inspections?: InspectionRequest[];
  prefs?: any;
  onSetPref?: (key: string, value: any) => void;
  onUpdateProject?: (project: Project) => void;
  onOpenDepModal?: (rowKey: string) => void;
  depModalOpen?: boolean;
  externalRowKey?: string | null;
  onCloseDepModal?: () => void;
  currentUser: User | null;
  orgSettings?: OrgSettings;
  defaultView?: 'gantt' | 'risk';
  onNavigateToProgress?: () => void;
  openSpotlight?: (id: string) => void;
}

export function ProjectSchedulePage({
  projects,
  timesheets = [],
  problemReports = [],
  inspections = [],
  prefs,
  onSetPref,
  onUpdateProject,
  onOpenDepModal,
  depModalOpen,
  externalRowKey,
  onCloseDepModal,
  currentUser,
  orgSettings,
  defaultView = 'gantt',
  onNavigateToProgress,
  openSpotlight,
}: ProjectSchedulePageProps) {
  const [activeSubTab, setActiveSubTab] = useState<'gantt' | 'risk'>(
    defaultView === 'risk' ? 'risk' : 'gantt'
  );
  React.useEffect(() => {
    setActiveSubTab(defaultView === 'risk' ? 'risk' : 'gantt');
  }, [defaultView]);

  const delaySummary = useMemo(() => {
    return getPredictiveScheduleDelaySummary(
      projects,
      timesheets,
      problemReports,
      inspections
    );
  }, [projects, timesheets, problemReports, inspections]);

  return (
    <div className="flex-1 flex flex-col space-y-2.5">
      {/* Compact Single-Row Sub-Navigation */}
      <div className="bg-base-surface border border-base-border rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center bg-base-surface2 border border-base-border p-1 rounded-xl gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('gantt')}
            className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSubTab === 'gantt'
                ? 'bg-base-accent text-base-accent-fg shadow-xs'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5 shrink-0" />
            <span>Gantt Chart</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('risk')}
            className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSubTab === 'risk'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <ShieldAlert className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'risk' ? 'text-white' : 'text-rose-500'}`} />
            <span>Delay Risk Analysis</span>
            {delaySummary.flaggedCount > 0 && (
              <span className={`font-mono tabular-nums text-[11px] font-bold ${
                activeSubTab === 'risk' ? 'text-white/90' : 'text-rose-600 dark:text-rose-400'
              }`}>
                ({delaySummary.flaggedCount})
              </span>
            )}
          </button>
        </div>

        {onNavigateToProgress && (
          <button
            type="button"
            onClick={onNavigateToProgress}
            className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 border border-transparent hover:border-emerald-500/30"
            title="Open Quick Project Progress Update Page"
          >
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>Update Progress ↗</span>
          </button>
        )}
      </div>

      {/* Main View Area */}
      <div>
        {activeSubTab === 'gantt' ? (
          <GanttPage
            projects={projects}
            timesheets={timesheets}
            prefs={prefs}
            onSetPref={onSetPref}
            onUpdateProject={onUpdateProject}
            onOpenDepModal={onOpenDepModal}
            depModalOpen={depModalOpen}
            externalRowKey={externalRowKey}
            onCloseDepModal={onCloseDepModal}
            currentUser={currentUser}
            orgSettings={orgSettings}
            embedded={true}
          />
        ) : (
          <SchedulingRiskDashboard
            projects={projects}
            problemReports={problemReports}
            inspections={inspections}
            timesheets={timesheets}
            currentUser={currentUser}
            openSpotlight={openSpotlight}
            onNavigateToSchedule={() => setActiveSubTab('gantt')}
          />
        )}
      </div>
    </div>
  );
}

export default ProjectSchedulePage;
