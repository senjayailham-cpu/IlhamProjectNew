import React, { useState, useEffect, useMemo } from 'react';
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
  computeTimesheetModalSummary,
} from '../utils/timesheetHelpers';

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
  onSave
}: TimesheetModalProps) {
  const [selectedCoord, setSelectedCoord] = useState<string>('');
  const [focusEmpId, setFocusEmpId] = useState<string | null>(null);
  const [globalWo, setGlobalWo] = useState<string>('');
  const [globalAsm, setGlobalAsm] = useState<string>('');
  const [globalTask, setGlobalTask] = useState<string>('');
  const [globalCategory, setGlobalCategory] = useState<string>('');
  const [globalHrs, setGlobalHrs] = useState<string>('');
  const [globalStatus, setGlobalStatus] = useState<string>('');
  const [globalDesc, setGlobalDesc] = useState<string>('');
  const [applyOnlyEmpty, setApplyOnlyEmpty] = useState<boolean>(false);
  const [mobileBulkOpen, setMobileBulkOpen] = useState<boolean>(false);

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

  // Autocomplete dropdown controllers
  const [showGlobalDropdown, setShowGlobalDropdown] = useState<boolean>(false);
  const [globalDropdownMatches, setGlobalDropdownMatches] = useState<Project[]>([]);

  const [rowDropdownOpen, setRowDropdownOpen] = useState<Record<string, boolean>>({});
  const [rowDropdownMatches, setRowDropdownMatches] = useState<Record<string, Project[]>>({});

  const activeEmployees = useMemo(
    () => employees.filter(e => !e.isExEmployee),
    [employees]
  );

  // Reset inputs when modal state opens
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

    if (editingId) {
      setFocusEmpId(null);
      const targetTs = timesheets.find(x => x.id === editingId);
      if (targetTs) {
        const emp = employees.find(x => x.id === targetTs.empId);
        const coord = (emp?.coordinator || '').trim();
        const autoPosition = emp?.position?.trim() || targetTs.position || 'Crew';
        setSelectedCoord(coord);
        setGlobalWo(targetTs.workOrder || '');
        setGlobalAsm(targetTs.assemblyId || '');
        setGlobalTask(targetTs.taskId || '');

        const rows: RowInput[] = [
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
            included: true
          }
        ];
        setRowInputs(rows);
      }
    } else if (preselectedEmpId) {
      const targetEmp = employees.find(e => e.id === preselectedEmpId);
      setFocusEmpId(preselectedEmpId);
      const coord = (targetEmp?.coordinator || '').trim();
      setSelectedCoord(coord || '__UNASSIGNED__');
      setGlobalWo('');
      setGlobalAsm('');
      setGlobalTask('');
      setGlobalCategory('');
      setGlobalHrs('');
      setGlobalStatus('');
      setGlobalDesc('');
    } else {
      setFocusEmpId(null);
      setSelectedCoord('');
      setGlobalWo('');
      setGlobalAsm('');
      setGlobalTask('');
      setGlobalCategory('');
      setGlobalHrs('');
      setGlobalStatus('');
      setGlobalDesc('');
      setRowInputs([]);
    }
  }, [isOpen, editingId, preselectedEmpId]);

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
          included: true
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
          included: true
        }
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
            included: true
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
          included: true
        });
      }
    });

    setRowInputs(initialRows);
  }, [selectedCoord, isOpen, timesheetDate, focusEmpId]);

  const prevCopyData = useMemo(() => {
    const empIds = Array.from(new Set(rowInputs.map(r => r.empId)));
    return findPreviousCrewTimesheets(timesheetDate, empIds, timesheets);
  }, [timesheetDate, rowInputs, timesheets]);

  const validCoordinators = useMemo(
    () => [...new Set(activeEmployees.map(e => (e.coordinator || '').trim()).filter(Boolean))].sort(),
    [activeEmployees]
  );
  const hasUnassignedActive = useMemo(
    () => activeEmployees.some(e => !(e.coordinator || '').trim()),
    [activeEmployees]
  );

  const coordinatorSequence = useMemo(() => {
    const seq = [...validCoordinators];
    if (hasUnassignedActive) seq.push('__UNASSIGNED__');
    return seq;
  }, [validCoordinators, hasUnassignedActive]);

  const nextCoordinator = useMemo(() => {
    if (editingId || focusEmpId || !selectedCoord || selectedCoord === '__ALL__') return null;
    const idx = coordinatorSequence.indexOf(selectedCoord);
    if (idx >= 0 && idx < coordinatorSequence.length - 1) {
      return coordinatorSequence[idx + 1];
    }
    return null;
  }, [editingId, focusEmpId, selectedCoord, coordinatorSequence]);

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

  if (!isOpen) return null;

  const guardUnsavedChanges = (label: string, action: () => void) => {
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
            included: true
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
    setCopyFeedback(`Copied ${copiedRowsCount} log rows from ${prevCopyData.sourceDate}. Please review before submitting.`);
  };

  // Autocomplete Work Orders (clients / GA / name) globally
  const filterProjectsForDropdown = (val: string) => {
    const q = val.trim().toLowerCase();
    const activeProjects = projects.filter(p => (p.client || p.gaNumber || p.name) && p.status !== 'completed');
    return q
      ? activeProjects.filter(p => `${p.client || ''} ${p.gaNumber || ''} ${p.name || ''}`.toLowerCase().includes(q))
      : activeProjects;
  };

  const handleGlobalWoInput = (val: string) => {
    setGlobalWo(val);
    const matches = filterProjectsForDropdown(val);
    setGlobalDropdownMatches(matches);
    setShowGlobalDropdown(matches.length > 0);
  };

  const selectGlobalWoValue = (woCode: string) => {
    setGlobalWo(woCode);
    setShowGlobalDropdown(false);
    setGlobalAsm('');
    setGlobalTask('');
  };

  // Autocomplete Work order inside specific row
  const handleRowWoInput = (idx: number, val: string) => {
    const updated = [...rowInputs];
    updated[idx] = { ...updated[idx], workOrder: val, assemblyId: '', taskId: '' };
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);

    const matches = filterProjectsForDropdown(val);
    const rowKey = updated[idx].rowKey;
    setRowDropdownMatches(prev => ({ ...prev, [rowKey]: matches }));
    setRowDropdownOpen(prev => ({ ...prev, [rowKey]: matches.length > 0 }));
  };

  const selectRowWoValue = (idx: number, woCode: string) => {
    const updated = [...rowInputs];
    const rowKey = updated[idx].rowKey;
    updated[idx] = { ...updated[idx], workOrder: woCode, assemblyId: '', taskId: '' };
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
    setRowDropdownOpen(prev => ({ ...prev, [rowKey]: false }));
  };

  // Scoped Bulk Set helpers
  const applyWoToAll = () => {
    if (!globalWo.trim()) return;
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'workOrder', value: globalWo.trim() }, projects, { onlyEmpty: applyOnlyEmpty })
    );
  };

  const applyAsmToAll = () => {
    if (!globalAsm) return;
    const targetProj = findProjectByWoQuery(globalWo, projects);
    const hasMatchingRow = rowInputs.some(r => {
      if (!r.included || r.status === 'absent' || r.status === 'leave') return false;
      if (!targetProj) return true;
      return findProjectByWoQuery(r.workOrder, projects)?.id === targetProj.id;
    });
    if (!hasMatchingRow) {
      setValidationError('No checked active rows match this Work Order. Click "Set WO" first before setting Sub-Assembly.');
      return;
    }
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(
        prev,
        { type: 'assemblyId', value: globalAsm, targetProject: targetProj },
        projects,
        { onlyEmpty: applyOnlyEmpty }
      )
    );
  };

  const applyTaskToAll = () => {
    if (!globalTask || !globalAsm) return;
    const targetProj = findProjectByWoQuery(globalWo, projects);
    const hasMatchingRow = rowInputs.some(r => {
      if (!r.included || r.status === 'absent' || r.status === 'leave') return false;
      if (r.assemblyId !== globalAsm) return false;
      if (!targetProj) return true;
      return findProjectByWoQuery(r.workOrder, projects)?.id === targetProj.id;
    });
    if (!hasMatchingRow) {
      setValidationError('No checked active rows match the selected Work Order & Sub-Assembly. Set WO and Sub-Assembly first.');
      return;
    }
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(
        prev,
        { type: 'taskId', value: globalTask, targetProject: targetProj, requiredAsmId: globalAsm },
        projects,
        { onlyEmpty: applyOnlyEmpty }
      )
    );
  };

  const applyCategoryToAll = () => {
    if (!globalCategory) return;
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'category', value: globalCategory }, projects, { onlyEmpty: applyOnlyEmpty })
    );
  };

  const applyAutoCategoryByRole = () => {
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'autoCategory' }, projects, { onlyEmpty: applyOnlyEmpty })
    );
  };

  const applyHrsToAll = (overrideVal?: string) => {
    const val = overrideVal ?? globalHrs;
    if (!val) return;
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'totalHours', value: val }, projects, { onlyEmpty: applyOnlyEmpty })
    );
  };

  const applyDescToAll = () => {
    if (!globalDesc.trim()) return;
    setValidationError(null);
    setIsDirty(true);
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'desc', value: globalDesc.trim() }, projects, { onlyEmpty: applyOnlyEmpty })
    );
  };

  const applyStatusToAll = () => {
    if (!globalStatus) return;
    setValidationError(null);
    setIsDirty(true);
    const st = globalStatus as RowInput['status'];
    setRowInputs(prev =>
      applyBulkActionToDraftRows(prev, { type: 'status', value: st }, projects)
    );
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

  // Add a split row with automatic remaining-hours calculation (target 8h shift)
  const handleAddSplitRow = (empId: string, sourceIdx: number) => {
    const sourceRow = rowInputs[sourceIdx];
    const usedHours = rowInputs
      .filter(r => r.empId === empId && r.included)
      .reduce((sum, r) => sum + (parseFloat(r.totalHours) || 0), 0);

    const newSplitRow: RowInput = {
      rowKey: `${empId}_split_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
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
      included: true
    };

    const updated = [...rowInputs];
    updated.splice(sourceIdx + 1, 0, newSplitRow);
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  // Remove a split row (and queue its saved existingId for deletion on Submit)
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

  // Delete a primary saved log row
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

    if (field === 'empId') {
      const newEmp = employees.find(e => e.id === val);
      if (newEmp) {
        nextRow.empName = newEmp.name;
        nextRow.position = newEmp.position?.trim() || 'Crew';
        nextRow.category = getDefaultCategoryForPosition(nextRow.position);
      }
    }

    if (field === 'assemblyId') {
      nextRow.taskId = '';
    }

    if (field === 'status') {
      if (val === 'absent' || val === 'leave') {
        if (!nextRow.totalHours || nextRow.totalHours === '8') {
          nextRow.totalHours = '0';
        }
      } else if (nextRow.totalHours === '0') {
        nextRow.totalHours = '8';
      }
    }

    updated[idx] = nextRow;
    setRowInputs(updated);
    setIsDirty(true);
    setValidationError(null);
  };

  // Compile and return matching assemblies & tasks for global selection
  const globalProj = findProjectByWoQuery(globalWo, projects);
  const globalAsmList = (globalProj && globalProj.assemblies) || [];
  const globalSelectedAsm = globalAsmList.find(a => a.id === globalAsm);
  const globalTaskList = (globalSelectedAsm && globalSelectedAsm.tasks) || [];

  const incompleteEntries = rowInputs
    .map((row, idx) => ({ row, info: rowClassifications[idx] }))
    .filter(item => item.info.state === 'incomplete');
  const blankSkippedCount = rowClassifications.filter(c => c.state === 'blank').length;
  const uncheckedExistingIds = Array.from(
    new Set(
      rowInputs
        .filter(r => !r.included && r.existingId)
        .map(r => r.existingId!)
    )
  );
  const finalDeletedIds = Array.from(
    new Set([
      ...deletedExistingIds,
      ...(deleteUncheckedExisting ? uncheckedExistingIds : []),
    ])
  );

  const validRows = rowInputs.filter(isTimesheetDraftRowValid);

  const handleSaveAll = (keepOpenAndAdvance?: string | null) => {
    if (incompleteEntries.length > 0) {
      const preview = incompleteEntries
        .slice(0, 3)
        .map(({ row, info }) => `${row.empName} (${info.reason})`)
        .join(', ');
      const suffix = incompleteEntries.length > 3 ? `, +${incompleteEntries.length - 3} more` : '';
      setValidationError(
        `${incompleteEntries.length} incomplete row(s) cannot be skipped silently: ${preview}${suffix}. Complete the fields, switch to Absent/Leave, or uncheck them.`
      );
      return;
    }

    if (!validRows.length && finalDeletedIds.length === 0) {
      if (keepOpenAndAdvance) {
        // Nothing changed for this coordinator, allow advancing directly
        setValidationError(null);
        setCopyFeedback(`Skipped empty team, loaded next coordinator.`);
        setIsDirty(false);
        setSelectedCoord(keepOpenAndAdvance);
        setSearchQuery('');
        setRoleFilter('ALL');
        setLogFilter('all');
        return;
      }
      setValidationError(
        editingId
          ? 'Row data is invalid. Ensure Work Order & Hours (>0) are filled for Present/Late status, or use Absent/Leave.'
          : 'No valid rows or deletions to submit. Fill in Work Order & Hours (>0) for working crew, or select Absent/Leave status.'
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
        desc: r.desc.trim()
      };
    });

    setIsDirty(false);
    setPendingDiscardAction(null);

    if (keepOpenAndAdvance) {
      const nextLabel = keepOpenAndAdvance === '__UNASSIGNED__' ? 'No Coordinator' : keepOpenAndAdvance;
      onSave(payload, { deletedIds: finalDeletedIds, keepOpen: true });
      setCopyFeedback(`Saved ${payload.length} log(s). Loaded next team: ${nextLabel}.`);
      setSearchQuery('');
      setRoleFilter('ALL');
      setLogFilter('all');
      setSelectedCoord(keepOpenAndAdvance);
    } else {
      onSave(payload, { deletedIds: finalDeletedIds });
    }
  };

  const allVisibleChecked =
    filteredRowEntries.length > 0 && filteredRowEntries.every(e => e.row.included);

  const hasActiveFilter =
    Boolean(searchQuery.trim()) || roleFilter !== 'ALL' || logFilter !== 'all';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
      <div className="bg-base-surface border-0 sm:border border-base-border2 rounded-none sm:rounded-xl shadow-modal w-full max-w-7xl h-dvh sm:h-auto max-h-dvh sm:max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in select-none">

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-base-border flex items-center justify-between gap-3 flex-shrink-0 bg-linear-to-r from-base-accent-dim/30 to-transparent">
          <div className="min-w-0">
            <h3 className="font-condensed font-extrabold uppercase text-base sm:text-lg tracking-wider text-base-text flex items-center gap-2">
              <ListChecks className="h-5 w-5 text-base-accent shrink-0" />
              <span className="truncate">{editingId ? 'Edit Timesheet' : 'Bulk Timesheet Entry'}</span>
              {isDirty && (
                <span className="text-[10px] font-condensed font-bold uppercase text-amber-600 dark:text-amber-400 shrink-0">
                  · Unsaved
                </span>
              )}
            </h3>
            <p className="text-xs text-base-muted mt-0.5 truncate" id="ts-modal-sub">
              {editingId
                ? 'Edit single employee day schedule & task allocation'
                : 'Select a coordinator to assign Work Order, Sub-Assembly, Task & hours'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => guardUnsavedChanges('close modal', onClose)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-base-muted hover:text-base-text hover:bg-base-surface3 transition-all cursor-pointer font-bold text-sm shrink-0"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Global Toolbar Panel */}
        <div className="p-3 sm:p-4 bg-base-surface2 border-b border-base-border flex-shrink-0 space-y-2.5">
          <div className="flex items-end gap-2.5 sm:gap-3 flex-wrap">
            {/* Coordinator Dropdown */}
            <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
              <label className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted2">
                Coordinator / Mode
              </label>
              <select
                value={selectedCoord}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  guardUnsavedChanges('switch coordinator', () => {
                    setFocusEmpId(null);
                    setCopyFeedback(null);
                    setValidationError(null);
                    setSearchQuery('');
                    setRoleFilter('ALL');
                    setLogFilter('all');
                    setSelectedCoord(nextVal);
                  });
                }}
                disabled={!!editingId}
                className="px-3 py-2 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer shadow-xs min-h-[40px] sm:min-h-0"
              >
                <option value="">— Select Coordinator / Mode —</option>
                <option value="__ALL__">All Active Employees ({activeEmployees.length})</option>
                {hasUnassignedActive && <option value="__UNASSIGNED__">— No Coordinator —</option>}
                {validCoordinators.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Timesheet Date selection picker */}
            <div className="flex flex-col gap-1 w-full sm:w-44">
              <label className="text-[10px] font-condensed font-bold uppercase tracking-wider text-base-accent">
                Timesheet Date
              </label>
              <input
                type="date"
                value={timesheetDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  guardUnsavedChanges('change timesheet date', () => {
                    setCopyFeedback(null);
                    setValidationError(null);
                    setTimesheetDate(nextDate);
                  });
                }}
                disabled={!!editingId}
                className="px-3 py-2 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer shadow-xs min-h-[40px] sm:min-h-0"
              />
            </div>

            {/* Copy Previous Day, Expand Team & Mobile Bulk Tools Toggle */}
            {!editingId && rowInputs.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                {focusEmpId && (
                  <button
                    type="button"
                    onClick={() => {
                      guardUnsavedChanges('load full team', () => {
                        setFocusEmpId(null);
                        setCopyFeedback(null);
                      });
                    }}
                    className="px-3 py-2 rounded-lg bg-base-surface border border-base-border hover:border-base-accent text-xs font-condensed font-bold uppercase tracking-wider text-base-text flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors min-h-[40px] sm:min-h-0"
                  >
                    <Users className="h-3.5 w-3.5 text-base-accent" />
                    <span>Load Full Team</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCopyPreviousDay}
                  disabled={!prevCopyData.sourceDate}
                  title={
                    prevCopyData.sourceDate
                      ? `Copy WO, Sub-Assy, Task & Hours for this crew from ${prevCopyData.sourceDate}`
                      : 'No previous log history found for this crew'
                  }
                  className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-condensed font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed transition-colors min-h-[40px] sm:min-h-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>
                    {prevCopyData.sourceDate
                      ? `Copy from ${prevCopyData.sourceDate}`
                      : 'Copy Yesterday (Empty)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileBulkOpen(prev => !prev)}
                  className="md:hidden px-3 py-2 rounded-lg bg-base-surface border border-base-border text-xs font-condensed font-bold uppercase tracking-wider text-base-text flex items-center gap-1.5 cursor-pointer whitespace-nowrap min-h-[40px]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-base-accent" />
                  <span>{mobileBulkOpen ? 'Hide Bulk Tools' : 'Bulk Tools'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Unsaved Changes Inline Confirmation Banner */}
          {pendingDiscardAction && (
            <div className="px-3 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
                <span>You have unsaved edits. Discard changes and {pendingDiscardAction.label}?</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingDiscardAction(null)}
                  className="px-2.5 py-1 rounded border border-base-border bg-base-surface text-base-text text-[11px] font-bold uppercase cursor-pointer"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={pendingDiscardAction.run}
                  className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold uppercase cursor-pointer"
                >
                  Discard & Continue
                </button>
              </div>
            </div>
          )}

          {/* Feedback banners (validation / copy success) */}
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
            <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Copy className="h-3.5 w-3.5 shrink-0" />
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

          {/* Quick Bulk Setter Bar */}
          {!editingId && rowInputs.length > 0 && (
            <div
              className={`${mobileBulkOpen ? 'flex' : 'hidden'} md:flex pt-2 flex-col gap-2 text-xs bg-base-surface/60 p-2.5 rounded-lg border border-base-border/70`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-condensed font-extrabold text-[11px] uppercase tracking-wider text-base-muted flex items-center gap-1.5 flex-shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-base-accent inline-block"></span>
                  Bulk Apply:
                </span>

                <label
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-base-border bg-base-bg text-[11px] font-semibold text-base-text cursor-pointer select-none"
                  title="When checked, Bulk Apply skips rows that already have a value filled"
                >
                  <input
                    type="checkbox"
                    checked={applyOnlyEmpty}
                    onChange={(e) => setApplyOnlyEmpty(e.target.checked)}
                    className="h-3.5 w-3.5 accent-base-accent rounded cursor-pointer"
                  />
                  <span>Empty Only</span>
                </label>

                {/* Bulk WO Autocomplete */}
                <div className="relative min-w-[130px] max-w-[165px]">
                  <input
                    type="text"
                    value={globalWo}
                    onChange={(e) => handleGlobalWoInput(e.target.value)}
                    onFocus={() => handleGlobalWoInput(globalWo)}
                    onBlur={() => setTimeout(() => setShowGlobalDropdown(false), 150)}
                    placeholder="Work Order..."
                    className="w-full px-2 py-1 bg-base-bg text-base-blue text-xs rounded border border-base-border focus:border-base-blue outline-none font-condensed font-bold uppercase"
                  />
                  {showGlobalDropdown && (
                    <div className="absolute top-8 left-0 w-64 max-h-40 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-elevated z-50">
                      {globalDropdownMatches.map((p) => {
                        const woCode = p.client || p.gaNumber || p.name;
                        return (
                          <div
                            key={p.id}
                            onMouseDown={() => selectGlobalWoValue(woCode)}
                            className="px-2.5 py-1.5 text-xs flex gap-2 border-b border-base-border/30 hover:bg-base-surface2 cursor-pointer"
                          >
                            <span className="font-condensed font-extrabold text-base-blue shrink-0">{woCode}</span>
                            <span className="text-base-muted truncate">{p.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={applyWoToAll}
                  disabled={!globalWo}
                  title="Apply Work Order to checked active rows (skips unchecked & Absent/Leave)"
                  className="px-2 py-1 bg-base-surface3 hover:bg-base-blue hover:text-white text-base-blue rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set WO
                </button>

                {/* Bulk Sub-Assembly */}
                <select
                  value={globalAsm}
                  onChange={(e) => {
                    setGlobalAsm(e.target.value);
                    setGlobalTask('');
                  }}
                  disabled={!globalWo || globalAsmList.length === 0}
                  className="px-2 py-1 bg-base-bg text-base-blue text-xs rounded border border-base-border focus:border-base-blue outline-none font-condensed font-bold max-w-[135px] disabled:opacity-40 cursor-pointer"
                >
                  <option value="">— Sub-Assembly —</option>
                  {globalAsmList.map(asm => (
                    <option key={asm.id} value={asm.id}>{asm.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={applyAsmToAll}
                  disabled={!globalAsm}
                  title="Apply Sub-Assembly to checked active rows matching this Work Order"
                  className="px-2 py-1 bg-base-surface3 hover:bg-base-blue hover:text-white text-base-blue rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set Asm
                </button>

                {/* Bulk Task Assembly */}
                <select
                  value={globalTask}
                  onChange={(e) => setGlobalTask(e.target.value)}
                  disabled={!globalAsm || globalTaskList.length === 0}
                  className="px-2 py-1 bg-base-bg text-amber-500 text-xs rounded border border-base-border focus:border-amber-500 outline-none font-condensed font-bold max-w-[135px] disabled:opacity-40 cursor-pointer"
                >
                  <option value="">— Task Assembly —</option>
                  {globalTaskList.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={applyTaskToAll}
                  disabled={!globalTask}
                  title="Apply Task to checked active rows matching this Work Order & Sub-Assembly"
                  className="px-2 py-1 bg-base-surface3 hover:bg-amber-500 hover:text-white text-amber-500 rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set Task
                </button>

                {/* Bulk Job Category */}
                <select
                  value={globalCategory}
                  onChange={(e) => setGlobalCategory(e.target.value)}
                  className="px-2 py-1 bg-base-bg text-emerald-600 dark:text-emerald-400 text-xs rounded border border-base-border focus:border-emerald-500 outline-none font-condensed font-bold max-w-[130px] cursor-pointer"
                  title="Bulk apply Job Category to checked active rows"
                >
                  <option value="">— Category —</option>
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
                <button
                  type="button"
                  onClick={applyCategoryToAll}
                  disabled={!globalCategory}
                  title="Apply Category to checked active rows (skips unchecked & Absent/Leave)"
                  className="px-2 py-1 bg-base-surface3 hover:bg-emerald-500 hover:text-white text-emerald-600 dark:text-emerald-400 rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set Cat
                </button>
                <button
                  type="button"
                  onClick={applyAutoCategoryByRole}
                  title="Auto-assign default category based on each crew member's role"
                  className="px-2 py-1 bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                >
                  Auto Role Cat
                </button>

                {/* Bulk Hours + Quick 8h */}
                <input
                  type="number"
                  value={globalHrs}
                  onChange={(e) => setGlobalHrs(e.target.value)}
                  placeholder="Hrs"
                  min="0"
                  max="24"
                  step="0.5"
                  className="w-14 px-1.5 py-1 bg-base-bg text-base-accent text-center text-xs rounded border border-base-border font-condensed font-bold outline-none tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => applyHrsToAll()}
                  disabled={!globalHrs}
                  title="Apply hours to checked active rows (skips unchecked & Absent/Leave)"
                  className="px-2 py-1 bg-base-surface3 hover:bg-base-accent hover:text-white text-base-accent rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set Hrs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGlobalHrs('8');
                    applyHrsToAll('8');
                  }}
                  title="Fill 8 hours for checked active rows (skips unchecked & Absent/Leave)"
                  className="px-2 py-1 bg-base-accent/10 hover:bg-base-accent hover:text-white text-base-accent border border-base-accent/25 rounded text-[10px] font-condensed font-extrabold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                >
                  8h Active
                </button>

                {/* Bulk Status */}
                <select
                  value={globalStatus}
                  onChange={(e) => setGlobalStatus(e.target.value)}
                  className="px-2 py-1 bg-base-bg text-base-text text-xs rounded border border-base-border outline-none font-condensed font-bold cursor-pointer"
                >
                  <option value="">— Status —</option>
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="leave">Leave</option>
                </select>
                <button
                  type="button"
                  onClick={applyStatusToAll}
                  disabled={!globalStatus}
                  title="Apply status to all checked rows"
                  className="px-2 py-1 bg-base-surface3 hover:bg-base-text hover:text-base-bg text-base-text rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Set Status
                </button>

                {/* Bulk Note */}
                <div className="flex items-center gap-1.5 min-w-[170px] flex-1 max-w-[260px]">
                  <input
                    type="text"
                    value={globalDesc}
                    onChange={(e) => setGlobalDesc(e.target.value)}
                    placeholder="Bulk note / activity..."
                    className="w-full px-2 py-1 bg-base-bg text-base-text text-xs rounded border border-base-border focus:border-base-accent outline-none"
                  />
                  <button
                    type="button"
                    onClick={applyDescToAll}
                    disabled={!globalDesc.trim()}
                    title="Apply note to checked active rows"
                    className="px-2 py-1 bg-base-surface3 hover:bg-base-accent hover:text-white text-base-text rounded text-[10px] font-condensed font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Set Note
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Crew Search, Role Filter & Live Summary Strip */}
          {!editingId && rowInputs.length > 0 && (
            <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
              <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[260px]">
                {/* Search input */}
                <div className="relative flex-1 min-w-[170px] max-w-[260px]">
                  <Search className="w-3.5 h-3.5 text-base-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search crew, role, WO..."
                    className="w-full pl-8 pr-7 py-1.5 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-base-muted hover:text-base-text cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Role filter */}
                {availableRoleGroups.length > 1 && (
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-base-bg text-base-text text-xs rounded-lg border border-base-border focus:border-base-accent outline-none font-semibold cursor-pointer"
                  >
                    <option value="ALL">All Roles</option>
                    {availableRoleGroups.map(role => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                )}

                {/* Segmented log status filter */}
                <div className="flex items-center gap-1 p-0.5 bg-base-bg rounded-lg border border-base-border text-[11px] font-condensed font-bold uppercase tracking-wider tabular-nums">
                  {([
                    { id: 'all', label: `All (${filterCounts.all})` },
                    { id: 'unlogged', label: `Unlogged (${filterCounts.unlogged})` },
                    { id: 'logged', label: `Logged (${filterCounts.logged})` },
                    { id: 'overtime', label: `OT >8h (${filterCounts.overtime})` },
                  ] as const).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLogFilter(tab.id)}
                      className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        logFilter === tab.id
                          ? 'bg-base-surface text-base-text shadow-xs border border-base-border/60'
                          : 'text-base-muted hover:text-base-text'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean typographic shift summary strip */}
              <div className="flex items-center gap-2 text-[11px] text-base-muted font-condensed font-bold uppercase tracking-wider tabular-nums flex-wrap">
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

        {/* Spreadsheet Area (Desktop Table + Mobile/Tablet Shop Floor Card View) */}
        <div className="flex-1 overflow-auto p-0">
          {rowInputs.length === 0 ? (
            <div className="text-center p-12 text-base-muted flex flex-col items-center justify-center">
              <ClipboardCheck className="h-10 w-10 text-base-border mb-3" />
              <p className="text-sm font-semibold">Select a Coordinator or &ldquo;All Active Employees&rdquo; mode to begin entering timesheets.</p>
            </div>
          ) : filteredRowEntries.length === 0 ? (
            <div className="text-center p-10 text-base-muted flex flex-col items-center justify-center gap-2">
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
            <>
              {/* Desktop Table View */}
              <div className="hidden lg:block">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-base-surface2 border-b border-base-border text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted sticky top-0 z-30">
                      <th className="py-2.5 px-4 scroll-m-1 min-w-[175px]">Name / Position</th>
                      <th className="py-2.5 px-3 min-w-[170px] text-base-blue">Work Order</th>
                      <th className="py-2.5 px-3 min-w-[160px] text-base-blue">Sub-Assembly</th>
                      <th className="py-2.5 px-3 min-w-[170px] text-amber-500 font-extrabold">Task Assembly</th>
                      <th className="py-2.5 px-3 min-w-[140px] text-emerald-600 dark:text-emerald-400 font-extrabold">Category</th>
                      <th className="py-2.5 px-3 w-20 text-center">Hours</th>
                      <th className="py-2.5 px-3 w-28">Status</th>
                      <th className="py-2.5 px-3 min-w-[180px]">Description / Note</th>
                      <th className="py-2.5 px-4 w-32 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <span>{hasActiveFilter ? 'Include (Filtered)' : 'Include'}</span>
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
                    {filteredRowEntries.map(({ row, idx: i, classification }) => {
                      const targetProj = findProjectByWoQuery(row.workOrder, projects);
                      const assemblyList = (targetProj && targetProj.assemblies) || [];
                      const selectedAsmObj = assemblyList.find(a => a.id === row.assemblyId);
                      const taskList = (selectedAsmObj && selectedAsmObj.tasks) || [];

                      const empTotalHrs = empTotalHoursMap.get(row.empId) || 0;
                      const isFirstRowForEmp = rowInputs.findIndex(r => r.empId === row.empId) === i;
                      const isSplitRow = !isFirstRowForEmp;

                      const matches = rowDropdownMatches[row.rowKey] || [];
                      const showDropdown = !!rowDropdownOpen[row.rowKey];
                      const isAbsentOrLeave = row.status === 'absent' || row.status === 'leave';
                      const isIncomplete = classification?.state === 'incomplete';
                      const isDuplicate = duplicateRowKeys.has(row.rowKey);

                      return (
                        <tr
                          key={row.rowKey}
                          className={`hover:bg-base-surface2/25 transition-colors ${
                            row.included ? '' : 'opacity-45 select-none grayscale'
                          } ${isSplitRow ? 'bg-base-surface2/10' : ''} ${
                            isIncomplete ? 'bg-base-red-dim/20' : isDuplicate ? 'bg-amber-500/5' : ''
                          }`}
                        >
                          {/* Name / Position */}
                          <td className="py-2.5 px-4 font-semibold text-base-text relative">
                            {isSplitRow && (
                              <div className="absolute left-1.5 top-0 bottom-0 w-px bg-emerald-500/30"></div>
                            )}
                            <div>
                              {!isSplitRow ? (
                                <>
                                  <div className="font-bold flex items-center justify-between gap-2">
                                    <span className={`truncate ${!row.included ? 'line-through' : ''}`}>{row.empName}</span>
                                    {empTotalHrs > 0 && (
                                      <span
                                        className={`text-[10px] font-condensed font-bold px-1.5 py-0.5 rounded tabular-nums shrink-0 ${
                                          empTotalHrs > 12
                                            ? 'bg-base-red-dim text-base-red border border-base-red/30'
                                            : empTotalHrs > 8
                                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                              : 'text-emerald-600 dark:text-emerald-400'
                                        }`}
                                        title={empTotalHrs > 8 ? `Overtime +${Math.round((empTotalHrs - 8) * 10) / 10}h over 8h shift` : 'Total hours today'}
                                      >
                                        {empTotalHrs > 12
                                          ? `OVERLOAD ${empTotalHrs}h`
                                          : empTotalHrs > 8
                                            ? `${empTotalHrs}h (OT +${Math.round((empTotalHrs - 8) * 10) / 10}h)`
                                            : `Total: ${empTotalHrs}h`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap text-[10px] text-base-muted">
                                    <span
                                      className="font-condensed font-bold uppercase select-none pointer-events-none"
                                      title={`Position: ${row.position || 'Crew'} (Read-only from Employee database)`}
                                    >
                                      {row.position || 'Crew'}
                                    </span>
                                    {row.existingId && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-condensed uppercase text-emerald-600 dark:text-emerald-400 font-bold">
                                          Saved
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </>
                              ) : (
                                <div className="flex items-center gap-2 pl-2 text-base-muted font-medium flex-wrap">
                                  <Split className="w-3.5 h-3.5 text-emerald-500/70" />
                                  <span>Split Log #{rowInputs.filter((r, rIdx) => rIdx <= i && r.empId === row.empId).length}</span>
                                  <span className="text-[10px] uppercase font-condensed">{row.position || 'Crew'}</span>
                                  {row.existingId && (
                                    <span className="text-[10px] font-condensed uppercase text-emerald-600 dark:text-emerald-400 font-bold">
                                      · Saved
                                    </span>
                                  )}
                                </div>
                              )}
                              {isIncomplete && classification.reason && (
                                <div className="mt-1 text-[10px] text-base-red font-semibold">
                                  {classification.reason}
                                </div>
                              )}
                              {!isIncomplete && isDuplicate && (
                                <div className="mt-1 text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                  Duplicate WO / Task / Category (saved separately)
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Work order autocompleter */}
                          <td className="py-2.5 px-3 relative">
                            <input
                              type="text"
                              value={row.workOrder}
                              disabled={!row.included}
                              onChange={(e) => handleRowWoInput(i, e.target.value)}
                              onFocus={() => handleRowWoInput(i, row.workOrder)}
                              onBlur={() => setTimeout(() => setRowDropdownOpen(prev => ({ ...prev, [row.rowKey]: false })), 150)}
                              placeholder={isAbsentOrLeave ? '(Optional - Absent/Leave)' : 'Type or select WO...'}
                              className={`w-full px-2.5 py-1 bg-base-bg text-base-blue border rounded text-xs font-condensed font-extrabold tracking-wide outline-none disabled:opacity-50 ${
                                isIncomplete && classification.missingWorkOrder
                                  ? 'border-base-red ring-1 ring-base-red/40'
                                  : 'border-base-blue/20 hover:border-base-blue'
                              }`}
                            />

                            {showDropdown && (
                              <div className="absolute top-10 left-3 right-3 max-h-36 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-elevated z-50">
                                {matches.map((p) => {
                                  const woCode = p.client || p.gaNumber || p.name;
                                  return (
                                    <div
                                      key={p.id}
                                      onMouseDown={() => selectRowWoValue(i, woCode)}
                                      className="px-2.5 py-1.5 text-xs flex gap-2 border-b border-base-border/30 hover:bg-base-surface2/60 cursor-pointer"
                                    >
                                      <span className="font-condensed font-extrabold text-base-blue shrink-0">{woCode}</span>
                                      <span className="text-base-muted truncate">{p.name}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>

                          {/* Sub assemblies */}
                          <td className="py-2.5 px-3">
                            <select
                              value={row.assemblyId}
                              disabled={!row.included || assemblyList.length === 0}
                              onChange={(e) => handleRowFieldChange(i, 'assemblyId', e.target.value)}
                              className="w-full px-2 py-1 bg-base-bg text-base-blue border border-base-blue/20 rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              title={!row.workOrder ? 'Select a Work Order first' : assemblyList.length === 0 ? 'No assemblies in this Work Order' : 'Select Sub-Assembly'}
                            >
                              <option value="">
                                {!row.workOrder
                                  ? '— Select WO first —'
                                  : assemblyList.length === 0
                                  ? '— No Asm in WO —'
                                  : '— Sub-Assembly —'}
                              </option>
                              {assemblyList.map(asm => (
                                <option key={asm.id} value={asm.id}>{asm.name}</option>
                              ))}
                            </select>
                          </td>

                          {/* Destinasi Task Assembly */}
                          <td className="py-2.5 px-3">
                            <select
                              value={row.taskId}
                              disabled={!row.included || !row.assemblyId || taskList.length === 0}
                              onChange={(e) => handleRowFieldChange(i, 'taskId', e.target.value)}
                              className="w-full px-2 py-1 bg-base-bg text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              title={!row.assemblyId ? 'Select Sub-Assembly first' : taskList.length === 0 ? 'No tasks defined in this assembly' : 'Select Task Assembly'}
                            >
                              <option value="">
                                {!row.assemblyId
                                  ? '— Select Asm first —'
                                  : taskList.length === 0
                                  ? '— No Tasks in Asm —'
                                  : '— Select Task Assembly —'}
                              </option>
                              {taskList.map(task => (
                                <option key={task.id} value={task.id}>
                                  {task.name}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Job Category */}
                          <td className="py-2.5 px-3">
                            {(() => {
                              const cats = getCategoriesForPosition(row.position);
                              return (
                                <select
                                  value={row.category}
                                  disabled={!row.included}
                                  onChange={(e) => handleRowFieldChange(i, 'category', e.target.value)}
                                  className={`w-full px-2 py-1 bg-base-bg border rounded font-condensed font-bold text-xs outline-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                                    row.category
                                      ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400 font-extrabold bg-emerald-500/5'
                                      : 'border-base-border text-base-muted hover:border-emerald-500/50'
                                  }`}
                                  title={`Job Category for ${row.position || 'employee'}`}
                                >
                                  <option value="">— Select Category —</option>
                                  {cats.map(cat => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>
                              );
                            })()}
                          </td>

                          {/* Hours */}
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              value={row.totalHours}
                              disabled={!row.included}
                              onChange={(e) => handleRowFieldChange(i, 'totalHours', e.target.value)}
                              placeholder="—"
                              min="0"
                              max="24"
                              step="0.5"
                              className={`w-full px-1.5 py-1 bg-base-bg text-base-accent border rounded text-center text-xs font-condensed font-extrabold outline-none disabled:opacity-50 tabular-nums ${
                                isIncomplete && classification.missingOrInvalidHours
                                  ? 'border-base-red ring-1 ring-base-red/40'
                                  : 'border-base-border'
                              }`}
                            />
                          </td>

                          {/* Status */}
                          <td className="py-2.5 px-3">
                            <select
                              value={row.status}
                              disabled={!row.included}
                              onChange={(e) => handleRowFieldChange(i, 'status', e.target.value)}
                              className="w-full px-2 py-1 bg-base-bg text-base-text border border-base-border rounded text-xs font-condensed font-bold outline-none cursor-pointer disabled:opacity-50"
                            >
                              <option value="present">Present</option>
                              <option value="late">Late</option>
                              <option value="absent">Absent</option>
                              <option value="leave">Leave</option>
                            </select>
                          </td>

                          {/* Description */}
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={row.desc}
                              disabled={!row.included}
                              onChange={(e) => handleRowFieldChange(i, 'desc', e.target.value)}
                              placeholder="Activity / note details..."
                              className="w-full px-2 py-1 bg-base-bg text-base-text border border-base-border rounded text-xs outline-none disabled:opacity-50"
                            />
                          </td>

                          {/* Row Actions */}
                          <td className="py-2.5 px-4">
                            <div className="flex items-center justify-end gap-2">
                              {!isSplitRow ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleAddSplitRow(row.empId, i)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-500/30 text-emerald-600 bg-emerald-500/5 hover:bg-emerald-500/10 hover:border-emerald-500/50 transition-colors text-[10px] font-condensed font-bold uppercase disabled:opacity-50 cursor-pointer"
                                    title="One person can work across multiple Work Orders"
                                    disabled={!row.included}
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>Split WO</span>
                                  </button>
                                  {row.existingId && !editingId && (
                                    <button
                                      type="button"
                                      onClick={() => handleClearPrimarySavedRow(i)}
                                      className="p-1 rounded text-base-muted hover:text-base-red hover:bg-base-red-dim/50 transition-colors cursor-pointer"
                                      title="Queue this saved log for deletion on Submit"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSplitRow(i)}
                                  className="p-1 rounded text-base-muted hover:text-base-red hover:bg-base-red-dim/50 transition-colors cursor-pointer"
                                  title={row.existingId ? 'Remove split row & delete saved log on Submit' : 'Remove split row'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {!editingId && (
                                <input
                                  type="checkbox"
                                  checked={row.included}
                                  onChange={(e) => handleRowCheckToggle(i, e.target.checked)}
                                  className="h-3.5 w-3.5 accent-base-accent rounded cursor-pointer ml-1"
                                  title={row.existingId ? 'Uncheck to skip from this submit (or delete via footer option / Trash icon)' : 'Include in submit'}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Tablet & Mobile Shop Floor Card View (< lg) */}
              <div className="lg:hidden p-3 space-y-3">
                {!editingId && (
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-base-surface2 border border-base-border text-xs">
                    <span className="font-condensed font-bold uppercase tracking-wider text-base-muted">
                      Showing {filteredRowEntries.length} row(s)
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

                {filteredRowEntries.map(({ row, idx: i, classification }) => {
                  const targetProj = findProjectByWoQuery(row.workOrder, projects);
                  const assemblyList = (targetProj && targetProj.assemblies) || [];
                  const selectedAsmObj = assemblyList.find(a => a.id === row.assemblyId);
                  const taskList = (selectedAsmObj && selectedAsmObj.tasks) || [];

                  const empTotalHrs = empTotalHoursMap.get(row.empId) || 0;
                  const isFirstRowForEmp = rowInputs.findIndex(r => r.empId === row.empId) === i;
                  const isSplitRow = !isFirstRowForEmp;
                  const matches = rowDropdownMatches[row.rowKey] || [];
                  const showDropdown = !!rowDropdownOpen[row.rowKey];
                  const isAbsentOrLeave = row.status === 'absent' || row.status === 'leave';
                  const isIncomplete = classification?.state === 'incomplete';
                  const isDuplicate = duplicateRowKeys.has(row.rowKey);
                  const cats = getCategoriesForPosition(row.position);

                  return (
                    <div
                      key={row.rowKey}
                      className={`p-3.5 rounded-xl border transition-colors space-y-3 ${
                        row.included ? 'bg-base-surface border-base-border' : 'bg-base-surface2/40 border-base-border/50 opacity-55 grayscale'
                      } ${isIncomplete ? 'border-base-red bg-base-red-dim/15' : isDuplicate ? 'border-amber-500/50' : ''}`}
                    >
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isSplitRow && <Split className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                            <span className={`font-bold text-sm text-base-text truncate ${!row.included ? 'line-through' : ''}`}>
                              {isSplitRow
                                ? `${row.empName} · Split #${rowInputs.filter((r, rIdx) => rIdx <= i && r.empId === row.empId).length}`
                                : row.empName}
                            </span>
                            {!isSplitRow && empTotalHrs > 0 && (
                              <span
                                className={`text-[11px] font-condensed font-bold tabular-nums ${
                                  empTotalHrs > 12
                                    ? 'text-base-red'
                                    : empTotalHrs > 8
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                · {empTotalHrs}h{empTotalHrs > 8 ? ` (OT +${Math.round((empTotalHrs - 8) * 10) / 10}h)` : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-base-muted font-condensed font-bold uppercase tracking-wider mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{row.position || 'Crew'}</span>
                            {row.existingId && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-600 dark:text-emerald-400">Saved</span>
                              </>
                            )}
                          </div>
                          {isIncomplete && classification.reason && (
                            <div className="mt-1 text-xs text-base-red font-semibold">{classification.reason}</div>
                          )}
                          {!isIncomplete && isDuplicate && (
                            <div className="mt-1 text-xs text-amber-600 dark:text-amber-400 font-semibold">
                              Duplicate WO / Task / Category (saved separately)
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isSplitRow ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAddSplitRow(row.empId, i)}
                                disabled={!row.included}
                                className="min-h-[40px] px-2.5 rounded-lg border border-emerald-500/30 text-emerald-600 bg-emerald-500/5 text-[11px] font-condensed font-bold uppercase flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Split</span>
                              </button>
                              {row.existingId && !editingId && (
                                <button
                                  type="button"
                                  onClick={() => handleClearPrimarySavedRow(i)}
                                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-base-muted hover:text-base-red hover:bg-base-red-dim/40 cursor-pointer"
                                  aria-label="Delete saved log"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRemoveSplitRow(i)}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-base-muted hover:text-base-red hover:bg-base-red-dim/40 cursor-pointer"
                              aria-label="Remove split row"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}

                          {!editingId && (
                            <label className="min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.included}
                                onChange={(e) => handleRowCheckToggle(i, e.target.checked)}
                                className="h-5 w-5 accent-base-accent rounded cursor-pointer"
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      {/* Card Body Inputs (touch friendly >= 42px) */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1">
                            Status
                          </label>
                          <select
                            value={row.status}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'status', e.target.value)}
                            className="w-full min-h-[42px] px-2.5 py-2 bg-base-bg text-base-text border border-base-border rounded-lg text-xs font-condensed font-bold outline-none disabled:opacity-50"
                          >
                            <option value="present">Present</option>
                            <option value="late">Late</option>
                            <option value="absent">Absent</option>
                            <option value="leave">Leave</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1">
                            Hours
                          </label>
                          <input
                            type="number"
                            value={row.totalHours}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'totalHours', e.target.value)}
                            placeholder="—"
                            min="0"
                            max="24"
                            step="0.5"
                            className={`w-full min-h-[42px] px-2.5 py-2 bg-base-bg text-base-accent border rounded-lg text-center text-sm font-condensed font-extrabold outline-none disabled:opacity-50 tabular-nums ${
                              isIncomplete && classification.missingOrInvalidHours
                                ? 'border-base-red ring-1 ring-base-red/40'
                                : 'border-base-border'
                            }`}
                          />
                        </div>
                      </div>

                      {/* Work Order */}
                      <div className="relative">
                        <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-blue mb-1">
                          Work Order
                        </label>
                        <input
                          type="text"
                          value={row.workOrder}
                          disabled={!row.included}
                          onChange={(e) => handleRowWoInput(i, e.target.value)}
                          onFocus={() => handleRowWoInput(i, row.workOrder)}
                          onBlur={() => setTimeout(() => setRowDropdownOpen(prev => ({ ...prev, [row.rowKey]: false })), 150)}
                          placeholder={isAbsentOrLeave ? '(Optional - Absent/Leave)' : 'Type or select WO...'}
                          className={`w-full min-h-[42px] px-3 py-2 bg-base-bg text-base-blue border rounded-lg text-xs font-condensed font-extrabold tracking-wide outline-none disabled:opacity-50 ${
                            isIncomplete && classification.missingWorkOrder
                              ? 'border-base-red ring-1 ring-base-red/40'
                              : 'border-base-blue/25'
                          }`}
                        />
                        {showDropdown && (
                          <div className="absolute top-16 left-0 right-0 max-h-44 overflow-y-auto bg-base-surface border border-base-border rounded-lg shadow-elevated z-50">
                            {matches.map((p) => {
                              const woCode = p.client || p.gaNumber || p.name;
                              return (
                                <div
                                  key={p.id}
                                  onMouseDown={() => selectRowWoValue(i, woCode)}
                                  className="px-3 py-2.5 text-xs flex gap-2 border-b border-base-border/30 hover:bg-base-surface2 cursor-pointer"
                                >
                                  <span className="font-condensed font-extrabold text-base-blue shrink-0">{woCode}</span>
                                  <span className="text-base-muted truncate">{p.name}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Sub-Assembly & Task */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-blue mb-1">
                            Sub-Assembly
                          </label>
                          <select
                            value={row.assemblyId}
                            disabled={!row.included || assemblyList.length === 0}
                            onChange={(e) => handleRowFieldChange(i, 'assemblyId', e.target.value)}
                            className="w-full min-h-[42px] px-2.5 py-2 bg-base-bg text-base-blue border border-base-blue/20 rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40"
                          >
                            <option value="">
                              {!row.workOrder ? '— Select WO first —' : assemblyList.length === 0 ? '— No Asm in WO —' : '— Sub-Assembly —'}
                            </option>
                            {assemblyList.map(asm => (
                              <option key={asm.id} value={asm.id}>{asm.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-amber-500 mb-1">
                            Task Assembly
                          </label>
                          <select
                            value={row.taskId}
                            disabled={!row.included || !row.assemblyId || taskList.length === 0}
                            onChange={(e) => handleRowFieldChange(i, 'taskId', e.target.value)}
                            className="w-full min-h-[42px] px-2.5 py-2 bg-base-bg text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40"
                          >
                            <option value="">
                              {!row.assemblyId ? '— Select Asm first —' : taskList.length === 0 ? '— No Tasks —' : '— Select Task —'}
                            </option>
                            {taskList.map(task => (
                              <option key={task.id} value={task.id}>{task.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Category & Note */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-1">
                            Category
                          </label>
                          <select
                            value={row.category}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'category', e.target.value)}
                            className="w-full min-h-[42px] px-2.5 py-2 bg-base-bg border border-base-border rounded-lg font-condensed font-bold text-xs outline-none disabled:opacity-40 text-emerald-600 dark:text-emerald-400"
                          >
                            <option value="">— Select Category —</option>
                            {cats.map(cat => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted mb-1">
                            Note / Activity
                          </label>
                          <input
                            type="text"
                            value={row.desc}
                            disabled={!row.included}
                            onChange={(e) => handleRowFieldChange(i, 'desc', e.target.value)}
                            placeholder="Activity details..."
                            className="w-full min-h-[42px] px-3 py-2 bg-base-bg text-base-text border border-base-border rounded-lg text-xs outline-none disabled:opacity-50"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-base-border flex items-center justify-between gap-3 flex-wrap flex-shrink-0 bg-base-surface2 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="text-base-muted font-condensed font-bold uppercase tracking-wider text-xs tabular-nums flex items-center gap-2 flex-wrap">
              {rowInputs.length > 0 ? (
                <>
                  <span>{validRows.length} valid ready</span>
                  {blankSkippedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{blankSkippedCount} blank skipped</span>
                    </>
                  )}
                  {incompleteEntries.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-base-red">{incompleteEntries.length} incomplete</span>
                    </>
                  )}
                  {finalDeletedIds.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-base-red">{finalDeletedIds.length} queued to delete</span>
                    </>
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
                  className="h-3.5 w-3.5 accent-red-600 rounded cursor-pointer"
                />
                <span>Delete {uncheckedExistingIds.length} unchecked saved log(s)</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap ml-auto">
            <button
              type="button"
              onClick={() => guardUnsavedChanges('close modal', onClose)}
              className="px-3.5 py-2 sm:py-1.5 border border-base-border text-base-muted2 hover:text-base-text rounded-lg font-condensed font-bold uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap min-h-[40px] sm:min-h-0"
            >
              Cancel
            </button>

            {nextCoordinator && (
              <button
                type="button"
                onClick={() => handleSaveAll(nextCoordinator)}
                disabled={rowInputs.length === 0}
                className="px-3.5 py-2 sm:py-1.5 bg-base-surface border border-base-accent/40 text-base-accent hover:bg-base-accent/10 rounded-lg font-condensed font-bold uppercase tracking-wider disabled:opacity-50 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap min-h-[40px] sm:min-h-0"
                title={`Save current coordinator and load ${nextCoordinator === '__UNASSIGNED__' ? 'No Coordinator' : nextCoordinator}`}
              >
                <span>
                  Save &amp; Next: {nextCoordinator === '__UNASSIGNED__' ? 'Unassigned' : nextCoordinator}
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSaveAll(null)}
              disabled={rowInputs.length === 0}
              className="px-4 py-2 sm:py-1.5 bg-base-accent text-white hover:bg-base-accent2 rounded-lg font-condensed font-bold uppercase tracking-wider disabled:opacity-50 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap min-h-[40px] sm:min-h-0"
            >
              <span>
                {editingId
                  ? 'Save Entry'
                  : finalDeletedIds.length > 0 && validRows.length === 0
                    ? `Apply Deletions (${finalDeletedIds.length})`
                    : `Submit Logs (${validRows.length})`}
              </span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
