import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  BOMItemEntity,
  MaterialReservation,
  ProcessingLog,
  OffcutInventoryItem,
  CuttingMachineType,
  MaterialVarianceKPIs,
  OffcutSuggestion,
  CUTTING_MACHINES,
  RawMaterialQRData,
  SpecValidationResponse
} from '../types/materialProcessing';

export const materialRouter = Router();

const FIRESTORE_DB_ID =
  process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID || '';

let firestoreUnavailable = false;
let testFirestoreOverride: any = null;

export class FirestoreUnavailableError extends Error {
  httpStatus = 503;
  code = 'FIRESTORE_UNAVAILABLE';
  constructor(message = 'Database connection unavailable. Please verify server Firebase credentials.') {
    super(message);
    this.name = 'FirestoreUnavailableError';
  }
}

/**
 * Test-only injection helper so unit tests can verify validation, conflict handling,
 * and analytics without embedding sample records in production code.
 */
export function setAdminFirestoreForTests(mockDb: any | null) {
  testFirestoreOverride = mockDb;
  if (mockDb) {
    firestoreUnavailable = false;
  }
}

function getAdminFirestore() {
  if (testFirestoreOverride) return testFirestoreOverride;
  if (firestoreUnavailable || getApps().length === 0) return null;
  try {
    return FIRESTORE_DB_ID ? getFirestore(FIRESTORE_DB_ID) : getFirestore();
  } catch {
    return null;
  }
}

function sendRouteError(res: Response, err: any, fallbackMessage: string) {
  if (err instanceof FirestoreUnavailableError || err?.httpStatus === 503) {
    res.status(503).json({
      error: err?.message || 'Database connection unavailable.',
      code: 'FIRESTORE_UNAVAILABLE',
    });
    return;
  }
  if (err?.httpStatus === 404 || err?.httpStatus === 409) {
    res.status(err.httpStatus).json({ error: err.message });
    return;
  }
  console.error(fallbackMessage, err);
  res.status(500).json({ error: fallbackMessage });
}

function isCredentialError(err: unknown): boolean {
  const msg = String((err as any)?.message || '').toLowerCase();
  const code = String((err as any)?.code || '').toLowerCase();
  return (
    code === 'unauthenticated' ||
    msg.includes('could not load the default credentials') ||
    msg.includes('default credentials') ||
    msg.includes('unable to detect a project id')
  );
}

export const ALLOWED_MATERIAL_WRITE_ROLES = new Set([
  'admin',
  'manager',
  'coordinator',
  'project control',
  'facility maintanance',
  'facility maintenance',
  'quality control',
  'safety',
]);

const ROLE_CACHE_TTL_MS = 30_000;
const serverRoleCache = new Map<string, { role: string; expiresAt: number }>();

function inferRoleFromEmail(email?: string): string {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return 'viewer';
  if (
    normalized === 'senjayailham@gmail.com' ||
    /^(admin|ilhamsenjaya|irwanr)@(.+\.)?austinbatam\.xyz$/.test(normalized)
  ) {
    return 'admin';
  }
  if (/^(rizki|hasrad)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'manager';
  if (/^(andreas)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'coordinator';
  if (/^(facility)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'facility maintanance';
  if (/^(qc)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'quality control';
  if (/^(safety_user)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'safety';
  if (/^(pc)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return 'project control';
  return 'viewer';
}

export async function resolveServerUserRole(decodedToken: { uid?: string; email?: string }): Promise<string> {
  const uid = String(decodedToken?.uid || '').trim();
  const now = Date.now();
  if (uid) {
    const cached = serverRoleCache.get(uid);
    if (cached && cached.expiresAt > now) {
      return cached.role;
    }
  }

  let resolvedRole = '';
  const firestore = getAdminFirestore();
  if (firestore && uid) {
    try {
      const snap = await firestore.collection('users').doc(uid).get();
      if (snap.exists) {
        resolvedRole = String(snap.data()?.role || '').trim().toLowerCase();
      }
    } catch (err) {
      if (isCredentialError(err)) {
        firestoreUnavailable = true;
      } else {
        console.warn('[materialAuth] Could not read user role from Firestore:', err);
      }
    }
  }

  if (!resolvedRole) {
    resolvedRole = inferRoleFromEmail(decodedToken?.email);
  }

  if (uid) {
    serverRoleCache.set(uid, { role: resolvedRole, expiresAt: now + ROLE_CACHE_TTL_MS });
  }
  return resolvedRole;
}

export async function requireMaterialWriteRole(req: Request, res: Response, next: () => void) {
  const user = (req as any).user as { uid?: string; email?: string } | undefined;
  if (!user || !user.uid) {
    res.status(401).json({ error: 'Unauthorized: authentication required.' });
    return;
  }

  try {
    const role = await resolveServerUserRole(user);
    if (!ALLOWED_MATERIAL_WRITE_ROLES.has(role)) {
      res.status(403).json({
        error: 'Forbidden: your role does not have permission to modify shop-floor material records.',
      });
      return;
    }
    next();
  } catch (err) {
    console.error('[requireMaterialWriteRole] Authorization error:', err);
    res.status(500).json({ error: 'Failed to verify user permissions.' });
  }
}

// Production backend uses Firestore strictly (no embedded sample records).

// Helper to normalize grade strings
function normalizeGrade(g: string): string {
  if (!g) return '';
  const s = g.trim().toUpperCase().replace(/[\s\-_]/g, '');
  if (s.includes('HARDOX450')) return 'HARDOX450';
  if (s.includes('HARDOX500')) return 'HARDOX500';
  if (s.includes('BISALLOY400') || s.includes('BIS400')) return 'BISALLOY400';
  if (s.includes('BISALLOY450') || s.includes('BIS450')) return 'BISALLOY450';
  if (s.includes('SS304') || s.includes('AISI304') || s.includes('SUS304')) return 'SS304';
  if (s.includes('SS316') || s.includes('AISI316')) return 'SS316';
  if (s.includes('S355') || s.includes('S355JR')) return 'S355JR';
  if (s.includes('A36') || s.includes('SS400') || s.includes('MS')) return 'A36/SS400';
  return s;
}

// Parse Raw QR Code payload (JSON or Pipe-delimited string)
export function parseRawMaterialQR(qrString: string): RawMaterialQRData {
  const trimmed = (qrString || '').trim();
  if (!trimmed) {
    return { grade: '', thicknessMm: 0, heatNumber: '', mtcNumber: '' };
  }

  // Try JSON first
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      return {
        plateNo: obj.plateNo || obj.plateId || obj.id,
        grade: obj.grade || obj.materialGrade || obj.material || '',
        thicknessMm: Number(obj.thicknessMm || obj.thickness || 0),
        heatNumber: obj.heatNumber || obj.heatNo || '',
        mtcNumber: obj.mtcNumber || obj.mtcNo || '',
        dimensions: obj.dimensions || `${obj.lengthMm || 0}x${obj.widthMm || 0}`,
        supplier: obj.supplier,
        rawString: trimmed
      };
    } catch (e) {
      // Fallback to text parsing
    }
  }

  // Format: "AB-MAT|PLATE_NO|GRADE|THICKNESS|DIMENSIONS|HEAT_NO|MTC_NO"
  if (trimmed.includes('|')) {
    const parts = trimmed.split('|');
    if (parts.length >= 4) {
      const plateNo = parts[1] || '';
      const grade = parts[2] || '';
      const thkMatch = parts[3].match(/(\d+(\.\d+)?)/);
      const thicknessMm = thkMatch ? parseFloat(thkMatch[1]) : 0;
      const dimensions = parts[4] || '';
      const heatNumber = parts[5] || '';
      const mtcNumber = parts[6] || '';
      return {
        plateNo,
        grade,
        thicknessMm,
        dimensions,
        heatNumber,
        mtcNumber,
        rawString: trimmed
      };
    }
  }

  // Simple comma or dash delimited fallback
  const segments = trimmed.split(/[,;\t]/).map(s => s.trim());
  return {
    plateNo: segments[0] || 'RAW-STOCK',
    grade: segments[1] || '',
    thicknessMm: parseFloat(segments[2]) || 0,
    heatNumber: segments[3] || '',
    mtcNumber: segments[4] || '',
    rawString: trimmed
  };
}

/**
 * 1. Validate Scanned Raw Material QR against Work Order BOM Requirements
 * Instant Discrepancy & MTC/Heat Mismatch Detection
 */
async function loadOffcuts(): Promise<OffcutInventoryItem[]> {
  const firestore = getAdminFirestore();
  if (!firestore) {
    throw new FirestoreUnavailableError();
  }
  try {
    const snap = await firestore
      .collection('offcut_inventory')
      .orderBy('createdAt', 'desc')
      .limit(500)
      .get();
    return snap.docs.map((d: any) => ({ ...(d.data() as OffcutInventoryItem), id: d.id }));
  } catch (err) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      throw new FirestoreUnavailableError();
    }
    throw err;
  }
}

async function loadProcessingLogs(): Promise<ProcessingLog[]> {
  const firestore = getAdminFirestore();
  if (!firestore) {
    throw new FirestoreUnavailableError();
  }
  try {
    const snap = await firestore
      .collection('processing_logs')
      .orderBy('timestamp', 'desc')
      .limit(500)
      .get();
    return snap.docs.map((d: any) => ({ ...(d.data() as ProcessingLog), id: d.id }));
  } catch (err) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      throw new FirestoreUnavailableError();
    }
    throw err;
  }
}

materialRouter.post('/validate-spec', async (req: Request, res: Response) => {
  try {
    const {
      rawQrData,
      expectedGrade,
      expectedThicknessMm,
      expectedHeatNumber,
      expectedMtcNumber,
      bomItemPartNumber
    } = req.body;

    if (typeof rawQrData !== 'string' || !rawQrData.trim()) {
      res.status(400).json({ error: 'Raw material QR code data string is required.' });
      return;
    }

    const parsed = parseRawMaterialQR(rawQrData);
    const discrepancies: string[] = [];

    // 1. Grade Verification
    const expNorm = normalizeGrade(expectedGrade || '');
    const actNorm = normalizeGrade(parsed.grade);

    if (expectedGrade && expNorm && actNorm && expNorm !== actNorm) {
      discrepancies.push(
        `CRITICAL GRADE MISMATCH: Scanned "${parsed.grade}" does NOT match BOM requirement "${expectedGrade}". Cutting wrong steel will compromise structural rating!`
      );
    }

    // 2. Thickness Verification (tolerance +/- 0.5 mm)
    if (expectedThicknessMm && parsed.thicknessMm > 0) {
      const diff = Math.abs(parsed.thicknessMm - expectedThicknessMm);
      if (diff > 0.5) {
        discrepancies.push(
          `THICKNESS DISCREPANCY: Scanned ${parsed.thicknessMm}mm plate, but BOM requires ${expectedThicknessMm}mm (Delta: ${diff.toFixed(1)}mm).`
        );
      }
    }

    // 3. MTC / Heat Number Traceability Warning
    if (!parsed.heatNumber) {
      discrepancies.push('TRACEABILITY WARNING: Scanned material QR does not contain Heat / Melt Number.');
    } else if (expectedHeatNumber && parsed.heatNumber.trim().toUpperCase() !== expectedHeatNumber.trim().toUpperCase()) {
      discrepancies.push(
        `HEAT NUMBER MISMATCH: Scanned Heat #${parsed.heatNumber} differs from reserved Heat #${expectedHeatNumber}.`
      );
    }

    if (!parsed.mtcNumber) {
      discrepancies.push('QUALITY WARNING: Mill Test Certificate (MTC) number missing from raw material tag.');
    }

    // Determine status
    let status: 'MATCH' | 'MISMATCH' | 'WARNING' = 'MATCH';
    const hasCritical = discrepancies.some(d => d.includes('CRITICAL') || d.includes('MISMATCH'));
    if (hasCritical) {
      status = 'MISMATCH';
    } else if (discrepancies.length > 0) {
      status = 'WARNING';
    }

    // Query if matching reusable offcuts exist for this BOM requirement
    const allOffcuts = await loadOffcuts();
    const matchingOffcuts = allOffcuts.filter(
      o => o.status === 'available' &&
           normalizeGrade(o.materialGrade) === expNorm &&
           Math.abs(o.thicknessMm - (expectedThicknessMm || 0)) <= 0.5
    );

    const responsePayload: SpecValidationResponse = {
      isValid: status === 'MATCH',
      status,
      discrepancies,
      parsedData: parsed,
      suggestions: {
        matchingOffcutsCount: matchingOffcuts.length,
        recommendedOffcutId: matchingOffcuts[0]?.id
      }
    };

    res.json(responsePayload);
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to validate material spec');
  }
});

/**
 * 2. Record Cutting / Processing Log with Yield & Offcut Registration
 */
materialRouter.post('/process-log', async (req: Request, res: Response) => {
  try {
    const {
      workOrder,
      projectId,
      projectName,
      bomItemId,
      partNumber,
      materialGrade,
      thicknessMm,
      heatNumber,
      mtcNumber,
      machine,
      operatorId,
      operatorName,
      rawMaterialQr,
      rawMaterialPlateNo,
      rawStockWeightKg,
      goodPartsQty,
      goodPartsWeightKg,
      scrapWeightKg,
      usableOffcut, // Optional offcut generation details
      validationOverrideNote
    } = req.body;

    if (!workOrder || !partNumber || rawStockWeightKg === undefined || rawStockWeightKg === null) {
      res.status(400).json({ error: 'Missing required cutting run parameters (workOrder, partNumber, rawStockWeightKg).' });
      return;
    }

    const rawWeight = Number(rawStockWeightKg);
    if (!Number.isFinite(rawWeight) || rawWeight <= 0) {
      res.status(400).json({ error: 'rawStockWeightKg must be a finite number greater than 0.' });
      return;
    }

    const goodPartsWt = goodPartsWeightKg === undefined ? 0 : Number(goodPartsWeightKg);
    const scrapWt = scrapWeightKg === undefined ? 0 : Number(scrapWeightKg);
    const offcutWt = usableOffcut && usableOffcut.approxWeightKg !== undefined ? Number(usableOffcut.approxWeightKg) : 0;

    if (!Number.isFinite(goodPartsWt) || goodPartsWt < 0 || !Number.isFinite(scrapWt) || scrapWt < 0 || !Number.isFinite(offcutWt) || offcutWt < 0) {
      res.status(400).json({ error: 'Weight metrics (goodPartsWeightKg, scrapWeightKg, offcut approxWeightKg) must be non-negative numbers.' });
      return;
    }

    // Yield ratio formula: (Good Parts Weight + Usable Offcut Remnant Weight) / Raw Stock Weight * 100
    const yieldRatioPct = Math.min(100, Math.max(0, Number((((goodPartsWt + offcutWt) / rawWeight) * 100).toFixed(1))));
    const scrapRatioPct = Math.min(100, Math.max(0, Number(((scrapWt / rawWeight) * 100).toFixed(1))));

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const currentYear = nowDate.getFullYear();
    const logId = `CLOG-${currentYear}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const producedOffcutIds: string[] = [];

    let createdOffcut: OffcutInventoryItem | null = null;

    // Register usable offcut into offcut inventory if provided
    if (usableOffcut && Number(usableOffcut.lengthMm) > 100 && Number(usableOffcut.widthMm) > 100) {
      const offcutId = `OFC-${currentYear}-${randomUUID().slice(0, 6).toUpperCase()}`;
      producedOffcutIds.push(offcutId);

      const qrPayload = `AB-OFC|${offcutId}|${materialGrade}|${thicknessMm}|${usableOffcut.lengthMm}x${usableOffcut.widthMm}|${heatNumber || 'HT-NA'}|${mtcNumber || 'MTC-NA'}`;

      const costPerKg = Number(usableOffcut.costPerKg) > 0 ? Number(usableOffcut.costPerKg) : 38000;
      createdOffcut = {
        id: offcutId,
        qrCode: qrPayload,
        sourceWorkOrder: workOrder,
        sourceLogId: logId,
        materialGrade: materialGrade || 'Steel',
        thicknessMm: Number(thicknessMm) || 0,
        lengthMm: Number(usableOffcut.lengthMm) || 0,
        widthMm: Number(usableOffcut.widthMm) || 0,
        shape: usableOffcut.shape || 'rectangular',
        approxWeightKg: offcutWt,
        heatNumber: heatNumber || 'N/A',
        mtcNumber: mtcNumber || 'N/A',
        rackLocation: usableOffcut.rackLocation || 'RACK-BAY1-REMNANTS',
        status: 'available',
        costPerKg,
        estimatedValue: Math.round(offcutWt * costPerKg),
        createdAt: now,
        registeredBy: operatorName || 'Shop Operator',
        notes: usableOffcut.notes || `Generated from ${partNumber} cutting run`
      };
    }

    const logEntry: ProcessingLog = {
      id: logId,
      logNo: logId,
      workOrder,
      projectId: projectId || 'proj_1',
      projectName: projectName || workOrder,
      bomItemId,
      partNumber,
      materialGrade,
      thicknessMm: Number(thicknessMm) || 0,
      heatNumber: heatNumber || 'N/A',
      mtcNumber: mtcNumber || 'N/A',
      machine: (machine as CuttingMachineType) || 'cnc_plasma',
      operatorId: operatorId || 'emp_1',
      operatorName: operatorName || 'Operator',
      rawMaterialQr: rawMaterialQr || '',
      rawMaterialPlateNo: rawMaterialPlateNo || 'PL-GEN',
      rawStockWeightKg: rawWeight,
      goodPartsQty: Number(goodPartsQty) || 1,
      goodPartsWeightKg: goodPartsWt,
      scrapWeightKg: scrapWt,
      usableOffcutsCount: producedOffcutIds.length,
      usableOffcutWeightKg: offcutWt,
      yieldRatioPct,
      scrapRatioPct,
      producedOffcutIds,
      timestamp: now,
      validationStatus: validationOverrideNote ? 'mismatch_override' : 'verified',
      notes: validationOverrideNote || 'Processing run completed successfully.'
    };

    // Persist atomically to Firestore strictly (no in-memory mock fallback)
    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }
    try {
      const batch = firestore.batch();
      batch.set(firestore.collection('processing_logs').doc(logId), logEntry);
      if (createdOffcut) {
        batch.set(firestore.collection('offcut_inventory').doc(createdOffcut.id), createdOffcut);
      }
      await batch.commit();
    } catch (err) {
      if (isCredentialError(err)) {
        firestoreUnavailable = true;
        throw new FirestoreUnavailableError();
      }
      throw err;
    }

    res.json({
      success: true,
      logId,
      log: logEntry,
      createdOffcut,
      yieldRatioPct,
      scrapRatioPct
    });
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to record processing log');
  }
});

/**
 * 3. List Offcut Inventory with Filtering & Search
 */
materialRouter.get('/offcuts', async (req: Request, res: Response) => {
  try {
    const { status, grade, search, rackLocation } = req.query;

    let items = await loadOffcuts();

    if (status && typeof status === 'string' && status !== 'all') {
      items = items.filter(i => i.status.toLowerCase() === status.toLowerCase());
    }

    if (grade && typeof grade === 'string' && grade !== 'all') {
      const gNorm = normalizeGrade(grade);
      items = items.filter(i => normalizeGrade(i.materialGrade) === gNorm);
    }

    if (rackLocation && typeof rackLocation === 'string' && rackLocation !== 'all') {
      items = items.filter(i => i.rackLocation.toLowerCase().includes(rackLocation.toLowerCase()));
    }

    if (search && typeof search === 'string') {
      const q = search.toLowerCase();
      items = items.filter(i =>
        i.id.toLowerCase().includes(q) ||
        i.materialGrade.toLowerCase().includes(q) ||
        i.heatNumber.toLowerCase().includes(q) ||
        i.rackLocation.toLowerCase().includes(q) ||
        i.sourceWorkOrder.toLowerCase().includes(q)
      );
    }

    res.json({ offcuts: items, totalCount: items.length });
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to retrieve offcuts');
  }
});

/**
 * 4. Reusable Offcut Suggestion Engine
 * Prioritizes offcut inventory before cutting fresh full raw plates!
 */
materialRouter.get('/offcuts/suggest', async (req: Request, res: Response) => {
  try {
    const { grade, thicknessMm, lengthMm, widthMm, requiredQty } = req.query;

    const targetGrade = typeof grade === 'string' ? grade : '';
    const rawThk = thicknessMm !== undefined ? parseFloat(String(thicknessMm)) : 0;
    const rawLen = lengthMm !== undefined ? parseFloat(String(lengthMm)) : 0;
    const rawWid = widthMm !== undefined ? parseFloat(String(widthMm)) : 0;
    const rawQty = requiredQty !== undefined ? parseInt(String(requiredQty), 10) : 1;

    const targetThk = Number.isFinite(rawThk) ? Math.max(0, rawThk) : 0;
    const targetLen = Number.isFinite(rawLen) ? Math.max(0, rawLen) : 0;
    const targetWid = Number.isFinite(rawWid) ? Math.max(0, rawWid) : 0;
    const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;

    const normTargetGrade = normalizeGrade(targetGrade);

    const allOffcuts = await loadOffcuts();
    // Filter available offcuts with valid positive dimensions and matching grade & thickness
    const candidates = allOffcuts.filter(o => {
      if (o.status !== 'available') return false;
      if (o.lengthMm <= 0 || o.widthMm <= 0) return false;
      if (normTargetGrade && normalizeGrade(o.materialGrade) !== normTargetGrade) return false;
      if (targetThk > 0 && Math.abs(o.thicknessMm - targetThk) > 0.5) return false;

      // Check if candidate can contain at least 1 part (either orientation)
      const fitsNormal = o.lengthMm >= targetLen && o.widthMm >= targetWid;
      const fitsRotated = o.lengthMm >= targetWid && o.widthMm >= targetLen;
      return fitsNormal || fitsRotated;
    });

    // Score candidates by nesting efficiency and fit
    const suggestions: OffcutSuggestion[] = candidates.map(offcut => {
      const partArea = (targetLen * targetWid) * qty;
      const offcutArea = offcut.lengthMm * offcut.widthMm;
      const areaUtilizationPct = offcutArea > 0
        ? Math.min(100, Math.round((partArea / offcutArea) * 100))
        : 0;

      // Calculate dimensional margin
      const lenDelta = offcut.lengthMm - targetLen;
      const widDelta = offcut.widthMm - targetWid;

      // Fit score favors high utilization with minimal leftover scrap
      let fitScorePct = Math.round(areaUtilizationPct * 0.7 + (100 - Math.min(100, (lenDelta + widDelta) / 20)) * 0.3);
      if (fitScorePct > 98) fitScorePct = 98;
      if (fitScorePct < 15) fitScorePct = 15;

      // Potential cost saved vs buying/cutting a fresh prime 6000x2000mm plate
      const potentialCostSavedIdr = Math.round(offcut.approxWeightKg * offcut.costPerKg);

      return {
        offcut,
        fitScorePct,
        areaUtilizationPct,
        potentialCostSavedIdr,
        dimensionalFit: {
          lengthDeltaMm: Math.round(lenDelta),
          widthDeltaMm: Math.round(widDelta),
          sufficient: true
        }
      };
    });

    // Sort by best fit score descending
    suggestions.sort((a, b) => b.fitScorePct - a.fitScorePct);

    res.json({
      targetCriteria: {
        grade: targetGrade,
        thicknessMm: targetThk,
        lengthMm: targetLen,
        widthMm: targetWid,
        qty
      },
      matchCount: suggestions.length,
      suggestions
    });
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to compute offcut suggestions');
  }
});

/**
 * 5. Reserve Material / Offcut for a Work Order
 */
materialRouter.post('/reserve', async (req: Request, res: Response) => {
  try {
    const {
      workOrder,
      projectId,
      projectName,
      bomItemId,
      partNumber,
      sourceType,
      sourceMaterialId,
      materialGrade,
      thicknessMm,
      reservedQty,
      reservedWeightKg,
      assignedMachine,
      operatorName,
      notes
    } = req.body;

    if (!workOrder || !sourceMaterialId) {
      res.status(400).json({ error: 'workOrder and sourceMaterialId are required for reservation.' });
      return;
    }

    const nowDate = new Date();
    const reservationId = `RES-${nowDate.getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = nowDate.toISOString();

    const parsedQty = Number(reservedQty);
    const parsedWeight = Number(reservedWeightKg);
    const safeQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    const safeWeight = Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 100;

    const reservation: MaterialReservation = {
      id: reservationId,
      reservationNo: reservationId,
      workOrder,
      projectId: projectId || 'proj_1',
      projectName: projectName || workOrder,
      bomItemId: bomItemId || 'bom_item_1',
      partNumber: partNumber || 'PART-01',
      targetNestingCode: `NST-${String(workOrder).slice(-3)}`,
      sourceType: sourceType || 'prime_plate',
      sourceMaterialId,
      sourceMaterialName: `${materialGrade || 'Steel'} ${thicknessMm || 0}mm`,
      materialGrade: materialGrade || 'Steel',
      thicknessMm: Number(thicknessMm) || 0,
      reservedQty: safeQty,
      reservedWeightKg: safeWeight,
      assignedMachine: assignedMachine || 'cnc_plasma',
      operatorName: operatorName || 'Assigned Operator',
      status: 'reserved',
      reservedAt: now,
      notes
    };

    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }
    try {
      if (sourceType === 'reusable_offcut') {
        const offcutRef = firestore.collection('offcut_inventory').doc(String(sourceMaterialId));
        const resRef = firestore.collection('material_reservations').doc(reservationId);
        await firestore.runTransaction(async (tx: any) => {
          const snap = await tx.get(offcutRef);
          if (!snap.exists) {
            const e = new Error(`Offcut ${sourceMaterialId} was not found.`);
            (e as any).httpStatus = 404;
            throw e;
          }
          const data = snap.data() as OffcutInventoryItem;
          if (data.status !== 'available') {
            const e = new Error(`Offcut ${sourceMaterialId} is already ${data.status} and cannot be reserved again.`);
            (e as any).httpStatus = 409;
            throw e;
          }
          tx.update(offcutRef, {
            status: 'reserved',
            allocatedWorkOrder: workOrder,
            reservedAt: now,
          });
          tx.set(resRef, reservation);
        });
      } else {
        await firestore.collection('material_reservations').doc(reservationId).set(reservation);
      }
      res.json({ success: true, reservationId, reservation });
    } catch (err: any) {
      if (isCredentialError(err)) {
        firestoreUnavailable = true;
        throw new FirestoreUnavailableError();
      }
      throw err;
    }
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to reserve material');
  }
});

/**
 * 6. Material Variance & Yield Analytics Metrics (Recharts Data Source)
 */
materialRouter.get('/analytics/variance', async (_req: Request, res: Response) => {
  try {
    const [logs, offcuts] = await Promise.all([loadProcessingLogs(), loadOffcuts()]);
    const totalRaw = Number(logs.reduce((sum, l) => sum + (Number(l.rawStockWeightKg) || 0), 0).toFixed(1));
    const totalGood = Number(logs.reduce((sum, l) => sum + (Number(l.goodPartsWeightKg) || 0), 0).toFixed(1));
    const totalScrap = Number(logs.reduce((sum, l) => sum + (Number(l.scrapWeightKg) || 0), 0).toFixed(1));
    const totalOffcut = Number(logs.reduce((sum, l) => sum + (Number(l.usableOffcutWeightKg) || 0), 0).toFixed(1));

    const overallYield =
      totalRaw > 0 ? Number((((totalGood + totalOffcut) / totalRaw) * 100).toFixed(1)) : 0;

    // Cumulative Offcut Reuse Cost Savings & weight from actual offcut records
    const reusedOffcuts = offcuts.filter(
      (o) => o.status === 'consumed' || o.status === 'reserved'
    );
    const totalOffcutsReusedKg = Number(
      reusedOffcuts.reduce((sum, o) => sum + (Number(o.approxWeightKg) || 0), 0).toFixed(1)
    );
    const offcutSavings = Math.round(
      reusedOffcuts.reduce((sum, o) => sum + (Number(o.estimatedValue) || 0), 0)
    );

    // Machine performance metrics from actual logs only
    const machinesList: CuttingMachineType[] = ['cnc_plasma', 'fiber_laser', 'oxy_fuel', 'bandsaw'];
    const machineMetrics = machinesList.map((mType) => {
      const cfg = CUTTING_MACHINES[mType];
      const mLogs = logs.filter((l) => l.machine === mType);
      const mRaw = Number(mLogs.reduce((acc, l) => acc + (Number(l.rawStockWeightKg) || 0), 0).toFixed(1));
      const mGood = Number(mLogs.reduce((acc, l) => acc + (Number(l.goodPartsWeightKg) || 0), 0).toFixed(1));
      const mScrap = Number(mLogs.reduce((acc, l) => acc + (Number(l.scrapWeightKg) || 0), 0).toFixed(1));
      const mOffcut = Number(mLogs.reduce((acc, l) => acc + (Number(l.usableOffcutWeightKg) || 0), 0).toFixed(1));

      const yieldRatioPct =
        mRaw > 0 ? Number((((mGood + mOffcut) / mRaw) * 100).toFixed(1)) : 0;
      const scrapRatioPct =
        mRaw > 0 ? Number(((mScrap / mRaw) * 100).toFixed(1)) : 0;

      return {
        machine: mType,
        name: cfg.name,
        runsCount: mLogs.length,
        totalRawKg: mRaw,
        goodPartsKg: mGood,
        scrapKg: mScrap,
        yieldRatioPct,
        scrapRatioPct,
        targetScrapPct: cfg.benchmarkScrapRatePct,
      };
    });

    // Monthly Savings Trend aggregated from reused/reserved offcuts
    const monthBuckets = new Map<string, { offcutsReusedKg: number; savingsIdr: number }>();
    for (const o of reusedOffcuts) {
      const rawDate = (o as any).reservedAt || o.createdAt || '';
      const monthKey = typeof rawDate === 'string' && rawDate.length >= 7 ? rawDate.slice(0, 7) : 'Unknown';
      const bucket = monthBuckets.get(monthKey) || { offcutsReusedKg: 0, savingsIdr: 0 };
      bucket.offcutsReusedKg = Number((bucket.offcutsReusedKg + (Number(o.approxWeightKg) || 0)).toFixed(1));
      bucket.savingsIdr += Math.round(Number(o.estimatedValue) || 0);
      monthBuckets.set(monthKey, bucket);
    }
    const monthlySavings = Array.from(monthBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, data]) => ({ month, ...data }));

    // WO Consumption Variance aggregated from actual processing logs
    const woBuckets = new Map<
      string,
      { workOrder: string; projectName: string; rawKg: number; goodKg: number; offcutKg: number }
    >();
    for (const l of logs) {
      const wo = String(l.workOrder || 'UNASSIGNED').trim() || 'UNASSIGNED';
      const existing = woBuckets.get(wo) || {
        workOrder: wo,
        projectName: l.projectName || wo,
        rawKg: 0,
        goodKg: 0,
        offcutKg: 0,
      };
      existing.rawKg += Number(l.rawStockWeightKg) || 0;
      existing.goodKg += Number(l.goodPartsWeightKg) || 0;
      existing.offcutKg += Number(l.usableOffcutWeightKg) || 0;
      woBuckets.set(wo, existing);
    }
    const consumptionVarianceByWO = Array.from(woBuckets.values()).map((w) => {
      const actualKg = Number(w.rawKg.toFixed(1));
      const plannedKg = Number((w.goodKg + w.offcutKg).toFixed(1));
      const varianceKg = Number((actualKg - plannedKg).toFixed(1));
      const variancePct =
        plannedKg > 0 ? Number(((varianceKg / plannedKg) * 100).toFixed(1)) : 0;
      const yieldPct =
        actualKg > 0 ? Number((((w.goodKg + w.offcutKg) / actualKg) * 100).toFixed(1)) : 0;
      return {
        workOrder: w.workOrder,
        projectName: w.projectName,
        plannedKg,
        actualKg,
        varianceKg,
        variancePct,
        yieldPct,
      };
    });

    const varianceRatePct =
      totalRaw > 0 ? Number((((totalRaw - (totalGood + totalOffcut)) / totalRaw) * 100).toFixed(1)) : 0;

    const kpiResponse: MaterialVarianceKPIs = {
      overallYieldPct: overallYield,
      targetYieldPct: 90.0,
      totalRawConsumedKg: totalRaw,
      totalGoodPartsKg: totalGood,
      totalScrapKg: totalScrap,
      totalOffcutsReusedKg,
      cumulativeCostSavedIdr: offcutSavings,
      varianceRatePct,
      machineMetrics,
      monthlySavings,
      consumptionVarianceByWO,
    };

    res.json(kpiResponse);
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to compute variance analytics');
  }
});

/**
 * 7. Query Real BOM / Material Processing Items from Firestore Projects
 */
materialRouter.get('/bom-items', async (_req: Request, res: Response) => {
  try {
    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }

    const snap = await firestore.collection('projects').limit(200).get();
    const bomItems: BOMItemEntity[] = [];

    snap.forEach((docSnap: any) => {
      const proj = docSnap.data() as Record<string, any>;
      const mps = Array.isArray(proj.materialProcessing) ? proj.materialProcessing : [];
      for (const mp of mps) {
        if (!mp) continue;
        const requiredQty = Math.max(0, Number(mp.qty || mp.requiredQty || 0));
        const processedQty = Math.max(0, Number(mp.processedQty || (mp.stages?.cutting?.status === 'done' ? requiredQty : 0)));
        const lengthMm = Number(mp.lengthMm || mp.length || 0);
        const widthMm = Number(mp.widthMm || mp.width || 0);
        const thicknessMm = Number(mp.thicknessMm || mp.thickness || 0);
        const weightPerUnitKg = Number(mp.weightPerUnitKg || mp.unitWeightKg || 0);
        const totalPlannedWeightKg =
          Number(mp.totalWeightKg || mp.totalPlannedWeightKg || 0) ||
          Number((weightPerUnitKg * requiredQty).toFixed(1));

        const stageStatus = mp.stages?.cutting?.status;
        const status: BOMItemEntity['status'] =
          stageStatus === 'done'
            ? 'completed'
            : stageStatus === 'in_progress'
            ? 'in_progress'
            : 'pending';

        const rawUnit = String(mp.unit || 'pcs').toLowerCase();
        const unit: BOMItemEntity['unit'] =
          rawUnit === 'sheet' || rawUnit === 'meter' || rawUnit === 'kg'
            ? rawUnit
            : 'pcs';

        bomItems.push({
          id: String(mp.id || `${docSnap.id}_${bomItems.length}`),
          projectId: String(proj.id || docSnap.id),
          projectName: String(proj.name || mp.projectName || 'Unnamed Project'),
          workOrder: String(proj.client || mp.workOrder || ''),
          partNumber: String(mp.partNo || mp.partNumber || mp.materialName || 'PART'),
          description: String(mp.materialName || mp.description || mp.subAssembly || 'BOM Item'),
          materialGrade: String(mp.grade || mp.materialGrade || mp.spec || 'Steel'),
          thicknessMm,
          lengthMm,
          widthMm,
          nestingCode: mp.nestingCode || undefined,
          requiredQty,
          processedQty,
          unit,
          weightPerUnitKg,
          totalPlannedWeightKg,
          targetMachine: (mp.targetMachine as CuttingMachineType) || 'cnc_plasma',
          status,
          mtcRequired: Boolean(mp.mtcRequired),
          notes: mp.notes || undefined,
        });
      }
    });

    res.json({ bomItems });
  } catch (err: any) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      sendRouteError(res, new FirestoreUnavailableError(), 'Database connection unavailable.');
      return;
    }
    sendRouteError(res, err, 'Failed to load BOM items');
  }
});
