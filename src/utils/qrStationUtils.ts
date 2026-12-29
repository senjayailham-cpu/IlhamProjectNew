import {
  InspectionRequest,
  ProblemReport,
  Project,
  TimesheetEntry,
  WireLog,
} from '../types';
import { calcPct, calcTaskCounts } from './projectUtils';
import { evaluateDispatchReadiness, DispatchReadinessSummary } from './dispatchUtils';

export const QR_RECENT_STORAGE_KEY = 'austin_qr_recent_projects';

export interface ProjectStationSnapshot {
  pct: number;
  doneTasks: number;
  totalTasks: number;
  todayHours: number;
  todayPersonnelCount: number;
  openProblems: ProblemReport[];
  resolvedProblems: ProblemReport[];
  projectInspections: InspectionRequest[];
  openPunchlists: InspectionRequest[];
  requestedRfis: InspectionRequest[];
  totalWireKg: number;
  dispatch: DispatchReadinessSummary;
}

export function resolveScannedProject(
  rawText: string,
  projects: Project[]
): Project | null {
  const trimmed = rawText.trim();
  if (!trimmed || projects.length === 0) return null;

  // Support QR URLs like https://.../?projectId=abc
  if (trimmed.includes('projectId=')) {
    try {
      const url = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL('http://local?' + trimmed.replace(/^.*\?/, ''));
      const pid = url.searchParams.get('projectId');
      if (pid) {
        const target = pid.trim().toLowerCase();
        const urlMatch = projects.find(
          (p) =>
            p.id.toLowerCase() === target ||
            (p.client || '').trim().toLowerCase() === target
        );
        if (urlMatch) return urlMatch;
      }
    } catch {
      // Fall through to plain text matching
    }
  }

  const clean = trimmed.toLowerCase();

  // 1. Exact ID
  const byId = projects.find((p) => p.id.toLowerCase() === clean);
  if (byId) return byId;

  // 2. Exact Work Order / client code
  const byClient = projects.find(
    (p) => (p.client || '').trim().toLowerCase() === clean
  );
  if (byClient) return byClient;

  // 3. Exact GA Number
  const byGa = projects.find(
    (p) => (p.gaNumber || '').trim().toLowerCase() === clean
  );
  if (byGa) return byGa;

  // 4. Exact Bay (only when unambiguous)
  const bayMatches = projects.filter(
    (p) => !p.isArchived && (p.bay || '').trim().toLowerCase() === clean
  );
  if (bayMatches.length === 1) return bayMatches[0];

  // 5. Exact Project Name
  const byName = projects.find(
    (p) => p.name.trim().toLowerCase() === clean
  );
  if (byName) return byName;

  // 6. Partial match across active (non-archived) first, then all
  const matchPartial = (p: Project) =>
    p.name.toLowerCase().includes(clean) ||
    (p.client || '').toLowerCase().includes(clean) ||
    (p.gaNumber || '').toLowerCase().includes(clean) ||
    (p.customer || '').toLowerCase().includes(clean) ||
    (p.bay || '').toLowerCase().includes(clean);

  const activePartial = projects.find((p) => !p.isArchived && matchPartial(p));
  if (activePartial) return activePartial;

  return projects.find(matchPartial) || null;
}

export function filterStationProjects(
  projects: Project[],
  query: string,
  limit = 16
): Project[] {
  const clean = query.trim().toLowerCase();
  const visible = projects.filter((p) => !p.isArchived);

  const filtered = clean
    ? visible.filter(
        (p) =>
          p.name.toLowerCase().includes(clean) ||
          (p.client || '').toLowerCase().includes(clean) ||
          (p.gaNumber || '').toLowerCase().includes(clean) ||
          (p.customer || '').toLowerCase().includes(clean) ||
          (p.bay || '').toLowerCase().includes(clean) ||
          p.id.toLowerCase().includes(clean)
      )
    : visible;

  const statusRank = (s: string) => {
    switch (s) {
      case 'active':
        return 0;
      case 'pending':
        return 1;
      case 'on-hold':
        return 2;
      case 'completed':
        return 3;
      default:
        return 4;
    }
  };

  return [...filtered]
    .sort((a, b) => {
      const rankDiff = statusRank(String(a.status)) - statusRank(String(b.status));
      if (rankDiff !== 0) return rankDiff;
      const dueA = a.due || '9999-12-31';
      const dueB = b.due || '9999-12-31';
      if (dueA !== dueB) return dueA.localeCompare(dueB);
      return a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}

function belongsToProject(
  recordProjectId: string | undefined,
  recordProjectName: string | undefined,
  project: Project
): boolean {
  if (recordProjectId && recordProjectId === project.id) return true;
  if (!recordProjectId && recordProjectName && project.name) {
    return recordProjectName.trim().toLowerCase() === project.name.trim().toLowerCase();
  }
  return false;
}

export function getProjectStationSnapshot(
  project: Project,
  context: {
    timesheets: TimesheetEntry[];
    inspections: InspectionRequest[];
    problemReports: ProblemReport[];
    wireLogs: WireLog[];
    todayStr: string;
  }
): ProjectStationSnapshot {
  const { timesheets, inspections, problemReports, wireLogs, todayStr } = context;

  const pct = calcPct(project);
  const { done: doneTasks, total: totalTasks } = calcTaskCounts(project);

  const woNorm = (project.client || '').trim().toLowerCase();
  const todayLogs = timesheets.filter((ts) => {
    if (ts.date !== todayStr) return false;
    if (ts.projectId && ts.projectId === project.id) return true;
    return woNorm.length > 0 && (ts.workOrder || '').trim().toLowerCase() === woNorm;
  });

  const todayHours = todayLogs.reduce((sum, ts) => sum + (Number(ts.totalHours) || 0), 0);
  const todayPersonnelCount = new Set(todayLogs.map((ts) => ts.empId || ts.empName)).size;

  const projectProblems = problemReports.filter((rep) =>
    belongsToProject(rep.projectId, rep.projectName, project)
  );
  const openProblems = projectProblems.filter((rep) => rep.status === 'Open');
  const resolvedProblems = projectProblems.filter((rep) => rep.status === 'Resolved');

  const projectInspections = inspections.filter((ins) =>
    belongsToProject(ins.projectId, ins.projectName, project)
  );
  const openPunchlists = projectInspections.filter(
    (ins) => ins.status === 'Rejected / Punchlist'
  );
  const requestedRfis = projectInspections.filter(
    (ins) => ins.status === 'Requested'
  );

  const totalWireKg = wireLogs
    .filter((wl) => wl.projectId === project.id)
    .reduce((sum, wl) => sum + (Number(wl.amountKg) || 0), 0);

  const dispatch = evaluateDispatchReadiness(project, {
    inspections,
    problemReports,
  });

  return {
    pct,
    doneTasks,
    totalTasks,
    todayHours,
    todayPersonnelCount,
    openProblems,
    resolvedProblems,
    projectInspections,
    openPunchlists,
    requestedRfis,
    totalWireKg,
    dispatch,
  };
}

export function pushRecentProjectId(
  currentIds: string[],
  projectId: string,
  max = 6
): string[] {
  const deduped = currentIds.filter((id) => id !== projectId);
  return [projectId, ...deduped].slice(0, max);
}
