import React from 'react';
import {
  ActivityLog,
  BomTemplate,
  Employee,
  InspectionRequest,
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
  OrgSettings,
  ProblemReport,
  Project,
  TimesheetEntry,
  User,
  WireLog,
} from '../types';
import DashboardView from '../components/DashboardView';
import DailyReportView from '../components/DailyReportView';
import WorkshopPulseView from '../components/WorkshopPulseView';
import { Activity, TrendingUp, FileText } from 'lucide-react';

export type DashboardSubTab = 'pulse' | 'cockpit' | 'dailyreport';

interface DashboardHubProps {
  subTab: DashboardSubTab;
  onSubTabChange: (tab: DashboardSubTab) => void;
  canViewDailyReport: boolean;
  projects: Project[];
  timesheets: TimesheetEntry[];
  wireLogs: WireLog[];
  consumptionLogs: MaterialConsumptionLog[];
  employees: Employee[];
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  bomTemplates: BomTemplate[];
  selectedMonth: string;
  setSelectedMonth: (val: string) => void;
  problemReports: ProblemReport[];
  inspections: InspectionRequest[];
  activityLogs: ActivityLog[];
  reportDate: string;
  setReportDate: (date: string) => void;
  clearActivityLogs: () => void;
  openPrintView: () => void;
  orgSettings?: OrgSettings;
  currentUser: User | null;
  setActiveTab: (tab: string) => void;
  openSpotlight: (id: string) => void;
  onUpdateProject: (updated: Project) => void;
}

export default function DashboardHub({
  subTab,
  onSubTabChange,
  canViewDailyReport,
  projects,
  timesheets,
  wireLogs,
  consumptionLogs,
  employees,
  materials,
  materialRequests,
  bomTemplates,
  selectedMonth,
  setSelectedMonth,
  problemReports,
  inspections,
  activityLogs,
  reportDate,
  setReportDate,
  clearActivityLogs,
  openPrintView,
  orgSettings,
  currentUser,
  setActiveTab,
  openSpotlight,
  onUpdateProject,
}: DashboardHubProps) {
  const effectiveSubTab: DashboardSubTab =
    subTab === 'dailyreport' && !canViewDailyReport ? 'pulse' : subTab;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="bg-base-surface border border-base-border rounded-xl p-1.5 flex items-center justify-between gap-2 overflow-hidden">
        <div className="flex items-center flex-nowrap overflow-x-auto scrollbar-none gap-1 bg-base-surface2 border border-base-border p-1 rounded-lg max-w-full">
          <button
            type="button"
            onClick={() => onSubTabChange('pulse')}
            className={`flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              effectiveSubTab === 'pulse'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Activity className="h-3.5 w-3.5 shrink-0" />
            <span>Workshop Pulse</span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('cockpit')}
            className={`flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              effectiveSubTab === 'cockpit'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>EVMS &amp; Costing</span>
          </button>

          {canViewDailyReport && (
            <button
              type="button"
              onClick={() => onSubTabChange('dailyreport')}
              className={`flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                effectiveSubTab === 'dailyreport'
                  ? 'bg-base-accent text-base-accent-fg'
                  : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
              }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span>Daily Report</span>
            </button>
          )}
        </div>
      </div>

      {effectiveSubTab === 'pulse' && (
        <WorkshopPulseView
          projects={projects}
          timesheets={timesheets}
          employees={employees}
          materials={materials}
          materialRequests={materialRequests}
          problemReports={problemReports}
          inspections={inspections}
          orgSettings={orgSettings}
          setActiveTab={setActiveTab}
          openSpotlight={openSpotlight}
          onSwitchSubTab={onSubTabChange}
        />
      )}

      {effectiveSubTab === 'cockpit' && (
        <DashboardView
          projects={projects}
          timesheets={timesheets}
          wireLogs={wireLogs}
          consumptionLogs={consumptionLogs}
          employees={employees}
          materials={materials}
          materialRequests={materialRequests}
          bomTemplates={bomTemplates}
          selectedMonth={selectedMonth}
          setSelectedMonth={setSelectedMonth}
          problemReports={problemReports}
          inspections={inspections}
          setActiveTab={setActiveTab}
          openSpotlight={openSpotlight}
          onUpdateProject={onUpdateProject}
        />
      )}

      {effectiveSubTab === 'dailyreport' && (
        <DailyReportView
          projects={projects}
          activityLogs={activityLogs}
          reportDate={reportDate}
          setReportDate={setReportDate}
          clearActivityLogs={clearActivityLogs}
          openPrintView={openPrintView}
          timesheets={timesheets}
          inspections={inspections}
          problemReports={problemReports}
          orgSettings={orgSettings}
          currentUser={currentUser}
          openSpotlight={openSpotlight}
          onNavigate={setActiveTab}
        />
      )}
    </div>
  );
}

