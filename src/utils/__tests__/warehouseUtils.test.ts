import { describe, expect, it } from 'vitest';
import {
  escapeCsvCell,
  filterConsumableRequests,
  filterConsumableStock,
  filterConsumptionLogs,
  filterMaterialRequests,
  filterMaterialStock,
  getConsumableStockSummary,
  getEffectiveStockType,
  getMaterialStockSummary,
  getStockHealth,
} from '../warehouseUtils';
import {
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
} from '../../types';

const now = '2026-12-01T00:00:00.000Z';

const sampleMaterials: MaterialItem[] = [
  {
    id: 'm_raw_ok',
    name: 'Steel Plate 12mm A36',
    partNumber: 'PLT-12',
    category: 'Other',
    stockType: 'raw_material',
    unit: 'pcs',
    currentStock: 15,
    minStock: 5,
    location: 'Rack A1',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'm_raw_low',
    name: 'H-Beam 200x200',
    partNumber: 'HB-200',
    category: 'Other',
    unit: 'meter',
    currentStock: 3,
    minStock: 8,
    location: 'Yard B',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'm_proc_out',
    name: 'Gusset Plate Cut',
    partNumber: 'GP-01',
    category: 'Other',
    sourceMpId: 'mp_1',
    unit: 'pcs',
    currentStock: 0,
    minStock: 4,
    notes: 'Auto-stocked from Mat. Processing',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'c_ppe_low',
    name: 'Welding Gloves Leather',
    category: 'PPE',
    unit: 'pcs',
    currentStock: 2,
    minStock: 10,
    location: 'Safety Cabinet',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'c_acc_out',
    name: 'Grinding Disc 4"',
    category: 'Welding Consumable',
    unit: 'pcs',
    currentStock: 0,
    minStock: 20,
    location: 'Bin C2',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'c_wire_ok',
    name: 'ER70S-6 1.2mm Spool',
    category: 'Wire',
    unit: 'kg',
    currentStock: 60,
    minStock: 15,
    location: 'Wire Rack',
    createdAt: now,
    updatedAt: now,
  },
];

const sampleRequests: MaterialRequest[] = [
  {
    id: 'mr_raw_1',
    mrNo: 'MR-001',
    projectId: 'p1',
    projectName: 'Conveyor Upgrade',
    assemblyId: 'a1',
    assemblyName: 'Frame Main',
    urgency: 'Normal',
    status: 'Submitted',
    items: [
      {
        materialId: 'm_raw_ok',
        materialName: 'Steel Plate 12mm A36',
        unit: 'pcs',
        qtyRequested: 4,
      },
    ],
    requestedBy: 'Budi',
    requestedById: 'u1',
    requestedDate: '2026-12-01',
  },
  {
    id: 'mr_cons_1',
    mrNo: 'MR-002',
    projectId: 'p1',
    projectName: 'Conveyor Upgrade',
    assemblyName: 'Guardrail',
    urgency: 'Urgent',
    status: 'Approved',
    forEmployeeId: 'emp_1',
    forEmployeeName: 'Andi Welder',
    items: [
      {
        materialId: 'wire',
        materialName: 'ER70S-6 1.2mm',
        unit: 'kg',
        qtyRequested: 15,
        isWire: true,
      },
    ],
    requestedBy: 'Supervisor',
    requestedById: 'u2',
    requestedDate: '2026-12-02',
  },
  {
    id: 'mr_cons_2',
    mrNo: 'MR-003',
    projectId: 'p2',
    projectName: 'Tank Fabrication',
    urgency: 'Normal',
    status: 'Issued',
    forEmployeeId: 'emp_2',
    forEmployeeName: 'Siti Fitter',
    items: [
      {
        materialId: 'c_ppe_low',
        materialName: 'Welding Gloves Leather',
        unit: 'pcs',
        qtyRequested: 2,
      },
    ],
    requestedBy: 'Supervisor',
    requestedById: 'u2',
    requestedDate: '2026-11-28',
  },
];

const sampleLogs: MaterialConsumptionLog[] = [
  {
    id: 'log_1',
    date: '2026-11-25',
    materialId: 'm_raw_ok',
    materialName: 'Steel Plate 12mm A36',
    unit: 'pcs',
    qtyUsed: 2,
    projectId: 'p1',
    projectName: 'Conveyor Upgrade',
    issuedBy: 'Admin',
    mrNo: 'MR-001',
  },
  {
    id: 'log_2',
    date: '2026-12-01',
    materialId: 'm_raw_low',
    materialName: 'H-Beam 200x200',
    unit: 'meter',
    qtyUsed: 4,
    projectId: 'p2',
    projectName: 'Tank Fabrication',
    issuedBy: 'Warehouse',
  },
];

describe('warehouseUtils', () => {
  it('classifies effective stock type and stock health accurately', () => {
    expect(getEffectiveStockType(sampleMaterials[0])).toBe('raw_material');
    expect(getEffectiveStockType(sampleMaterials[2])).toBe('processed_part');
    expect(getStockHealth(0, 4)).toBe('out');
    expect(getStockHealth(3, 8)).toBe('low');
    expect(getStockHealth(15, 5)).toBe('healthy');
  });

  it('computes separate summaries for warehouse materials vs consumables without cross-leaks', () => {
    const matSummary = getMaterialStockSummary(sampleMaterials);
    expect(matSummary).toEqual({
      total: 3,
      low: 1,
      out: 1,
      healthy: 1,
      rawCount: 2,
      processedCount: 1,
    });

    const consSummary = getConsumableStockSummary(sampleMaterials);
    expect(consSummary.total).toBe(3);
    expect(consSummary.low).toBe(1);
    expect(consSummary.out).toBe(1);
    expect(consSummary.healthy).toBe(1);
    expect(consSummary.outItems.map((i) => i.id)).toEqual(['c_acc_out']);
    expect(consSummary.lowItems.map((i) => i.id)).toEqual(['c_ppe_low']);
  });

  it('filters warehouse stock by stockType, healthFilter, and search query', () => {
    expect(
      filterMaterialStock(sampleMaterials, { stockType: 'processed_part' }).map(
        (m) => m.id
      )
    ).toEqual(['m_proc_out']);

    expect(
      filterMaterialStock(sampleMaterials, { healthFilter: 'shortage' }).map(
        (m) => m.id
      )
    ).toEqual(['m_raw_low', 'm_proc_out']);

    expect(
      filterMaterialStock(sampleMaterials, { search: 'rack a1' }).map(
        (m) => m.id
      )
    ).toEqual(['m_raw_ok']);
  });

  it('filters material requests and consumption logs newest-first with text search', () => {
    const reqs = filterMaterialRequests(sampleRequests, {
      status: 'Submitted',
      search: 'plate',
    });
    expect(reqs.map((r) => r.mrNo)).toEqual(['MR-001']);

    const logs = filterConsumptionLogs(sampleLogs, 'warehouse');
    expect(logs.map((l) => l.id)).toEqual(['log_2']);
  });

  it('filters consumable stock and consumable requests (including fixed employee filter)', () => {
    const stock = filterConsumableStock(sampleMaterials, {
      healthFilter: 'out',
    });
    expect(stock.map((s) => s.id)).toEqual(['c_acc_out']);

    // Excludes MR-001 (warehouse material 'Other') and filters strictly by employeeId
    const byEmployee = filterConsumableRequests(
      sampleRequests,
      sampleMaterials,
      { employeeId: 'emp_1' }
    );
    expect(byEmployee.map((r) => r.mrNo)).toEqual(['MR-002']);

    const byType = filterConsumableRequests(sampleRequests, sampleMaterials, {
      consumableType: 'ppe',
    });
    expect(byType.map((r) => r.mrNo)).toEqual(['MR-003']);
  });

  it('escapes quotes properly in CSV cells', () => {
    expect(escapeCsvCell('He said "OK"')).toBe('"He said ""OK"""');
    expect(escapeCsvCell(undefined)).toBe('""');
  });
});
