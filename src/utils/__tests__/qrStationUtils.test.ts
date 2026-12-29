import { describe, it, expect } from 'vitest';
import {
  resolveScannedProject,
  filterStationProjects,
  getProjectStationSnapshot,
  pushRecentProjectId,
} from '../qrStationUtils';
import { InspectionRequest, ProblemReport, Project, TimesheetEntry, WireLog } from '../../types';

const sampleProjects: Project[] = [
  {
    id: 'prj_01',
    name: 'Ultima Tray 793',
    client: 'WO-1001',
    gaNumber: 'GA-793-A',
    customer: 'BHP',
    bay: 'A1',
    status: 'active',
    category: 'tray',
    location: 'workshop1',
    created: '2026-10-01',
    due: '2026-12-30',
    assemblies: [
      {
        id: 'asm_1',
        name: 'Floor Assembly',
        tasks: [
          { id: 't1', name: 'Fit-up', pct: 100, done: true },
          { id: 't2', name: 'Full weld', pct: 50, done: false },
        ],
      },
    ],
  },
  {
    id: 'prj_02',
    name: 'Water Tank 930E',
    client: 'WO-2040',
    gaNumber: 'GA-930-W',
    customer: 'Rio Tinto',
    bay: 'B2',
    status: 'completed',
    category: 'nontray',
    location: 'workshop2',
    created: '2026-09-01',
    due: '2026-11-15',
    assemblies: [],
  },
  {
    id: 'prj_arch',
    name: 'Archived Unit',
    client: 'WO-9999',
    status: 'completed',
    category: 'tray',
    location: 'workshop1',
    created: '2025-01-01',
    isArchived: true,
    assemblies: [],
  },
];

describe('qrStationUtils', () => {
  it('resolves projects by URL param, ID, Work Order, GA number, and bay', () => {
    expect(resolveScannedProject('https://app.local/?projectId=prj_01', sampleProjects)?.id).toBe('prj_01');
    expect(resolveScannedProject('prj_02', sampleProjects)?.id).toBe('prj_02');
    expect(resolveScannedProject('wo-1001', sampleProjects)?.id).toBe('prj_01');
    expect(resolveScannedProject('GA-930-W', sampleProjects)?.id).toBe('prj_02');
    expect(resolveScannedProject('b2', sampleProjects)?.id).toBe('prj_02');
    expect(resolveScannedProject('unknown-xyz', sampleProjects)).toBeNull();
  });

  it('excludes archived projects and sorts active units before completed units', () => {
    const list = filterStationProjects(sampleProjects, '');
    expect(list.map((p) => p.id)).toEqual(['prj_01', 'prj_02']);

    const byCustomer = filterStationProjects(sampleProjects, 'rio');
    expect(byCustomer.map((p) => p.id)).toEqual(['prj_02']);
  });

  it('aggregates live floor metrics from existing timesheets, problems, RFIs, and wire logs', () => {
    const timesheets: TimesheetEntry[] = [
      {
        id: 'ts1',
        date: '2026-12-21',
        empId: 'e1',
        empName: 'Budi',
        workOrder: 'WO-1001',
        totalHours: 8,
        status: 'present',
      },
      {
        id: 'ts2',
        date: '2026-12-21',
        empId: 'e2',
        empName: 'Andi',
        projectId: 'prj_01',
        totalHours: 4,
        status: 'present',
      },
      {
        id: 'ts3',
        date: '2026-12-20',
        empId: 'e1',
        empName: 'Budi',
        workOrder: 'WO-1001',
        totalHours: 8,
        status: 'present',
      },
    ];
    const problems: ProblemReport[] = [
      {
        id: 'pr1',
        projectId: 'prj_01',
        category: 'Drawing Issue',
        description: 'Plate mismatch',
        assignedPosition: 'Fitter',
        reportedBy: 'Lead',
        date: '2026-12-21',
        status: 'Open',
      },
      {
        id: 'pr2',
        projectId: 'prj_01',
        category: 'Safety Issue',
        description: 'Cable wear',
        assignedPosition: 'Safety',
        reportedBy: 'Lead',
        date: '2026-12-19',
        status: 'Resolved',
      },
    ];
    const inspections: InspectionRequest[] = [
      {
        id: 'in1',
        rfiNo: 'RFI-2026-001',
        projectId: 'prj_01',
        projectName: 'Ultima Tray 793',
        inspectionType: 'Welding Visual',
        status: 'Rejected / Punchlist',
        requestedBy: 'Lead',
        requestedById: 'u1',
        requestedDate: '2026-12-20',
        targetDate: '2026-12-21',
      },
    ];
    const wireLogs: WireLog[] = [
      {
        id: 'w1',
        date: '2026-12-21',
        welderId: 'e1',
        welderName: 'Budi',
        projectId: 'prj_01',
        projectName: 'Ultima Tray 793',
        assemblyId: 'asm_1',
        assemblyName: 'Floor Assembly',
        amountKg: 15.5,
      },
    ];

    const snap = getProjectStationSnapshot(sampleProjects[0], {
      timesheets,
      inspections,
      problemReports: problems,
      wireLogs,
      todayStr: '2026-12-21',
    });

    expect(snap.pct).toBe(75);
    expect(snap.doneTasks).toBe(1);
    expect(snap.totalTasks).toBe(2);
    expect(snap.todayHours).toBe(12);
    expect(snap.todayPersonnelCount).toBe(2);
    expect(snap.openProblems).toHaveLength(1);
    expect(snap.resolvedProblems).toHaveLength(1);
    expect(snap.openPunchlists).toHaveLength(1);
    expect(snap.totalWireKg).toBe(15.5);
    expect(snap.dispatch.isReadyToShip).toBe(false);
  });

  it('maintains deduplicated MRU recent scan list capped at max', () => {
    expect(pushRecentProjectId(['b', 'c', 'a'], 'a', 3)).toEqual(['a', 'b', 'c']);
    expect(pushRecentProjectId(['1', '2', '3'], '4', 3)).toEqual(['4', '1', '2']);
  });
});
