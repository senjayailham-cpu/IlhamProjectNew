import React, { useMemo, useState } from 'react';
import {
  ActivityLog,
  Project,
  TimesheetEntry,
  InspectionRequest,
  ProblemReport,
  OrgSettings,
  User,
} from '../types';
import { calcPct } from '../utils/projectUtils';
import { useAppStore, useUIStore } from '../store';
import { getLocalDateStr } from '../utils/helpers';
import {
  FileText,
  Printer,
  Trash2,
  ArrowUp,
  ArrowDown,
  Activity,
  Users,
  FileCheck,
  AlertTriangle,
  Download,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  ArrowUpRight,
} from 'lucide-react';
import { downloadDailyReportPDF } from '../utils/dailyReportPdf';

interface DailyReportViewProps {
  projects?: Project[];
  activityLogs?: ActivityLog[];
  reportDate?: string;
  setReportDate?: (date: string) => void;
  clearActivityLogs?: () => void;
  openPrintView?: () => void;
  timesheets?: TimesheetEntry[];
  inspections?: InspectionRequest[];
  problemReports?: ProblemReport[];
  orgSettings?: OrgSettings;
  currentUser?: User | null;
  openSpotlight?: (projectId: string) => void;
  onNavigate?: (tab: string) => void;
}

const ACT_META: Record<string, { label: string; dotClass: string }> = {
  task_progress: { label: 'Progress update', dotClass: 'bg-base-accent' },
  task_toggle: { label: 'Task completion', dotClass: 'bg-base-green' },
  task_add: { label: 'Task added', dotClass: 'bg-base-blue' },
  task_delete: { label: 'Task deleted', dotClass: 'bg-base-red' },
  project_add: { label: 'Project added', dotClass: 'bg-base-blue' },
  project_edit: { label: 'Project edited', dotClass: 'bg-base-accent' },
  project_delete: { label: 'Project deleted', dotClass: 'bg-base-red' },
  assembly_add: { label: 'Assembly added', dotClass: 'bg-base-blue' },
  assembly_edit: { label: 'Assembly edited', dotClass: 'bg-base-accent' },
  assembly_delete: { label: 'Assembly deleted', dotClass: 'bg-base-red' },
  user_login: { label: 'User login', dotClass: 'bg-emerald-500' },
  user_logout: { label: 'User logout', dotClass: 'bg-slate-400' },
  user_edit: { label: 'Profile updated', dotClass: 'bg-violet-500' },
  user_create: { label: 'User created', dotClass: 'bg-cyan-500' },
  user_delete: { label: 'User removed', dotClass: 'bg-rose-500' },
};

export default function DailyReportView({
  projects: propProjects,
  activityLogs: propActivityLogs,
  reportDate: propReportDate,
  setReportDate: propSetReportDate,
  clearActivityLogs = () => {},
  openPrintView = () => {},
  timesheets: propTimesheets,
  inspections: propInspections,
  problemReports: propProblemReports,
  orgSettings,
  currentUser: propCurrentUser,
  openSpotlight,
  onNavigate,
}: DailyReportViewProps) {
  const storeProjects = useAppStore((s) => s.projects);
  const storeActivityLogs = useAppStore((s) => s.activities);
  const storeTimesheets = useAppStore((s) => s.timesheets);
  const storeInspections = useAppStore((s) => s.inspections);
  const storeProblemReports = useAppStore((s) => s.problemReports);
  const storeCurrentUser = useAppStore((s) => s.currentUser);

  const storeReportDate = useUIStore((s) => s.reportDate);
  const storeSetReportDate = useUIStore((s) => s.setReportDate);

  const projects = propProjects?.length ? propProjects : storeProjects;
  const activityLogs = propActivityLogs?.length ? propActivityLogs : storeActivityLogs;
  const timesheets = propTimesheets?.length ? propTimesheets : storeTimesheets;
  const inspections = propInspections !== undefined ? propInspections : storeInspections;
  const problemReports = propProblemReports !== undefined ? propProblemReports : storeProblemReports;
  const reportDate = propReportDate || storeReportDate;
  const setReportDate = propSetReportDate || storeSetReportDate;
  const activeUser = propCurrentUser || storeCurrentUser;

  const [userCollapsed, setUserCollapsed] = useState<Record<string, boolean>>({});
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const todayStr = getLocalDateStr();

  const handleDownloadPDF = () => {
    try {
      setIsGeneratingPdf(true);
      setTimeout(() => {
        downloadDailyReportPDF({
          reportDate,
          activityLogs,
          inspections,
          projects,
          timesheets,
          problemReports,
          orgSettings,
          generatedBy: activeUser?.name || 'Site Coordinator',
        });
        setIsGeneratingPdf(false);
      }, 100);
    } catch (err) {
      console.error('Failed to generate daily report PDF:', err);
      setIsGeneratingPdf(false);
    }
  };

  const shiftDate = (delta: number) => {
    const dt = new Date(`${reportDate}T12:00:00`);
    dt.setDate(dt.getDate() + delta);
    const nextStr = getLocalDateStr(dt);
    if (nextStr > todayStr) return;
    setReportDate(nextStr);
  };

  const jumpYesterday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    setReportDate(getLocalDateStr(d));
  };

  const jumpToday = () => {
    setReportDate(todayStr);
  };

  const formattedDisplayDate = useMemo(() => {
    const d = new Date(`${reportDate}T12:00:00`);
    if (isNaN(d.getTime())) return reportDate;
    return d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [reportDate]);

  const dayLogs = useMemo(
    () =>
      activityLogs
        .filter((log) => log.date === reportDate)
        .sort((a, b) => a.ts.localeCompare(b.ts)),
    [activityLogs, reportDate]
  );

  const dayTimesheets = useMemo(
    () => timesheets.filter((t) => t.date === reportDate),
    [timesheets, reportDate]
  );

  const totalManHoursToday = useMemo(
    () =>
      dayTimesheets.reduce(
        (sum, t) => sum + (t.totalHours || t.regularHours || 0),
        0
      ),
    [dayTimesheets]
  );

  const uniqueWorkersToday = useMemo(
    () => new Set(dayTimesheets.map((t) => t.empName || t.empId)).size,
    [dayTimesheets]
  );

  const dayInspections = useMemo(
    () =>
      inspections.filter(
        (ins) =>
          ins.requestedDate === reportDate ||
          ins.inspectedDate === reportDate ||
          ins.targetDate === reportDate
      ),
    [inspections, reportDate]
  );

  const dayProblems = useMemo(
    () =>
      problemReports.filter(
        (prob) =>
          prob.date === reportDate ||
          (prob.resolvedAt && prob.resolvedAt.slice(0, 10) === reportDate)
      ),
    [problemReports, reportDate]
  );

  // Calculate project percentage before the day's progress logs
  const getProjectBeforePct = (p: Project, logs: ActivityLog[]): number => {
    let totalWeight = 0;
    let accumulatedWeightedPct = 0;
    (p.assemblies || []).forEach((a) => {
      (a.tasks || []).forEach((t) => {
        const difficulty =
          typeof t.difficulty === 'number' && t.difficulty > 0 ? t.difficulty : 1;
        totalWeight += difficulty;

        const taskLogs = logs.filter(
          (l) =>
            l.projectId === p.id &&
            l.assemblyName === a.name &&
            l.taskName === t.name &&
            (l.type === 'task_progress' || l.type === 'task_toggle')
        );

        let beforePct = t.pct || 0;
        if (taskLogs.length > 0) {
          const sortedLogs = [...taskLogs].sort((x, y) => x.ts.localeCompare(y.ts));
          if (sortedLogs[0].oldPct !== undefined) {
            beforePct = sortedLogs[0].oldPct;
          }
        }
        accumulatedWeightedPct += beforePct * difficulty;
      });
    });

    if (totalWeight === 0) return 0;
    return Math.round(accumulatedWeightedPct / totalWeight);
  };

  const getUserImpact = (entries: ActivityLog[]) => {
    const projectImpacts: Record<
      string,
      { projectName: string; beforePct: number; afterPct: number; delta: number }
    > = {};

    const userProjectLogs: Record<string, ActivityLog[]> = {};
    entries.forEach((l) => {
      if (!l.projectId) return;
      if (!userProjectLogs[l.projectId]) userProjectLogs[l.projectId] = [];
      userProjectLogs[l.projectId].push(l);
    });

    let totalPortfolioImpact = 0;

    Object.entries(userProjectLogs).forEach(([pid, logs]) => {
      const proj = projects.find((p) => p.id === pid);
      if (!proj) return;

      let totalProjectWeight = 0;
      (proj.assemblies || []).forEach((a) => {
        (a.tasks || []).forEach((t) => {
          const difficulty =
            typeof t.difficulty === 'number' && t.difficulty > 0 ? t.difficulty : 1;
          totalProjectWeight += difficulty;
        });
      });

      if (totalProjectWeight === 0) return;

      const taskLogsGrouped: Record<string, ActivityLog[]> = {};
      logs.forEach((l) => {
        if (!l.taskName || !l.assemblyName) return;
        const key = `${l.assemblyName} ||| ${l.taskName}`;
        if (!taskLogsGrouped[key]) taskLogsGrouped[key] = [];
        taskLogsGrouped[key].push(l);
      });

      let userWeightedDeltaSum = 0;
      Object.entries(taskLogsGrouped).forEach(([key, taskLogs]) => {
        const [assemblyName, taskName] = key.split(' ||| ');
        let difficulty = 1;
        (proj.assemblies || []).forEach((a) => {
          if (a.name === assemblyName) {
            const t = (a.tasks || []).find((task) => task.name === taskName);
            if (t) {
              difficulty =
                typeof t.difficulty === 'number' && t.difficulty > 0
                  ? t.difficulty
                  : 1;
            }
          }
        });

        const sorted = [...taskLogs].sort((x, y) => x.ts.localeCompare(y.ts));
        const firstLog = sorted[0];
        const lastLog = sorted[sorted.length - 1];
        const oldP = firstLog.oldPct !== undefined ? firstLog.oldPct : 0;
        const newP = lastLog.newPct !== undefined ? lastLog.newPct : 0;
        userWeightedDeltaSum += (newP - oldP) * difficulty;
      });

      const projectDelta = userWeightedDeltaSum / totalProjectWeight;
      const projectDeltaRounded = Math.round(projectDelta * 10) / 10;
      const afterPct = calcPct(proj);
      const beforePct = Math.max(0, Math.min(100, Math.round(afterPct - projectDelta)));

      if (projectDeltaRounded !== 0) {
        projectImpacts[pid] = {
          projectName: proj.name,
          beforePct,
          afterPct,
          delta: projectDeltaRounded,
        };
        if (projects.length > 0) {
          totalPortfolioImpact += projectDelta / projects.length;
        }
      }
    });

    return {
      projectImpacts,
      portfolioImpact: Math.round(totalPortfolioImpact * 10) / 10,
    };
  };

  const projectsSnapshot = useMemo(() => {
    const snapshot: Record<
      string,
      { id: string; name: string; changes: number; totalDelta: number }
    > = {};
    dayLogs.forEach((l) => {
      if (!l.projectId) return;
      if (!snapshot[l.projectId]) {
        snapshot[l.projectId] = {
          id: l.projectId,
          name: l.projectName || '',
          changes: 0,
          totalDelta: 0,
        };
      }
      const delta = (l.newPct || 0) - (l.oldPct || 0);
      snapshot[l.projectId].changes++;
      snapshot[l.projectId].totalDelta += delta;
    });
    return snapshot;
  }, [dayLogs]);

  const progressUpdatesCount = useMemo(
    () =>
      dayLogs.filter(
        (l) => l.type === 'task_progress' || l.type === 'task_toggle'
      ).length,
    [dayLogs]
  );

  const uniqueActiveUsers = useMemo(
    () => new Set(dayLogs.map((l) => l.userId)).size,
    [dayLogs]
  );

  const overallImpactScore = useMemo(() => {
    const totalProjects = projects.length;
    if (totalProjects === 0 || dayLogs.length === 0) return 0;
    const overallNow = Math.round(
      projects.reduce((s, p) => s + calcPct(p), 0) / totalProjects
    );
    let overallBefore = 0;
    projects.forEach((p) => {
      overallBefore += getProjectBeforePct(p, dayLogs);
    });
    overallBefore = Math.round(overallBefore / totalProjects);
    return overallNow - overallBefore;
  }, [projects, dayLogs]);

  const userGroups = useMemo(() => {
    const groups: Record<
      string,
      { name: string; role: string; entries: ActivityLog[] }
    > = {};
    dayLogs.forEach((l) => {
      if (!groups[l.userId]) {
        groups[l.userId] = { name: l.userName, role: l.userRole, entries: [] };
      }
      groups[l.userId].entries.push(l);
    });
    return groups;
  }, [dayLogs]);

  const toggleUserCollapse = (uid: string) => {
    setUserCollapsed((prev) => ({ ...prev, [uid]: !prev[uid] }));
  };

  const collapseAll = () => {
    const coll: Record<string, boolean> = {};
    Object.keys(userGroups).forEach((uid) => {
      coll[uid] = true;
    });
    setUserCollapsed(coll);
  };

  const expandAll = () => {
    setUserCollapsed({});
  };

  const hasAnyDailyActivity =
    dayLogs.length > 0 ||
    dayTimesheets.length > 0 ||
    dayInspections.length > 0 ||
    dayProblems.length > 0;

  return (
    <div className="space-y-5 pb-10">
      {/* COMPACT DAILY DATE & EXPORT CONTROL BAR */}
      <div className="bg-base-surface border border-base-border rounded-xl p-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-base-surface2 border border-base-border rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              className="p-1.5 hover:bg-base-surface rounded-lg text-base-muted hover:text-base-text cursor-pointer"
              title="Previous Day"
              aria-label="Previous Day"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 px-2">
              <Calendar className="w-3.5 h-3.5 text-base-muted shrink-0" />
              <input
                type="date"
                value={reportDate}
                max={todayStr}
                onChange={(e) => {
                  if (e.target.value && e.target.value <= todayStr) {
                    setReportDate(e.target.value);
                  }
                }}
                className="bg-transparent text-xs font-mono tabular-nums text-base-text focus:outline-none cursor-pointer"
                aria-label="Daily report date"
              />
            </div>
            <button
              type="button"
              onClick={() => shiftDate(1)}
              disabled={reportDate >= todayStr}
              className="p-1.5 hover:bg-base-surface rounded-lg text-base-muted hover:text-base-text cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              title="Next Day"
              aria-label="Next Day"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={jumpYesterday}
            className="px-3 py-1.5 border border-base-border bg-base-surface2 hover:bg-base-surface3 text-base-text rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Yesterday
          </button>
          <button
            type="button"
            onClick={jumpToday}
            className="px-3 py-1.5 border border-base-border bg-base-surface2 hover:bg-base-surface3 text-base-text rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Today
          </button>
          <span className="text-xs text-base-muted hidden md:inline pl-1">
            {formattedDisplayDate}
          </span>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={isGeneratingPdf}
            className="px-3.5 py-2 bg-base-accent hover:bg-base-accent/90 text-base-accent-fg font-condensed font-bold text-xs uppercase tracking-wider rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            title="Export official formatted daily site & QC inspection PDF"
          >
            {isGeneratingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{isGeneratingPdf ? 'Generating PDF...' : 'Export Daily PDF'}</span>
          </button>

          <button
            type="button"
            onClick={openPrintView}
            className="px-3 py-2 border border-base-border bg-base-surface2 hover:bg-base-surface3 text-base-text rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Print current page via browser printer"
          >
            <Printer className="h-3.5 w-3.5 text-base-muted" />
            <span className="hidden sm:inline">Print</span>
          </button>

          {activeUser?.role === 'admin' && dayLogs.length > 0 && (
            <button
              type="button"
              onClick={clearActivityLogs}
              className="px-3 py-2 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 rounded-lg font-condensed font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Clear activity log entries (Admin only)"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear Logs</span>
            </button>
          )}
        </div>
      </div>

      {!hasAnyDailyActivity ? (
        <div className="bg-base-surface border border-base-border rounded-xl p-12 text-center text-base-muted flex flex-col items-center justify-center">
          <FileText className="h-9 w-9 text-base-border mb-3" />
          <p className="text-sm font-semibold text-base-text">
            No daily records logged for {formattedDisplayDate}.
          </p>
          <p className="text-xs text-base-muted mt-1 max-w-md">
            Site activity logs, man-hours, QC inspections, and field issue updates for this date will appear here automatically.
          </p>
        </div>
      ) : (
        <>
          {/* DAILY SNAPSHOT METRICS (1:1 WITH DAILY HANDOVER PDF) */}
          <div className="bg-base-surface border border-base-border rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-base-border overflow-hidden">
            <div className="p-4">
              <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                Manpower Logged
              </div>
              <div className="text-2xl font-mono font-bold tabular-nums text-base-text mt-1">
                {Math.round(totalManHoursToday * 10) / 10} Hrs
              </div>
              <div className="text-xs text-base-muted mt-0.5 tabular-nums">
                {uniqueWorkersToday} staff recorded
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                Activity &amp; Progress Logs
              </div>
              <div className="text-2xl font-mono font-bold tabular-nums text-base-accent mt-1">
                {dayLogs.length}
              </div>
              <div className="text-xs text-base-muted mt-0.5 tabular-nums">
                {progressUpdatesCount} task progress · {uniqueActiveUsers} coordinators
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                Portfolio Progress Delta
              </div>
              <div
                className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
                  overallImpactScore > 0
                    ? 'text-base-green'
                    : overallImpactScore < 0
                      ? 'text-base-red'
                      : 'text-base-muted'
                }`}
              >
                {overallImpactScore > 0 ? `+${overallImpactScore}` : overallImpactScore}%
              </div>
              <div className="text-xs text-base-muted mt-0.5 tabular-nums">
                {Object.keys(projectsSnapshot).length} projects updated
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                QC RFIs &amp; Site Issues
              </div>
              <div className="text-2xl font-mono font-bold tabular-nums text-base-text mt-1">
                {dayInspections.length} / {dayProblems.length}
              </div>
              <div className="text-xs text-base-muted mt-0.5 tabular-nums">
                {dayInspections.length} RFIs · {dayProblems.filter((p) => p.status === 'Open').length} open issues
              </div>
            </div>
          </div>

          {/* PROJECT PROGRESS DELTAS */}
          {Object.keys(projectsSnapshot).length > 0 && (
            <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-base-accent" />
                  <h3 className="font-condensed font-extrabold uppercase text-xs tracking-wider text-base-text">
                    Project Progress Deltas
                  </h3>
                </div>
                <span className="text-xs text-base-muted font-mono tabular-nums">
                  {Object.keys(projectsSnapshot).length} updated
                </span>
              </div>

              <div className="divide-y divide-base-border/50">
                {Object.entries(projectsSnapshot).map(([pid, info]) => {
                  const proj = projects.find((x) => x.id === pid);
                  const curPct = proj ? calcPct(proj) : 0;
                  const beforePct = proj ? getProjectBeforePct(proj, dayLogs) : 0;
                  const projectDelta = curPct - beforePct;

                  return (
                    <div
                      key={pid}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs hover:bg-base-surface2/40 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => openSpotlight?.(pid)}
                        disabled={!openSpotlight}
                        className={`font-semibold text-base-text flex-1 truncate text-left min-w-0 ${
                          openSpotlight
                            ? 'hover:text-base-accent cursor-pointer'
                            : 'cursor-default'
                        }`}
                        title={info.name}
                      >
                        {info.name}
                      </button>

                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-base-muted shrink-0">
                        <span>{beforePct}%</span>
                        <span className="text-base-muted/50">-&gt;</span>
                        <span className="font-bold text-base-text">{curPct}%</span>
                      </div>

                      <div className="flex-1 max-w-[180px] h-2 bg-base-surface2 rounded-full overflow-hidden relative hidden sm:block shrink-0">
                        <div
                          className="absolute top-0 left-0 h-full bg-base-accent/40 rounded-full"
                          style={{ width: `${beforePct}%` }}
                        />
                        <div
                          className="absolute top-0 left-0 h-full bg-base-accent rounded-full transition-all duration-300"
                          style={{ width: `${curPct}%` }}
                        />
                        {projectDelta > 0 && (
                          <div
                            className="absolute top-0 h-full bg-emerald-500"
                            style={{ left: `${beforePct}%`, width: `${projectDelta}%` }}
                          />
                        )}
                      </div>

                      <span
                        className={`font-mono font-bold text-xs min-w-[52px] text-right tabular-nums shrink-0 ${
                          projectDelta > 0
                            ? 'text-base-green'
                            : projectDelta < 0
                              ? 'text-base-red'
                              : 'text-base-muted'
                        }`}
                      >
                        {projectDelta > 0 ? `+${projectDelta}` : projectDelta}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* DAILY DIGEST: QC INSPECTIONS & FIELD ISSUES */}
          {(dayInspections.length > 0 || dayProblems.length > 0) && (
            <div
              className={`grid gap-4 ${
                dayInspections.length > 0 && dayProblems.length > 0
                  ? 'grid-cols-1 lg:grid-cols-2'
                  : 'grid-cols-1'
              }`}
            >
              {dayInspections.length > 0 && (
                <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
                  <div className="px-4 py-3 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileCheck className="h-4 w-4 text-base-accent" />
                      <h3 className="font-condensed font-extrabold uppercase text-xs tracking-wider text-base-text">
                        Daily QC &amp; NDT Summary ({dayInspections.length})
                      </h3>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('inspections')}
                        className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Open QC</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-base-border/50">
                    {dayInspections.map((ins) => {
                      const statusClass =
                        ins.status === 'Approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ins.status === 'Rejected / Punchlist'
                            ? 'text-red-500'
                            : ins.status === 'Requested'
                              ? 'text-base-blue'
                              : 'text-base-muted';
                      return (
                        <div key={ins.id} className="px-4 py-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-semibold text-base-text truncate">
                              <span className="font-mono text-base-accent mr-1.5">
                                {ins.rfiNo || 'RFI'}
                              </span>
                              <span>{ins.projectName}</span>
                            </div>
                            <span className={`font-condensed font-bold uppercase text-[11px] shrink-0 ${statusClass}`}>
                              {ins.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-base-muted flex items-center gap-1.5 flex-wrap">
                            <span>{ins.inspectionType}</span>
                            {ins.assemblyName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{ins.assemblyName}</span>
                              </>
                            )}
                            {ins.targetDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">Target {ins.targetDate}</span>
                              </>
                            )}
                          </div>
                          {ins.punchList && ins.status === 'Rejected / Punchlist' && (
                            <p className="text-[11px] text-red-500">
                              Punchlist: {ins.punchList}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {dayProblems.length > 0 && (
                <div className="bg-base-surface border border-base-border rounded-xl overflow-hidden flex flex-col">
                  <div className="px-4 py-3 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-base-accent" />
                      <h3 className="font-condensed font-extrabold uppercase text-xs tracking-wider text-base-text">
                        Daily Site &amp; Safety Issues ({dayProblems.length})
                      </h3>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('shopfloor')}
                        className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-accent hover:underline flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Open Shop Floor</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-base-border/50">
                    {dayProblems.map((prob) => {
                      const isResolved = prob.status === 'Resolved';
                      return (
                        <div key={prob.id} className="px-4 py-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-semibold text-base-text truncate">
                              <span>{prob.category}</span>
                              {prob.projectName && (
                                <span className="text-base-muted font-normal">
                                  {' · '}
                                  {prob.projectName}
                                </span>
                              )}
                            </div>
                            <span
                              className={`font-condensed font-bold uppercase text-[11px] shrink-0 ${
                                isResolved
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-500'
                              }`}
                            >
                              {isResolved ? 'Resolved' : 'Open'}
                            </span>
                          </div>
                          <p className="text-base-text leading-relaxed">{prob.description}</p>
                          <div className="text-[11px] text-base-muted flex items-center gap-1.5 flex-wrap">
                            <span>Reported by {prob.reportedBy}</span>
                            {prob.assignedPosition && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Assigned to {prob.assignedPosition}</span>
                              </>
                            )}
                          </div>
                          {isResolved && prob.resolutionNote && (
                            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                              Resolution: {prob.resolutionNote}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PERSONNEL ACTIVITY AUDIT LOGS */}
          {dayLogs.length > 0 && (
            <div className="space-y-3">
              <div className="flex justify-between items-center px-0.5">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-base-accent" />
                  <h3 className="font-condensed font-extrabold uppercase text-xs tracking-wider text-base-text">
                    Coordinator Activity Log
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={collapseAll}
                    className="px-2.5 py-1 text-[11px] uppercase font-condensed font-bold border border-base-border bg-base-surface hover:bg-base-surface2 rounded-lg text-base-muted hover:text-base-text cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <ArrowUp className="h-3 w-3" /> Collapse All
                  </button>
                  <button
                    type="button"
                    onClick={expandAll}
                    className="px-2.5 py-1 text-[11px] uppercase font-condensed font-bold border border-base-border bg-base-surface hover:bg-base-surface2 rounded-lg text-base-muted hover:text-base-text cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <ArrowDown className="h-3 w-3" /> Expand All
                  </button>
                </div>
              </div>

              {Object.entries(userGroups).map(([uid, ug]) => {
                const init = ug.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                const isColl = !!userCollapsed[uid];
                const impact = getUserImpact(ug.entries);

                return (
                  <div
                    key={uid}
                    className="bg-base-surface border border-base-border rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleUserCollapse(uid)}
                      className="w-full px-4 py-3 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-base-surface3/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <svg
                          viewBox="0 0 24 24"
                          className={`h-4 w-4 text-base-muted transition-transform shrink-0 ${
                            isColl ? '-rotate-90' : ''
                          }`}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                        <div className="h-7 w-7 rounded-full bg-base-accent-dim text-base-accent flex items-center justify-center font-condensed font-extrabold text-[11px] shrink-0">
                          {init}
                        </div>
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span className="font-condensed font-extrabold text-sm uppercase tracking-wider text-base-text truncate">
                            {ug.name}
                          </span>
                          <span className="text-[11px] text-base-muted uppercase font-semibold">
                            {ug.role}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs shrink-0">
                        <span className="text-base-muted font-mono tabular-nums">
                          {ug.entries.length} log{ug.entries.length !== 1 ? 's' : ''}
                        </span>
                        {impact.portfolioImpact !== 0 && (
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              impact.portfolioImpact > 0
                                ? 'text-base-green'
                                : 'text-base-red'
                            }`}
                          >
                            {impact.portfolioImpact > 0
                              ? `+${impact.portfolioImpact}`
                              : impact.portfolioImpact}
                            %
                          </span>
                        )}
                      </div>
                    </button>

                    {!isColl && (
                      <div className="divide-y divide-base-border/40">
                        {Object.keys(impact.projectImpacts).length > 0 && (
                          <div className="px-4 py-2.5 bg-base-surface2/40 border-b border-base-border/40 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                              Impact:
                            </span>
                            {Object.entries(impact.projectImpacts).map(([pid, pInfo]) => (
                              <span key={pid} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                                <span className="font-sans font-semibold text-base-text">
                                  {pInfo.projectName}
                                </span>
                                <span className="text-base-muted">
                                  {pInfo.beforePct}% -&gt; {pInfo.afterPct}%
                                </span>
                                <span
                                  className={`font-bold ${
                                    pInfo.delta > 0 ? 'text-base-green' : 'text-base-red'
                                  }`}
                                >
                                  ({pInfo.delta > 0 ? `+${pInfo.delta}` : pInfo.delta}%)
                                </span>
                              </span>
                            ))}
                          </div>
                        )}

                        {ug.entries.map((e) => {
                          const meta = ACT_META[e.type] || {
                            label: 'Audit Log',
                            dotClass: 'bg-base-muted',
                          };
                          const delta = (e.newPct || 0) - (e.oldPct || 0);

                          return (
                            <div
                              key={e.id}
                              className="px-4 py-3 flex items-start gap-3 hover:bg-base-surface2/25 transition-colors text-xs"
                            >
                              <span className="text-[11px] font-mono tabular-nums text-base-muted w-12 pt-0.5 shrink-0">
                                {e.time}
                              </span>
                              <div className="flex-1 min-w-0 leading-relaxed">
                                <span className="font-semibold text-base-text">{e.action}</span>
                                {e.taskName && (
                                  <span className="text-base-text">: &ldquo;{e.taskName}&rdquo;</span>
                                )}
                                {e.assemblyName && (
                                  <span className="text-base-muted"> in {e.assemblyName}</span>
                                )}
                                {e.projectName && (
                                  <div className="text-[11px] text-base-accent font-condensed font-bold uppercase tracking-wider mt-0.5">
                                    {e.projectName}
                                  </div>
                                )}
                                {e.detail && (
                                  <div className="text-[11px] text-base-muted mt-0.5">
                                    {e.detail}
                                  </div>
                                )}
                              </div>

                              {(e.type === 'task_progress' || e.type === 'task_toggle') &&
                                delta !== 0 && (
                                  <span
                                    className={`font-mono font-bold text-xs tabular-nums shrink-0 ${
                                      delta > 0 ? 'text-base-green' : 'text-base-red'
                                    }`}
                                  >
                                    {delta > 0 ? `+${delta}` : delta}%
                                  </span>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
