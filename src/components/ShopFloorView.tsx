import React from 'react';
import {
  Project,
  TimesheetEntry,
  InspectionRequest,
  MaterialRequest,
  OrgSettings,
  ProblemReport,
  Employee,
  UserRoleType,
} from '../types';
import { useAppStore, useUIStore } from '../store';
import { calcPct } from '../utils/projectUtils';
import { calcProjectRiskScore } from '../utils/riskScore';
import { getLocalDateStr } from '../utils/pureHelpers';
import Focus24View from './Focus24View';
import ShiftHandoverSection from './shopfloor/ShiftHandoverSection';
import {
  Clock,
  Package,
  ClipboardCheck,
  Folder,
  ArrowRight,
  X,
  ChevronRight,
  Layers,
  QrCode,
  ShoppingCart,
} from 'lucide-react';

interface ShopFloorViewProps {
  projects?: Project[];
  timesheets?: TimesheetEntry[];
  inspections?: InspectionRequest[];
  materialRequests?: MaterialRequest[];
  orgSettings?: OrgSettings;
  problemReports?: ProblemReport[];
  employees?: Employee[];
  currentUser?: { name: string; role: UserRoleType } | null;
  onAddProblemReport?: (report: Omit<ProblemReport, 'id' | 'date'>) => void;
  onUpdateProblemStatus?: (
    id: string,
    status: 'Open' | 'Resolved',
    resolutionNote?: string
  ) => void;
  onDeleteProblemReport?: (id: string) => void;
  openSpotlight?: (pid: string) => void;
  onOpenQrPanel?: (pid: string) => void;
  onOpenQrStation?: () => void;
  onOpenQuickProgress?: () => void;
}

export default function ShopFloorView({
  projects: propProjects,
  timesheets: propTimesheets,
  inspections: propInspections,
  materialRequests: propMaterialRequests,
  orgSettings,
  problemReports: propProblemReports,
  employees: propEmployees,
  currentUser: propCurrentUser,
  onAddProblemReport,
  onUpdateProblemStatus,
  onDeleteProblemReport,
  openSpotlight: propOpenSpotlight,
  onOpenQrStation,
  onOpenQuickProgress,
}: ShopFloorViewProps) {
  const storeProjects = useAppStore((s) => s.projects);
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeInspections = useAppStore((s) => s.inspections);
  const storeMaterialRequests = useAppStore((s) => s.materialRequests);
  const storeProblemReports = useAppStore((s) => s.problemReports);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const navigateDeepLink = useUIStore((s) => s.navigateDeepLink);
  const storeOpenSpotlight = useUIStore((s) => s.openSpotlight);
  const shopFloorMode = useUIStore((s) => s.shopFloorMode);
  const setShopFloorMode = useUIStore((s) => s.setShopFloorMode);
  const openQuickOrder = useUIStore((s) => s.openQuickOrder);

  const projects = propProjects || storeProjects;
  const timesheets = propTimesheets || storeTimesheets;
  const inspections = propInspections || storeInspections;
  const materialRequests = propMaterialRequests || storeMaterialRequests;
  const problemReports = propProblemReports || storeProblemReports;
  const employees = propEmployees || storeEmployees;
  const currentUser = propCurrentUser || storeCurrentUser;
  const openSpotlight = propOpenSpotlight || storeOpenSpotlight;

  const todayStr = getLocalDateStr();

  const activeProjects = React.useMemo(
    () =>
      projects
        .filter((p) => !p.isArchived && (p.status === 'active' || p.status === 'pending'))
        .slice(0, 6),
    [projects]
  );

  const presentCount = React.useMemo(
    () =>
      new Set(
        timesheets
          .filter((t) => t.date === todayStr && (t.status === 'present' || t.status === 'late'))
          .map((t) => t.empId)
      ).size,
    [timesheets, todayStr]
  );

  const urgentMRCount = React.useMemo(
    () =>
      materialRequests.filter(
        (mr) =>
          (mr.urgency === 'Critical' || mr.urgency === 'Urgent') &&
          ['Submitted', 'Approved'].includes(mr.status)
      ).length,
    [materialRequests]
  );

  const openInspectionsCount = React.useMemo(
    () => inspections.filter((ir) => ['Draft', 'Requested'].includes(ir.status)).length,
    [inspections]
  );

  const openProblemsCount = React.useMemo(
    () => problemReports.filter((r) => r.status === 'Open').length,
    [problemReports]
  );

  const quickLinks = [
    {
      id: 'timesheet',
      label: 'Timesheet & Crew',
      meta: `${presentCount} present`,
      icon: Clock,
      onClick: () => setActiveTab('timesheet'),
    },
    {
      id: 'materials',
      label: 'Warehouse & Stock',
      meta: urgentMRCount > 0 ? `${urgentMRCount} urgent MR` : 'No urgent MR',
      highlight: urgentMRCount > 0,
      icon: Package,
      onClick: () => setActiveTab('materials'),
    },
    {
      id: 'inspections',
      label: 'QC Inspection',
      meta: openInspectionsCount > 0 ? `${openInspectionsCount} open RFI` : 'All clear',
      highlight: openInspectionsCount > 0,
      icon: ClipboardCheck,
      onClick: () => setActiveTab('inspections'),
    },
    {
      id: 'kiosk',
      label: 'Cutting Kiosk',
      meta: 'Nesting · CNC · MTC',
      icon: Layers,
      onClick: () => navigateDeepLink({ tab: 'matprocessing', subTab: 'kiosk' }),
    },
  ];

  return (
    <div className="space-y-5 pb-8">
      {/* Compact Header & Primary Field Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="font-condensed font-black text-2xl sm:text-3xl text-base-text tracking-tight uppercase">
            Shop Floor Operations
          </h1>
          <p className="text-xs sm:text-sm text-base-muted mt-0.5 font-mono tabular-nums">
            {todayStr} · {activeProjects.length} active unit{activeProjects.length !== 1 ? 's' : ''} · {presentCount} crew logged · {openProblemsCount} open issue{openProblemsCount !== 1 ? 's' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => (onOpenQrStation ? onOpenQrStation() : setActiveTab('qrstation'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-bold uppercase tracking-wider text-xs transition-colors cursor-pointer"
          >
            <QrCode className="h-4 w-4" />
            <span>Open QR Station</span>
          </button>

          <button
            type="button"
            onClick={() => openQuickOrder({ category: 'all' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-base-surface hover:bg-base-surface2 border border-base-border text-base-text font-condensed font-bold uppercase tracking-wider text-xs transition-colors cursor-pointer"
          >
            <ShoppingCart className="h-3.5 w-3.5 text-base-accent" />
            <span>Quick Order</span>
          </button>

          {shopFloorMode && (
            <button
              type="button"
              onClick={() => setShopFloorMode(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-base-surface hover:bg-base-surface2 border border-base-border text-red-600 dark:text-red-400 font-condensed font-bold uppercase tracking-wider text-xs transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Exit Focus Mode</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Quick Jump Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {quickLinks.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="bg-base-surface hover:bg-base-surface2 border border-base-border hover:border-base-border2 rounded-xl px-3.5 py-3 text-left transition-colors cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 text-base-accent shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-base-text truncate">
                    {item.label}
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums truncate ${
                      item.highlight ? 'text-amber-600 dark:text-amber-400' : 'text-base-muted'
                    }`}
                  >
                    {item.meta}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-3.5 w-3.5 text-base-muted shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Shift Handover Pinboard */}
      <ShiftHandoverSection currentUser={currentUser} />

      {/* Active Units Quick Spotlight Grid */}
      <div className="bg-base-surface border border-base-border rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Folder className="h-4 w-4 text-base-accent" />
            <h2 className="font-condensed font-bold text-sm uppercase tracking-wider text-base-text">
              Active Work Orders
            </h2>
          </div>
          <div className="flex items-center gap-3">
            {onOpenQuickProgress && (
              <button
                type="button"
                onClick={onOpenQuickProgress}
                className="text-xs font-semibold text-base-muted hover:text-base-text cursor-pointer"
              >
                Bulk Progress
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('projects')}
              className="text-xs font-semibold text-base-accent hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>All Projects</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {activeProjects.length === 0 ? (
            <div className="col-span-full py-6 text-center text-xs text-base-muted">
              No active Work Orders right now.
            </div>
          ) : (
            activeProjects.map((p) => {
              const pct = calcPct(p);
              const risk = calcProjectRiskScore(p, {
                timesheets,
                inspections,
                problemReports: storeProblemReports,
                today: todayStr,
                materialProcessing: p.materialProcessing,
              });
              const riskTone =
                risk.score >= 70
                  ? 'text-red-600 dark:text-red-400'
                  : risk.score >= 40
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-base-muted';

              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-base-surface2 border border-base-border hover:border-base-accent/60 transition-colors flex flex-col justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => openSpotlight(p.id)}
                    className="text-left cursor-pointer space-y-2 w-full"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-base-muted truncate">
                          {[p.client || p.gaNumber || 'WO', p.bay ? `Bay ${p.bay}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        <span className={`font-semibold shrink-0 ${riskTone}`}>
                          Risk {risk.score}
                        </span>
                      </div>
                      <h3 className="font-condensed font-extrabold text-base text-base-text truncate mt-0.5">
                        {p.name}
                      </h3>
                      <p className="text-[11px] text-base-muted truncate font-mono tabular-nums">
                        {[p.customer || null, p.due ? `Due ${p.due}` : 'No due date']
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-[11px] font-mono tabular-nums">
                        <span className="text-base-muted">Progress</span>
                        <span className="text-base-accent font-bold">{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-base-surface3 overflow-hidden">
                        <div
                          className="h-full bg-base-accent transition-all duration-300 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-base-border/70 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        navigateDeepLink({
                          tab: 'inspections',
                          projectId: p.id,
                          assemblyId: p.assemblies?.[0]?.id,
                          openNewRfi: true,
                        })
                      }
                      className="inline-flex items-center gap-1 text-base-muted hover:text-base-accent cursor-pointer"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      <span>Request QC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigateDeepLink({
                          tab: 'matprocessing',
                          projectId: p.id,
                          subTab: 'kiosk',
                        })
                      }
                      className="inline-flex items-center gap-1 text-base-muted hover:text-base-accent cursor-pointer"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>Cutting Kiosk</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 24 Hours Focus (Floor Problem Reports) */}
      <div className="bg-base-surface border border-base-border rounded-xl p-4 sm:p-5">
        <Focus24View
          orgSettings={orgSettings}
          problemReports={problemReports}
          projects={projects}
          employees={employees}
          currentUser={currentUser}
          onAddProblemReport={onAddProblemReport}
          onUpdateProblemStatus={onUpdateProblemStatus}
          onDeleteProblemReport={onDeleteProblemReport}
          openSpotlight={openSpotlight}
        />
      </div>
    </div>
  );
}
