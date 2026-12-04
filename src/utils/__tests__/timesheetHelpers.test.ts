import { describe, it, expect } from 'vitest';
import {
  matchesProjectEntry,
  findProjectByWoQuery,
  findProjectForTimesheet,
  isTimesheetDraftRowValid,
  findPreviousCrewTimesheets,
  calculateSplitRemainingHours,
  classifyTimesheetDraftRow,
  findDuplicateTimesheetRowKeys,
  applyBulkActionToDraftRows,
  reconcileTimesheetBatch,
  computeTimesheetModalSummary,
} from '../timesheetHelpers';
import type { Project, TimesheetEntry } from '../../types';

const mockProjects: Project[] = [
  {
    id: 'proj-1',
    name: 'Dipper Bucket R117700',
    client: 'WO-1001',
    gaNumber: 'GA-2026-01',
    location: 'workshop1',
    status: 'active',
    category: 'repair',
    created: '2026-10-01',
    start: '2026-10-01',
    due: '2026-12-01',
    assemblies: [
      { id: 'asm-1', name: 'Shell', tasks: [{ id: 'task-1', name: 'Weld Seam', pct: 0, done: false }] },
    ],
  },
  {
    id: 'proj-2',
    name: 'Apron Feeder Frame',
    client: 'WO-2002',
    gaNumber: 'GA-2026-02',
    location: 'workshop2',
    status: 'active',
    category: 'fabrication',
    created: '2026-10-05',
    start: '2026-10-05',
    due: '2026-12-15',
    assemblies: [
      { id: 'asm-2', name: 'Side Frame', tasks: [{ id: 'task-2', name: 'Fit-Up Frame', pct: 0, done: false }] },
    ],
  },
];

describe('timesheetHelpers', () => {
  describe('project matching (matchesProjectEntry, findProjectByWoQuery, findProjectForTimesheet)', () => {
    it('matches by projectId even when workOrder is blank or differs', () => {
      const entry: TimesheetEntry = {
        id: 't1',
        date: '2026-11-24',
        empId: 'e1',
        empName: 'Budi',
        totalHours: 8,
        status: 'present',
        projectId: 'proj-1',
        workOrder: '',
      };
      expect(matchesProjectEntry(entry, mockProjects[0])).toBe(true);
      expect(matchesProjectEntry(entry, mockProjects[1])).toBe(false);
      expect(findProjectForTimesheet(entry, mockProjects)?.id).toBe('proj-1');
    });

    it('matches by client WO, gaNumber, or project name case-insensitively with whitespace trimming', () => {
      const byClient: TimesheetEntry = { id: 't2', date: '2026-11-24', empId: 'e1', empName: 'Budi', workOrder: ' wo-1001 ', totalHours: 4, status: 'present' };
      const byGa: TimesheetEntry = { id: 't3', date: '2026-11-24', empId: 'e1', empName: 'Budi', workOrder: 'ga-2026-02', totalHours: 4, status: 'present' };
      const byName: TimesheetEntry = { id: 't4', date: '2026-11-24', empId: 'e1', empName: 'Budi', workOrder: 'Apron Feeder Frame', totalHours: 4, status: 'present' };

      expect(matchesProjectEntry(byClient, mockProjects[0])).toBe(true);
      expect(matchesProjectEntry(byGa, mockProjects[1])).toBe(true);
      expect(matchesProjectEntry(byName, mockProjects[1])).toBe(true);
      expect(findProjectByWoQuery('ga-2026-01', mockProjects)?.id).toBe('proj-1');
    });
  });

  describe('isTimesheetDraftRowValid (Bug A1 fix)', () => {
    it('allows absent and leave rows with 0 hours and empty workOrder', () => {
      expect(isTimesheetDraftRowValid({ included: true, status: 'absent', workOrder: '', totalHours: '0' })).toBe(true);
      expect(isTimesheetDraftRowValid({ included: true, status: 'leave', workOrder: '', totalHours: '' })).toBe(true);
    });

    it('rejects present and late rows without workOrder or with <= 0 hours', () => {
      expect(isTimesheetDraftRowValid({ included: true, status: 'present', workOrder: '', totalHours: '8' })).toBe(false);
      expect(isTimesheetDraftRowValid({ included: true, status: 'late', workOrder: 'WO-1001', totalHours: '0' })).toBe(false);
      expect(isTimesheetDraftRowValid({ included: true, status: 'present', workOrder: 'WO-1001', totalHours: '8' })).toBe(true);
      expect(isTimesheetDraftRowValid({ included: false, status: 'present', workOrder: 'WO-1001', totalHours: '8' })).toBe(false);
    });

    it('rejects negative or > 24 hours', () => {
      expect(isTimesheetDraftRowValid({ included: true, status: 'absent', workOrder: '', totalHours: '-1' })).toBe(false);
      expect(isTimesheetDraftRowValid({ included: true, status: 'present', workOrder: 'WO-1001', totalHours: '25' })).toBe(false);
    });
  });

  describe('findPreviousCrewTimesheets (Feature #1 Copy Previous Day)', () => {
    it('picks the latest date strictly before targetDate for matching crew members', () => {
      const history: TimesheetEntry[] = [
        { id: '1', date: '2026-11-20', empId: 'e1', empName: 'Andi', workOrder: 'WO-OLD', totalHours: 8, status: 'present' },
        { id: '2', date: '2026-11-23', empId: 'e1', empName: 'Andi', workOrder: 'WO-1001', totalHours: 5, status: 'present' },
        { id: '3', date: '2026-11-23', empId: 'e1', empName: 'Andi', workOrder: 'WO-2002', totalHours: 3, status: 'present' },
        { id: '4', date: '2026-11-23', empId: 'e99', empName: 'Other Crew', workOrder: 'WO-999', totalHours: 8, status: 'present' },
        { id: '5', date: '2026-11-24', empId: 'e1', empName: 'Andi', workOrder: 'WO-TODAY', totalHours: 8, status: 'present' },
      ];

      const res = findPreviousCrewTimesheets('2026-11-24', ['e1', 'e2'], history);
      expect(res.sourceDate).toBe('2026-11-23');
      expect(res.logs.map(l => l.id)).toEqual(['2', '3']);
    });

    it('returns null sourceDate when no prior logs exist', () => {
      const res = findPreviousCrewTimesheets('2026-11-24', ['e1'], []);
      expect(res).toEqual({ sourceDate: null, logs: [] });
    });
  });

  describe('calculateSplitRemainingHours', () => {
    it('returns remaining hours toward 8h shift and empty when >= 8h', () => {
      expect(calculateSplitRemainingHours(5, 8)).toBe('3');
      expect(calculateSplitRemainingHours(3.5, 8)).toBe('4.5');
      expect(calculateSplitRemainingHours(8, 8)).toBe('');
      expect(calculateSplitRemainingHours(10, 8)).toBe('');
    });
  });

  describe('classifyTimesheetDraftRow (incomplete row detection)', () => {
    it('classifies untouched default row as blank', () => {
      const res = classifyTimesheetDraftRow({
        empId: 'e1',
        workOrder: '',
        assemblyId: '',
        taskId: '',
        totalHours: '',
        status: 'present',
        desc: '',
        included: true,
      });
      expect(res.state).toBe('blank');
    });

    it('flags half-filled rows as incomplete with specific missing fields', () => {
      const missingHrs = classifyTimesheetDraftRow({
        empId: 'e1',
        workOrder: 'WO-1001',
        totalHours: '',
        status: 'present',
        included: true,
      });
      expect(missingHrs).toMatchObject({
        state: 'incomplete',
        missingWorkOrder: false,
        missingOrInvalidHours: true,
      });

      const missingWo = classifyTimesheetDraftRow({
        empId: 'e1',
        workOrder: '',
        totalHours: '8',
        status: 'present',
        included: true,
      });
      expect(missingWo).toMatchObject({
        state: 'incomplete',
        missingWorkOrder: true,
        missingOrInvalidHours: false,
      });

      const lateEmpty = classifyTimesheetDraftRow({
        empId: 'e1',
        workOrder: '',
        totalHours: '',
        status: 'late',
        included: true,
      });
      expect(lateEmpty).toMatchObject({
        state: 'incomplete',
        missingWorkOrder: true,
        missingOrInvalidHours: true,
      });
    });
  });

  describe('findDuplicateTimesheetRowKeys', () => {
    it('flags identical WO + Asm + Task + Category for same employee but allows distinct categories', () => {
      const rows = [
        { rowKey: 'r1', empId: 'e1', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Fit-Up', totalHours: '4', status: 'present' as const, included: true },
        { rowKey: 'r2', empId: 'e1', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Root Pass', totalHours: '4', status: 'present' as const, included: true },
        { rowKey: 'r3', empId: 'e1', workOrder: ' wo-1001 ', assemblyId: 'asm-1', taskId: 'task-1', category: 'fit-up', totalHours: '2', status: 'present' as const, included: true },
      ];
      const dupes = findDuplicateTimesheetRowKeys(rows);
      expect(dupes.has('r1')).toBe(true);
      expect(dupes.has('r3')).toBe(true);
      expect(dupes.has('r2')).toBe(false);
    });
  });

  describe('applyBulkActionToDraftRows (scoped Bulk Apply)', () => {
    const baseRows = [
      { rowKey: '1', empId: 'e1', position: 'Welder', workOrder: '', assemblyId: '', taskId: '', category: '', totalHours: '', desc: '', status: 'present' as const, included: true },
      { rowKey: '2', empId: 'e2', position: 'Fitter', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Others', totalHours: '6', desc: 'Custom', status: 'present' as const, included: true },
      { rowKey: '3', empId: 'e3', position: 'Grinder', workOrder: '', assemblyId: '', taskId: '', category: 'Cleaning', totalHours: '0', desc: '', status: 'absent' as const, included: true },
      { rowKey: '4', empId: 'e4', position: 'Welder', workOrder: 'WO-2002', assemblyId: 'asm-2', taskId: 'task-2', category: 'Capping', totalHours: '4', desc: '', status: 'present' as const, included: false },
    ];

    it('never mutates unchecked or absent/leave rows when applying WO or 8h', () => {
      const afterWo = applyBulkActionToDraftRows(baseRows, { type: 'workOrder', value: 'WO-1001' }, mockProjects);
      expect(afterWo[0].workOrder).toBe('WO-1001');
      // Row 2 already on WO-1001 preserves assembly & task
      expect(afterWo[1].assemblyId).toBe('asm-1');
      expect(afterWo[1].taskId).toBe('task-1');
      // Absent row untouched
      expect(afterWo[2].workOrder).toBe('');
      // Unchecked row untouched
      expect(afterWo[3].workOrder).toBe('WO-2002');

      const afterHrs = applyBulkActionToDraftRows(afterWo, { type: 'totalHours', value: '8' }, mockProjects);
      expect(afterHrs[0].totalHours).toBe('8');
      expect(afterHrs[1].totalHours).toBe('8');
      expect(afterHrs[2].totalHours).toBe('0');
      expect(afterHrs[3].totalHours).toBe('4');
    });

    it('supports onlyEmpty mode, desc bulk note, and autoCategory by role', () => {
      const onlyEmptyWo = applyBulkActionToDraftRows(
        baseRows,
        { type: 'workOrder', value: 'WO-2002' },
        mockProjects,
        { onlyEmpty: true }
      );
      expect(onlyEmptyWo[0].workOrder).toBe('WO-2002');
      expect(onlyEmptyWo[1].workOrder).toBe('WO-1001'); // already filled, preserved

      const autoCat = applyBulkActionToDraftRows(baseRows, { type: 'autoCategory' }, mockProjects);
      expect(autoCat[0].category).toBe('Root Pass'); // Welder default
      expect(autoCat[1].category).toBe('Fit-Up'); // Fitter default
      expect(autoCat[2].category).toBe('Cleaning'); // Absent untouched
      expect(autoCat[3].category).toBe('Capping'); // Unchecked untouched

      const withNote = applyBulkActionToDraftRows(
        baseRows,
        { type: 'desc', value: 'Shift Pagi' },
        mockProjects,
        { onlyEmpty: true }
      );
      expect(withNote[0].desc).toBe('Shift Pagi');
      expect(withNote[1].desc).toBe('Custom');
      expect(withNote[2].desc).toBe('');
    });

    it('only applies assemblyId to checked active rows belonging to targetProject', () => {
      const rows = [
        { ...baseRows[0], workOrder: 'WO-1001' },
        { ...baseRows[3], included: true }, // WO-2002
      ];
      const afterAsm = applyBulkActionToDraftRows(
        rows,
        { type: 'assemblyId', value: 'asm-1', targetProject: mockProjects[0] },
        mockProjects
      );
      expect(afterAsm[0].assemblyId).toBe('asm-1');
      expect(afterAsm[1].assemblyId).toBe('asm-2'); // unchanged because different WO
    });
  });

  describe('computeTimesheetModalSummary', () => {
    it('computes crew statuses and per-employee 8h regular/OT split across split rows', () => {
      const summary = computeTimesheetModalSummary([
        { empId: 'e1', workOrder: 'WO-1001', totalHours: '6', status: 'present', included: true },
        { empId: 'e1', workOrder: 'WO-2002', totalHours: '4', status: 'present', included: true }, // 10h => 8 reg + 2 OT
        { empId: 'e2', workOrder: 'WO-1001', totalHours: '13', status: 'late', included: true }, // 13h => 8 reg + 5 OT, overload
        { empId: 'e3', workOrder: '', totalHours: '0', status: 'absent', included: true },
        { empId: 'e4', workOrder: '', totalHours: '', status: 'present', included: true }, // blank/unlogged
      ]);

      expect(summary).toEqual({
        totalEmployees: 4,
        presentCount: 1,
        lateCount: 1,
        absentLeaveCount: 1,
        unloggedCount: 1,
        totalHours: 23,
        regularHours: 16,
        overtimeHours: 7,
        overloadCount: 1,
      });
    });
  });

  describe('reconcileTimesheetBatch (split-row preservation & deletion sync)', () => {
    it('deletes removed/replaced existing logs and never lets two new split rows overwrite each other', () => {
      const existing: TimesheetEntry[] = [
        { id: 'keep-1', date: '2026-11-24', empId: 'e9', empName: 'Zaki', workOrder: 'WO-1001', totalHours: 8, status: 'present' },
        { id: 'del-split-2', date: '2026-11-24', empId: 'e1', empName: 'Budi', workOrder: 'WO-OLD', totalHours: 3, status: 'present' },
      ];

      let seq = 0;
      const res = reconcileTimesheetBatch(
        existing,
        [
          { empId: 'e1', empName: 'Budi', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Fit-Up', totalHours: 5, status: 'present' },
          { empId: 'e1', empName: 'Budi', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Root Pass', totalHours: 4, status: 'present' },
        ],
        '2026-11-24',
        { deletedIds: ['del-split-2'], generateId: () => `new-${++seq}` }
      );

      expect(res.removedIds).toEqual(['del-split-2']);
      expect(res.nextTimesheets.find(t => t.id === 'del-split-2')).toBeUndefined();
      expect(res.writtenItems).toHaveLength(2);
      expect(res.nextTimesheets.filter(t => t.empId === 'e1')).toHaveLength(2);
      expect(res.nextTimesheets.find(t => t.id === 'new-1')?.category).toBe('Fit-Up');
      expect(res.nextTimesheets.find(t => t.id === 'new-2')?.category).toBe('Root Pass');
    });

    it('preserves two identical unkeyed split rows in the same batch without overwriting', () => {
      let seq = 0;
      const res = reconcileTimesheetBatch(
        [],
        [
          { empId: 'e1', empName: 'Budi', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Root Pass', totalHours: 4, status: 'present', desc: 'Morning' },
          { empId: 'e1', empName: 'Budi', workOrder: 'WO-1001', assemblyId: 'asm-1', taskId: 'task-1', category: 'Root Pass', totalHours: 4, status: 'present', desc: 'Afternoon' },
        ],
        '2026-11-24',
        { generateId: () => `new-${++seq}` }
      );

      expect(res.writtenItems).toHaveLength(2);
      expect(res.nextTimesheets.map(t => t.desc)).toEqual(['Morning', 'Afternoon']);
    });
  });
});

