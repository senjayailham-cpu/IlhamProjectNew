import { Employee, Project, TimesheetEntry } from '../types';
import { getDefaultCategoryForPosition } from './timesheetCategories';

/**
 * Normalizes a string for case-insensitive trimmed comparison.
 */
function norm(v?: string | null): string {
  return (v || '').trim().toLowerCase();
}

/**
 * Checks if a TimesheetEntry belongs to a given Project by projectId, client (WO), gaNumber, or name.
 */
export function matchesProjectEntry(entry: TimesheetEntry, project: Project): boolean {
  if (entry.projectId && entry.projectId === project.id) return true;
  const wo = norm(entry.workOrder);
  if (!wo) return false;
  const candidates = [project.client, project.gaNumber, project.name]
    .map(norm)
    .filter(Boolean);
  return candidates.includes(wo);
}

/**
 * Resolves the matching Project for a workOrder string (checks client, gaNumber, then name).
 */
export function findProjectByWoQuery(wo: string | undefined | null, projects: Project[]): Project | null {
  const q = norm(wo);
  if (!q) return null;
  return (
    projects.find(p => norm(p.client) === q) ||
    projects.find(p => norm(p.gaNumber) === q) ||
    projects.find(p => norm(p.name) === q) ||
    null
  );
}

/**
 * Resolves the matching Project for a TimesheetEntry (prefers projectId, then WO matching).
 */
export function findProjectForTimesheet(entry: TimesheetEntry, projects: Project[]): Project | null {
  if (entry.projectId) {
    const byId = projects.find(p => p.id === entry.projectId);
    if (byId) return byId;
  }
  return findProjectByWoQuery(entry.workOrder, projects);
}

/**
 * Validates a draft row in TimesheetModal.
 * - Absent & Leave rows are valid with 0 hours and empty workOrder.
 * - Present & Late rows require a non-empty workOrder and positive hours (<= 24).
 */
export function isTimesheetDraftRowValid(row: {
  included: boolean;
  status: 'present' | 'late' | 'absent' | 'leave';
  workOrder: string;
  totalHours: string | number;
}): boolean {
  if (!row.included) return false;
  const rawHrs = typeof row.totalHours === 'string' ? row.totalHours.trim() : String(row.totalHours);
  const parsedHrs = rawHrs === '' ? 0 : Number(rawHrs);
  if (!Number.isFinite(parsedHrs) || parsedHrs < 0 || parsedHrs > 24) return false;

  if (row.status === 'absent' || row.status === 'leave') {
    return true;
  }
  return row.workOrder.trim().length > 0 && parsedHrs > 0;
}

/**
 * Finds the most recent date strictly before `targetDate` that has timesheet entries
 * for any employee in `empIds`, returning all matching entries on that date.
 */
export function findPreviousCrewTimesheets(
  targetDate: string,
  empIds: string[],
  timesheets: TimesheetEntry[]
): { sourceDate: string | null; logs: TimesheetEntry[] } {
  if (!targetDate || empIds.length === 0 || timesheets.length === 0) {
    return { sourceDate: null, logs: [] };
  }
  const empSet = new Set(empIds);
  let latestDate: string | null = null;

  for (const ts of timesheets) {
    if (!empSet.has(ts.empId)) continue;
    if (!ts.date || ts.date >= targetDate) continue;
    if (!latestDate || ts.date > latestDate) {
      latestDate = ts.date;
    }
  }

  if (!latestDate) {
    return { sourceDate: null, logs: [] };
  }

  return {
    sourceDate: latestDate,
    logs: timesheets.filter(ts => ts.date === latestDate && empSet.has(ts.empId)),
  };
}

/**
 * Computes remaining hours against a standard 8h shift when adding a split WO row.
 */
export function calculateSplitRemainingHours(usedHours: number, standardShiftHours = 8): string {
  const safeUsed = Number.isFinite(usedHours) && usedHours > 0 ? usedHours : 0;
  const remaining = Math.round(Math.max(0, standardShiftHours - safeUsed) * 10) / 10;
  return remaining > 0 ? String(remaining) : '';
}

export type DraftRowState = 'excluded' | 'valid' | 'blank' | 'incomplete';

export interface DraftRowLike {
  rowKey?: string;
  existingId?: string;
  empId: string;
  empName?: string;
  position?: string;
  workOrder: string;
  assemblyId?: string;
  taskId?: string;
  category?: string;
  totalHours: string | number;
  status: 'present' | 'late' | 'absent' | 'leave';
  desc?: string;
  included: boolean;
}

export interface DraftRowClassification {
  state: DraftRowState;
  missingWorkOrder: boolean;
  missingOrInvalidHours: boolean;
  reason: string | null;
}

/**
 * Classifies a draft row in TimesheetModal into:
 * - 'excluded': unchecked by user
 * - 'blank': untouched default row (present, empty WO/hours/asm/task/desc)
 * - 'valid': complete and ready to submit
 * - 'incomplete': partially filled or invalid hours (must warn before submitting)
 */
export function classifyTimesheetDraftRow(row: DraftRowLike): DraftRowClassification {
  if (!row.included) {
    return { state: 'excluded', missingWorkOrder: false, missingOrInvalidHours: false, reason: null };
  }

  const woTrimmed = (row.workOrder || '').trim();
  const rawHrs = typeof row.totalHours === 'string' ? row.totalHours.trim() : String(row.totalHours ?? '');
  const hasAnyHrsInput = rawHrs.length > 0;
  const parsedHrs = rawHrs === '' ? 0 : Number(rawHrs);
  const hoursInRange = Number.isFinite(parsedHrs) && parsedHrs >= 0 && parsedHrs <= 24;

  if (row.status === 'absent' || row.status === 'leave') {
    if (!hoursInRange) {
      return {
        state: 'incomplete',
        missingWorkOrder: false,
        missingOrInvalidHours: true,
        reason: 'Hours must be between 0 and 24',
      };
    }
    return { state: 'valid', missingWorkOrder: false, missingOrInvalidHours: false, reason: null };
  }

  // Present / Late
  const hasOtherFields = Boolean(
    woTrimmed ||
    hasAnyHrsInput ||
    (row.assemblyId || '').trim() ||
    (row.taskId || '').trim() ||
    (row.desc || '').trim() ||
    row.status === 'late' ||
    row.existingId
  );

  if (!hasOtherFields) {
    return { state: 'blank', missingWorkOrder: false, missingOrInvalidHours: false, reason: null };
  }

  const missingWorkOrder = woTrimmed.length === 0;
  const missingOrInvalidHours = !hoursInRange || parsedHrs <= 0;

  if (!missingWorkOrder && !missingOrInvalidHours) {
    return { state: 'valid', missingWorkOrder: false, missingOrInvalidHours: false, reason: null };
  }

  const parts: string[] = [];
  if (missingWorkOrder) parts.push('Work Order');
  if (missingOrInvalidHours) {
    parts.push(!hoursInRange || parsedHrs > 24 ? 'Hours (0–24)' : 'Hours (> 0)');
  }

  return {
    state: 'incomplete',
    missingWorkOrder,
    missingOrInvalidHours,
    reason: `Missing ${parts.join(' & ')}`,
  };
}

/**
 * Returns rowKeys of valid rows that share an identical (empId, workOrder, assemblyId, taskId, category) tuple.
 */
export function findDuplicateTimesheetRowKeys<T extends DraftRowLike & { rowKey: string }>(rows: T[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    if (!isTimesheetDraftRowValid(r)) continue;
    if (r.status === 'absent' || r.status === 'leave') continue;
    const key = [
      r.empId,
      norm(r.workOrder),
      (r.assemblyId || '').trim(),
      (r.taskId || '').trim(),
      norm(r.category),
    ].join('::');
    const arr = groups.get(key);
    if (arr) {
      arr.push(r.rowKey);
    } else {
      groups.set(key, [r.rowKey]);
    }
  }

  const dupes = new Set<string>();
  for (const keys of groups.values()) {
    if (keys.length > 1) {
      keys.forEach(k => dupes.add(k));
    }
  }
  return dupes;
}

export type BulkApplyAction =
  | { type: 'workOrder'; value: string }
  | { type: 'assemblyId'; value: string; targetProject?: Project | null }
  | { type: 'taskId'; value: string; targetProject?: Project | null; requiredAsmId: string }
  | { type: 'category'; value: string }
  | { type: 'autoCategory' }
  | { type: 'totalHours'; value: string }
  | { type: 'desc'; value: string }
  | { type: 'status'; value: 'present' | 'late' | 'absent' | 'leave' };

/**
 * Applies a Bulk Apply action cleanly:
 * - Never touches unchecked (`included === false`) rows.
 * - Never overwrites `absent`/`leave` rows with WO, Asm, Task, Category, Note, or working Hours.
 * - Preserves existing assemblyId/taskId if Work Order didn't actually change.
 * - Only applies assemblyId/taskId to rows belonging to the matching Work Order / Assembly.
 * - Supports `onlyEmpty: true` so coordinators don't overwrite already customized rows.
 */
export function applyBulkActionToDraftRows<T extends DraftRowLike & {
  workOrder: string;
  assemblyId: string;
  taskId: string;
  category: string;
  totalHours: string;
  desc: string;
  status: 'present' | 'late' | 'absent' | 'leave';
}>(
  rows: T[],
  action: BulkApplyAction,
  projects: Project[],
  options?: { onlyEmpty?: boolean }
): T[] {
  const onlyEmpty = Boolean(options?.onlyEmpty);

  return rows.map(row => {
    if (!row.included) return row;

    if (action.type === 'status') {
      const st = action.value;
      if (st === 'absent' || st === 'leave') {
        return { ...row, status: st, totalHours: '0' };
      }
      return {
        ...row,
        status: st,
        totalHours: row.totalHours === '0' || row.totalHours === '' ? '8' : row.totalHours,
      };
    }

    // Never overwrite Absent / Leave crew with active job fields or working hours
    if (row.status === 'absent' || row.status === 'leave') {
      return row;
    }

    switch (action.type) {
      case 'workOrder': {
        const nextWo = action.value.trim();
        if (!nextWo) return row;
        if (onlyEmpty && row.workOrder.trim()) return row;
        const woChanged = norm(row.workOrder) !== norm(nextWo);
        return woChanged
          ? { ...row, workOrder: nextWo, assemblyId: '', taskId: '' }
          : { ...row, workOrder: nextWo };
      }
      case 'assemblyId': {
        if (!action.value) return row;
        if (onlyEmpty && row.assemblyId) return row;
        if (action.targetProject) {
          const rowProj = findProjectByWoQuery(row.workOrder, projects);
          if (!rowProj || rowProj.id !== action.targetProject.id) return row;
        }
        const asmChanged = row.assemblyId !== action.value;
        return asmChanged
          ? { ...row, assemblyId: action.value, taskId: '' }
          : row;
      }
      case 'taskId': {
        if (!action.value || !action.requiredAsmId) return row;
        if (onlyEmpty && row.taskId) return row;
        if (row.assemblyId !== action.requiredAsmId) return row;
        if (action.targetProject) {
          const rowProj = findProjectByWoQuery(row.workOrder, projects);
          if (!rowProj || rowProj.id !== action.targetProject.id) return row;
        }
        return { ...row, taskId: action.value };
      }
      case 'category': {
        if (!action.value) return row;
        if (onlyEmpty && row.category.trim()) return row;
        return { ...row, category: action.value };
      }
      case 'autoCategory': {
        if (onlyEmpty && row.category.trim()) return row;
        return { ...row, category: getDefaultCategoryForPosition(row.position) };
      }
      case 'totalHours': {
        if (!action.value) return row;
        if (onlyEmpty && row.totalHours.trim() && row.totalHours.trim() !== '0') return row;
        return { ...row, totalHours: action.value };
      }
      case 'desc': {
        const nextDesc = action.value.trim();
        if (!nextDesc) return row;
        if (onlyEmpty && row.desc.trim()) return row;
        return { ...row, desc: nextDesc };
      }
      default:
        return row;
    }
  });
}

/**
 * Resolves the initial coordinator selection so TimesheetModal opens with crew ready
 * instead of an empty screen.
 */
export function resolvePreferredCoordinator(
  validCoordinators: string[],
  hasUnassigned: boolean,
  preferredCoord?: string | null
): string {
  const pref = (preferredCoord || '').trim();
  if (pref) {
    if (pref === '__ALL__') return '__ALL__';
    if (pref === '__UNASSIGNED__' && hasUnassigned) return '__UNASSIGNED__';
    if (validCoordinators.includes(pref)) return pref;
  }
  if (validCoordinators.length > 0) return validCoordinators[0];
  if (hasUnassigned) return '__UNASSIGNED__';
  return '__ALL__';
}

/**
 * When selecting a Work Order, auto-picks the Sub-Assembly if there is only 1,
 * and auto-picks the Task if that assembly has only 1 task.
 */
export function resolveAutoCascadeForWo(
  wo: string,
  projects: Project[]
): { assemblyId: string; taskId: string } {
  const proj = findProjectByWoQuery(wo, projects);
  const assemblies = proj?.assemblies || [];
  if (assemblies.length !== 1) {
    return { assemblyId: '', taskId: '' };
  }
  const soleAsm = assemblies[0];
  const tasks = soleAsm.tasks || [];
  return {
    assemblyId: soleAsm.id,
    taskId: tasks.length === 1 ? tasks[0].id : '',
  };
}

export interface CompositeBulkSpec {
  workOrder?: string;
  assemblyId?: string;
  taskId?: string;
  category?: string;
  autoCategory?: boolean;
  totalHours?: string;
  status?: 'present' | 'late' | 'absent' | 'leave' | '';
  desc?: string;
}

/**
 * Applies a multi-field quick assignment atomically in deterministic order:
 * status -> workOrder -> assemblyId -> taskId -> category/autoCategory -> totalHours -> desc.
 * Eliminates multi-click ordering errors (e.g. setting Assembly without clicking Set WO first).
 */
export function applyCompositeBulkToDraftRows<T extends DraftRowLike & {
  workOrder: string;
  assemblyId: string;
  taskId: string;
  category: string;
  totalHours: string;
  desc: string;
  status: 'present' | 'late' | 'absent' | 'leave';
}>(
  rows: T[],
  spec: CompositeBulkSpec,
  projects: Project[],
  options?: { onlyEmpty?: boolean }
): T[] {
  let next = rows;
  const opts = { onlyEmpty: Boolean(options?.onlyEmpty) };

  if (spec.status) {
    next = applyBulkActionToDraftRows(next, { type: 'status', value: spec.status }, projects, opts);
  }
  const woTrimmed = (spec.workOrder || '').trim();
  const targetProject = woTrimmed ? findProjectByWoQuery(woTrimmed, projects) : null;
  if (woTrimmed) {
    next = applyBulkActionToDraftRows(next, { type: 'workOrder', value: woTrimmed }, projects, opts);
  }
  if (spec.assemblyId) {
    next = applyBulkActionToDraftRows(
      next,
      { type: 'assemblyId', value: spec.assemblyId, targetProject },
      projects,
      opts
    );
  }
  if (spec.taskId && spec.assemblyId) {
    next = applyBulkActionToDraftRows(
      next,
      { type: 'taskId', value: spec.taskId, targetProject, requiredAsmId: spec.assemblyId },
      projects,
      opts
    );
  }
  if (spec.autoCategory) {
    next = applyBulkActionToDraftRows(next, { type: 'autoCategory' }, projects, opts);
  } else if (spec.category) {
    next = applyBulkActionToDraftRows(next, { type: 'category', value: spec.category }, projects, opts);
  }
  if (spec.totalHours && spec.totalHours.trim() !== '') {
    next = applyBulkActionToDraftRows(next, { type: 'totalHours', value: spec.totalHours.trim() }, projects, opts);
  }
  if (spec.desc && spec.desc.trim() !== '') {
    next = applyBulkActionToDraftRows(next, { type: 'desc', value: spec.desc.trim() }, projects, opts);
  }
  return next;
}

export interface TimesheetModalSummary {
  totalEmployees: number;
  presentCount: number;
  lateCount: number;
  absentLeaveCount: number;
  unloggedCount: number;
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  overloadCount: number;
}

/**
 * Computes real-time crew status and man-hour breakdown (with 8h per-employee OT split) for TimesheetModal.
 */
export function computeTimesheetModalSummary(rows: DraftRowLike[]): TimesheetModalSummary {
  const byEmp = new Map<string, { rows: DraftRowLike[]; hasIncluded: boolean }>();
  for (const r of rows) {
    const entry = byEmp.get(r.empId);
    if (entry) {
      entry.rows.push(r);
      if (r.included) entry.hasIncluded = true;
    } else {
      byEmp.set(r.empId, { rows: [r], hasIncluded: r.included });
    }
  }

  let presentCount = 0;
  let lateCount = 0;
  let absentLeaveCount = 0;
  let unloggedCount = 0;
  let totalHours = 0;
  let regularHours = 0;
  let overtimeHours = 0;
  let overloadCount = 0;

  for (const { rows: empRows, hasIncluded } of byEmp.values()) {
    if (!hasIncluded) {
      unloggedCount++;
      continue;
    }
    const incRows = empRows.filter(r => r.included);
    const states = incRows.map(r => classifyTimesheetDraftRow(r).state);
    const validInc = incRows.filter((_, i) => states[i] === 'valid');

    if (validInc.length === 0) {
      unloggedCount++;
      continue;
    }

    const hasPresent = validInc.some(r => r.status === 'present');
    const hasLate = validInc.some(r => r.status === 'late');
    const allAbsentOrLeave = validInc.every(r => r.status === 'absent' || r.status === 'leave');

    if (allAbsentOrLeave) {
      absentLeaveCount++;
    } else if (hasLate && !hasPresent) {
      lateCount++;
    } else {
      presentCount++;
    }

    const empHrs = validInc.reduce((sum, r) => {
      if (r.status === 'absent' || r.status === 'leave') return sum;
      return sum + (Number(r.totalHours) || 0);
    }, 0);
    const roundedEmpHrs = Math.round(empHrs * 10) / 10;
    const empReg = Math.min(8, roundedEmpHrs);
    const empOt = Math.max(0, Math.round((roundedEmpHrs - 8) * 10) / 10);

    totalHours += roundedEmpHrs;
    regularHours += empReg;
    overtimeHours += empOt;
    if (roundedEmpHrs > 12) overloadCount++;
  }

  return {
    totalEmployees: byEmp.size,
    presentCount,
    lateCount,
    absentLeaveCount,
    unloggedCount,
    totalHours: Math.round(totalHours * 10) / 10,
    regularHours: Math.round(regularHours * 10) / 10,
    overtimeHours: Math.round(overtimeHours * 10) / 10,
    overloadCount,
  };
}

/**
 * Reconciles a batch of submitted timesheet drafts against existing entries:
 * - Deletes any `deletedIds` explicitly removed or replaced.
 * - Updates existing records by ID (`rl.id` or `editingTsId`) without overwriting sibling split rows.
 * - Matches unkeyed rows only against unmatched records sharing (date, empId, workOrder, assemblyId, taskId, category),
 *   preventing two split rows in the same batch from overwriting each other.
 */
export function reconcileTimesheetBatch(
  existing: TimesheetEntry[],
  rawLogs: Array<Partial<TimesheetEntry> & { empId: string; totalHours?: number | string }>,
  timesheetDate: string,
  options: {
    editingTsId?: string | null;
    deletedIds?: string[];
    generateId: () => string;
  }
): {
  nextTimesheets: TimesheetEntry[];
  writtenItems: TimesheetEntry[];
  removedIds: string[];
} {
  const { editingTsId, deletedIds = [], generateId } = options;
  const deleteSet = new Set(deletedIds.filter(Boolean));
  const writtenItems: TimesheetEntry[] = [];
  const matchedIdsInBatch = new Set<string>();

  const copy: TimesheetEntry[] = existing.filter(x => !deleteSet.has(x.id));

  for (const rl of rawLogs) {
    const hrs = Math.max(0, Number(rl.totalHours) || 0);
    const normalizedLog = {
      ...rl,
      totalHours: hrs,
      regularHours: rl.status === 'absent' || rl.status === 'leave' ? 0 : Math.min(8, hrs),
      overtimeHours: rl.status === 'absent' || rl.status === 'leave' ? 0 : Math.max(0, hrs - 8),
    };

    if (editingTsId) {
      const idx = copy.findIndex(x => x.id === editingTsId);
      if (idx > -1) {
        const updated = { ...copy[idx], ...normalizedLog } as TimesheetEntry;
        copy[idx] = updated;
        writtenItems.push(updated);
        matchedIdsInBatch.add(updated.id);
      } else {
        const newItem = { id: editingTsId || generateId(), date: timesheetDate, ...normalizedLog } as TimesheetEntry;
        copy.push(newItem);
        writtenItems.push(newItem);
        matchedIdsInBatch.add(newItem.id);
      }
      continue;
    }

    let idx = -1;
    if (rl.id && !deleteSet.has(rl.id)) {
      idx = copy.findIndex(x => x.id === rl.id);
    } else {
      const keyWo = norm(rl.workOrder);
      const keyAsm = (rl.assemblyId || '').trim();
      const keyTask = (rl.taskId || '').trim();
      const keyCat = norm(rl.category);
      idx = copy.findIndex(x =>
        !matchedIdsInBatch.has(x.id) &&
        x.date === timesheetDate &&
        x.empId === rl.empId &&
        norm(x.workOrder) === keyWo &&
        (x.assemblyId || '').trim() === keyAsm &&
        (x.taskId || '').trim() === keyTask &&
        norm(x.category) === keyCat
      );
    }

    if (idx > -1) {
      const updated = { ...copy[idx], ...normalizedLog } as TimesheetEntry;
      copy[idx] = updated;
      writtenItems.push(updated);
      matchedIdsInBatch.add(updated.id);
    } else {
      const newId = rl.id && !deleteSet.has(rl.id) ? rl.id : generateId();
      const newItem = { id: newId, date: timesheetDate, ...normalizedLog } as TimesheetEntry;
      copy.push(newItem);
      writtenItems.push(newItem);
      matchedIdsInBatch.add(newItem.id);
    }
  }

  // Recompute regularHours & overtimeHours cumulatively per employee across all WO legs on timesheetDate
  // so split shifts (e.g. 6h WO-A + 5h WO-B = 11h) accurately track 8h Regular + 3h Overtime.
  const touchedEmpIds = new Set<string>(rawLogs.map(rl => rl.empId).filter(Boolean));
  existing.forEach(item => {
    if (deleteSet.has(item.id) && item.date === timesheetDate && item.empId) {
      touchedEmpIds.add(item.empId);
    }
  });
  const writtenById = new Map(writtenItems.map(item => [item.id, item]));

  for (const empId of touchedEmpIds) {
    let remainingRegular = 8;
    for (let i = 0; i < copy.length; i++) {
      const entry = copy[i];
      if (entry.date !== timesheetDate || entry.empId !== empId) continue;

      const hrs = entry.status === 'absent' || entry.status === 'leave'
        ? 0
        : Math.max(0, Number(entry.totalHours) || 0);
      const nextReg = Math.round(Math.min(remainingRegular, hrs) * 10) / 10;
      const nextOt = Math.round(Math.max(0, hrs - nextReg) * 10) / 10;
      remainingRegular = Math.round(Math.max(0, remainingRegular - nextReg) * 10) / 10;

      if (entry.regularHours !== nextReg || entry.overtimeHours !== nextOt) {
        const syncedEntry: TimesheetEntry = {
          ...entry,
          regularHours: nextReg,
          overtimeHours: nextOt,
        };
        copy[i] = syncedEntry;
        if (writtenById.has(syncedEntry.id)) {
          const wIdx = writtenItems.findIndex(w => w.id === syncedEntry.id);
          if (wIdx > -1) writtenItems[wIdx] = syncedEntry;
        } else {
          writtenItems.push(syncedEntry);
          writtenById.set(syncedEntry.id, syncedEntry);
        }
      }
    }
  }

  return {
    nextTimesheets: copy,
    writtenItems,
    removedIds: Array.from(deleteSet),
  };
}

export interface DailyEmployeeGroup {
  empId: string;
  empName: string;
  position: string;
  status: 'present' | 'late' | 'absent' | 'leave';
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  entries: TimesheetEntry[];
  workOrdersSummary: string;
  representativeEntry: TimesheetEntry;
}

export interface DailyAttendanceSummary {
  uniqueWorkers: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  leaveCount: number;
  activeCrewCount: number;
  overtimeWorkersCount: number;
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  employeeGroups: DailyEmployeeGroup[];
  presentRepresentativeEntries: TimesheetEntry[];
  absentRepresentativeEntries: TimesheetEntry[];
}

function resolveEmployeeDailyStatus(entries: TimesheetEntry[]): 'present' | 'late' | 'absent' | 'leave' {
  if (entries.some(e => e.status === 'present')) return 'present';
  if (entries.some(e => e.status === 'late')) return 'late';
  if (entries.some(e => e.status === 'leave')) return 'leave';
  return 'absent';
}

/**
 * Groups a single day's (or filtered slice's) timesheet logs by unique employee (`empId`)
 * so multi-WO split logs combine cleanly into one person with cumulative hours & OT.
 */
export function groupDailyEntriesByEmployee(entries: TimesheetEntry[]): DailyEmployeeGroup[] {
  const byEmp = new Map<string, TimesheetEntry[]>();
  for (const e of entries) {
    const key = e.empId || e.empName || e.id;
    const arr = byEmp.get(key);
    if (arr) {
      arr.push(e);
    } else {
      byEmp.set(key, [e]);
    }
  }

  const groups: DailyEmployeeGroup[] = [];
  for (const [empId, empEntries] of byEmp.entries()) {
    const first = empEntries[0];
    const status = resolveEmployeeDailyStatus(empEntries);
    const totalHours = Math.round(
      empEntries.reduce((sum, e) => sum + (e.status === 'absent' || e.status === 'leave' ? 0 : (Number(e.totalHours) || 0)), 0) * 10
    ) / 10;
    const regularHours = Math.round(Math.min(8, totalHours) * 10) / 10;
    const overtimeHours = Math.round(Math.max(0, totalHours - 8) * 10) / 10;
    const woCodes = Array.from(
      new Set(empEntries.map(e => (e.workOrder || '').trim()).filter(Boolean))
    );
    const workOrdersSummary = woCodes.join(', ');

    const representativeEntry: TimesheetEntry = {
      ...first,
      status,
      totalHours,
      regularHours,
      overtimeHours,
      workOrder: workOrdersSummary || first.workOrder,
    };

    groups.push({
      empId,
      empName: first.empName || empId,
      position: first.position || 'Crew',
      status,
      totalHours,
      regularHours,
      overtimeHours,
      entries: empEntries,
      workOrdersSummary,
      representativeEntry,
    });
  }

  return groups;
}

/**
 * Computes deduplicated attendance headcount and cumulative regular/overtime hours
 * across workers who may have multiple Work Order logs on the same date.
 */
export function summarizeDailyAttendance(entries: TimesheetEntry[]): DailyAttendanceSummary {
  const employeeGroups = groupDailyEntriesByEmployee(entries);
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let leaveCount = 0;
  let overtimeWorkersCount = 0;
  let totalHours = 0;
  let regularHours = 0;
  let overtimeHours = 0;

  const presentRepresentativeEntries: TimesheetEntry[] = [];
  const absentRepresentativeEntries: TimesheetEntry[] = [];

  for (const grp of employeeGroups) {
    if (grp.status === 'present') {
      presentCount++;
      presentRepresentativeEntries.push(grp.representativeEntry);
    } else if (grp.status === 'late') {
      lateCount++;
      presentRepresentativeEntries.push(grp.representativeEntry);
    } else if (grp.status === 'leave') {
      leaveCount++;
      absentRepresentativeEntries.push(grp.representativeEntry);
    } else {
      absentCount++;
      absentRepresentativeEntries.push(grp.representativeEntry);
    }

    if (grp.totalHours > 8) overtimeWorkersCount++;
    totalHours += grp.totalHours;
    regularHours += grp.regularHours;
    overtimeHours += grp.overtimeHours;
  }

  return {
    uniqueWorkers: employeeGroups.length,
    presentCount,
    lateCount,
    absentCount,
    leaveCount,
    activeCrewCount: presentCount + lateCount,
    overtimeWorkersCount,
    totalHours: Math.round(totalHours * 10) / 10,
    regularHours: Math.round(regularHours * 10) / 10,
    overtimeHours: Math.round(overtimeHours * 10) / 10,
    employeeGroups,
    presentRepresentativeEntries,
    absentRepresentativeEntries,
  };
}

/**
 * Evenly distributes `shiftHours` (in 0.5h workshop increments) across all active included WO legs
 * of a single employee inside draft rows.
 */
export function evenSplitEmployeeDraftRows<T extends DraftRowLike & {
  totalHours: string;
}>(rows: T[], empId: string, shiftHours: number): T[] {
  const activeIndices: number[] = [];
  rows.forEach((r, idx) => {
    if (r.empId === empId && r.included && r.status !== 'absent' && r.status !== 'leave') {
      activeIndices.push(idx);
    }
  });
  if (activeIndices.length === 0) return rows;
  const split = distributeHoursAcrossLegs(shiftHours, activeIndices.length);
  const indexToHour = new Map<number, string>();
  activeIndices.forEach((rowIdx, legPos) => {
    indexToHour.set(rowIdx, split[legPos] || '');
  });
  return rows.map((r, idx) =>
    indexToHour.has(idx) ? { ...r, totalHours: indexToHour.get(idx)! } : r
  );
}

export interface PersonnelSuggestion {
  employee: Employee;
  inDraft: boolean;
  loggedHoursOnDate: number;
  score: number;
}

/**
 * Smart multi-token ranked autocomplete for personnel (matches name, empNo, position, coordinator).
 */
export function searchPersonnelSuggestions(
  query: string,
  employees: Employee[],
  options?: {
    draftEmpIds?: Set<string>;
    loggedHoursByEmp?: Map<string, number>;
    limit?: number;
  }
): PersonnelSuggestion[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  const draftEmpIds = options?.draftEmpIds;
  const loggedHoursByEmp = options?.loggedHoursByEmp;
  const limit = options?.limit ?? 14;

  const active = employees.filter(e => !e.isExEmployee);
  const scored: PersonnelSuggestion[] = [];

  for (const emp of active) {
    const nameN = norm(emp.name);
    const empNoN = norm(emp.empNo);
    const posN = norm(emp.position);
    const coordN = norm(emp.coordinator);
    const haystack = `${nameN} ${empNoN} ${posN} ${coordN}`;

    if (tokens.length > 0 && !tokens.every(t => haystack.includes(t))) {
      continue;
    }

    let score = 0;
    const inDraft = Boolean(draftEmpIds?.has(emp.id));
    const loggedHoursOnDate = loggedHoursByEmp?.get(emp.id) ?? 0;

    if (tokens.length === 0) {
      // Surface unlogged / out-of-draft crew cleanly, keep deterministic order
      score = inDraft ? 10 : 20;
      if (loggedHoursOnDate === 0) score += 5;
    } else {
      const fullQ = tokens.join(' ');
      if (empNoN === fullQ || nameN === fullQ) score += 120;
      else if (empNoN.startsWith(fullQ) || nameN.startsWith(fullQ)) score += 90;
      else if (tokens.every(t => nameN.includes(t))) score += 70;
      else if (tokens.some(t => posN.includes(t))) score += 50;
      else score += 30;
      if (!inDraft) score += 4;
    }

    scored.push({ employee: emp, inDraft, loggedHoursOnDate, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.employee.name.localeCompare(b.employee.name);
  });

  return scored.slice(0, limit);
}

export interface WorkOrderSuggestion {
  project: Project;
  woCode: string;
  matchedAssemblies: string[];
  score: number;
}

/**
 * Smart multi-token ranked autocomplete for Work Orders (client, gaNumber, project name, customer, assembly name).
 */
export function searchWorkOrderSuggestions(
  query: string,
  projects: Project[],
  options?: {
    preferredWoCodes?: Set<string>;
    limit?: number;
    includeCompleted?: boolean;
  }
): WorkOrderSuggestion[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  const preferred = options?.preferredWoCodes;
  const limit = options?.limit ?? 16;
  const includeCompleted = Boolean(options?.includeCompleted);

  const candidates = projects.filter(p => {
    if (!(p.client || p.gaNumber || p.name)) return false;
    if (p.isArchived) return false;
    if (!includeCompleted && p.status === 'completed') return false;
    return true;
  });

  const scored: WorkOrderSuggestion[] = [];

  for (const p of candidates) {
    const woCode = (p.client || p.gaNumber || p.name).trim();
    const woN = norm(woCode);
    const gaN = norm(p.gaNumber);
    const nameN = norm(p.name);
    const custN = norm(p.customer);
    const asmNames = (p.assemblies || []).map(a => a.name).filter(Boolean);
    const asmCombined = norm(asmNames.join(' '));
    const haystack = `${woN} ${gaN} ${nameN} ${custN} ${asmCombined}`;

    if (tokens.length > 0 && !tokens.every(t => haystack.includes(t))) {
      continue;
    }

    const matchedAssemblies = tokens.length > 0
      ? asmNames.filter(a => tokens.some(t => norm(a).includes(t)))
      : [];

    let score = 0;
    if (tokens.length === 0) {
      score = p.status === 'active' ? 30 : 15;
    } else {
      const fullQ = tokens.join(' ');
      if (woN === fullQ || gaN === fullQ) score += 130;
      else if (woN.startsWith(fullQ) || gaN.startsWith(fullQ)) score += 100;
      else if (tokens.every(t => woN.includes(t) || gaN.includes(t))) score += 80;
      else if (tokens.every(t => nameN.includes(t))) score += 60;
      else if (matchedAssemblies.length > 0) score += 45;
      else score += 25;
    }

    if (preferred?.has(woN)) score += 12;

    scored.push({
      project: p,
      woCode,
      matchedAssemblies,
      score,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.woCode.localeCompare(b.woCode);
  });

  return scored.slice(0, limit);
}

/**
 * Distributes a total shift hours budget evenly across N work order legs in 0.5h increments.
 */
export function distributeHoursAcrossLegs(totalHours: number, legCount: number): string[] {
  if (legCount <= 0) return [];
  const safeTotal = Number.isFinite(totalHours) && totalHours > 0 ? totalHours : 0;
  if (safeTotal === 0) return Array(legCount).fill('');
  if (legCount === 1) return [String(Math.round(safeTotal * 10) / 10)];

  // Split into 0.5h units so workshop timesheets stay crisp (e.g. 8h / 3 => 3, 2.5, 2.5)
  const halfUnits = Math.round(safeTotal * 2);
  const baseUnits = Math.floor(halfUnits / legCount);
  const remainder = halfUnits % legCount;

  const result: string[] = [];
  for (let i = 0; i < legCount; i++) {
    const units = baseUnits + (i < remainder ? 1 : 0);
    const hrs = units / 2;
    result.push(hrs > 0 ? String(hrs) : '');
  }
  return result;
}

export interface MultiWorkOrderLegSpec {
  workOrder: string;
  assemblyId?: string;
  taskId?: string;
  totalHours?: string;
  category?: string;
  autoCategory?: boolean;
  desc?: string;
}

/**
 * Applies 1 or multiple Work Order legs atomically across all checked active employees:
 * - Preserves unchecked (`included === false`) and non-working (`absent` / `leave`) rows untouched.
 * - Reuses existing employee row slots (preserving `existingId` so updates don't duplicate),
 *   inserts split rows when legs.length > employee's current rows, and reports any dropped
 *   leftover `existingId`s in `removedExistingIds` so the DB stays cleanly synced.
 */
export function applyMultiWorkOrderBatchToDraftRows<T extends DraftRowLike & {
  rowKey: string;
  empId: string;
  empName?: string;
  position?: string;
  workOrder: string;
  assemblyId: string;
  taskId: string;
  category: string;
  totalHours: string;
  desc: string;
  status: 'present' | 'late' | 'absent' | 'leave';
}>(
  rows: T[],
  legs: MultiWorkOrderLegSpec[],
  projects: Project[],
  options?: {
    onlyEmpty?: boolean;
    statusOverride?: 'present' | 'late' | 'absent' | 'leave' | '';
    categoryOverride?: string;
    autoCategoryOverride?: boolean;
    descOverride?: string;
  }
): { nextRows: T[]; removedExistingIds: string[]; affectedEmployees: number } {
  const validLegs = legs.filter(l => l.workOrder.trim().length > 0);
  if (validLegs.length === 0) {
    return { nextRows: rows, removedExistingIds: [], affectedEmployees: 0 };
  }

  const onlyEmpty = Boolean(options?.onlyEmpty);
  const statusOverride = options?.statusOverride || '';
  const nextRows: T[] = [];
  const removedExistingIds: string[] = [];
  const processedEmpIds = new Set<string>();
  let affectedEmployees = 0;

  for (const row of rows) {
    if (processedEmpIds.has(row.empId)) continue;
    processedEmpIds.add(row.empId);

    const empRows = rows.filter(r => r.empId === row.empId);
    const hasIncluded = empRows.some(r => r.included);

    if (!hasIncluded) {
      nextRows.push(...empRows);
      continue;
    }

    // Apply status override first if requested (e.g. Absent/Leave handles cleanly)
    if (statusOverride === 'absent' || statusOverride === 'leave') {
      nextRows.push(
        ...empRows.map(r => (r.included ? { ...r, status: statusOverride, totalHours: '0' } : r))
      );
      affectedEmployees++;
      continue;
    }

    const activeIncluded = empRows.filter(
      r => r.included && r.status !== 'absent' && r.status !== 'leave'
    );
    if (activeIncluded.length === 0) {
      nextRows.push(...empRows);
      continue;
    }

    const hasExistingWo = activeIncluded.some(r => r.workOrder.trim().length > 0);
    if (onlyEmpty && hasExistingWo) {
      nextRows.push(...empRows);
      continue;
    }

    // Preserve excluded or absent/leave sibling rows unchanged, rebuild active included slots
    const untouchedSiblingRows = empRows.filter(
      r => !r.included || r.status === 'absent' || r.status === 'leave'
    );
    const baseTemplate = activeIncluded[0];
    const resolvedStatus: 'present' | 'late' =
      statusOverride === 'late' || statusOverride === 'present'
        ? statusOverride
        : baseTemplate.status === 'late'
          ? 'late'
          : 'present';

    affectedEmployees++;

    validLegs.forEach((leg, legIdx) => {
      const slot = activeIncluded[legIdx];
      const wo = leg.workOrder.trim();
      const cascade = resolveAutoCascadeForWo(wo, projects);
      const asmId = leg.assemblyId !== undefined && leg.assemblyId !== '' ? leg.assemblyId : cascade.assemblyId;
      const taskId =
        leg.taskId !== undefined && leg.taskId !== ''
          ? leg.taskId
          : asmId === cascade.assemblyId
            ? cascade.taskId
            : '';

      const useAutoCat = Boolean(leg.autoCategory || options?.autoCategoryOverride);
      const nextCat = useAutoCat
        ? getDefaultCategoryForPosition(baseTemplate.position)
        : leg.category || options?.categoryOverride || slot?.category || baseTemplate.category;

      const nextHours =
        leg.totalHours && leg.totalHours.trim() !== ''
          ? leg.totalHours.trim()
          : slot?.totalHours && slot.totalHours.trim() !== '' && slot.totalHours.trim() !== '0'
            ? slot.totalHours
            : validLegs.length === 1
              ? '8'
              : distributeHoursAcrossLegs(8, validLegs.length)[legIdx];

      const nextDesc =
        leg.desc && leg.desc.trim() !== ''
          ? leg.desc.trim()
          : options?.descOverride && options.descOverride.trim() !== ''
            ? options.descOverride.trim()
            : slot?.desc || '';

      nextRows.push({
        ...(slot || baseTemplate),
        rowKey:
          slot?.rowKey ||
          `${baseTemplate.empId}_mwo_${legIdx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        existingId: slot?.existingId,
        workOrder: wo,
        assemblyId: asmId,
        taskId,
        category: nextCat,
        totalHours: nextHours,
        status: resolvedStatus,
        desc: nextDesc,
        included: true,
      });
    });

    if (activeIncluded.length > validLegs.length) {
      activeIncluded.slice(validLegs.length).forEach(leftover => {
        if (leftover.existingId) removedExistingIds.push(leftover.existingId);
      });
    }

    nextRows.push(...untouchedSiblingRows);
  }

  return { nextRows, removedExistingIds, affectedEmployees };
}


