import { describe, it, expect } from 'vitest';
import {
  DEFAULT_DISPATCH_CHECKLIST_LABELS,
  evaluateDispatchReadiness,
  formatDispatchSummaryText,
  getNormalizedDispatchChecklist,
} from '../dispatchUtils';
import { InspectionRequest, ProblemReport, Project } from '../../types';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'Ultima Tray 793',
    client: 'WO-1001',
    customer: 'Mining Co',
    status: 'active',
    category: 'tray',
    location: 'workshop1',
    created: '2026-01-01',
    assemblies: [
      {
        id: 'a1',
        name: 'Floor Assembly',
        tasks: [
          { id: 't1', name: 'Fit-up', pct: 100, done: true },
          { id: 't2', name: 'Full weld', pct: 100, done: true },
        ],
      },
    ],
    materialProcessing: [],
    ...overrides,
  };
}

describe('dispatchUtils', () => {
  it('initializes default pre-delivery checklist items when none are saved', () => {
    const items = getNormalizedDispatchChecklist({});
    expect(items.length).toBe(DEFAULT_DISPATCH_CHECKLIST_LABELS.length);
    expect(items.every((i) => i.checked === false)).toBe(true);
    expect(items[0].id).toBe('disp_default_0');
  });

  it('marks project ready to ship when tasks complete and no blockers exist', () => {
    const project = makeProject();
    const approvedFat: InspectionRequest = {
      id: 'rfi1',
      rfiNo: 'RFI-099',
      projectId: 'p1',
      projectName: 'Ultima Tray 793',
      inspectionType: 'FAT',
      status: 'Approved',
      requestedBy: 'Lead',
      requestedById: 'u1',
      requestedDate: '2026-12-01',
      targetDate: '2026-12-05',
    };

    const result = evaluateDispatchReadiness(project, {
      inspections: [approvedFat],
      problemReports: [],
    });

    expect(result.isReadyToShip).toBe(true);
    expect(result.blockingGates).toHaveLength(0);
    expect(result.passedAutoCount).toBe(5);
    expect(result.autoPct).toBe(100);
  });

  it('blocks dispatch when tasks, processing, punchlists, or problem reports are open', () => {
    const project = makeProject({
      assemblies: [
        {
          id: 'a1',
          name: 'Floor',
          tasks: [
            { id: 't1', name: 'Fit-up', pct: 100, done: true },
            { id: 't2', name: 'Paint', pct: 40, done: false },
          ],
        },
      ],
      materialProcessing: [
        {
          id: 'mp1',
          projectId: 'p1',
          projectName: 'Ultima Tray 793',
          workOrder: 'WO-1001',
          materialName: 'Plate 10mm',
          qty: 2,
          unit: 'pcs',
          activeStages: ['cnc'],
          stages: { cnc: { status: 'in-progress', pct: 50 } },
          overallPct: 50,
          createdAt: '2026-12-01',
          updatedAt: '2026-12-02',
          createdBy: 'Admin',
          isCompleted: false,
        },
      ],
    });

    const rejectedRfi: InspectionRequest = {
      id: 'rfi2',
      rfiNo: 'RFI-102',
      projectId: 'p1',
      projectName: 'Ultima Tray 793',
      inspectionType: 'Final Inspection',
      status: 'Rejected / Punchlist',
      requestedBy: 'Lead',
      requestedById: 'u1',
      requestedDate: '2026-12-01',
      targetDate: '2026-12-02',
    };

    const openProblem: ProblemReport = {
      id: 'rep1',
      projectId: 'p1',
      projectName: 'Ultima Tray 793',
      category: 'Drawing Issue',
      description: 'Bracket mismatch',
      assignedPosition: 'Fitter',
      reportedBy: 'Lead',
      date: '2026-12-02',
      status: 'Open',
    };

    const result = evaluateDispatchReadiness(project, {
      inspections: [rejectedRfi],
      problemReports: [openProblem],
    });

    expect(result.isReadyToShip).toBe(false);
    expect(result.blockingGates.map((g) => g.id)).toEqual([
      'tasks',
      'processing',
      'punchlists',
      'final_inspection',
      'problems',
    ]);
  });

  it('treats missing Final/FAT RFI as pending advisory without blocking release', () => {
    const project = makeProject();
    const result = evaluateDispatchReadiness(project, {
      inspections: [],
      problemReports: [],
    });

    const finalGate = result.autoGates.find((g) => g.id === 'final_inspection');
    expect(finalGate?.status).toBe('pending');
    expect(finalGate?.required).toBe(false);
    expect(result.isReadyToShip).toBe(true);
  });

  it('formats a clean copy-paste dispatch summary text', () => {
    const project = makeProject({
      bay: 'A2',
      dispatchNotes: 'Load on lowboy trailer 07:00',
      dispatchChecklist: [
        { id: 'c1', label: 'Bolts packed', checked: true },
        { id: 'c2', label: 'MDR ready', checked: false },
      ],
    });
    const summary = evaluateDispatchReadiness(project, { inspections: [], problemReports: [] });
    const text = formatDispatchSummaryText(project, summary);

    expect(text).toContain('DISPATCH READINESS CHECK');
    expect(text).toContain('WO WO-1001 · Ultima Tray 793 · Mining Co · Bay A2');
    expect(text).toContain('[x] Bolts packed');
    expect(text).toContain('[ ] MDR ready');
    expect(text).toContain('Load on lowboy trailer 07:00');
  });
});
