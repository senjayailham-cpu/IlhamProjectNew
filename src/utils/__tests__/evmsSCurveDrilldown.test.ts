import { describe, it, expect } from 'vitest';
import { enrichSCurveSeries, buildSCurveDayDrilldown } from '../evmsSCurveDrilldown';
import type { EvmsSCurvePoint } from '../evmsEngine';
import type { Employee, MaterialConsumptionLog, Project, TimesheetEntry, WireLog } from '../../types';

const makeSeries = (): EvmsSCurvePoint[] => [
  {
    day: '1',
    dayNum: 1,
    dateStr: '2026-12-01',
    pv: 1_000_000,
    ev: 900_000,
    ac: 800_000,
    cv: 100_000,
    sv: -100_000,
    cpi: 1.13,
    spi: 0.9,
  },
  {
    day: '2',
    dayNum: 2,
    dateStr: '2026-12-02',
    pv: 1_500_000,
    ev: 1_450_000,
    ac: 1_300_000,
    cv: 150_000,
    sv: -50_000,
    cpi: 1.12,
    spi: 0.97,
  },
  {
    day: '3',
    dayNum: 3,
    dateStr: '2026-12-03',
    pv: 2_000_000,
    ev: null,
    ac: null,
    cv: null,
    sv: null,
    cpi: null,
    spi: null,
  },
];

describe('evmsSCurveDrilldown', () => {
  it('computes daily deltas and percentage of BAC accurately while preserving future nulls', () => {
    const enriched = enrichSCurveSeries(makeSeries(), 4_000_000);

    expect(enriched).toHaveLength(3);

    // Day 1 (index 0): deltas null so pre-month carry-over isn't misattributed as single-day spike
    expect(enriched[0].dailyPvDelta).toBeNull();
    expect(enriched[0].dailyEvDelta).toBeNull();
    expect(enriched[0].dailyAcDelta).toBeNull();
    expect(enriched[0].pvPctOfBac).toBe(25);
    expect(enriched[0].evPctOfBac).toBe(22.5);

    // Day 2: exact diffs vs Day 1
    expect(enriched[1].dailyPvDelta).toBe(500_000);
    expect(enriched[1].dailyEvDelta).toBe(550_000);
    expect(enriched[1].dailyAcDelta).toBe(500_000);
    expect(enriched[1].pvPctOfBac).toBe(37.5);
    expect(enriched[1].evPctOfBac).toBe(36.3);
    expect(enriched[1].acPctOfBac).toBe(32.5);

    // Day 3: future day preserves null EV/AC
    expect(enriched[2].dailyPvDelta).toBe(500_000);
    expect(enriched[2].dailyEvDelta).toBeNull();
    expect(enriched[2].dailyAcDelta).toBeNull();
    expect(enriched[2].evPctOfBac).toBeNull();
  });

  it('aggregates daily labor, wire, consumables, and top project contributions for a pinned day', () => {
    const enriched = enrichSCurveSeries(makeSeries(), 4_000_000);
    const projects: Project[] = [
      {
        id: 'p1',
        name: 'Hopper Frame A',
        client: 'Client Alpha',
        status: 'in_progress',
        start: '2026-12-01',
        due: '2026-12-20',
        location: 'workshop1',
        assemblies: [],
      } as unknown as Project,
      {
        id: 'p2',
        name: 'Skid Conveyor B',
        client: 'Client Beta',
        status: 'in_progress',
        start: '2026-12-01',
        due: '2026-12-25',
        location: 'workshop1',
        assemblies: [],
      } as unknown as Project,
    ];

    const employees: Employee[] = [
      { id: 'e1', name: 'Budi', position: 'Welder', hourlyRate: 50_000 } as Employee,
      { id: 'e2', name: 'Andi', position: 'Fitter', hourlyRate: 40_000 } as Employee,
    ];

    const timesheets: TimesheetEntry[] = [
      {
        id: 'ts1',
        date: '2026-12-02',
        empId: 'e1',
        empName: 'Budi',
        projectId: 'p1',
        workOrder: 'Hopper Frame A',
        regularHours: 8,
        overtimeHours: 0,
        totalHours: 8,
        status: 'present',
      },
      {
        id: 'ts2',
        date: '2026-12-02',
        empId: 'e2',
        empName: 'Andi',
        projectId: 'p2',
        workOrder: 'Skid Conveyor B',
        regularHours: 4,
        overtimeHours: 0,
        totalHours: 4,
        status: 'present',
      },
      // Different day should be ignored
      {
        id: 'ts3',
        date: '2026-12-01',
        empId: 'e1',
        empName: 'Budi',
        projectId: 'p1',
        workOrder: 'Hopper Frame A',
        regularHours: 8,
        overtimeHours: 0,
        totalHours: 8,
        status: 'present',
      },
    ];

    const wireLogs: WireLog[] = [
      {
        id: 'w1',
        date: '2026-12-02',
        projectId: 'p1',
        amountKg: 5,
        unitCost: 40_000,
        totalCost: 200_000,
      } as WireLog,
    ];

    const consumptionLogs: MaterialConsumptionLog[] = [
      {
        id: 'c1',
        date: '2026-12-02',
        projectId: 'p2',
        materialId: 'm1',
        materialName: 'Grinding Disc',
        qtyUsed: 3,
        unitCost: 15_000,
        totalCost: 45_000,
      } as MaterialConsumptionLog,
    ];

    const drill = buildSCurveDayDrilldown({
      point: enriched[1],
      projects,
      timesheets,
      wireLogs,
      consumptionLogs,
      employees,
      materials: [],
      evalDayNum: 2,
    });

    expect(drill.isFuture).toBe(false);
    expect(drill.laborHours).toBe(12);
    expect(drill.laborCost).toBe(560_000);
    expect(drill.uniqueWorkers).toBe(2);
    expect(drill.wireKg).toBe(5);
    expect(drill.wireCost).toBe(200_000);
    expect(drill.consumableQtyCount).toBe(1);
    expect(drill.consumableCost).toBe(45_000);
    expect(drill.totalDayActualCost).toBe(805_000);
    expect(drill.topProjects).toHaveLength(2);
    expect(drill.topProjects[0].projectId).toBe('p1');
    expect(drill.topProjects[0].totalDayCost).toBe(600_000);
    expect(drill.topProjects[1].projectId).toBe('p2');
    expect(drill.topProjects[1].totalDayCost).toBe(205_000);
  });

  it('flags future dates beyond evalDayNum and lists active scheduled projects', () => {
    const enriched = enrichSCurveSeries(makeSeries(), 4_000_000);
    const projects: Project[] = [
      {
        id: 'p1',
        name: 'Hopper Frame A',
        client: 'Client Alpha',
        status: 'in_progress',
        start: '2026-12-01',
        due: '2026-12-10',
        location: 'workshop1',
        assemblies: [],
      } as unknown as Project,
    ];

    const drill = buildSCurveDayDrilldown({
      point: enriched[2],
      projects,
      evalDayNum: 2,
    });

    expect(drill.isFuture).toBe(true);
    expect(drill.activeScheduledProjects).toHaveLength(1);
    expect(drill.activeScheduledProjects[0].projectName).toBe('Hopper Frame A');
  });
});
