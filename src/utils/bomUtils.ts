import { BomItem, BomTemplate, ProcessingStageKey } from '../types';

export interface ParsedBomProcess {
  pros: string;
  hasExplicitProcess: boolean;
  isDfx: boolean;
  isFDfx: boolean;
  isCutting: boolean;
  isBending: boolean;
  isMachining: boolean;
  processLabel: string;
  routeHint: string;
  tone: 'purple' | 'blue' | 'amber' | 'teal' | 'neutral';
  activeStages: ProcessingStageKey[];
}

export function parseBomProcess(item: Pick<BomItem, 'pros' | 'category'> | null | undefined): ParsedBomProcess {
  const rawPros = (item?.pros || '').trim();
  const pros = rawPros.toUpperCase();

  const isFDfx =
    pros.includes('F DFX') ||
    pros.includes('F.DFX') ||
    pros.includes('F-DFX') ||
    pros.includes('F DXF') ||
    pros.includes('F.DXF') ||
    pros.includes('F-DXF') ||
    pros.includes('L F DFX') ||
    pros.includes('L F DXF') ||
    pros.includes('LF DFX') ||
    pros.includes('LF DXF') ||
    pros.includes('L F.DFX') ||
    pros.includes('L F.DXF') ||
    pros.includes('L-F-DFX') ||
    pros.includes('L-F-DXF') ||
    pros.startsWith('F ') ||
    pros.endsWith(' F') ||
    pros === 'F';

  const isDfx = !isFDfx && (pros.includes('DFX') || pros.includes('DXF'));
  const isBending =
    isFDfx ||
    pros.includes('BEND') ||
    pros.includes('FOLD') ||
    pros.includes('FORM') ||
    pros.includes('TEKUK') ||
    pros.includes('PERIPAT');
  const isCutting =
    isDfx ||
    isFDfx ||
    pros.includes('CUT') ||
    pros.includes('LASER') ||
    pros.includes('PLASMA') ||
    pros.includes('OXY') ||
    pros.includes('NEST') ||
    pros.includes('POTONG');
  const isMachining =
    pros.includes('DRILL') ||
    pros.includes('MACH') ||
    pros.includes('MILL') ||
    pros.includes('LATHE') ||
    pros.includes('TURN') ||
    pros.includes('BUBUT') ||
    pros.includes('TAP');

  const hasExplicitProcess =
    isCutting ||
    isBending ||
    isMachining ||
    (pros !== '' &&
      pros !== '-' &&
      pros !== '?' &&
      pros !== 'NONE' &&
      pros !== 'N/A' &&
      pros !== 'NO' &&
      pros !== '0');

  let processLabel = 'Direct';
  let routeHint = 'Direct / Stock';
  let tone: ParsedBomProcess['tone'] = 'neutral';

  if (isFDfx) {
    processLabel = rawPros || 'F DFX';
    routeHint = 'Nest · Cut · Bend';
    tone = 'purple';
  } else if (isDfx) {
    processLabel = rawPros || 'DFX';
    routeHint = 'Nest · Cut';
    tone = 'blue';
  } else if (isBending) {
    processLabel = rawPros || 'BENDING';
    routeHint = 'Bending';
    tone = 'amber';
  } else if (isMachining) {
    processLabel = rawPros || 'MACHINING';
    routeHint = 'Machining';
    tone = 'teal';
  } else if (hasExplicitProcess) {
    processLabel = rawPros;
    routeHint = 'Shop Process';
    tone = 'teal';
  }

  const activeStages: ProcessingStageKey[] = [];
  if (isCutting || isDfx || isFDfx) {
    activeStages.push('nesting', 'cnc');
  }
  if (isBending || isFDfx) {
    if (!activeStages.includes('bending')) activeStages.push('bending');
  }
  if (isMachining) {
    if (!activeStages.includes('machining')) activeStages.push('machining');
  }

  if (activeStages.length === 0) {
    activeStages.push('nesting', 'cnc');
    if (item?.category === 'plate' || item?.category === 'structural') {
      if (!activeStages.includes('bending')) activeStages.push('bending');
    }
  }

  return {
    pros,
    hasExplicitProcess,
    isDfx,
    isFDfx,
    isCutting,
    isBending,
    isMachining,
    processLabel,
    routeHint,
    tone,
    activeStages,
  };
}

export function isBinarySpreadsheetFile(fileName: string): boolean {
  const lower = (fileName || '').trim().toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.xlsm') || lower.endsWith('.xlsb');
}

export function sanitizePdfDownloadName(rawName: string): string {
  const withoutExt = (rawName || 'BOM_Export').trim().replace(/\.pdf$/i, '');
  const safe = withoutExt
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${safe || 'BOM_Export'}.pdf`;
}

export function parseBomCsvText(rawText: string): { items: BomItem[]; skippedRows: number } {
  if (!rawText || !rawText.trim()) return { items: [], skippedRows: 0 };
  const lines = rawText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { items: [], skippedRows: 0 };

  const firstLine = lines[0];
  let delimiter = ';';
  if ((firstLine.match(/;/g) || []).length >= 2) {
    delimiter = ';';
  } else if ((firstLine.match(/\t/g) || []).length >= 2) {
    delimiter = '\t';
  } else if ((firstLine.match(/,/g) || []).length >= 2) {
    delimiter = ',';
  }

  const cleanTokenStr = (val: string): string => {
    if (!val) return '';
    let s = val.trim();
    while ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      if (s.length < 2) break;
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/""/g, '"');
    if (s === '-' || s === '?' || s === 'None' || s === 'null') return '';
    return s.trim();
  };

  const parseCsvTokens = (lineStr: string): string[] => {
    const tokens: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < lineStr.length; i++) {
      const char = lineStr[i];
      if (char === '"') {
        if (inQuotes && i + 1 < lineStr.length && lineStr[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === delimiter && !inQuotes) {
        tokens.push(cleanTokenStr(current));
        current = '';
      } else {
        current += char;
      }
    }
    tokens.push(cleanTokenStr(current));
    return tokens;
  };

  let startRowIndex = 0;
  const headerTokens = parseCsvTokens(lines[0]).map((t) => t.toUpperCase().trim());

  const isHeader = headerTokens.some((h) => {
    const norm = h.replace(/[^A-Z0-9]/g, '');
    return (
      norm.includes('DRAWING') ||
      norm.includes('PART') ||
      norm.includes('REV') ||
      norm.includes('DESC') ||
      norm.includes('LENGTH') ||
      norm.includes('WDTH') ||
      norm.includes('WIDTH') ||
      norm.includes('GRADE') ||
      norm.includes('MATERIAL') ||
      norm.includes('MASS') ||
      norm.includes('QTY') ||
      norm.includes('SUB') ||
      norm.includes('PRO')
    );
  });

  const colMap = {
    partNumber: -1,
    rev: -1,
    description: -1,
    lengthMm: -1,
    widthMm: -1,
    grade: -1,
    material: -1,
    weightPerUnit: -1,
    pros: -1,
    quantity: -1,
    subAssembly: -1,
  };

  if (isHeader) {
    startRowIndex = 1;
    headerTokens.forEach((h, idx) => {
      const norm = h.replace(/[^A-Z0-9]/g, '');
      if (
        norm.includes('DRAWINGPART') ||
        norm.includes('PARTNUMBER') ||
        norm.includes('PARTNO') ||
        norm.includes('DRAWINGNO') ||
        norm.includes('PIECEMARK') ||
        norm === 'PART' ||
        norm === 'ITEMNO' ||
        norm === 'MARK'
      ) {
        colMap.partNumber = idx;
      } else if (norm === 'REV' || norm.includes('REVISION')) {
        colMap.rev = idx;
      } else if (
        norm.includes('SUBASSY') ||
        norm.includes('SUBASSEMBLY') ||
        norm.includes('ASSEMBLY') ||
        norm.includes('STAGE') ||
        norm.includes('TAHAP') ||
        norm.includes('SECTION') ||
        norm === 'SUB'
      ) {
        colMap.subAssembly = idx;
      } else if (
        norm.includes('MATERIAL') ||
        norm.includes('BAHAN') ||
        (norm.includes('MAT') && !norm.includes('FORMAT')) ||
        norm === 'SPEC' ||
        norm.includes('SPECIFICATION')
      ) {
        colMap.material = idx;
      } else if (
        (norm.includes('PARTDESC') ||
          norm.includes('PARTDESCRIPTION') ||
          norm.includes('ITEMDESC') ||
          norm.includes('DESKRIPSI') ||
          norm.includes('NAMAPART') ||
          norm.includes('COMPONENT') ||
          norm.includes('DESCRIPTION') ||
          norm.includes('DESC') ||
          norm === 'NAME' ||
          norm === 'NAMA') &&
        !norm.includes('MATERIAL') &&
        !norm.includes('MAT') &&
        !norm.includes('BAHAN')
      ) {
        colMap.description = idx;
      } else if (norm.includes('GRADE') || norm.includes('MUTU')) {
        colMap.grade = idx;
      } else if (norm.includes('LENGTH') || norm.includes('PANJANG') || norm === 'LEN' || norm === 'L') {
        colMap.lengthMm = idx;
      } else if (norm.includes('WDTH') || norm.includes('WIDTH') || norm.includes('LEBAR') || norm === 'W') {
        colMap.widthMm = idx;
      } else if (norm.includes('MASS') || norm.includes('WEIGHT') || norm.includes('BERAT') || norm === 'KG' || norm === 'MASSKG' || norm === 'WT') {
        colMap.weightPerUnit = idx;
      } else if (norm.includes('PROS') || norm.includes('PROCES') || norm.includes('PROCESS')) {
        colMap.pros = idx;
      } else if (norm.includes('QTY') || norm.includes('QUANTITY') || norm.includes('JUMLAH')) {
        colMap.quantity = idx;
      }
    });
  }

  if (colMap.partNumber === -1) colMap.partNumber = 0;
  if (colMap.description === -1) colMap.description = 2;
  if (colMap.material === -1) colMap.material = 6;
  if (colMap.quantity === -1) colMap.quantity = 9;

  const items: BomItem[] = [];
  let skippedRows = 0;

  for (let i = startRowIndex; i < lines.length; i++) {
    const rowStr = lines[i].trim();
    if (!rowStr) continue;

    const tokens = parseCsvTokens(rowStr);
    if (tokens.length < 2) {
      skippedRows++;
      continue;
    }

    const getVal = (idx: number) => (idx >= 0 && idx < tokens.length ? tokens[idx] : '').trim();

    const rawPartNo = getVal(colMap.partNumber);
    const rawRev = getVal(colMap.rev);
    const rawDesc = getVal(colMap.description);
    const rawLength = getVal(colMap.lengthMm);
    const rawWidth = getVal(colMap.widthMm);
    const rawGrade = getVal(colMap.grade);
    const rawMat = getVal(colMap.material);
    const rawWeight = getVal(colMap.weightPerUnit);
    const rawPros = getVal(colMap.pros);
    const rawQty = getVal(colMap.quantity);
    const rawSubAssy = getVal(colMap.subAssembly);

    if (!rawPartNo && !rawDesc && !rawMat) {
      skippedRows++;
      continue;
    }

    const cleanNum = (str: string) => {
      if (!str || str === '-' || str === '?' || str === 'None') return 0;
      const val = parseFloat(str.replace(',', '.'));
      return Number.isNaN(val) ? 0 : val;
    };

    const lengthNum = cleanNum(rawLength);
    const widthNum = cleanNum(rawWidth);
    const weightNum = cleanNum(rawWeight);
    let qtyNum = Math.round(cleanNum(rawQty));
    if (qtyNum <= 0) qtyNum = 1;

    const cleanGrade = rawGrade === '-' || rawGrade === '?' ? '' : rawGrade;
    const cleanRev = rawRev === '-' || rawRev === '?' ? '' : rawRev;
    const cleanPros = rawPros === '-' || rawPros === '?' ? '' : rawPros;

    let dimStr = '';
    if (lengthNum > 0 && widthNum > 0) {
      dimStr = `${lengthNum} × ${widthNum} mm`;
    } else if (lengthNum > 0) {
      dimStr = `L:${lengthNum}mm`;
    }

    const finalDesc = rawDesc || rawPartNo || 'Part Item';
    const finalMat = rawMat || (cleanGrade ? `Grade ${cleanGrade}` : 'Steel');

    let cat: BomItem['category'] = 'plate';
    const searchStr = `${finalMat} ${finalDesc} ${cleanPros}`.toUpperCase();
    if (
      searchStr.includes('PL') ||
      searchStr.includes('PLATE') ||
      searchStr.includes('DXF') ||
      searchStr.includes('AMS') ||
      searchStr.includes('HARDOX') ||
      searchStr.includes('BISALLOY') ||
      searchStr.includes('SHEET')
    ) {
      cat = 'plate';
    } else if (
      searchStr.includes('PIPE') ||
      searchStr.includes('TUBE') ||
      searchStr.includes('SQ BAR') ||
      searchStr.includes('ROUND BAR') ||
      searchStr.includes('ANGLE') ||
      searchStr.includes('CHANNEL') ||
      searchStr.includes('BEAM') ||
      searchStr.includes('RB')
    ) {
      cat = 'structural';
    } else if (
      searchStr.includes('BOLT') ||
      searchStr.includes('NUT') ||
      searchStr.includes('WASHER') ||
      searchStr.includes('PLUG') ||
      searchStr.includes('SOCKET') ||
      searchStr.includes('HEX') ||
      searchStr.includes('PIN')
    ) {
      cat = 'hardware';
    }

    items.push({
      id: 'item_' + Math.random().toString(36).slice(2, 11),
      partNumber: (rawPartNo || `PART-${items.length + 1}`).toUpperCase(),
      description: finalDesc,
      material: finalMat,
      quantity: qtyNum,
      unit: 'pcs',
      dimensions: dimStr,
      weightPerUnit: weightNum,
      totalWeight: Math.round(weightNum * qtyNum * 100) / 100,
      category: cat,
      rev: cleanRev || undefined,
      lengthMm: lengthNum > 0 ? lengthNum : undefined,
      widthMm: widthNum > 0 ? widthNum : undefined,
      grade: cleanGrade || undefined,
      pros: cleanPros || undefined,
      subAssembly: rawSubAssy || undefined,
    });
  }

  return { items, skippedRows };
}

/**
 * Safely reorders items inside the canonical template.items array using item IDs
 * so active stage filters or table sorting never swap the wrong rows.
 */
export function reorderBomItemsById(
  items: BomItem[],
  itemId: string,
  direction: 'up' | 'down',
  visibleItemIds?: string[]
): BomItem[] {
  if (!items || items.length < 2) return items;

  let neighborId: string | undefined;
  if (visibleItemIds && visibleItemIds.length > 1) {
    const visIdx = visibleItemIds.indexOf(itemId);
    if (visIdx === -1) return items;
    const targetVisIdx = direction === 'up' ? visIdx - 1 : visIdx + 1;
    if (targetVisIdx < 0 || targetVisIdx >= visibleItemIds.length) return items;
    neighborId = visibleItemIds[targetVisIdx];
  } else {
    const idx = items.findIndex((it) => it.id === itemId);
    if (idx === -1) return items;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return items;
    neighborId = items[targetIdx]?.id;
  }

  if (!neighborId) return items;
  const idxA = items.findIndex((it) => it.id === itemId);
  const idxB = items.findIndex((it) => it.id === neighborId);
  if (idxA === -1 || idxB === -1 || idxA === idxB) return items;

  const copy = [...items];
  const temp = copy[idxA];
  copy[idxA] = copy[idxB];
  copy[idxB] = temp;
  return copy;
}

export type BomZoneKey = 'floor' | 'wall' | 'canopy' | 'subframe';

export interface BomZoneSummary {
  key: BomZoneKey;
  label: string;
  weightKg: number;
  sharePct: number;
  partCount: number;
  items: BomItem[];
}

export interface BomSchematicAnalytics {
  totalWeightKg: number;
  zones: Record<BomZoneKey, BomZoneSummary>;
  frontAxlePct: number;
  rearAxlePct: number;
  hasMeasuredData: boolean;
}

export function classifyBomItemZone(item: BomItem): BomZoneKey {
  const haystack = `${item.subAssembly || ''} ${item.description || ''} ${item.partNumber || ''}`.toLowerCase();

  if (
    haystack.includes('canopy') ||
    haystack.includes('headboard') ||
    haystack.includes('cab guard') ||
    haystack.includes('front wall') ||
    haystack.includes('front plate') ||
    haystack.includes('ducktail')
  ) {
    return 'canopy';
  }

  if (
    haystack.includes('side') ||
    haystack.includes('wall') ||
    haystack.includes('rib') ||
    haystack.includes('top rail') ||
    haystack.includes('stiffener')
  ) {
    return 'wall';
  }

  if (
    haystack.includes('subframe') ||
    haystack.includes('chassis') ||
    haystack.includes('beam') ||
    haystack.includes('pivot') ||
    haystack.includes('hinge') ||
    haystack.includes('hoist') ||
    haystack.includes('hardware') ||
    haystack.includes('mount') ||
    item.category === 'hardware' ||
    item.category === 'structural'
  ) {
    return 'subframe';
  }

  return 'floor';
}

export function computeBomAnalytics(
  template: BomTemplate | null | undefined,
  activeUnits = 1
): BomSchematicAnalytics {
  const mult = Math.max(1, activeUnits || 1);
  const items = template?.items || [];

  const zoneBuckets: Record<BomZoneKey, { label: string; weightKg: number; items: BomItem[] }> = {
    floor: { label: 'Floor Bed Plate & Main Liner', weightKg: 0, items: [] },
    wall: { label: 'Side Walls & Ribs', weightKg: 0, items: [] },
    canopy: { label: 'Front Canopy & Headboard', weightKg: 0, items: [] },
    subframe: { label: 'Subframe, Beams & Hardware', weightKg: 0, items: [] },
  };

  let totalWeightKg = 0;
  items.forEach((item) => {
    if (!item) return;
    const baseWt = item.totalWeight ?? (item.quantity || 0) * (item.weightPerUnit || 0);
    const scaledWt = Math.max(0, baseWt * mult);
    const zone = classifyBomItemZone(item);
    zoneBuckets[zone].weightKg += scaledWt;
    zoneBuckets[zone].items.push(item);
    totalWeightKg += scaledWt;
  });

  const makeSummary = (key: BomZoneKey): BomZoneSummary => ({
    key,
    label: zoneBuckets[key].label,
    weightKg: Math.round(zoneBuckets[key].weightKg * 10) / 10,
    sharePct: totalWeightKg > 0 ? Math.round((zoneBuckets[key].weightKg / totalWeightKg) * 100) : 0,
    partCount: zoneBuckets[key].items.length,
    items: zoneBuckets[key].items,
  });

  const zones: Record<BomZoneKey, BomZoneSummary> = {
    floor: makeSummary('floor'),
    wall: makeSummary('wall'),
    canopy: makeSummary('canopy'),
    subframe: makeSummary('subframe'),
  };

  // Weighted center-of-gravity estimate from real zone masses:
  // canopy (~80% front bias), floor (~48% front), wall (~46% front), subframe (~34% front)
  let frontAxlePct = 0;
  let rearAxlePct = 0;
  if (totalWeightKg > 0) {
    const frontWeight =
      zoneBuckets.canopy.weightKg * 0.8 +
      zoneBuckets.floor.weightKg * 0.48 +
      zoneBuckets.wall.weightKg * 0.46 +
      zoneBuckets.subframe.weightKg * 0.34;
    frontAxlePct = Math.round((frontWeight / totalWeightKg) * 1000) / 10;
    rearAxlePct = Math.round((100 - frontAxlePct) * 10) / 10;
  }

  return {
    totalWeightKg: Math.round(totalWeightKg * 10) / 10,
    zones,
    frontAxlePct,
    rearAxlePct,
    hasMeasuredData: items.length > 0 && totalWeightKg > 0,
  };
}
