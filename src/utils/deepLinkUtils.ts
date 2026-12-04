import { BomTemplate, DrawingRevision, MaterialItem, Project } from '../types';

export type DeepLinkTarget =
  | {
      tab: 'drawings';
      drawingNumber?: string;
      projectId?: string;
      openDetail?: boolean;
      label?: string;
    }
  | {
      tab: 'materials';
      subTab?: 'materials' | 'consumable' | 'kpi';
      materialTab?: 'stock' | 'requests' | 'logs';
      searchQuery?: string;
      stockTypeFilter?: 'all' | 'raw_material' | 'processed_part';
      onlyShortage?: boolean;
      openRequestFor?: {
        projectId?: string;
        assemblyId?: string;
        materialId?: string;
        materialName?: string;
        qty?: number;
      };
      label?: string;
    }
  | {
      tab: 'matprocessing';
      projectId?: string;
      searchQuery?: string;
      subTab?: 'stages' | 'kiosk' | 'variance';
      label?: string;
    }
  | {
      tab: 'inspections';
      projectId?: string;
      assemblyId?: string;
      openNewRfi?: boolean;
      statusFilter?: string;
      searchQuery?: string;
      label?: string;
    }
  | {
      tab: 'projects';
      searchQuery?: string;
      openSpotlightProjectId?: string;
      label?: string;
    }
  | {
      tab: 'bom';
      templateId?: string;
      gaNumber?: string;
      searchQuery?: string;
      label?: string;
    };

export function getMappedRootTab(target: DeepLinkTarget): string {
  switch (target.tab) {
    case 'materials':
      return 'materials';
    case 'matprocessing':
      return target.subTab === 'kiosk'
        ? 'matkiosk'
        : target.subTab === 'variance'
          ? 'matvariance'
          : 'matprocessing';
    default:
      return target.tab;
  }
}

export function findMatchingDrawingForDeepLink(
  drawings: DrawingRevision[],
  drawingNumber?: string,
  projectId?: string
): { drawing: DrawingRevision | null; shouldFilterByProject: boolean } {
  const safeDrawings = Array.isArray(drawings) ? drawings : [];
  const cleanNum = (drawingNumber || '').trim().toLowerCase();

  if (!cleanNum) {
    const hasProjDrawings = Boolean(projectId && safeDrawings.some((d) => d.projectId === projectId));
    return { drawing: null, shouldFilterByProject: hasProjDrawings };
  }

  const numberMatches = safeDrawings.filter((d) => {
    const dNum = (d.drawingNumber || '').trim().toLowerCase();
    return dNum === cleanNum || dNum.includes(cleanNum);
  });

  if (numberMatches.length === 0) {
    return { drawing: null, shouldFilterByProject: false };
  }

  const sortPreferred = (list: DrawingRevision[]) =>
    [...list].sort((a, b) => {
      const aExact = (a.drawingNumber || '').trim().toLowerCase() === cleanNum ? 1 : 0;
      const bExact = (b.drawingNumber || '').trim().toLowerCase() === cleanNum ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;

      const aActive = a.status === 'active' ? 1 : 0;
      const bActive = b.status === 'active' ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;

      return new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime();
    });

  if (projectId) {
    const projectScopedMatches = numberMatches.filter((d) => d.projectId === projectId);
    if (projectScopedMatches.length > 0) {
      return {
        drawing: sortPreferred(projectScopedMatches)[0],
        shouldFilterByProject: true,
      };
    }
  }

  return {
    drawing: sortPreferred(numberMatches)[0],
    shouldFilterByProject: false,
  };
}

export function findMatchingMaterialForDeepLink(
  materials: MaterialItem[],
  hint?: { materialId?: string; materialName?: string; partNumber?: string }
): MaterialItem | null {
  const safeMaterials = Array.isArray(materials) ? materials : [];
  if (!hint || safeMaterials.length === 0) return null;

  if (hint.materialId) {
    const byId = safeMaterials.find((m) => m.id === hint.materialId);
    if (byId) return byId;
  }

  const cleanPart = (hint.partNumber || '').trim().toLowerCase();
  if (cleanPart) {
    const byPart = safeMaterials.find(
      (m) => (m.partNumber || '').trim().toLowerCase() === cleanPart
    );
    if (byPart) return byPart;
  }

  const cleanName = (hint.materialName || '').trim().toLowerCase();
  if (cleanName) {
    const exactName = safeMaterials.find((m) => m.name.trim().toLowerCase() === cleanName);
    if (exactName) return exactName;

    const partial = safeMaterials.find(
      (m) =>
        m.name.trim().toLowerCase().includes(cleanName) ||
        (m.partNumber || '').trim().toLowerCase().includes(cleanName)
    );
    if (partial) return partial;
  }

  return null;
}

export function findMatchingBomTemplateForDeepLink(
  bomTemplates: BomTemplate[],
  hint: { templateId?: string; gaNumber?: string; project?: Project }
): BomTemplate | null {
  const safeTemplates = Array.isArray(bomTemplates) ? bomTemplates : [];
  if (safeTemplates.length === 0) return null;

  if (hint.templateId) {
    const byId = safeTemplates.find((t) => t.id === hint.templateId);
    if (byId) return byId;
  }

  const cleanGa = (hint.gaNumber || hint.project?.gaNumber || '').trim().toUpperCase();
  if (cleanGa) {
    const byGa = safeTemplates.filter(
      (t) => (t.gaNumber || '').trim().toUpperCase() === cleanGa
    );
    if (byGa.length > 0) {
      return byGa.find((t) => t.status === 'active') || byGa[0];
    }
  }

  if (hint.project) {
    const pText = `${hint.project.name || ''} ${hint.project.client || ''}`.toLowerCase();
    const byModel = safeTemplates.find(
      (t) =>
        (t.truckModel && pText.includes(t.truckModel.toLowerCase())) ||
        (t.name && pText.includes(t.name.toLowerCase()))
    );
    if (byModel) return byModel;
  }

  return null;
}

export function computeShortageDeficit(requiredQty: number, availableQty: number): number {
  const deficit = Math.ceil(Math.max(0, requiredQty - availableQty));
  return Math.max(1, deficit);
}
