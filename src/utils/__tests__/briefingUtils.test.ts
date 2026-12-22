import { describe, expect, it } from 'vitest';
import {
  buildBayBoardData,
  buildReworkAndWireSnapshot,
  formatWhatsAppDigest,
  getSuggestedBayOptions,
} from '../briefingUtils';
import { buildWorkshopPulseData } from '../workshopPulseUtils';
import type { Employee, Project, TimesheetEntry, WireLog } from '../../types';

const TODAY = '2026-12-19';
const MONTH = '2026-12';

const employees: Employee[] = [
  { id: 'w1', name: 'Budi', position: 'Welder', location: 'Workshop 1', hourlyRate: 50000 },
  { id: 'f1', name: 'Andi', position: 'Fitter', location: 'Workshop 1', hourlyRate: 40000 },
];

const projects: Project[] = [
  {
    id: 'p1',
    name: 'Tray 930E',
    client: 'WO-201',
    status: 'active',
    category: 'tray',
    location: 'workshop1',
    bay: 'Bay 2',
    created: '2026-12-01',
    due: '2026-12-25',
    budgetHours: 100,
    assemblies: [
      { id: 'a1', name: 'Floor', tasks: [{ id: 't1', name: 'Weld', pct: 60, done: false }] },
    ],
  },
  {
    id: 'p2',
    name: 'Chute Liner',
    client: 'WO-202',
    status: 'active',
    category: 'nontray',
    location: 'workshop1',
    created: '2026-12-02',
    due: '2026-12-15',
    assemblies: [
      { id: 'a2', name: 'Side', tasks: [{ id: 't2', name: 'Fit', pct: 30, done: false }] },
    ],
  },
  {
    id: 'p3',
    name: 'Custom Skid',
    client: 'WO-203',
    status: 'active',
    category: 'nontray',
    location: 'workshop2',
    bay: 'Bay 10',
    created: '2026-12-03',
    assemblies: [],
  },
];

const timesheets: TimesheetEntry[] = [
  {
    id: 'ts1',
    date: TODAY,
    empId: 'w1',
    empName: 'Budi',
    position: 'Welder',
    workOrder: 'WO-201',
    category: 'Full Weld (Root–Cap)',
    totalHours: 10,
    status: 'present',
  },
  {
    id: 'ts2',
    date: TODAY,
    empId: 'f1',
    empName: 'Andi',
    position: 'Fitter',
    workOrder: 'WO-201',
    category: 'Repair / Rework',
    totalHours: 4,
    status: 'present',
  },
  {
    id: 'ts3',
    date: '2026-12-10',
    empId: 'w1',
    empName: 'Budi',
    position: 'Welder',
    workOrder: 'WO-202',
    category: 'Full Weld (Root–Cap)',
    totalHours: 12,
    status: 'present',
  },
];

const wireLogs: WireLog[] = [
  {
    id: 'wl1',
    date: TODAY,
    welderId: 'w1',
    welderName: 'Budi',
    projectId: 'p1',
    projectName: 'Tray 930E',
    assemblyId: 'a1',
    assemblyName: 'Floor',
    amountKg: 20,
    unitCost: 35000,
    totalCost: 700000,
  },
  {
    id: 'wl2',
    date: '2026-12-10',
    welderId: 'w1',
    welderName: 'Budi',
    projectId: 'p2',
    projectName: 'Chute Liner',
    assemblyId: 'a2',
    assemblyName: 'Side',
    amountKg: 12,
    unitCost: 35000,
    totalCost: 420000,
  },
];

describe('briefingUtils', () => {
  it('groups bays naturally and puts unassigned bays last with accurate crew counts', () => {
    const pulse = buildWorkshopPulseData({
      projects,
      timesheets,
      employees,
      materials: [],
      materialRequests: [],
      problemReports: [],
      inspections: [],
      todayStr: TODAY,
      currentMonthStr: MONTH,
    });

    const todayTs = timesheets.filter((t) => t.date === TODAY);
    const bays = buildBayBoardData(pulse, employees, todayTs);

    expect(bays.map((b) => b.bayLabel)).toEqual(['Bay 2', 'Bay 10', 'Unassigned Bay']);
    const bay2 = bays[0];
    expect(bay2.totalActiveCrew).toBe(2);
    expect(bay2.totalTodayHours).toBe(14);
    expect(bay2.items[0].tradeCounts).toEqual({ Welder: 1, Fitter: 1, Grinder: 0, Other: 0 });
    expect(bays[2].hasBlocker).toBe(true); // WO-202 is overdue

    const suggested = getSuggestedBayOptions(projects);
    expect(suggested).toContain('Bay 10');
    expect(suggested.indexOf('Bay 2')).toBeLessThan(suggested.indexOf('Bay 10'));
  });

  it('computes rework labor cost, welding wire ratios, and flags high rework share', () => {
    const snapshot = buildReworkAndWireSnapshot({
      projects,
      timesheets,
      wireLogs,
      employees,
      monthStr: MONTH,
      locationFilter: 'workshop1',
    });

    expect(snapshot.totalHours).toBe(26);
    expect(snapshot.totalWeldingHours).toBe(22);
    expect(snapshot.totalReworkHours).toBe(4);
    expect(snapshot.totalReworkLaborCost).toBe(160000); // 4h * 40,000
    expect(snapshot.totalWireKg).toBe(32);
    expect(snapshot.totalWireCost).toBe(1120000);

    const wo201 = snapshot.rows.find((r) => r.woCode === 'WO-201');
    expect(wo201?.reworkSharePct).toBeCloseTo(28.6, 1);
    expect(wo201?.anomalyLevel).toBe('high');
    expect(wo201?.wireKgPerWeldHour).toBe(2);
  });

  it('formats a clean WhatsApp digest including toggled sections', () => {
    const pulse = buildWorkshopPulseData({
      projects,
      timesheets,
      employees,
      materials: [],
      materialRequests: [],
      problemReports: [],
      inspections: [],
      todayStr: TODAY,
      currentMonthStr: MONTH,
    });
    const bays = buildBayBoardData(
      pulse,
      employees,
      timesheets.filter((t) => t.date === TODAY)
    );
    const rework = buildReworkAndWireSnapshot({
      projects,
      timesheets,
      wireLogs,
      employees,
      monthStr: MONTH,
    });

    const text = formatWhatsAppDigest(pulse, bays, rework, {
      includeCrew: true,
      includeBays: true,
      includePriorityWos: true,
      includeReworkWire: true,
      includeBlockers: true,
      companyName: 'Austin Workshop',
    });

    expect(text).toContain('*AUSTIN WORKSHOP — DAILY BRIEFING*');
    expect(text).toContain('Bay 2: WO-201 (60%)');
    expect(text).toContain('Rework: 4h');
    expect(text).toContain('Kawat Las: 32 kg');
  });
});
