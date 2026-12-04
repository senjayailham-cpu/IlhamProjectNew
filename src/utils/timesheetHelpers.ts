import { Project, TimesheetEntry } from '../types';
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
      regularHours: Math.min(8, hrs),
      overtimeHours: Math.max(0, hrs - 8),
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

  return {
    nextTimesheets: copy,
    writtenItems,
    removedIds: Array.from(deleteSet),
  };
}

