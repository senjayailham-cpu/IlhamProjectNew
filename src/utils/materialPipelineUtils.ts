import {
  Assembly,
  BomItem,
  BomTemplate,
  MaterialConsumptionLog,
  MaterialItem,
  MaterialProcessing,
  MaterialUnit,
  ProcessingStage,
  ProcessingStageKey,
  Project,
} from '../types';

function localUid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function normalizePipelineUnit(unit?: string): MaterialUnit {
  const clean = (unit || 'pcs').trim().toLowerCase();
  if (
    clean === 'kg' ||
    clean === 'pcs' ||
    clean === 'roll' ||
    clean === 'liter' ||
    clean === 'meter' ||
    clean === 'box' ||
    clean === 'set'
  ) {
    return clean;
  }
  if (clean === 'm') return 'meter';
  if (clean === 'lt' || clean === 'l') return 'liter';
  return 'pcs';
}

export function deriveActiveStagesFromBomItem(item: BomItem): ProcessingStageKey[] {
  const activeStages: ProcessingStageKey[] = [];
  const prosUpper = (item.pros || '').toUpperCase();
  const catLower = (item.category || '').toLowerCase();

  if (prosUpper.includes('DXF') || catLower === 'plate' || item.lengthMm || item.widthMm) {
    activeStages.push('nesting');
  }
  if (
    prosUpper.includes('CNC') ||
    prosUpper.includes('CUT') ||
    catLower === 'plate' ||
    activeStages.includes('nesting')
  ) {
    if (!activeStages.includes('cnc')) activeStages.push('cnc');
  }
  if (prosUpper.includes('BEND') || prosUpper.includes('FORM')) {
    activeStages.push('bending');
  }
  if (
    prosUpper.includes('MACH') ||
    prosUpper.includes('MILL') ||
    prosUpper.includes('LATHE') ||
    catLower === 'structural'
  ) {
    activeStages.push('machining');
  }
  if (activeStages.length === 0) {
    activeStages.push('nesting', 'cnc');
  }
  return activeStages;
}

export function buildStagesRecord(
  activeStages: ProcessingStageKey[],
  allKeys: ProcessingStageKey[] = ['nesting', 'cnc', 'bending', 'machining']
): Partial<Record<ProcessingStageKey, ProcessingStage>> {
  const stagesRecord: Partial<Record<ProcessingStageKey, ProcessingStage>> = {};
  activeStages.forEach((stg) => {
    stagesRecord[stg] = { pct: 0, status: 'pending', operator: '', notes: '' };
  });
  allKeys.forEach((stg) => {
    if (!stagesRecord[stg]) {
      stagesRecord[stg] = { pct: 0, status: 'skipped', operator: '', notes: '' };
    }
  });
  return stagesRecord;
}

function normalizeStr(val?: string): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function tokenizeMaterial(val?: string): string[] {
  return normalizeStr(val)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

/**
 * Matches a BOM item against Warehouse Materials.
 * Prefers explicit rawMaterialId, then exact partNumber, then exact material/description,
 * and finally safe multi-token match. Prioritizes raw_material/general over processed_part.
 */
export function matchWarehouseMaterialForBomItem(
  item: BomItem,
  materials: MaterialItem[]
): MaterialItem | undefined {
  if (!materials || materials.length === 0) return undefined;

  if (item.rawMaterialId) {
    const byId = materials.find((m) => m.id === item.rawMaterialId);
    if (byId) return byId;
  }

  // Prefer warehouse raw/general stock items first, fallback to any stock item
  const sortedPool = [...materials].sort((a, b) => {
    const aScore = a.stockType === 'processed_part' ? 1 : 0;
    const bScore = b.stockType === 'processed_part' ? 1 : 0;
    return aScore - bScore;
  });

  const targetPart = normalizeStr(item.partNumber);
  if (targetPart) {
    const exactPart = sortedPool.find(
      (m) => m.partNumber && normalizeStr(m.partNumber) === targetPart
    );
    if (exactPart) return exactPart;
  }

  const targetMat = normalizeStr(item.material);
  const targetDesc = normalizeStr(item.description);

  const exactName = sortedPool.find((m) => {
    const mName = normalizeStr(m.name);
    return (targetMat && mName === targetMat) || (targetDesc && mName === targetDesc);
  });
  if (exactName) return exactName;

  // Safe token containment: require item.material (>=4 chars) and all of its tokens to exist in m.name
  if (targetMat.length >= 4) {
    const matTokens = tokenizeMaterial(targetMat);
    if (matTokens.length > 0) {
      const tokenMatch = sortedPool.find((m) => {
        if (m.stockType === 'processed_part') return false;
        const mName = normalizeStr(m.name);
        return matTokens.every((tok) => mName.includes(tok));
      });
      if (tokenMatch) return tokenMatch;
    }
  }

  return undefined;
}

export type BomStockStatusType = 'ok' | 'low' | 'out' | 'untracked';

export interface BomStockEvaluation {
  status: BomStockStatusType;
  matchedMaterial?: MaterialItem;
  requiredQty: number;
  requiredWeightKg: number;
  comparableRequired: number;
  availableStock: number;
  unitLabel: string;
  unitMismatch: boolean;
}

export function evaluateBomItemStockStatus(
  item: BomItem,
  materials: MaterialItem[],
  multiplier = 1
): BomStockEvaluation {
  const safeMult = multiplier > 0 ? multiplier : 1;
  const requiredQty = (item.quantity || 0) * safeMult;
  const baseWeight = item.totalWeight ?? (item.weightPerUnit ? item.weightPerUnit * item.quantity : 0);
  const requiredWeightKg = baseWeight * safeMult;

  const matchedMaterial = matchWarehouseMaterialForBomItem(item, materials);
  if (!matchedMaterial) {
    return {
      status: 'untracked',
      requiredQty,
      requiredWeightKg,
      comparableRequired: requiredWeightKg > 0 ? requiredWeightKg : requiredQty,
      availableStock: 0,
      unitLabel: item.unit || 'pcs',
      unitMismatch: false,
    };
  }

  const available = matchedMaterial.currentStock || 0;
  const whUnit = normalizePipelineUnit(matchedMaterial.unit);
  const bomUnit = normalizePipelineUnit(item.unit);

  let comparableRequired = requiredQty;
  let unitMismatch = false;

  if (whUnit === 'kg') {
    if (bomUnit === 'kg') {
      comparableRequired = requiredQty;
    } else if (requiredWeightKg > 0) {
      comparableRequired = requiredWeightKg;
    } else {
      comparableRequired = requiredQty;
      unitMismatch = true;
    }
  } else if (whUnit === bomUnit) {
    comparableRequired = requiredQty;
  } else {
    comparableRequired = requiredQty;
    unitMismatch = true;
  }

  let status: BomStockStatusType = 'ok';
  if (available <= 0) {
    status = 'out';
  } else if (available < comparableRequired || available <= (matchedMaterial.minStock || 0)) {
    status = 'low';
  }

  return {
    status,
    matchedMaterial,
    requiredQty,
    requiredWeightKg,
    comparableRequired,
    availableStock: available,
    unitLabel: matchedMaterial.unit,
    unitMismatch,
  };
}

export interface ActiveProcessingMetrics {
  totalItems: number;
  completedItems: number;
  inProgressItems: number;
  stockedItems: number;
  wipOnlyItems: number;
  totalActiveKg: number;
  completedKg: number;
  inProgressKg: number;
}

export function calculateActiveProcessingMetrics(
  projects: Project[],
  targetGa?: string,
  targetProjectId?: string
): ActiveProcessingMetrics {
  const normalizedGa = normalizeStr(targetGa);
  let totalItems = 0;
  let completedItems = 0;
  let inProgressItems = 0;
  let stockedItems = 0;
  let wipOnlyItems = 0;
  let totalActiveKg = 0;
  let completedKg = 0;
  let inProgressKg = 0;

  projects.forEach((p) => {
    if (targetProjectId) {
      if (p.id !== targetProjectId) return;
    } else {
      if (p.isArchived || p.status === 'completed') return;
      if (normalizedGa && normalizeStr(p.gaNumber) !== normalizedGa) return;
    }

    (p.materialProcessing || []).forEach((mp) => {
      totalItems += 1;
      const itemKg = (mp.qty || 0) * (mp.massKg || 0);
      totalActiveKg += itemKg;
      const isDone = mp.isCompleted || mp.overallPct === 100;
      if (isDone) {
        completedItems += 1;
        completedKg += itemKg;
      } else if (mp.overallPct > 0) {
        inProgressItems += 1;
        inProgressKg += itemKg;
      }
      if (mp.isStocked) {
        stockedItems += 1;
      } else if (isDone && mp.stockingMode === 'wip_only') {
        wipOnlyItems += 1;
      }
    });
  });

  return {
    totalItems,
    completedItems,
    inProgressItems,
    stockedItems,
    wipOnlyItems,
    totalActiveKg: Math.round(totalActiveKg * 10) / 10,
    completedKg: Math.round(completedKg * 10) / 10,
    inProgressKg: Math.round(inProgressKg * 10) / 10,
  };
}

export interface RawDeductionResolution {
  shouldDeduct: boolean;
  materialId?: string;
  deductQty: number;
  updatedMaterial?: MaterialItem;
  updatedMp: MaterialProcessing;
  logEntry?: MaterialConsumptionLog;
}

export function resolveRawDeductionOnProcessingStart(
  mp: MaterialProcessing,
  materials: MaterialItem[],
  project: Project | undefined,
  actorName: string
): RawDeductionResolution {
  if (!mp.rawMaterialId || mp.rawDeducted) {
    return { shouldDeduct: false, deductQty: 0, updatedMp: mp };
  }

  const hasStarted =
    mp.overallPct > 0 ||
    mp.isCompleted ||
    mp.activeStages.some((k) => {
      const s = mp.stages?.[k]?.status;
      return s === 'in-progress' || s === 'done';
    });

  if (!hasStarted) {
    return { shouldDeduct: false, deductQty: 0, updatedMp: mp };
  }

  const rawMat = materials.find((m) => m.id === mp.rawMaterialId);
  if (!rawMat) {
    return { shouldDeduct: false, deductQty: 0, updatedMp: mp };
  }

  const rawUnit = normalizePipelineUnit(rawMat.unit);
  let deductQty = mp.qty || 1;
  if (rawUnit === 'kg') {
    if (mp.massKg && mp.massKg > 0) {
      deductQty = Math.round(mp.massKg * (mp.qty || 1) * 100) / 100;
    } else if (normalizePipelineUnit(mp.unit) === 'kg') {
      deductQty = mp.qty || 1;
    }
  }
  if (deductQty <= 0) {
    return { shouldDeduct: false, deductQty: 0, updatedMp: mp };
  }

  const now = new Date().toISOString();
  const nextStock = Math.max(0, Math.round(((rawMat.currentStock || 0) - deductQty) * 100) / 100);
  const updatedMaterial: MaterialItem = {
    ...rawMat,
    currentStock: nextStock,
    updatedAt: now,
  };

  const updatedMp: MaterialProcessing = {
    ...mp,
    rawDeducted: true,
    rawDeductedQty: deductQty,
    rawMaterialName: rawMat.name,
  };

  const unitCost = rawMat.unitCost || 0;
  const logEntry: MaterialConsumptionLog = {
    id: 'mclog_' + localUid(),
    date: now.slice(0, 10),
    materialId: rawMat.id,
    materialName: rawMat.name,
    unit: rawMat.unit,
    qtyUsed: deductQty,
    unitCost: unitCost > 0 ? unitCost : undefined,
    totalCost: unitCost > 0 ? Math.round(deductQty * unitCost) : undefined,
    projectId: mp.projectId,
    projectName: project?.name || mp.projectName,
    assemblyId: mp.assemblyId,
    assemblyName: mp.assemblyName,
    issuedBy: actorName || 'Material Processing',
    category: rawMat.category,
    notes: `Auto-deducted for ${mp.materialName}${mp.partNo ? ` (${mp.partNo})` : ''}`,
  };

  return {
    shouldDeduct: true,
    materialId: rawMat.id,
    deductQty,
    updatedMaterial,
    updatedMp,
    logEntry,
  };
}

export interface StockTransitionResolution {
  updatedMp: MaterialProcessing;
  materialMutation:
    | { type: 'none' }
    | { type: 'create'; item: MaterialItem }
    | { type: 'update'; id: string; nextStock: number; updates: Partial<MaterialItem> };
}

function findScopedProcessedMaterial(
  mp: MaterialProcessing,
  materials: MaterialItem[]
): MaterialItem | undefined {
  if (mp.stockedMaterialId) {
    const direct = materials.find((m) => m.id === mp.stockedMaterialId);
    if (direct) return direct;
  }

  const bySource = materials.find((m) => m.sourceMpId === mp.id);
  if (bySource) return bySource;

  const normName = normalizeStr(mp.materialName);
  const normPart = normalizeStr(mp.partNo);

  return materials.find((m) => {
    if (m.projectId !== mp.projectId) return false;
    // Never collide with explicit raw_material inventory item unless it has no raw flag
    if (m.stockType === 'raw_material') return false;
    if (normPart && m.partNumber && normalizeStr(m.partNumber) === normPart) return true;
    return normalizeStr(m.name) === normName;
  });
}

export function resolveStockTransitionOnProcessingUpdate(
  prevMp: MaterialProcessing | undefined,
  nextMp: MaterialProcessing,
  materials: MaterialItem[],
  project?: Project
): StockTransitionResolution {
  const now = new Date().toISOString();
  const isWipOnly = nextMp.stockingMode === 'wip_only';
  const wasStocked = Boolean(prevMp?.isStocked);
  const prevStockedQty = prevMp?.stockedQty ?? prevMp?.qty ?? 0;
  const nextCompleted = Boolean(nextMp.isCompleted || nextMp.overallPct === 100);
  const nextQty = nextMp.qty || 0;

  // Rollback if switched to wip_only or reverted from completed while previously stocked
  if ((isWipOnly || !nextCompleted) && wasStocked) {
    const targetMat = prevMp ? findScopedProcessedMaterial(prevMp, materials) : undefined;
    const cleanedMp: MaterialProcessing = {
      ...nextMp,
      isStocked: false,
      stockedQty: undefined,
      stockedMaterialId: undefined,
    };

    if (targetMat && prevStockedQty > 0) {
      return {
        updatedMp: cleanedMp,
        materialMutation: {
          type: 'update',
          id: targetMat.id,
          nextStock: Math.max(0, (targetMat.currentStock || 0) - prevStockedQty),
          updates: { updatedAt: now },
        },
      };
    }

    return { updatedMp: cleanedMp, materialMutation: { type: 'none' } };
  }

  // WIP-only items never push to Warehouse stock
  if (isWipOnly) {
    return {
      updatedMp: {
        ...nextMp,
        isStocked: false,
        stockedQty: undefined,
        stockedMaterialId: undefined,
      },
      materialMutation: { type: 'none' },
    };
  }

  // Already stocked & still completed: handle qty change delta cleanly
  if (nextCompleted && wasStocked) {
    if (nextQty === prevStockedQty) {
      return { updatedMp: nextMp, materialMutation: { type: 'none' } };
    }
    const delta = nextQty - prevStockedQty;
    const targetMat = findScopedProcessedMaterial(prevMp || nextMp, materials);
    if (!targetMat) {
      return { updatedMp: nextMp, materialMutation: { type: 'none' } };
    }
    return {
      updatedMp: {
        ...nextMp,
        isStocked: true,
        stockedQty: nextQty,
        stockedMaterialId: targetMat.id,
      },
      materialMutation: {
        type: 'update',
        id: targetMat.id,
        nextStock: Math.max(0, (targetMat.currentStock || 0) + delta),
        updates: { updatedAt: now },
      },
    };
  }

  // Transition into completed -> Auto-stock into Warehouse
  if (nextCompleted && !wasStocked && nextQty > 0) {
    const existingMat = findScopedProcessedMaterial(nextMp, materials);
    if (existingMat) {
      return {
        updatedMp: {
          ...nextMp,
          isStocked: true,
          stockedQty: nextQty,
          stockedMaterialId: existingMat.id,
        },
        materialMutation: {
          type: 'update',
          id: existingMat.id,
          nextStock: (existingMat.currentStock || 0) + nextQty,
          updates: {
            stockType: existingMat.stockType || 'processed_part',
            sourceMpId: existingMat.sourceMpId || nextMp.id,
            updatedAt: now,
          },
        },
      };
    }

    const newMatId = 'mat_' + localUid();
    const newMat: MaterialItem = {
      id: newMatId,
      name: nextMp.materialName,
      partNumber: nextMp.partNo || undefined,
      projectId: nextMp.projectId,
      projectName: project?.name || nextMp.projectName || '',
      workOrder: nextMp.workOrder || project?.client || '',
      category: 'Other',
      stockType: 'processed_part',
      sourceMpId: nextMp.id,
      unit: normalizePipelineUnit(nextMp.unit),
      currentStock: nextQty,
      minStock: 0,
      location: 'Processing Staging',
      notes: `Auto-stocked from Material Processing (${nextMp.projectName})${nextMp.dimensions ? ` · ${nextMp.dimensions}` : ''}`,
      createdAt: now,
      updatedAt: now,
    };

    return {
      updatedMp: {
        ...nextMp,
        isStocked: true,
        stockedQty: nextQty,
        stockedMaterialId: newMatId,
      },
      materialMutation: {
        type: 'create',
        item: newMat,
      },
    };
  }

  return { updatedMp: nextMp, materialMutation: { type: 'none' } };
}

export interface StockRollbackAdjustment {
  materialId: string;
  decrementQty: number;
  nextStock: number;
}

export function resolveStockRollbackOnProcessingDelete(
  mpsToDelete: MaterialProcessing[],
  materials: MaterialItem[]
): StockRollbackAdjustment[] {
  const decrements = new Map<string, number>();

  mpsToDelete.forEach((mp) => {
    if (!mp.isStocked) return;
    const qtyToReverse = mp.stockedQty ?? mp.qty ?? 0;
    if (qtyToReverse <= 0) return;

    const target = findScopedProcessedMaterial(mp, materials);
    if (!target) return;
    decrements.set(target.id, (decrements.get(target.id) || 0) + qtyToReverse);
  });

  const adjustments: StockRollbackAdjustment[] = [];
  decrements.forEach((decrementQty, materialId) => {
    const mat = materials.find((m) => m.id === materialId);
    if (!mat) return;
    adjustments.push({
      materialId,
      decrementQty,
      nextStock: Math.max(0, (mat.currentStock || 0) - decrementQty),
    });
  });

  return adjustments;
}

export interface BomQtyMismatch {
  bomItem: BomItem;
  existingMp: MaterialProcessing;
  expectedQty: number;
  currentQty: number;
}

export interface BomProjectSyncDiff {
  totalBomItems: number;
  matchedCount: number;
  missingItems: BomItem[];
  qtyMismatchItems: BomQtyMismatch[];
  hasChanges: boolean;
}

export function findMatchingMpForBomItem(
  bomItem: BomItem,
  projectMps: MaterialProcessing[]
): MaterialProcessing | undefined {
  const byBomId = projectMps.find((mp) => mp.bomItemId && mp.bomItemId === bomItem.id);
  if (byBomId) return byBomId;

  const normPart = normalizeStr(bomItem.partNumber);
  if (normPart) {
    const byPart = projectMps.find((mp) => mp.partNo && normalizeStr(mp.partNo) === normPart);
    if (byPart) return byPart;
  }

  const normDesc = normalizeStr(bomItem.description || bomItem.material);
  const normSub = normalizeStr(bomItem.subAssembly);
  return projectMps.find((mp) => {
    const mpName = normalizeStr(mp.materialName);
    if (!normDesc || mpName !== normDesc) return false;
    if (!normSub) return true;
    return normalizeStr(mp.assemblyName) === normSub;
  });
}

export function computeBomProjectSyncDiff(
  template: BomTemplate | undefined,
  project: Project | undefined,
  multiplier = 1
): BomProjectSyncDiff {
  if (!template || !project) {
    return {
      totalBomItems: 0,
      matchedCount: 0,
      missingItems: [],
      qtyMismatchItems: [],
      hasChanges: false,
    };
  }

  const safeMult = multiplier > 0 ? multiplier : 1;
  const projectMps = project.materialProcessing || [];
  const missingItems: BomItem[] = [];
  const qtyMismatchItems: BomQtyMismatch[] = [];
  let matchedCount = 0;

  (template.items || []).forEach((item) => {
    const expectedQty = Math.round((item.quantity || 1) * safeMult * 100) / 100;
    const match = findMatchingMpForBomItem(item, projectMps);
    if (!match) {
      missingItems.push(item);
    } else {
      matchedCount += 1;
      if (Math.abs((match.qty || 0) - expectedQty) > 0.001) {
        qtyMismatchItems.push({
          bomItem: item,
          existingMp: match,
          expectedQty,
          currentQty: match.qty || 0,
        });
      }
    }
  });

  return {
    totalBomItems: (template.items || []).length,
    matchedCount,
    missingItems,
    qtyMismatchItems,
    hasChanges: missingItems.length > 0 || qtyMismatchItems.length > 0,
  };
}

export function buildSyncedMaterialProcessingUpdate(
  template: BomTemplate,
  project: Project,
  multiplier = 1,
  stockingMode: 'warehouse' | 'wip_only' = 'warehouse',
  actorName = 'System (BOM Sync)'
): {
  nextAssemblies: Assembly[];
  addedMps: MaterialProcessing[];
  updatedMps: MaterialProcessing[];
  nextAllMps: MaterialProcessing[];
} {
  const safeMult = multiplier > 0 ? multiplier : 1;
  const now = new Date().toISOString();
  const diff = computeBomProjectSyncDiff(template, project, safeMult);

  const nextAssemblies = [...(project.assemblies || [])];
  const assemblyLookup = new Map<string, Assembly>();
  nextAssemblies.forEach((a) => assemblyLookup.set(normalizeStr(a.name), a));

  const addedMps: MaterialProcessing[] = [];

  diff.missingItems.forEach((item) => {
    const rawSub = (item.subAssembly || '').trim();
    const subAssyName = rawSub || (item.category ? item.category.toUpperCase() : 'MAIN ASSEMBLY');
    const subKey = normalizeStr(subAssyName);
    let targetAsm = assemblyLookup.get(subKey);

    if (!targetAsm) {
      targetAsm = {
        id: 'asm_' + localUid(),
        name: subAssyName,
        start: project.start || now.slice(0, 10),
        finish: project.due || project.start || now.slice(0, 10),
        tasks: [],
        notes: `Synced from BOM Template: ${template.name}`,
      };
      nextAssemblies.push(targetAsm);
      assemblyLookup.set(subKey, targetAsm);
    }

    const activeStages = deriveActiveStagesFromBomItem(item);
    const newMp: MaterialProcessing = {
      id: 'mp_' + localUid(),
      projectId: project.id,
      projectName: project.name,
      workOrder: project.client || '',
      gaNumber: project.gaNumber || template.gaNumber || '',
      materialName: item.description || item.partNumber || item.material || 'Part Item',
      material: item.material || item.description || item.partNumber || 'Plate MS',
      grade: item.grade || item.material || 'Standard Grade',
      partNo: item.partNumber || '',
      description: item.description || item.partNumber || '',
      dimensions:
        item.dimensions ||
        (item.lengthMm && item.widthMm ? `${item.lengthMm} × ${item.widthMm} mm` : ''),
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      massKg: item.weightPerUnit || 0,
      qty: Math.round((item.quantity || 1) * safeMult * 100) / 100,
      unit: item.unit === 'pcs' ? 'pcs' : 'kg',
      assemblyId: targetAsm.id,
      assemblyName: targetAsm.name,
      bomTemplateId: template.id,
      bomItemId: item.id,
      rawMaterialId: item.rawMaterialId,
      rawMaterialName: item.rawMaterialName,
      stockingMode,
      activeStages,
      stages: buildStagesRecord(activeStages),
      overallPct: 0,
      isCompleted: false,
      isStocked: false,
      createdAt: now,
      updatedAt: now,
      createdBy: actorName,
    };
    addedMps.push(newMp);
  });

  const mismatchMap = new Map<string, BomQtyMismatch>();
  diff.qtyMismatchItems.forEach((m) => mismatchMap.set(m.existingMp.id, m));

  const updatedMps: MaterialProcessing[] = [];
  const existingUpdated = (project.materialProcessing || []).map((mp) => {
    const mismatch = mismatchMap.get(mp.id);
    if (!mismatch) return mp;
    const patched: MaterialProcessing = {
      ...mp,
      qty: mismatch.expectedQty,
      bomTemplateId: mp.bomTemplateId || template.id,
      bomItemId: mp.bomItemId || mismatch.bomItem.id,
      rawMaterialId: mp.rawMaterialId || mismatch.bomItem.rawMaterialId,
      rawMaterialName: mp.rawMaterialName || mismatch.bomItem.rawMaterialName,
      updatedAt: now,
    };
    updatedMps.push(patched);
    return patched;
  });

  return {
    nextAssemblies,
    addedMps,
    updatedMps,
    nextAllMps: [...existingUpdated, ...addedMps],
  };
}

export interface AssemblyMaterialReadiness {
  totalParts: number;
  completedParts: number;
  inProgressParts: number;
  stockedParts: number;
  readinessPct: number;
  avgStagePct: number;
  totalKg: number;
}

export function computeAssemblyMaterialReadiness(
  assembly: Pick<Assembly, 'id' | 'name'>,
  projectMps: MaterialProcessing[] = []
): AssemblyMaterialReadiness {
  const normName = normalizeStr(assembly.name);
  const matching = projectMps.filter(
    (mp) =>
      (mp.assemblyId && mp.assemblyId === assembly.id) ||
      (mp.assemblyName && normalizeStr(mp.assemblyName) === normName)
  );

  if (matching.length === 0) {
    return {
      totalParts: 0,
      completedParts: 0,
      inProgressParts: 0,
      stockedParts: 0,
      readinessPct: 0,
      avgStagePct: 0,
      totalKg: 0,
    };
  }

  let completedParts = 0;
  let inProgressParts = 0;
  let stockedParts = 0;
  let sumPct = 0;
  let totalKg = 0;

  matching.forEach((mp) => {
    const done = mp.isCompleted || mp.overallPct === 100;
    if (done) completedParts += 1;
    else if (mp.overallPct > 0) inProgressParts += 1;
    if (mp.isStocked) stockedParts += 1;
    sumPct += mp.overallPct || 0;
    totalKg += (mp.qty || 0) * (mp.massKg || 0);
  });

  return {
    totalParts: matching.length,
    completedParts,
    inProgressParts,
    stockedParts,
    readinessPct: Math.round((completedParts / matching.length) * 100),
    avgStagePct: Math.round(sumPct / matching.length),
    totalKg: Math.round(totalKg * 10) / 10,
  };
}
