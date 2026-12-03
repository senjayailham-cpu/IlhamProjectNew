import { describe, expect, it } from 'vitest';
import {
  buildSyncedMaterialProcessingUpdate,
  calculateActiveProcessingMetrics,
  computeAssemblyMaterialReadiness,
  computeBomProjectSyncDiff,
  evaluateBomItemStockStatus,
  matchWarehouseMaterialForBomItem,
  resolveRawDeductionOnProcessingStart,
  resolveStockRollbackOnProcessingDelete,
  resolveStockTransitionOnProcessingUpdate,
} from '../materialPipelineUtils';
import type { BomItem, BomTemplate, MaterialItem, MaterialProcessing, Project } from '../../types';

const makeMat = (overrides: Partial<MaterialItem> = {}): MaterialItem => ({
  id: 'mat_1',
  name: 'Plate Bisalloy 400 12mm',
  partNumber: 'RAW-BIS400-12',
  category: 'Other',
  stockType: 'raw_material',
  unit: 'kg',
  currentStock: 1000,
  minStock: 100,
  unitCost: 42000,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  ...overrides,
});

const makeBomItem = (overrides: Partial<BomItem> = {}): BomItem => ({
  id: 'bom_1',
  partNumber: 'AB-FP-001',
  description: 'Floor Plate Main',
  material: 'Bisalloy 400',
  quantity: 4,
  unit: 'pcs',
  weightPerUnit: 50,
  totalWeight: 200,
  category: 'plate',
  subAssembly: 'Floor Assembly',
  pros: 'DXF CNC',
  ...overrides,
});

const makeMp = (overrides: Partial<MaterialProcessing> = {}): MaterialProcessing => ({
  id: 'mp_1',
  projectId: 'proj_1',
  projectName: 'Truck 930E',
  workOrder: 'WO-01',
  gaNumber: 'GA-930E',
  materialName: 'Floor Plate Main',
  partNo: 'AB-FP-001',
  qty: 4,
  unit: 'pcs',
  massKg: 50,
  activeStages: ['nesting', 'cnc'],
  stages: {
    nesting: { pct: 0, status: 'pending' },
    cnc: { pct: 0, status: 'pending' },
  },
  overallPct: 0,
  isCompleted: false,
  isStocked: false,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  createdBy: 'Admin',
  ...overrides,
});

const makeProject = (overrides: Partial<Project> = {}): Project => ({
  id: 'proj_1',
  name: 'Truck 930E',
  client: 'WO-01',
  gaNumber: 'GA-930E',
  status: 'active',
  category: 'Tray',
  location: 'Workshop 1',
  created: '2026-01-01',
  assemblies: [{ id: 'asm_1', name: 'Floor Assembly', tasks: [] }],
  materialProcessing: [],
  ...overrides,
});

describe('materialPipelineUtils', () => {
  it('evaluates BOM stock status unit-safely (kg vs pcs) without false low-stock alerts', () => {
    const rawPlate = makeMat({ currentStock: 500, minStock: 100, unit: 'kg' });
    const processedPart = makeMat({
      id: 'mat_proc',
      name: 'Floor Plate Main',
      partNumber: 'AB-FP-001',
      stockType: 'processed_part',
      unit: 'pcs',
      currentStock: 2,
      minStock: 0,
    });
    const bomItem = makeBomItem({ rawMaterialId: rawPlate.id, quantity: 4, weightPerUnit: 50, totalWeight: 200 });

    const matched = matchWarehouseMaterialForBomItem(bomItem, [processedPart, rawPlate]);
    expect(matched?.id).toBe(rawPlate.id);

    const evalOk = evaluateBomItemStockStatus(bomItem, [rawPlate], 1);
    expect(evalOk.status).toBe('ok');
    expect(evalOk.comparableRequired).toBe(200);

    const evalLow = evaluateBomItemStockStatus(bomItem, [rawPlate], 3); // 600 kg > 500 kg
    expect(evalLow.status).toBe('low');
    expect(evalLow.comparableRequired).toBe(600);
  });

  it('auto-stocks processed parts into Warehouse on completion and rolls back cleanly when reverted', () => {
    const prevMp = makeMp({ overallPct: 50, isCompleted: false, isStocked: false });
    const nextCompleted = makeMp({ overallPct: 100, isCompleted: true, stockingMode: 'warehouse' });
    const proj = makeProject();

    const completedRes = resolveStockTransitionOnProcessingUpdate(prevMp, nextCompleted, [], proj);
    expect(completedRes.updatedMp.isStocked).toBe(true);
    expect(completedRes.updatedMp.stockedQty).toBe(4);
    expect(completedRes.materialMutation.type).toBe('create');
    if (completedRes.materialMutation.type !== 'create') throw new Error('expected create');
    const createdMat = completedRes.materialMutation.item;
    expect(createdMat.stockType).toBe('processed_part');
    expect(createdMat.projectId).toBe('proj_1');
    expect(createdMat.currentStock).toBe(4);

    // Revert stage back to 50%
    const revertedMp = makeMp({
      ...completedRes.updatedMp,
      overallPct: 50,
      isCompleted: false,
    });
    const revertRes = resolveStockTransitionOnProcessingUpdate(
      completedRes.updatedMp,
      revertedMp,
      [createdMat],
      proj
    );
    expect(revertRes.updatedMp.isStocked).toBe(false);
    expect(revertRes.updatedMp.stockedQty).toBeUndefined();
    expect(revertRes.materialMutation).toMatchObject({
      type: 'update',
      id: createdMat.id,
      nextStock: 0,
    });
  });

  it('respects wip_only mode and rolls back if switched from warehouse to wip_only', () => {
    const wipDone = makeMp({ overallPct: 100, isCompleted: true, stockingMode: 'wip_only' });
    const wipRes = resolveStockTransitionOnProcessingUpdate(undefined, wipDone, []);
    expect(wipRes.updatedMp.isStocked).toBe(false);
    expect(wipRes.materialMutation.type).toBe('none');
  });

  it('adjusts Warehouse stock accurately when qty changes on an already stocked item and on delete', () => {
    const mat = makeMat({
      id: 'mat_p1',
      name: 'Floor Plate Main',
      partNumber: 'AB-FP-001',
      projectId: 'proj_1',
      stockType: 'processed_part',
      unit: 'pcs',
      currentStock: 4,
    });
    const prev = makeMp({ overallPct: 100, isCompleted: true, isStocked: true, qty: 4, stockedQty: 4, stockedMaterialId: 'mat_p1' });
    const next = makeMp({ ...prev, qty: 6 });

    const qtyRes = resolveStockTransitionOnProcessingUpdate(prev, next, [mat]);
    expect(qtyRes.materialMutation).toMatchObject({ type: 'update', id: 'mat_p1', nextStock: 6 });
    expect(qtyRes.updatedMp.stockedQty).toBe(6);

    const updatedMat = { ...mat, currentStock: 6 };
    const rollback = resolveStockRollbackOnProcessingDelete([qtyRes.updatedMp], [updatedMat]);
    expect(rollback).toEqual([{ materialId: 'mat_p1', decrementQty: 6, nextStock: 0 }]);
  });

  it('deducts linked raw material plate stock once when processing starts and emits consumption log', () => {
    const rawPlate = makeMat({ id: 'mat_raw', currentStock: 500, unit: 'kg', unitCost: 40000 });
    const proj = makeProject();
    const startedMp = makeMp({
      rawMaterialId: 'mat_raw',
      qty: 4,
      massKg: 50,
      overallPct: 25,
      stages: { nesting: { pct: 50, status: 'in-progress' }, cnc: { pct: 0, status: 'pending' } },
    });

    const res = resolveRawDeductionOnProcessingStart(startedMp, [rawPlate], proj, 'Andi');
    expect(res.shouldDeduct).toBe(true);
    expect(res.deductQty).toBe(200);
    expect(res.updatedMaterial?.currentStock).toBe(300);
    expect(res.updatedMp.rawDeducted).toBe(true);
    expect(res.logEntry?.totalCost).toBe(8000000);

    // Idempotent if called a second time
    const second = resolveRawDeductionOnProcessingStart(
      res.updatedMp,
      res.updatedMaterial ? [res.updatedMaterial] : [rawPlate],
      proj,
      'Andi'
    );
    expect(second.shouldDeduct).toBe(false);
  });

  it('computes BOM ↔ Project sync diff and syncs missing items + qty updates without wiping progress', () => {
    const template: BomTemplate = {
      id: 'bom_tpl_1',
      name: 'Ultima 930E',
      model: 'Ultima',
      version: 'v2',
      status: 'active',
      gaNumber: 'GA-930E',
      createdBy: 'u1',
      createdByName: 'Admin',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
      items: [
        makeBomItem({ id: 'bi_1', partNumber: 'AB-FP-001', quantity: 4 }),
        makeBomItem({ id: 'bi_2', partNumber: 'AB-SW-002', description: 'Side Wall Left', quantity: 2, subAssembly: 'Side Wall' }),
      ],
    };

    const project = makeProject({
      materialProcessing: [makeMp({ id: 'mp_existing', partNo: 'AB-FP-001', qty: 2, overallPct: 50 })],
    });

    const diff = computeBomProjectSyncDiff(template, project, 2); // expected qty: 8 and 4
    expect(diff.missingItems).toHaveLength(1);
    expect(diff.qtyMismatchItems).toHaveLength(1);
    expect(diff.qtyMismatchItems[0].expectedQty).toBe(8);

    const synced = buildSyncedMaterialProcessingUpdate(template, project, 2, 'wip_only', 'Tester');
    expect(synced.addedMps).toHaveLength(1);
    expect(synced.addedMps[0].qty).toBe(4);
    expect(synced.addedMps[0].stockingMode).toBe('wip_only');
    expect(synced.nextAssemblies.some((a) => a.name === 'Side Wall')).toBe(true);
    const preservedExisting = synced.nextAllMps.find((m) => m.id === 'mp_existing');
    expect(preservedExisting?.overallPct).toBe(50);
    expect(preservedExisting?.qty).toBe(8);
  });

  it('computes active processing kg accurately without falling back to 1kg and excludes completed projects', () => {
    const activeProj = makeProject({
      id: 'p_act',
      status: 'active',
      materialProcessing: [
        makeMp({ id: 'mp_a', qty: 2, massKg: 0, overallPct: 50 }),
        makeMp({ id: 'mp_b', qty: 2, massKg: 25, overallPct: 100, isCompleted: true, isStocked: true }),
      ],
    });
    const completedProj = makeProject({
      id: 'p_done',
      status: 'completed',
      materialProcessing: [makeMp({ id: 'mp_c', qty: 10, massKg: 100, overallPct: 100, isCompleted: true })],
    });

    const metrics = calculateActiveProcessingMetrics([activeProj, completedProj], 'GA-930E');
    expect(metrics.totalItems).toBe(2);
    expect(metrics.totalActiveKg).toBe(50);
    expect(metrics.completedKg).toBe(50);

    const asmReadiness = computeAssemblyMaterialReadiness(
      { id: 'asm_1', name: 'Floor Assembly' },
      [
        makeMp({ assemblyId: 'asm_1', overallPct: 100, isCompleted: true, isStocked: true, qty: 2, massKg: 10 }),
        makeMp({ id: 'mp_2', assemblyName: 'Floor Assembly', overallPct: 50, isCompleted: false, qty: 2, massKg: 10 }),
      ]
    );
    expect(asmReadiness.readinessPct).toBe(50);
    expect(asmReadiness.avgStagePct).toBe(75);
    expect(asmReadiness.totalKg).toBe(40);
  });
});
