import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Factory,
  Hammer,
  Layers,
  MapPin,
  Package,
  ShoppingCart,
  Siren,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Employee,
  InspectionRequest,
  MaterialItem,
  MaterialRequest,
  OrgSettings,
  ProblemReport,
  Project,
  TimesheetEntry,
} from '../types';
import { useUIStore } from '../store';
import { getLocalDateStr } from '../utils/pureHelpers';
import {
  buildWorkshopPulseData,
  PulseActionCategory,
  PulseActionItem,
  WorkshopLocationFilter,
} from '../utils/workshopPulseUtils';
import {
  ActiveOperationalModal,
  EvmsOperationalModals,
} from './evms/EvmsOperationalModals';

interface WorkshopPulseViewProps {
  projects: Project[];
  timesheets: TimesheetEntry[];
  employees: Employee[];
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  problemReports: ProblemReport[];
  inspections: InspectionRequest[];
  orgSettings?: OrgSettings;
  setActiveTab: (tab: string) => void;
  openSpotlight: (id: string) => void;
  onSwitchSubTab: (subTab: 'pulse' | 'cockpit' | 'dailyreport') => void;
}

type WoFilterMode = 'priority' | 'all' | 'due_soon';

export default function WorkshopPulseView({
  projects,
  timesheets,
  employees,
  materials,
  materialRequests,
  problemReports,
  inspections,
  orgSettings,
  setActiveTab,
  openSpotlight,
  onSwitchSubTab,
}: WorkshopPulseViewProps) {
  const openQuickOrder = useUIStore((s) => s.openQuickOrder);

  const [locationFilter, setLocationFilter] = useState<WorkshopLocationFilter>('all');
  const [woFilter, setWoFilter] = useState<WoFilterMode>('priority');
  const [actionFilter, setActionFilter] = useState<'all' | PulseActionCategory>('all');
  const [activeModal, setActiveModal] = useState<ActiveOperationalModal>(null);

  const todayStr = getLocalDateStr();
  const currentMonthStr = todayStr.slice(0, 7);

  const pulse = useMemo(
    () =>
      buildWorkshopPulseData({
        projects,
        timesheets,
        employees,
        materials,
        materialRequests,
        problemReports,
        inspections,
        orgSettings,
        locationFilter,
        todayStr,
        currentMonthStr,
      }),
    [
      projects,
      timesheets,
      employees,
      materials,
      materialRequests,
      problemReports,
      inspections,
      orgSettings,
      locationFilter,
      todayStr,
      currentMonthStr,
    ]
  );

  const todayTimesheets = useMemo(
    () => timesheets.filter((ts) => ts.date === todayStr),
    [timesheets, todayStr]
  );

  const formattedToday = useMemo(() => {
    const d = new Date(`${todayStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return todayStr;
    return d.toLocaleDateString('en-US', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [todayStr]);

  const filteredWorkOrders = useMemo(() => {
    const rows = pulse.workOrders.rows;
    if (woFilter === 'priority') {
      const flagged = rows.filter(
        (r) => r.risk.score >= 40 || r.isOverdue || r.isDueSoon || r.openProblemsCount > 0 || r.openPunchlistCount > 0
      );
      return (flagged.length > 0 ? flagged : rows).slice(0, 8);
    }
    if (woFilter === 'due_soon') {
      return rows.filter((r) => r.isOverdue || r.isDueSoon).slice(0, 8);
    }
    return rows.slice(0, 8);
  }, [pulse.workOrders.rows, woFilter]);

  const filteredActions = useMemo(() => {
    if (actionFilter === 'all') return pulse.actionQueue;
    return pulse.actionQueue.filter((item) => item.category === actionFilter);
  }, [pulse.actionQueue, actionFilter]);

  const maxStageQueue = useMemo(() => {
    const maxVal = Math.max(
      1,
      ...pulse.pipeline.stages.map((s) => s.activeQueueCount)
    );
    return maxVal;
  }, [pulse.pipeline.stages]);

  const matProcLabel =
    orgSettings?.terminology?.materialProcessingLabel || 'Material Processing';

  const handleActionClick = (item: PulseActionItem) => {
    switch (item.actionType) {
      case 'spotlight':
        if (item.projectId) openSpotlight(item.projectId);
        break;
      case 'quick-order':
        openQuickOrder({
          category: 'low_stock',
          items: item.materialId
            ? [{ materialId: item.materialId, qty: item.orderQty || 1 }]
            : undefined,
        });
        break;
      case 'navigate-inspections':
        setActiveTab('inspections');
        break;
      case 'navigate-shopfloor':
        setActiveTab('shopfloor');
        break;
      case 'navigate-materials':
        setActiveTab('materials');
        break;
      case 'navigate-matprocessing':
        setActiveTab('matprocessing');
        break;
      default:
        break;
    }
  };

  const reworkToneClass =
    pulse.rework.reworkSharePct > 10
      ? 'text-base-red'
      : pulse.rework.reworkSharePct > 5
        ? 'text-base-accent'
        : 'text-base-green';

  return (
    <div className="space-y-5 pb-10">
      {/* TOP CONTROL & QUICK ACTION STRIP */}
      <div className="bg-base-surface border border-base-border rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-base-muted font-mono tabular-nums">
            <Factory className="w-4 h-4 text-base-accent shrink-0" />
            <span className="font-semibold text-base-text">{formattedToday}</span>
            <span className="text-base-border2">·</span>
            <span>Live Workshop Status</span>
          </div>

          <div
            className="flex items-center bg-base-surface2 border border-base-border rounded-lg p-0.5"
            role="group"
            aria-label="Workshop Location Filter"
          >
            {(['all', 'workshop1', 'workshop2'] as const).map((loc) => {
              const label =
                loc === 'all' ? 'All Workshops' : loc === 'workshop1' ? 'Workshop 1' : 'Workshop 2';
              const active = locationFilter === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocationFilter(loc)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-base-surface text-base-text border border-base-border shadow-2xs'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {loc === 'all' && <MapPin className="w-3 h-3 text-base-accent" />}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={() => setActiveTab('timesheet')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-base-blue" />
            <span>Timesheet</span>
          </button>
          <button
            type="button"
            onClick={() =>
              openQuickOrder({
                category: pulse.qualityAndSupply.criticalMaterialCount > 0 ? 'low_stock' : 'all',
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-accent/35 bg-base-accent/10 hover:bg-base-accent hover:text-white text-xs font-condensed font-bold uppercase tracking-wider text-base-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Order Material</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchSubTab('cockpit')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-muted hover:text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>EVMS &amp; Costing</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ROW 1: 4 LIVE OPERATIONAL SCORECARDS (Consistent Today / Active Context) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Today's Crew */}
        <div
          onClick={() => setActiveModal('present')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveModal('present');
            }
          }}
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Today&apos;s Crew
            </span>
            <Users className="w-4 h-4 text-base-green shrink-0" />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums">
              {pulse.crew.activeCrewCount}
              <span className="text-sm font-semibold text-base-muted">
                /{pulse.crew.rosterCount}
              </span>
            </div>
            <span className="text-xs font-mono font-bold text-base-green tabular-nums">
              {pulse.crew.attendancePct}% active
            </span>
          </div>

          <div className="text-[11px] text-base-muted font-mono tabular-nums truncate">
            {pulse.crew.tradeBreakdown
              .slice(0, 3)
              .map((t) => `${t.trade} ${t.activeToday}/${t.rosterTotal}`)
              .join(' · ')}
          </div>

          <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px] text-base-muted tabular-nums">
            <span>{pulse.crew.unloggedCount} unlogged today</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveModal('absent');
              }}
              className={`font-semibold hover:underline cursor-pointer ${
                pulse.crew.absentCount + pulse.crew.leaveCount > 0
                  ? 'text-base-red'
                  : 'text-base-muted'
              }`}
            >
              {pulse.crew.absentCount + pulse.crew.leaveCount} absent/leave
            </button>
          </div>
        </div>

        {/* Card 2: Today's Man-Hours & Rework */}
        <div
          onClick={() => setActiveModal('man-hours')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveModal('man-hours');
            }
          }}
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Today&apos;s Man-Hours
            </span>
            <Clock className="w-4 h-4 text-base-blue shrink-0" />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums">
              {pulse.crew.todayTotalHours.toLocaleString('en-US')}
              <span className="text-sm font-semibold text-base-muted ml-1">Hrs</span>
            </div>
            <span className="text-xs font-mono text-base-muted tabular-nums">
              {pulse.crew.todayRegularHours}h reg · {pulse.crew.todayOvertimeHours}h OT
            </span>
          </div>

          <div className="text-[11px] text-base-muted font-mono tabular-nums">
            {pulse.crew.overtimeWorkersCount} crew &gt;8h OT today · {pulse.rework.todayReworkHours}h rework today
          </div>

          <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-base-muted">Month Repair / Rework</span>
            <span className={`font-mono font-bold ${reworkToneClass}`}>
              {pulse.rework.reworkSharePct}% ({pulse.rework.monthReworkHours}h)
            </span>
          </div>
        </div>

        {/* Card 3: Active Work Orders */}
        <div
          onClick={() =>
            pulse.workOrders.overdueCount > 0 || pulse.workOrders.overdueTasksCount > 0
              ? setActiveModal('overdue')
              : setActiveTab('projects')
          }
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (pulse.workOrders.overdueCount > 0 || pulse.workOrders.overdueTasksCount > 0) {
                setActiveModal('overdue');
              } else {
                setActiveTab('projects');
              }
            }
          }}
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Active Work Orders
            </span>
            <CalendarClock
              className={`w-4 h-4 shrink-0 ${
                pulse.workOrders.overdueCount > 0 ? 'text-base-red' : 'text-base-accent'
              }`}
            />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums">
              {pulse.workOrders.activeCount}
              <span className="text-sm font-semibold text-base-muted ml-1.5">Active</span>
            </div>
            <span className="text-xs font-mono font-bold text-base-text tabular-nums">
              {pulse.workOrders.avgProgressPct}% avg
            </span>
          </div>

          <div className="text-[11px] font-mono tabular-nums flex items-center gap-2">
            <span
              className={
                pulse.workOrders.overdueCount > 0
                  ? 'text-base-red font-bold'
                  : 'text-base-muted'
              }
            >
              {pulse.workOrders.overdueCount} overdue WO
            </span>
            <span className="text-base-border2">·</span>
            <span
              className={
                pulse.workOrders.dueSoonCount > 0
                  ? 'text-base-accent font-semibold'
                  : 'text-base-muted'
              }
            >
              {pulse.workOrders.dueSoonCount} due ≤7d
            </span>
          </div>

          <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px] text-base-muted tabular-nums">
            <span>{pulse.workOrders.overdueTasksCount} overdue task(s)</span>
            <span>{pulse.workOrders.completedThisMonthCount} done this mo</span>
          </div>
        </div>

        {/* Card 4: QC & Material Blockers */}
        <div
          onClick={() => setActiveModal('problem-center')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setActiveModal('problem-center');
            }
          }}
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              QC &amp; Supply Blockers
            </span>
            <Siren
              className={`w-4 h-4 shrink-0 ${
                pulse.totalActiveProblems > 0 ? 'text-base-red' : 'text-base-green'
              }`}
            />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div
              className={`font-mono font-black text-2xl tabular-nums ${
                pulse.totalActiveProblems > 0 ? 'text-base-red' : 'text-base-green'
              }`}
            >
              {pulse.totalActiveProblems}
              <span className="text-sm font-semibold text-base-muted ml-1.5">Issues</span>
            </div>
            <span className="text-xs font-mono text-base-muted tabular-nums">
              {pulse.qualityAndSupply.pendingInspectionsCount} RFI pending
            </span>
          </div>

          <div className="text-[11px] font-mono text-base-muted tabular-nums">
            {pulse.qualityAndSupply.punchlistInspections.length} punchlist ·{' '}
            {pulse.qualityAndSupply.openProblemReports.length} field reports
          </div>

          <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px] tabular-nums">
            <span
              className={
                pulse.qualityAndSupply.criticalMaterialCount > 0
                  ? 'text-base-red font-semibold'
                  : 'text-base-muted'
              }
            >
              {pulse.qualityAndSupply.outOfStockItems.length} OOS ·{' '}
              {pulse.qualityAndSupply.lowStockItems.length} low stock
            </span>
            <span className="text-base-muted">
              {pulse.qualityAndSupply.pendingMrCount} pending MR
            </span>
          </div>
        </div>
      </div>

      {/* ROW 2: 12-COLUMN CORE WORKSHOP OPERATIONS GRID */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT (7 cols): Priority Active Work Orders */}
        <section className="xl:col-span-7 bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                Active Work Orders Priority
              </h2>
              <p className="text-[11px] text-base-muted">
                All ongoing &amp; pending WOs ranked by schedule risk and deadline proximity
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center bg-base-surface border border-base-border rounded-lg p-0.5">
                {(
                  [
                    { id: 'priority', label: 'At Risk' },
                    { id: 'due_soon', label: 'Due ≤7d' },
                    { id: 'all', label: 'All Active' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setWoFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      woFilter === tab.id
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('projects')}
                className="inline-flex items-center gap-1 text-xs font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>All Projects</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {filteredWorkOrders.length === 0 ? (
            <div className="p-8 text-center text-xs text-base-muted">
              No active Work Orders match this filter.
            </div>
          ) : (
            <div className="divide-y divide-base-border">
              {filteredWorkOrders.map((row) => {
                const locLabel =
                  row.project.location === 'workshop1'
                    ? 'WS 1'
                    : row.project.location === 'workshop2'
                      ? 'WS 2'
                      : row.project.location || 'Workshop';

                let dueLabel = row.project.due || 'No due date';
                let dueClass = 'text-base-muted';
                if (row.isOverdue && row.daysDelta !== null) {
                  dueLabel = `Overdue ${Math.abs(row.daysDelta)}d`;
                  dueClass = 'text-base-red font-bold';
                } else if (row.isDueSoon && row.daysDelta !== null) {
                  dueLabel = row.daysDelta === 0 ? 'Due Today' : `Due ${row.daysDelta}d`;
                  dueClass = 'text-base-accent font-semibold';
                }

                const riskText =
                  row.risk.level === 'high'
                    ? `High Risk · ${row.risk.score}`
                    : row.risk.level === 'medium'
                      ? `Watch · ${row.risk.score}`
                      : 'On Track';
                const riskClass =
                  row.risk.level === 'high'
                    ? 'text-base-red'
                    : row.risk.level === 'medium'
                      ? 'text-base-accent'
                      : 'text-base-green';

                const progressColor =
                  row.isOverdue || row.risk.level === 'high'
                    ? 'bg-base-red'
                    : row.progressPct >= 85
                      ? 'bg-base-green'
                      : 'bg-base-accent';

                return (
                  <button
                    key={row.project.id}
                    type="button"
                    onClick={() => openSpotlight(row.project.id)}
                    className="w-full text-left px-4 py-3 hover:bg-base-surface2/60 transition-colors cursor-pointer flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-xs text-base-accent shrink-0">
                            {row.woCode}
                          </span>
                          <span className="text-base-border2">·</span>
                          <span className="font-semibold text-xs sm:text-sm text-base-text truncate">
                            {row.project.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-base-muted font-mono tabular-nums mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>{locLabel}</span>
                          <span>·</span>
                          <span className={dueClass}>{dueLabel}</span>
                          {row.activeCrewToday > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-base-green font-semibold">
                                {row.activeCrewToday} crew today
                              </span>
                            </>
                          )}
                          {(row.openProblemsCount > 0 || row.openPunchlistCount > 0) && (
                            <>
                              <span>·</span>
                              <span className="text-base-red">
                                {row.openProblemsCount + row.openPunchlistCount} open QC/issue
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-[11px] font-condensed font-bold uppercase tracking-wider ${riskClass}`}>
                          {riskText}
                        </div>
                        <div className="text-[11px] font-mono text-base-muted tabular-nums">
                          {row.usedHours}h{row.budgetHours > 0 ? ` / ${row.budgetHours}h` : ' logged'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-1.5 rounded-full bg-base-surface3 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${progressColor}`}
                          style={{ width: `${Math.min(100, Math.max(0, row.progressPct))}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono font-bold text-base-text tabular-nums w-24 text-right shrink-0">
                        {row.progressPct}% ({row.tasksDone}/{row.tasksTotal})
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {pulse.workOrders.rows.length > filteredWorkOrders.length && (
            <div className="px-4 py-2 border-t border-base-border bg-base-surface2/50 flex items-center justify-between text-[11px] text-base-muted">
              <span>
                Showing {filteredWorkOrders.length} of {pulse.workOrders.rows.length} active Work Orders
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('projects')}
                className="font-semibold text-base-accent hover:underline cursor-pointer"
              >
                View full portfolio
              </button>
            </div>
          )}
        </section>

        {/* RIGHT (5 cols): Pipeline Bottlenecks & Quality / Trade Watch */}
        <div className="xl:col-span-5 space-y-4">
          {/* Panel A: Material Processing Pipeline */}
          <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-base-accent shrink-0" />
                <div>
                  <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                    {matProcLabel} Queue
                  </h2>
                  <p className="text-[11px] text-base-muted font-mono tabular-nums">
                    {pulse.pipeline.totalActiveBatches} active batch · {pulse.pipeline.inProgressBatches} in progress
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('matprocessing')}
                className="inline-flex items-center gap-1 text-xs font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Pipeline</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {pulse.pipeline.stages.length === 0 ? (
                <div className="text-xs text-base-muted py-4 text-center">
                  No active material processing stages configured.
                </div>
              ) : (
                pulse.pipeline.stages.map((st) => {
                  const pctWidth = Math.round((st.activeQueueCount / maxStageQueue) * 100);
                  return (
                    <div key={st.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-base-text">{st.label}</span>
                        <span className="font-mono text-[11px] text-base-muted tabular-nums">
                          {st.inProgressCount} active · {st.pendingCount} queued
                          {st.stalledCount > 0 && (
                            <span className="text-base-red font-bold ml-1.5">
                              ({st.stalledCount} stalled)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-base-surface3 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${st.activeQueueCount > 0 ? Math.max(8, pctWidth) : 0}%`,
                            backgroundColor: st.stalledCount > 0 ? 'var(--danger)' : st.color || 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}

              {pulse.pipeline.stalledOver7dCount > 0 && (
                <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px]">
                  <span className="text-base-red font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {pulse.pipeline.stalledOver7dCount} batch(es) stalled &gt; 7 days
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('matprocessing')}
                    className="font-semibold text-base-accent hover:underline cursor-pointer"
                  >
                    Inspect
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Panel B: QC & Fabrication Work Mix */}
          <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-base-green shrink-0" />
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  QC Gate &amp; Job Category Mix
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('inspections')}
                className="inline-flex items-center gap-1 text-xs font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open QC</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-3.5">
              {/* RFI Gate Numbers */}
              <div className="grid grid-cols-3 gap-2 text-center border border-base-border rounded-lg bg-base-surface2/50 py-2.5 px-2">
                <div>
                  <div className="font-mono font-black text-base text-base-accent tabular-nums">
                    {pulse.qualityAndSupply.requestedInspectionsCount}
                  </div>
                  <div className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Requested RFI
                  </div>
                </div>
                <div className="border-x border-base-border">
                  <div
                    className={`font-mono font-black text-base tabular-nums ${
                      pulse.qualityAndSupply.punchlistInspections.length > 0
                        ? 'text-base-red'
                        : 'text-base-text'
                    }`}
                  >
                    {pulse.qualityAndSupply.punchlistInspections.length}
                  </div>
                  <div className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Punchlist
                  </div>
                </div>
                <div>
                  <div className="font-mono font-black text-base text-base-green tabular-nums">
                    {pulse.qualityAndSupply.approvedThisMonthCount}
                  </div>
                  <div className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Passed (Mo)
                  </div>
                </div>
              </div>

              {/* Monthly Job Categories */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                  <span className="inline-flex items-center gap-1">
                    <Hammer className="w-3 h-3" /> This Month Job Categories
                  </span>
                  <span className="font-mono tabular-nums">
                    {pulse.rework.monthTotalHours.toLocaleString('en-US')}h total
                  </span>
                </div>

                {pulse.rework.topCategories.length === 0 ? (
                  <p className="text-xs text-base-muted py-2">
                    No timesheet hours logged this month yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {pulse.rework.topCategories.map((cat) => {
                      const isRework =
                        cat.category.toLowerCase().includes('repair') ||
                        cat.category.toLowerCase().includes('rework');
                      return (
                        <div key={cat.category} className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`truncate ${
                              isRework ? 'text-base-red font-semibold' : 'text-base-text'
                            }`}
                          >
                            {cat.category}
                          </span>
                          <span className="font-mono text-[11px] text-base-muted tabular-nums shrink-0">
                            <strong className={isRework ? 'text-base-red' : 'text-base-text'}>
                              {cat.hours}h
                            </strong>{' '}
                            ({cat.sharePct}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ROW 3: ACTIONABLE ATTENTION QUEUE */}
      <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-base-accent shrink-0" />
            <div>
              <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                Action Center ({filteredActions.length})
              </h2>
              <p className="text-[11px] text-base-muted">
                Direct blockers requiring supervisor, QC, or warehouse follow-up
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-base-surface border border-base-border rounded-lg p-0.5">
              {(
                [
                  { id: 'all', label: `All (${pulse.actionQueue.length})` },
                  { id: 'schedule', label: 'Schedule' },
                  { id: 'materials', label: 'Materials' },
                  { id: 'quality', label: 'QC & Issues' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActionFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    actionFilter === tab.id
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setActiveModal('problem-center')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-base-border bg-base-surface hover:bg-base-surface3 text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text cursor-pointer whitespace-nowrap shrink-0"
            >
              <Package className="w-3.5 h-3.5 text-base-accent" />
              <span>Full Issue Center</span>
            </button>
          </div>
        </div>

        {filteredActions.length === 0 ? (
          <div className="py-8 px-4 text-center flex flex-col items-center gap-1.5">
            <CheckCircle2 className="w-6 h-6 text-base-green" />
            <div className="text-xs font-semibold text-base-text">All clear in this queue</div>
            <p className="text-[11px] text-base-muted">
              No overdue WOs, open QC punchlists, stockouts, or pending issues detected.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-base-border">
            {filteredActions.slice(0, 8).map((item) => {
              const sevColor =
                item.severity === 'critical'
                  ? 'text-base-red'
                  : item.severity === 'high'
                    ? 'text-base-accent'
                    : 'text-base-muted2';
              return (
                <div
                  key={item.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-base-surface2/50 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-condensed font-extrabold uppercase tracking-wider shrink-0 ${sevColor}`}
                      >
                        {item.badgeText}
                      </span>
                      <span className="text-base-border2">·</span>
                      <span className="text-xs font-semibold text-base-text truncate">
                        {item.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-base-muted font-mono truncate mt-0.5">
                      {item.meta}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleActionClick(item)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-base-border bg-base-surface2 hover:border-base-accent hover:text-base-accent text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* OPERATIONAL DETAIL MODALS */}
      <EvmsOperationalModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        todayStr={todayStr}
        employees={employees}
        presentPersonnelToday={pulse.crew.presentRepresentativeEntries}
        absentPersonnelToday={pulse.crew.absentRepresentativeEntries}
        scopedTimesheets={todayTimesheets}
        overdueProjectsList={pulse.workOrders.overdueProjectsList}
        overdueTasksList={pulse.workOrders.overdueTasksList}
        outOfStockItems={pulse.qualityAndSupply.outOfStockItems}
        lowStockItems={pulse.qualityAndSupply.lowStockItems}
        openProblemReports={pulse.qualityAndSupply.openProblemReports}
        punchlistInspections={pulse.qualityAndSupply.punchlistInspections}
        overdueProcList={pulse.pipeline.overdueProcList}
        totalActiveProblems={pulse.totalActiveProblems}
        openSpotlight={openSpotlight}
        onNavigate={setActiveTab}
      />
    </div>
  );
}
