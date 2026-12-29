import {
  DispatchChecklistItem,
  InspectionRequest,
  ProblemReport,
  Project,
} from '../types';
import { calcPct, calcTaskCounts } from './projectUtils';

export const DEFAULT_DISPATCH_CHECKLIST_LABELS: string[] = [
  'Loose bolts, pins & hardware packed',
  'Nameplate / serial & paint touch-up checked',
  'Drawing pack / MDR dossier ready',
  'Crane lifting lugs & transport chocks cleared',
];

export type DispatchGateStatus = 'pass' | 'blocked' | 'pending' | 'na';

export type DispatchGateTargetTab =
  | 'assemblies'
  | 'processing'
  | 'inspections'
  | 'problems';

export interface DispatchGateResult {
  id: 'tasks' | 'processing' | 'punchlists' | 'final_inspection' | 'problems';
  label: string;
  status: DispatchGateStatus;
  required: boolean;
  detail: string;
  targetTab: DispatchGateTargetTab;
  actionLabel: string;
}

export interface DispatchReadinessSummary {
  autoGates: DispatchGateResult[];
  passedAutoCount: number;
  totalAutoCount: number;
  blockingGates: DispatchGateResult[];
  pendingGates: DispatchGateResult[];
  manualItems: DispatchChecklistItem[];
  manualCheckedCount: number;
  manualTotalCount: number;
  isReadyToShip: boolean;
  readinessPct: number;
  autoPct: number;
}

export function getNormalizedDispatchChecklist(
  project: Pick<Project, 'dispatchChecklist'>
): DispatchChecklistItem[] {
  if (Array.isArray(project.dispatchChecklist) && project.dispatchChecklist.length > 0) {
    return project.dispatchChecklist.map((item, idx) => ({
      id: item.id || `disp_item_${idx}`,
      label: item.label || '',
      checked: Boolean(item.checked),
      ...(item.checkedBy ? { checkedBy: item.checkedBy } : {}),
      ...(item.checkedAt ? { checkedAt: item.checkedAt } : {}),
    }));
  }

  return DEFAULT_DISPATCH_CHECKLIST_LABELS.map((label, idx) => ({
    id: `disp_default_${idx}`,
    label,
    checked: false,
  }));
}

function matchesProject(
  recordProjectId: string | undefined,
  recordProjectName: string | undefined,
  project: Project
): boolean {
  if (recordProjectId && recordProjectId === project.id) return true;
  if (!recordProjectId && recordProjectName && project.name) {
    return recordProjectName.trim().toLowerCase() === project.name.trim().toLowerCase();
  }
  return false;
}

export function evaluateDispatchReadiness(
  project: Project,
  context: {
    inspections?: InspectionRequest[];
    problemReports?: ProblemReport[];
  } = {}
): DispatchReadinessSummary {
  const inspections = context.inspections || [];
  const problemReports = context.problemReports || [];

  const { total: tasksTotal, done: tasksDone } = calcTaskCounts(project);
  const pct = calcPct(project);

  // 1. Tasks completion gate
  let tasksGate: DispatchGateResult;
  if (tasksTotal === 0) {
    tasksGate = {
      id: 'tasks',
      label: 'All Work Order Tasks Complete',
      status: 'pending',
      required: true,
      detail: 'No tasks defined yet',
      targetTab: 'assemblies',
      actionLabel: 'Open Tasks',
    };
  } else if (tasksDone === tasksTotal && pct >= 100) {
    tasksGate = {
      id: 'tasks',
      label: 'All Work Order Tasks Complete',
      status: 'pass',
      required: true,
      detail: `${tasksDone}/${tasksTotal} tasks done (100%)`,
      targetTab: 'assemblies',
      actionLabel: 'View Tasks',
    };
  } else {
    const remaining = Math.max(0, tasksTotal - tasksDone);
    tasksGate = {
      id: 'tasks',
      label: 'All Work Order Tasks Complete',
      status: 'blocked',
      required: true,
      detail: `${tasksDone}/${tasksTotal} done · ${remaining} remaining (${pct}%)`,
      targetTab: 'assemblies',
      actionLabel: 'Open Tasks',
    };
  }

  // 2. Material Processing gate
  const mpItems = project.materialProcessing || [];
  let processingGate: DispatchGateResult;
  if (mpItems.length === 0) {
    processingGate = {
      id: 'processing',
      label: 'Material Processing Complete',
      status: 'na',
      required: true,
      detail: 'No processing items tracked',
      targetTab: 'processing',
      actionLabel: 'Open Processing',
    };
  } else {
    const completedMp = mpItems.filter(
      (item) => Boolean(item.isCompleted) || (item.overallPct ?? 0) >= 100
    ).length;
    const incompleteMp = mpItems.length - completedMp;
    processingGate = {
      id: 'processing',
      label: 'Material Processing Complete',
      status: incompleteMp === 0 ? 'pass' : 'blocked',
      required: true,
      detail:
        incompleteMp === 0
          ? `${completedMp}/${mpItems.length} items completed`
          : `${completedMp}/${mpItems.length} done · ${incompleteMp} incomplete`,
      targetTab: 'processing',
      actionLabel: 'Open Processing',
    };
  }

  // Project-scoped inspections
  const projectInspections = inspections.filter((rfi) =>
    matchesProject(rfi.projectId, rfi.projectName, project)
  );

  // 3. Zero open QC punchlists
  const openPunchlists = projectInspections.filter(
    (rfi) => rfi.status === 'Rejected / Punchlist'
  );
  const punchlistGate: DispatchGateResult = {
    id: 'punchlists',
    label: 'Zero Open QC Punchlists',
    status: openPunchlists.length > 0 ? 'blocked' : 'pass',
    required: true,
    detail:
      openPunchlists.length > 0
        ? `${openPunchlists.length} open punchlist${openPunchlists.length > 1 ? 's' : ''}`
        : projectInspections.length > 0
          ? `0 open across ${projectInspections.length} RFI${projectInspections.length > 1 ? 's' : ''}`
          : 'No punchlists logged',
    targetTab: 'inspections',
    actionLabel: 'Open QC',
  };

  // 4. Final Inspection / FAT sign-off (advisory unless rejected)
  const finalRfis = projectInspections.filter((rfi) => {
    const type = (rfi.inspectionType || '').toLowerCase();
    return type.includes('final') || type.includes('fat');
  });
  const approvedFinal = finalRfis.find((rfi) => rfi.status === 'Approved');
  const rejectedFinal = finalRfis.find((rfi) => rfi.status === 'Rejected / Punchlist');
  const pendingFinalCount = finalRfis.filter(
    (rfi) => rfi.status === 'Requested' || rfi.status === 'Draft'
  ).length;

  let finalGate: DispatchGateResult;
  if (rejectedFinal) {
    finalGate = {
      id: 'final_inspection',
      label: 'Final Inspection / FAT Sign-Off',
      status: 'blocked',
      required: true,
      detail: `${rejectedFinal.rfiNo || rejectedFinal.inspectionType} rejected`,
      targetTab: 'inspections',
      actionLabel: 'Open QC',
    };
  } else if (approvedFinal) {
    finalGate = {
      id: 'final_inspection',
      label: 'Final Inspection / FAT Sign-Off',
      status: 'pass',
      required: false,
      detail: `${approvedFinal.rfiNo || approvedFinal.inspectionType} approved`,
      targetTab: 'inspections',
      actionLabel: 'View QC',
    };
  } else if (pendingFinalCount > 0) {
    finalGate = {
      id: 'final_inspection',
      label: 'Final Inspection / FAT Sign-Off',
      status: 'pending',
      required: false,
      detail: `${pendingFinalCount} RFI awaiting sign-off`,
      targetTab: 'inspections',
      actionLabel: 'Open QC',
    };
  } else {
    finalGate = {
      id: 'final_inspection',
      label: 'Final Inspection / FAT Sign-Off',
      status: 'pending',
      required: false,
      detail: 'No Final / FAT RFI logged yet',
      targetTab: 'inspections',
      actionLabel: 'Request QC',
    };
  }

  // 5. Zero open field Problem Reports
  const projectProblems = problemReports.filter((rep) =>
    matchesProject(rep.projectId, rep.projectName, project)
  );
  const openProblems = projectProblems.filter((rep) => rep.status === 'Open');
  const problemsGate: DispatchGateResult = {
    id: 'problems',
    label: 'Zero Open Problem Reports',
    status: openProblems.length > 0 ? 'blocked' : 'pass',
    required: true,
    detail:
      openProblems.length > 0
        ? `${openProblems.length} open report${openProblems.length > 1 ? 's' : ''}`
        : projectProblems.length > 0
          ? `All ${projectProblems.length} report${projectProblems.length > 1 ? 's' : ''} resolved`
          : '0 open problem reports',
    targetTab: 'problems',
    actionLabel: 'Open Reports',
  };

  const autoGates: DispatchGateResult[] = [
    tasksGate,
    processingGate,
    punchlistGate,
    finalGate,
    problemsGate,
  ];

  const passedAutoCount = autoGates.filter(
    (g) => g.status === 'pass' || g.status === 'na'
  ).length;
  const totalAutoCount = autoGates.length;
  const blockingGates = autoGates.filter(
    (g) => g.status === 'blocked' || (g.required && g.status === 'pending')
  );
  const pendingGates = autoGates.filter((g) => g.status === 'pending');

  const manualItems = getNormalizedDispatchChecklist(project);
  const manualCheckedCount = manualItems.filter((item) => item.checked).length;
  const manualTotalCount = manualItems.length;

  const autoPct =
    totalAutoCount > 0 ? Math.round((passedAutoCount / totalAutoCount) * 100) : 0;
  const combinedTotal = totalAutoCount + manualTotalCount;
  const readinessPct =
    combinedTotal > 0
      ? Math.round(((passedAutoCount + manualCheckedCount) / combinedTotal) * 100)
      : 0;

  return {
    autoGates,
    passedAutoCount,
    totalAutoCount,
    blockingGates,
    pendingGates,
    manualItems,
    manualCheckedCount,
    manualTotalCount,
    isReadyToShip: blockingGates.length === 0,
    readinessPct,
    autoPct,
  };
}

export function formatDispatchSummaryText(
  project: Project,
  summary: DispatchReadinessSummary
): string {
  const statusTag = (status: DispatchGateStatus): string => {
    switch (status) {
      case 'pass':
        return '[OK]';
      case 'na':
        return '[N/A]';
      case 'blocked':
        return '[BLOCKED]';
      case 'pending':
        return '[PENDING]';
    }
  };

  const headerParts = [
    project.client ? `WO ${project.client}` : null,
    project.name,
    project.customer || null,
    project.bay ? `Bay ${project.bay}` : null,
  ].filter(Boolean);

  const lines: string[] = [
    `DISPATCH READINESS CHECK`,
    headerParts.join(' · '),
    `Status: ${summary.isReadyToShip ? 'READY TO SHIP' : `BLOCKED (${summary.blockingGates.length} gate${summary.blockingGates.length > 1 ? 's' : ''})`} · Overall ${summary.readinessPct}%`,
    '',
    'Automated Checks:',
    ...summary.autoGates.map(
      (g) => `${statusTag(g.status)} ${g.label} — ${g.detail}`
    ),
    '',
    `Pre-Delivery Checklist (${summary.manualCheckedCount}/${summary.manualTotalCount}):`,
    ...summary.manualItems.map(
      (item) => `${item.checked ? '[x]' : '[ ]'} ${item.label}`
    ),
  ];

  if (project.dispatchNotes?.trim()) {
    lines.push('', `Notes: ${project.dispatchNotes.trim()}`);
  }

  return lines.join('\n');
}
