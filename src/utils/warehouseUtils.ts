import {
  MaterialConsumptionLog,
  MaterialItem,
  MaterialRequest,
} from '../types';
import { csvSafeCell } from './pureHelpers';

export type EffectiveStockType = 'raw_material' | 'processed_part' | 'general';
export type StockHealth = 'out' | 'low' | 'healthy';

export function getEffectiveStockType(item: MaterialItem): EffectiveStockType {
  if (item.stockType) return item.stockType;
  if (
    item.sourceMpId ||
    (item.notes && item.notes.toLowerCase().includes('auto-stocked'))
  ) {
    return 'processed_part';
  }
  return 'raw_material';
}

export function getStockHealth(currentStock: number, minStock: number): StockHealth {
  if (currentStock <= 0) return 'out';
  if (currentStock < minStock) return 'low';
  return 'healthy';
}

export function isWarehouseMaterial(item: MaterialItem): boolean {
  return item.category === 'Other';
}

export function isConsumableMaterial(item: MaterialItem): boolean {
  return item.category !== 'Other';
}

export interface MaterialStockSummary {
  total: number;
  low: number;
  out: number;
  healthy: number;
  rawCount: number;
  processedCount: number;
}

export function getMaterialStockSummary(
  materials: MaterialItem[]
): MaterialStockSummary {
  const list = materials.filter(isWarehouseMaterial);
  let low = 0;
  let out = 0;
  let healthy = 0;
  let rawCount = 0;
  let processedCount = 0;

  for (const item of list) {
    const sType = getEffectiveStockType(item);
    if (sType === 'processed_part') processedCount++;
    else rawCount++;

    const health = getStockHealth(item.currentStock, item.minStock);
    if (health === 'out') out++;
    else if (health === 'low') low++;
    else healthy++;
  }

  return {
    total: list.length,
    low,
    out,
    healthy,
    rawCount,
    processedCount,
  };
}

export interface ConsumableStockSummary {
  total: number;
  low: number;
  out: number;
  healthy: number;
  lowItems: MaterialItem[];
  outItems: MaterialItem[];
}

export function getConsumableStockSummary(
  materials: MaterialItem[]
): ConsumableStockSummary {
  const list = materials.filter(isConsumableMaterial);
  const lowItems: MaterialItem[] = [];
  const outItems: MaterialItem[] = [];
  let healthy = 0;

  for (const item of list) {
    const health = getStockHealth(item.currentStock, item.minStock);
    if (health === 'out') outItems.push(item);
    else if (health === 'low') lowItems.push(item);
    else healthy++;
  }

  return {
    total: list.length,
    low: lowItems.length,
    out: outItems.length,
    healthy,
    lowItems,
    outItems,
  };
}

export interface MaterialStockFilterOptions {
  search?: string;
  stockType?: 'all' | 'raw_material' | 'processed_part';
  onlyShortage?: boolean;
  healthFilter?: 'all' | 'out' | 'low' | 'shortage';
}

export function filterMaterialStock(
  materials: MaterialItem[],
  opts: MaterialStockFilterOptions = {}
): MaterialItem[] {
  const {
    search = '',
    stockType = 'all',
    onlyShortage = false,
    healthFilter = 'all',
  } = opts;
  const q = search.toLowerCase().trim();

  return materials.filter((m) => {
    if (!isWarehouseMaterial(m)) return false;

    const health = getStockHealth(m.currentStock, m.minStock);
    if (onlyShortage && health === 'healthy') return false;
    if (healthFilter === 'out' && health !== 'out') return false;
    if (healthFilter === 'low' && health !== 'low') return false;
    if (healthFilter === 'shortage' && health === 'healthy') return false;

    if (stockType !== 'all') {
      const sType = getEffectiveStockType(m);
      if (stockType === 'processed_part' && sType !== 'processed_part') {
        return false;
      }
      if (stockType === 'raw_material' && sType === 'processed_part') {
        return false;
      }
    }

    if (!q) return true;

    return (
      m.name.toLowerCase().includes(q) ||
      Boolean(m.partNumber && m.partNumber.toLowerCase().includes(q)) ||
      Boolean(m.projectName && m.projectName.toLowerCase().includes(q)) ||
      Boolean(m.workOrder && m.workOrder.toLowerCase().includes(q)) ||
      Boolean(m.location && m.location.toLowerCase().includes(q)) ||
      Boolean(m.notes && m.notes.toLowerCase().includes(q))
    );
  });
}

export interface MaterialRequestFilterOptions {
  status?: string;
  projectId?: string;
  search?: string;
}

export function filterMaterialRequests(
  requests: MaterialRequest[],
  opts: MaterialRequestFilterOptions = {}
): MaterialRequest[] {
  const { status = 'All', projectId = 'All', search = '' } = opts;
  const q = search.toLowerCase().trim();

  return [...requests]
    .sort((a, b) => b.requestedDate.localeCompare(a.requestedDate))
    .filter((r) => {
      if (status !== 'All' && status !== '' && r.status !== status) return false;
      if (projectId !== 'All' && projectId !== '' && r.projectId !== projectId) {
        return false;
      }
      if (!q) return true;
      return (
        r.mrNo.toLowerCase().includes(q) ||
        r.projectName.toLowerCase().includes(q) ||
        Boolean(r.assemblyName && r.assemblyName.toLowerCase().includes(q)) ||
        r.requestedBy.toLowerCase().includes(q) ||
        r.items.some((it) => it.materialName.toLowerCase().includes(q))
      );
    });
}

export function filterConsumptionLogs(
  logs: MaterialConsumptionLog[],
  search = ''
): MaterialConsumptionLog[] {
  const q = search.toLowerCase().trim();
  const sorted = [...logs].sort((a, b) => b.date.localeCompare(a.date));
  if (!q) return sorted;

  return sorted.filter(
    (l) =>
      l.materialName.toLowerCase().includes(q) ||
      l.projectName.toLowerCase().includes(q) ||
      Boolean(l.assemblyName && l.assemblyName.toLowerCase().includes(q)) ||
      Boolean(l.mrNo && l.mrNo.toLowerCase().includes(q)) ||
      Boolean(l.issuedBy && l.issuedBy.toLowerCase().includes(q))
  );
}

export interface ConsumableStockFilterOptions {
  search?: string;
  category?: string;
  healthFilter?: 'all' | 'out' | 'low' | 'shortage';
}

export function filterConsumableStock(
  materials: MaterialItem[],
  opts: ConsumableStockFilterOptions = {}
): MaterialItem[] {
  const { search = '', category = 'all', healthFilter = 'all' } = opts;
  const q = search.toLowerCase().trim();

  return materials.filter((m) => {
    if (!isConsumableMaterial(m)) return false;

    const health = getStockHealth(m.currentStock, m.minStock);
    if (healthFilter === 'out' && health !== 'out') return false;
    if (healthFilter === 'low' && health !== 'low') return false;
    if (healthFilter === 'shortage' && health === 'healthy') return false;

    if (category !== 'all' && m.category !== category) return false;

    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      Boolean(m.partNumber && m.partNumber.toLowerCase().includes(q)) ||
      Boolean(m.location && m.location.toLowerCase().includes(q)) ||
      Boolean(m.notes && m.notes.toLowerCase().includes(q))
    );
  });
}

export function isRawMaterialRequest(
  mr: MaterialRequest,
  materials: MaterialItem[]
): boolean {
  if (mr.projectName === 'Raw Materials') return true;
  return mr.items.some((item) => {
    const m = materials.find((mat) => mat.id === item.materialId);
    return (
      (m?.category as string) === 'Raw Material' ||
      m?.category === 'Other'
    );
  });
}

export interface ConsumableRequestFilterOptions {
  search?: string;
  status?: string;
  consumableType?: string;
  projectId?: string;
  employeeId?: string;
  startDate?: string;
  endDate?: string;
}

export function filterConsumableRequests(
  requests: MaterialRequest[],
  materials: MaterialItem[],
  opts: ConsumableRequestFilterOptions = {}
): MaterialRequest[] {
  const {
    search = '',
    status = '',
    consumableType = 'all',
    projectId = '',
    employeeId = '',
    startDate = '',
    endDate = '',
  } = opts;
  const q = search.toLowerCase().trim();

  return requests
    .filter((mr) => {
      if (isRawMaterialRequest(mr, materials)) return false;

      if (q) {
        const matchSearch =
          mr.mrNo.toLowerCase().includes(q) ||
          Boolean(mr.forEmployeeName && mr.forEmployeeName.toLowerCase().includes(q)) ||
          Boolean(mr.requestedBy && mr.requestedBy.toLowerCase().includes(q)) ||
          mr.projectName.toLowerCase().includes(q) ||
          Boolean(mr.assemblyName && mr.assemblyName.toLowerCase().includes(q)) ||
          Boolean(mr.notes && mr.notes.toLowerCase().includes(q)) ||
          mr.items.some((item) => item.materialName.toLowerCase().includes(q));
        if (!matchSearch) return false;
      }

      if (status && mr.status !== status) return false;
      if (projectId && mr.projectId !== projectId) return false;
      if (
        employeeId &&
        mr.forEmployeeId !== employeeId &&
        mr.requestedById !== employeeId
      ) {
        return false;
      }

      if (consumableType && consumableType !== 'all') {
        const matchType = mr.items.some((item) => {
          if (consumableType === 'wire') {
            return Boolean(item.isWire || item.materialId === 'wire');
          }
          const m = materials.find((mat) => mat.id === item.materialId);
          if (consumableType === 'ppe') return m?.category === 'PPE';
          if (consumableType === 'welding_consumable') {
            return m?.category === 'Welding Consumable';
          }
          return false;
        });
        if (!matchType) return false;
      }

      if (startDate && mr.requestedDate < startDate) return false;
      if (endDate && mr.requestedDate > endDate) return false;

      return true;
    })
    .sort((a, b) => b.requestedDate.localeCompare(a.requestedDate));
}

export function escapeCsvCell(value: string | number | undefined | null): string {
  return csvSafeCell(value, true);
}
