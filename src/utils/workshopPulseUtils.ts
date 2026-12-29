import {
  Employee,
  InspectionRequest,
  MaterialItem,
  MaterialProcessing,
  MaterialRequest,
  OrgSettings,
  PROCESSING_STAGES,
  ProblemReport,
  Project,
  TimesheetEntry,
} from '../types';
import { getLocalDateStr } from './pureHelpers';
import { calcPct, calcTaskCounts } from './projectUtils';
import { calcProjectRiskScore, RiskScoreResult } from './riskScore';
import {
  detectPositionGroup,
  StandardPosition,
} from './timesheetCategories';
import {
  findProjectForTimesheet,
  matchesProjectEntry,
  summarizeDailyAttendance,
} from './timesheetHelpers';

export type WorkshopLocationFilter = 'all' | 'workshop1' | 'workshop2';

export interface WorkshopPulseInput {
  projects: Project[];
  timesheets: TimesheetEntry[];
  employees: Employee[];
  materials: MaterialItem[];
  materialRequests: MaterialRequest[];
  problemReports: ProblemReport[];
  inspections: InspectionRequest[];
  orgSettings?: OrgSettings;
  locationFilter?: WorkshopLocationFilter;
  todayStr?: string;
  currentMonthStr?: string;
}

export interface TradeCrewStat {
  trade: StandardPosition;
  activeToday: number;
  rosterTotal: number;
  todayHours: number;
}

export interface CategoryHourStat {
  category: string;
  hours: number;
  sharePct: number;
}

export interface PulseWorkOrderRow {
  project: Project;
  woCode: string;
  progressPct: number;
  tasksDone: number;
  tasksTotal: number;
  usedHours: number;
  budgetHours: number;
  hoursPct: number;
  daysDelta: number | null;
  isOverdue: boolean;
  isDueSoon: boolean;
  overdueTasksCount: number;
  openProblemsCount: number;
  openPunchlistCount: number;
  activeCrewToday: number;
  risk: RiskScoreResult;
}

export interface PipelineStageQueueStat {
  key: string;
  label: string;
  color: string;
  inProgressCount: number;
  pendingCount: number;
  activeQueueCount: number;
  doneCount: number;
  stalledCount: number;
}

export interface OverdueTaskItem {
  id: string;
  taskName: string;
  projectName: string;
  projectId: string;
  assemblyName: string;
  assigned: string;
  finishDate: string;
  progress: number;
}

export type PulseActionCategory = 'schedule' | 'materials' | 'quality';
export type PulseActionSeverity = 'critical' | 'high' | 'medium';

export interface PulseActionItem {
  id: string;
  severity: PulseActionSeverity;
  category: PulseActionCategory;
  title: string;
  meta: string;
  badgeText: string;
  actionLabel: string;
  actionType:
    | 'spotlight'
    | 'quick-order'
    | 'navigate-materials'
    | 'navigate-inspections'
    | 'navigate-shopfloor'
    | 'navigate-matprocessing';
  projectId?: string;
  materialId?: string;
  orderQty?: number;
}

export interface WorkshopPulseData {
  todayStr: string;
  currentMonthStr: string;
  locationFilter: WorkshopLocationFilter;
  crew: {
    rosterCount: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    leaveCount: number;
    activeCrewCount: number;
    unloggedCount: number;
    attendancePct: number;
    overtimeWorkersCount: number;
    todayTotalHours: number;
    todayRegularHours: number;
    todayOvertimeHours: number;
    presentRepresentativeEntries: TimesheetEntry[];
    absentRepresentativeEntries: TimesheetEntry[];
    tradeBreakdown: TradeCrewStat[];
  };
  rework: {
    monthTotalHours: number;
    monthReworkHours: number;
    reworkSharePct: number;
    todayReworkHours: number;
    topCategories: CategoryHourStat[];
  };
  workOrders: {
    activeCount: number;
    completedThisMonthCount: number;
    overdueCount: number;
    overdueTasksCount: number;
    dueSoonCount: number;
    avgProgressPct: number;
    rows: PulseWorkOrderRow[];
    overdueProjectsList: Project[];
    overdueTasksList: OverdueTaskItem[];
  };
  pipeline: {
    totalActiveBatches: number;
    inProgressBatches: number;
    completedBatches: number;
    stalledOver7dCount: number;
    overdueProcList: MaterialProcessing[];
    stages: PipelineStageQueueStat[];
  };
  qualityAndSupply: {
    pendingInspectionsCount: number;
    requestedInspectionsCount: number;
    approvedThisMonthCount: number;
    punchlistInspections: InspectionRequest[];
    openProblemReports: ProblemReport[];
    outOfStockItems: MaterialItem[];
    lowStockItems: MaterialItem[];
    criticalMaterialCount: number;
    pendingMrCount: number;
    urgentPendingMrCount: number;
  };
  actionQueue: PulseActionItem[];
  totalActiveProblems: number;
  dailyTrend7d: DailyPulseTrendPoint[];
  statusAlerts: PulseStatusAlert[];
}

export interface DailyPulseTrendPoint {
  date: string;
  label: string;
  regularHours: number;
  overtimeHours: number;
  reworkHours: number;
  totalHours: number;
  activeCrew: number;
  isToday: boolean;
}

export interface PulseStatusAlert {
  id: string;
  severity: 'critical' | 'warning';
  label: string;
  detail: string;
  actionLabel: string;
  actionType: 'modal-overdue' | 'modal-problems' | 'modal-present' | 'navigate-materials' | 'navigate-inspections' | 'navigate-matprocessing';
}

export function normalizeLocationKey(loc?: string | null): string {
  return (loc || '').trim().toLowerCase().replace(/\s+/g, '');
}

function matchesLocation(loc: string | undefined | null, filter: WorkshopLocationFilter): boolean {
  if (filter === 'all') return true;
  return normalizeLocationKey(loc) === filter;
}

function isReworkCategory(category?: string | null): boolean {
  const norm = (category || '').trim().toLowerCase();
  if (!norm) return false;
  return norm.includes('repair') || norm.includes('rework');
}

function computeDaysDelta(dueStr: string | undefined, todayStr: string): number | null {
  if (!dueStr) return null;
  const dueMs = new Date(`${dueStr.slice(0, 10)}T00:00:00`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return null;
  return Math.round((dueMs - todayMs) / 86400000);
}

function computeStalledDays(mp: MaterialProcessing, todayStr: string): number {
  const refStr = (mp.updatedAt || mp.createdAt || '').slice(0, 10);
  if (!refStr) return 0;
  const refMs = new Date(`${refStr}T00:00:00`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  if (Number.isNaN(refMs) || Number.isNaN(todayMs)) return 0;
  return Math.max(0, Math.round((todayMs - refMs) / 86400000));
}

export function buildWorkshopPulseData(input: WorkshopPulseInput): WorkshopPulseData {
  const {
    projects = [],
    timesheets = [],
    employees = [],
    materials = [],
    materialRequests = [],
    problemReports = [],
    inspections = [],
    orgSettings,
    locationFilter = 'all',
  } = input;

  const todayStr = input.todayStr || getLocalDateStr();
  const currentMonthStr = input.currentMonthStr || todayStr.slice(0, 7);

  // 1. Scope projects & employees cleanly
  const nonArchivedProjects = projects.filter((p) => !p.isArchived);
  const locationProjects = nonArchivedProjects.filter((p) => matchesLocation(p.location, locationFilter));
  const locationProjectIds = new Set(locationProjects.map((p) => p.id));

  const activeProjects = locationProjects.filter((p) => p.status !== 'completed');
  const completedThisMonthCount = locationProjects.filter(
    (p) => p.status === 'completed' && p.completedDate?.slice(0, 7) === currentMonthStr
  ).length;

  const activeEmployees = employees.filter((e) => !e.isExEmployee);
  const scopedEmployees = activeEmployees.filter((e) => matchesLocation(e.location, locationFilter));
  const scopedEmployeeIds = new Set(scopedEmployees.map((e) => e.id));
  const employeeById = new Map(activeEmployees.map((e) => [e.id, e]));

  const isTimesheetInLocation = (ts: TimesheetEntry): boolean => {
    if (locationFilter === 'all') return true;
    const matchedProj = findProjectForTimesheet(ts, nonArchivedProjects);
    if (matchedProj) {
      return matchesLocation(matchedProj.location, locationFilter);
    }
    const emp = employeeById.get(ts.empId);
    return matchesLocation(emp?.location, locationFilter);
  };

  // 2. Today's Live Manpower Pulse (1 Worker = 1 Daily Status)
  const todayTimesheets = timesheets.filter(
    (ts) => ts.date === todayStr && isTimesheetInLocation(ts)
  );
  const todayAttendance = summarizeDailyAttendance(todayTimesheets);

  const loggedScopedWorkerIds = new Set(
    todayAttendance.employeeGroups
      .filter((g) => locationFilter === 'all' || scopedEmployeeIds.has(g.empId))
      .map((g) => g.empId)
  );
  const rosterCount = scopedEmployees.length;
  const unloggedCount = Math.max(0, rosterCount - loggedScopedWorkerIds.size);
  const attendancePct =
    rosterCount > 0 ? Math.round((todayAttendance.activeCrewCount / rosterCount) * 100) : 0;

  // Trade composition breakdown
  const TRADE_ORDER: StandardPosition[] = ['Welder', 'Fitter', 'Grinder', 'Coordinator', 'Others'];
  const rosterByTrade = new Map<StandardPosition, number>();
  const activeTodayByTrade = new Map<StandardPosition, Set<string>>();
  const hoursTodayByTrade = new Map<StandardPosition, number>();

  TRADE_ORDER.forEach((t) => {
    rosterByTrade.set(t, 0);
    activeTodayByTrade.set(t, new Set());
    hoursTodayByTrade.set(t, 0);
  });

  scopedEmployees.forEach((emp) => {
    const trade = detectPositionGroup(emp.position);
    rosterByTrade.set(trade, (rosterByTrade.get(trade) || 0) + 1);
  });

  todayAttendance.employeeGroups.forEach((grp) => {
    if (grp.status !== 'present' && grp.status !== 'late') return;
    const emp = employeeById.get(grp.empId);
    const trade = detectPositionGroup(emp?.position || grp.position);
    activeTodayByTrade.get(trade)?.add(grp.empId);
    hoursTodayByTrade.set(
      trade,
      Math.round(((hoursTodayByTrade.get(trade) || 0) + grp.totalHours) * 10) / 10
    );
  });

  const tradeBreakdown: TradeCrewStat[] = TRADE_ORDER.filter((trade) => {
    if (trade === 'Welder' || trade === 'Fitter' || trade === 'Grinder') return true;
    return (rosterByTrade.get(trade) || 0) > 0 || (activeTodayByTrade.get(trade)?.size || 0) > 0;
  }).map((trade) => ({
    trade,
    activeToday: activeTodayByTrade.get(trade)?.size || 0,
    rosterTotal: rosterByTrade.get(trade) || 0,
    todayHours: hoursTodayByTrade.get(trade) || 0,
  }));

  // 3. Rework & Job Category Metrics (Current Month + Today)
  const monthTimesheets = timesheets.filter(
    (ts) =>
      Boolean(ts.date) &&
      ts.date.slice(0, 7) === currentMonthStr &&
      ts.status !== 'absent' &&
      ts.status !== 'leave' &&
      isTimesheetInLocation(ts)
  );

  let monthTotalHours = 0;
  let monthReworkHours = 0;
  let todayReworkHours = 0;
  const catHoursMap = new Map<string, number>();

  monthTimesheets.forEach((ts) => {
    const hrs = Math.max(0, Number(ts.totalHours) || 0);
    monthTotalHours += hrs;
    const cat = (ts.category || 'Others').trim() || 'Others';
    catHoursMap.set(cat, (catHoursMap.get(cat) || 0) + hrs);
    if (isReworkCategory(cat)) {
      monthReworkHours += hrs;
      if (ts.date === todayStr) todayReworkHours += hrs;
    }
  });

  if (todayTimesheets.length > 0 && todayStr.slice(0, 7) !== currentMonthStr) {
    todayTimesheets.forEach((ts) => {
      if (ts.status !== 'absent' && ts.status !== 'leave' && isReworkCategory(ts.category)) {
        todayReworkHours += Math.max(0, Number(ts.totalHours) || 0);
      }
    });
  }

  monthTotalHours = Math.round(monthTotalHours * 10) / 10;
  monthReworkHours = Math.round(monthReworkHours * 10) / 10;
  todayReworkHours = Math.round(todayReworkHours * 10) / 10;

  const reworkSharePct =
    monthTotalHours > 0 ? Math.round((monthReworkHours / monthTotalHours) * 1000) / 10 : 0;

  const topCategories: CategoryHourStat[] = Array.from(catHoursMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, hrs]) => {
      const rounded = Math.round(hrs * 10) / 10;
      return {
        category,
        hours: rounded,
        sharePct: monthTotalHours > 0 ? Math.round((rounded / monthTotalHours) * 1000) / 10 : 0,
      };
    });

  // 4. Active Work Orders, Overdue Tasks & Risk Priorities
  const overdueProjectsList: Project[] = [];
  const overdueTasksList: OverdueTaskItem[] = [];

  const isLinkedToProject = (
    itemProjectId: string | undefined,
    itemProjectName: string | undefined,
    p: Project
  ) => {
    if (itemProjectId && itemProjectId === p.id) return true;
    const target = (itemProjectName || '').trim().toLowerCase();
    if (!target) return false;
    return (
      target === (p.name || '').trim().toLowerCase() ||
      (Boolean(p.client) && target === p.client.trim().toLowerCase())
    );
  };

  const workOrderRows: PulseWorkOrderRow[] = activeProjects.map((p) => {
    const progressPct = calcPct(p);
    const { done: tasksDone, total: tasksTotal } = calcTaskCounts(p);
    const usedHours =
      Math.round(
        timesheets.reduce((sum, ts) => {
          if (ts.status === 'absent' || ts.status === 'leave') return sum;
          return matchesProjectEntry(ts, p) ? sum + (Number(ts.totalHours) || 0) : sum;
        }, 0) * 10
      ) / 10;

    const budgetHours = p.budgetHours || 0;
    const hoursPct = budgetHours > 0 ? Math.round((usedHours / budgetHours) * 100) : 0;
    const daysDelta = computeDaysDelta(p.due, todayStr);
    const isOverdue = Boolean(p.due && p.due < todayStr);
    const isDueSoon = !isOverdue && daysDelta !== null && daysDelta <= 7;

    if (isOverdue) {
      overdueProjectsList.push(p);
    }

    let projOverdueTasks = 0;
    (p.assemblies || []).forEach((asm) => {
      (asm.tasks || []).forEach((t) => {
        if (!t.done && (t.pct || 0) < 100 && t.finishDate && t.finishDate < todayStr) {
          projOverdueTasks++;
          overdueTasksList.push({
            id: t.id,
            taskName: t.name,
            projectName: p.name,
            projectId: p.id,
            assemblyName: asm.name,
            assigned: t.assigned || 'Unassigned',
            finishDate: t.finishDate,
            progress: t.pct,
          });
        }
      });
    });

    const openProblemsCount = problemReports.filter(
      (pr) => pr.status === 'Open' && isLinkedToProject(pr.projectId, pr.projectName, p)
    ).length;

    const openPunchlistCount = inspections.filter(
      (ins) =>
        ins.status === 'Rejected / Punchlist' &&
        isLinkedToProject(ins.projectId, ins.projectName, p)
    ).length;

    const activeCrewToday = new Set(
      todayTimesheets
        .filter(
          (ts) =>
            (ts.status === 'present' || ts.status === 'late') && matchesProjectEntry(ts, p)
        )
        .map((ts) => ts.empId)
    ).size;

    const risk = calcProjectRiskScore(p, {
      timesheets,
      inspections,
      problemReports,
      today: todayStr,
    });

    return {
      project: p,
      woCode: (p.client || p.gaNumber || p.name).trim(),
      progressPct,
      tasksDone,
      tasksTotal,
      usedHours,
      budgetHours,
      hoursPct,
      daysDelta,
      isOverdue,
      isDueSoon,
      overdueTasksCount: projOverdueTasks,
      openProblemsCount,
      openPunchlistCount,
      activeCrewToday,
      risk,
    };
  });

  // Sort priority WOs: higher risk first, then overdue/closer due date
  workOrderRows.sort((a, b) => {
    if (b.risk.score !== a.risk.score) return b.risk.score - a.risk.score;
    const aDue = a.daysDelta ?? 9999;
    const bDue = b.daysDelta ?? 9999;
    if (aDue !== bDue) return aDue - bDue;
    return a.woCode.localeCompare(b.woCode);
  });

  const dueSoonCount = workOrderRows.filter((r) => r.isDueSoon).length;
  const avgProgressPct =
    workOrderRows.length > 0
      ? Math.round(
          workOrderRows.reduce((sum, r) => sum + r.progressPct, 0) / workOrderRows.length
        )
      : 0;

  // 5. Material Processing Pipeline Bottlenecks
  const configuredStages =
    orgSettings?.processingStages && orgSettings.processingStages.length > 0
      ? [...orgSettings.processingStages].sort((a, b) => a.order - b.order)
      : Object.entries(PROCESSING_STAGES)
          .sort((a, b) => a[1].order - b[1].order)
          .map(([key, cfg]) => ({
            key,
            label: cfg.label,
            color: cfg.color,
            order: cfg.order,
          }));

  const stageMap = new Map<string, PipelineStageQueueStat>();
  configuredStages.forEach((st) => {
    stageMap.set(st.key, {
      key: st.key,
      label: st.label,
      color: st.color,
      inProgressCount: 0,
      pendingCount: 0,
      activeQueueCount: 0,
      doneCount: 0,
      stalledCount: 0,
    });
  });

  const ensureStageStat = (stageKey: string): PipelineStageQueueStat => {
    const existing = stageMap.get(stageKey);
    if (existing) return existing;
    const fallback = PROCESSING_STAGES[stageKey];
    const created: PipelineStageQueueStat = {
      key: stageKey,
      label: fallback?.label || stageKey.charAt(0).toUpperCase() + stageKey.slice(1),
      color: fallback?.color || 'var(--muted)',
      inProgressCount: 0,
      pendingCount: 0,
      activeQueueCount: 0,
      doneCount: 0,
      stalledCount: 0,
    };
    stageMap.set(stageKey, created);
    return created;
  };

  const allActiveProjectProcs = activeProjects.flatMap((p) => p.materialProcessing || []);
  const overdueProcList: MaterialProcessing[] = [];
  let inProgressBatches = 0;
  let completedBatches = 0;

  allActiveProjectProcs.forEach((mp) => {
    const activeKeys = mp.activeStages || [];
    if (mp.isCompleted) {
      completedBatches++;
    } else {
      const hasInProg = activeKeys.some((k) => mp.stages?.[k]?.status === 'in-progress');
      if (hasInProg) inProgressBatches++;

      const stalledDays = computeStalledDays(mp, todayStr);
      const isStalled = hasInProg && stalledDays > 7;
      if (isStalled) {
        overdueProcList.push(mp);
      }

      // Find current bottleneck stage: first in-progress stage, else first pending stage
      const bottleneckKey =
        activeKeys.find((k) => mp.stages?.[k]?.status === 'in-progress') ||
        activeKeys.find((k) => {
          const st = mp.stages?.[k]?.status || 'pending';
          return st === 'pending';
        });

      if (bottleneckKey) {
        const stat = ensureStageStat(bottleneckKey);
        const stStatus = mp.stages?.[bottleneckKey]?.status || 'pending';
        stat.activeQueueCount++;
        if (stStatus === 'in-progress') stat.inProgressCount++;
        else stat.pendingCount++;
        if (isStalled) stat.stalledCount++;
      }
    }

    activeKeys.forEach((k) => {
      if (mp.stages?.[k]?.status === 'done') {
        ensureStageStat(k).doneCount++;
      }
    });
  });

  // 6. QC & Material Supply Blockers
  const isEntityInLocation = (projectId?: string, projectName?: string): boolean => {
    if (locationFilter === 'all') return true;
    if (projectId && locationProjectIds.has(projectId)) return true;
    if (projectName) {
      const matched = nonArchivedProjects.find(
        (p) =>
          p.name.trim().toLowerCase() === projectName.trim().toLowerCase() ||
          (p.client && p.client.trim().toLowerCase() === projectName.trim().toLowerCase())
      );
      if (matched) return matchesLocation(matched.location, locationFilter);
    }
    return !projectId && !projectName;
  };

  const scopedInspections = inspections.filter((ins) =>
    isEntityInLocation(ins.projectId, ins.projectName)
  );
  const pendingInspectionsCount = scopedInspections.filter((ir) =>
    ['Draft', 'Requested'].includes(ir.status)
  ).length;
  const requestedInspectionsCount = scopedInspections.filter(
    (ir) => ir.status === 'Requested'
  ).length;
  const approvedThisMonthCount = scopedInspections.filter(
    (ir) => ir.status === 'Approved' && ir.inspectedDate?.slice(0, 7) === currentMonthStr
  ).length;
  const punchlistInspections = scopedInspections.filter(
    (ins) => ins.status === 'Rejected / Punchlist'
  );

  const openProblemReports = problemReports.filter(
    (pr) => pr.status === 'Open' && isEntityInLocation(pr.projectId, pr.projectName)
  );

  const scopedMaterials = materials.filter((m) =>
    !m.location || locationFilter === 'all' ? true : matchesLocation(m.location, locationFilter)
  );
  const outOfStockItems = scopedMaterials.filter((m) => m.currentStock === 0);
  const lowStockItems = scopedMaterials.filter(
    (m) => m.currentStock > 0 && m.currentStock < m.minStock
  );

  const pendingMrs = materialRequests.filter(
    (mr) => mr.status === 'Submitted' && isEntityInLocation(mr.projectId, mr.projectName)
  );
  const urgentPendingMrCount = pendingMrs.filter(
    (mr) => mr.urgency === 'Critical' || mr.urgency === 'Urgent'
  ).length;

  // 7. Build Actionable Attention Queue (prioritized)
  const actionQueue: PulseActionItem[] = [];

  outOfStockItems.forEach((m) => {
    actionQueue.push({
      id: `oos_${m.id}`,
      severity: 'critical',
      category: 'materials',
      title: `${m.name} — Out of Stock`,
      meta: `${m.category} · Min ${m.minStock} ${m.unit}`,
      badgeText: '0 Stock',
      actionLabel: 'Order',
      actionType: 'quick-order',
      materialId: m.id,
      orderQty: Math.max(1, m.minStock > 0 ? m.minStock * 2 : 5),
    });
  });

  overdueProjectsList.forEach((p) => {
    const daysOverdue = Math.abs(computeDaysDelta(p.due, todayStr) ?? 0);
    const pct = calcPct(p);
    actionQueue.push({
      id: `od_${p.id}`,
      severity: 'critical',
      category: 'schedule',
      title: `${p.client || p.gaNumber || p.name} · ${p.name}`,
      meta: `Due ${p.due} · Progress ${pct}%`,
      badgeText: `Overdue ${daysOverdue}d`,
      actionLabel: 'Inspect WO',
      actionType: 'spotlight',
      projectId: p.id,
    });
  });

  punchlistInspections.forEach((ins) => {
    actionQueue.push({
      id: `punch_${ins.id}`,
      severity: 'critical',
      category: 'quality',
      title: `${ins.rfiNo || 'RFI'} · ${ins.projectName}`,
      meta: `${ins.inspectionType}${ins.assemblyName ? ` · ${ins.assemblyName}` : ''}`,
      badgeText: 'Punchlist',
      actionLabel: 'Open QC',
      actionType: 'navigate-inspections',
      projectId: ins.projectId,
    });
  });

  openProblemReports.forEach((pr) => {
    actionQueue.push({
      id: `pr_${pr.id}`,
      severity: 'high',
      category: 'quality',
      title: pr.description,
      meta: `${pr.projectName || 'General'} · ${pr.category} · PIC: ${pr.assignedPosition}`,
      badgeText: 'Open Issue',
      actionLabel: 'Shop Floor',
      actionType: 'navigate-shopfloor',
      projectId: pr.projectId,
    });
  });

  pendingMrs.forEach((mr) => {
    const isUrgent = mr.urgency === 'Critical' || mr.urgency === 'Urgent';
    actionQueue.push({
      id: `mr_${mr.id}`,
      severity: isUrgent ? 'high' : 'medium',
      category: 'materials',
      title: `${mr.mrNo} · ${mr.projectName}`,
      meta: `${mr.items?.length || 0} line(s) · Req by ${mr.requestedBy}`,
      badgeText: isUrgent ? mr.urgency : 'Submitted MR',
      actionLabel: 'Review MR',
      actionType: 'navigate-materials',
      projectId: mr.projectId,
    });
  });

  overdueProcList.forEach((mp) => {
    const days = computeStalledDays(mp, todayStr);
    actionQueue.push({
      id: `mp_${mp.id}`,
      severity: 'medium',
      category: 'schedule',
      title: `${mp.materialName}${mp.partNo ? ` (${mp.partNo})` : ''}`,
      meta: `${mp.workOrder} · ${mp.qty} ${mp.unit} · Stalled in processing`,
      badgeText: `Stalled ${days}d`,
      actionLabel: 'Mat. Proc',
      actionType: 'navigate-matprocessing',
      projectId: mp.projectId,
    });
  });

  lowStockItems.forEach((m) => {
    actionQueue.push({
      id: `low_${m.id}`,
      severity: 'medium',
      category: 'materials',
      title: `${m.name} — Low Stock`,
      meta: `${m.currentStock} / ${m.minStock} ${m.unit} min · ${m.category}`,
      badgeText: 'Low Stock',
      actionLabel: 'Restock',
      actionType: 'quick-order',
      materialId: m.id,
      orderQty: Math.max(1, m.minStock * 2 - m.currentStock),
    });
  });

  const severityRank: Record<PulseActionSeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
  };
  actionQueue.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const totalActiveProblems =
    outOfStockItems.length +
    lowStockItems.length +
    overdueProjectsList.length +
    overdueProcList.length +
    openProblemReports.length +
    punchlistInspections.length;

  // 8. 7-Day Daily Hours & Active Crew Trend (ending todayStr, location-scoped)
  const todayBaseDate = new Date(`${todayStr.slice(0, 10)}T00:00:00`);
  const dailyTrend7d: DailyPulseTrendPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(
      todayBaseDate.getFullYear(),
      todayBaseDate.getMonth(),
      todayBaseDate.getDate() - offset
    );
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${day}`;
    const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });

    const dayEntries = timesheets.filter(
      (ts) => ts.date === dateKey && isTimesheetInLocation(ts)
    );
    const daySummary = summarizeDailyAttendance(dayEntries);
    let reworkHours = 0;
    dayEntries.forEach((ts) => {
      if (ts.status !== 'absent' && ts.status !== 'leave' && isReworkCategory(ts.category)) {
        reworkHours += Math.max(0, Number(ts.totalHours) || 0);
      }
    });

    dailyTrend7d.push({
      date: dateKey,
      label,
      regularHours: Math.round(daySummary.regularHours * 10) / 10,
      overtimeHours: Math.round(daySummary.overtimeHours * 10) / 10,
      reworkHours: Math.round(reworkHours * 10) / 10,
      totalHours: Math.round(daySummary.totalHours * 10) / 10,
      activeCrew: daySummary.activeCrewCount,
      isToday: offset === 0,
    });
  }

  // 9. Prioritized Live Status Alerts for Supervisors
  const statusAlerts: PulseStatusAlert[] = [];
  if (outOfStockItems.length > 0) {
    statusAlerts.push({
      id: 'alert_oos',
      severity: 'critical',
      label: `${outOfStockItems.length} Out of Stock`,
      detail: 'Warehouse items at zero inventory',
      actionLabel: 'Review Stock',
      actionType: 'navigate-materials',
    });
  }
  if (overdueProjectsList.length > 0) {
    statusAlerts.push({
      id: 'alert_overdue_wo',
      severity: 'critical',
      label: `${overdueProjectsList.length} Overdue WO`,
      detail: `${overdueTasksList.length} overdue task${overdueTasksList.length !== 1 ? 's' : ''}`,
      actionLabel: 'View Overdue',
      actionType: 'modal-overdue',
    });
  }
  if (punchlistInspections.length > 0) {
    statusAlerts.push({
      id: 'alert_punchlist',
      severity: 'critical',
      label: `${punchlistInspections.length} QC Punchlist`,
      detail: 'Rejected RFIs awaiting rework',
      actionLabel: 'Open QC',
      actionType: 'navigate-inspections',
    });
  }
  if (overdueProcList.length > 0) {
    statusAlerts.push({
      id: 'alert_stalled_mp',
      severity: 'warning',
      label: `${overdueProcList.length} Stalled Batch`,
      detail: 'Processing inactive > 7 days',
      actionLabel: 'Inspect',
      actionType: 'navigate-matprocessing',
    });
  }
  if (reworkSharePct > 10 && monthTotalHours > 0) {
    statusAlerts.push({
      id: 'alert_rework_high',
      severity: 'warning',
      label: `${reworkSharePct}% Rework Rate`,
      detail: `${monthReworkHours}h repair/rework this month`,
      actionLabel: 'Open Issues',
      actionType: 'modal-problems',
    });
  }
  if (unloggedCount > 0 && rosterCount > 0 && attendancePct < 50) {
    statusAlerts.push({
      id: 'alert_unlogged',
      severity: 'warning',
      label: `${unloggedCount} Crew Unlogged`,
      detail: `${attendancePct}% attendance logged today`,
      actionLabel: 'Check Crew',
      actionType: 'modal-present',
    });
  }

  return {
    todayStr,
    currentMonthStr,
    locationFilter,
    crew: {
      rosterCount,
      presentCount: todayAttendance.presentCount,
      lateCount: todayAttendance.lateCount,
      absentCount: todayAttendance.absentCount,
      leaveCount: todayAttendance.leaveCount,
      activeCrewCount: todayAttendance.activeCrewCount,
      unloggedCount,
      attendancePct,
      overtimeWorkersCount: todayAttendance.overtimeWorkersCount,
      todayTotalHours: todayAttendance.totalHours,
      todayRegularHours: todayAttendance.regularHours,
      todayOvertimeHours: todayAttendance.overtimeHours,
      presentRepresentativeEntries: todayAttendance.presentRepresentativeEntries,
      absentRepresentativeEntries: todayAttendance.absentRepresentativeEntries,
      tradeBreakdown,
    },
    rework: {
      monthTotalHours,
      monthReworkHours,
      reworkSharePct,
      todayReworkHours,
      topCategories,
    },
    workOrders: {
      activeCount: activeProjects.length,
      completedThisMonthCount,
      overdueCount: overdueProjectsList.length,
      overdueTasksCount: overdueTasksList.length,
      dueSoonCount,
      avgProgressPct,
      rows: workOrderRows,
      overdueProjectsList,
      overdueTasksList,
    },
    pipeline: {
      totalActiveBatches: allActiveProjectProcs.filter((mp) => !mp.isCompleted).length,
      inProgressBatches,
      completedBatches,
      stalledOver7dCount: overdueProcList.length,
      overdueProcList,
      stages: Array.from(stageMap.values()),
    },
    qualityAndSupply: {
      pendingInspectionsCount,
      requestedInspectionsCount,
      approvedThisMonthCount,
      punchlistInspections,
      openProblemReports,
      outOfStockItems,
      lowStockItems,
      criticalMaterialCount: outOfStockItems.length + lowStockItems.length,
      pendingMrCount: pendingMrs.length,
      urgentPendingMrCount,
    },
    actionQueue,
    totalActiveProblems,
    dailyTrend7d,
    statusAlerts,
  };
}
