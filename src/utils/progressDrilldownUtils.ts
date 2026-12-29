import { Assembly, Project, Task, WorkflowStatusType } from '../types';
import { calcAssemblyActualPct } from './evmsEngine';
import { calcPct, calcTaskCounts } from './projectUtils';
import { getLocalDateStr } from './pureHelpers';

export type ProgressStatusFilter = 'open' | 'all';
export type TaskFocusFilter = 'all' | 'not_started' | 'in_progress' | 'delayed' | 'verify';

export interface DueState {
  kind: 'none' | 'overdue' | 'due_soon' | 'on_time';
  daysDiff: number | null;
  label: string;
}

export interface TaskUndoSnapshotItem {
  assemblyId: string;
  taskId: string;
  pct: number;
  done: boolean;
  workflowStatus?: WorkflowStatusType;
}

export interface ProgressUndoPayload {
  id: string;
  projectId: string;
  projectName: string;
  assemblyId: string;
  assemblyName: string;
  label: string;
  items: TaskUndoSnapshotItem[];
  timestamp: string;
}

export interface AssemblySummary {
  assembly: Assembly;
  pct: number;
  totalTasks: number;
  doneTasks: number;
  openTasks: number;
  notStartedCount: number;
  delayedCount: number;
  verifyCount: number;
  assignees: string[];
  dueState: DueState;
  status: 'complete' | 'in_progress' | 'not_started' | 'empty';
}

export interface ProjectProgressSummary {
  project: Project;
  pct: number;
  totalTasks: number;
  doneTasks: number;
  openTasks: number;
  delayedTasks: number;
  verifyTasks: number;
  notStartedTasks: number;
  totalAssemblies: number;
  openAssemblies: number;
  overdueAssemblies: number;
  dueState: DueState;
  assignees: string[];
  assemblies: AssemblySummary[];
}

export interface GroupedSearchResult {
  project: Project;
  projectPct: number;
  projectDueState: DueState;
  matchedProjectDirectly: boolean;
  totalMatchedTasks: number;
  assemblies: Array<{
    assembly: Assembly;
    pct: number;
    doneTasks: number;
    totalTasks: number;
    dueState: DueState;
    tasks: Task[];
  }>;
}

export function isTaskDone(task: Task): boolean {
  return (task.pct || 0) >= 100 || Boolean(task.done);
}

function parseLocalDateUtcMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Date.UTC(year, month - 1, day);
}

export function getDueState(
  dateStr: string | undefined,
  isComplete: boolean,
  todayStr: string = getLocalDateStr()
): DueState {
  if (!dateStr || isComplete) {
    return { kind: 'none', daysDiff: null, label: '' };
  }
  const targetMs = parseLocalDateUtcMs(dateStr);
  const todayMs = parseLocalDateUtcMs(todayStr);
  if (targetMs === null || todayMs === null) {
    return { kind: 'none', daysDiff: null, label: '' };
  }
  const daysDiff = Math.round((targetMs - todayMs) / 86400000);
  if (daysDiff < 0) {
    return {
      kind: 'overdue',
      daysDiff,
      label: `Overdue ${Math.abs(daysDiff)}d`,
    };
  }
  if (daysDiff === 0) {
    return {
      kind: 'due_soon',
      daysDiff: 0,
      label: 'Due today',
    };
  }
  if (daysDiff <= 3) {
    return {
      kind: 'due_soon',
      daysDiff,
      label: `Due in ${daysDiff}d`,
    };
  }
  return {
    kind: 'on_time',
    daysDiff,
    label: `Due ${dateStr.slice(0, 10)}`,
  };
}

export function matchesTaskFocusFilter(
  task: Task,
  focusFilter: TaskFocusFilter,
  assigneeFilter: string = 'all'
): boolean {
  const assigneeNorm = assigneeFilter.trim().toLowerCase();
  if (assigneeNorm && assigneeNorm !== 'all') {
    const taskAssignee = (task.assigned || '').trim().toLowerCase();
    if (taskAssignee !== assigneeNorm) return false;
  }

  if (focusFilter === 'all') return true;
  const done = isTaskDone(task);
  if (focusFilter === 'delayed') {
    return !done && task.workflowStatus === 'delayed';
  }
  if (focusFilter === 'verify') {
    return !done && task.workflowStatus === 'verify';
  }
  if (focusFilter === 'not_started') {
    return !done && (task.pct || 0) === 0 && task.workflowStatus !== 'on_track' && task.workflowStatus !== 'delayed' && task.workflowStatus !== 'verify';
  }
  if (focusFilter === 'in_progress') {
    return (
      !done &&
      ((task.pct || 0) > 0 ||
        task.workflowStatus === 'on_track' ||
        task.workflowStatus === 'delayed' ||
        task.workflowStatus === 'verify')
    );
  }
  return true;
}

export function summarizeAssembly(
  assembly: Assembly,
  todayStr: string = getLocalDateStr()
): AssemblySummary {
  const tasks = assembly.tasks || [];
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter(isTaskDone).length;
  const openTasks = totalTasks - doneTasks;
  const pct = totalTasks === 0 ? 0 : Math.round(calcAssemblyActualPct(assembly));

  let notStartedCount = 0;
  let delayedCount = 0;
  let verifyCount = 0;
  const assigneeSet = new Set<string>();

  for (const task of tasks) {
    if (task.assigned && task.assigned.trim()) {
      assigneeSet.add(task.assigned.trim());
    }
    if (isTaskDone(task)) continue;
    if (task.workflowStatus === 'delayed') delayedCount++;
    else if (task.workflowStatus === 'verify') verifyCount++;
    else if ((task.pct || 0) === 0 && task.workflowStatus !== 'on_track') notStartedCount++;
  }

  let status: AssemblySummary['status'] = 'not_started';
  if (totalTasks === 0) {
    status = 'empty';
  } else if (doneTasks === totalTasks) {
    status = 'complete';
  } else if (
    doneTasks > 0 ||
    pct > 0 ||
    tasks.some(
      t =>
        t.workflowStatus === 'on_track' ||
        t.workflowStatus === 'delayed' ||
        t.workflowStatus === 'verify'
    )
  ) {
    status = 'in_progress';
  }

  const dueState = getDueState(assembly.finish, status === 'complete' || status === 'empty', todayStr);

  return {
    assembly,
    pct,
    totalTasks,
    doneTasks,
    openTasks,
    notStartedCount,
    delayedCount,
    verifyCount,
    assignees: Array.from(assigneeSet).sort((a, b) => a.localeCompare(b)),
    dueState,
    status,
  };
}

export function buildProjectProgressSummaries(
  projects: Project[],
  options: {
    statusFilter: ProgressStatusFilter;
    locationFilter?: string;
    todayStr?: string;
  }
): ProjectProgressSummary[] {
  const locFilter = (options.locationFilter || 'all').trim().toLowerCase();
  const todayStr = options.todayStr || getLocalDateStr();

  return projects
    .filter(p => p.status !== 'completed' && !p.isArchived)
    .filter(p => {
      if (!locFilter || locFilter === 'all') return true;
      return (p.location || '').toLowerCase() === locFilter;
    })
    .map(project => {
      const assemblies = (project.assemblies || []).map(a => summarizeAssembly(a, todayStr));
      const { total: totalTasks, done: doneTasks } = calcTaskCounts(project);
      const openTasks = totalTasks - doneTasks;
      const openAssemblies = assemblies.filter(a => a.openTasks > 0).length;
      const overdueAssemblies = assemblies.filter(a => a.dueState.kind === 'overdue').length;
      const delayedTasks = assemblies.reduce((sum, a) => sum + a.delayedCount, 0);
      const verifyTasks = assemblies.reduce((sum, a) => sum + a.verifyCount, 0);
      const notStartedTasks = assemblies.reduce((sum, a) => sum + a.notStartedCount, 0);
      const assigneeSet = new Set<string>();
      assemblies.forEach(a => a.assignees.forEach(name => assigneeSet.add(name)));
      const pct = calcPct(project);
      const dueState = getDueState(project.due, openTasks === 0 && totalTasks > 0, todayStr);

      return {
        project,
        pct,
        totalTasks,
        doneTasks,
        openTasks,
        delayedTasks,
        verifyTasks,
        notStartedTasks,
        totalAssemblies: assemblies.length,
        openAssemblies,
        overdueAssemblies,
        dueState,
        assignees: Array.from(assigneeSet).sort((a, b) => a.localeCompare(b)),
        assemblies,
      };
    })
    .filter(summary => {
      if (options.statusFilter === 'open') return summary.openTasks > 0;
      return summary.totalTasks > 0;
    });
}

export function buildGroupedSearchResults(
  projects: Project[],
  query: string,
  options: {
    statusFilter: ProgressStatusFilter;
    locationFilter?: string;
    focusFilter?: TaskFocusFilter;
    assigneeFilter?: string;
    todayStr?: string;
  }
): GroupedSearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const locFilter = (options.locationFilter || 'all').trim().toLowerCase();
  const focusFilter = options.focusFilter || 'all';
  const assigneeFilter = options.assigneeFilter || 'all';
  const todayStr = options.todayStr || getLocalDateStr();

  const results: GroupedSearchResult[] = [];

  for (const project of projects) {
    if (project.status === 'completed' || project.isArchived) continue;
    if (locFilter && locFilter !== 'all' && (project.location || '').toLowerCase() !== locFilter) {
      continue;
    }

    const projectMatches =
      (project.client || '').toLowerCase().includes(q) ||
      (project.name || '').toLowerCase().includes(q) ||
      (project.customer || '').toLowerCase().includes(q);

    const matchedAssemblies: GroupedSearchResult['assemblies'] = [];
    let totalMatchedTasks = 0;

    for (const assembly of project.assemblies || []) {
      const allTasks = assembly.tasks || [];
      const asmMatches = (assembly.name || '').toLowerCase().includes(q);
      const doneTasks = allTasks.filter(isTaskDone).length;

      const tasks = allTasks.filter(task => {
        if (options.statusFilter === 'open' && isTaskDone(task)) return false;
        if (!matchesTaskFocusFilter(task, focusFilter, assigneeFilter)) return false;
        if (projectMatches || asmMatches) return true;
        return (
          (task.name || '').toLowerCase().includes(q) ||
          (task.assigned || '').toLowerCase().includes(q)
        );
      });

      if (tasks.length > 0) {
        totalMatchedTasks += tasks.length;
        matchedAssemblies.push({
          assembly,
          pct: Math.round(calcAssemblyActualPct(assembly)),
          doneTasks,
          totalTasks: allTasks.length,
          dueState: getDueState(assembly.finish, doneTasks === allTasks.length && allTasks.length > 0, todayStr),
          tasks,
        });
      }
    }

    if (matchedAssemblies.length > 0) {
      const counts = calcTaskCounts(project);
      results.push({
        project,
        projectPct: calcPct(project),
        projectDueState: getDueState(project.due, counts.total > 0 && counts.done === counts.total, todayStr),
        matchedProjectDirectly: projectMatches,
        totalMatchedTasks,
        assemblies: matchedAssemblies,
      });
    }
  }

  return results;
}

export function applyTaskProgressUpdate(
  project: Project,
  assemblyId: string | null,
  taskId: string,
  newPct: number
): {
  updated: Project;
  assemblyId: string;
  assemblyName: string;
  taskName: string;
  oldPct: number;
  nextPct: number;
  previousSnapshot: TaskUndoSnapshotItem;
} | null {
  const nextPct = Math.max(0, Math.min(100, Math.round(newPct)));
  const updated: Project = JSON.parse(JSON.stringify(project));

  for (const asm of updated.assemblies || []) {
    if (assemblyId && asm.id !== assemblyId) continue;
    const task = (asm.tasks || []).find(t => t.id === taskId);
    if (!task) continue;

    const oldPct = task.pct || 0;
    const previousSnapshot: TaskUndoSnapshotItem = {
      assemblyId: asm.id,
      taskId: task.id,
      pct: oldPct,
      done: Boolean(task.done),
      workflowStatus: task.workflowStatus,
    };

    task.pct = nextPct;
    task.done = nextPct >= 100;
    if (nextPct >= 100) {
      task.workflowStatus = 'complete';
    } else if (nextPct === 0) {
      if (task.workflowStatus === 'complete') task.workflowStatus = 'not_started';
    } else if (
      !task.workflowStatus ||
      task.workflowStatus === 'not_started' ||
      task.workflowStatus === 'complete'
    ) {
      task.workflowStatus = 'on_track';
    }

    return {
      updated,
      assemblyId: asm.id,
      assemblyName: asm.name,
      taskName: task.name,
      oldPct,
      nextPct,
      previousSnapshot,
    };
  }

  return null;
}

export function applyAssemblyCompleteUpdate(
  project: Project,
  assemblyId: string
): {
  updated: Project;
  assemblyName: string;
  updatedCount: number;
  previousSnapshots: TaskUndoSnapshotItem[];
} | null {
  const updated: Project = JSON.parse(JSON.stringify(project));
  const asm = (updated.assemblies || []).find(a => a.id === assemblyId);
  if (!asm) return null;

  const previousSnapshots: TaskUndoSnapshotItem[] = [];
  for (const task of asm.tasks || []) {
    if (!isTaskDone(task)) {
      previousSnapshots.push({
        assemblyId: asm.id,
        taskId: task.id,
        pct: task.pct || 0,
        done: Boolean(task.done),
        workflowStatus: task.workflowStatus,
      });
      task.pct = 100;
      task.done = true;
      task.workflowStatus = 'complete';
    }
  }

  if (previousSnapshots.length === 0) return null;
  return {
    updated,
    assemblyName: asm.name,
    updatedCount: previousSnapshots.length,
    previousSnapshots,
  };
}

export function applyUndoSnapshot(
  project: Project,
  items: TaskUndoSnapshotItem[]
): {
  updated: Project;
  restoredCount: number;
} | null {
  if (!items || items.length === 0) return null;
  const updated: Project = JSON.parse(JSON.stringify(project));
  let restoredCount = 0;

  for (const item of items) {
    const asm = (updated.assemblies || []).find(a => a.id === item.assemblyId);
    if (!asm) continue;
    const task = (asm.tasks || []).find(t => t.id === item.taskId);
    if (!task) continue;
    task.pct = item.pct;
    task.done = item.done;
    if (item.workflowStatus === undefined) {
      delete task.workflowStatus;
    } else {
      task.workflowStatus = item.workflowStatus;
    }
    restoredCount++;
  }

  if (restoredCount === 0) return null;
  return { updated, restoredCount };
}
