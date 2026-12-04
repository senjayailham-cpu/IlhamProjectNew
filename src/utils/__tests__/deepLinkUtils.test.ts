import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeShortageDeficit,
  findMatchingBomTemplateForDeepLink,
  findMatchingDrawingForDeepLink,
  findMatchingMaterialForDeepLink,
  getMappedRootTab,
} from '../deepLinkUtils';
import { useUIStore } from '../../store/useUIStore';
import { BomTemplate, DrawingRevision, MaterialItem, Project } from '../../types';

describe('deepLinkUtils', () => {
  it('maps DeepLinkTarget sub-tabs to root App tabs accurately', () => {
    expect(getMappedRootTab({ tab: 'drawings', drawingNumber: 'DWG-01' })).toBe('drawings');
    expect(getMappedRootTab({ tab: 'materials', subTab: 'consumable' })).toBe('materials');
    expect(getMappedRootTab({ tab: 'matprocessing', subTab: 'stages' })).toBe('matprocessing');
    expect(getMappedRootTab({ tab: 'matprocessing', subTab: 'kiosk' })).toBe('matkiosk');
    expect(getMappedRootTab({ tab: 'matprocessing', subTab: 'variance' })).toBe('matvariance');
    expect(getMappedRootTab({ tab: 'inspections', openNewRfi: true })).toBe('inspections');
    expect(getMappedRootTab({ tab: 'projects', searchQuery: 'GA-101' })).toBe('projects');
    expect(getMappedRootTab({ tab: 'bom', gaNumber: 'GA-101' })).toBe('bom');
  });

  it('prefers project-scoped active drawing and falls back to shared drawing cleanly', () => {
    const drawings: DrawingRevision[] = [
      {
        id: 'd1',
        drawingNumber: 'DWG-100',
        title: 'Floor Plate',
        revision: 'A',
        discipline: 'structural',
        status: 'superseded',
        projectId: 'p1',
        uploadedAt: '2026-01-01T00:00:00Z',
        uploadedBy: 'u1',
        uploadedByName: 'Engineer',
      },
      {
        id: 'd2',
        drawingNumber: 'DWG-100',
        title: 'Floor Plate',
        revision: 'B',
        discipline: 'structural',
        status: 'active',
        projectId: 'p1',
        uploadedAt: '2026-02-01T00:00:00Z',
        uploadedBy: 'u1',
        uploadedByName: 'Engineer',
      },
      {
        id: 'd3',
        drawingNumber: 'STD-200',
        title: 'Standard Hinge',
        revision: 'A',
        discipline: 'mechanical',
        status: 'active',
        uploadedAt: '2026-02-10T00:00:00Z',
        uploadedBy: 'u1',
        uploadedByName: 'Engineer',
      },
    ];

    const projectMatch = findMatchingDrawingForDeepLink(drawings, 'dwg-100', 'p1');
    expect(projectMatch.drawing?.id).toBe('d2');
    expect(projectMatch.shouldFilterByProject).toBe(true);

    // Cross-project shared standard drawing should NOT lock projectFilter to 'p1'
    const sharedMatch = findMatchingDrawingForDeepLink(drawings, 'STD-200', 'p1');
    expect(sharedMatch.drawing?.id).toBe('d3');
    expect(sharedMatch.shouldFilterByProject).toBe(false);
  });

  it('matches warehouse materials by ID, partNumber, exact name, or substring', () => {
    const materials: MaterialItem[] = [
      {
        id: 'm1',
        name: 'Hardox 450 12mm Plate',
        partNumber: 'HX-450-12',
        category: 'Other',
        unit: 'kg',
        currentStock: 500,
        minStock: 1000,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'm2',
        name: 'Mild Steel SS400 8mm',
        partNumber: 'MS-SS400-8',
        category: 'Other',
        unit: 'pcs',
        currentStock: 10,
        minStock: 5,
        createdAt: '',
        updatedAt: '',
      },
    ];

    expect(findMatchingMaterialForDeepLink(materials, { materialId: 'm2' })?.id).toBe('m2');
    expect(findMatchingMaterialForDeepLink(materials, { partNumber: 'hx-450-12' })?.id).toBe('m1');
    expect(findMatchingMaterialForDeepLink(materials, { materialName: 'Mild Steel' })?.id).toBe('m2');
    expect(findMatchingMaterialForDeepLink(materials, { materialName: 'Nonexistent' })).toBeNull();
  });

  it('matches BOM templates by templateId, GA number, or project truck model', () => {
    const templates: BomTemplate[] = [
      {
        id: 'b1',
        name: 'Ultima 180T Draft',
        model: 'Ultima',
        truckModel: 'CAT 789',
        version: 'v1',
        status: 'draft',
        gaNumber: 'GA-789',
        items: [],
        totalEstWeight: 0,
        createdBy: 'u1',
        createdByName: 'Engineer',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'b2',
        name: 'Ultima 180T Rev B',
        model: 'Ultima',
        truckModel: 'CAT 789',
        version: 'v2',
        status: 'active',
        gaNumber: 'GA-789',
        items: [],
        totalEstWeight: 0,
        createdBy: 'u1',
        createdByName: 'Engineer',
        createdAt: '',
        updatedAt: '',
      },
    ];

    expect(findMatchingBomTemplateForDeepLink(templates, { templateId: 'b1' })?.id).toBe('b1');
    expect(findMatchingBomTemplateForDeepLink(templates, { gaNumber: 'ga-789' })?.id).toBe('b2');
    const proj = { id: 'p1', name: 'CAT 789 Dump Body', client: 'WO-1' } as Project;
    expect(findMatchingBomTemplateForDeepLink(templates, { project: proj })?.id).toBe('b1');
  });

  it('computes shortage deficit with ceiling rounding and minimum 1', () => {
    expect(computeShortageDeficit(125.2, 100)).toBe(26);
    expect(computeShortageDeficit(100, 150)).toBe(1);
    expect(computeShortageDeficit(0, 0)).toBe(1);
  });
});

describe('useUIStore deep linking actions', () => {
  beforeEach(() => {
    useUIStore.setState({
      activeTab: 'dash',
      pendingDeepLink: null,
      isSpotlightOpen: true,
      spotlightProjectId: 'p-old',
      isQrPanelOpen: true,
      qrProjectId: 'p-old',
      projectSearchQuery: '',
    });
  });

  it('navigates contextually and dismisses lingering overlays cleanly', () => {
    useUIStore.getState().navigateDeepLink({
      tab: 'inspections',
      projectId: 'p1',
      assemblyId: 'a1',
      openNewRfi: true,
    });

    const state = useUIStore.getState();
    expect(state.activeTab).toBe('inspections');
    expect(state.pendingDeepLink).toEqual({
      tab: 'inspections',
      projectId: 'p1',
      assemblyId: 'a1',
      openNewRfi: true,
    });
    expect(state.isSpotlightOpen).toBe(false);
    expect(state.spotlightProjectId).toBeNull();
    expect(state.isQrPanelOpen).toBe(false);

    useUIStore.getState().clearDeepLink();
    expect(useUIStore.getState().pendingDeepLink).toBeNull();
  });

  it('updates projectSearchQuery and opens target Spotlight when navigating to projects', () => {
    useUIStore.getState().navigateDeepLink({
      tab: 'projects',
      searchQuery: 'GA-555',
      openSpotlightProjectId: 'p-555',
    });

    const state = useUIStore.getState();
    expect(state.activeTab).toBe('projects');
    expect(state.projectSearchQuery).toBe('GA-555');
    expect(state.isSpotlightOpen).toBe(true);
    expect(state.spotlightProjectId).toBe('p-555');
  });
});
