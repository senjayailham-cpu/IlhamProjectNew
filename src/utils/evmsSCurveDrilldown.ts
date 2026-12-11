import {
  Project,
  TimesheetEntry,
  WireLog,
  MaterialConsumptionLog,
  Employee,
  MaterialItem,
} from '../types';
import {
  EvmsSCurvePoint,
  EvmsUnitMode,
} from './evmsEngine';
import {
  calculateTimesheetEntryCost,
  isTimesheetForProject,
  isWireLogForProject,
  isConsumptionLogForProject,
  getConsumableRate,
  DEFAULT_WIRE_COST_PER_KG,
} from './costEngine';

export interface EnrichedSCurvePoint extends EvmsSCurvePoint {
  dailyPvDelta: number | null;
  dailyEvDelta: number | null;
  dailyAcDelta: number | null;
  pvPctOfBac: number;
  evPctOfBac: number | null;
  acPctOfBac: number | null;
}

export interface DayProjectContribution {
  projectId: string;
  projectName: string;
  client: string;
  laborHours: number;
  laborCost: number;
  wireKg: number;
  wireCost: number;
  consumableCost: number;
  totalDayCost: number;
  entryCount: number;
}

export interface SCurveDayDrilldown {
  point: EnrichedSCurvePoint;
  isFuture: boolean;
  laborHours: number;
  laborCost: number;
  timesheetEntries: number;
  uniqueWorkers: number;
  wireKg: number;
  wireCost: number;
  consumableQtyCount: number;
  consumableCost: number;
  totalDayActualCost: number;
  topProjects: DayProjectContribution[];
  activeScheduledProjects: {
    projectId: string;
    projectName: string;
    client: string;
  }[];
}

function getRecordDateStr(raw: string | undefined): string {
  return String(raw || '').trim().slice(0, 10);
}

/**
 * Enriches EVMS S-Curve cumulative points with day-over-day increments
 * and percentage-of-BAC shares for tooltip and drill-down displays.
 */
export function enrichSCurveSeries(
  series: EvmsSCurvePoint[] = [],
  totalBac = 0
): EnrichedSCurvePoint[] {
  const safeBac = totalBac > 0 && Number.isFinite(totalBac) ? totalBac : 0;

  return series.map((pt, idx) => {
    const prev = idx > 0 ? series[idx - 1] : null;

    const dailyPvDelta = prev
      ? Math.max(0, Math.round((pt.pv - prev.pv) * 10) / 10)
      : null;

    const dailyEvDelta =
      pt.ev !== null && prev && prev.ev !== null
        ? Math.max(0, Math.round((pt.ev - prev.ev) * 10) / 10)
        : null;

    const dailyAcDelta =
      pt.ac !== null && prev && prev.ac !== null
        ? Math.max(0, Math.round((pt.ac - prev.ac) * 10) / 10)
        : null;

    const pvPctOfBac = safeBac > 0 ? Math.round((pt.pv / safeBac) * 1000) / 10 : 0;
    const evPctOfBac =
      pt.ev !== null && safeBac > 0 ? Math.round((pt.ev / safeBac) * 1000) / 10 : null;
    const acPctOfBac =
      pt.ac !== null && safeBac > 0 ? Math.round((pt.ac / safeBac) * 1000) / 10 : null;

    return {
      ...pt,
      dailyPvDelta,
      dailyEvDelta,
      dailyAcDelta,
      pvPctOfBac,
      evPctOfBac,
      acPctOfBac,
    };
  });
}

export interface BuildDayDrilldownOptions {
  point: EnrichedSCurvePoint;
  projects: Project[];
  timesheets?: TimesheetEntry[];
  wireLogs?: WireLog[];
  consumptionLogs?: MaterialConsumptionLog[];
  employees?: Employee[];
  materials?: MaterialItem[];
  evalDayNum: number;
  unitMode?: EvmsUnitMode;
}

/**
 * Computes exact daily cost drivers and project-level contributions
 * for a pinned/inspected day on the EVMS S-Curve.
 */
export function buildSCurveDayDrilldown({
  point,
  projects,
  timesheets = [],
  wireLogs = [],
  consumptionLogs = [],
  employees = [],
  materials = [],
  evalDayNum,
}: BuildDayDrilldownOptions): SCurveDayDrilldown {
  const targetDate = point.dateStr;
  const isFuture = evalDayNum === 0 || point.dayNum > evalDayNum;

  const dayTimesheets = timesheets.filter((t) => getRecordDateStr(t.date) === targetDate);
  const dayWireLogs = wireLogs.filter((w) => getRecordDateStr(w.date) === targetDate);
  const dayConsLogs = consumptionLogs.filter((c) => getRecordDateStr(c.date) === targetDate);

  let laborHours = 0;
  let laborCost = 0;
  let timesheetEntries = 0;
  const workerKeys = new Set<string>();

  let wireKg = 0;
  let wireCost = 0;

  let consumableQtyCount = 0;
  let consumableCost = 0;

  const contribList: DayProjectContribution[] = [];

  for (const proj of projects) {
    const pTs = dayTimesheets.filter((t) => isTimesheetForProject(t, proj));
    const pWire = dayWireLogs.filter((w) => isWireLogForProject(w, proj));
    const pCons = dayConsLogs.filter((c) => isConsumptionLogForProject(c, proj));

    let pLaborHours = 0;
    let pLaborCost = 0;
    for (const ts of pTs) {
      const hrs = ts.totalHours || 0;
      const cost = calculateTimesheetEntryCost(ts, employees).totalCost;
      pLaborHours += hrs;
      pLaborCost += cost;
      const wKey = ts.empId || ts.empName;
      if (wKey) workerKeys.add(String(wKey));
    }

    let pWireKg = 0;
    let pWireCost = 0;
    for (const wl of pWire) {
      const kg = wl.amountKg || 0;
      const rate = wl.unitCost || DEFAULT_WIRE_COST_PER_KG;
      const cost = wl.totalCost !== undefined ? wl.totalCost : kg * rate;
      pWireKg += kg;
      pWireCost += cost;
    }

    let pConsCost = 0;
    for (const cl of pCons) {
      const qty = cl.qtyUsed || 0;
      const rate = cl.unitCost || getConsumableRate(cl.materialId, cl.materialName, materials);
      const cost = cl.totalCost !== undefined ? cl.totalCost : qty * rate;
      pConsCost += cost;
      consumableQtyCount += 1;
    }

    laborHours += pLaborHours;
    laborCost += pLaborCost;
    timesheetEntries += pTs.length;
    wireKg += pWireKg;
    wireCost += pWireCost;
    consumableCost += pConsCost;

    const totalDayCost = Math.round(pLaborCost + pWireCost + pConsCost);
    const entryCount = pTs.length + pWire.length + pCons.length;

    if (entryCount > 0 || pLaborHours > 0 || totalDayCost > 0) {
      contribList.push({
        projectId: proj.id,
        projectName: proj.name,
        client: proj.client || '',
        laborHours: Math.round(pLaborHours * 10) / 10,
        laborCost: Math.round(pLaborCost),
        wireKg: Math.round(pWireKg * 10) / 10,
        wireCost: Math.round(pWireCost),
        consumableCost: Math.round(pConsCost),
        totalDayCost,
        entryCount,
      });
    }
  }

  contribList.sort((a, b) => b.totalDayCost - a.totalDayCost || b.laborHours - a.laborHours);

  const activeScheduledProjects = projects
    .filter((proj) => {
      if (proj.status === 'completed') return false;
      const start = getRecordDateStr(proj.baselineStart || proj.start);
      const finish = getRecordDateStr(proj.baselineFinish || proj.due);
      if (start && finish) {
        return targetDate >= start && targetDate <= finish;
      }
      if (start) return targetDate >= start;
      if (finish) return targetDate <= finish;
      return true;
    })
    .map((proj) => ({
      projectId: proj.id,
      projectName: proj.name,
      client: proj.client || '',
    }));

  return {
    point,
    isFuture,
    laborHours: Math.round(laborHours * 10) / 10,
    laborCost: Math.round(laborCost),
    timesheetEntries,
    uniqueWorkers: workerKeys.size,
    wireKg: Math.round(wireKg * 10) / 10,
    wireCost: Math.round(wireCost),
    consumableQtyCount,
    consumableCost: Math.round(consumableCost),
    totalDayActualCost: Math.round(laborCost + wireCost + consumableCost),
    topProjects: contribList.slice(0, 5),
    activeScheduledProjects: activeScheduledProjects.slice(0, 6),
  };
}
