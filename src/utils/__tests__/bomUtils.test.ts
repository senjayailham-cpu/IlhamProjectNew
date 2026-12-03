import { describe, it, expect } from 'vitest';
import { BomItem, BomTemplate } from '../../types';
import {
  parseBomProcess,
  parseBomCsvText,
  reorderBomItemsById,
  computeBomAnalytics,
  sanitizePdfDownloadName,
  isBinarySpreadsheetFile,
} from '../bomUtils';

const sampleItems: BomItem[] = [
  {
    id: 'i1',
    partNumber: 'FP-001',
    description: 'Floor Plate Main',
    material: 'Hardox 450',
    quantity: 2,
    unit: 'pcs',
    weightPerUnit: 500,
    totalWeight: 1000,
    category: 'plate',
    subAssembly: 'Floor Assembly',
    pros: 'DFX',
  },
  {
    id: 'i2',
    partNumber: 'SW-002',
    description: 'Side Wall Stiffener',
    material: 'Bisalloy 400',
    quantity: 4,
    unit: 'pcs',
    weightPerUnit: 150,
    totalWeight: 600,
    category: 'plate',
    subAssembly: 'Side Wall',
    pros: 'F DFX',
  },
  {
    id: 'i3',
    partNumber: 'CN-003',
    description: 'Cab Canopy Guard',
    material: 'SS400',
    quantity: 1,
    unit: 'pcs',
    weightPerUnit: 300,
    totalWeight: 300,
    category: 'plate',
    subAssembly: 'Canopy',
    pros: '',
  },
  {
    id: 'i4',
    partNumber: 'SF-004',
    description: 'Main Subframe Pivot Beam',
    material: 'Q345B',
    quantity: 2,
    unit: 'pcs',
    weightPerUnit: 200,
    totalWeight: 400,
    category: 'structural',
    subAssembly: 'Subframe',
    pros: 'MACHINING',
  },
];

describe('bomUtils', () => {
  it('parses DFX, F DFX, and direct process flags accurately', () => {
    const fDfx = parseBomProcess({ pros: 'L F DFX', category: 'plate' });
    expect(fDfx.isFDfx).toBe(true);
    expect(fDfx.activeStages).toEqual(['nesting', 'cnc', 'bending']);
    expect(fDfx.tone).toBe('purple');

    const direct = parseBomProcess({ pros: '-', category: 'hardware' });
    expect(direct.hasExplicitProcess).toBe(false);
    expect(direct.processLabel).toBe('Direct');
  });

  it('parses semicolon CSV with REV, GRADE, LENGTH, WIDTH, PROS, SUB ASSY', () => {
    const csv = [
      "DRAWING PART NUMBER;REV;PART DESCRIPTION;LENGTH;WDTH;GRADE;MATERIAL DESCRIPTION;MASS KG;PRO'S;QTY;SUB ASSY",
      '66679;B;12T RATED LIFT LUG;265;160;350;36PL MS;7;F DFX;2;Body Assembly',
    ].join('\n');

    const { items, skippedRows } = parseBomCsvText(csv);
    expect(skippedRows).toBe(0);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      partNumber: '66679',
      rev: 'B',
      description: '12T RATED LIFT LUG',
      lengthMm: 265,
      widthMm: 160,
      grade: '350',
      material: '36PL MS',
      weightPerUnit: 7,
      quantity: 2,
      totalWeight: 14,
      pros: 'F DFX',
      subAssembly: 'Body Assembly',
    });
  });

  it('reorders items safely by ID even when a subset is visible (filtered/sorted)', () => {
    // Visible subset shows i2 and i4 only
    const reordered = reorderBomItemsById(sampleItems, 'i4', 'up', ['i2', 'i4']);
    expect(reordered.map((x) => x.id)).toEqual(['i1', 'i4', 'i3', 'i2']);
  });

  it('computes real schematic zone allocation and COG from BOM items instead of hardcoded constants', () => {
    const tpl: BomTemplate = {
      id: 'bom_1',
      name: 'Test Dump Body',
      model: 'Ultima',
      version: 'v1',
      status: 'active',
      items: sampleItems,
      totalEstWeight: 2300,
      createdBy: 'u1',
      createdByName: 'Eng',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const analytics = computeBomAnalytics(tpl, 2);
    expect(analytics.totalWeightKg).toBe(4600);
    expect(analytics.zones.floor.weightKg).toBe(2000);
    expect(analytics.zones.wall.weightKg).toBe(1200);
    expect(analytics.zones.canopy.weightKg).toBe(600);
    expect(analytics.zones.subframe.weightKg).toBe(800);
    expect(analytics.frontAxlePct + analytics.rearAxlePct).toBeCloseTo(100, 1);
  });

  it('sanitizes PDF download filenames without double .pdf.pdf extension and detects binary excel files', () => {
    expect(sanitizePdfDownloadName('GA-930E — BOM — 2026-12-02.pdf')).toBe('GA-930E_BOM_2026-12-02.pdf');
    expect(isBinarySpreadsheetFile('bom_import.xlsx')).toBe(true);
    expect(isBinarySpreadsheetFile('bom_import.csv')).toBe(false);
  });
});
