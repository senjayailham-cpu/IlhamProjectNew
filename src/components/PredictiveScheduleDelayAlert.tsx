import { useState, useMemo } from 'react';
import { Project, TimesheetEntry, ProblemReport, InspectionRequest } from '../types';
import { 
  analyzeProjectScheduleDelay, 
  getPredictiveScheduleDelaySummary, 
  PredictiveDelayResult 
} from '../utils/predictiveDelay';
import { 
  AlertTriangle, 
  Clock, 
  ChevronRight, 
  ChevronDown, 
  ChevronUp, 
  ShieldAlert, 
  ArrowRight, 
  Sparkles, 
  CheckCircle2, 
  ExternalLink, 
  X, 
  Layers, 
  TrendingDown, 
  Flame, 
  Info,
  Calendar,
  AlertCircle,
  Eye,
  EyeOff
} from 'lucide-react';

export interface PredictiveScheduleDelayAlertProps {
  projects: Project[];
  timesheets?: TimesheetEntry[];
  problemReports?: ProblemReport[];
  inspections?: InspectionRequest[];
  todayStr?: string;
  variant?: 'banner' | 'widget' | 'compact';
  openSpotlight?: (projectId: string) => void;
  onNavigateToSchedule?: (projectId?: string) => void;
  onNavigateToProblemCenter?: () => void;
  className?: string;
}

export function PredictiveScheduleDelayAlert({
  projects,
  timesheets = [],
  problemReports = [],
  inspections = [],
  todayStr,
  variant = 'banner',
  openSpotlight,
  onNavigateToSchedule,
  onNavigateToProblemCenter,
  className = ''
}: PredictiveScheduleDelayAlertProps) {
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gantt_predictive_delay_alert_visible');
      return saved === 'true'; // Default is FALSE: always hidden until user explicitly chooses to show it
    } catch {
      return false;
    }
  });

  const [isExpanded, setIsExpanded] = useState(true);
  const [selectedProjectForDetail, setSelectedProjectForDetail] = useState<PredictiveDelayResult | null>(null);
  const [activeTabFilter, setActiveTabFilter] = useState<'all' | 'critical' | 'high'>('all');

  const summary = useMemo(() => {
    return getPredictiveScheduleDelaySummary(
      projects,
      timesheets,
      problemReports,
      inspections,
      todayStr
    );
  }, [projects, timesheets, problemReports, inspections, todayStr]);

  const handleToggleVisible = (show: boolean) => {
    setIsVisible(show);
    try {
      localStorage.setItem('gantt_predictive_delay_alert_visible', show ? 'true' : 'false');
    } catch {}
  };

  // Projects to display based on filter
  const displayedProjects = useMemo(() => {
    if (activeTabFilter === 'critical') {
      return summary.flaggedProjects.filter(p => p.riskLevel === 'critical');
    }
    if (activeTabFilter === 'high') {
      return summary.flaggedProjects.filter(p => p.riskLevel === 'high');
    }
    return summary.flaggedProjects;
  }, [summary.flaggedProjects, activeTabFilter]);

  // When HIDDEN: show compact, unobtrusive mini-bar with explicit "Show Alert" button
  if (!isVisible) {
    if (variant === 'compact') return null;

    return (
      <div className={`flex items-center justify-between p-2.5 sm:px-4 rounded-xl bg-base-surface border border-base-border/70 hover:border-base-border shadow-2xs transition-all ${className}`}>
        <div className="flex items-center gap-2.5 text-xs">
          <div className={`p-1.5 rounded-lg ${
            summary.flaggedCount > 0 
              ? 'bg-rose-500/15 text-rose-500' 
              : 'bg-emerald-500/15 text-emerald-500'
          }`}>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-condensed font-bold uppercase tracking-wider text-[11px] text-base-muted">
              Predictive Schedule Delay Alert
            </span>
            {summary.flaggedCount > 0 ? (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                {summary.flaggedCount} At-Risk Project{summary.flaggedCount === 1 ? '' : 's'} (+{summary.maxDelayDays}d)
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                Status Normal
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleToggleVisible(true)}
          className="flex items-center gap-1.5 px-3 py-1 bg-base-surface2 hover:bg-base-accent hover:text-black rounded-lg text-xs font-condensed font-bold uppercase tracking-wider text-base-text border border-base-border transition-all cursor-pointer shadow-2xs shrink-0"
          title="Show Predictive Schedule Delay Alert details"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Show Alert</span>
        </button>
      </div>
    );
  }

  // If visible AND no projects are flagged, show positive status with hide button
  if (summary.flaggedCount === 0) {
    if (variant === 'compact') return null;

    return (
      <div className={`bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-4 flex items-center justify-between gap-3 text-base-text ${className}`}>
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-condensed font-extrabold text-sm uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Predictive Schedule Delay: Normal
            </h4>
            <p className="text-xs text-base-muted">
              Based on historical timesheet data ({timesheets.length} entries) and {problemReports.length} problem reports, no high-delay-risk projects were detected.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 px-3 py-1 bg-emerald-500/15 rounded-full whitespace-nowrap">
            {projects.filter(p => !p.isArchived && p.status !== 'completed').length} On-Track Projects
          </span>
          <button
            type="button"
            onClick={() => handleToggleVisible(false)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-condensed font-bold uppercase tracking-wider text-base-muted hover:text-base-text bg-base-surface border border-base-border rounded-lg transition-colors cursor-pointer"
            title="Hide"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Hide</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`bg-base-surface border border-rose-500/35 rounded-xl shadow-card overflow-hidden transition-all ${className}`}>
      {/* Top Banner Bar */}
      <div className="p-4 sm:p-5 bg-rose-500/5 border-b border-base-border/70 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2.5 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 text-[10px] font-condensed font-black uppercase tracking-wider bg-rose-500 text-white rounded-md shadow-xs">
                Predictive Schedule Delay Alert
              </span>
              <span className="text-[11px] font-mono font-bold text-rose-600 dark:text-rose-400">
                {summary.flaggedCount} High-Risk Project{summary.flaggedCount === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs text-base-muted">
              Predictive model detected significant delay risk based on historical <strong>timesheet</strong> deviations (man-hour burn rate) &amp; open <strong>problem reports</strong>.
            </p>
          </div>
        </div>

        {/* Action Controls & Metric Badges */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 border border-rose-500/25 rounded-xl text-rose-600 dark:text-rose-400 font-mono text-xs font-extrabold">
            <Clock className="w-3.5 h-3.5" />
            <span>Max +{summary.maxDelayDays}d Delay</span>
          </div>

          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-xl text-amber-600 dark:text-amber-400 font-mono text-xs font-extrabold">
            <Flame className="w-3.5 h-3.5" />
            <span>{summary.criticalCount} Critical</span>
          </div>

          <button
            type="button"
            onClick={() => handleToggleVisible(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer"
            title="Hide Predictive Delay Alert"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Hide</span>
          </button>
        </div>
      </div>

      {/* Expanded Alert Body */}
      {isExpanded && (
        <div className="p-4 sm:p-5 space-y-4 bg-base-surface">
          {/* Quick Filters */}
          <div className="flex items-center justify-between flex-wrap gap-2 text-xs border-b border-base-border/50 pb-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mr-1">
                Risk Filter:
              </span>
              <button
                onClick={() => setActiveTabFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-condensed font-bold transition-colors cursor-pointer ${
                  activeTabFilter === 'all'
                    ? 'bg-rose-500 text-white'
                    : 'bg-base-surface2 text-base-muted hover:text-base-text'
                }`}
              >
                All ({summary.flaggedCount})
              </button>
              <button
                onClick={() => setActiveTabFilter('critical')}
                className={`px-2.5 py-1 rounded-lg text-xs font-condensed font-bold transition-colors cursor-pointer ${
                  activeTabFilter === 'critical'
                    ? 'bg-rose-600 text-white'
                    : 'bg-base-surface2 text-base-muted hover:text-base-text'
                }`}
              >
                Critical ({summary.criticalCount})
              </button>
              <button
                onClick={() => setActiveTabFilter('high')}
                className={`px-2.5 py-1 rounded-lg text-xs font-condensed font-bold transition-colors cursor-pointer ${
                  activeTabFilter === 'high'
                    ? 'bg-amber-600 text-white'
                    : 'bg-base-surface2 text-base-muted hover:text-base-text'
                }`}
              >
                High Risk ({summary.highCount})
              </button>
            </div>

            <div className="text-[11px] text-base-muted flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
              <span>Predictions auto-update in real time from timesheet logs &amp; shop floor issues</span>
            </div>
          </div>

          {/* Cards Grid of Flagged Projects */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {displayedProjects.map((p) => {
              const isCrit = p.riskLevel === 'critical';

              return (
                <div
                  key={p.projectId}
                  className={`flex flex-col justify-between p-4 rounded-xl border transition-all duration-200 hover:shadow-md ${
                    isCrit 
                      ? 'bg-rose-500/5 border-rose-500/30 hover:border-rose-500/60' 
                      : 'bg-amber-500/5 border-amber-500/30 hover:border-amber-500/60'
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Header badge & title */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-black uppercase tracking-wider mb-1 ${
                          isCrit 
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30' 
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                        }`}>
                          <AlertTriangle className="w-3 h-3" />
                          {isCrit ? 'CRITICAL DELAY' : 'HIGH RISK'} • SCORE {p.riskScore}
                        </span>
                        <h4 className="font-condensed font-extrabold text-sm sm:text-base text-base-text truncate leading-snug" title={p.projectName}>
                          {p.projectName}
                        </h4>
                        <p className="text-[11px] font-mono text-base-muted truncate">
                          WO: {p.client} {p.dueDate ? `• Due: ${p.dueDate}` : ''}
                        </p>
                      </div>

                      {/* Estimated delay badge */}
                      <div className="shrink-0 text-right">
                        <div className={`font-mono font-black text-sm sm:text-base ${isCrit ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          +{p.predictedDelayDays} Days
                        </div>
                        <div className="text-[9px] font-condensed uppercase font-bold text-base-muted">
                          Predicted Slip
                        </div>
                      </div>
                    </div>

                    {/* Progress & Timesheet Metric Bars */}
                    <div className="space-y-1.5 bg-base-surface/80 p-2.5 rounded-lg border border-base-border/60 text-xs">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-base-muted">Physical Progress:</span>
                        <span className="font-mono font-bold text-base-text">{p.currentProgress}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-base-border/40 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-base-accent rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(100, p.currentProgress)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-base-muted pt-1">
                        <span>Hours Used: <strong className="font-mono text-base-text">{p.loggedHours}h</strong> / {p.budgetHours || '—'}h ({p.burnPct}%)</span>
                        {p.burnPct > 100 && (
                          <span className="text-rose-500 font-bold">Overbudget!</span>
                        )}
                      </div>
                    </div>

                    {/* Key Drivers List */}
                    <div className="space-y-1">
                      <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted flex items-center gap-1">
                        <TrendingDown className="w-3 h-3 text-rose-500" /> Delay Risk Drivers:
                      </span>
                      {p.drivers.slice(0, 2).map((driver, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 text-[11px] text-base-text bg-base-surface/50 p-1.5 rounded border border-base-border/40">
                          <span className="text-rose-500 mt-0.5">•</span>
                          <span className="line-clamp-2 leading-tight">
                            <strong className="font-medium text-base-text">{driver.title}:</strong> {driver.description}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Card Action Buttons */}
                  <div className="pt-3 mt-3 border-t border-base-border/50 flex items-center justify-between gap-2">
                    <button
                      onClick={() => setSelectedProjectForDetail(p)}
                      className="text-xs font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>View Detailed Analysis</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>

                    <div className="flex items-center gap-1.5">
                      {openSpotlight && (
                        <button
                          onClick={() => openSpotlight(p.projectId)}
                          className="px-2 py-1 bg-base-surface hover:bg-base-surface2 border border-base-border rounded-lg text-[10px] font-condensed font-bold uppercase tracking-wider text-base-text hover:text-base-accent transition-colors cursor-pointer"
                          title="Open Project Spotlight"
                        >
                          Spotlight
                        </button>
                      )}
                      {onNavigateToSchedule && (
                        <button
                          onClick={() => onNavigateToSchedule(p.projectId)}
                          className="px-2 py-1 bg-base-surface hover:bg-base-surface2 border border-base-border rounded-lg text-[10px] font-condensed font-bold uppercase tracking-wider text-base-text hover:text-base-accent transition-colors cursor-pointer"
                          title="Open Schedule / Gantt"
                        >
                          Gantt
                        </button>
                      )}
                    </div>
                  </div>

                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DETAILED ANALYSIS & MITIGATION MODAL */}
      {selectedProjectForDetail && (
        <div 
          className="fixed inset-0 bg-black/70 backdrop-blur-xs z-[120] flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
          onClick={() => setSelectedProjectForDetail(null)}
        >
          <div 
            className="bg-base-surface border border-base-border rounded-2xl shadow-modal w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-base-border bg-base-surface2 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-xl border ${
                  selectedProjectForDetail.riskLevel === 'critical'
                    ? 'bg-rose-500/20 text-rose-500 border-rose-500/30'
                    : 'bg-amber-500/20 text-amber-500 border-amber-500/30'
                }`}>
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-condensed font-black text-lg text-base-text uppercase tracking-wide">
                    Schedule Delay Forecast Details: {selectedProjectForDetail.projectName}
                  </h3>
                  <p className="text-xs text-base-muted font-mono">
                    WO: {selectedProjectForDetail.client} • Target Finish: {selectedProjectForDetail.dueDate || 'Not Set'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedProjectForDetail(null)}
                className="p-1.5 rounded-lg hover:bg-base-surface text-base-muted hover:text-base-text transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-5 overflow-y-auto space-y-5 text-base-text text-xs">
              
              {/* Top Overview Matrix */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-base-surface2 border border-base-border text-center">
                  <span className="text-[10px] font-condensed font-bold uppercase text-base-muted block">Risk Score</span>
                  <span className="text-2xl font-mono font-black text-rose-500">
                    {selectedProjectForDetail.riskScore}/100
                  </span>
                  <span className="text-[9px] font-mono text-base-muted block mt-0.5">
                    Level: {selectedProjectForDetail.riskLevel.toUpperCase()}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-base-surface2 border border-base-border text-center">
                  <span className="text-[10px] font-condensed font-bold uppercase text-base-muted block">Predicted Delay</span>
                  <span className="text-2xl font-mono font-black text-rose-600 dark:text-rose-400">
                    +{selectedProjectForDetail.predictedDelayDays} Days
                  </span>
                  <span className="text-[9px] font-mono text-base-muted block mt-0.5">
                    {selectedProjectForDetail.isOverdue ? 'Already Overdue' : 'Estimated Slip'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-base-surface2 border border-base-border text-center">
                  <span className="text-[10px] font-condensed font-bold uppercase text-base-muted block">Work Hours (Burn)</span>
                  <span className="text-2xl font-mono font-black text-base-text">
                    {selectedProjectForDetail.burnPct}%
                  </span>
                  <span className="text-[9px] font-mono text-base-muted block mt-0.5">
                    {selectedProjectForDetail.loggedHours}h / {selectedProjectForDetail.budgetHours}h
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-base-surface2 border border-base-border text-center">
                  <span className="text-[10px] font-condensed font-bold uppercase text-base-muted block">Open Problems</span>
                  <span className="text-2xl font-mono font-black text-amber-500">
                    {selectedProjectForDetail.openProblemCount} Issues
                  </span>
                  <span className="text-[9px] font-mono text-base-muted block mt-0.5">
                    {selectedProjectForDetail.criticalBlockerCount} Critical
                  </span>
                </div>
              </div>

              {/* 1. Historical Timesheet Analysis */}
              <div className="p-4 rounded-xl border border-base-border bg-base-surface2/50 space-y-2.5">
                <h4 className="font-condensed font-extrabold uppercase tracking-wider text-xs flex items-center gap-2 text-base-text">
                  <Clock className="w-4 h-4 text-blue-500" />
                  Historical Timesheet &amp; Man-Hours Burn Rate Analysis
                </h4>
                <p className="text-base-muted">
                  Comparison between actual logged work hours ({selectedProjectForDetail.loggedHours} hrs) versus budget ({selectedProjectForDetail.budgetHours} hrs) and physical completion ({selectedProjectForDetail.currentProgress}%):
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="p-3 bg-base-surface border border-base-border rounded-lg space-y-1">
                    <span className="text-[10px] font-condensed font-bold uppercase text-base-muted">Man-Hours vs. Progress Efficiency</span>
                    <div className="font-mono text-sm font-bold text-base-text">
                      Efficiency Ratio: {selectedProjectForDetail.burnEfficiencyRatio}
                      <span className="text-[10px] text-base-muted ml-1">(Ideal &ge; 1.0)</span>
                    </div>
                    <p className="text-[11px] text-base-muted">
                      {selectedProjectForDetail.burnEfficiencyRatio < 0.7 
                        ? 'Work-hour consumption is outpacing actual physical progress.'
                        : 'Work-hour burn rate is balanced with progress growth.'}
                    </p>
                  </div>

                  <div className="p-3 bg-base-surface border border-base-border rounded-lg space-y-1">
                    <span className="text-[10px] font-condensed font-bold uppercase text-base-muted">Historical Team Participation</span>
                    <div className="font-mono text-sm font-bold text-base-text">
                      {selectedProjectForDetail.recentActivePersonnel} Active Personnel
                    </div>
                    <p className="text-[11px] text-base-muted">
                      Number of mechanics, fitters, welders, and supervisors logged on this WO timesheet.
                    </p>
                  </div>
                </div>
              </div>

              {/* 2. Historical Problem Reports Impact */}
              <div className="p-4 rounded-xl border border-base-border bg-base-surface2/50 space-y-2.5">
                <h4 className="font-condensed font-extrabold uppercase tracking-wider text-xs flex items-center gap-2 text-base-text">
                  <AlertCircle className="w-4 h-4 text-amber-500" />
                  Open Problem Reports &amp; Production Blockers Correlation
                </h4>
                {selectedProjectForDetail.openProblemCount === 0 ? (
                  <p className="text-base-muted italic">No open problem reports linked to this project.</p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-base-muted">
                      Found {selectedProjectForDetail.openProblemCount} active shop floor issue(s) slowing down fabrication speed:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(selectedProjectForDetail.problemCategories).map(([cat, count]) => (
                        <span key={cat} className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 font-mono text-[11px] font-bold">
                          {cat}: {count} {count === 1 ? 'issue' : 'issues'}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Delay Drivers Breakdown */}
              <div className="space-y-2">
                <h4 className="font-condensed font-extrabold uppercase tracking-wider text-xs flex items-center gap-2 text-base-text">
                  <TrendingDown className="w-4 h-4 text-rose-500" />
                  Delay Risk Drivers (Root-Cause Breakdown)
                </h4>
                <div className="space-y-2">
                  {selectedProjectForDetail.drivers.map((driver, idx) => (
                    <div key={idx} className="p-3 bg-base-surface border border-base-border rounded-xl flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-condensed font-bold uppercase tracking-wider ${
                            driver.severity === 'critical' ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30' : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                          }`}>
                            {driver.severity}
                          </span>
                          <strong className="text-sm font-condensed font-bold text-base-text">{driver.title}</strong>
                        </div>
                        <p className="text-xs text-base-muted">{driver.description}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="text-xs font-mono font-bold text-rose-500">+{driver.impactDays}d impact</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Actionable Mitigations */}
              <div className="p-4 rounded-xl border-2 border-emerald-500/30 bg-emerald-500/5 space-y-2">
                <h4 className="font-condensed font-extrabold uppercase tracking-wider text-xs flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Recommended Mitigation Actions (PPC &amp; Project Controller)
                </h4>
                <ul className="space-y-1.5 list-disc list-inside text-xs text-base-text">
                  {selectedProjectForDetail.recommendedMitigations.map((rec, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-base-border bg-base-surface2 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[10px] text-base-muted font-mono">
                Model: Predictive Delay Engine v2.0
              </span>

              <div className="flex items-center gap-2">
                {openSpotlight && (
                  <button
                    onClick={() => {
                      const id = selectedProjectForDetail.projectId;
                      setSelectedProjectForDetail(null);
                      openSpotlight(id);
                    }}
                    className="px-3 py-1.5 bg-base-surface hover:bg-base-surface3 border border-base-border text-base-text rounded-xl font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Open Project Spotlight
                  </button>
                )}

                {onNavigateToSchedule && (
                  <button
                    onClick={() => {
                      const id = selectedProjectForDetail.projectId;
                      setSelectedProjectForDetail(null);
                      onNavigateToSchedule(id);
                    }}
                    className="px-3 py-1.5 bg-base-accent hover:bg-base-accent/90 text-white rounded-xl font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Open Schedule &amp; Gantt</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}

export default PredictiveScheduleDelayAlert;
