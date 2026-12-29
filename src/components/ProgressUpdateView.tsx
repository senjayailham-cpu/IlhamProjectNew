import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Project, Task, User } from '../types';
import {
  Search,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ArrowLeft,
  CheckCircle2,
  X,
  Layers,
  FolderOpen,
  Wrench,
  RotateCcw,
  History,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { can } from '../utils/permissions';
import { getLocalDateStr } from '../utils/pureHelpers';
import {
  DueState,
  ProgressStatusFilter,
  ProgressUndoPayload,
  TaskFocusFilter,
  applyAssemblyCompleteUpdate,
  applyTaskProgressUpdate,
  applyUndoSnapshot,
  buildGroupedSearchResults,
  buildProjectProgressSummaries,
  getDueState,
  isTaskDone,
  matchesTaskFocusFilter,
} from '../utils/progressDrilldownUtils';

interface ProgressUpdateViewProps {
  projects: Project[];
  onUpdateProject: (
    project: Project,
    logParams?: {
      type: string;
      action: string;
      asmName?: string;
      task?: string;
      oldP?: number;
      newP?: number;
    }
  ) => void;
  currentUser: User | null;
  initialProjectId?: string | null;
  initialAssemblyId?: string | null;
  onConsumeInitialFocus?: () => void;
}

const UNDO_TIMEOUT_MS = 6500;
const MAX_RECENT_UPDATES = 8;

function getProgressBarColor(pct: number): string {
  if (pct >= 100) return 'bg-base-ok';
  if (pct >= 50) return 'bg-base-accent';
  if (pct > 0) return 'bg-base-info';
  return 'bg-base-muted/30';
}

function getProgressTextColor(pct: number): string {
  if (pct >= 100) return 'text-base-ok';
  if (pct >= 50) return 'text-base-accent';
  if (pct > 0) return 'text-base-info';
  return 'text-base-muted';
}

function getStatusMeta(status: 'complete' | 'in_progress' | 'not_started' | 'empty') {
  switch (status) {
    case 'complete':
      return { label: 'Complete', className: 'text-base-ok' };
    case 'in_progress':
      return { label: 'In Progress', className: 'text-base-accent' };
    case 'empty':
      return { label: 'No Tasks', className: 'text-base-muted' };
    default:
      return { label: 'Not Started', className: 'text-base-muted' };
  }
}

function getDueTextClass(dueState: DueState): string {
  if (dueState.kind === 'overdue') return 'text-base-danger font-semibold';
  if (dueState.kind === 'due_soon') return 'text-base-warn font-semibold';
  return 'text-base-muted';
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface TaskRowProps {
  projectId: string;
  assemblyId: string;
  task: Task;
  todayStr: string;
  canUpdateTask: boolean;
  isEditing: boolean;
  isFlashing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSetProgress: (projectId: string, assemblyId: string, taskId: string, pct: number) => void;
}

function TaskActionRow({
  projectId,
  assemblyId,
  task,
  todayStr,
  canUpdateTask,
  isEditing,
  isFlashing,
  onStartEdit,
  onCancelEdit,
  onSetProgress,
}: TaskRowProps) {
  const pct = Math.max(0, Math.min(100, Math.round(task.pct || 0)));
  const done = isTaskDone(task);
  const dueState = getDueState(task.endDate || task.finishDate, done, todayStr);

  const metaItems: Array<{ text: string; className?: string }> = [];
  if (task.isMilestone) metaItems.push({ text: 'Milestone', className: 'text-base-info font-medium' });
  if (task.assigned) metaItems.push({ text: task.assigned });
  if (task.workflowStatus === 'delayed' && !done) {
    metaItems.push({ text: 'Delayed', className: 'text-base-danger font-semibold' });
  }
  if (task.workflowStatus === 'verify' && !done) {
    metaItems.push({ text: 'Needs Verify', className: 'text-base-warn font-semibold' });
  }
  if (dueState.kind !== 'none' && dueState.label) {
    metaItems.push({ text: dueState.label, className: getDueTextClass(dueState) });
  }

  return (
    <div
      id={`task-row-${task.id}`}
      className={`px-3.5 sm:px-4 py-3 transition-colors duration-200 ${
        isFlashing ? 'bg-base-ok-dim' : 'hover:bg-base-surface2/50'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
        {/* Left: Task title & quiet inline metadata */}
        <div className="min-w-0 flex-1">
          <p
            className={`text-sm font-semibold leading-snug break-words ${
              done ? 'text-base-muted line-through decoration-base-muted/50' : 'text-base-text'
            }`}
          >
            {task.name}
          </p>
          {metaItems.length > 0 && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-muted tabular-nums">
              {metaItems.map((item, idx) => (
                <React.Fragment key={`${item.text}-${idx}`}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className={item.className}>{item.text}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        {/* Right: Progress bar + editable % + quick update controls */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex-1 sm:w-28 h-1.5 rounded-full bg-base-surface3 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${getProgressBarColor(pct)}`}
                style={{ width: `${pct}%` }}
              />
            </div>

            {isEditing && canUpdateTask ? (
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                defaultValue={pct}
                autoFocus
                onBlur={e => {
                  const val = parseInt(e.target.value, 10);
                  onSetProgress(projectId, assemblyId, task.id, isNaN(val) ? pct : val);
                  onCancelEdit();
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') onCancelEdit();
                }}
                className="w-16 px-2 py-1 bg-base-bg text-center font-mono tabular-nums text-xs font-bold border border-base-accent rounded-md outline-none text-base-text"
                id={`task-input-${task.id}`}
                aria-label={`Progress percentage for ${task.name}`}
              />
            ) : canUpdateTask ? (
              <button
                type="button"
                onClick={onStartEdit}
                title="Click to enter exact %"
                className={`w-14 px-2 py-1 font-mono tabular-nums text-xs font-bold border border-base-border rounded-md bg-base-surface2 hover:border-base-accent transition-colors cursor-pointer whitespace-nowrap shrink-0 ${getProgressTextColor(
                  pct
                )}`}
                id={`task-pct-btn-${task.id}`}
              >
                {pct}%
              </button>
            ) : (
              <span
                className={`w-14 px-2 py-1 text-center font-mono tabular-nums text-xs font-bold border border-base-border rounded-md bg-base-surface2 whitespace-nowrap shrink-0 ${getProgressTextColor(
                  pct
                )}`}
              >
                {pct}%
              </span>
            )}
          </div>

          {canUpdateTask && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSetProgress(projectId, assemblyId, task.id, pct - 10)}
                disabled={pct <= 0}
                className="px-2.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-condensed font-bold bg-base-surface2 border border-base-border rounded-lg hover:bg-base-surface3 text-base-muted2 hover:text-base-text transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 tabular-nums"
                title="Decrease by 10%"
              >
                −10%
              </button>
              <button
                type="button"
                onClick={() => onSetProgress(projectId, assemblyId, task.id, pct + 10)}
                disabled={pct >= 100}
                className="flex-1 sm:flex-none px-2.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-condensed font-bold bg-base-surface2 border border-base-border rounded-lg hover:bg-base-accent hover:text-base-accent-fg hover:border-base-accent text-base-text transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 tabular-nums"
                id={`task-add10-btn-${task.id}`}
              >
                +10%
              </button>
              <button
                type="button"
                onClick={() => onSetProgress(projectId, assemblyId, task.id, pct + 25)}
                disabled={pct >= 100}
                className="flex-1 sm:flex-none px-2.5 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-condensed font-bold bg-base-surface2 border border-base-border rounded-lg hover:bg-base-accent hover:text-base-accent-fg hover:border-base-accent text-base-text transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 tabular-nums"
                id={`task-add25-btn-${task.id}`}
              >
                +25%
              </button>
              <button
                type="button"
                onClick={() => onSetProgress(projectId, assemblyId, task.id, 100)}
                disabled={pct >= 100}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 text-xs font-condensed font-bold bg-base-ok-dim text-base-ok border border-base-ok/25 rounded-lg hover:bg-base-ok hover:text-white transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                id={`task-done-btn-${task.id}`}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>Done</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ProgressUpdateView({
  projects,
  onUpdateProject,
  currentUser,
  initialProjectId,
  initialAssemblyId,
  onConsumeInitialFocus,
}: ProgressUpdateViewProps) {
  const canUpdateTask = can(currentUser, 'updateTask');
  const todayStr = getLocalDateStr();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProgressStatusFilter>('open');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [focusFilter, setFocusFilter] = useState<TaskFocusFilter>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedAssemblyId, setSelectedAssemblyId] = useState<string | null>(null);
  const [editingTaskKey, setEditingTaskKey] = useState<string | null>(null);
  const [flashingTaskKeys, setFlashingTaskKeys] = useState<Set<string>>(() => new Set());
  const [confirmCompleteAll, setConfirmCompleteAll] = useState(false);

  // Undo & recent session updates
  const [activeUndo, setActiveUndo] = useState<ProgressUndoPayload | null>(null);
  const [recentUpdates, setRecentUpdates] = useState<ProgressUndoPayload[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Apply one-shot deep link focus (e.g. from QR Station)
  useEffect(() => {
    if (!initialProjectId) return;
    const exists = projects.some(p => p.id === initialProjectId && p.status !== 'completed' && !p.isArchived);
    if (exists) {
      setSelectedProjectId(initialProjectId);
      setSelectedAssemblyId(initialAssemblyId ?? null);
      setSearchQuery('');
      setFocusFilter('all');
      setAssigneeFilter('all');
    }
    onConsumeInitialFocus?.();
  }, [initialProjectId, initialAssemblyId, projects, onConsumeInitialFocus]);

  // Clear undo timeout on unmount
  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Distinct active locations for quick shop-floor scoping
  const availableLocations = useMemo(() => {
    const set = new Set<string>();
    projects.forEach(p => {
      if (p.status !== 'completed' && !p.isArchived && p.location) {
        set.add(p.location);
      }
    });
    return Array.from(set).sort();
  }, [projects]);

  const projectSummaries = useMemo(
    () => buildProjectProgressSummaries(projects, { statusFilter, locationFilter, todayStr }),
    [projects, statusFilter, locationFilter, todayStr]
  );

  // All active projects regardless of statusFilter so drill-down stays anchored after finishing last task
  const allActiveProjectSummaries = useMemo(
    () => buildProjectProgressSummaries(projects, { statusFilter: 'all', locationFilter: 'all', todayStr }),
    [projects, todayStr]
  );

  const selectedProjectSummary = useMemo(
    () =>
      selectedProjectId
        ? allActiveProjectSummaries.find(s => s.project.id === selectedProjectId) ?? null
        : null,
    [allActiveProjectSummaries, selectedProjectId]
  );

  const selectedAssemblySummary = useMemo(() => {
    if (!selectedProjectSummary || !selectedAssemblyId) return null;
    return (
      selectedProjectSummary.assemblies.find(a => a.assembly.id === selectedAssemblyId) ?? null
    );
  }, [selectedProjectSummary, selectedAssemblyId]);

  // Recover gracefully if selected project/assembly disappears externally
  useEffect(() => {
    if (selectedProjectId && !selectedProjectSummary) {
      setSelectedProjectId(null);
      setSelectedAssemblyId(null);
    } else if (selectedAssemblyId && !selectedAssemblySummary) {
      setSelectedAssemblyId(null);
    }
  }, [selectedProjectId, selectedProjectSummary, selectedAssemblyId, selectedAssemblySummary]);

  // Reset inline confirm & assignee filter when navigating between levels if assignee no longer exists
  useEffect(() => {
    setConfirmCompleteAll(false);
  }, [selectedProjectId, selectedAssemblyId]);

  const isSearching = searchQuery.trim().length > 0;

  const currentLevel: 'projects' | 'assemblies' | 'tasks' | 'search' = isSearching
    ? 'search'
    : selectedProjectSummary && selectedAssemblySummary
    ? 'tasks'
    : selectedProjectSummary
    ? 'assemblies'
    : 'projects';

  // Compute scoped assignees & focus filter counts based on current drill-down level
  const scopeCounts = useMemo(() => {
    let tasks: Task[] = [];
    if (currentLevel === 'tasks' && selectedAssemblySummary) {
      tasks = selectedAssemblySummary.assembly.tasks || [];
    } else if (currentLevel === 'assemblies' && selectedProjectSummary) {
      tasks = selectedProjectSummary.assemblies.flatMap(a => a.assembly.tasks || []);
    } else {
      tasks = projectSummaries.flatMap(p => p.assemblies.flatMap(a => a.assembly.tasks || []));
    }

    const assigneeSet = new Set<string>();
    let notStarted = 0;
    let inProgress = 0;
    let delayed = 0;
    let verify = 0;

    for (const t of tasks) {
      if (t.assigned && t.assigned.trim()) assigneeSet.add(t.assigned.trim());
      if (statusFilter === 'open' && isTaskDone(t)) continue;
      if (matchesTaskFocusFilter(t, 'delayed', assigneeFilter)) delayed++;
      if (matchesTaskFocusFilter(t, 'verify', assigneeFilter)) verify++;
      if (matchesTaskFocusFilter(t, 'not_started', assigneeFilter)) notStarted++;
      if (matchesTaskFocusFilter(t, 'in_progress', assigneeFilter)) inProgress++;
    }

    return {
      assignees: Array.from(assigneeSet).sort((a, b) => a.localeCompare(b)),
      notStarted,
      inProgress,
      delayed,
      verify,
    };
  }, [currentLevel, selectedAssemblySummary, selectedProjectSummary, projectSummaries, statusFilter, assigneeFilter]);

  // Reset invalid assignee filter when scope changes
  useEffect(() => {
    if (assigneeFilter !== 'all' && !scopeCounts.assignees.includes(assigneeFilter)) {
      setAssigneeFilter('all');
    }
  }, [scopeCounts.assignees, assigneeFilter]);

  const hasActiveFacetFilter = focusFilter !== 'all' || assigneeFilter !== 'all';

  // Filtered projects for Level 1
  const filteredProjectSummaries = useMemo(() => {
    if (!hasActiveFacetFilter) return projectSummaries;
    return projectSummaries.filter(summary =>
      summary.assemblies.some(a =>
        (a.assembly.tasks || []).some(t => {
          if (statusFilter === 'open' && isTaskDone(t)) return false;
          return matchesTaskFocusFilter(t, focusFilter, assigneeFilter);
        })
      )
    );
  }, [projectSummaries, hasActiveFacetFilter, statusFilter, focusFilter, assigneeFilter]);

  const groupedSearchResults = useMemo(
    () =>
      isSearching
        ? buildGroupedSearchResults(projects, searchQuery, {
            statusFilter,
            locationFilter,
            focusFilter,
            assigneeFilter,
            todayStr,
          })
        : [],
    [projects, searchQuery, statusFilter, locationFilter, focusFilter, assigneeFilter, todayStr, isSearching]
  );

  const totalOpenTasks = useMemo(
    () => projectSummaries.reduce((sum, p) => sum + p.openTasks, 0),
    [projectSummaries]
  );

  const totalSearchMatches = useMemo(
    () => groupedSearchResults.reduce((sum, g) => sum + g.totalMatchedTasks, 0),
    [groupedSearchResults]
  );

  // Sub-assemblies visible in Level 2
  const visibleAssemblies = useMemo(() => {
    if (!selectedProjectSummary) return [];
    return selectedProjectSummary.assemblies.filter(a => {
      if (a.totalTasks === 0) return false;
      if (statusFilter === 'open' && a.openTasks === 0) return false;
      if (hasActiveFacetFilter) {
        return (a.assembly.tasks || []).some(t => {
          if (statusFilter === 'open' && isTaskDone(t)) return false;
          return matchesTaskFocusFilter(t, focusFilter, assigneeFilter);
        });
      }
      return true;
    });
  }, [selectedProjectSummary, statusFilter, hasActiveFacetFilter, focusFilter, assigneeFilter]);

  // Sibling navigation list for Level 3 (Prev / Next Sub-Assy)
  const navAssemblies = useMemo(() => {
    if (!selectedProjectSummary) return [];
    return selectedProjectSummary.assemblies.filter(a => a.totalTasks > 0);
  }, [selectedProjectSummary]);

  const currentAsmIndex = useMemo(() => {
    if (!selectedAssemblyId) return -1;
    return navAssemblies.findIndex(a => a.assembly.id === selectedAssemblyId);
  }, [navAssemblies, selectedAssemblyId]);

  const prevAsm = currentAsmIndex > 0 ? navAssemblies[currentAsmIndex - 1] : null;
  const nextAsm =
    currentAsmIndex >= 0 && currentAsmIndex < navAssemblies.length - 1
      ? navAssemblies[currentAsmIndex + 1]
      : null;

  // Tasks visible inside Level 3
  const visibleTasks = useMemo(() => {
    if (!selectedAssemblySummary) return [];
    const tasks = selectedAssemblySummary.assembly.tasks || [];
    return tasks.filter(t => {
      if (statusFilter === 'open' && isTaskDone(t)) return false;
      return matchesTaskFocusFilter(t, focusFilter, assigneeFilter);
    });
  }, [selectedAssemblySummary, statusFilter, focusFilter, assigneeFilter]);

  const triggerFlash = (projectId: string, taskIds: string[]) => {
    const keys = taskIds.map(id => `${projectId}:${id}`);
    setFlashingTaskKeys(prev => {
      const next = new Set(prev);
      keys.forEach(k => next.add(k));
      return next;
    });
    setTimeout(() => {
      setFlashingTaskKeys(prev => {
        const next = new Set(prev);
        keys.forEach(k => next.delete(k));
        return next;
      });
    }, 600);
  };

  const pushUndoRecord = (payload: ProgressUndoPayload) => {
    setActiveUndo(payload);
    setRecentUpdates(prev => [payload, ...prev.filter(r => r.id !== payload.id)].slice(0, MAX_RECENT_UPDATES));
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setActiveUndo(curr => (curr?.id === payload.id ? null : curr));
    }, UNDO_TIMEOUT_MS);
  };

  const handleSetProgress = (
    projectId: string,
    assemblyId: string,
    taskId: string,
    rawPct: number
  ) => {
    const project = projects.find(p => p.id === projectId);
    if (!project) return;
    const result = applyTaskProgressUpdate(project, assemblyId, taskId, rawPct);
    if (!result || result.oldPct === result.nextPct) return;

    onUpdateProject(result.updated, {
      type: 'progress',
      action: `Quick Progress updated to ${result.nextPct}%`,
      asmName: result.assemblyName,
      task: result.taskName,
      oldP: result.oldPct,
      newP: result.nextPct,
    });
    triggerFlash(projectId, [taskId]);

    pushUndoRecord({
      id: `${Date.now()}-${taskId}`,
      projectId: project.id,
      projectName: project.name,
      assemblyId: result.assemblyId,
      assemblyName: result.assemblyName,
      label: `${result.taskName}: ${result.oldPct}% → ${result.nextPct}%`,
      items: [result.previousSnapshot],
      timestamp: new Date().toISOString(),
    });
  };

  const handleCompleteAssembly = () => {
    if (!selectedProjectSummary || !selectedAssemblySummary) return;
    const project = selectedProjectSummary.project;
    const asmId = selectedAssemblySummary.assembly.id;
    const result = applyAssemblyCompleteUpdate(project, asmId);
    if (!result) {
      setConfirmCompleteAll(false);
      return;
    }

    onUpdateProject(result.updated, {
      type: 'progress',
      action: `Marked sub-assembly complete (${result.updatedCount} tasks)`,
      asmName: result.assemblyName,
    });
    triggerFlash(
      project.id,
      result.previousSnapshots.map(s => s.taskId)
    );
    setConfirmCompleteAll(false);

    pushUndoRecord({
      id: `${Date.now()}-${asmId}`,
      projectId: project.id,
      projectName: project.name,
      assemblyId: asmId,
      assemblyName: result.assemblyName,
      label: `${result.assemblyName}: ${result.updatedCount} ${result.updatedCount === 1 ? 'task' : 'tasks'} marked done`,
      items: result.previousSnapshots,
      timestamp: new Date().toISOString(),
    });
  };

  const handleUndo = (payload: ProgressUndoPayload) => {
    const project = projects.find(p => p.id === payload.projectId);
    if (!project) {
      setActiveUndo(null);
      return;
    }
    const restored = applyUndoSnapshot(project, payload.items);
    if (!restored) return;

    onUpdateProject(restored.updated, {
      type: 'progress',
      action: `Undid Quick Progress (${payload.label})`,
      asmName: payload.assemblyName,
    });
    triggerFlash(
      project.id,
      payload.items.map(i => i.taskId)
    );
    setRecentUpdates(prev => prev.filter(r => r.id !== payload.id));
    setActiveUndo(curr => (curr?.id === payload.id ? null : curr));
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  };

  const handleDrillToProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    setSelectedAssemblyId(null);
    setSearchQuery('');
  };

  const handleDrillToAssembly = (projectId: string, assemblyId: string) => {
    setSelectedProjectId(projectId);
    setSelectedAssemblyId(assemblyId);
    setSearchQuery('');
  };

  const handleGoBack = () => {
    if (isSearching) {
      setSearchQuery('');
      return;
    }
    if (selectedAssemblyId) {
      setSelectedAssemblyId(null);
      return;
    }
    if (selectedProjectId) {
      setSelectedProjectId(null);
    }
  };

  const clearFacetFilters = () => {
    setFocusFilter('all');
    setAssigneeFilter('all');
  };

  const focusFilterOptions: Array<{
    key: TaskFocusFilter;
    label: string;
    count?: number;
    tone?: 'danger' | 'warn';
  }> = [
    { key: 'all', label: 'All Tasks' },
    { key: 'not_started', label: 'Not Started', count: scopeCounts.notStarted },
    { key: 'in_progress', label: 'In Progress', count: scopeCounts.inProgress },
    { key: 'delayed', label: 'Delayed', count: scopeCounts.delayed, tone: 'danger' },
    { key: 'verify', label: 'Needs Verify', count: scopeCounts.verify, tone: 'warn' },
  ];

  return (
    <div className="space-y-3.5 pb-16 sm:pb-6">
      {/* Header & Compact Control Bar */}
      <div
        className="bg-base-surface border border-base-border rounded-xl p-3.5 sm:p-4 shadow-card space-y-3"
        id="progress-header"
      >
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="h-5 w-5 text-base-accent shrink-0" />
            <div className="min-w-0">
              <h2 className="font-condensed font-extrabold uppercase text-base tracking-wider text-base-text leading-tight">
                Quick Progress
              </h2>
              <p className="text-xs text-base-muted tabular-nums">
                {isSearching
                  ? `${totalSearchMatches} matching ${totalSearchMatches === 1 ? 'task' : 'tasks'} across ${groupedSearchResults.length} ${groupedSearchResults.length === 1 ? 'project' : 'projects'}`
                  : `${projectSummaries.length} active ${projectSummaries.length === 1 ? 'project' : 'projects'} · ${totalOpenTasks} open ${totalOpenTasks === 1 ? 'task' : 'tasks'}`}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-none">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-base-muted pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search WO, sub-assy, task, or PIC..."
                className="w-full sm:w-60 pl-8 pr-8 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs text-base-text focus:border-base-accent outline-none"
                id="progress-search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Location Filter (shown only when multiple workshops exist) */}
              {availableLocations.length > 1 && (
                <select
                  value={locationFilter}
                  onChange={e => {
                    setLocationFilter(e.target.value);
                    setSelectedProjectId(null);
                    setSelectedAssemblyId(null);
                  }}
                  className="flex-1 sm:flex-none px-2.5 py-1.5 bg-base-surface2 border border-base-border rounded-lg text-xs font-medium text-base-text outline-none focus:border-base-accent cursor-pointer"
                  aria-label="Filter by location"
                >
                  <option value="all">All Locations</option>
                  {availableLocations.map(loc => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              )}

              {/* Open Only / All Segmented Control */}
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-base-surface2 border border-base-border rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setStatusFilter('open')}
                  className={`px-2.5 py-1 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    statusFilter === 'open'
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    statusFilter === 'all'
                      ? 'bg-base-accent text-base-accent-fg'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  All
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Status Focus Strip + PIC Filter */}
        <div className="pt-2.5 border-t border-base-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-nowrap pb-0.5 sm:pb-0">
            {focusFilterOptions.map(opt => {
              const isActive = focusFilter === opt.key;
              const isZero = opt.count === 0 && opt.key !== 'all';
              const activeClass =
                opt.tone === 'danger'
                  ? 'bg-base-danger text-white border-base-danger'
                  : opt.tone === 'warn'
                  ? 'bg-base-warn text-white border-base-warn'
                  : 'bg-base-text text-base-surface border-base-text';
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFocusFilter(opt.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-condensed font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? activeClass
                      : isZero
                      ? 'bg-transparent border-transparent text-base-muted/60 hover:text-base-muted'
                      : 'bg-base-surface2 border-base-border text-base-muted2 hover:text-base-text hover:border-base-border2'
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.count !== undefined && (
                    <span
                      className={`font-mono tabular-nums text-[11px] ${
                        isActive
                          ? 'opacity-90'
                          : opt.tone === 'danger' && opt.count > 0
                          ? 'text-base-danger'
                          : opt.tone === 'warn' && opt.count > 0
                          ? 'text-base-warn'
                          : 'opacity-70'
                      }`}
                    >
                      {opt.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {scopeCounts.assignees.length > 0 && (
              <select
                value={assigneeFilter}
                onChange={e => setAssigneeFilter(e.target.value)}
                className="flex-1 sm:flex-none px-2.5 py-1 bg-base-surface2 border border-base-border rounded-md text-xs font-medium text-base-text outline-none focus:border-base-accent cursor-pointer max-w-[190px]"
                aria-label="Filter by assigned person"
              >
                <option value="all">All PICs ({scopeCounts.assignees.length})</option>
                {scopeCounts.assignees.map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFacetFilter && (
              <button
                type="button"
                onClick={clearFacetFilters}
                className="text-xs font-medium text-base-accent hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}

            {recentUpdates.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRecent(prev => !prev)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showRecent
                    ? 'bg-base-accent-dim text-base-accent border-base-accent/30'
                    : 'bg-base-surface2 border-base-border text-base-muted2 hover:text-base-text'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span className="tabular-nums">Recent ({recentUpdates.length})</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${showRecent ? 'rotate-180' : ''}`}
                />
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Session Recent Updates Strip */}
        {showRecent && recentUpdates.length > 0 && (
          <div className="pt-2.5 border-t border-base-border">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-condensed font-bold uppercase tracking-wider text-base-muted">
                Recent Updates This Session
              </span>
              <button
                type="button"
                onClick={() => {
                  setRecentUpdates([]);
                  setShowRecent(false);
                }}
                className="text-[11px] text-base-muted hover:text-base-text cursor-pointer"
              >
                Clear history
              </button>
            </div>
            <div className="divide-y divide-base-border/70 border border-base-border rounded-lg overflow-hidden bg-base-surface2/40">
              {recentUpdates.map(item => (
                <div
                  key={item.id}
                  className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleDrillToAssembly(item.projectId, item.assemblyId);
                      setShowRecent(false);
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <p className="font-semibold text-base-text group-hover:text-base-accent truncate">
                      {item.label}
                    </p>
                    <p className="text-base-muted truncate tabular-nums">
                      {formatShortTime(item.timestamp)} · {item.projectName} · {item.assemblyName}
                    </p>
                  </button>
                  {canUpdateTask && (
                    <button
                      type="button"
                      onClick={() => handleUndo(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-base-border bg-base-surface text-base-text hover:border-base-accent hover:text-base-accent font-condensed font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Undo</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Contextual Breadcrumb Bar (Level 2 & Level 3) */}
      {(currentLevel === 'assemblies' || currentLevel === 'tasks') && selectedProjectSummary && (
        <div className="flex flex-wrap items-center gap-1.5 px-1 text-xs">
          <button
            type="button"
            onClick={handleGoBack}
            className="inline-flex items-center gap-1 px-2 py-1 mr-1 rounded-md bg-base-surface border border-base-border text-base-text hover:bg-base-surface2 font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedProjectId(null);
              setSelectedAssemblyId(null);
            }}
            className="text-base-muted hover:text-base-accent font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            All Projects
          </button>

          <ChevronRight className="h-3.5 w-3.5 text-base-muted shrink-0" />

          <button
            type="button"
            onClick={() => setSelectedAssemblyId(null)}
            className={`transition-colors cursor-pointer truncate max-w-[200px] sm:max-w-xs ${
              currentLevel === 'assemblies'
                ? 'text-base-text font-semibold'
                : 'text-base-muted hover:text-base-accent font-medium'
            }`}
          >
            {selectedProjectSummary.project.client
              ? `${selectedProjectSummary.project.client} · ${selectedProjectSummary.project.name}`
              : selectedProjectSummary.project.name}
          </button>

          {selectedAssemblySummary && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-base-muted shrink-0" />
              <span className="text-base-text font-semibold truncate max-w-[220px] sm:max-w-sm">
                {selectedAssemblySummary.assembly.name}
              </span>
            </>
          )}
        </div>
      )}

      {/* SEARCH MODE — Grouped by Project → Sub-Assy */}
      {currentLevel === 'search' && (
        <div className="space-y-3 drilldown-enter">
          {groupedSearchResults.length === 0 ? (
            <div
              className="bg-base-surface border border-base-border border-dashed rounded-xl p-10 text-center text-base-muted"
              id="progress-empty-state"
            >
              <Search className="h-8 w-8 mx-auto mb-2.5 text-base-muted/60" />
              <p className="text-sm font-semibold text-base-text">No matching tasks found</p>
              <p className="text-xs mt-1">
                {hasActiveFacetFilter || statusFilter === 'open'
                  ? 'Try resetting your filters or switching to All to include completed tasks.'
                  : 'Check the WO number, sub-assembly name, task keyword, or PIC.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFacetFilter && (
                  <button
                    type="button"
                    onClick={clearFacetFilters}
                    className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
                {statusFilter === 'open' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                  >
                    Include Completed
                  </button>
                )}
              </div>
            </div>
          ) : (
            groupedSearchResults.map(group => (
              <div
                key={group.project.id}
                className="bg-base-surface border border-base-border rounded-xl shadow-card overflow-hidden"
                id={`project-group-${group.project.id}`}
              >
                <div className="px-4 py-3 bg-base-surface2 border-b border-base-border flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-muted tabular-nums">
                      {group.project.client && (
                        <span className="font-mono font-semibold text-base-accent">
                          {group.project.client}
                        </span>
                      )}
                      {group.project.location && (
                        <>
                          {group.project.client && <span aria-hidden="true">·</span>}
                          <span>{group.project.location}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{group.projectPct}% total</span>
                      {group.projectDueState.kind !== 'none' && group.projectDueState.label && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={getDueTextClass(group.projectDueState)}>
                            {group.projectDueState.label}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="font-condensed font-extrabold uppercase text-sm tracking-wide text-base-text truncate">
                      {group.project.name}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDrillToProject(group.project.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-base-surface border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Sub-Assys</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="divide-y divide-base-border">
                  {group.assemblies.map(asmGroup => (
                    <div key={asmGroup.assembly.id}>
                      <div className="px-4 py-2 bg-base-surface2/40 flex items-center justify-between gap-2 border-b border-base-border/60">
                        <button
                          type="button"
                          onClick={() =>
                            handleDrillToAssembly(group.project.id, asmGroup.assembly.id)
                          }
                          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-left group cursor-pointer"
                        >
                          <Wrench className="h-3.5 w-3.5 text-base-muted group-hover:text-base-accent shrink-0" />
                          <span className="text-xs font-condensed font-bold uppercase tracking-wider text-base-text group-hover:text-base-accent truncate">
                            {asmGroup.assembly.name}
                          </span>
                          <span className="text-xs text-base-muted font-mono tabular-nums whitespace-nowrap shrink-0">
                            {asmGroup.pct}% · {asmGroup.doneTasks}/{asmGroup.totalTasks}
                          </span>
                          {asmGroup.dueState.kind !== 'none' && asmGroup.dueState.label && (
                            <span
                              className={`text-xs whitespace-nowrap shrink-0 ${getDueTextClass(
                                asmGroup.dueState
                              )}`}
                            >
                              · {asmGroup.dueState.label}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDrillToAssembly(group.project.id, asmGroup.assembly.id)
                          }
                          className="text-xs font-medium text-base-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Open
                        </button>
                      </div>

                      <div className="divide-y divide-base-border/70">
                        {asmGroup.tasks.map(task => {
                          const key = `${group.project.id}:${task.id}`;
                          return (
                            <TaskActionRow
                              key={key}
                              projectId={group.project.id}
                              assemblyId={asmGroup.assembly.id}
                              task={task}
                              todayStr={todayStr}
                              canUpdateTask={canUpdateTask}
                              isEditing={editingTaskKey === key}
                              isFlashing={flashingTaskKeys.has(key)}
                              onStartEdit={() => setEditingTaskKey(key)}
                              onCancelEdit={() => setEditingTaskKey(null)}
                              onSetProgress={handleSetProgress}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* LEVEL 1 — Select Project / WO */}
      {currentLevel === 'projects' && (
        <div className="drilldown-enter">
          {filteredProjectSummaries.length === 0 ? (
            <div
              className="bg-base-surface border border-base-border border-dashed rounded-xl p-12 text-center text-base-muted"
              id="progress-empty-state"
            >
              <CheckCircle2 className="h-9 w-9 mx-auto mb-2.5 text-base-ok/70" />
              <p className="text-sm font-semibold text-base-text">
                {hasActiveFacetFilter
                  ? 'No projects match the selected filter'
                  : statusFilter === 'open'
                  ? 'All active project tasks are complete'
                  : 'No active projects with tasks'}
              </p>
              <p className="text-xs mt-1">
                {hasActiveFacetFilter
                  ? 'Reset the status or PIC filter to view all active projects.'
                  : statusFilter === 'open'
                  ? 'Switch to All to review completed tasks.'
                  : 'Add assemblies and tasks in Projects to start tracking progress.'}
              </p>
              {hasActiveFacetFilter && (
                <button
                  type="button"
                  onClick={clearFacetFilters}
                  className="mt-3 px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredProjectSummaries.map(summary => {
                const {
                  project,
                  pct,
                  openTasks,
                  doneTasks,
                  totalTasks,
                  openAssemblies,
                  totalAssemblies,
                  delayedTasks,
                  verifyTasks,
                  overdueAssemblies,
                  dueState,
                } = summary;

                return (
                  <button
                    key={project.id}
                    type="button"
                    id={`project-group-${project.id}`}
                    onClick={() => handleDrillToProject(project.id)}
                    className="text-left bg-base-surface border border-base-border rounded-xl p-4 shadow-card hover:border-base-accent/55 hover:bg-base-surface2/40 transition-colors cursor-pointer flex flex-col justify-between gap-3 group"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 text-xs text-base-muted">
                          {project.client && (
                            <span className="font-mono font-semibold text-base-accent truncate">
                              {project.client}
                            </span>
                          )}
                          {project.client && project.location && (
                            <span aria-hidden="true">·</span>
                          )}
                          {project.location && <span className="truncate">{project.location}</span>}
                        </div>
                        <span
                          className={`font-mono tabular-nums text-lg font-extrabold leading-none shrink-0 ${getProgressTextColor(
                            pct
                          )}`}
                        >
                          {pct}%
                        </span>
                      </div>

                      <h3 className="font-condensed font-extrabold uppercase text-base tracking-wide text-base-text group-hover:text-base-accent transition-colors line-clamp-2 leading-snug">
                        {project.name}
                      </h3>
                    </div>

                    <div className="space-y-2">
                      <div className="h-1.5 w-full rounded-full bg-base-surface3 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                            pct
                          )}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-base-muted tabular-nums">
                        <div className="min-w-0 truncate">
                          <span>
                            {openAssemblies > 0
                              ? `${openAssemblies}/${totalAssemblies} sub-assy · ${openTasks} left`
                              : `${doneTasks}/${totalTasks} complete`}
                          </span>
                          {dueState.kind !== 'none' && dueState.label && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className={getDueTextClass(dueState)}>{dueState.label}</span>
                            </>
                          )}
                        </div>
                        <ChevronRight className="h-4 w-4 text-base-muted group-hover:text-base-accent group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>

                      {(delayedTasks > 0 || verifyTasks > 0 || overdueAssemblies > 0) && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums pt-0.5">
                          {delayedTasks > 0 && (
                            <span className="inline-flex items-center gap-1 text-base-danger font-semibold">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {delayedTasks} delayed
                            </span>
                          )}
                          {verifyTasks > 0 && (
                            <span className="text-base-warn font-semibold">
                              {verifyTasks} needs verify
                            </span>
                          )}
                          {overdueAssemblies > 0 && (
                            <span className="inline-flex items-center gap-1 text-base-danger font-medium">
                              <Clock className="h-3 w-3 shrink-0" />
                              {overdueAssemblies} sub-assy overdue
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* LEVEL 2 — Select Sub-Assembly inside selected Project */}
      {currentLevel === 'assemblies' && selectedProjectSummary && (
        <div className="space-y-3 drilldown-enter">
          {/* Selected Project Summary Banner */}
          <div className="bg-base-surface border border-base-border rounded-xl p-4 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-muted tabular-nums">
                {selectedProjectSummary.project.client && (
                  <span className="font-mono font-semibold text-base-accent">
                    {selectedProjectSummary.project.client}
                  </span>
                )}
                {selectedProjectSummary.project.location && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{selectedProjectSummary.project.location}</span>
                  </>
                )}
                {selectedProjectSummary.dueState.kind !== 'none' &&
                  selectedProjectSummary.dueState.label && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={getDueTextClass(selectedProjectSummary.dueState)}>
                        {selectedProjectSummary.dueState.label}
                      </span>
                    </>
                  )}
              </div>
              <h3 className="font-condensed font-extrabold uppercase text-lg tracking-wide text-base-text truncate">
                {selectedProjectSummary.project.name}
              </h3>
            </div>

            <div className="flex items-center gap-3 shrink-0 sm:min-w-[210px]">
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between text-xs text-base-muted tabular-nums">
                  <span>
                    {selectedProjectSummary.doneTasks}/{selectedProjectSummary.totalTasks} tasks done
                  </span>
                  <span
                    className={`font-mono font-bold ${getProgressTextColor(
                      selectedProjectSummary.pct
                    )}`}
                  >
                    {selectedProjectSummary.pct}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                      selectedProjectSummary.pct
                    )}`}
                    style={{ width: `${selectedProjectSummary.pct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Sub-Assembly Grid */}
          {visibleAssemblies.length === 0 ? (
            <div className="bg-base-surface border border-base-border border-dashed rounded-xl p-10 text-center text-base-muted">
              <FolderOpen className="h-8 w-8 mx-auto mb-2.5 text-base-ok/70" />
              <p className="text-sm font-semibold text-base-text">
                {hasActiveFacetFilter
                  ? 'No sub-assemblies match the selected filter'
                  : statusFilter === 'open'
                  ? 'All sub-assemblies in this project are complete'
                  : 'No sub-assemblies with tasks found'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFacetFilter && (
                  <button
                    type="button"
                    onClick={clearFacetFilters}
                    className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
                {!hasActiveFacetFilter &&
                  statusFilter === 'open' &&
                  selectedProjectSummary.totalTasks > 0 && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter('all')}
                      className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                    >
                      Show All Sub-Assemblies
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setSelectedProjectId(null)}
                  className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                >
                  Back to Projects
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleAssemblies.map(asmSummary => {
                const {
                  assembly,
                  pct,
                  doneTasks,
                  totalTasks,
                  openTasks,
                  delayedCount,
                  verifyCount,
                  dueState,
                  status,
                } = asmSummary;
                const statusMeta = getStatusMeta(status);

                return (
                  <button
                    key={assembly.id}
                    type="button"
                    onClick={() => setSelectedAssemblyId(assembly.id)}
                    className="text-left bg-base-surface border border-base-border rounded-xl p-4 shadow-card hover:border-base-accent/55 hover:bg-base-surface2/40 transition-colors cursor-pointer flex flex-col justify-between gap-3 group"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className={`font-medium ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                          {dueState.kind !== 'none' && dueState.label && (
                            <>
                              <span aria-hidden="true" className="text-base-muted">
                                ·
                              </span>
                              <span className={`tabular-nums ${getDueTextClass(dueState)}`}>
                                {dueState.label}
                              </span>
                            </>
                          )}
                        </div>
                        <h4 className="font-condensed font-extrabold uppercase text-base tracking-wide text-base-text group-hover:text-base-accent transition-colors leading-snug break-words">
                          {assembly.name}
                        </h4>
                        {assembly.notes && (
                          <p className="text-xs text-base-muted line-clamp-1">{assembly.notes}</p>
                        )}
                      </div>

                      <span
                        className={`font-mono tabular-nums text-lg font-extrabold leading-none shrink-0 ${getProgressTextColor(
                          pct
                        )}`}
                      >
                        {pct}%
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="h-1.5 w-full rounded-full bg-base-surface3 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                            pct
                          )}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-base-muted tabular-nums">
                        <span className="truncate">
                          {doneTasks}/{totalTasks} done
                          {openTasks > 0 ? ` · ${openTasks} left` : ''}
                          {delayedCount > 0 ? (
                            <span className="text-base-danger font-semibold">
                              {' '}
                              · {delayedCount} delayed
                            </span>
                          ) : verifyCount > 0 ? (
                            <span className="text-base-warn font-semibold">
                              {' '}
                              · {verifyCount} verify
                            </span>
                          ) : null}
                        </span>
                        <ChevronRight className="h-4 w-4 text-base-muted group-hover:text-base-accent group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* LEVEL 3 — Task Update Workspace inside selected Sub-Assembly */}
      {currentLevel === 'tasks' && selectedProjectSummary && selectedAssemblySummary && (
        <div className="space-y-3 drilldown-enter">
          {/* Sub-Assy Header Card */}
          <div className="bg-base-surface border border-base-border rounded-xl p-4 shadow-card space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-muted tabular-nums">
                  <span
                    className={`font-medium ${getStatusMeta(selectedAssemblySummary.status).className}`}
                  >
                    {getStatusMeta(selectedAssemblySummary.status).label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedAssemblySummary.doneTasks}/{selectedAssemblySummary.totalTasks} tasks done
                  </span>
                  {selectedAssemblySummary.dueState.kind !== 'none' &&
                    selectedAssemblySummary.dueState.label && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={getDueTextClass(selectedAssemblySummary.dueState)}>
                          {selectedAssemblySummary.dueState.label}
                        </span>
                      </>
                    )}
                </div>
                <h3 className="font-condensed font-extrabold uppercase text-lg tracking-wide text-base-text leading-tight break-words">
                  {selectedAssemblySummary.assembly.name}
                </h3>
                {selectedAssemblySummary.assembly.notes && (
                  <p className="text-xs text-base-muted">{selectedAssemblySummary.assembly.notes}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-mono tabular-nums text-2xl font-extrabold leading-none ${getProgressTextColor(
                    selectedAssemblySummary.pct
                  )}`}
                >
                  {selectedAssemblySummary.pct}%
                </span>

                {canUpdateTask && selectedAssemblySummary.openTasks > 0 && (
                  confirmCompleteAll ? (
                    <div className="inline-flex items-center gap-1.5 ml-2">
                      <button
                        type="button"
                        onClick={handleCompleteAssembly}
                        className="px-3 py-1.5 rounded-lg bg-base-ok text-white text-xs font-condensed font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                      >
                        Confirm ({selectedAssemblySummary.openTasks})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCompleteAll(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-muted hover:text-base-text cursor-pointer whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCompleteAll(true)}
                      className="ml-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-base-ok-dim text-base-ok border border-base-ok/25 text-xs font-condensed font-bold uppercase tracking-wider hover:bg-base-ok hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Mark All Done</span>
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-base-surface3 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor(
                  selectedAssemblySummary.pct
                )}`}
                style={{ width: `${selectedAssemblySummary.pct}%` }}
              />
            </div>
          </div>

          {/* Focused Task List */}
          {visibleTasks.length === 0 ? (
            <div className="bg-base-surface border border-base-border border-dashed rounded-xl p-10 text-center text-base-muted">
              <CheckCircle2 className="h-9 w-9 mx-auto mb-2.5 text-base-ok/70" />
              <p className="text-sm font-semibold text-base-text">
                {selectedAssemblySummary.totalTasks === 0
                  ? 'This sub-assembly has no tasks yet'
                  : hasActiveFacetFilter
                  ? 'No tasks match the selected filter'
                  : 'All tasks in this sub-assembly are complete'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFacetFilter && (
                  <button
                    type="button"
                    onClick={clearFacetFilters}
                    className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
                {!hasActiveFacetFilter &&
                  selectedAssemblySummary.totalTasks > 0 &&
                  statusFilter === 'open' && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter('all')}
                      className="px-3 py-1.5 rounded-lg bg-base-surface2 border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent cursor-pointer"
                    >
                      Show All Tasks
                    </button>
                  )}
                {nextAsm && (
                  <button
                    type="button"
                    onClick={() => setSelectedAssemblyId(nextAsm.assembly.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-base-accent text-base-accent-fg text-xs font-condensed font-bold uppercase cursor-pointer"
                  >
                    <span>Next: {nextAsm.assembly.name}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-base-surface border border-base-border rounded-xl shadow-card overflow-hidden divide-y divide-base-border">
              {visibleTasks.map(task => {
                const key = `${selectedProjectSummary.project.id}:${task.id}`;
                return (
                  <TaskActionRow
                    key={key}
                    projectId={selectedProjectSummary.project.id}
                    assemblyId={selectedAssemblySummary.assembly.id}
                    task={task}
                    todayStr={todayStr}
                    canUpdateTask={canUpdateTask}
                    isEditing={editingTaskKey === key}
                    isFlashing={flashingTaskKeys.has(key)}
                    onStartEdit={() => setEditingTaskKey(key)}
                    onCancelEdit={() => setEditingTaskKey(null)}
                    onSetProgress={handleSetProgress}
                  />
                );
              })}
            </div>
          )}

          {/* Prev / Next Sub-Assembly Footer Navigation */}
          {(prevAsm || nextAsm) && (
            <div className="flex items-center justify-between gap-2 pt-1">
              {prevAsm ? (
                <button
                  type="button"
                  onClick={() => setSelectedAssemblyId(prevAsm.assembly.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-base-surface border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent transition-colors cursor-pointer min-w-0 max-w-[48%]"
                >
                  <ChevronLeft className="h-4 w-4 shrink-0 text-base-muted" />
                  <span className="truncate">{prevAsm.assembly.name}</span>
                </button>
              ) : (
                <span />
              )}

              {nextAsm && (
                <button
                  type="button"
                  onClick={() => setSelectedAssemblyId(nextAsm.assembly.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-base-surface border border-base-border text-xs font-condensed font-bold uppercase text-base-text hover:border-base-accent transition-colors cursor-pointer min-w-0 max-w-[48%]"
                >
                  <span className="truncate">{nextAsm.assembly.name}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-base-muted" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating Instant Undo Bar */}
      {activeUndo && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md bg-base-surface border border-base-border2 rounded-xl shadow-elevated px-3.5 py-2.5 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-base-text truncate">{activeUndo.label}</p>
            <p className="text-[11px] text-base-muted truncate">{activeUndo.assemblyName}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleUndo(activeUndo)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-base-accent text-base-accent-fg text-xs font-condensed font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveUndo(null);
                if (undoTimerRef.current) {
                  clearTimeout(undoTimerRef.current);
                  undoTimerRef.current = null;
                }
              }}
              aria-label="Dismiss undo notification"
              className="p-1 text-base-muted hover:text-base-text cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
