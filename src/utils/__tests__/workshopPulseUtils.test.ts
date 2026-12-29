import { describe, it, expect } from 'vitest';
import { buildWorkshopPulseData } from '../workshopPulseUtils';
import type {
  Employee,
  InspectionRequest,
  MaterialItem,
  MaterialRequest,
  OrgSettings,
  ProblemReport,
  Project,
  TimesheetEntry,
} from '../../types';

const TODAY = '2026-06-15';
const MONTH = '2026-06';

const sampleEmployees: Employee[] = [
  { id: 'e1', name: 'Budi', position: 'Welder', location: 'Workshop 1' },
  { id: 'e2', name: 'Andi', position: 'Fitter', location: 'Workshop 1' },
  { id: 'e3', name: 'Siti', position: 'Grinder', location: 'Workshop 2' },
  { id: 'e4', name: 'Joko', position: 'Welder', location: 'Workshop 2' },
  { id: 'e5', name: 'Ex Worker', position: 'Welder', location: 'Workshop 1', isExEmployee: true },
];

const sampleProjects: Project[] = [
  {
    id: 'p1',
    name: 'Austin Tray 930E',
    client: 'WO-1001',
    status: 'active',
    category: 'tray',
    location: 'workshop1',
    created: '2026-05-10',
    start: '2026-05-12',
    due: '2026-06-10', // Overdue by 5 days vs TODAY
    budgetHours: 100,
    assemblies: [
      {
        id: 'a1',
        name: 'Floor Assembly',
        tasks: [
          { id: 't1', name: 'Fit-Up', pct: 100, done: true, difficulty: 1 },
          { id: 't2', name: 'Full Weld', pct: 50, done: false, difficulty: 1, finishDate: '2026-06-12' },
        ],
      },
    ],
    materialProcessing: [
      {
        id: 'mp1',
        projectId: 'p1',
        projectName: 'Austin Tray 930E',
        workOrder: 'WO-1001',
        materialName: 'Bisalloy 400 Plate 12mm',
        qty: 8,
        unit: 'pcs',
        activeStages: ['nesting', 'cnc', 'bending'],
        stages: {
          nesting: { status: 'done', pct: 100 },
          cnc: { status: 'in-progress', pct: 40 },
          bending: { status: 'pending', pct: 0 },
        },
        overallPct: 47,
        createdAt: '2026-06-01',
        updatedAt: '2026-06-03', // > 7 days before 2026-06-15 -> stalled!
        createdBy: 'Admin',
        isCompleted: false,
      },
    ],
  },
  {
    id: 'p2',
    name: 'Chute Hopper Unit',
    client: 'WO-1002',
    status: 'active',
    category: 'nontray',
    location: 'workshop2',
    created: '2026-06-01',
    start: '2026-06-01',
    due: '2026-06-20', // Due in 5 days -> dueSoon
    budgetHours: 80,
    assemblies: [
      {
        id: 'a2',
        name: 'Side Liner',
        tasks: [{ id: 't3', name: 'Bevel', pct: 80, done: false, difficulty: 1 }],
      },
    ],
    materialProcessing: [
      {
        id: 'mp2',
        projectId: 'p2',
        projectName: 'Chute Hopper Unit',
        workOrder: 'WO-1002',
        materialName: 'Hardox Liner',
        qty: 4,
        unit: 'pcs',
        activeStages: ['cnc', 'bending'],
        stages: {
          cnc: { status: 'pending', pct: 0 },
          bending: { status: 'pending', pct: 0 },
        },
        overallPct: 0,
        createdAt: '2026-06-14',
        updatedAt: '2026-06-14',
        createdBy: 'Admin',
        isCompleted: false,
      },
    ],
  },
  {
    id: 'p_arch',
    name: 'Archived Job',
    client: 'WO-0000',
    status: 'active',
    category: 'tray',
    location: 'workshop1',
    created: '2026-01-01',
    isArchived: true,
    assemblies: [],
  },
];

const sampleTimesheets: TimesheetEntry[] = [
  // Multi-WO split for e1 today: 6h on WO-1001 + 4h on WO-1002 = 10h (8h reg + 2h OT) -> counts as 1 worker!
  {
    id: 'ts1',
    date: TODAY,
    empId: 'e1',
    empName: 'Budi',
    position: 'Welder',
    workOrder: 'WO-1001',
    category: 'Full Weld (Root–Cap)',
    totalHours: 6,
    status: 'present',
  },
  {
    id: 'ts2',
    date: TODAY,
    empId: 'e1',
    empName: 'Budi',
    position: 'Welder',
    workOrder: 'WO-1002',
    category: 'Repair / Rework',
    totalHours: 4,
    status: 'present',
  },
  {
    id: 'ts3',
    date: TODAY,
    empId: 'e2',
    empName: 'Andi',
    position: 'Fitter',
    workOrder: '',
    category: 'Fit-Up',
    totalHours: 0,
    status: 'absent',
  },
  {
    id: 'ts4',
    date: '2026-06-10',
    empId: 'e4',
    empName: 'Joko',
    position: 'Welder',
    workOrder: 'WO-1001',
    category: 'Full Weld (Root–Cap)',
    totalHours: 10,
    status: 'present',
  },
];

const sampleMaterials: MaterialItem[] = [
  {
    id: 'm1',
    name: 'Flux Wire 1.2mm',
    category: 'Wire',
    unit: 'roll',
    currentStock: 0,
    minStock: 5,
    location: 'Workshop 1',
    createdAt: '2026-01-01',
    updatedAt: '2026-06-01',
  },
  {
    id: 'm2',
    name: 'Grinding Disc 4"',
    category: 'Welding Consumable',
    unit: 'pcs',
    currentStock: 8,
    minStock: 20,
    location: 'Workshop 2',
    createdAt: '2026-01-01',
    updatedAt: '2026-06-01',
  },
];

const sampleMrs: MaterialRequest[] = [
  {
    id: 'mr1',
    mrNo: 'MR-001',
    projectId: 'p1',
    projectName: 'Austin Tray 930E',
    urgency: 'Urgent',
    status: 'Submitted',
    items: [],
    requestedBy: 'Budi',
    requestedById: 'u1',
    requestedDate: TODAY,
  },
];

const sampleProblems: ProblemReport[] = [
  {
    id: 'pr1',
    projectId: 'p1',
    projectName: 'Austin Tray 930E',
    category: 'Drawing Issue',
    description: 'Missing bevel dimension on floor seam',
    assignedPosition: 'Coordinator',
    reportedBy: 'Andi',
    date: TODAY,
    status: 'Open',
  },
];

const sampleInspections: InspectionRequest[] = [
  {
    id: 'ir1',
    rfiNo: 'RFI-099',
    projectId: 'p1',
    projectName: 'Austin Tray 930E',
    inspectionType: 'Welding Visual',
    status: 'Rejected / Punchlist',
    requestedBy: 'Budi',
    requestedById: 'u1',
    requestedDate: '2026-06-14',
    targetDate: TODAY,
  },
  {
    id: 'ir2',
    rfiNo: 'RFI-100',
    projectId: 'p2',
    projectName: 'Chute Hopper Unit',
    inspectionType: 'Fit-up',
    status: 'Requested',
    requestedBy: 'Andi',
    requestedById: 'u1',
    requestedDate: TODAY,
    targetDate: TODAY,
  },
];

describe('buildWorkshopPulseData', () => {
  it('deduplicates multi-WO split timesheets and computes trade, rework, pipeline, and action queue for all workshops', () => {
    const pulse = buildWorkshopPulseData({
      projects: sampleProjects,
      timesheets: sampleTimesheets,
      employees: sampleEmployees,
      materials: sampleMaterials,
      materialRequests: sampleMrs,
      problemReports: sampleProblems,
      inspections: sampleInspections,
      todayStr: TODAY,
      currentMonthStr: MONTH,
      locationFilter: 'all',
    });

    // Crew today: e1 split across 2 WOs = 1 active worker (10h total -> 8h reg, 2h OT); e2 absent; e3 & e4 unlogged; e5 excluded (ex-employee)
    expect(pulse.crew.rosterCount).toBe(4);
    expect(pulse.crew.activeCrewCount).toBe(1);
    expect(pulse.crew.absentCount).toBe(1);
    expect(pulse.crew.unloggedCount).toBe(2);
    expect(pulse.crew.todayTotalHours).toBe(10);
    expect(pulse.crew.todayRegularHours).toBe(8);
    expect(pulse.crew.todayOvertimeHours).toBe(2);

    const welderStat = pulse.crew.tradeBreakdown.find((t) => t.trade === 'Welder');
    expect(welderStat).toEqual({
      trade: 'Welder',
      activeToday: 1,
      rosterTotal: 2,
      todayHours: 10,
    });

    // Rework share this month: 4h rework out of (6 + 4 + 10 = 20h) = 20%
    expect(pulse.rework.monthTotalHours).toBe(20);
    expect(pulse.rework.monthReworkHours).toBe(4);
    expect(pulse.rework.reworkSharePct).toBe(20);
    expect(pulse.rework.todayReworkHours).toBe(4);

    // Work Orders: excludes archived project, preserves cross-month p1, sorts p1 highest risk
    expect(pulse.workOrders.activeCount).toBe(2);
    expect(pulse.workOrders.overdueCount).toBe(1);
    expect(pulse.workOrders.dueSoonCount).toBe(1);
    expect(pulse.workOrders.rows[0].woCode).toBe('WO-1001');
    expect(pulse.workOrders.rows[0].usedHours).toBe(16); // ts1 (6h) + ts4 (10h)
    expect(pulse.workOrders.rows[1].woCode).toBe('WO-1002');
    expect(pulse.workOrders.rows[1].usedHours).toBe(4); // ts2 (4h)

    // Pipeline bottlenecks: mp1 stalled at cnc (in-progress, > 7d), mp2 queued at cnc (pending)
    expect(pulse.pipeline.totalActiveBatches).toBe(2);
    expect(pulse.pipeline.inProgressBatches).toBe(1);
    expect(pulse.pipeline.stalledOver7dCount).toBe(1);
    const cncStage = pulse.pipeline.stages.find((s) => s.key === 'cnc');
    expect(cncStage?.activeQueueCount).toBe(2);
    expect(cncStage?.inProgressCount).toBe(1);
    expect(cncStage?.pendingCount).toBe(1);
    expect(cncStage?.stalledCount).toBe(1);

    // Quality & Supply + unified prioritized action queue
    expect(pulse.qualityAndSupply.outOfStockItems).toHaveLength(1);
    expect(pulse.qualityAndSupply.lowStockItems).toHaveLength(1);
    expect(pulse.qualityAndSupply.punchlistInspections).toHaveLength(1);
    expect(pulse.qualityAndSupply.pendingInspectionsCount).toBe(1);
    expect(pulse.qualityAndSupply.pendingMrCount).toBe(1);
    expect(pulse.actionQueue[0].severity).toBe('critical');

    // 7-day trend and live status alerts
    expect(pulse.dailyTrend7d).toHaveLength(7);
    expect(pulse.dailyTrend7d[6]).toMatchObject({
      date: TODAY,
      regularHours: 8,
      overtimeHours: 2,
      reworkHours: 4,
      totalHours: 10,
      activeCrew: 1,
      isToday: true,
    });
    expect(pulse.dailyTrend7d[1]).toMatchObject({
      date: '2026-06-10',
      regularHours: 8,
      overtimeHours: 2,
      activeCrew: 1,
    });
    expect(pulse.statusAlerts.some((a) => a.id === 'alert_oos' && a.severity === 'critical')).toBe(true);
    expect(pulse.statusAlerts.some((a) => a.id === 'alert_overdue_wo' && a.severity === 'critical')).toBe(true);
    expect(pulse.statusAlerts.some((a) => a.id === 'alert_rework_high' && a.severity === 'warning')).toBe(true);
  });

  it('normalizes location names across Projects (workshop1) and Employees (Workshop 1)', () => {
    const pulseWs1 = buildWorkshopPulseData({
      projects: sampleProjects,
      timesheets: sampleTimesheets,
      employees: sampleEmployees,
      materials: sampleMaterials,
      materialRequests: sampleMrs,
      problemReports: sampleProblems,
      inspections: sampleInspections,
      todayStr: TODAY,
      currentMonthStr: MONTH,
      locationFilter: 'workshop1',
    });

    expect(pulseWs1.crew.rosterCount).toBe(2); // Budi + Andi
    expect(pulseWs1.workOrders.activeCount).toBe(1); // Only p1
    expect(pulseWs1.qualityAndSupply.outOfStockItems).toHaveLength(1); // m1 in Workshop 1
    expect(pulseWs1.qualityAndSupply.lowStockItems).toHaveLength(0); // m2 is Workshop 2
  });

  it('supports custom orgSettings processingStages order', () => {
    const customOrg: Partial<OrgSettings> = {
      processingStages: [
        { key: 'design', label: 'CAD Design', color: 'var(--blue)', order: 1 },
        { key: 'cnc', label: 'Laser Cut', color: 'var(--accent)', order: 2 },
      ],
    };

    const pulse = buildWorkshopPulseData({
      projects: sampleProjects,
      timesheets: sampleTimesheets,
      employees: sampleEmployees,
      materials: [],
      materialRequests: [],
      problemReports: [],
      inspections: [],
      orgSettings: customOrg as OrgSettings,
      todayStr: TODAY,
      currentMonthStr: MONTH,
    });

    expect(pulse.pipeline.stages[0].label).toBe('CAD Design');
    expect(pulse.pipeline.stages[1].label).toBe('Laser Cut');
  });
});
