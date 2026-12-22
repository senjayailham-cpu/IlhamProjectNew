import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ClipboardList,
  Copy,
  Flame,
  LayoutGrid,
  MapPin,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Printer,
  RotateCcw,
  Users,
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
  WireLog,
} from '../types';
import { useAppStore } from '../store';
import { formatCurrency } from '../utils/costEngine';
import { getLocalDateStr } from '../utils/pureHelpers';
import {
  buildWorkshopPulseData,
  WorkshopLocationFilter,
} from '../utils/workshopPulseUtils';
import {
  buildBayBoardData,
  buildReworkAndWireSnapshot,
  formatWhatsAppDigest,
  getSuggestedBayOptions,
} from '../utils/briefingUtils';

interface BriefingCenterViewProps {
  projects: Project[];
  timesheets: TimesheetEntry[];
  wireLogs: WireLog[];
  employees: Employee[];
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  problemReports: ProblemReport[];
  inspections: InspectionRequest[];
  orgSettings?: OrgSettings;
  openSpotlight: (id: string) => void;
  onUpdateProject?: (updated: Project) => void;
  onNavigate?: (tab: string) => void;
}

type BriefingSubTab = 'digest' | 'bays' | 'rework';

export default function BriefingCenterView({
  projects,
  timesheets,
  wireLogs,
  employees,
  materials,
  materialRequests,
  problemReports,
  inspections,
  orgSettings,
  openSpotlight,
  onUpdateProject,
  onNavigate,
}: BriefingCenterViewProps) {
  const currency = useAppStore((s) => s.currency);
  const exchangeRates = useAppStore((s) => s.exchangeRates);

  const [subTab, setSubTab] = useState<BriefingSubTab>('digest');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateStr());
  const [locationFilter, setLocationFilter] = useState<WorkshopLocationFilter>('all');
  const [reworkScope, setReworkScope] = useState<'month' | 'all'>('month');
  const [tvMode, setTvMode] = useState(false);

  // WhatsApp Digest section toggles
  const [includeCrew, setIncludeCrew] = useState(true);
  const [includeBays, setIncludeBays] = useState(true);
  const [includePriorityWos, setIncludePriorityWos] = useState(true);
  const [includeReworkWire, setIncludeReworkWire] = useState(true);
  const [includeBlockers, setIncludeBlockers] = useState(true);
  const [customDraft, setCustomDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Custom bay input state
  const [customBayProjId, setCustomBayProjId] = useState<string | null>(null);
  const [customBayText, setCustomBayText] = useState('');

  const selectedMonthStr = selectedDate.slice(0, 7);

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
        todayStr: selectedDate,
        currentMonthStr: selectedMonthStr,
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
      selectedDate,
      selectedMonthStr,
    ]
  );

  const dateTimesheets = useMemo(
    () => timesheets.filter((ts) => ts.date === selectedDate),
    [timesheets, selectedDate]
  );

  const bayGroups = useMemo(
    () => buildBayBoardData(pulse, employees, dateTimesheets),
    [pulse, employees, dateTimesheets]
  );

  const bayOptions = useMemo(() => getSuggestedBayOptions(projects), [projects]);

  const reworkSnapshot = useMemo(
    () =>
      buildReworkAndWireSnapshot({
        projects,
        timesheets,
        wireLogs,
        employees,
        monthStr: reworkScope === 'month' ? selectedMonthStr : null,
        locationFilter,
      }),
    [projects, timesheets, wireLogs, employees, reworkScope, selectedMonthStr, locationFilter]
  );

  const generatedDigest = useMemo(
    () =>
      formatWhatsAppDigest(pulse, bayGroups, reworkSnapshot, {
        includeCrew,
        includeBays,
        includePriorityWos,
        includeReworkWire,
        includeBlockers,
        companyName: orgSettings?.companyName || 'Workshop',
      }),
    [
      pulse,
      bayGroups,
      reworkSnapshot,
      includeCrew,
      includeBays,
      includePriorityWos,
      includeReworkWire,
      includeBlockers,
      orgSettings?.companyName,
    ]
  );

  const digestText = customDraft !== null ? customDraft : generatedDigest;

  const handleCopyDigest = async () => {
    try {
      await navigator.clipboard.writeText(digestText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = digestText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleAssignBay = (project: Project, nextBay: string) => {
    if (!onUpdateProject) return;
    if (nextBay === '__custom__') {
      setCustomBayProjId(project.id);
      setCustomBayText(project.bay || '');
      return;
    }
    const clean = nextBay.trim();
    onUpdateProject({
      ...project,
      bay: clean || undefined,
    });
  };

  const handleSaveCustomBay = (project: Project) => {
    if (!onUpdateProject) return;
    onUpdateProject({
      ...project,
      bay: customBayText.trim() || undefined,
    });
    setCustomBayProjId(null);
    setCustomBayText('');
  };

  const assignedBaysCount = bayGroups.filter((g) => !g.isUnassigned).length;
  const unassignedCount = bayGroups.find((g) => g.isUnassigned)?.items.length || 0;

  return (
    <div
      className={
        tvMode
          ? 'fixed inset-0 z-50 bg-base-bg overflow-y-auto p-4 sm:p-6 space-y-5'
          : 'space-y-5 pb-10'
      }
    >
      {/* PAGE HEADER */}
      <div className="bg-base-surface border border-base-border rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-base-surface2 border border-base-border text-base-accent shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-condensed font-black text-xl uppercase tracking-wider text-base-text leading-tight">
                Briefing &amp; Bay Control
              </h1>
              <p className="text-xs text-base-muted mt-0.5">
                Daily WhatsApp briefing digest, live production bay assignments, and rework &amp; welding wire watch
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <div className="flex items-center gap-1.5 bg-base-surface2 border border-base-border rounded-lg px-2.5 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-base-muted shrink-0" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value);
                    setCustomDraft(null);
                  }
                }}
                className="bg-transparent text-xs font-mono tabular-nums text-base-text focus:outline-none"
                aria-label="Briefing Date"
              />
            </div>

            <div
              className="flex items-center bg-base-surface2 border border-base-border rounded-lg p-0.5"
              role="group"
              aria-label="Workshop Filter"
            >
              {(['all', 'workshop1', 'workshop2'] as const).map((loc) => {
                const label =
                  loc === 'all' ? 'All Workshops' : loc === 'workshop1' ? 'WS 1' : 'WS 2';
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      setLocationFilter(loc);
                      setCustomDraft(null);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      locationFilter === loc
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

            {subTab === 'bays' && (
              <button
                type="button"
                onClick={() => setTvMode((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tvMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                <span>{tvMode ? 'Exit Monitor' : 'Monitor Mode'}</span>
              </button>
            )}
          </div>
        </div>

        {/* SUB-TABS & QUICK KPI LINE */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-base-border/70">
          <div className="flex flex-wrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-lg">
            {(
              [
                { id: 'digest', label: 'WhatsApp Digest', icon: MessageSquareText },
                { id: 'bays', label: `Bay Floor Map (${assignedBaysCount})`, icon: LayoutGrid },
                { id: 'rework', label: 'Rework & Wire Watch', icon: Flame },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    subTab === tab.id
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text hover:bg-base-surface/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-base-muted tabular-nums">
            <span>
              Crew <strong className="text-base-text">{pulse.crew.activeCrewCount}/{pulse.crew.rosterCount}</strong>
            </span>
            <span className="text-base-border2">·</span>
            <span>
              Active WO <strong className="text-base-text">{pulse.workOrders.activeCount}</strong>
            </span>
            <span className="text-base-border2">·</span>
            <span>
              Rework{' '}
              <strong
                className={
                  reworkSnapshot.overallReworkSharePct > 10
                    ? 'text-base-red'
                    : reworkSnapshot.overallReworkSharePct > 5
                      ? 'text-base-accent'
                      : 'text-base-green'
                }
              >
                {reworkSnapshot.overallReworkSharePct}%
              </strong>
            </span>
            <span className="text-base-border2">·</span>
            <span>
              Issues{' '}
              <strong className={pulse.totalActiveProblems > 0 ? 'text-base-red' : 'text-base-green'}>
                {pulse.totalActiveProblems}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* TAB 1: WHATSAPP DIGEST */}
      {subTab === 'digest' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 4 cols: Section toggles + summary highlights */}
          <div className="lg:col-span-4 space-y-4">
            <section className="bg-base-surface border border-base-border rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  Digest Sections
                </h2>
                {customDraft !== null && (
                  <button
                    type="button"
                    onClick={() => setCustomDraft(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-base-accent hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Auto</span>
                  </button>
                )}
              </div>

              <div className="space-y-2 text-xs">
                {[
                  {
                    label: 'Crew Attendance & Overtime',
                    meta: `${pulse.crew.activeCrewCount}/${pulse.crew.rosterCount} active · ${pulse.crew.todayTotalHours}h`,
                    checked: includeCrew,
                    onChange: (val: boolean) => {
                      setIncludeCrew(val);
                      setCustomDraft(null);
                    },
                  },
                  {
                    label: 'Production Bay Status',
                    meta: `${assignedBaysCount} assigned bays · ${unassignedCount} unassigned`,
                    checked: includeBays,
                    onChange: (val: boolean) => {
                      setIncludeBays(val);
                      setCustomDraft(null);
                    },
                  },
                  {
                    label: 'Priority Work Orders',
                    meta: `${pulse.workOrders.overdueCount} overdue · ${pulse.workOrders.dueSoonCount} due ≤7d`,
                    checked: includePriorityWos,
                    onChange: (val: boolean) => {
                      setIncludePriorityWos(val);
                      setCustomDraft(null);
                    },
                  },
                  {
                    label: 'Rework & Welding Wire Watch',
                    meta: `${reworkSnapshot.totalReworkHours}h rework · ${reworkSnapshot.totalWireKg} kg wire`,
                    checked: includeReworkWire,
                    onChange: (val: boolean) => {
                      setIncludeReworkWire(val);
                      setCustomDraft(null);
                    },
                  },
                  {
                    label: 'QC, Materials & Blockers',
                    meta: `${pulse.totalActiveProblems} active issues`,
                    checked: includeBlockers,
                    onChange: (val: boolean) => {
                      setIncludeBlockers(val);
                      setCustomDraft(null);
                    },
                  },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg border border-base-border bg-base-surface2/50 hover:bg-base-surface2 cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={opt.checked}
                      onChange={(e) => opt.onChange(e.target.checked)}
                      className="mt-0.5 accent-[var(--accent)] cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-base-text">{opt.label}</div>
                      <div className="text-[11px] font-mono text-base-muted tabular-nums">
                        {opt.meta}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </section>

            <section className="bg-base-surface border border-base-border rounded-xl p-4 space-y-2.5">
              <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                Quick Drill-Down
              </h2>
              <div className="divide-y divide-base-border text-xs">
                <button
                  type="button"
                  onClick={() => setSubTab('bays')}
                  className="w-full py-2 flex items-center justify-between text-left hover:text-base-accent transition-colors cursor-pointer"
                >
                  <span>Inspect Production Bay Map</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('rework')}
                  className="w-full py-2 flex items-center justify-between text-left hover:text-base-accent transition-colors cursor-pointer"
                >
                  <span>Review Rework Cost &amp; Wire Ratio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('dash')}
                    className="w-full py-2 flex items-center justify-between text-left hover:text-base-accent transition-colors cursor-pointer"
                  >
                    <span>Return to Workshop Pulse</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Right 8 cols: Live Editable WhatsApp Preview & Copy */}
          <section className="lg:col-span-8 bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  Ready-to-Send WhatsApp Message
                </h2>
                <p className="text-[11px] text-base-muted">
                  Auto-compiled from current Timesheet, Work Order, WireLog, QC, and Stock records. You can edit before copying.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-base-border bg-base-surface hover:bg-base-surface3 text-xs font-condensed font-bold uppercase tracking-wider text-base-text cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyDigest}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    copied
                      ? 'bg-base-green text-white'
                      : 'bg-base-accent text-base-accent-fg hover:opacity-90'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied!' : 'Copy Digest'}</span>
                </button>
              </div>
            </div>

            <div className="p-4">
              <textarea
                value={digestText}
                onChange={(e) => setCustomDraft(e.target.value)}
                rows={20}
                aria-label="WhatsApp Daily Briefing Draft"
                className="w-full rounded-lg border border-base-border bg-base-surface2 p-4 font-mono text-xs leading-relaxed text-base-text focus:outline-none focus:border-base-accent resize-y"
              />
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: BAY FLOOR MAP */}
      {subTab === 'bays' && (
        <div className="space-y-4">
          {bayGroups.length === 0 ? (
            <div className="bg-base-surface border border-base-border rounded-xl p-10 text-center text-xs text-base-muted">
              No active Work Orders found for the selected workshop filter.
            </div>
          ) : (
            <div
              className={`grid gap-4 ${
                tvMode
                  ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
                  : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {bayGroups.map((group) => (
                <section
                  key={group.bayKey}
                  className="bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="px-4 py-2.5 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2
                          className={`font-condensed font-black uppercase tracking-wider text-base-text truncate ${
                            tvMode ? 'text-lg' : 'text-sm'
                          }`}
                        >
                          {group.bayLabel}
                        </h2>
                        {group.hasBlocker && (
                          <span className="text-[10px] font-condensed font-extrabold uppercase tracking-wider text-base-red shrink-0">
                            Attention
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-base-muted tabular-nums">
                        {group.items.length} WO · {group.totalActiveCrew} crew · {group.totalTodayHours}h today
                      </div>
                    </div>
                    <Users
                      className={`w-4 h-4 shrink-0 ${
                        group.totalActiveCrew > 0 ? 'text-base-green' : 'text-base-muted'
                      }`}
                    />
                  </div>

                  <div className="divide-y divide-base-border flex-1">
                    {group.items.map(({ row, todayHours, tradeCounts }) => {
                      const locShort =
                        row.project.location === 'workshop1'
                          ? 'WS 1'
                          : row.project.location === 'workshop2'
                            ? 'WS 2'
                            : row.project.location || 'WS';

                      const tradeSummary = (
                        [
                          tradeCounts.Welder > 0 ? `${tradeCounts.Welder}W` : '',
                          tradeCounts.Fitter > 0 ? `${tradeCounts.Fitter}F` : '',
                          tradeCounts.Grinder > 0 ? `${tradeCounts.Grinder}G` : '',
                          tradeCounts.Other > 0 ? `${tradeCounts.Other}O` : '',
                        ]
                          .filter(Boolean)
                          .join(' / ') || 'No crew logged'
                      );

                      const dueText =
                        row.isOverdue && row.daysDelta !== null
                          ? `Overdue ${Math.abs(row.daysDelta)}d`
                          : row.isDueSoon && row.daysDelta !== null
                            ? row.daysDelta === 0
                              ? 'Due Today'
                              : `Due ${row.daysDelta}d`
                            : row.project.due || 'No due date';

                      const dueClass = row.isOverdue
                        ? 'text-base-red font-bold'
                        : row.isDueSoon
                          ? 'text-base-accent font-semibold'
                          : 'text-base-muted';

                      return (
                        <div key={row.project.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openSpotlight(row.project.id)}
                              className="text-left min-w-0 flex-1 group cursor-pointer"
                            >
                              <div className="font-mono font-bold text-xs text-base-accent group-hover:underline">
                                {row.woCode}
                              </div>
                              <div
                                className={`font-semibold text-base-text truncate ${
                                  tvMode ? 'text-base' : 'text-sm'
                                }`}
                              >
                                {row.project.name}
                              </div>
                            </button>

                            <span className="font-mono font-black text-base text-base-text tabular-nums shrink-0">
                              {row.progressPct}%
                            </span>
                          </div>

                          <div className="h-1.5 rounded-full bg-base-surface3 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.isOverdue
                                  ? 'bg-base-red'
                                  : row.progressPct >= 85
                                    ? 'bg-base-green'
                                    : 'bg-base-accent'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, row.progressPct))}%` }}
                            />
                          </div>

                          <div className="text-[11px] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base-muted">
                            <span>{locShort}</span>
                            <span>·</span>
                            <span className={dueClass}>{dueText}</span>
                            <span>·</span>
                            <span>{tradeSummary}</span>
                            {todayHours > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-base-text font-semibold">{todayHours}h</span>
                              </>
                            )}
                          </div>

                          {(row.openProblemsCount > 0 || row.openPunchlistCount > 0) && (
                            <div className="text-[11px] text-base-red font-semibold flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {row.openPunchlistCount} punchlist · {row.openProblemsCount} problem report
                              </span>
                            </div>
                          )}

                          {onUpdateProject && !tvMode && (
                            <div className="pt-2 border-t border-base-border/60 flex items-center justify-between gap-2">
                              {customBayProjId === row.project.id ? (
                                <div className="flex items-center gap-1.5 w-full">
                                  <input
                                    type="text"
                                    value={customBayText}
                                    onChange={(e) => setCustomBayText(e.target.value)}
                                    placeholder="e.g. Bay A / WS2-B"
                                    className="flex-1 min-w-0 px-2 py-1 rounded-md border border-base-border bg-base-surface2 text-xs text-base-text focus:outline-none focus:border-base-accent"
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveCustomBay(row.project);
                                      if (e.key === 'Escape') setCustomBayProjId(null);
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveCustomBay(row.project)}
                                    className="px-2.5 py-1 rounded-md bg-base-accent text-base-accent-fg text-[11px] font-bold cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCustomBayProjId(null)}
                                    className="px-2 py-1 text-[11px] text-base-muted hover:text-base-text cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <label className="text-[11px] text-base-muted shrink-0">
                                    Bay Assignment
                                  </label>
                                  <select
                                    value={row.project.bay || ''}
                                    onChange={(e) => handleAssignBay(row.project, e.target.value)}
                                    className="px-2 py-1 rounded-md border border-base-border bg-base-surface2 text-xs text-base-text focus:outline-none focus:border-base-accent cursor-pointer max-w-[160px]"
                                    aria-label={`Assign bay for ${row.woCode}`}
                                  >
                                    <option value="">Unassigned</option>
                                    {bayOptions.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                    <option value="__custom__">Custom bay...</option>
                                  </select>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REWORK & WELDING WIRE WATCH */}
      {subTab === 'rework' && (
        <div className="space-y-4">
          {/* Summary strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-base-surface border border-base-border rounded-xl p-4">
              <div className="text-xs font-condensed font-extrabold uppercase tracking-wider text-base-muted">
                Repair / Rework Hours
              </div>
              <div className="font-mono font-black text-2xl text-base-text tabular-nums mt-1">
                {reworkSnapshot.totalReworkHours}
                <span className="text-sm font-semibold text-base-muted ml-1">h</span>
              </div>
              <div className="text-[11px] font-mono text-base-muted tabular-nums mt-1">
                {reworkSnapshot.overallReworkSharePct}% of {reworkSnapshot.totalHours}h logged
              </div>
            </div>

            <div className="bg-base-surface border border-base-border rounded-xl p-4">
              <div className="text-xs font-condensed font-extrabold uppercase tracking-wider text-base-muted">
                Est. Rework Labor Cost
              </div>
              <div className="font-mono font-black text-2xl text-base-red tabular-nums mt-1">
                {formatCurrency(reworkSnapshot.totalReworkLaborCost, currency, exchangeRates)}
              </div>
              <div className="text-[11px] text-base-muted mt-1">
                Based on employee hourly rates
              </div>
            </div>

            <div className="bg-base-surface border border-base-border rounded-xl p-4">
              <div className="text-xs font-condensed font-extrabold uppercase tracking-wider text-base-muted">
                Welding Wire Consumed
              </div>
              <div className="font-mono font-black text-2xl text-base-text tabular-nums mt-1">
                {reworkSnapshot.totalWireKg}
                <span className="text-sm font-semibold text-base-muted ml-1">kg</span>
              </div>
              <div className="text-[11px] font-mono text-base-muted tabular-nums mt-1">
                {formatCurrency(reworkSnapshot.totalWireCost, currency, exchangeRates)}
              </div>
            </div>

            <div className="bg-base-surface border border-base-border rounded-xl p-4">
              <div className="text-xs font-condensed font-extrabold uppercase tracking-wider text-base-muted">
                Avg Wire / Weld Hour
              </div>
              <div className="font-mono font-black text-2xl text-base-text tabular-nums mt-1">
                {reworkSnapshot.avgWireKgPerWeldHour !== null
                  ? reworkSnapshot.avgWireKgPerWeldHour
                  : '—'}
                {reworkSnapshot.avgWireKgPerWeldHour !== null && (
                  <span className="text-sm font-semibold text-base-muted ml-1">kg/h</span>
                )}
              </div>
              <div className="text-[11px] font-mono text-base-muted tabular-nums mt-1">
                {reworkSnapshot.flaggedCount} WO flagged anomaly
              </div>
            </div>
          </div>

          <section className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-base-border bg-base-surface2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-condensed font-black text-sm uppercase tracking-wider text-base-text">
                  Work Order Rework &amp; Wire Breakdown
                </h2>
                <p className="text-[11px] text-base-muted">
                  Flags WOs with rework ≥ 8% of hours or welding wire consumption well above workshop average
                </p>
              </div>
              <div className="flex items-center bg-base-surface border border-base-border rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setReworkScope('month')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                    reworkScope === 'month'
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {selectedMonthStr}
                </button>
                <button
                  type="button"
                  onClick={() => setReworkScope('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                    reworkScope === 'all'
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  All Periods
                </button>
              </div>
            </div>

            {reworkSnapshot.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-base-muted">
                No timesheet or welding wire records found for this scope.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-base-border bg-base-surface2/50 text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                      <th className="py-2.5 px-4">Work Order</th>
                      <th className="py-2.5 px-4 text-right">Total Hrs</th>
                      <th className="py-2.5 px-4 text-right">Rework Hrs</th>
                      <th className="py-2.5 px-4 text-right">Rework %</th>
                      <th className="py-2.5 px-4 text-right">Est. Labor Cost</th>
                      <th className="py-2.5 px-4 text-right">Wire (kg)</th>
                      <th className="py-2.5 px-4 text-right">kg / Weld Hr</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-border">
                    {reworkSnapshot.rows.map((item) => {
                      const statusClass =
                        item.anomalyLevel === 'high'
                          ? 'text-base-red font-bold'
                          : item.anomalyLevel === 'watch'
                            ? 'text-base-accent font-semibold'
                            : 'text-base-green';
                      const statusLabel =
                        item.anomalyLevel === 'high'
                          ? 'High'
                          : item.anomalyLevel === 'watch'
                            ? 'Watch'
                            : 'Normal';
                      return (
                        <tr
                          key={item.project.id}
                          onClick={() => openSpotlight(item.project.id)}
                          className="hover:bg-base-surface2/60 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-bold text-base-accent">{item.woCode}</div>
                            <div className="text-[11px] text-base-muted truncate max-w-[240px]">
                              {item.project.name}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-base-text">
                            {item.totalHours}h
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-base-text">
                            {item.reworkHours}h
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                              item.reworkSharePct >= 15
                                ? 'text-base-red'
                                : item.reworkSharePct >= 8
                                  ? 'text-base-accent'
                                  : 'text-base-text'
                            }`}
                          >
                            {item.reworkSharePct}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-base-text whitespace-nowrap">
                            {formatCurrency(item.reworkLaborCost, currency, exchangeRates)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-base-text">
                            {item.wireKg}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-base-text">
                            {item.wireKgPerWeldHour !== null ? item.wireKgPerWeldHour : '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className={`text-[11px] font-condensed font-bold uppercase tracking-wider ${statusClass}`}>
                              {statusLabel}
                            </div>
                            {item.anomalyReason && (
                              <div className="text-[10px] text-base-muted font-mono truncate max-w-[200px]">
                                {item.anomalyReason}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
