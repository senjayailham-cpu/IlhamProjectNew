import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { TimesheetEntry, Employee, Project } from '../types';
import {
  ClipboardCheck,
  ListChecks,
  Plus,
  Trash2,
  Split,
  Copy,
  AlertCircle,
  Users,
  Search,
  ChevronRight,
  SlidersHorizontal,
  X,
  ArrowLeft,
  Zap,
  Check,
  UserPlus,
  Layers,
} from 'lucide-react';
import {
  POSITION_CATEGORIES,
  detectPositionGroup,
  getDefaultCategoryForPosition,
  getCategoriesForPosition,
} from '../utils/timesheetCategories';
import {
  findProjectByWoQuery,
  isTimesheetDraftRowValid,
  findPreviousCrewTimesheets,
  calculateSplitRemainingHours,
  classifyTimesheetDraftRow,
  findDuplicateTimesheetRowKeys,
  applyBulkActionToDraftRows,
  applyCompositeBulkToDraftRows,
  applyMultiWorkOrderBatchToDraftRows,
  distributeHoursAcrossLegs,
  evenSplitEmployeeDraftRows,
  resolvePreferredCoordinator,
  resolveAutoCascadeForWo,
  computeTimesheetModalSummary,
  searchPersonnelSuggestions,
  searchWorkOrderSuggestions,
  type DraftRowClassification,
  type PersonnelSuggestion,
  type WorkOrderSuggestion,
} from '../utils/timesheetHelpers';

const LAST_COORD_STORAGE_KEY = 'epc_ts_last_coord_v1';

const STATUS_OPTIONS: Array<{
  value: 'present' | 'late' | 'absent' | 'leave';
  label: string;
}> = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'absent', label: 'Absent' },
  { value: 'leave', label: 'Leave' },
];

function getStatusSelectClass(status: RowInput['status']): string {
  switch (status) {
    case 'present':
      return 'border-emerald-500/45 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10';
    case 'late':
      return 'border-amber-500/45 text-amber-700 dark:text-amber-300 bg-amber-500/10';
    case 'absent':
      return 'border-base-red/45 text-base-red bg-base-red-dim/40';
    case 'leave':
      return 'border-base-blue/45 text-base-blue bg-base-blue/10';
    default:
      return 'border-base-border text-base-text bg-base-bg';
  }
}

const HOUR_PRESETS = ['8', '9', '10', '12'];

interface TimesheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  timesheetDate: string;
  setTimesheetDate: (date: string) => void;
  timesheets: TimesheetEntry[];
  employees: Employee[];
  projects: Project[];
  editingId?: string | null;
  preselectedEmpId?: string | null;
  onSave: (inputs: any[], options?: { deletedIds?: string[]; keepOpen?: boolean }) => void;
}

interface RowInput {
  rowKey: string;
  existingId?: string;
  empId: string;
  empName: string;
  position: string;
  workOrder: string;
  assemblyId: string;
  taskId: string;
  category: string;
  totalHours: string;
  status: 'present' | 'late' | 'absent' | 'leave';
  desc: string;
  included: boolean;
}

interface BatchWoLeg {
  legKey: string;
  workOrder: string;
  assemblyId: string;
  taskId: string;
  totalHours: string;
}

type LogStatusFilter = 'all' | 'unlogged' | 'logged' | 'overtime';

export default function TimesheetModal({
  isOpen,
  onClose,
  timesheetDate,
  setTimesheetDate,
  timesheets,
  employees,
  projects,
  editingId,
  preselectedEmpId,
  onSave,
}: TimesheetModalProps) {
  const [selectedCoord, setSelectedCoord] = useState<string>('');
  const [focusEmpId, setFocusEmpId] = useState<string | null>(null);

  // Batch Quick-Assign bar state (supports 1 or Multiple Work Order legs)
  const [batchWoQuery, setBatchWoQuery] = useState<string>('');
  const [batchWoLegs, setBatchWoLegs] = useState<BatchWoLeg[]>([]);
  const [batchWoOpen, setBatchWoOpen] = useState<boolean>(false);
  const [batchWoActiveIdx, setBatchWoActiveIdx] = useState<number>(0);

  const [globalCategory, setGlobalCategory] = useState<string>('__AUTO__');
  const [globalHrs, setGlobalHrs] = useState<string>('');
  const [globalStatus, setGlobalStatus] = useState<string>('');
  const [globalDesc, setGlobalDesc] = useState<string>('');
  const [applyOnlyEmpty, setApplyOnlyEmpty] = useState<boolean>(true);
  const [batchToolsOpen, setBatchToolsOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  // Smart Personnel Autocomplete (jump to row or add crew across teams)
  const [personQuery, setPersonQuery] = useState<string>('');
  const [personMenuOpen, setPersonMenuOpen] = useState<boolean>(false);
  const [personActiveIdx, setPersonActiveIdx] = useState<number>(0);
  const [highlightedEmpId, setHighlightedEmpId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | HTMLDivElement | null>>({});

  // Crew search & quick filters inside grid
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [logFilter, setLogFilter] = useState<LogStatusFilter>('all');

  const [validationError, setValidationError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const [rowInputs, setRowInputs] = useState<RowInput[]>([]);
  const [deletedExistingIds, setDeletedExistingIds] = useState<string[]>([]);
  const [deleteUncheckedExisting, setDeleteUncheckedExisting] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [pendingDiscardAction, setPendingDiscardAction] = useState<{ label: string; run: () => void } | null>(null);

  // Per-row WO Autocomplete controllers
  const [rowDropdownOpen, setRowDropdownOpen] = useState<Record<string, boolean>>({});
  const [rowDropdownMatches, setRowDropdownMatches] = useState<Record<string, WorkOrderSuggestion[]>>({});
  const [rowDropdownActiveIdx, setRowDropdownActiveIdx] = useState<Record<string, number>>({});

  const activeEmployees = useMemo(
    () => employees.filter(e => !e.isExEmployee),
    [employees]
  );

  const validCoordinators = useMemo(
    () => [...new Set(activeEmployees.map(e => (e.coordinator || '').trim()).filter(Boolean))].sort(),
    [activeEmployees]
  );

  const hasUnassignedActive = useMemo(
    () => activeEmployees.some(e => !(e.coordinator || '').trim()),
    [activeEmployees]
  );

  const resetBulkFields = () => {
    setBatchWoQuery('');
    setBatchWoLegs([]);
    setBatchWoOpen(false);
    setGlobalCategory('__AUTO__');
    setGlobalHrs('');
    setGlobalStatus('');
    setGlobalDesc('');
  };

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    setValidationError(null);
    setCopyFeedback(null);
    setDeletedExistingIds([]);
    setDeleteUncheckedExisting(false);
    setIsDirty(false);
    setPendingDiscardAction(null);
    setSearchQuery('');
    setRoleFilter('ALL');
    setLogFilter('all');
    setPersonQuery('');
    setPersonMenuOpen(false);
    setHighlightedEmpId(null);
    setBatchToolsOpen(typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);

    if (editingId) {
      setFocusEmpId(null);
      const targetTs = timesheets.find(x => x.id === editingId);
      if (targetTs) {
        const emp = employees.find(x => x.id === targetTs.empId);
        const coord = (emp?.coordinator || '').trim();
        const autoPosition = emp?.position?.trim() || targetTs.position || 'Crew';
        setSelectedCoord(coord);
        resetBulkFields();

        setRowInputs([
          {
            rowKey: targetTs.id || `edit_${targetTs.empId}_${Date.now()}`,
            existingId: targetTs.id,
            empId: targetTs.empId,
            empName: targetTs.empName,
            position: autoPosition,
            workOrder: targetTs.workOrder || '',
            assemblyId: targetTs.assemblyId || '',
            taskId: targetTs.taskId || '',
            category: targetTs.category || getDefaultCategoryForPosition(autoPosition),
            totalHours: String(targetTs.totalHours ?? 0),
            status: targetTs.status,
            desc: targetTs.desc || '',
            included: true,
          },
        ]);
      }
    } else if (preselectedEmpId) {
      const targetEmp = employees.find(e => e.id === preselectedEmpId);
      setFocusEmpId(preselectedEmpId);
      const coord = (targetEmp?.coordinator || '').trim();
      setSelectedCoord(coord || '__UNASSIGNED__');
      resetBulkFields();
    } else {
      setFocusEmpId(null);
      resetBulkFields();
      let storedCoord: string | null = null;
      try {
        storedCoord = localStorage.getItem(LAST_COORD_STORAGE_KEY);
      } catch {}
      const preferred = resolvePreferredCoordinator(validCoordinators, hasUnassignedActive, storedCoord);
      setSelectedCoord(preferred);
    }
  }, [isOpen, editingId, preselectedEmpId]);

  // Persist last chosen coordinator in bulk mode
  useEffect(() => {
    if (!isOpen || editingId || focusEmpId || !selectedCoord || selectedCoord === '__CUSTOM__') return;
    try {
      localStorage.setItem(LAST_COORD_STORAGE_KEY, selectedCoord);
    } catch {}
  }, [selectedCoord, isOpen, editingId, focusEmpId]);

  // Reload focused single-employee rows when modal opens or date changes
  useEffect(() => {
    if (!isOpen || editingId || !focusEmpId) return;
    const targetEmp = employees.find(e => e.id === focusEmpId);
    setDeletedExistingIds([]);
    setDeleteUncheckedExisting(false);
    setIsDirty(false);
    setPendingDiscardAction(null);
    if (!targetEmp) {
      setRowInputs([]);
      return;
    }

    const autoPosition = targetEmp.position?.trim() || 'Crew';
    const empLogs = timesheets.filter(ts => ts.date === timesheetDate && ts.empId === targetEmp.id);
    if (empLogs.length > 0) {
      setRowInputs(
        empLogs.map((log, lIdx) => ({
          rowKey: log.id || `${targetEmp.id}_${lIdx}_${Date.now()}`,
          existingId: log.id,
          empId: targetEmp.id,
          empName: targetEmp.name,
          position: autoPosition,
          workOrder: log.workOrder || '',
          assemblyId: log.assemblyId || '',
          taskId: log.taskId || '',
          category: log.category || getDefaultCategoryForPosition(autoPosition),
          totalHours: String(log.totalHours ?? 0),
          status: log.status || 'present',
          desc: log.desc || '',
          included: true,
        }))
      );
    } else {
      setRowInputs([
        {
          rowKey: `${targetEmp.id}_0_${Date.now()}`,
          empId: targetEmp.id,
          empName: targetEmp.name,
          position: autoPosition,
          workOrder: '',
          assemblyId: '',
          taskId: '',
          category: getDefaultCategoryForPosition(autoPosition),
          totalHours: '8',
          status: 'present',
          desc: '',
          included: true,
        },
      ]);
    }
  }, [isOpen, editingId, focusEmpId, timesheetDate]);

  // Load manpower automatically when selectedCoord updates (unless focused on 1 worker)
  useEffect(() => {
    if (!isOpen || editingId || focusEmpId || !selectedCoord) return;
    setDeletedExistingIds([]);
    setDeleteUncheckedExisting(false);
    setIsDirty(false);
    setPendingDiscardAction(null);

    if (selectedCoord === '__CUSTOM__') {
      setRowInputs([]);
      return;
    }

    const matchedEmps =
      selectedCoord === '__ALL__'
        ? activeEmployees
        : selectedCoord === '__UNASSIGNED__'
          ? activeEmployees.filter(e => !(e.coordinator || '').trim())
          : activeEmployees.filter(e => (e.coordinator || '').trim() === selectedCoord);

    const existingTimesheets = timesheets.filter(ts => ts.date === timesheetDate);
    const initialRows: RowInput[] = [];

    matchedEmps.forEach(e => {
      const autoPosition = e.position?.trim() || 'Crew';
      const empLogs = existingTimesheets.filter(ts => ts.empId === e.id);

      if (empLogs.length > 0) {
        empLogs.forEach((log, lIdx) => {
          initialRows.push({
            rowKey: log.id || `${e.id}_${lIdx}_${Date.now()}`,
            existingId: log.id,
            empId: e.id,
            empName: e.name,
            position: autoPosition,
            workOrder: log.workOrder || '',
            assemblyId: log.assemblyId || '',
            taskId: log.taskId || '',
            category: log.category || getDefaultCategoryForPosition(autoPosition),
            totalHours: String(log.totalHours ?? 0),
            status: log.status || 'present',
            desc: log.desc || '',
            included: true,
          });
        });
      } else {
        initialRows.push({
          rowKey: `${e.id}_0_${Date.now()}`,
          empId: e.id,
          empName: e.name,
          position: autoPosition,
          workOrder: '',
          assemblyId: '',
          taskId: '',
          category: getDefaultCategoryForPosition(autoPosition),
          totalHours: '',
          status: 'present',
          desc: '',
          included: true,
        });
      }
    });

    setRowInputs(initialRows);
  }, [selectedCoord, isOpen, timesheetDate, focusEmpId]);

  const prevCopyData = useMemo(() => {
    const empIds = Array.from(new Set(rowInputs.map(r => r.empId)));
    return findPreviousCrewTimesheets(timesheetDate, empIds, timesheets);
  }, [timesheetDate, rowInputs, timesheets]);

  const coordinatorSequence = useMemo(() => {
    const seq = [...validCoordinators];
    if (hasUnassignedActive) seq.push('__UNASSIGNED__');
    return seq;
  }, [validCoordinators, hasUnassignedActive]);

  const loggedHoursByEmpOnDate = useMemo(() => {
    const map = new Map<string, number>();
    timesheets.forEach(t => {
      if (t.date !== timesheetDate) return;
      map.set(t.empId, Math.round(((map.get(t.empId) || 0) + (t.totalHours || 0)) * 10) / 10);
    });
    return map;
  }, [timesheets, timesheetDate]);

  const coordinatorProgressMap = useMemo(() => {
    const loggedEmpSet = new Set(
      timesheets.filter(t => t.date === timesheetDate).map(t => t.empId)
    );
    const map = new Map<string, { total: number; logged: number }>();
    map.set('__ALL__', {
      total: activeEmployees.length,
      logged: activeEmployees.filter(e => loggedEmpSet.has(e.id)).length,
    });
    if (hasUnassignedActive) {
      const unassignedEmps = activeEmployees.filter(e => !(e.coordinator || '').trim());
      map.set('__UNASSIGNED__', {
        total: unassignedEmps.length,
        logged: unassignedEmps.filter(e => loggedEmpSet.has(e.id)).length,
      });
    }
    validCoordinators.forEach(c => {
      const team = activeEmployees.filter(e => (e.coordinator || '').trim() === c);
      map.set(c, {
        total: team.length,
        logged: team.filter(e => loggedEmpSet.has(e.id)).length,
      });
    });
    return map;
  }, [activeEmployees, validCoordinators, hasUnassignedActive, timesheets, timesheetDate]);

  const nextCoordinator = useMemo(() => {
    if (editingId || focusEmpId || !selectedCoord || selectedCoord === '__ALL__' || selectedCoord === '__CUSTOM__') return null;
    const idx = coordinatorSequence.indexOf(selectedCoord);
    if (idx >= 0 && idx < coordinatorSequence.length - 1) {
      return coordinatorSequence[idx + 1];
    }
    return null;
  }, [editingId, focusEmpId, selectedCoord, coordinatorSequence]);

  const draftEmpIdSet = useMemo(() => new Set(rowInputs.map(r => r.empId)), [rowInputs]);

  const personnelSuggestions = useMemo(
    () =>
      searchPersonnelSuggestions(personQuery, employees, {
        draftEmpIds: draftEmpIdSet,
        loggedHoursByEmp: loggedHoursByEmpOnDate,
        limit: 12,
      }),
    [personQuery, employees, draftEmpIdSet, loggedHoursByEmpOnDate]
  );

  const preferredWoCodes = useMemo(() => {
    const set = new Set<string>();
    rowInputs.forEach(r => {
      if (r.workOrder.trim()) set.add(r.workOrder.trim().toLowerCase());
    });
    batchWoLegs.forEach(l => {
      if (l.workOrder.trim()) set.add(l.workOrder.trim().toLowerCase());
    });
    return set;
  }, [rowInputs, batchWoLegs]);

  const batchWoSuggestions = useMemo(
    () =>
      searchWorkOrderSuggestions(batchWoQuery, projects, {
        preferredWoCodes,
        limit: 14,
      }),
    [batchWoQuery, projects, preferredWoCodes]
  );

  const rowClassifications = useMemo(
    () => rowInputs.map(r => classifyTimesheetDraftRow(r)),
    [rowInputs]
  );

  const duplicateRowKeys = useMemo(
    () => findDuplicateTimesheetRowKeys(rowInputs),
    [rowInputs]
  );

  const shiftSummary = useMemo(
    () => computeTimesheetModalSummary(rowInputs),
    [rowInputs]
  );

  const empTotalHoursMap = useMemo(() => {
    const map = new Map<string, number>();
    rowInputs.forEach(r => {
      if (!r.included || !r.totalHours) return;
      const prev = map.get(r.empId) || 0;
      map.set(r.empId, prev + (parseFloat(r.totalHours) || 0));
    });
    for (const [k, v] of map.entries()) {
      map.set(k, Math.round(v * 10) / 10);
    }
    return map;
  }, [rowInputs]);

  const availableRoleGroups = useMemo(() => {
    const set = new Set<string>();
    rowInputs.forEach(r => set.add(detectPositionGroup(r.position)));
    return Array.from(set);
  }, [rowInputs]);

  const filterCounts = useMemo(() => {
    let unlogged = 0;
    let logged = 0;
    let overtime = 0;
    rowInputs.forEach((r, idx) => {
      const state = rowClassifications[idx]?.state;
      if (state === 'blank' || state === 'incomplete') unlogged++;
      if (state === 'valid') logged++;
      if ((empTotalHoursMap.get(r.empId) || 0) > 8) overtime++;
    });
    return { all: rowInputs.length, unlogged, logged, overtime };
  }, [rowInputs, rowClassifications, empTotalHoursMap]);

  const filteredRowEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rowInputs
      .map((row, idx) => ({ row, idx, classification: rowClassifications[idx] }))
      .filter(({ row, classification }) => {
        if (q) {
          const hay = `${row.empName} ${row.position} ${row.workOrder} ${row.desc}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (roleFilter !== 'ALL') {
          if (detectPositionGroup(row.position) !== roleFilter) return false;
        }
        if (logFilter === 'unlogged') {
          if (classification?.state !== 'blank' && classification?.state !== 'incomplete') return false;
        } else if (logFilter === 'logged') {
          if (classification?.state !== 'valid') return false;
        } else if (logFilter === 'overtime') {
          if ((empTotalHoursMap.get(row.empId) || 0) <= 8) return false;
        }
        return true;
      });
  }, [rowInputs, rowClassifications, searchQuery, roleFilter, logFilter, empTotalHoursMap]);

  const filteredWorkerGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        empId: string;
        empName: string;
        position: string;
        status: RowInput['status'];
        included: boolean;
        totalHours: number;
        regularHours: number;
        overtimeHours: number;
        hasSaved: boolean;
        legs: Array<{ row: RowInput; idx: number; classification: DraftRowClassification }>;
      }
    >();

    for (const entry of filteredRowEntries) {
      const { row } = entry;
      const existing = map.get(row.empId);
      if (existing) {
        existing.legs.push(entry);
        if (row.included) existing.included = true;
        if (row.existingId) existing.hasSaved = true;
      } else {
        const empTotal = empTotalHoursMap.get(row.empId) || 0;
        map.set(row.empId, {
          empId: row.empId,
          empName: row.empName,
          position: row.position,
          status: row.status,
          included: row.included,
          totalHours: empTotal,
          regularHours: Math.round(Math.min(8, empTotal) * 10) / 10,
          overtimeHours: Math.round(Math.max(0, empTotal - 8) * 10) / 10,
          hasSaved: Boolean(row.existingId),
          legs: [entry],
        });
      }
    }

    return Array.from(map.values());
  }, [filteredRowEntries, empTotalHoursMap]);

  const guardUnsavedChanges = useCallback(
    (label: string, action: () => void) => {
      if (!isDirty) {
        action();
        return;
      }
      setPendingDiscardAction({
        label,
        run: () => {
          setPendingDiscardAction(null);
          setIsDirty(false);
          action();
        },
      });
    },
    [isDirty]
  );

  // Validation & Submit
  const incompleteEntries = rowInputs
    .map((row, idx) => ({ row, info: rowClassifications[idx] }))
    .filter(item => item.info.state === 'incomplete');
  const blankSkippedCount = rowClassifications.filter(c => c.state === 'blank').length;
  const uncheckedExistingIds = Array.from(
    new Set(rowInputs.filter(r => !r.included && r.existingId).map(r => r.existingId!))
  );
  const finalDeletedIds = Array.from(
    new Set([
      ...deletedExistingIds,
      ...(deleteUncheckedExisting ? uncheckedExistingIds : []),
    ])
  );
  const validRows = rowInputs.filter(isTimesheetDraftRowValid);

  const handleSaveAll = useCallback(
    (keepOpenAndAdvance?: string | null) => {
      if (incompleteEntries.length > 0) {
        const preview = incompleteEntries
          .slice(0, 3)
          .map(({ row, info }) => `${row.empName} (${info.reason})`)
          .join(', ');
        const suffix = incompleteEntries.length > 3 ? `, +${incompleteEntries.length - 3} more` : '';
        setValidationError(
          `${incompleteEntries.length} incomplete row(s) cannot be skipped silently: ${preview}${suffix}. Complete fields, switch to Absent/Leave, or uncheck them.`
        );
        return;
      }

      if (!validRows.length && finalDeletedIds.length === 0) {
        if (keepOpenAndAdvance) {
          setValidationError(null);
          setCopyFeedback('Skipped empty team, loaded next coordinator.');
          setIsDirty(false);
          setSelectedCoord(keepOpenAndAdvance);
          setSearchQuery('');
          setRoleFilter('ALL');
          setLogFilter('all');
          return;
        }
        setValidationError(
          editingId
            ? 'Row data is invalid. Ensure Work Order & Hours (>0) are filled for Present/Late, or use Absent/Leave.'
            : 'No valid rows or deletions to submit. Fill in Work Order & Hours (>0) for working crew, or mark Absent/Leave.'
        );
        return;
      }

      setValidationError(null);
      const payload = validRows.map(r => {
        const proj = findProjectByWoQuery(r.workOrder, projects);
        const asm = proj && (proj.assemblies || []).find(a => a.id === r.assemblyId);
        const task = asm && (asm.tasks || []).find(t => t.id === r.taskId);
        const parsedHrs = Math.max(0, parseFloat(r.totalHours) || 0);
        return {
          id: r.existingId,
          empId: r.empId,
          empName: r.empName,
          position: r.position,
          workOrder: r.workOrder.trim(),
          projectId: proj ? proj.id : '',
          assemblyId: r.assemblyId || '',
          assemblyName: asm ? asm.name : '',
          taskId: r.taskId || '',
          taskName: task ? task.name : '',
          category: r.category || '',
          totalHours: parsedHrs,
          status: r.status,
          desc: r.desc.trim(),
        };
      });

      setIsDirty(false);
      setPendingDiscardAction(null);

      if (keepOpenAndAdvance) {
        const nextLabel = keepOpenAndAdvance === '__UNASSIGNED__' ? 'No Coordinator' : keepOpenAndAdvance;
        onSave(payload, { deletedIds: finalDeletedIds, keepOpen: true });
        setCopyFeedback(`Saved ${payload.length} log(s). Loaded team: ${nextLabel}.`);
        setSearchQuery('');
        setRoleFilter('ALL');
        setLogFilter('all');
        setSelectedCoord(keepOpenAndAdvance);
      } else {
        onSave(payload, { deletedIds: finalDeletedIds });
      }
    },
    [incompleteEntries, validRows, finalDeletedIds, editingId, projects, onSave]
  );

  const anyDropdownOpen =
    personMenuOpen ||
    batchWoOpen ||
    Object.values(rowDropdownOpen).some(Boolean);

  // Keyboard shortcuts: Ctrl/Cmd+Enter submits, Escape dismisses open dropdowns first then modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSaveAll(null);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (anyDropdownOpen) {
          setPersonMenuOpen(false);
          setBatchWoOpen(false);
          setRowDropdownOpen({});
          return;
        }
        if (pendingDiscardAction) {
          setPendingDiscardAction(null);
          return;
        }
        guardUnsavedChanges('close form', onClose);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, anyDropdownOpen, pendingDiscardAction, handleSaveAll, guardUnsavedChanges, onClose]);

  if (!isOpen) return null;

  const switchTeam = (nextVal: string) => {
    if (nextVal === selectedCoord && !focusEmpId) return;
    guardUnsavedChanges('switch team', () => {
      setFocusEmpId(null);
      setCopyFeedback(null);
      setValidationError(null);
      setSearchQuery('');
      setRoleFilter('ALL');
      setLogFilter('all');
      setSelectedCoord(nextVal);
    });
  };

  const scrollAndHighlightEmp = (empId: string) => {
    setHighlightedEmpId(empId);
    setTimeout(() => {
      const el = rowRefs.current[empId];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
    setTimeout(() => {
      setHighlightedEmpId(prev => (prev === empId ? null : prev));
    }, 2200);
  };

  const handleSelectPersonnelSuggestion = (suggestion: PersonnelSuggestion, actionMode: 'select' | 'split' = 'select') => {
    const emp = suggestion.employee;
    const autoPosition = emp.position?.trim() || 'Crew';
    setPersonQuery('');
    setPersonMenuOpen(false);
    setValidationError(null);

    if (suggestion.inDraft) {
      setSearchQuery('');
      setRoleFilter('ALL');
      setLogFilter('all');

      if (actionMode === 'split') {
        let lastIdx = -1;
        rowInputs.forEach((r, idx) => {
          if (r.empId === emp.id) lastIdx = idx;
        });
        if (lastIdx > -1) {
          handleAddSplitRow(emp.id, lastIdx);
          setCopyFeedback(`Added split Work Order row for ${emp.name}.`);
          scrollAndHighlightEmp(emp.id);
          return;
        }
      }

      setRowInputs(prev =>
        prev.map(r => (r.empId === emp.id ? { ...r, included: true } : r))
      );
      setCopyFeedback(`Focused ${emp.name} (${autoPosition}).`);
      scrollAndHighlightEmp(emp.id);
      return;
    }

    const existingLogs = timesheets.filter(ts => ts.date === timesheetDate && ts.empId === emp.id);
    const addedRows: RowInput[] =
      existingLogs.length > 0
        ? existingLogs.map((log, lIdx) => ({
            rowKey: log.id || `${emp.id}_${lIdx}_${Date.now()}`,
            existingId: log.id,
            empId: emp.id,
            empName: emp.name,
            position: autoPosition,
            workOrder: log.workOrder || '',
            assemblyId: log.assemblyId || '',
            taskId: log.taskId || '',
            category: log.category || getDefaultCategoryForPosition(autoPosition),
            totalHours: String(log.totalHours ?? 0),
            status: log.status || 'present',
            desc: log.desc || '',
            included: true,
          }))
        : [
            {
              rowKey: `${emp.id}_custom_${Date.now()}`,
              empId: emp.id,
              empName: emp.name,
              position: autoPosition,
              workOrder: batchWoLegs.length === 1 ? batchWoLegs[0].workOrder : '',
              assemblyId: batchWoLegs.length === 1 ? batchWoLegs[0].assemblyId : '',
              taskId: batchWoLegs.length === 1 ? batchWoLegs[0].taskId : '',
              category: getDefaultCategoryForPosition(autoPosition),
              totalHours: batchWoLegs.length === 1 ? (batchWoLegs[0].totalHours || '8') : '',
              status: 'present',
              desc: '',
              included: true,
            },
          ];

    setSearchQuery('');
    setRoleFilter('ALL');
    setLogFilter('all');
    setRowInputs(prev => [...addedRows, ...prev]);
    setIsDirty(true);
    setCopyFeedback(
      `Added ${emp.name}${emp.coordinator ? ` (${emp.coordinator})` : ''} to sheet.`
    );
    scrollAndHighlightEmp(emp.id);
  };

  const toggleBatchWoSuggestion = (sug: WorkOrderSuggestion, closeAfter = false) => {
    const existingIdx = batchWoLegs.findIndex(
      l => l.workOrder.trim().toLowerCase() === sug.woCode.trim().toLowerCase()
    );
    if (existingIdx > -1) {
      const next = batchWoLegs.filter((_, i) => i !== existingIdx);
      if (next.length > 1 && globalHrs === '') {
        const split = distributeHoursAcrossLegs(8, next.length);
        setBatchWoLegs(next.map((leg, idx) => ({ ...leg, totalHours: split[idx] || leg.totalHours })));
      } else {
        setBatchWoLegs(next);
      }
      return;
    }

    const cascade = resolveAutoCascadeForWo(sug.woCode, projects);
    const nextLegsRaw: BatchWoLeg[] = [
      ...batchWoLegs,
      {
        legKey: `${sug.project.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        workOrder: sug.woCode,
        assemblyId: cascade.assemblyId,
        taskId: cascade.taskId,
        totalHours: globalHrs.trim() || '8',
      },
    ];

    if (nextLegsRaw.length > 1) {
      const targetShift = Number(globalHrs) > 0 ? Number(globalHrs) : 8;
      const splitHrs = distributeHoursAcrossLegs(targetShift, nextLegsRaw.length);
      setBatchWoLegs(nextLegsRaw.map((l, idx) => ({ ...l, totalHours: splitHrs[idx] || l.totalHours })));
    } else {
      setBatchWoLegs(nextLegsRaw);
    }

    setBatchWoQuery('');
    if (closeAfter) {
      setBatchWoOpen(false);
    }
  };

  const handleBatchWoLegChange = (legIdx: number, patch: Partial<BatchWoLeg>) => {
    setBatchWoLegs(prev =>
      prev.map((leg, i) => {
        if (i !== legIdx) return leg;
        const nextLeg = { ...leg, ...patch };
        if (patch.assemblyId !== undefined) {
          const proj = findProjectByWoQuery(nextLeg.workOrder, projects);
          const asm = proj?.assemblies?.find(a => a.id === patch.assemblyId);
          const tasks = asm?.tasks || [];
          nextLeg.taskId = tasks.length === 1 ? tasks[0].id : '';
        }
        return nextLeg;
      })
    );
  };

  const handleRemoveBatchWoLeg = (legIdx: number) => {
    setBatchWoLegs(prev => {
      const next = prev.filter((_, i) => i !== legIdx);
      if (next.length === 1 && globalHrs.trim() === '') {
        return [{ ...next[0], totalHours: '8' }];
      }
      return next;
    });
  };

  const handleDistributeBatchHours = (shiftHours: number) => {
    if (batchWoLegs.length === 0) {
      setGlobalHrs(String(shiftHours));
      return;
    }
    const split = distributeHoursAcrossLegs(shiftHours, batchWoLegs.length);
    setBatchWoLegs(prev => prev.map((l, i) => ({ ...l, totalHours: split[i] || l.totalHours })));
    if (batchWoLegs.length === 1) {
      setGlobalHrs(String(shiftHours));
    }
  };

  const handleCopyPreviousDay = () => {
    if (!prevCopyData.sourceDate || prevCopyData.logs.length === 0) return;

    const logsByEmp = new Map<string, TimesheetEntry[]>();
    prevCopyData.logs.forEach(log => {
      if (!logsByEmp.has(log.empId)) logsByEmp.set(log.empId, []);
      logsByEmp.get(log.empId)!.push(log);
    });

    const nextRows: RowInput[] = [];
    const processedEmpIds = new Set<string>();
    const droppedExistingIds: string[] = [];
    let copiedRowsCount = 0;

    rowInputs.forEach(row => {
      if (processedEmpIds.has(row.empId)) return;
      processedEmpIds.add(row.empId);

      const empCurrentRows = rowInputs.filter(r => r.empId === row.empId);
      const empPrevLogs = logsByEmp.get(row.empId);

      if (empPrevLogs && empPrevLogs.length > 0) {
        empPrevLogs.forEach((prevLog, idx) => {
          const existingMatch = empCurrentRows[idx];
          copiedRowsCount++;
          nextRows.push({
            rowKey: existingMatch?.rowKey || `${row.empId}_copy_${idx}_${Date.now()}`,
            existingId: existingMatch?.existingId,
            empId: row.empId,
            empName: row.empName,
            position: row.position,
            workOrder: prevLog.workOrder || '',
            assemblyId: prevLog.assemblyId || '',
            taskId: prevLog.taskId || '',
            category: prevLog.category || getDefaultCategoryForPosition(row.position),
            totalHours: String(prevLog.totalHours ?? (prevLog.status === 'absent' || prevLog.status === 'leave' ? 0 : 8)),
            status: prevLog.status || 'present',
            desc: prevLog.desc || '',
            included: true,
          });
        });
        if (empCurrentRows.length > empPrevLogs.length) {
          empCurrentRows.slice(empPrevLogs.length).forEach(leftover => {
            if (leftover.existingId) droppedExistingIds.push(leftover.existingId);
          });
        }
      } else {
        nextRows.push(...empCurrentRows);
      }
    });

    if (droppedExistingIds.length > 0) {
      setDeletedExistingIds(prev => Array.from(new Set([...prev, ...droppedExistingIds])));
    }
    setRowInputs(nextRows);
    setIsDirty(true);
    setValidationError(null);
    setCopyFeedback(`Copied ${copiedRowsCount} log(s) from ${prevCopyData.sourceDate}. Review & submit.`);
  };

  const handleRowWoInput = (idx: number, val: string) => {
    const updated = [...rowInputs];
    const current = updated[idx];
    const matchedProj = findProjectByWoQuery(val, projects);
    const cascade = matchedProj ? resolveAutoCascadeForWo(val, projects) : { assemblyId: '', taskId: '' };
    const shouldAutoHours =
      matchedProj &&
      (!current.totalHours || current.totalHours.trim() === '') &&
      (current.status === 'present' || current.status === 'late');

    updated[idx] = {
      ...current,
      workOrder: val,
      assemblyId: cascade.assemblyId,
      taskId: cascade.taskId,
      totalHours: shouldAutoHours ? '8' : current.totalHours,
    };
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);

    const matches = searchWorkOrderSuggestions(val, projects, { preferredWoCodes, limit: 12 });
    const rowKey = updated[idx].rowKey;
    setRowDropdownMatches(prev => ({ ...prev, [rowKey]: matches }));
    setRowDropdownActiveIdx(prev => ({ ...prev, [rowKey]: 0 }));
    setRowDropdownOpen(prev => ({ ...prev, [rowKey]: matches.length > 0 }));
  };

  const selectRowWoValue = (idx: number, woCode: string) => {
    const updated = [...rowInputs];
    const current = updated[idx];
    const rowKey = current.rowKey;
    const cascade = resolveAutoCascadeForWo(woCode, projects);
    const shouldAutoHours =
      (!current.totalHours || current.totalHours.trim() === '') &&
      (current.status === 'present' || current.status === 'late');

    updated[idx] = {
      ...current,
      workOrder: woCode,
      assemblyId: cascade.assemblyId,
      taskId: cascade.taskId,
      totalHours: shouldAutoHours ? '8' : current.totalHours,
    };
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
    setRowDropdownOpen(prev => ({ ...prev, [rowKey]: false }));
  };

  const hasTypedWoPending = batchWoLegs.length === 0 && Boolean(findProjectByWoQuery(batchWoQuery, projects));
  const hasAnyBatchField = Boolean(
    batchWoLegs.length > 0 ||
    hasTypedWoPending ||
    (globalCategory && globalCategory !== '__AUTO__') ||
    globalHrs.trim() ||
    globalStatus ||
    globalDesc.trim()
  );

  const handleApplyBatchAssignment = () => {
    setValidationError(null);
    const useAutoCat = globalCategory === '__AUTO__';

    const effectiveLegs: BatchWoLeg[] =
      batchWoLegs.length > 0
        ? batchWoLegs
        : hasTypedWoPending
          ? [
              {
                legKey: `typed_${Date.now()}`,
                workOrder: batchWoQuery.trim(),
                ...resolveAutoCascadeForWo(batchWoQuery.trim(), projects),
                totalHours: globalHrs.trim() || '8',
              },
            ]
          : [];

    if (effectiveLegs.length > 0) {
      const legsToApply = effectiveLegs.map(l => ({
        workOrder: l.workOrder,
        assemblyId: l.assemblyId,
        taskId: l.taskId,
        totalHours:
          effectiveLegs.length === 1 && globalHrs.trim() !== ''
            ? globalHrs.trim()
            : l.totalHours,
        autoCategory: useAutoCat,
        category: useAutoCat ? '' : globalCategory,
        desc: globalDesc.trim(),
      }));

      const result = applyMultiWorkOrderBatchToDraftRows(rowInputs, legsToApply, projects, {
        onlyEmpty: applyOnlyEmpty,
        statusOverride: (globalStatus || '') as RowInput['status'] | '',
        autoCategoryOverride: useAutoCat,
        categoryOverride: useAutoCat ? '' : globalCategory,
        descOverride: globalDesc.trim(),
      });

      if (result.removedExistingIds.length > 0) {
        setDeletedExistingIds(prev => Array.from(new Set([...prev, ...result.removedExistingIds])));
      }
      setRowInputs(result.nextRows);
      setIsDirty(true);
      setCopyFeedback(
        effectiveLegs.length > 1
          ? `Split ${effectiveLegs.length} Work Orders across ${result.affectedEmployees} crew member(s)${applyOnlyEmpty ? ' (empty crew only)' : ''}.`
          : `Applied ${effectiveLegs[0].workOrder} to ${result.affectedEmployees} checked crew member(s)${applyOnlyEmpty ? ' (empty only)' : ''}.`
      );
      return;
    }

    if (!globalCategory && !globalHrs.trim() && !globalStatus && !globalDesc.trim()) return;
    setIsDirty(true);
    setRowInputs(prev =>
      applyCompositeBulkToDraftRows(
        prev,
        {
          status: (globalStatus || '') as RowInput['status'] | '',
          autoCategory: useAutoCat,
          category: useAutoCat ? '' : globalCategory,
          totalHours: globalHrs.trim(),
          desc: globalDesc.trim(),
        },
        projects,
        { onlyEmpty: applyOnlyEmpty }
      )
    );
    const targetCount = rowInputs.filter(r => r.included).length;
    setCopyFeedback(`Updated ${targetCount} checked row(s)${applyOnlyEmpty ? ' (empty fields only)' : ''}.`);
  };

  const handleQuickFill8hAndRoleCat = () => {
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev => {
      const afterHours = applyBulkActionToDraftRows(
        prev,
        { type: 'totalHours', value: '8' },
        projects,
        { onlyEmpty: true }
      );
      return applyBulkActionToDraftRows(
        afterHours,
        { type: 'autoCategory' },
        projects,
        { onlyEmpty: true }
      );
    });
    setCopyFeedback('Filled 8h & auto role category for empty active rows.');
  };

  const handleRowCheckToggle = (idx: number, checked: boolean) => {
    const updated = [...rowInputs];
    updated[idx] = { ...updated[idx], included: checked };
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  const handleCheckVisibleToggle = (checked: boolean) => {
    const visibleKeys = new Set(filteredRowEntries.map(e => e.row.rowKey));
    setRowInputs(prev =>
      prev.map(row => (visibleKeys.has(row.rowKey) ? { ...row, included: checked } : row))
    );
    setIsDirty(true);
    setValidationError(null);
  };

  const handleAddSplitRow = (empId: string, sourceIdx: number) => {
    const sourceRow = rowInputs[sourceIdx];
    const usedHours = rowInputs
      .filter(r => r.empId === empId && r.included)
      .reduce((sum, r) => sum + (parseFloat(r.totalHours) || 0), 0);

    const newSplitKey = `${empId}_split_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newSplitRow: RowInput = {
      rowKey: newSplitKey,
      empId: sourceRow.empId,
      empName: sourceRow.empName,
      position: sourceRow.position,
      workOrder: '',
      assemblyId: '',
      taskId: '',
      category: sourceRow.category,
      totalHours: calculateSplitRemainingHours(usedHours, 8),
      status: sourceRow.status === 'absent' || sourceRow.status === 'leave' ? 'present' : sourceRow.status,
      desc: '',
      included: true,
    };

    const updated = [...rowInputs];
    updated.splice(sourceIdx + 1, 0, newSplitRow);
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  const handleRemoveSplitRow = (idx: number) => {
    const target = rowInputs[idx];
    if (target?.existingId) {
      setDeletedExistingIds(prev => Array.from(new Set([...prev, target.existingId!])));
    }
    const updated = [...rowInputs];
    updated.splice(idx, 1);
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  const handleClearPrimarySavedRow = (idx: number) => {
    const target = rowInputs[idx];
    if (!target?.existingId) return;
    setDeletedExistingIds(prev => Array.from(new Set([...prev, target.existingId!])));
    const siblingCount = rowInputs.filter(r => r.empId === target.empId).length;
    const updated = [...rowInputs];
    if (siblingCount > 1) {
      updated.splice(idx, 1);
    } else {
      updated[idx] = {
        ...target,
        existingId: undefined,
        workOrder: '',
        assemblyId: '',
        taskId: '',
        totalHours: '',
        status: 'present',
        desc: '',
        included: false,
      };
    }
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  const handleRowFieldChange = (idx: number, field: keyof RowInput, val: string) => {
    const updated = [...rowInputs];
    const nextRow: RowInput = { ...updated[idx], [field]: val } as RowInput;

    if (field === 'assemblyId') {
      const targetProj = findProjectByWoQuery(nextRow.workOrder, projects);
      const asm = targetProj?.assemblies?.find(a => a.id === val);
      const tasks = asm?.tasks || [];
      nextRow.taskId = tasks.length === 1 ? tasks[0].id : '';
    }

    if (field === 'status') {
      if (val === 'absent' || val === 'leave') {
        if (!nextRow.totalHours || nextRow.totalHours === '8') {
          nextRow.totalHours = '0';
        }
      } else if (nextRow.totalHours === '0' || (!nextRow.totalHours && nextRow.workOrder.trim())) {
        nextRow.totalHours = '8';
      }
    }

    updated[idx] = nextRow;
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  const handleWorkerStatusChange = (empId: string, nextStatus: RowInput['status']) => {
    setRowInputs(prev => {
      const empRows = prev.filter(r => r.empId === empId);
      const isOff = nextStatus === 'absent' || nextStatus === 'leave';
      const allZeroOrBlank = empRows.every(
        r => !r.totalHours || r.totalHours.trim() === '' || r.totalHours.trim() === '0'
      );
      const restoredSplit =
        !isOff && allZeroOrBlank && empRows.length > 1
          ? distributeHoursAcrossLegs(8, empRows.length)
          : null;
      let legCounter = 0;

      return prev.map(r => {
        if (r.empId !== empId) return r;
        const pos = legCounter++;
        if (isOff) {
          return { ...r, status: nextStatus, totalHours: '0' };
        }
        if (restoredSplit) {
          return { ...r, status: nextStatus, totalHours: restoredSplit[pos] || r.totalHours };
        }
        const shouldRestoreEight =
          r.totalHours === '0' || (!r.totalHours && Boolean(r.workOrder.trim()) && empRows.length === 1);
        return {
          ...r,
          status: nextStatus,
          totalHours: shouldRestoreEight ? '8' : r.totalHours,
        };
      });
    });
    setIsDirty(true);
    setValidationError(null);
  };

  const handleWorkerIncludeToggle = (empId: string, checked: boolean) => {
    setRowInputs(prev =>
      prev.map(r => (r.empId === empId ? { ...r, included: checked } : r))
    );
    setIsDirty(true);
    setValidationError(null);
  };

  const handleEvenSplitWorkerHours = (empId: string, shiftHours: number) => {
    setRowInputs(prev => evenSplitEmployeeDraftRows(prev, empId, shiftHours));
    setIsDirty(true);
    setValidationError(null);
  };

  const batchLegsTotalHours = Math.round(
    batchWoLegs.reduce((sum, l) => sum + (parseFloat(l.totalHours) || 0), 0) * 10
  ) / 10;

  const allVisibleChecked =
    filteredRowEntries.length > 0 && filteredRowEntries.every(e => e.row.included);

  const hasActiveFilter =
    Boolean(searchQuery.trim()) || roleFilter !== 'ALL' || logFilter !== 'all';

  // Shared Batch Multi-WO Assign Block (used smoothly in both < lg scrollable workspace & lg pinned bar)
  const renderBatchMultiWoPanel = () => {
    if (editingId || !batchToolsOpen || (rowInputs.length === 0 && selectedCoord !== '__CUSTOM__')) {
      return null;
    }

    return (
      <div className="p-2.5 sm:p-3 rounded-lg border border-base-border bg-base-surface space-y-2.5 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2">
          {/* Multi-WO Smart Autocomplete Picker */}
          <div className="relative sm:col-span-2 lg:flex-1 lg:min-w-[220px] lg:max-w-[270px]">
            <Layers className="w-3.5 h-3.5 text-base-blue absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={batchWoQuery}
              onChange={(e) => {
                setBatchWoQuery(e.target.value);
                setBatchWoActiveIdx(0);
                setBatchWoOpen(true);
              }}
              onFocus={() => {
                setBatchWoActiveIdx(0);
                setBatchWoOpen(true);
              }}
              onBlur={() => setTimeout(() => setBatchWoOpen(false), 160)}
              onKeyDown={(e) => {
                if (!batchWoOpen) {
                  if (e.key === 'ArrowDown') {
                    setBatchWoOpen(true);
                    setBatchWoActiveIdx(0);
                  }
                  return;
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setBatchWoActiveIdx(i =>
                    batchWoSuggestions.length > 0 ? (i + 1) % batchWoSuggestions.length : 0
                  );
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setBatchWoActiveIdx(i =>
                    batchWoSuggestions.length > 0
                      ? (i - 1 + batchWoSuggestions.length) % batchWoSuggestions.length
                      : 0
                  );
                } else if (e.key === 'Enter' && batchWoSuggestions[batchWoActiveIdx]) {
                  e.preventDefault();
                  toggleBatchWoSuggestion(batchWoSuggestions[batchWoActiveIdx], false);
                }
              }}
              placeholder={
                batchWoLegs.length === 0
                  ? 'Add 1 or more Work Orders...'
                  : `+ Add another WO (${batchWoLegs.length} selected)`
              }
              className="w-full min-h-[42px] lg:min-h-[34px] pl-8 pr-8 py-1.5 bg-base-bg text-base-blue text-xs rounded-md border border-base-border focus:border-base-blue outline-none font-condensed font-bold"
            />
            {batchWoQuery && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setBatchWoQuery('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer p-1"
                aria-label="Clear WO search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {batchWoOpen && (
              <div className="absolute top-11 lg:top-9 left-0 right-0 sm:w-96 max-w-[calc(100vw-24px)] max-h-60 overflow-y-auto bg-base-surface border border-base-border2 rounded-lg shadow-elevated z-50 divide-y divide-base-border/35">
                <div className="px-2.5 py-2 bg-base-surface2 text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted flex items-center justify-between">
                  <span>Tap to toggle 1 or multiple WOs</span>
                  {batchWoLegs.length > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setBatchWoOpen(false);
                      }}
                      className="text-base-accent hover:underline cursor-pointer px-1.5 py-0.5"
                    >
                      Done ({batchWoLegs.length})
                    </button>
                  )}
                </div>
                {batchWoSuggestions.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-base-muted text-center">
                    No matching active Work Orders.
                  </div>
                ) : (
                  batchWoSuggestions.map((sug, sIdx) => {
                    const selected = batchWoLegs.some(
                      l => l.workOrder.trim().toLowerCase() === sug.woCode.trim().toLowerCase()
                    );
                    const isActive = sIdx === batchWoActiveIdx;
                    return (
                      <div
                        key={sug.project.id}
                        onMouseEnter={() => setBatchWoActiveIdx(sIdx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          toggleBatchWoSuggestion(sug, false);
                        }}
                        className={`px-2.5 py-2.5 lg:py-2 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-base-blue/10'
                            : isActive
                              ? 'bg-base-surface2'
                              : 'hover:bg-base-surface2/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-condensed font-extrabold text-base-blue shrink-0">
                              {sug.woCode}
                            </span>
                            <span className="text-base-text truncate font-medium">
                              {sug.project.name}
                            </span>
                          </div>
                          {(sug.project.gaNumber || sug.matchedAssemblies.length > 0) && (
                            <div className="text-[10px] text-base-muted truncate mt-0.5">
                              {sug.project.gaNumber ? `GA ${sug.project.gaNumber}` : ''}
                              {sug.project.gaNumber && sug.matchedAssemblies.length > 0 ? ' · ' : ''}
                              {sug.matchedAssemblies.length > 0
                                ? `Matches: ${sug.matchedAssemblies.slice(0, 2).join(', ')}`
                                : `${(sug.project.assemblies || []).length} sub-assemblies`}
                            </div>
                          )}
                        </div>
                        <span
                          className={`w-6 h-6 lg:w-5 lg:h-5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'bg-base-blue border-base-blue text-white'
                              : 'border-base-border text-base-muted'
                          }`}
                        >
                          {selected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Single-WO Sub-Assembly & Task when 1 WO selected */}
          {batchWoLegs.length === 1 && (() => {
            const soleLeg = batchWoLegs[0];
            const proj = findProjectByWoQuery(soleLeg.workOrder, projects);
            const asmList = proj?.assemblies || [];
            const selectedAsm = asmList.find(a => a.id === soleLeg.assemblyId);
            const taskList = selectedAsm?.tasks || [];
            return (
              <>
                <div className="sm:col-span-2 lg:col-span-1 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 lg:py-1 rounded-md bg-base-blue/10 border border-base-blue/30 text-base-blue font-condensed font-extrabold text-xs whitespace-nowrap min-h-[38px] lg:min-h-0">
                    <span>{soleLeg.workOrder}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveBatchWoLeg(0)}
                      className="hover:text-base-red cursor-pointer p-0.5"
                      aria-label={`Remove ${soleLeg.workOrder}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                  <select
                    value={soleLeg.assemblyId}
                    onChange={(e) => handleBatchWoLegChange(0, { assemblyId: e.target.value })}
                    disabled={asmList.length === 0}
                    className="flex-1 lg:flex-initial min-h-[40px] lg:min-h-[34px] px-2 py-1.5 bg-base-bg text-base-blue text-xs rounded-md border border-base-border focus:border-base-blue outline-none font-condensed font-bold lg:max-w-[145px] disabled:opacity-40 cursor-pointer"
                  >
                    <option value="">— Sub-Assembly —</option>
                    {asmList.map(asm => (
                      <option key={asm.id} value={asm.id}>{asm.name}</option>
                    ))}
                  </select>
                  <select
                    value={soleLeg.taskId}
                    onChange={(e) => handleBatchWoLegChange(0, { taskId: e.target.value })}
                    disabled={!soleLeg.assemblyId || taskList.length === 0}
                    className="flex-1 lg:flex-initial min-h-[40px] lg:min-h-[34px] px-2 py-1.5 bg-base-bg text-amber-600 dark:text-amber-400 text-xs rounded-md border border-base-border focus:border-amber-500 outline-none font-condensed font-bold lg:max-w-[145px] disabled:opacity-40 cursor-pointer"
                  >
                    <option value="">— Task —</option>
                    {taskList.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
              </>
            );
          })()}

          {/* Category */}
          <select
            value={globalCategory}
            onChange={(e) => setGlobalCategory(e.target.value)}
            className="min-h-[42px] lg:min-h-[34px] px-2.5 py-1.5 bg-base-bg text-emerald-600 dark:text-emerald-400 text-xs rounded-md border border-base-border focus:border-emerald-500 outline-none font-condensed font-bold lg:max-w-[140px] cursor-pointer"
          >
            <option value="__AUTO__">Auto by Role</option>
            <option value="">Keep Existing Cat</option>
            {Object.entries(POSITION_CATEGORIES).map(([posGroup, cats]) => (
              <optgroup key={posGroup} label={posGroup}>
                {cats.map(cat => (
                  <option key={`${posGroup}_${cat}`} value={cat}>
                    {cat}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          {/* Status */}
          <select
            value={globalStatus}
            onChange={(e) => setGlobalStatus(e.target.value)}
            className="min-h-[42px] lg:min-h-[34px] px-2.5 py-1.5 bg-base-bg text-base-text text-xs rounded-md border border-base-border outline-none font-condensed font-bold cursor-pointer"
          >
            <option value="">— Status —</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="absent">Absent</option>
            <option value="leave">Leave</option>
          </select>

          {/* Hours + Presets */}
          {batchWoLegs.length <= 1 && (
            <div className="flex items-center justify-between gap-1 bg-base-bg border border-base-border rounded-md p-1 min-h-[42px] lg:min-h-[34px]">
              <input
                type="number"
                value={globalHrs}
                onChange={(e) => {
                  const v = e.target.value;
                  setGlobalHrs(v);
                  if (batchWoLegs.length === 1) {
                    handleBatchWoLegChange(0, { totalHours: v });
                  }
                }}
                onFocus={(e) => e.currentTarget.select()}
                placeholder="Hrs"
                min="0"
                max="24"
                step="0.5"
                className="w-12 px-1 py-1 bg-transparent text-base-accent text-center text-xs font-condensed font-extrabold outline-none tabular-nums"
              />
              <div className="flex items-center gap-1">
                {HOUR_PRESETS.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      const next = globalHrs === p ? '' : p;
                      setGlobalHrs(next);
                      if (batchWoLegs.length === 1) {
                        handleBatchWoLegChange(0, { totalHours: next });
                      }
                    }}
                    className={`px-2 py-1 lg:px-1.5 lg:py-0.5 rounded text-[11px] lg:text-[10px] font-condensed font-bold tabular-nums cursor-pointer transition-colors ${
                      globalHrs === p
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
                    }`}
                  >
                    {p}h
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Note */}
          <input
            type="text"
            value={globalDesc}
            onChange={(e) => setGlobalDesc(e.target.value)}
            placeholder="Batch note / activity..."
            className="min-h-[42px] lg:min-h-[34px] lg:flex-1 lg:min-w-[130px] lg:max-w-[190px] px-2.5 py-1.5 bg-base-bg text-base-text text-xs rounded-md border border-base-border focus:border-base-accent outline-none"
          />

          {/* Empty Only + Apply CTA */}
          <div className="sm:col-span-2 lg:col-span-1 flex items-center gap-2 flex-wrap">
            <label
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[42px] lg:min-h-[34px] rounded-md border border-base-border bg-base-bg text-xs lg:text-[11px] font-semibold text-base-text cursor-pointer select-none whitespace-nowrap"
              title="Skip crew members who already have a Work Order or value filled"
            >
              <input
                type="checkbox"
                checked={applyOnlyEmpty}
                onChange={(e) => setApplyOnlyEmpty(e.target.checked)}
                className="h-4 w-4 lg:h-3.5 lg:w-3.5 accent-base-accent rounded cursor-pointer"
              />
              <span>Empty Only</span>
            </label>

            <button
              type="button"
              onClick={handleApplyBatchAssignment}
              disabled={!hasAnyBatchField || rowInputs.length === 0}
              className="flex-1 lg:flex-initial min-h-[42px] lg:min-h-[34px] px-3.5 py-1.5 rounded-md bg-base-accent hover:bg-base-accent2 text-base-accent-fg text-xs lg:text-[11px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              {batchWoLegs.length > 1
                ? `Apply ${batchWoLegs.length} WOs`
                : 'Apply to Checked'}
            </button>

            {hasAnyBatchField && (
              <button
                type="button"
                onClick={resetBulkFields}
                className="min-h-[42px] lg:min-h-[34px] px-2.5 py-1.5 text-xs lg:text-[11px] font-condensed font-bold uppercase text-base-muted hover:text-base-text cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Multi-Work Order Split Legs Strip */}
        {batchWoLegs.length > 1 && (
          <div className="pt-2 border-t border-base-border/70 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
              <div className="flex items-center gap-2 font-condensed font-bold uppercase tracking-wider text-base-muted">
                <Split className="w-3.5 h-3.5 text-base-blue" />
                <span>Multi-WO Split ({batchWoLegs.length} legs)</span>
                <span aria-hidden="true">·</span>
                <span className="text-base-text tabular-nums">
                  {batchLegsTotalHours}h / worker
                </span>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mr-1">
                  Even Split:
                </span>
                {HOUR_PRESETS.map(p => (
                  <button
                    key={`split_${p}`}
                    type="button"
                    onClick={() => handleDistributeBatchHours(Number(p))}
                    className="px-2.5 py-1 lg:px-2 lg:py-0.5 rounded border border-base-border bg-base-bg hover:border-base-accent hover:text-base-accent text-[11px] lg:text-[10px] font-condensed font-bold tabular-nums cursor-pointer transition-colors"
                  >
                    {p}h
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
              {batchWoLegs.map((leg, lIdx) => {
                const proj = findProjectByWoQuery(leg.workOrder, projects);
                const asmList = proj?.assemblies || [];
                const selAsm = asmList.find(a => a.id === leg.assemblyId);
                const tList = selAsm?.tasks || [];

                return (
                  <div
                    key={leg.legKey}
                    className="p-2 rounded-md border border-base-border bg-base-bg space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="text-[10px] font-condensed font-extrabold text-base-muted w-4 text-center tabular-nums shrink-0">
                          {lIdx + 1}.
                        </span>
                        <span
                          className="font-condensed font-extrabold text-xs text-base-blue truncate"
                          title={proj ? `${leg.workOrder} · ${proj.name}` : leg.workOrder}
                        >
                          {leg.workOrder}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          value={leg.totalHours}
                          onChange={(e) => handleBatchWoLegChange(lIdx, { totalHours: e.target.value })}
                          onFocus={(e) => e.currentTarget.select()}
                          min="0"
                          max="24"
                          step="0.5"
                          placeholder="Hrs"
                          className="w-12 min-h-[34px] px-1 py-0.5 bg-base-surface border border-base-border rounded text-center text-xs font-condensed font-extrabold text-base-accent outline-none tabular-nums"
                        />
                        <span className="text-[10px] text-base-muted">h</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveBatchWoLeg(lIdx)}
                          className="min-h-[34px] min-w-[30px] p-1 flex items-center justify-center text-base-muted hover:text-base-red cursor-pointer shrink-0"
                          aria-label={`Remove ${leg.workOrder}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={leg.assemblyId}
                        onChange={(e) => handleBatchWoLegChange(lIdx, { assemblyId: e.target.value })}
                        disabled={asmList.length === 0}
                        className="w-full min-w-0 min-h-[34px] px-1.5 py-1 bg-base-surface text-base-text border border-base-border rounded text-[11px] font-condensed font-bold outline-none disabled:opacity-40"
                      >
                        <option value="">{asmList.length === 0 ? 'No Asm' : '— Sub-Asm —'}</option>
                        {asmList.map(asm => (
                          <option key={asm.id} value={asm.id}>{asm.name}</option>
                        ))}
                      </select>
                      <select
                        value={leg.taskId}
                        onChange={(e) => handleBatchWoLegChange(lIdx, { taskId: e.target.value })}
                        disabled={!leg.assemblyId || tList.length === 0}
                        className="w-full min-w-0 min-h-[34px] px-1.5 py-1 bg-base-surface text-amber-600 dark:text-amber-400 border border-base-border rounded text-[11px] font-condensed font-bold outline-none disabled:opacity-40"
                      >
                        <option value="">{!leg.assemblyId ? 'Task' : tList.length === 0 ? 'None' : '— Task —'}</option>
                        {tList.map(t => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Shared Toolbar Controls (rendered pinned on Desktop lg:, inside scrollable canvas on Mobile/Tablet < lg)
  const renderControlsSection = (isCompactTouch: boolean) => (
    <div
      className={`${
        isCompactTouch
          ? 'px-3 py-2 bg-base-surface2 border-b border-base-border space-y-2'
          : 'px-4 py-2.5 bg-base-surface2 border-b border-base-border flex-shrink-0 space-y-2'
      }`}
    >
      {/* Row 1: Team Select, Personnel Smart Autocomplete, Quick Action Shortcuts */}
      <div className={isCompactTouch ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'flex items-end gap-2.5 flex-wrap'}>
        {/* Team / Squad */}
        <div className={isCompactTouch ? 'flex flex-col gap-1 min-w-0' : 'flex flex-col gap-1 min-w-[180px] max-w-[225px]'}>
          <label className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted">
            Team / Squad
          </label>
          <select
            value={selectedCoord}
            onChange={(e) => switchTeam(e.target.value)}
            disabled={!!editingId}
            className={`w-full px-2.5 py-1.5 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer ${
              isCompactTouch ? 'min-h-[40px]' : 'min-h-[38px]'
            }`}
          >
            <option value="__ALL__">All Active Crew ({activeEmployees.length})</option>
            {hasUnassignedActive && <option value="__UNASSIGNED__">No Coordinator</option>}
            <option value="__CUSTOM__">Custom Squad (Add via Search)</option>
            {validCoordinators.map(c => {
              const p = coordinatorProgressMap.get(c);
              return (
                <option key={c} value={c}>
                  {c} {p ? `(${p.logged}/${p.total} logged)` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* Smart Personnel Autocomplete */}
        {!editingId && (
          <div className={isCompactTouch ? 'flex flex-col gap-1 relative min-w-0' : 'flex flex-col gap-1 flex-1 min-w-[220px] max-w-[340px] relative'}>
            <label className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-accent flex items-center gap-1">
              <UserPlus className="w-3 h-3" />
              <span>Quick Add / Jump Personnel</span>
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-base-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={personQuery}
                onChange={(e) => {
                  setPersonQuery(e.target.value);
                  setPersonActiveIdx(0);
                  setPersonMenuOpen(true);
                }}
                onFocus={() => {
                  setPersonActiveIdx(0);
                  setPersonMenuOpen(true);
                }}
                onBlur={() => setTimeout(() => setPersonMenuOpen(false), 160)}
                onKeyDown={(e) => {
                  if (!personMenuOpen) {
                    if (e.key === 'ArrowDown') {
                      setPersonMenuOpen(true);
                      setPersonActiveIdx(0);
                    }
                    return;
                  }
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setPersonActiveIdx(i =>
                      personnelSuggestions.length > 0 ? (i + 1) % personnelSuggestions.length : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setPersonActiveIdx(i =>
                      personnelSuggestions.length > 0
                        ? (i - 1 + personnelSuggestions.length) % personnelSuggestions.length
                        : 0
                    );
                  } else if (e.key === 'Enter' && personnelSuggestions[personActiveIdx]) {
                    e.preventDefault();
                    handleSelectPersonnelSuggestion(personnelSuggestions[personActiveIdx], 'select');
                  }
                }}
                placeholder="Name, ID, trade, or coordinator..."
                className={`w-full pl-8 pr-8 py-1.5 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none ${
                  isCompactTouch ? 'min-h-[40px]' : 'min-h-[38px]'
                }`}
              />
              {personQuery && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setPersonQuery('');
                    setPersonActiveIdx(0);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer p-1"
                  aria-label="Clear personnel search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {personMenuOpen && (
                <div className="absolute top-11 lg:top-10 left-0 right-0 sm:w-[400px] max-w-[calc(100vw-24px)] max-h-64 overflow-y-auto bg-base-surface border border-base-border2 rounded-lg shadow-elevated z-50 divide-y divide-base-border/40">
                  {personnelSuggestions.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-base-muted text-center">
                      No matching active personnel found.
                    </div>
                  ) : (
                    personnelSuggestions.map((sug, sIdx) => {
                      const { employee: emp, inDraft, loggedHoursOnDate } = sug;
                      const isActive = sIdx === personActiveIdx;
                      return (
                        <div
                          key={emp.id}
                          onMouseEnter={() => setPersonActiveIdx(sIdx)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectPersonnelSuggestion(sug, 'select');
                          }}
                          className={`px-3 py-2.5 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isActive ? 'bg-base-surface2' : 'hover:bg-base-surface2/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-base-text truncate flex items-center gap-1.5">
                              <span>{emp.name}</span>
                              {emp.empNo && (
                                <span className="text-[10px] font-mono text-base-muted font-normal">
                                  {emp.empNo}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-base-muted truncate flex items-center gap-1.5 tabular-nums">
                              <span>{emp.position || 'Crew'}</span>
                              {emp.coordinator && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{emp.coordinator}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className={loggedHoursOnDate > 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                                {loggedHoursOnDate > 0 ? `${loggedHoursOnDate}h logged` : 'Unlogged'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {inDraft && (
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleSelectPersonnelSuggestion(sug, 'split');
                                }}
                                className="px-2 py-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-condensed font-bold uppercase tracking-wider hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                                title="Add split Work Order row for this worker"
                              >
                                + Split WO
                              </button>
                            )}
                            <span
                              className={`px-2 py-1.5 rounded text-[10px] font-condensed font-bold uppercase tracking-wider whitespace-nowrap ${
                                inDraft
                                  ? 'bg-base-surface2 text-base-muted border border-base-border'
                                  : 'bg-base-accent text-base-accent-fg'
                              }`}
                            >
                              {inDraft ? 'Jump' : '+ Add'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quick Crew Actions (all visible & wrapped cleanly on mobile/tablet) */}
        {!editingId && (rowInputs.length > 0 || selectedCoord === '__CUSTOM__') && (
          <div className={isCompactTouch ? 'sm:col-span-2 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5' : 'flex items-center gap-1.5 flex-wrap'}>
            {focusEmpId && (
              <button
                type="button"
                onClick={() => {
                  guardUnsavedChanges('load full team', () => {
                    setFocusEmpId(null);
                    setCopyFeedback(null);
                  });
                }}
                className="px-2.5 py-1.5 rounded-lg bg-base-surface border border-base-border hover:border-base-accent text-[11px] sm:text-xs font-condensed font-bold uppercase tracking-wider text-base-text flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap min-h-[40px] lg:min-h-[38px]"
              >
                <Users className="h-3.5 w-3.5 text-base-accent shrink-0" />
                <span>Full Team</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyPreviousDay}
              disabled={!prevCopyData.sourceDate || rowInputs.length === 0}
              title={
                prevCopyData.sourceDate
                  ? `Copy WO, Sub-Assy, Task & Hours from ${prevCopyData.sourceDate}`
                  : 'No prior logs found for this team'
              }
              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] sm:text-xs font-condensed font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed min-h-[40px] lg:min-h-[38px]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{prevCopyData.sourceDate ? `Copy ${prevCopyData.sourceDate}` : 'Copy Prev'}</span>
            </button>

            <button
              type="button"
              onClick={handleQuickFill8hAndRoleCat}
              disabled={rowInputs.length === 0}
              title="Fill 8h and Auto Role Category for active rows with empty hours"
              className="px-2.5 py-1.5 rounded-lg bg-base-accent/10 border border-base-accent/30 hover:bg-base-accent/20 text-base-accent text-[11px] sm:text-xs font-condensed font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-40 min-h-[40px] lg:min-h-[38px]"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" />
              <span>8h + Role Cat</span>
            </button>

            <button
              type="button"
              onClick={() => setBatchToolsOpen(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] sm:text-xs font-condensed font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap min-h-[40px] lg:min-h-[38px] transition-colors ${
                batchToolsOpen
                  ? 'bg-base-surface border-base-accent/40 text-base-text'
                  : 'bg-base-bg border-base-border text-base-muted hover:text-base-text'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-base-accent shrink-0" />
              <span>
                {batchToolsOpen ? 'Hide Batch' : 'Batch Multi-WO'}
                {batchWoLegs.length > 0 ? ` (${batchWoLegs.length})` : ''}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 1-Click Quick Team Switcher (wraps cleanly so all teams are visible at once) */}
      {!editingId && !focusEmpId && validCoordinators.length > 0 && validCoordinators.length <= 6 && (
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          <span className="font-condensed font-bold uppercase tracking-wider text-base-muted mr-0.5 shrink-0">Teams:</span>
          {coordinatorSequence.map(c => {
            const prog = coordinatorProgressMap.get(c);
            const label = c === '__UNASSIGNED__' ? 'Unassigned' : c;
            const active = selectedCoord === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => switchTeam(c)}
                className={`px-2.5 py-1 rounded-md border font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap tabular-nums min-h-[34px] lg:min-h-0 ${
                  active
                    ? 'bg-base-accent text-base-accent-fg border-base-accent'
                    : 'bg-base-bg text-base-muted border-base-border hover:text-base-text hover:border-base-accent/40'
                }`}
              >
                {label} {prog ? `(${prog.logged}/${prog.total})` : ''}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => switchTeam('__ALL__')}
            className={`px-2.5 py-1 rounded-md border font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap tabular-nums min-h-[34px] lg:min-h-0 ${
              selectedCoord === '__ALL__'
                ? 'bg-base-accent text-base-accent-fg border-base-accent'
                : 'bg-base-bg text-base-muted border-base-border hover:text-base-text hover:border-base-accent/40'
            }`}
          >
            All ({activeEmployees.length})
          </button>
          <button
            type="button"
            onClick={() => switchTeam('__CUSTOM__')}
            className={`px-2.5 py-1 rounded-md border font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap min-h-[34px] lg:min-h-0 ${
              selectedCoord === '__CUSTOM__'
                ? 'bg-base-accent text-base-accent-fg border-base-accent'
                : 'bg-base-bg text-base-muted border-base-border hover:text-base-text hover:border-base-accent/40'
            }`}
          >
            Custom Squad
          </button>
        </div>
      )}

      {/* Collapsible Batch Multi-WO Assign Panel */}
      {renderBatchMultiWoPanel()}

      {/* Filter & Live Shift Summary */}
      {!editingId && rowInputs.length > 0 && (
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap w-full lg:w-auto">
            <div className="relative flex-1 min-w-[130px] lg:w-48 lg:flex-initial">
              <Search className="w-3.5 h-3.5 text-base-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter crew / WO..."
                className="w-full min-h-[38px] lg:min-h-[34px] pl-8 pr-7 py-1 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer"
                  aria-label="Clear filter"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {availableRoleGroups.length > 1 && (
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="min-h-[38px] lg:min-h-[34px] px-2 py-1 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer max-w-[140px]"
              >
                <option value="ALL">All Roles</option>
                {availableRoleGroups.map(role => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            )}

            <div className="grid grid-cols-4 sm:inline-flex items-center gap-0.5 p-0.5 bg-base-bg rounded-lg border border-base-border text-[10px] sm:text-[11px] font-condensed font-bold uppercase tracking-wider tabular-nums w-full sm:w-auto">
              {([
                { id: 'all', label: `All (${filterCounts.all})` },
                { id: 'unlogged', label: `Unlog (${filterCounts.unlogged})` },
                { id: 'logged', label: `Log (${filterCounts.logged})` },
                { id: 'overtime', label: `OT (${filterCounts.overtime})` },
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id)}
                  className={`px-1.5 sm:px-2 py-1.5 lg:py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap text-center truncate ${
                    logFilter === tab.id
                      ? 'bg-base-surface text-base-text border border-base-border/60'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-x-2 gap-y-0.5 text-[11px] text-base-muted font-condensed font-bold uppercase tracking-wider tabular-nums flex-wrap">
            <span className="text-emerald-600 dark:text-emerald-400">
              Present: {shiftSummary.presentCount}
            </span>
            {shiftSummary.lateCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400">Late: {shiftSummary.lateCount}</span>
              </>
            )}
            {shiftSummary.absentLeaveCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Abs/Leave: {shiftSummary.absentLeaveCount}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              Hours: <strong className="text-base-text">{shiftSummary.totalHours}h</strong>{' '}
              (Reg {shiftSummary.regularHours}h{shiftSummary.overtimeHours > 0 ? ` · OT +${shiftSummary.overtimeHours}h` : ''})
            </span>
            {shiftSummary.overloadCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-base-red">Overload &gt;12h: {shiftSummary.overloadCount}</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );

  // Mobile & Tablet Responsive Cards (1 Worker = 1 Card with multi-WO legs inside)
  const renderMobileTabletCards = () => {
    if (rowInputs.length === 0) {
      return (
        <div className="text-center p-10 text-base-muted flex flex-col items-center justify-center">
          <ClipboardCheck className="h-10 w-10 text-base-border mb-3" />
          <p className="text-sm font-semibold text-base-text">
            {selectedCoord === '__CUSTOM__'
              ? 'Custom squad sheet is empty.'
              : 'No active employees found for this team.'}
          </p>
          <p className="text-xs text-base-muted mt-1 max-w-sm">
            Use Quick Add / Jump Personnel above to add crew members by name, ID, or trade.
          </p>
        </div>
      );
    }

    if (filteredWorkerGroups.length === 0) {
      return (
        <div className="text-center p-10 text-base-muted flex flex-col items-center justify-center gap-2">
          <p className="text-sm font-semibold">No crew rows match the current search or filter.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setRoleFilter('ALL');
              setLogFilter('all');
            }}
            className="min-h-[42px] px-4 py-2 rounded-lg border border-base-border bg-base-surface2 text-xs font-condensed font-bold uppercase tracking-wider text-base-text hover:border-base-accent cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      );
    }

    return (
      <div className="p-2.5 sm:p-3 space-y-2.5">
        {!editingId && (
          <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-base-surface2 border border-base-border text-xs">
            <span className="font-condensed font-bold uppercase tracking-wider text-base-muted tabular-nums">
              {filteredWorkerGroups.length} crew
              {filteredRowEntries.length > filteredWorkerGroups.length
                ? ` · ${filteredRowEntries.length} WO legs`
                : ''}
            </span>
            <label className="inline-flex items-center gap-2 font-condensed font-bold uppercase tracking-wider text-base-text cursor-pointer min-h-[36px]">
              <span>{hasActiveFilter ? 'Include Filtered' : 'Include All'}</span>
              <input
                type="checkbox"
                checked={allVisibleChecked}
                onChange={(e) => handleCheckVisibleToggle(e.target.checked)}
                className="h-4 w-4 accent-base-accent rounded cursor-pointer"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredWorkerGroups.map((grp) => {
            const firstLeg = grp.legs[0];
            const lastLeg = grp.legs[grp.legs.length - 1];
            const isMultiWo = grp.legs.length > 1;
            const isAbsentOrLeave = grp.status === 'absent' || grp.status === 'leave';
            const hasIncomplete = grp.legs.some(l => l.classification?.state === 'incomplete');
            const hasDuplicate = grp.legs.some(l => duplicateRowKeys.has(l.row.rowKey));
            const isHighlighted = highlightedEmpId === grp.empId;
            const cats = getCategoriesForPosition(grp.position);
            const remainingToEight = Math.round(Math.max(0, 8 - grp.totalHours) * 10) / 10;

            return (
              <div
                key={grp.empId}
                ref={el => {
                  rowRefs.current[grp.empId] = el;
                }}
                className={`p-2.5 sm:p-3 rounded-xl border transition-colors space-y-2 ${
                  grp.included
                    ? 'bg-base-surface border-base-border'
                    : 'bg-base-surface2/40 border-base-border/50 opacity-55 grayscale'
                } ${
                  isHighlighted
                    ? 'border-base-accent ring-1 ring-base-accent/40'
                    : hasIncomplete
                      ? 'border-base-red bg-base-red-dim/15'
                      : hasDuplicate
                        ? 'border-amber-500/50'
                        : ''
                }`}
              >
                {/* Worker Card Header: 1 Person = 1 Daily Status & Total Hours */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`font-bold text-sm text-base-text truncate ${!grp.included ? 'line-through' : ''}`}>
                        {grp.empName}
                      </span>
                      {grp.totalHours > 0 && (
                        <span
                          className={`text-[11px] font-condensed font-bold tabular-nums shrink-0 ${
                            grp.totalHours > 12
                              ? 'text-base-red'
                              : grp.overtimeHours > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          · {grp.totalHours}h
                          {grp.overtimeHours > 0 ? ` (OT +${grp.overtimeHours}h)` : ''}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-base-muted font-condensed font-bold uppercase tracking-wider mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{grp.position || 'Crew'}</span>
                      {isMultiWo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-600 dark:text-emerald-400">{grp.legs.length} WOs</span>
                        </>
                      )}
                      {grp.hasSaved && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-600 dark:text-emerald-400">Saved</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!editingId && !isAbsentOrLeave && (
                      <button
                        type="button"
                        onClick={() => handleAddSplitRow(grp.empId, lastLeg.idx)}
                        disabled={!grp.included}
                        className="min-h-[36px] px-2 rounded-lg border border-emerald-500/30 text-emerald-600 bg-emerald-500/5 text-[11px] font-condensed font-bold uppercase flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        title="Add another Work Order for this worker"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Split</span>
                      </button>
                    )}

                    {!isMultiWo && firstLeg.row.existingId && !editingId && (
                      <button
                        type="button"
                        onClick={() => handleClearPrimarySavedRow(firstLeg.idx)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-base-muted hover:text-base-red hover:bg-base-red-dim/40 cursor-pointer"
                        aria-label="Delete saved log"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    {!editingId && (
                      <label className="min-h-[40px] min-w-[36px] flex items-center justify-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={grp.included}
                          onChange={(e) => handleWorkerIncludeToggle(grp.empId, e.target.checked)}
                          className="h-4 w-4 accent-base-accent rounded cursor-pointer"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Single Attendance Status Row + Multi-WO Quick Even Split */}
                <div className="flex items-end justify-between gap-2 flex-wrap">
                  <div className="min-w-[125px] flex-1 max-w-[175px]">
                    <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-0.5">
                      Daily Status
                    </label>
                    <select
                      value={grp.status}
                      disabled={!grp.included}
                      onChange={(e) =>
                        handleWorkerStatusChange(grp.empId, e.target.value as RowInput['status'])
                      }
                      className={`w-full min-w-0 min-h-[40px] px-2 py-1.5 border rounded-lg text-xs font-condensed font-extrabold uppercase tracking-wide outline-none cursor-pointer disabled:opacity-45 ${getStatusSelectClass(grp.status)}`}
                    >
                      {STATUS_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value} className="bg-base-surface text-base-text">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!isAbsentOrLeave && isMultiWo && (
                    <div className="flex flex-col items-end gap-0.5 min-w-0">
                      <span className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted tabular-nums">
                        {remainingToEight > 0
                          ? `Rem ${remainingToEight}h · Split even:`
                          : `Total ${grp.totalHours}h · Split even:`}
                      </span>
                      <div className="flex items-center gap-1">
                        {[8, 9, 10].map(shiftH => (
                          <button
                            key={shiftH}
                            type="button"
                            disabled={!grp.included}
                            onClick={() => handleEvenSplitWorkerHours(grp.empId, shiftH)}
                            className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-condensed font-bold tabular-nums cursor-pointer disabled:opacity-40 ${
                              grp.totalHours === shiftH
                                ? 'bg-base-accent text-base-accent-fg border-base-accent'
                                : 'bg-base-bg border-base-border text-base-muted hover:text-base-text'
                            }`}
                          >
                            {shiftH}h
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Absent / Leave Compact View vs Multi-WO Legs */}
                {isAbsentOrLeave ? (
                  <input
                    type="text"
                    value={firstLeg.row.desc}
                    disabled={!grp.included}
                    onChange={(e) => handleRowFieldChange(firstLeg.idx, 'desc', e.target.value)}
                    placeholder={`Reason / note for ${grp.status}...`}
                    aria-label="Absence or leave note"
                    className="w-full min-h-[38px] px-2.5 py-1 bg-base-bg text-base-text border border-base-border rounded-lg text-xs outline-none disabled:opacity-50"
                  />
                ) : (
                  <div className={isMultiWo ? 'space-y-2' : 'space-y-2'}>
                    {grp.legs.map(({ row, idx: i, classification }, legPos) => {
                      const targetProj = findProjectByWoQuery(row.workOrder, projects);
                      const assemblyList = (targetProj && targetProj.assemblies) || [];
                      const selectedAsmObj = assemblyList.find(a => a.id === row.assemblyId);
                      const taskList = (selectedAsmObj && selectedAsmObj.tasks) || [];
                      const matches = rowDropdownMatches[row.rowKey] || [];
                      const showDropdown = !!rowDropdownOpen[row.rowKey];
                      const activeSugIdx = rowDropdownActiveIdx[row.rowKey] || 0;
                      const isIncomplete = classification?.state === 'incomplete';
                      const isDuplicate = duplicateRowKeys.has(row.rowKey);
                      const legHourPresets = isMultiWo ? ['2', '4', '6'] : HOUR_PRESETS.slice(0, 3);

                      return (
                        <div
                          key={row.rowKey}
                          className={
                            isMultiWo
                              ? `p-2 rounded-lg border space-y-2 ${
                                  isIncomplete
                                    ? 'border-base-red/60 bg-base-red-dim/10'
                                    : isDuplicate
                                      ? 'border-amber-500/50 bg-amber-500/5'
                                      : 'border-base-border/75 bg-base-surface2/45'
                                }`
                              : 'space-y-2'
                          }
                        >
                          {isMultiWo && (
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-1.5 font-condensed font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                <Split className="w-3 h-3 shrink-0" />
                                <span>Work Order #{legPos + 1}</span>
                                {row.existingId && <span className="text-base-muted font-normal">· Saved</span>}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  row.existingId ? handleClearPrimarySavedRow(i) : handleRemoveSplitRow(i)
                                }
                                className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded text-base-muted hover:text-base-red hover:bg-base-red-dim/40 cursor-pointer"
                                aria-label={`Remove WO #${legPos + 1}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {isIncomplete && classification.reason && (
                            <div className="text-xs text-base-red font-semibold">{classification.reason}</div>
                          )}
                          {!isIncomplete && isDuplicate && (
                            <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold">
                              Duplicate WO / Task / Category
                            </div>
                          )}

                          {/* Hours + Quick Presets */}
                          <div className="min-w-0">
                            <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-0.5">
                              {isMultiWo ? `WO #${legPos + 1} Hours` : 'Hours'}
                            </label>
                            <div className="flex items-center gap-1 min-w-0">
                              <input
                                type="number"
                                value={row.totalHours}
                                disabled={!row.included}
                                onChange={(e) => handleRowFieldChange(i, 'totalHours', e.target.value)}
                                onFocus={(e) => e.currentTarget.select()}
                                placeholder="0"
                                min="0"
                                max="24"
                                step="0.5"
                                className={`flex-1 min-w-0 min-h-[40px] px-1.5 py-1 bg-base-bg text-base-accent border rounded-lg text-center text-sm font-condensed font-extrabold outline-none disabled:opacity-50 tabular-nums ${
                                  isIncomplete && classification.missingOrInvalidHours
                                    ? 'border-base-red ring-1 ring-base-red/40'
                                    : 'border-base-border'
                                }`}
                              />
                              {legHourPresets.map(p => (
                                <button
                                  key={p}
                                  type="button"
                                  disabled={!row.included}
                                  onClick={() => handleRowFieldChange(i, 'totalHours', p)}
                                  className={`min-h-[40px] px-2.5 rounded-lg border text-[11px] font-condensed font-bold tabular-nums cursor-pointer disabled:opacity-40 shrink-0 ${
                                    row.totalHours === p
                                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                                      : 'bg-base-bg border-base-border text-base-muted'
                                  }`}
                                >
                                  {p}h
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Work Order Autocomplete + Category */}
                          <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2">
                            <div className="relative min-w-0">
                              <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-blue mb-0.5">
                                Work Order
                              </label>
                              <input
                                type="text"
                                value={row.workOrder}
                                disabled={!row.included}
                                onChange={(e) => handleRowWoInput(i, e.target.value)}
                                onFocus={() => handleRowWoInput(i, row.workOrder)}
                                onBlur={() =>
                                  setTimeout(() => setRowDropdownOpen(prev => ({ ...prev, [row.rowKey]: false })), 150)
                                }
                                onKeyDown={(e) => {
                                  if (!showDropdown || matches.length === 0) return;
                                  if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setRowDropdownActiveIdx(prev => ({
                                      ...prev,
                                      [row.rowKey]: (activeSugIdx + 1) % matches.length,
                                    }));
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setRowDropdownActiveIdx(prev => ({
                                      ...prev,
                                      [row.rowKey]: (activeSugIdx - 1 + matches.length) % matches.length,
                                    }));
                                  } else if (e.key === 'Enter' && matches[activeSugIdx]) {
                                    e.preventDefault();
                                    selectRowWoValue(i, matches[activeSugIdx].woCode);
                                  }
                                }}
                                placeholder="Type or select WO..."
                                className={`w-full min-w-0 min-h-[40px] px-2.5 py-1.5 bg-base-bg text-base-blue border rounded-lg text-xs font-condensed font-extrabold tracking-wide outline-none disabled:opacity-50 ${
                                  isIncomplete && classification.missingWorkOrder
                                    ? 'border-base-red ring-1 ring-base-red/40'
                                    : 'border-base-blue/25'
                                }`}
                              />
                              {showDropdown && (
                                <div className="absolute top-[60px] left-0 w-[min(320px,calc(100vw-36px))] max-h-48 overflow-y-auto bg-base-surface border border-base-border2 rounded-lg shadow-elevated z-50 divide-y divide-base-border/30">
                                  {matches.map((sug) => (
                                    <div
                                      key={sug.project.id}
                                      onMouseDown={() => selectRowWoValue(i, sug.woCode)}
                                      className="px-3 py-2 text-xs flex flex-col gap-0.5 hover:bg-base-surface2 cursor-pointer"
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="font-condensed font-extrabold text-base-blue shrink-0">
                                          {sug.woCode}
                                        </span>
                                        <span className="text-base-text truncate">{sug.project.name}</span>
                                      </div>
                                      {sug.matchedAssemblies.length > 0 && (
                                        <span className="text-[10px] text-base-muted truncate">
                                          Sub-Asm: {sug.matchedAssemblies.slice(0, 2).join(', ')}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="min-w-0">
                              <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-0.5">
                                Category
                              </label>
                              <select
                                value={row.category}
                                disabled={!row.included}
                                onChange={(e) => handleRowFieldChange(i, 'category', e.target.value)}
                                className="w-full min-w-0 min-h-[40px] px-2 py-1.5 bg-base-bg border border-base-border rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40 text-emerald-600 dark:text-emerald-400"
                              >
                                <option value="">— Category —</option>
                                {cats.map(cat => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Sub-Assembly + Task */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="min-w-0">
                              <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-blue mb-0.5">
                                Sub-Assembly
                              </label>
                              <select
                                value={row.assemblyId}
                                disabled={!row.included || assemblyList.length === 0}
                                onChange={(e) => handleRowFieldChange(i, 'assemblyId', e.target.value)}
                                className="w-full min-w-0 min-h-[38px] px-2 py-1 bg-base-bg text-base-blue border border-base-blue/20 rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40"
                              >
                                <option value="">
                                  {!row.workOrder ? '— WO —' : assemblyList.length === 0 ? '— None —' : '— Sub-Asm —'}
                                </option>
                                {assemblyList.map(asm => (
                                  <option key={asm.id} value={asm.id}>{asm.name}</option>
                                ))}
                              </select>
                            </div>

                            <div className="min-w-0">
                              <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-amber-500 mb-0.5">
                                Task
                              </label>
                              <select
                                value={row.taskId}
                                disabled={!row.included || !row.assemblyId || taskList.length === 0}
                                onChange={(e) => handleRowFieldChange(i, 'taskId', e.target.value)}
                                className="w-full min-w-0 min-h-[38px] px-2 py-1 bg-base-bg text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40"
                              >
                                <option value="">
                                  {!row.assemblyId ? '— Asm —' : taskList.length === 0 ? '— None —' : '— Task —'}
                                </option>
                                {taskList.map(task => (
                                  <option key={task.id} value={task.id}>{task.name}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={row.desc}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'desc', e.target.value)}
                            placeholder="Note / activity..."
                            aria-label="Note"
                            className="w-full min-h-[38px] px-2.5 py-1 bg-base-bg text-base-text border border-base-border rounded-lg text-xs outline-none disabled:opacity-50"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 w-full h-dvh bg-base-surface flex flex-col overflow-hidden animate-in fade-in select-none">

      {/* Slim Full-Width Top Header (Mobile Date + Back/Close integrated) */}
      <div className="px-3 sm:px-5 py-2 border-b border-base-border flex items-center justify-between gap-2 flex-shrink-0 bg-base-surface">
        <div className="min-w-0 flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => guardUnsavedChanges('close form', onClose)}
            className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
            aria-label="Back / Close"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <ListChecks className="hidden lg:block h-5 w-5 text-base-accent shrink-0" />
          <div className="min-w-0">
            <h3 className="font-condensed font-extrabold uppercase text-sm sm:text-lg tracking-wider text-base-text truncate flex items-center gap-2">
              <span>{editingId ? 'Edit Timesheet' : 'Workshop Batch Timesheet'}</span>
              {isDirty && (
                <span className="text-[10px] font-condensed font-bold uppercase text-amber-600 dark:text-amber-400 shrink-0">
                  · Unsaved
                </span>
              )}
            </h3>
            <p className="hidden md:block text-[11px] text-base-muted truncate">
              {editingId
                ? 'Update work order, hours & task allocation'
                : 'Quick-add personnel & split multiple work orders in full-screen view'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            type="date"
            value={timesheetDate}
            onChange={(e) => {
              const nextDate = e.target.value;
              if (!nextDate) return;
              guardUnsavedChanges('change timesheet date', () => {
                setCopyFeedback(null);
                setValidationError(null);
                setTimesheetDate(nextDate);
              });
            }}
            disabled={!!editingId}
            aria-label="Timesheet Date"
            className="w-[134px] sm:w-40 min-h-[40px] lg:min-h-[36px] px-2.5 py-1 bg-base-surface2 text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer tabular-nums"
          />

          <button
            type="button"
            onClick={() => guardUnsavedChanges('close form', onClose)}
            className="hidden lg:flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Global Alerts (pinned cleanly above content only when present) */}
      {(pendingDiscardAction || validationError || copyFeedback) && (
        <div className="px-3 sm:px-5 py-2 bg-base-surface2 border-b border-base-border flex-shrink-0 space-y-1.5">
          {pendingDiscardAction && (
            <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
                <span>Discard unsaved edits and {pendingDiscardAction.label}?</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingDiscardAction(null)}
                  className="px-3 py-1.5 rounded border border-base-border bg-base-surface text-base-text text-[11px] font-bold uppercase cursor-pointer"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={pendingDiscardAction.run}
                  className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold uppercase cursor-pointer"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          {validationError && (
            <div className="px-3 py-2 rounded-lg bg-base-red-dim border border-base-red/30 text-base-red text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{validationError}</span>
              </div>
              <button
                type="button"
                onClick={() => setValidationError(null)}
                className="text-[10px] font-bold uppercase hover:underline cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>
          )}

          {copyFeedback && (
            <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{copyFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setCopyFeedback(null)}
                className="text-[10px] font-bold uppercase hover:underline cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>
          )}
        </div>
      )}

      {/* DESKTOP (lg+): Pinned Controls + Full-Height Spreadsheet Table */}
      <div className="hidden lg:flex lg:flex-col lg:flex-1 lg:min-h-0">
        {renderControlsSection(false)}

        <div className="flex-1 overflow-auto">
          {rowInputs.length === 0 ? (
            <div className="text-center p-14 text-base-muted flex flex-col items-center justify-center">
              <ClipboardCheck className="h-10 w-10 text-base-border mb-3" />
              <p className="text-sm font-semibold text-base-text">
                {selectedCoord === '__CUSTOM__'
                  ? 'Custom squad sheet is empty.'
                  : 'No active employees found for this team.'}
              </p>
              <p className="text-xs text-base-muted mt-1">
                Use Quick Add / Jump Personnel above to add crew members by name, ID, or trade.
              </p>
            </div>
          ) : filteredRowEntries.length === 0 ? (
            <div className="text-center p-12 text-base-muted flex flex-col items-center justify-center gap-2">
              <p className="text-sm font-semibold">No crew rows match the current search or filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setRoleFilter('ALL');
                  setLogFilter('all');
                }}
                className="px-3 py-1.5 rounded-lg border border-base-border bg-base-surface2 text-xs font-condensed font-bold uppercase tracking-wider text-base-text hover:border-base-accent cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-base-surface2 border-b border-base-border text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted sticky top-0 z-30">
                  <th className="py-2 lg:px-2.5 xl:px-4 min-w-[135px] xl:min-w-[175px]">Crew / Role</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 min-w-[125px] xl:min-w-[165px] text-base-blue">Work Order</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 min-w-[110px] xl:min-w-[140px] text-base-blue">Sub-Assembly</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 min-w-[115px] xl:min-w-[150px] text-amber-600 dark:text-amber-400">Task</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 min-w-[105px] xl:min-w-[125px] text-emerald-600 dark:text-emerald-400">Category</th>
                  <th className="py-2 lg:px-1.5 xl:px-2 w-16 xl:w-20 text-center">Hours</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 w-24 text-center">Status</th>
                  <th className="py-2 lg:px-1.5 xl:px-2.5 min-w-[110px] xl:min-w-[150px]">Note</th>
                  <th className="py-2 lg:px-2.5 xl:px-4 w-24 xl:w-28 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <span>{hasActiveFilter ? 'Inc (Filt)' : 'Include'}</span>
                      {!editingId && (
                        <input
                          type="checkbox"
                          checked={allVisibleChecked}
                          onChange={(e) => handleCheckVisibleToggle(e.target.checked)}
                          className="h-3.5 w-3.5 accent-base-accent rounded cursor-pointer"
                          title={hasActiveFilter ? 'Include/Exclude filtered rows' : 'Include/Exclude All Rows'}
                        />
                      )}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-border/40 text-xs">
                {filteredWorkerGroups.map((grp, grpIdx) => {
                  const lastLegIdx = grp.legs[grp.legs.length - 1].idx;
                  const isMultiWo = grp.legs.length > 1;
                  const isAbsentOrLeave = grp.status === 'absent' || grp.status === 'leave';
                  const isHighlighted = highlightedEmpId === grp.empId;

                  return grp.legs.map(({ row, idx: i, classification }, legPos) => {
                    const isFirstLeg = legPos === 0;
                    const targetProj = findProjectByWoQuery(row.workOrder, projects);
                    const assemblyList = (targetProj && targetProj.assemblies) || [];
                    const selectedAsmObj = assemblyList.find(a => a.id === row.assemblyId);
                    const taskList = (selectedAsmObj && selectedAsmObj.tasks) || [];

                    const matches = rowDropdownMatches[row.rowKey] || [];
                    const showDropdown = !!rowDropdownOpen[row.rowKey];
                    const activeSugIdx = rowDropdownActiveIdx[row.rowKey] || 0;
                    const isIncomplete = classification?.state === 'incomplete';
                    const isDuplicate = duplicateRowKeys.has(row.rowKey);

                    return (
                      <tr
                        key={row.rowKey}
                        ref={el => {
                          if (isFirstLeg) rowRefs.current[grp.empId] = el;
                        }}
                        className={`hover:bg-base-surface2/25 transition-colors ${
                          isFirstLeg && grpIdx > 0 ? 'border-t-2 border-base-border' : ''
                        } ${row.included ? '' : 'opacity-45 select-none grayscale'} ${
                          !isFirstLeg ? 'bg-base-surface2/15' : ''
                        } ${
                          isHighlighted
                            ? 'bg-base-accent/10'
                            : isIncomplete
                              ? 'bg-base-red-dim/20'
                              : isDuplicate
                                ? 'bg-amber-500/5'
                                : ''
                        }`}
                      >
                        {isFirstLeg && (
                          <td
                            rowSpan={grp.legs.length}
                            className="py-2 lg:px-2.5 xl:px-4 font-semibold text-base-text align-top border-r border-base-border/35"
                          >
                            <div className="font-bold flex items-center justify-between gap-2">
                              <span className={`truncate ${!grp.included ? 'line-through' : ''}`}>
                                {grp.empName}
                              </span>
                              {grp.totalHours > 0 && (
                                <span
                                  className={`text-[10px] font-condensed font-bold px-1.5 py-0.5 rounded tabular-nums shrink-0 ${
                                    grp.totalHours > 12
                                      ? 'bg-base-red-dim text-base-red border border-base-red/30'
                                      : grp.overtimeHours > 0
                                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {grp.totalHours > 12
                                    ? `OVER ${grp.totalHours}h`
                                    : grp.overtimeHours > 0
                                      ? `${grp.totalHours}h (+${grp.overtimeHours})`
                                      : `${grp.totalHours}h`}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-base-muted flex-wrap">
                              <span className="font-condensed font-bold uppercase">{grp.position || 'Crew'}</span>
                              {isMultiWo && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-condensed font-bold uppercase text-emerald-600 dark:text-emerald-400">
                                    {grp.legs.length} WOs
                                  </span>
                                </>
                              )}
                              {grp.hasSaved && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-condensed uppercase text-emerald-600 dark:text-emerald-400 font-bold">
                                    Saved
                                  </span>
                                </>
                              )}
                            </div>

                            {isMultiWo && !isAbsentOrLeave && (
                              <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                                <span className="text-[10px] font-condensed font-bold uppercase text-base-muted">
                                  Split:
                                </span>
                                {[8, 9, 10].map(shiftH => (
                                  <button
                                    key={shiftH}
                                    type="button"
                                    disabled={!grp.included}
                                    onClick={() => handleEvenSplitWorkerHours(grp.empId, shiftH)}
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-condensed font-bold tabular-nums cursor-pointer disabled:opacity-40 ${
                                      grp.totalHours === shiftH
                                        ? 'bg-base-accent text-base-accent-fg border-base-accent'
                                        : 'bg-base-bg border-base-border text-base-muted hover:text-base-text'
                                    }`}
                                    title={`Split ${shiftH}h evenly across ${grp.legs.length} Work Orders`}
                                  >
                                    ÷{shiftH}h
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                        )}

                        <td className="py-1.5 lg:px-1.5 xl:px-2.5 relative">
                          <div className="flex items-center gap-1.5">
                            {isMultiWo && (
                              <span
                                className="text-[10px] font-condensed font-bold px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0 tabular-nums"
                                title={`Work Order leg #${legPos + 1}`}
                              >
                                #{legPos + 1}
                              </span>
                            )}
                            <input
                              type="text"
                              value={row.workOrder}
                              disabled={!row.included}
                              onChange={(e) => handleRowWoInput(i, e.target.value)}
                              onFocus={() => handleRowWoInput(i, row.workOrder)}
                              onBlur={() =>
                                setTimeout(
                                  () => setRowDropdownOpen(prev => ({ ...prev, [row.rowKey]: false })),
                                  150
                                )
                              }
                              onKeyDown={(e) => {
                                if (!showDropdown || matches.length === 0) return;
                                if (e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  setRowDropdownActiveIdx(prev => ({
                                    ...prev,
                                    [row.rowKey]: (activeSugIdx + 1) % matches.length,
                                  }));
                                } else if (e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  setRowDropdownActiveIdx(prev => ({
                                    ...prev,
                                    [row.rowKey]: (activeSugIdx - 1 + matches.length) % matches.length,
                                  }));
                                } else if (e.key === 'Enter' && matches[activeSugIdx]) {
                                  e.preventDefault();
                                  selectRowWoValue(i, matches[activeSugIdx].woCode);
                                }
                              }}
                              placeholder={isAbsentOrLeave ? '(Optional)' : 'Select WO...'}
                              className={`w-full min-w-0 px-2 py-1 bg-base-bg text-base-blue border rounded text-xs font-condensed font-extrabold tracking-wide outline-none disabled:opacity-50 ${
                                isIncomplete && classification.missingWorkOrder
                                  ? 'border-base-red ring-1 ring-base-red/40'
                                  : 'border-base-blue/25 hover:border-base-blue focus:border-base-blue'
                              }`}
                            />
                          </div>
                          {isIncomplete && classification.reason && (
                            <div className="mt-1 text-[10px] text-base-red font-semibold">{classification.reason}</div>
                          )}
                          {!isIncomplete && isDuplicate && (
                            <div className="mt-1 text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                              Duplicate WO / Task / Category
                            </div>
                          )}
                          {showDropdown && (
                            <div className="absolute top-10 left-2.5 w-72 max-h-48 overflow-y-auto bg-base-surface border border-base-border2 rounded-lg shadow-elevated z-50 divide-y divide-base-border/30">
                              {matches.map((sug, mIdx) => (
                                <div
                                  key={sug.project.id}
                                  onMouseEnter={() =>
                                    setRowDropdownActiveIdx(prev => ({ ...prev, [row.rowKey]: mIdx }))
                                  }
                                  onMouseDown={() => selectRowWoValue(i, sug.woCode)}
                                  className={`px-2.5 py-1.5 text-xs cursor-pointer ${
                                    mIdx === activeSugIdx ? 'bg-base-surface2' : 'hover:bg-base-surface2/60'
                                  }`}
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="font-condensed font-extrabold text-base-blue shrink-0">
                                      {sug.woCode}
                                    </span>
                                    <span className="text-base-text truncate">{sug.project.name}</span>
                                  </div>
                                  {sug.matchedAssemblies.length > 0 && (
                                    <div className="text-[10px] text-base-muted truncate">
                                      Sub-Asm: {sug.matchedAssemblies.slice(0, 2).join(', ')}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="py-1.5 lg:px-1.5 xl:px-2.5">
                          <select
                            value={row.assemblyId}
                            disabled={!row.included || assemblyList.length === 0}
                            onChange={(e) => handleRowFieldChange(i, 'assemblyId', e.target.value)}
                            className="w-full px-2 py-1 bg-base-bg text-base-blue border border-base-blue/20 rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40"
                          >
                            <option value="">
                              {!row.workOrder ? '— Select WO —' : assemblyList.length === 0 ? '— None —' : '— Sub-Asm —'}
                            </option>
                            {assemblyList.map(asm => (
                              <option key={asm.id} value={asm.id}>{asm.name}</option>
                            ))}
                          </select>
                        </td>

                        <td className="py-1.5 lg:px-1.5 xl:px-2.5">
                          <select
                            value={row.taskId}
                            disabled={!row.included || !row.assemblyId || taskList.length === 0}
                            onChange={(e) => handleRowFieldChange(i, 'taskId', e.target.value)}
                            className="w-full px-2 py-1 bg-base-bg text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40"
                          >
                            <option value="">
                              {!row.assemblyId ? '— Select Asm —' : taskList.length === 0 ? '— None —' : '— Task —'}
                            </option>
                            {taskList.map(task => (
                              <option key={task.id} value={task.id}>{task.name}</option>
                            ))}
                          </select>
                        </td>

                        <td className="py-1.5 lg:px-1.5 xl:px-2.5">
                          {(() => {
                            const cats = getCategoriesForPosition(row.position);
                            return (
                              <select
                                value={row.category}
                                disabled={!row.included}
                                onChange={(e) => handleRowFieldChange(i, 'category', e.target.value)}
                                className={`w-full px-2 py-1 bg-base-bg border rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40 ${
                                  row.category
                                    ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400 font-extrabold bg-emerald-500/5'
                                    : 'border-base-border text-base-muted'
                                }`}
                              >
                                <option value="">— Category —</option>
                                {cats.map(cat => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>
                            );
                          })()}
                        </td>

                        <td className="py-1.5 lg:px-1.5 xl:px-2">
                          <input
                            type="number"
                            value={row.totalHours}
                            disabled={!row.included || isAbsentOrLeave}
                            onChange={(e) => handleRowFieldChange(i, 'totalHours', e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            placeholder="0"
                            min="0"
                            max="24"
                            step="0.5"
                            className={`w-full px-1.5 py-1 bg-base-bg text-base-accent border rounded text-center text-xs font-condensed font-extrabold outline-none disabled:opacity-50 tabular-nums ${
                              isIncomplete && classification.missingOrInvalidHours
                                ? 'border-base-red ring-1 ring-base-red/40'
                                : 'border-base-border focus:border-base-accent'
                            }`}
                          />
                        </td>

                        {isFirstLeg && (
                          <td rowSpan={grp.legs.length} className="py-1.5 lg:px-1.5 xl:px-2.5 align-top">
                            <select
                              value={grp.status}
                              disabled={!grp.included}
                              onChange={(e) =>
                                handleWorkerStatusChange(grp.empId, e.target.value as RowInput['status'])
                              }
                              className={`w-full px-2 py-1 border rounded text-xs font-condensed font-extrabold uppercase outline-none cursor-pointer disabled:opacity-45 ${getStatusSelectClass(grp.status)}`}
                            >
                              {STATUS_OPTIONS.map(opt => (
                                <option key={opt.value} value={opt.value} className="bg-base-surface text-base-text">
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}

                        <td className="py-1.5 lg:px-1.5 xl:px-2.5">
                          <input
                            type="text"
                            value={row.desc}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'desc', e.target.value)}
                            placeholder="Note..."
                            className="w-full px-2 py-1 bg-base-bg text-base-text border border-base-border rounded text-xs outline-none disabled:opacity-50 focus:border-base-accent"
                          />
                        </td>

                        <td className="py-1.5 lg:px-2.5 xl:px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {isFirstLeg && !editingId && !isAbsentOrLeave && (
                              <button
                                type="button"
                                onClick={() => handleAddSplitRow(grp.empId, lastLegIdx)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-emerald-500/30 text-emerald-600 bg-emerald-500/5 hover:bg-emerald-500/15 transition-colors text-[10px] font-condensed font-bold uppercase disabled:opacity-40 cursor-pointer"
                                title="Split hours across another Work Order"
                                disabled={!grp.included}
                              >
                                <Plus className="w-3 h-3" />
                                <span>Split</span>
                              </button>
                            )}

                            {isMultiWo ? (
                              <button
                                type="button"
                                onClick={() =>
                                  row.existingId ? handleClearPrimarySavedRow(i) : handleRemoveSplitRow(i)
                                }
                                className="p-1 rounded text-base-muted hover:text-base-red hover:bg-base-red-dim/50 transition-colors cursor-pointer"
                                title={`Remove WO #${legPos + 1}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              row.existingId &&
                              !editingId && (
                                <button
                                  type="button"
                                  onClick={() => handleClearPrimarySavedRow(i)}
                                  className="p-1 rounded text-base-muted hover:text-base-red hover:bg-base-red-dim/50 transition-colors cursor-pointer"
                                  title="Queue saved log for deletion"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}

                            {isFirstLeg && !editingId && (
                              <input
                                type="checkbox"
                                checked={grp.included}
                                onChange={(e) => handleWorkerIncludeToggle(grp.empId, e.target.checked)}
                                className="h-3.5 w-3.5 accent-base-accent rounded cursor-pointer ml-1"
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* MOBILE & TABLET (< lg): Unified Full-Screen Scrollable Workspace */}
      <div className="lg:hidden flex-1 overflow-y-auto overflow-x-hidden">
        {renderControlsSection(true)}
        {renderMobileTabletCards()}
      </div>

      {/* Slim Sticky Thumb-Zone Footer */}
      <div className="px-3 sm:px-5 py-2 sm:py-2.5 border-t border-base-border flex items-center justify-between gap-2 sm:gap-3 flex-shrink-0 bg-base-surface2 text-xs">
        <div className="min-w-0 flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="text-base-muted font-condensed font-bold uppercase tracking-wider text-xs tabular-nums flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {rowInputs.length > 0 ? (
              <>
                <span className="text-base-text">{validRows.length} valid</span>
                <span aria-hidden="true">·</span>
                <span className="text-base-accent">{shiftSummary.totalHours}h</span>
                {blankSkippedCount > 0 && (
                  <span className="hidden sm:inline text-base-muted">
                    · {blankSkippedCount} blank
                  </span>
                )}
                {incompleteEntries.length > 0 && (
                  <span className="text-base-red">
                    · {incompleteEntries.length} incomplete
                  </span>
                )}
                {finalDeletedIds.length > 0 && (
                  <span className="text-base-red">
                    · {finalDeletedIds.length} del
                  </span>
                )}
              </>
            ) : (
              '—'
            )}
          </div>

          {uncheckedExistingIds.length > 0 && !editingId && (
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-base-red cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deleteUncheckedExisting}
                onChange={(e) => {
                  setDeleteUncheckedExisting(e.target.checked);
                  setIsDirty(true);
                }}
                className="h-4 w-4 sm:h-3.5 sm:w-3.5 accent-red-600 rounded cursor-pointer"
              />
              <span className="hidden sm:inline">Delete {uncheckedExistingIds.length} unchecked saved log(s)</span>
              <span className="sm:hidden">Del {uncheckedExistingIds.length} unchecked</span>
            </label>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <span className="hidden xl:inline text-[11px] text-base-muted mr-1">Ctrl+Enter to submit</span>

          <button
            type="button"
            onClick={() => guardUnsavedChanges('close form', onClose)}
            className="hidden sm:inline-flex items-center justify-center px-3.5 py-2 lg:py-1.5 border border-base-border text-base-muted2 hover:text-base-text rounded-lg font-condensed font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap min-h-[42px] lg:min-h-0"
          >
            Cancel
          </button>

          {nextCoordinator && (
            <button
              type="button"
              onClick={() => handleSaveAll(nextCoordinator)}
              disabled={rowInputs.length === 0}
              className="px-3 py-2 lg:py-1.5 bg-base-surface border border-base-accent/40 text-base-accent hover:bg-base-accent/10 rounded-lg font-condensed font-bold uppercase tracking-wider disabled:opacity-50 transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[44px] lg:min-h-0"
            >
              <span className="hidden sm:inline">
                Save &amp; Next: {nextCoordinator === '__UNASSIGNED__' ? 'Unassigned' : nextCoordinator}
              </span>
              <span className="sm:hidden">Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSaveAll(null)}
            disabled={rowInputs.length === 0}
            className="px-4 py-2 lg:py-1.5 bg-base-accent text-base-accent-fg hover:bg-base-accent2 rounded-lg font-condensed font-bold uppercase tracking-wider disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap min-h-[44px] lg:min-h-0"
          >
            <span>
              {editingId
                ? 'Save Entry'
                : finalDeletedIds.length > 0 && validRows.length === 0
                  ? `Delete (${finalDeletedIds.length})`
                  : `Submit (${validRows.length})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
