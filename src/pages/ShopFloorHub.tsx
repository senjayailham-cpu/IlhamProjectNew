import React, { Suspense, lazy, useCallback, useState } from 'react';
import {
  Project,
  TimesheetEntry,
  InspectionRequest,
  MaterialRequest,
  OrgSettings,
  ProblemReport,
  Employee,
  User,
  WireLog,
} from '../types';
import ShopFloorView from '../components/ShopFloorView';
import ProgressUpdateView from '../components/ProgressUpdateView';
import { Factory, QrCode, TrendingUp } from 'lucide-react';

const QrFieldStationView = lazy(() => import('../components/QrFieldStationView'));

export type ShopFloorHubSubTab = 'hub' | 'qr' | 'progress';

interface ShopFloorHubProps {
  subTab: ShopFloorHubSubTab;
  onSubTabChange: (tab: ShopFloorHubSubTab) => void;
  projects: Project[];
  timesheets: TimesheetEntry[];
  wireLogs: WireLog[];
  inspections: InspectionRequest[];
  materialRequests: MaterialRequest[];
  orgSettings?: OrgSettings;
  problemReports: ProblemReport[];
  employees: Employee[];
  currentUser: User | null;
  onAddProblemReport: (report: Omit<ProblemReport, 'id' | 'date'>) => Promise<void> | void;
  onUpdateProblemStatus: (
    id: string,
    status: 'Open' | 'Resolved',
    resolutionNote?: string
  ) => Promise<void> | void;
  onDeleteProblemReport: (id: string) => void;
  onSaveTimesheet: (entry: Partial<TimesheetEntry>) => Promise<void> | void;
  onAddInspection: (ins: Omit<InspectionRequest, 'id' | 'rfiNo'>) => Promise<void> | void;
  onUpdateInspectionStatus: (
    id: string,
    status: InspectionRequest['status'],
    comments?: string,
    assignedInspector?: string,
    punchList?: string
  ) => Promise<void> | void;
  openSpotlight: (pid: string) => void;
  onOpenQrPanel: (pid: string) => void;
  onUpdateProject: (
    updatedProj: Project,
    logParams?: {
      type: string;
      action: string;
      asmName?: string;
      task?: string;
      oldP?: number;
      newP?: number;
    }
  ) => void;
}

export default function ShopFloorHub({
  subTab,
  onSubTabChange,
  projects,
  timesheets,
  wireLogs,
  inspections,
  materialRequests,
  orgSettings,
  problemReports,
  employees,
  currentUser,
  onAddProblemReport,
  onUpdateProblemStatus,
  onDeleteProblemReport,
  onSaveTimesheet,
  onAddInspection,
  onUpdateInspectionStatus,
  openSpotlight,
  onOpenQrPanel,
  onUpdateProject,
}: ShopFloorHubProps) {
  const [quickProgressFocus, setQuickProgressFocus] = useState<{
    projectId: string | null;
    assemblyId: string | null;
  }>({ projectId: null, assemblyId: null });

  const handleOpenQuickProgress = useCallback(
    (projectId?: string, assemblyId?: string) => {
      if (projectId) {
        setQuickProgressFocus({
          projectId,
          assemblyId: assemblyId ?? null,
        });
      }
      onSubTabChange('progress');
    },
    [onSubTabChange]
  );

  const handleConsumeInitialFocus = useCallback(() => {
    setQuickProgressFocus({ projectId: null, assemblyId: null });
  }, []);

  return (
    <div className="space-y-4">
      {/* Unified Shop Floor Hub Navigation */}
      <div className="bg-base-surface border border-base-border rounded-xl p-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl">
          <button
            type="button"
            onClick={() => onSubTabChange('hub')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'hub'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <Factory className="h-3.5 w-3.5" />
            <span>Hub &amp; 24h Focus</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('qr')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'qr'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
            <span>QR Station</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('progress')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'progress'
                ? 'bg-base-accent text-base-accent-fg'
                : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>Quick Progress</span>
          </button>
        </div>

        <span className="text-[11px] text-base-muted px-2 hidden lg:inline">
          Shift handover · QR scan actions · 24h issues · bulk progress updates
        </span>
      </div>

      {subTab === 'hub' && (
        <ShopFloorView
          projects={projects}
          timesheets={timesheets}
          inspections={inspections}
          materialRequests={materialRequests}
          orgSettings={orgSettings}
          problemReports={problemReports}
          employees={employees}
          currentUser={currentUser}
          onAddProblemReport={onAddProblemReport}
          onUpdateProblemStatus={onUpdateProblemStatus}
          onDeleteProblemReport={onDeleteProblemReport}
          openSpotlight={openSpotlight}
          onOpenQrPanel={onOpenQrPanel}
          onOpenQrStation={() => onSubTabChange('qr')}
          onOpenQuickProgress={() => onSubTabChange('progress')}
        />
      )}

      {subTab === 'qr' && (
        <Suspense
          fallback={
            <div className="py-16 flex items-center justify-center">
              <div className="h-7 w-7 rounded-full border-2 border-base-accent border-t-transparent animate-spin" />
            </div>
          }
        >
          <QrFieldStationView
            projects={projects}
            employees={employees}
            timesheets={timesheets}
            wireLogs={wireLogs}
            problemReports={problemReports}
            inspections={inspections}
            currentUser={currentUser}
            orgSettings={orgSettings}
            onUpdateProject={onUpdateProject}
            onSaveTimesheet={onSaveTimesheet}
            onAddProblemReport={onAddProblemReport}
            onUpdateProblemStatus={onUpdateProblemStatus}
            onAddInspection={onAddInspection}
            onUpdateInspectionStatus={onUpdateInspectionStatus}
            openSpotlight={openSpotlight}
            onOpenQuickProgress={handleOpenQuickProgress}
          />
        </Suspense>
      )}

      {subTab === 'progress' && (
        <ProgressUpdateView
          projects={projects}
          onUpdateProject={onUpdateProject}
          currentUser={currentUser}
          initialProjectId={quickProgressFocus.projectId}
          initialAssemblyId={quickProgressFocus.assemblyId}
          onConsumeInitialFocus={handleConsumeInitialFocus}
        />
      )}
    </div>
  );
}
