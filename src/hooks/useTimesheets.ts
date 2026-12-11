import { useState } from 'react';
import { TimesheetEntry } from '../types';
import { uid } from '../utils';
import { getLocalDateStr } from '../utils/helpers';
import { useFirestore } from './useFirestore';
import { useAppStore } from '../store';
import { reconcileTimesheetBatch } from '../utils/timesheetHelpers';
import { showToast } from '../components/Toast';

export function useTimesheets(
  verifyMarkChanged: () => void,
  setDeleteConfirm: (confirm: any) => void
) {
  const [timesheets, setTimesheetsState] = useState<TimesheetEntry[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const cached = localStorage.getItem('epc_timesheets_cache_v1') || localStorage.getItem('austin_timesheets_cache_v1');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (e) {}
    return [];
  });

  const setTimesheets = (action: React.SetStateAction<TimesheetEntry[]>) => {
    setTimesheetsState((prev) => {
      const next = typeof action === 'function' ? (action as (ts: TimesheetEntry[]) => TimesheetEntry[])(prev) : action;
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem('epc_timesheets_cache_v1', JSON.stringify(next));
        }
      } catch (e) {}
      queueMicrotask(() => {
        useAppStore.getState().setTimesheets(next);
      });
      return next;
    });
  };
  const [timesheetDate, setTimesheetDate] = useState<string>(() => {
    return getLocalDateStr();
  });
  const [timesheetModalOpen, setTimesheetModalOpen] = useState<boolean>(false);
  const [editingTsId, setEditingTsId] = useState<string | null>(null);
  const [preselectedEmpId, setPreselectedEmpId] = useState<string | null>(null);

  const { saveItem, removeItem, saveBatch, removeBatch } = useFirestore();

  const openTimesheetBulkAdd = () => {
    setEditingTsId(null);
    setPreselectedEmpId(null);
    setTimesheetModalOpen(true);
  };

  const openTimesheetForEmployee = (empId: string) => {
    setEditingTsId(null);
    setPreselectedEmpId(empId);
    setTimesheetModalOpen(true);
  };

  const openTimesheetEditForm = (id: string) => {
    setPreselectedEmpId(null);
    setEditingTsId(id);
    setTimesheetModalOpen(true);
  };

  const saveTimesheetsBulkImport = (
    rawLogs: any[],
    options?: { deletedIds?: string[]; keepOpen?: boolean }
  ) => {
    const result = reconcileTimesheetBatch(timesheets, rawLogs, timesheetDate, {
      editingTsId,
      deletedIds: options?.deletedIds,
      generateId: uid,
    });

    setTimesheets(result.nextTimesheets);

    if (result.removedIds.length > 0) {
      removeBatch('timesheets', result.removedIds);
    }
    if (result.writtenItems.length > 0) {
      saveBatch('timesheets', result.writtenItems);
    }

    if (result.writtenItems.length > 0 && result.removedIds.length > 0) {
      showToast(
        `Saved ${result.writtenItems.length} log(s) and deleted ${result.removedIds.length} old log(s) for ${timesheetDate}.`,
        'success'
      );
    } else if (result.writtenItems.length > 0) {
      showToast(
        `Saved ${result.writtenItems.length} timesheet log(s) for ${timesheetDate}.`,
        'success'
      );
    } else if (result.removedIds.length > 0) {
      showToast(
        `Deleted ${result.removedIds.length} timesheet log(s) for ${timesheetDate}.`,
        'info'
      );
    }

    if (!options?.keepOpen) {
      setEditingTsId(null);
      setPreselectedEmpId(null);
      setTimesheetModalOpen(false);
    }
    verifyMarkChanged();
  };

  const removeTimesheetEntry = (id: string) => {
    const entry = timesheets.find(x => x.id === id);
    if (!entry) return;

    setDeleteConfirm({
      isOpen: true,
      title: 'Remove Logging Entry',
      message: `Are you sure you want to permanently delete the logs entry for "${(entry as any).employee || entry.empName}" working on project "${(entry as any).projectName || entry.workOrder || ''}"?`,
      onConfirm: () => {
        setTimesheets(prev => prev.filter(x => x.id !== id));
        removeItem('timesheets', id);
        verifyMarkChanged();
        setDeleteConfirm((prev: any) => ({ ...prev, isOpen: false }));
      }
    });
  };

  const exportTimesheetExcel = () => {
    // Handled in DailyTimesheetTab component
  };

  return {
    timesheets,
    setTimesheets,
    timesheetDate,
    setTimesheetDate,
    timesheetModalOpen,
    setTimesheetModalOpen,
    editingTsId,
    setEditingTsId,
    preselectedEmpId,
    setPreselectedEmpId,
    openTimesheetBulkAdd,
    openTimesheetForEmployee,
    openTimesheetEditForm,
    saveTimesheetsBulkImport,
    removeTimesheetEntry,
    exportTimesheetExcel
  };
}
export default useTimesheets;
