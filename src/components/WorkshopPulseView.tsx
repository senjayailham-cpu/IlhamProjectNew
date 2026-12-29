import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Factory,
  Hammer,
  Layers,
  MapPin,
  Package,
  ShieldAlert,
  ShoppingCart,
  Siren,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
  PulseStatusAlert,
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

interface TrendTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    dataKey?: string;
    value?: number;
    payload?: {
      totalHours?: number;
      reworkHours?: number;
      activeCrew?: number;
    };
  }>;
}

function WorkshopTrendTooltip({ active, label, payload }: TrendTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const reg = Number(payload.find((p) => p.dataKey === 'regularHours')?.value || 0);
  const ot = Number(payload.find((p) => p.dataKey === 'overtimeHours')?.value || 0);
  const crew = Number(payload[0]?.payload?.activeCrew || 0);
  const total = Number(payload[0]?.payload?.totalHours || reg + ot);
  const rework = Number(payload[0]?.payload?.reworkHours || 0);

  return (
    <div className="bg-base-surface border border-base-border rounded-xl shadow-elevated px-3 py-2.5 text-xs min-w-[164px]">
      <div className="font-condensed font-bold uppercase tracking-wider text-base-text pb-1.5 border-b border-base-border/70">
        {label}
      </div>
      <div className="pt-1.5 space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-base-muted">Total Hours</span>
          <span className="font-bold text-base-text">{total}h</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-base-info">Regular</span>
          <span className="text-base-text">{reg}h</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-base-accent">Overtime</span>
          <span className="text-base-text">{ot}h</span>
        </div>
        {rework > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-base-danger">Rework</span>
            <span className="text-base-danger font-semibold">{rework}h</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-base-border/60">
          <span className="text-base-ok">Active Crew</span>
          <span className="font-bold text-base-text">{crew}</span>
        </div>
      </div>
    </div>
  );
}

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
        (r) =>
          r.risk.score >= 40 ||
          r.isOverdue ||
          r.isDueSoon ||
          r.openProblemsCount > 0 ||
          r.openPunchlistCount > 0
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

  const maxStageQueue = useMemo(
    () => Math.max(1, ...pulse.pipeline.stages.map((s) => s.activeQueueCount)),
    [pulse.pipeline.stages]
  );

  const trendTotals = useMemo(() => {
    const totalHours = Math.round(
      pulse.dailyTrend7d.reduce((sum, d) => sum + d.totalHours, 0) * 10
    ) / 10;
    const overtimeHours = Math.round(
      pulse.dailyTrend7d.reduce((sum, d) => sum + d.overtimeHours, 0) * 10
    ) / 10;
    const avgCrew =
      pulse.dailyTrend7d.length > 0
        ? Math.round(
            pulse.dailyTrend7d.reduce((sum, d) => sum + d.activeCrew, 0) /
              pulse.dailyTrend7d.length
          )
        : 0;
    return { totalHours, overtimeHours, avgCrew };
  }, [pulse.dailyTrend7d]);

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

  const handleStatusAlertClick = (alert: PulseStatusAlert) => {
    switch (alert.actionType) {
      case 'modal-overdue':
        setActiveModal('overdue');
        break;
      case 'modal-problems':
        setActiveModal('problem-center');
        break;
      case 'modal-present':
        setActiveModal('present');
        break;
      case 'navigate-materials':
        setActiveTab('materials');
        break;
      case 'navigate-inspections':
        setActiveTab('inspections');
        break;
      case 'navigate-matprocessing':
        setActiveTab('matprocessing');
        break;
      default:
        break;
    }
  };

  // Segmented meter math for top 4 KPI cards
  const rosterTotalSafe = Math.max(1, pulse.crew.rosterCount);
  const crewActivePctBar = Math.round((pulse.crew.activeCrewCount / rosterTotalSafe) * 100);
  const crewAbsentPctBar = Math.round(
    ((pulse.crew.absentCount + pulse.crew.leaveCount) / rosterTotalSafe) * 100
  );

  const todayHoursSafe = Math.max(1, pulse.crew.todayTotalHours);
  const regHoursPctBar =
    pulse.crew.todayTotalHours > 0
      ? Math.round((pulse.crew.todayRegularHours / todayHoursSafe) * 100)
      : 0;
  const otHoursPctBar =
    pulse.crew.todayTotalHours > 0 ? Math.max(0, 100 - regHoursPctBar) : 0;

  const blockerCriticalCount =
    pulse.qualityAndSupply.outOfStockItems.length +
    pulse.workOrders.overdueCount +
    pulse.qualityAndSupply.punchlistInspections.length;
  const blockerHighCount = pulse.qualityAndSupply.openProblemReports.length;
  const blockerLowCount =
    pulse.qualityAndSupply.lowStockItems.length + pulse.pipeline.stalledOver7dCount;
  const blockerTotalSafe = Math.max(1, blockerCriticalCount + blockerHighCount + blockerLowCount);

  const reworkToneClass =
    pulse.rework.reworkSharePct > 10
      ? 'text-base-danger'
      : pulse.rework.reworkSharePct > 5
        ? 'text-base-warn'
        : 'text-base-ok';

  const criticalAlertsCount = pulse.statusAlerts.filter((a) => a.severity === 'critical').length;

  return (
    <div className="space-y-4 pb-10">
      {/* TOP CONTROL & QUICK ACTION STRIP (Mobile Scroll Safe) */}
      <div className="bg-base-surface border border-base-border rounded-xl px-3 sm:px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 text-xs text-base-muted font-mono tabular-nums whitespace-nowrap shrink-0">
            <Factory className="w-4 h-4 text-base-accent shrink-0" />
            <span className="font-semibold text-base-text">{formattedToday}</span>
            <span className="hidden sm:inline text-base-border2">·</span>
            <span className="hidden sm:inline">Live Workshop Pulse</span>
          </div>

          <div
            className="flex items-center flex-nowrap overflow-x-auto scrollbar-none bg-base-surface2 border border-base-border rounded-lg p-0.5 max-w-full"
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
                      ? 'bg-base-surface text-base-text border border-base-border'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {loc === 'all' && <MapPin className="w-3 h-3 text-base-accent shrink-0" />}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center flex-nowrap overflow-x-auto scrollbar-none gap-2 lg:ml-auto">
          <button
            type="button"
            onClick={() => setActiveTab('timesheet')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-base-info shrink-0" />
            <span>Timesheet</span>
          </button>
          <button
            type="button"
            onClick={() =>
              openQuickOrder({
                category: pulse.qualityAndSupply.criticalMaterialCount > 0 ? 'low_stock' : 'all',
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-accent/35 bg-base-accent-dim hover:bg-base-accent hover:text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider text-base-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
            <span>Order Material</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchSubTab('cockpit')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-muted hover:text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>EVMS &amp; Costing</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* LIVE STATUS ALERT STRIP */}
      {pulse.statusAlerts.length > 0 ? (
        <section
          aria-label="Active Workshop Alerts"
          className={`rounded-xl border px-3.5 py-2.5 flex flex-col gap-2 ${
            criticalAlertsCount > 0
              ? 'bg-base-danger-dim/55 border-base-danger/30'
              : 'bg-base-warn-dim/55 border-base-warn/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-base-text">
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  criticalAlertsCount > 0 ? 'text-base-danger' : 'text-base-warn'
                }`}
              />
              <span>
                {criticalAlertsCount > 0
                  ? `${criticalAlertsCount} Critical · ${pulse.statusAlerts.length} Active Alert${pulse.statusAlerts.length !== 1 ? 's' : ''}`
                  : `${pulse.statusAlerts.length} Workshop Warning${pulse.statusAlerts.length !== 1 ? 's' : ''}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('problem-center')}
              className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Issue Center →
            </button>
          </div>

          <div className="flex items-center flex-nowrap overflow-x-auto scrollbar-none gap-2 pb-0.5">
            {pulse.statusAlerts.map((alert) => {
              const isCrit = alert.severity === 'critical';
              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => handleStatusAlertClick(alert)}
                  className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-base-surface border transition-colors text-left whitespace-nowrap shrink-0 cursor-pointer ${
                    isCrit
                      ? 'border-base-danger/35 hover:border-base-danger'
                      : 'border-base-warn/35 hover:border-base-warn'
                  }`}
                >
                  <span
                    className={`text-xs font-mono font-bold tabular-nums ${
                      isCrit ? 'text-base-danger' : 'text-base-warn'
                    }`}
                  >
                    {alert.label}
                  </span>
                  <span className="hidden sm:inline text-[11px] text-base-muted">
                    {alert.detail}
                  </span>
                  <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-text underline underline-offset-2">
                    {alert.actionLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="rounded-xl border border-base-ok/25 bg-base-ok-dim/45 px-3.5 py-2 flex items-center gap-2 text-xs font-semibold text-base-text">
          <CheckCircle2 className="w-4 h-4 text-base-ok shrink-0" />
          <span>Workshop status nominal — no critical stockouts, overdue WOs, or QC punchlists active.</span>
        </div>
      )}

      {/* ROW 1: 4 LIVE OPERATIONAL SCORECARDS WITH VISUAL METERS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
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
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Today&apos;s Crew
            </span>
            <Users className="w-4 h-4 text-base-ok shrink-0" />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums leading-none">
              {pulse.crew.activeCrewCount}
              <span className="text-sm font-semibold text-base-muted">
                /{pulse.crew.rosterCount}
              </span>
            </div>
            <span className="text-xs font-mono font-bold text-base-ok tabular-nums">
              {pulse.crew.attendancePct}% active
            </span>
          </div>

          {/* Segmented Attendance Meter */}
          <div
            className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden flex"
            role="img"
            aria-label={`Attendance meter: ${pulse.crew.activeCrewCount} active, ${pulse.crew.absentCount + pulse.crew.leaveCount} absent or leave, ${pulse.crew.unloggedCount} unlogged`}
          >
            <div
              className="h-full bg-base-ok transition-all duration-300"
              style={{ width: `${Math.min(100, crewActivePctBar)}%` }}
            />
            <div
              className="h-full bg-base-danger transition-all duration-300"
              style={{ width: `${Math.min(Math.max(0, 100 - crewActivePctBar), crewAbsentPctBar)}%` }}
            />
          </div>

          <div className="pt-1.5 border-t border-base-border/70 flex items-center justify-between text-[11px] text-base-muted tabular-nums">
            <span>{pulse.crew.unloggedCount} unlogged</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveModal('absent');
              }}
              className={`font-semibold hover:underline cursor-pointer ${
                pulse.crew.absentCount + pulse.crew.leaveCount > 0
                  ? 'text-base-danger'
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
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Today&apos;s Man-Hours
            </span>
            <Clock className="w-4 h-4 text-base-info shrink-0" />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums leading-none">
              {pulse.crew.todayTotalHours.toLocaleString('en-US')}
              <span className="text-sm font-semibold text-base-muted ml-1">h</span>
            </div>
            <span className="text-[11px] font-mono text-base-muted tabular-nums whitespace-nowrap">
              {pulse.crew.todayRegularHours}h reg · {pulse.crew.todayOvertimeHours}h OT
            </span>
          </div>

          {/* Regular vs Overtime Split Meter */}
          <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden flex">
            <div
              className="h-full bg-base-info transition-all duration-300"
              style={{ width: `${regHoursPctBar}%` }}
            />
            <div
              className="h-full bg-base-accent transition-all duration-300"
              style={{ width: `${otHoursPctBar}%` }}
            />
          </div>

          <div className="pt-1.5 border-t border-base-border/70 flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-base-muted">{pulse.crew.overtimeWorkersCount} crew &gt;8h OT</span>
            <span className={`font-mono font-bold ${reworkToneClass}`}>
              Rework {pulse.rework.reworkSharePct}%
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
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              Active Work Orders
            </span>
            <CalendarClock
              className={`w-4 h-4 shrink-0 ${
                pulse.workOrders.overdueCount > 0 ? 'text-base-danger' : 'text-base-accent'
              }`}
            />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="font-mono font-black text-2xl text-base-text tabular-nums leading-none">
              {pulse.workOrders.activeCount}
              <span className="text-sm font-semibold text-base-muted ml-1.5">Active</span>
            </div>
            <span className="text-xs font-mono font-bold text-base-text tabular-nums">
              {pulse.workOrders.avgProgressPct}% avg
            </span>
          </div>

          {/* Average Portfolio Completion Meter */}
          <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                pulse.workOrders.overdueCount > 0 ? 'bg-base-warn' : 'bg-base-accent'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, pulse.workOrders.avgProgressPct))}%` }}
            />
          </div>

          <div className="pt-1.5 border-t border-base-border/70 flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span
              className={
                pulse.workOrders.overdueCount > 0
                  ? 'text-base-danger font-bold'
                  : 'text-base-muted'
              }
            >
              {pulse.workOrders.overdueCount} overdue WO
            </span>
            <span
              className={
                pulse.workOrders.dueSoonCount > 0
                  ? 'text-base-warn font-semibold'
                  : 'text-base-muted'
              }
            >
              {pulse.workOrders.dueSoonCount} due ≤7d
            </span>
          </div>
        </div>

        {/* Card 4: QC & Supply Blockers */}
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
          className="bg-base-surface border border-base-border hover:border-base-border2 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-condensed font-extrabold text-xs uppercase tracking-wider text-base-muted">
              QC &amp; Supply Blockers
            </span>
            <Siren
              className={`w-4 h-4 shrink-0 ${
                pulse.totalActiveProblems > 0 ? 'text-base-danger' : 'text-base-ok'
              }`}
            />
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div
              className={`font-mono font-black text-2xl tabular-nums leading-none ${
                pulse.totalActiveProblems > 0 ? 'text-base-danger' : 'text-base-ok'
              }`}
            >
              {pulse.totalActiveProblems}
              <span className="text-sm font-semibold text-base-muted ml-1.5">Issues</span>
            </div>
            <span className="text-[11px] font-mono text-base-muted tabular-nums">
              {pulse.qualityAndSupply.pendingInspectionsCount} RFI wait
            </span>
          </div>

          {/* Severity Breakdown Meter */}
          <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden flex">
            {pulse.totalActiveProblems > 0 ? (
              <>
                <div
                  className="h-full bg-base-danger transition-all duration-300"
                  style={{ width: `${Math.round((blockerCriticalCount / blockerTotalSafe) * 100)}%` }}
                />
                <div
                  className="h-full bg-base-warn transition-all duration-300"
                  style={{ width: `${Math.round((blockerHighCount / blockerTotalSafe) * 100)}%` }}
                />
                <div
                  className="h-full bg-base-accent/70 transition-all duration-300"
                  style={{ width: `${Math.round((blockerLowCount / blockerTotalSafe) * 100)}%` }}
                />
              </>
            ) : (
              <div className="h-full w-full bg-base-ok/60" />
            )}
          </div>

          <div className="pt-1.5 border-t border-base-border/70 flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span
              className={
                pulse.qualityAndSupply.criticalMaterialCount > 0
                  ? 'text-base-danger font-semibold'
                  : 'text-base-muted'
              }
            >
              {pulse.qualityAndSupply.outOfStockItems.length} OOS ·{' '}
              {pulse.qualityAndSupply.lowStockItems.length} low
            </span>
            <span className="text-base-muted">
              {pulse.qualityAndSupply.pendingMrCount} MR pending
            </span>
          </div>
        </div>
      </div>

      {/* ROW 2: 7-DAY HOURS & CREW TREND CHART + TRADE READINESS METERS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* 7-Day Composed Chart */}
        <section className="xl:col-span-7 bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-base-accent shrink-0" />
              <div>
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  7-Day Hours &amp; Crew Output
                </h2>
                <p className="text-[11px] text-base-muted font-mono tabular-nums">
                  {trendTotals.totalHours.toLocaleString('en-US')}h total ·{' '}
                  {trendTotals.overtimeHours.toLocaleString('en-US')}h OT · avg {trendTotals.avgCrew} crew/day
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-medium text-base-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-base-info" aria-hidden="true" />
                Regular
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-base-accent" aria-hidden="true" />
                OT
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-base-ok" aria-hidden="true" />
                Crew
              </span>
            </div>
          </div>

          <div className="p-3 sm:p-4 flex-1 min-h-[220px]">
            <div className="w-full h-[210px] sm:h-[225px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={pulse.dailyTrend7d}
                  margin={{ top: 8, right: 6, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                    axisLine={{ stroke: 'var(--border)' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="hrs"
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="crew"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Tooltip
                    content={<WorkshopTrendTooltip />}
                    cursor={{ fill: 'var(--surface2)', opacity: 0.65 }}
                  />
                  <Bar
                    yAxisId="hrs"
                    dataKey="regularHours"
                    stackId="hrs"
                    fill="var(--info)"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    yAxisId="hrs"
                    dataKey="overtimeHours"
                    stackId="hrs"
                    fill="var(--accent)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                  <Line
                    yAxisId="crew"
                    type="monotone"
                    dataKey="activeCrew"
                    stroke="var(--ok)"
                    strokeWidth={2}
                    dot={{ r: 3, fill: 'var(--ok)', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>

        {/* Trade Crew Readiness Meters */}
        <section className="xl:col-span-5 bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-base-ok shrink-0" />
              <div>
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  Trade Readiness Today
                </h2>
                <p className="text-[11px] text-base-muted font-mono tabular-nums">
                  Active crew logged vs total roster
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('present')}
              className="inline-flex items-center gap-1 text-xs font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Roster</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 flex-1 flex flex-col justify-center space-y-3.5">
            {pulse.crew.tradeBreakdown.length === 0 ? (
              <div className="text-xs text-base-muted text-center py-6">
                No active crew roster records found for this filter.
              </div>
            ) : (
              pulse.crew.tradeBreakdown.map((t) => {
                const pct =
                  t.rosterTotal > 0 ? Math.round((t.activeToday / t.rosterTotal) * 100) : 0;
                const barClass =
                  pct >= 75 ? 'bg-base-ok' : pct >= 40 ? 'bg-base-warn' : 'bg-base-danger';
                return (
                  <div key={t.trade} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-base-text">{t.trade}</span>
                      <span className="font-mono tabular-nums text-[11px] text-base-muted">
                        <strong className="text-base-text">
                          {t.activeToday}/{t.rosterTotal}
                        </strong>{' '}
                        ({pct}%) · {t.todayHours}h
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                        style={{ width: `${t.activeToday > 0 ? Math.max(4, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}

            <div className="pt-2.5 mt-1 border-t border-base-border/70 flex items-center justify-between text-[11px] font-mono tabular-nums text-base-muted">
              <span>Month Repair / Rework Share</span>
              <span className={`font-bold ${reworkToneClass}`}>
                {pulse.rework.reworkSharePct}% ({pulse.rework.monthReworkHours}h /{' '}
                {pulse.rework.monthTotalHours}h)
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* ROW 3: 12-COLUMN CORE WORKSHOP OPERATIONS GRID */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT (7 cols): Priority Active Work Orders */}
        <section className="xl:col-span-7 bg-base-surface border border-base-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div>
              <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                Active Work Orders Priority
              </h2>
              <p className="text-[11px] text-base-muted">
                Ranked by schedule risk and deadline proximity
              </p>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              <div className="flex items-center flex-nowrap overflow-x-auto scrollbar-none bg-base-surface border border-base-border rounded-lg p-0.5">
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
                <span>All</span>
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
                  dueClass = 'text-base-danger font-bold';
                } else if (row.isDueSoon && row.daysDelta !== null) {
                  dueLabel = row.daysDelta === 0 ? 'Due Today' : `Due ${row.daysDelta}d`;
                  dueClass = 'text-base-warn font-semibold';
                }

                const riskText =
                  row.risk.level === 'high'
                    ? `High Risk · ${row.risk.score}`
                    : row.risk.level === 'medium'
                      ? `Watch · ${row.risk.score}`
                      : 'On Track';
                const riskClass =
                  row.risk.level === 'high'
                    ? 'text-base-danger'
                    : row.risk.level === 'medium'
                      ? 'text-base-warn'
                      : 'text-base-ok';

                const progressColor =
                  row.isOverdue || row.risk.level === 'high'
                    ? 'bg-base-danger'
                    : row.progressPct >= 85
                      ? 'bg-base-ok'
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
                              <span className="text-base-ok font-semibold">
                                {row.activeCrewToday} crew today
                              </span>
                            </>
                          )}
                          {(row.openProblemsCount > 0 || row.openPunchlistCount > 0) && (
                            <>
                              <span>·</span>
                              <span className="text-base-danger">
                                {row.openProblemsCount + row.openPunchlistCount} open QC/issue
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-[11px] font-condensed font-bold uppercase tracking-wider ${riskClass}`}
                        >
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

        {/* RIGHT (5 cols): Pipeline Bottlenecks & Quality / Category Bars */}
        <div className="xl:col-span-5 space-y-4">
          {/* Panel A: Material Processing Pipeline */}
          <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-4 h-4 text-base-accent shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text truncate">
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
                            <span className="text-base-danger font-bold ml-1.5">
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
                            backgroundColor:
                              st.stalledCount > 0 ? 'var(--danger)' : st.color || 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}

              {pulse.pipeline.stalledOver7dCount > 0 && (
                <div className="pt-2 border-t border-base-border/70 flex items-center justify-between text-[11px]">
                  <span className="text-base-danger font-semibold flex items-center gap-1.5">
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

          {/* Panel B: QC & Fabrication Work Mix with Proportional Bars */}
          <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-base-ok shrink-0" />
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
                        ? 'text-base-danger'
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
                  <div className="font-mono font-black text-base text-base-ok tabular-nums">
                    {pulse.qualityAndSupply.approvedThisMonthCount}
                  </div>
                  <div className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                    Passed (Mo)
                  </div>
                </div>
              </div>

              {/* Monthly Job Categories with Visual Fill Bars */}
              <div className="space-y-2.5">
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
                  <div className="space-y-2">
                    {pulse.rework.topCategories.map((cat) => {
                      const isRework =
                        cat.category.toLowerCase().includes('repair') ||
                        cat.category.toLowerCase().includes('rework');
                      return (
                        <div key={cat.category} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span
                              className={`truncate ${
                                isRework ? 'text-base-danger font-semibold' : 'text-base-text'
                              }`}
                            >
                              {cat.category}
                            </span>
                            <span className="font-mono text-[11px] text-base-muted tabular-nums shrink-0">
                              <strong className={isRework ? 'text-base-danger' : 'text-base-text'}>
                                {cat.hours}h
                              </strong>{' '}
                              ({cat.sharePct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-base-surface3 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isRework ? 'bg-base-danger' : 'bg-base-accent/75'
                              }`}
                              style={{ width: `${Math.max(4, Math.min(100, cat.sharePct))}%` }}
                            />
                          </div>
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

      {/* ROW 4: ACTIONABLE ATTENTION QUEUE */}
      <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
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

          <div className="flex items-center flex-nowrap overflow-x-auto scrollbar-none gap-2">
            <div className="flex items-center flex-nowrap bg-base-surface border border-base-border rounded-lg p-0.5 shrink-0">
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
              <Package className="w-3.5 h-3.5 text-base-accent shrink-0" />
              <span>Full Issue Center</span>
            </button>
          </div>
        </div>

        {filteredActions.length === 0 ? (
          <div className="py-8 px-4 text-center flex flex-col items-center gap-1.5">
            <CheckCircle2 className="w-6 h-6 text-base-ok" />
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
                  ? 'text-base-danger'
                  : item.severity === 'high'
                    ? 'text-base-warn'
                    : 'text-base-muted2';
              return (
                <div
                  key={item.id}
                  className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 hover:bg-base-surface2/50 transition-colors"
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
