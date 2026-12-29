import { describe, expect, it } from 'vitest';
import { Project } from '../../types';
import {
  applyAssemblyCompleteUpdate,
  applyTaskProgressUpdate,
  applyUndoSnapshot,
  buildGroupedSearchResults,
  buildProjectProgressSummaries,
  getDueState,
  matchesTaskFocusFilter,
} from '../progressDrilldownUtils';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'Hopper Assembly',
    client: 'WO-101',
    status: 'active',
    category: 'Manufacturing',
    location: 'Workshop 1',
    created: '2026-01-01',
    due: '2026-06-15',
    assemblies: [
      {
        id: 'a1',
        name: 'Base Frame',
        finish: '2026-06-08',
        tasks: [
          { id: 't1', name: 'Cut steel plate', pct: 100, done: true },
          {
            id: 't2',
            name: 'Tack welding',
            pct: 50,
            done: false,
            assigned: 'Budi',
            workflowStatus: 'delayed',
          },
        ],
      },
      {
        id: 'a2',
        name: 'Side Chute',
        finish: '2026-06-12',
        tasks: [{ id: 't3', name: 'Roll plate', pct: 100, done: true }],
      },
    ],
    ...overrides,
  };
}

describe('progressDrilldownUtils', () => {
  it('computes due/overdue states accurately using local YYYY-MM-DD dates', () => {
    expect(getDueState('2026-06-08', false, '2026-06-10')).toEqual({
      kind: 'overdue',
      daysDiff: -2,
      label: 'Overdue 2d',
    });
    expect(getDueState('2026-06-10', false, '2026-06-10')).toEqual({
      kind: 'due_soon',
      daysDiff: 0,
      label: 'Due today',
    });
    expect(getDueState('2026-06-13', false, '2026-06-10')).toEqual({
      kind: 'due_soon',
      daysDiff: 3,
      label: 'Due in 3d',
    });
    expect(getDueState('2026-06-20', false, '2026-06-10').kind).toBe('on_time');
    expect(getDueState('2026-06-08', true, '2026-06-10').kind).toBe('none');
  });

  it('summarizes projects, sub-assemblies, delayed counts, and overdue counts', () => {
    const p1 = makeProject();
    const pDone = makeProject({
      id: 'p2',
      name: 'Done Project',
      client: 'WO-102',
      assemblies: [
        {
          id: 'a3',
          name: 'Cover',
          tasks: [{ id: 't4', name: 'Paint', pct: 100, done: true }],
        },
      ],
    });
    const pArchived = makeProject({ id: 'p3', isArchived: true });

    const openSummaries = buildProjectProgressSummaries([p1, pDone, pArchived], {
      statusFilter: 'open',
      todayStr: '2026-06-10',
    });
    expect(openSummaries).toHaveLength(1);
    expect(openSummaries[0].project.id).toBe('p1');
    expect(openSummaries[0].openAssemblies).toBe(1);
    expect(openSummaries[0].openTasks).toBe(1);
    expect(openSummaries[0].doneTasks).toBe(2);
    expect(openSummaries[0].delayedTasks).toBe(1);
    expect(openSummaries[0].overdueAssemblies).toBe(1);
    expect(openSummaries[0].assignees).toEqual(['Budi']);

    const baseFrame = openSummaries[0].assemblies[0];
    expect(baseFrame.status).toBe('in_progress');
    expect(baseFrame.pct).toBe(75);
    expect(baseFrame.dueState.kind).toBe('overdue');
  });

  it('filters tasks by workflow focus state and assigned PIC', () => {
    const delayedTask = { id: '1', name: 'Weld', pct: 30, done: false, workflowStatus: 'delayed' as const, assigned: 'Budi' };
    const verifyTask = { id: '2', name: 'Check', pct: 80, done: false, workflowStatus: 'verify' as const, assigned: 'Sari' };
    const notStartedTask = { id: '3', name: 'Prep', pct: 0, done: false, assigned: 'Budi' };

    expect(matchesTaskFocusFilter(delayedTask, 'delayed', 'all')).toBe(true);
    expect(matchesTaskFocusFilter(delayedTask, 'delayed', 'Budi')).toBe(true);
    expect(matchesTaskFocusFilter(delayedTask, 'delayed', 'Sari')).toBe(false);
    expect(matchesTaskFocusFilter(verifyTask, 'verify', 'all')).toBe(true);
    expect(matchesTaskFocusFilter(notStartedTask, 'not_started', 'all')).toBe(true);
    expect(matchesTaskFocusFilter(notStartedTask, 'in_progress', 'all')).toBe(false);
    expect(matchesTaskFocusFilter(delayedTask, 'in_progress', 'all')).toBe(true);
  });

  it('groups search results by project/sub-assy and respects location & focus filters', () => {
    const p1 = makeProject({ location: 'Workshop 1' });
    const p2 = makeProject({
      id: 'p2',
      name: 'Conveyor Guard',
      client: 'WO-202',
      location: 'Workshop 2',
      assemblies: [
        {
          id: 'a20',
          name: 'Guard Frame',
          tasks: [{ id: 't20', name: 'Finish welding', pct: 20, done: false }],
        },
      ],
    });

    const byTask = buildGroupedSearchResults([p1, p2], 'welding', {
      statusFilter: 'open',
      todayStr: '2026-06-10',
    });
    expect(byTask).toHaveLength(2);
    expect(byTask[0].assemblies[0].assembly.name).toBe('Base Frame');

    const byDelayed = buildGroupedSearchResults([p1, p2], 'welding', {
      statusFilter: 'open',
      focusFilter: 'delayed',
      todayStr: '2026-06-10',
    });
    expect(byDelayed).toHaveLength(1);
    expect(byDelayed[0].project.id).toBe('p1');

    const byLoc = buildGroupedSearchResults([p1, p2], 'welding', {
      statusFilter: 'open',
      locationFilter: 'Workshop 2',
      todayStr: '2026-06-10',
    });
    expect(byLoc).toHaveLength(1);
    expect(byLoc[0].project.id).toBe('p2');
  });

  it('updates task progress, completes sub-assembly, and restores exact state via undo snapshot', () => {
    const p1 = makeProject();

    const updatedSingle = applyTaskProgressUpdate(p1, 'a1', 't2', 120);
    expect(updatedSingle).not.toBeNull();
    expect(updatedSingle?.oldPct).toBe(50);
    expect(updatedSingle?.nextPct).toBe(100);
    expect(updatedSingle?.updated.assemblies[0].tasks[1].done).toBe(true);
    expect(updatedSingle?.updated.assemblies[0].tasks[1].workflowStatus).toBe('complete');

    // Undo restores exact previous pct, done flag, and 'delayed' workflow status
    const undoneSingle = applyUndoSnapshot(updatedSingle!.updated, [updatedSingle!.previousSnapshot]);
    expect(undoneSingle?.restoredCount).toBe(1);
    expect(undoneSingle?.updated.assemblies[0].tasks[1].pct).toBe(50);
    expect(undoneSingle?.updated.assemblies[0].tasks[1].done).toBe(false);
    expect(undoneSingle?.updated.assemblies[0].tasks[1].workflowStatus).toBe('delayed');

    // Mark All Done + Undo
    const completedAsm = applyAssemblyCompleteUpdate(p1, 'a1');
    expect(completedAsm?.updatedCount).toBe(1);
    expect(completedAsm?.updated.assemblies[0].tasks.every(t => t.pct === 100 && t.done)).toBe(true);

    const undoneAsm = applyUndoSnapshot(completedAsm!.updated, completedAsm!.previousSnapshots);
    expect(undoneAsm?.restoredCount).toBe(1);
    expect(undoneAsm?.updated.assemblies[0].tasks[1].pct).toBe(50);
    expect(undoneAsm?.updated.assemblies[0].tasks[1].workflowStatus).toBe('delayed');
  });
});
