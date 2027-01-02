// src/server/app.ts
import express from "express";
import { GoogleGenAI } from "@google/genai";
import { initializeApp, getApps as getApps3, cert } from "firebase-admin/app";
import { getAuth as getAuth2 } from "firebase-admin/auth";
import rateLimit from "express-rate-limit";

// src/server/materialRoutes.ts
import { Router } from "express";
import { randomUUID } from "crypto";
import { getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

// src/types/materialProcessing.ts
var CUTTING_MACHINES = {
  cnc_plasma: {
    id: "cnc_plasma",
    name: "CNC Plasma Koike Master",
    code: "PLAS-01",
    bedSize: "12000 x 3000 mm",
    maxThicknessMm: 40,
    hourlyRateIdr: 45e4,
    benchmarkScrapRatePct: 7
  },
  fiber_laser: {
    id: "fiber_laser",
    name: "High-Power Fiber Laser 6kW",
    code: "LAS-02",
    bedSize: "6000 x 2000 mm",
    maxThicknessMm: 25,
    hourlyRateIdr: 65e4,
    benchmarkScrapRatePct: 3.5
  },
  oxy_fuel: {
    id: "oxy_fuel",
    name: "Heavy Duty Multi-Torch Oxy-Fuel",
    code: "OXY-01",
    bedSize: "14000 x 3500 mm",
    maxThicknessMm: 150,
    hourlyRateIdr: 38e4,
    benchmarkScrapRatePct: 8.5
  },
  bandsaw: {
    id: "bandsaw",
    name: "Horizontal Bandsaw Hyd-Mech",
    code: "SAW-01",
    bedSize: "Pipe & Beam Gantry",
    maxThicknessMm: 300,
    hourlyRateIdr: 22e4,
    benchmarkScrapRatePct: 2
  }
};

// src/server/materialRoutes.ts
var materialRouter = Router();
var FIRESTORE_DB_ID = process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID || "";
var firestoreUnavailable = false;
var testFirestoreOverride = null;
var FirestoreUnavailableError = class extends Error {
  constructor(message = "Database connection unavailable. Please verify server Firebase credentials.") {
    super(message);
    this.httpStatus = 503;
    this.code = "FIRESTORE_UNAVAILABLE";
    this.name = "FirestoreUnavailableError";
  }
};
function getAdminFirestore() {
  if (testFirestoreOverride) return testFirestoreOverride;
  if (firestoreUnavailable || getApps().length === 0) return null;
  try {
    return FIRESTORE_DB_ID ? getFirestore(FIRESTORE_DB_ID) : getFirestore();
  } catch {
    return null;
  }
}
function sendRouteError(res, err, fallbackMessage) {
  if (err instanceof FirestoreUnavailableError || err?.httpStatus === 503) {
    res.status(503).json({
      error: err?.message || "Database connection unavailable.",
      code: "FIRESTORE_UNAVAILABLE"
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
function isCredentialError(err) {
  const msg = String(err?.message || "").toLowerCase();
  const code = String(err?.code || "").toLowerCase();
  return code === "unauthenticated" || msg.includes("could not load the default credentials") || msg.includes("default credentials") || msg.includes("unable to detect a project id");
}
var ALLOWED_MATERIAL_WRITE_ROLES = /* @__PURE__ */ new Set([
  "admin",
  "manager",
  "coordinator",
  "project control",
  "facility maintanance",
  "facility maintenance",
  "quality control",
  "safety"
]);
var ROLE_CACHE_TTL_MS = 3e4;
var serverRoleCache = /* @__PURE__ */ new Map();
function inferRoleFromEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return "viewer";
  if (normalized === "senjayailham@gmail.com" || /^(admin|ilhamsenjaya|irwanr)@(.+\.)?austinbatam\.xyz$/.test(normalized)) {
    return "admin";
  }
  if (/^(rizki|hasrad)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "manager";
  if (/^(andreas)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "coordinator";
  if (/^(facility)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "facility maintanance";
  if (/^(qc)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "quality control";
  if (/^(safety_user)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "safety";
  if (/^(pc)@(.+\.)?austinbatam\.xyz$/.test(normalized)) return "project control";
  return "viewer";
}
async function resolveServerUserRole(decodedToken) {
  const uid = String(decodedToken?.uid || "").trim();
  const now = Date.now();
  if (uid) {
    const cached = serverRoleCache.get(uid);
    if (cached && cached.expiresAt > now) {
      return cached.role;
    }
  }
  let resolvedRole = "";
  const firestore = getAdminFirestore();
  if (firestore && uid) {
    try {
      const snap = await firestore.collection("users").doc(uid).get();
      if (snap.exists) {
        resolvedRole = String(snap.data()?.role || "").trim().toLowerCase();
      }
    } catch (err) {
      if (isCredentialError(err)) {
        firestoreUnavailable = true;
      } else {
        console.warn("[materialAuth] Could not read user role from Firestore:", err);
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
async function requireMaterialWriteRole(req, res, next) {
  const user = req.user;
  if (!user || !user.uid) {
    res.status(401).json({ error: "Unauthorized: authentication required." });
    return;
  }
  try {
    const role = await resolveServerUserRole(user);
    if (!ALLOWED_MATERIAL_WRITE_ROLES.has(role)) {
      res.status(403).json({
        error: "Forbidden: your role does not have permission to modify shop-floor material records."
      });
      return;
    }
    next();
  } catch (err) {
    console.error("[requireMaterialWriteRole] Authorization error:", err);
    res.status(500).json({ error: "Failed to verify user permissions." });
  }
}
function normalizeGrade(g) {
  if (!g) return "";
  const s = g.trim().toUpperCase().replace(/[\s\-_]/g, "");
  if (s.includes("HARDOX450")) return "HARDOX450";
  if (s.includes("HARDOX500")) return "HARDOX500";
  if (s.includes("BISALLOY400") || s.includes("BIS400")) return "BISALLOY400";
  if (s.includes("BISALLOY450") || s.includes("BIS450")) return "BISALLOY450";
  if (s.includes("SS304") || s.includes("AISI304") || s.includes("SUS304")) return "SS304";
  if (s.includes("SS316") || s.includes("AISI316")) return "SS316";
  if (s.includes("S355") || s.includes("S355JR")) return "S355JR";
  if (s.includes("A36") || s.includes("SS400") || s.includes("MS")) return "A36/SS400";
  return s;
}
function parseRawMaterialQR(qrString) {
  const trimmed = (qrString || "").trim();
  if (!trimmed) {
    return { grade: "", thicknessMm: 0, heatNumber: "", mtcNumber: "" };
  }
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed);
      return {
        plateNo: obj.plateNo || obj.plateId || obj.id,
        grade: obj.grade || obj.materialGrade || obj.material || "",
        thicknessMm: Number(obj.thicknessMm || obj.thickness || 0),
        heatNumber: obj.heatNumber || obj.heatNo || "",
        mtcNumber: obj.mtcNumber || obj.mtcNo || "",
        dimensions: obj.dimensions || `${obj.lengthMm || 0}x${obj.widthMm || 0}`,
        supplier: obj.supplier,
        rawString: trimmed
      };
    } catch (e) {
    }
  }
  if (trimmed.includes("|")) {
    const parts = trimmed.split("|");
    if (parts.length >= 4) {
      const plateNo = parts[1] || "";
      const grade = parts[2] || "";
      const thkMatch = parts[3].match(/(\d+(\.\d+)?)/);
      const thicknessMm = thkMatch ? parseFloat(thkMatch[1]) : 0;
      const dimensions = parts[4] || "";
      const heatNumber = parts[5] || "";
      const mtcNumber = parts[6] || "";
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
  const segments = trimmed.split(/[,;\t]/).map((s) => s.trim());
  return {
    plateNo: segments[0] || "RAW-STOCK",
    grade: segments[1] || "",
    thicknessMm: parseFloat(segments[2]) || 0,
    heatNumber: segments[3] || "",
    mtcNumber: segments[4] || "",
    rawString: trimmed
  };
}
async function loadOffcuts() {
  const firestore = getAdminFirestore();
  if (!firestore) {
    throw new FirestoreUnavailableError();
  }
  try {
    const snap = await firestore.collection("offcut_inventory").orderBy("createdAt", "desc").limit(500).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch (err) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      throw new FirestoreUnavailableError();
    }
    throw err;
  }
}
async function loadProcessingLogs() {
  const firestore = getAdminFirestore();
  if (!firestore) {
    throw new FirestoreUnavailableError();
  }
  try {
    const snap = await firestore.collection("processing_logs").orderBy("timestamp", "desc").limit(500).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  } catch (err) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      throw new FirestoreUnavailableError();
    }
    throw err;
  }
}
materialRouter.post("/validate-spec", async (req, res) => {
  try {
    const {
      rawQrData,
      expectedGrade,
      expectedThicknessMm,
      expectedHeatNumber,
      expectedMtcNumber,
      bomItemPartNumber
    } = req.body;
    if (typeof rawQrData !== "string" || !rawQrData.trim()) {
      res.status(400).json({ error: "Raw material QR code data string is required." });
      return;
    }
    const parsed = parseRawMaterialQR(rawQrData);
    const discrepancies = [];
    const expNorm = normalizeGrade(expectedGrade || "");
    const actNorm = normalizeGrade(parsed.grade);
    if (expectedGrade && expNorm && actNorm && expNorm !== actNorm) {
      discrepancies.push(
        `CRITICAL GRADE MISMATCH: Scanned "${parsed.grade}" does NOT match BOM requirement "${expectedGrade}". Cutting wrong steel will compromise structural rating!`
      );
    }
    if (expectedThicknessMm && parsed.thicknessMm > 0) {
      const diff = Math.abs(parsed.thicknessMm - expectedThicknessMm);
      if (diff > 0.5) {
        discrepancies.push(
          `THICKNESS DISCREPANCY: Scanned ${parsed.thicknessMm}mm plate, but BOM requires ${expectedThicknessMm}mm (Delta: ${diff.toFixed(1)}mm).`
        );
      }
    }
    if (!parsed.heatNumber) {
      discrepancies.push("TRACEABILITY WARNING: Scanned material QR does not contain Heat / Melt Number.");
    } else if (expectedHeatNumber && parsed.heatNumber.trim().toUpperCase() !== expectedHeatNumber.trim().toUpperCase()) {
      discrepancies.push(
        `HEAT NUMBER MISMATCH: Scanned Heat #${parsed.heatNumber} differs from reserved Heat #${expectedHeatNumber}.`
      );
    }
    if (!parsed.mtcNumber) {
      discrepancies.push("QUALITY WARNING: Mill Test Certificate (MTC) number missing from raw material tag.");
    }
    let status = "MATCH";
    const hasCritical = discrepancies.some((d) => d.includes("CRITICAL") || d.includes("MISMATCH"));
    if (hasCritical) {
      status = "MISMATCH";
    } else if (discrepancies.length > 0) {
      status = "WARNING";
    }
    const allOffcuts = await loadOffcuts();
    const matchingOffcuts = allOffcuts.filter(
      (o) => o.status === "available" && normalizeGrade(o.materialGrade) === expNorm && Math.abs(o.thicknessMm - (expectedThicknessMm || 0)) <= 0.5
    );
    const responsePayload = {
      isValid: status === "MATCH",
      status,
      discrepancies,
      parsedData: parsed,
      suggestions: {
        matchingOffcutsCount: matchingOffcuts.length,
        recommendedOffcutId: matchingOffcuts[0]?.id
      }
    };
    res.json(responsePayload);
  } catch (err) {
    sendRouteError(res, err, "Failed to validate material spec");
  }
});
materialRouter.post("/process-log", async (req, res) => {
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
      usableOffcut,
      // Optional offcut generation details
      validationOverrideNote
    } = req.body;
    if (!workOrder || !partNumber || rawStockWeightKg === void 0 || rawStockWeightKg === null) {
      res.status(400).json({ error: "Missing required cutting run parameters (workOrder, partNumber, rawStockWeightKg)." });
      return;
    }
    const rawWeight = Number(rawStockWeightKg);
    if (!Number.isFinite(rawWeight) || rawWeight <= 0) {
      res.status(400).json({ error: "rawStockWeightKg must be a finite number greater than 0." });
      return;
    }
    const goodPartsWt = goodPartsWeightKg === void 0 ? 0 : Number(goodPartsWeightKg);
    const scrapWt = scrapWeightKg === void 0 ? 0 : Number(scrapWeightKg);
    const offcutWt = usableOffcut && usableOffcut.approxWeightKg !== void 0 ? Number(usableOffcut.approxWeightKg) : 0;
    if (!Number.isFinite(goodPartsWt) || goodPartsWt < 0 || !Number.isFinite(scrapWt) || scrapWt < 0 || !Number.isFinite(offcutWt) || offcutWt < 0) {
      res.status(400).json({ error: "Weight metrics (goodPartsWeightKg, scrapWeightKg, offcut approxWeightKg) must be non-negative numbers." });
      return;
    }
    const yieldRatioPct = Math.min(100, Math.max(0, Number(((goodPartsWt + offcutWt) / rawWeight * 100).toFixed(1))));
    const scrapRatioPct = Math.min(100, Math.max(0, Number((scrapWt / rawWeight * 100).toFixed(1))));
    const nowDate = /* @__PURE__ */ new Date();
    const now = nowDate.toISOString();
    const currentYear = nowDate.getFullYear();
    const logId = `CLOG-${currentYear}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const producedOffcutIds = [];
    let createdOffcut = null;
    if (usableOffcut && Number(usableOffcut.lengthMm) > 100 && Number(usableOffcut.widthMm) > 100) {
      const offcutId = `OFC-${currentYear}-${randomUUID().slice(0, 6).toUpperCase()}`;
      producedOffcutIds.push(offcutId);
      const qrPayload = `AB-OFC|${offcutId}|${materialGrade}|${thicknessMm}|${usableOffcut.lengthMm}x${usableOffcut.widthMm}|${heatNumber || "HT-NA"}|${mtcNumber || "MTC-NA"}`;
      const costPerKg = Number(usableOffcut.costPerKg) > 0 ? Number(usableOffcut.costPerKg) : 38e3;
      createdOffcut = {
        id: offcutId,
        qrCode: qrPayload,
        sourceWorkOrder: workOrder,
        sourceLogId: logId,
        materialGrade: materialGrade || "Steel",
        thicknessMm: Number(thicknessMm) || 0,
        lengthMm: Number(usableOffcut.lengthMm) || 0,
        widthMm: Number(usableOffcut.widthMm) || 0,
        shape: usableOffcut.shape || "rectangular",
        approxWeightKg: offcutWt,
        heatNumber: heatNumber || "N/A",
        mtcNumber: mtcNumber || "N/A",
        rackLocation: usableOffcut.rackLocation || "RACK-BAY1-REMNANTS",
        status: "available",
        costPerKg,
        estimatedValue: Math.round(offcutWt * costPerKg),
        createdAt: now,
        registeredBy: operatorName || "Shop Operator",
        notes: usableOffcut.notes || `Generated from ${partNumber} cutting run`
      };
    }
    const logEntry = {
      id: logId,
      logNo: logId,
      workOrder,
      projectId: projectId || "proj_1",
      projectName: projectName || workOrder,
      bomItemId,
      partNumber,
      materialGrade,
      thicknessMm: Number(thicknessMm) || 0,
      heatNumber: heatNumber || "N/A",
      mtcNumber: mtcNumber || "N/A",
      machine: machine || "cnc_plasma",
      operatorId: operatorId || "emp_1",
      operatorName: operatorName || "Operator",
      rawMaterialQr: rawMaterialQr || "",
      rawMaterialPlateNo: rawMaterialPlateNo || "PL-GEN",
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
      validationStatus: validationOverrideNote ? "mismatch_override" : "verified",
      notes: validationOverrideNote || "Processing run completed successfully."
    };
    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }
    try {
      const batch = firestore.batch();
      batch.set(firestore.collection("processing_logs").doc(logId), logEntry);
      if (createdOffcut) {
        batch.set(firestore.collection("offcut_inventory").doc(createdOffcut.id), createdOffcut);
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
  } catch (err) {
    sendRouteError(res, err, "Failed to record processing log");
  }
});
materialRouter.get("/offcuts", async (req, res) => {
  try {
    const { status, grade, search, rackLocation } = req.query;
    let items = await loadOffcuts();
    if (status && typeof status === "string" && status !== "all") {
      items = items.filter((i) => i.status.toLowerCase() === status.toLowerCase());
    }
    if (grade && typeof grade === "string" && grade !== "all") {
      const gNorm = normalizeGrade(grade);
      items = items.filter((i) => normalizeGrade(i.materialGrade) === gNorm);
    }
    if (rackLocation && typeof rackLocation === "string" && rackLocation !== "all") {
      items = items.filter((i) => i.rackLocation.toLowerCase().includes(rackLocation.toLowerCase()));
    }
    if (search && typeof search === "string") {
      const q = search.toLowerCase();
      items = items.filter(
        (i) => i.id.toLowerCase().includes(q) || i.materialGrade.toLowerCase().includes(q) || i.heatNumber.toLowerCase().includes(q) || i.rackLocation.toLowerCase().includes(q) || i.sourceWorkOrder.toLowerCase().includes(q)
      );
    }
    res.json({ offcuts: items, totalCount: items.length });
  } catch (err) {
    sendRouteError(res, err, "Failed to retrieve offcuts");
  }
});
materialRouter.get("/offcuts/suggest", async (req, res) => {
  try {
    const { grade, thicknessMm, lengthMm, widthMm, requiredQty } = req.query;
    const targetGrade = typeof grade === "string" ? grade : "";
    const rawThk = thicknessMm !== void 0 ? parseFloat(String(thicknessMm)) : 0;
    const rawLen = lengthMm !== void 0 ? parseFloat(String(lengthMm)) : 0;
    const rawWid = widthMm !== void 0 ? parseFloat(String(widthMm)) : 0;
    const rawQty = requiredQty !== void 0 ? parseInt(String(requiredQty), 10) : 1;
    const targetThk = Number.isFinite(rawThk) ? Math.max(0, rawThk) : 0;
    const targetLen = Number.isFinite(rawLen) ? Math.max(0, rawLen) : 0;
    const targetWid = Number.isFinite(rawWid) ? Math.max(0, rawWid) : 0;
    const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
    const normTargetGrade = normalizeGrade(targetGrade);
    const allOffcuts = await loadOffcuts();
    const candidates = allOffcuts.filter((o) => {
      if (o.status !== "available") return false;
      if (o.lengthMm <= 0 || o.widthMm <= 0) return false;
      if (normTargetGrade && normalizeGrade(o.materialGrade) !== normTargetGrade) return false;
      if (targetThk > 0 && Math.abs(o.thicknessMm - targetThk) > 0.5) return false;
      const fitsNormal = o.lengthMm >= targetLen && o.widthMm >= targetWid;
      const fitsRotated = o.lengthMm >= targetWid && o.widthMm >= targetLen;
      return fitsNormal || fitsRotated;
    });
    const suggestions = candidates.map((offcut) => {
      const partArea = targetLen * targetWid * qty;
      const offcutArea = offcut.lengthMm * offcut.widthMm;
      const areaUtilizationPct = offcutArea > 0 ? Math.min(100, Math.round(partArea / offcutArea * 100)) : 0;
      const lenDelta = offcut.lengthMm - targetLen;
      const widDelta = offcut.widthMm - targetWid;
      let fitScorePct = Math.round(areaUtilizationPct * 0.7 + (100 - Math.min(100, (lenDelta + widDelta) / 20)) * 0.3);
      if (fitScorePct > 98) fitScorePct = 98;
      if (fitScorePct < 15) fitScorePct = 15;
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
  } catch (err) {
    sendRouteError(res, err, "Failed to compute offcut suggestions");
  }
});
materialRouter.post("/reserve", async (req, res) => {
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
      res.status(400).json({ error: "workOrder and sourceMaterialId are required for reservation." });
      return;
    }
    const nowDate = /* @__PURE__ */ new Date();
    const reservationId = `RES-${nowDate.getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const now = nowDate.toISOString();
    const parsedQty = Number(reservedQty);
    const parsedWeight = Number(reservedWeightKg);
    const safeQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    const safeWeight = Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 100;
    const reservation = {
      id: reservationId,
      reservationNo: reservationId,
      workOrder,
      projectId: projectId || "proj_1",
      projectName: projectName || workOrder,
      bomItemId: bomItemId || "bom_item_1",
      partNumber: partNumber || "PART-01",
      targetNestingCode: `NST-${String(workOrder).slice(-3)}`,
      sourceType: sourceType || "prime_plate",
      sourceMaterialId,
      sourceMaterialName: `${materialGrade || "Steel"} ${thicknessMm || 0}mm`,
      materialGrade: materialGrade || "Steel",
      thicknessMm: Number(thicknessMm) || 0,
      reservedQty: safeQty,
      reservedWeightKg: safeWeight,
      assignedMachine: assignedMachine || "cnc_plasma",
      operatorName: operatorName || "Assigned Operator",
      status: "reserved",
      reservedAt: now,
      notes
    };
    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }
    try {
      if (sourceType === "reusable_offcut") {
        const offcutRef = firestore.collection("offcut_inventory").doc(String(sourceMaterialId));
        const resRef = firestore.collection("material_reservations").doc(reservationId);
        await firestore.runTransaction(async (tx) => {
          const snap = await tx.get(offcutRef);
          if (!snap.exists) {
            const e = new Error(`Offcut ${sourceMaterialId} was not found.`);
            e.httpStatus = 404;
            throw e;
          }
          const data = snap.data();
          if (data.status !== "available") {
            const e = new Error(`Offcut ${sourceMaterialId} is already ${data.status} and cannot be reserved again.`);
            e.httpStatus = 409;
            throw e;
          }
          tx.update(offcutRef, {
            status: "reserved",
            allocatedWorkOrder: workOrder,
            reservedAt: now
          });
          tx.set(resRef, reservation);
        });
      } else {
        await firestore.collection("material_reservations").doc(reservationId).set(reservation);
      }
      res.json({ success: true, reservationId, reservation });
    } catch (err) {
      if (isCredentialError(err)) {
        firestoreUnavailable = true;
        throw new FirestoreUnavailableError();
      }
      throw err;
    }
  } catch (err) {
    sendRouteError(res, err, "Failed to reserve material");
  }
});
materialRouter.get("/analytics/variance", async (_req, res) => {
  try {
    const [logs, offcuts] = await Promise.all([loadProcessingLogs(), loadOffcuts()]);
    const totalRaw = Number(logs.reduce((sum, l) => sum + (Number(l.rawStockWeightKg) || 0), 0).toFixed(1));
    const totalGood = Number(logs.reduce((sum, l) => sum + (Number(l.goodPartsWeightKg) || 0), 0).toFixed(1));
    const totalScrap = Number(logs.reduce((sum, l) => sum + (Number(l.scrapWeightKg) || 0), 0).toFixed(1));
    const totalOffcut = Number(logs.reduce((sum, l) => sum + (Number(l.usableOffcutWeightKg) || 0), 0).toFixed(1));
    const overallYield = totalRaw > 0 ? Number(((totalGood + totalOffcut) / totalRaw * 100).toFixed(1)) : 0;
    const reusedOffcuts = offcuts.filter(
      (o) => o.status === "consumed" || o.status === "reserved"
    );
    const totalOffcutsReusedKg = Number(
      reusedOffcuts.reduce((sum, o) => sum + (Number(o.approxWeightKg) || 0), 0).toFixed(1)
    );
    const offcutSavings = Math.round(
      reusedOffcuts.reduce((sum, o) => sum + (Number(o.estimatedValue) || 0), 0)
    );
    const machinesList = ["cnc_plasma", "fiber_laser", "oxy_fuel", "bandsaw"];
    const machineMetrics = machinesList.map((mType) => {
      const cfg = CUTTING_MACHINES[mType];
      const mLogs = logs.filter((l) => l.machine === mType);
      const mRaw = Number(mLogs.reduce((acc, l) => acc + (Number(l.rawStockWeightKg) || 0), 0).toFixed(1));
      const mGood = Number(mLogs.reduce((acc, l) => acc + (Number(l.goodPartsWeightKg) || 0), 0).toFixed(1));
      const mScrap = Number(mLogs.reduce((acc, l) => acc + (Number(l.scrapWeightKg) || 0), 0).toFixed(1));
      const mOffcut = Number(mLogs.reduce((acc, l) => acc + (Number(l.usableOffcutWeightKg) || 0), 0).toFixed(1));
      const yieldRatioPct = mRaw > 0 ? Number(((mGood + mOffcut) / mRaw * 100).toFixed(1)) : 0;
      const scrapRatioPct = mRaw > 0 ? Number((mScrap / mRaw * 100).toFixed(1)) : 0;
      return {
        machine: mType,
        name: cfg.name,
        runsCount: mLogs.length,
        totalRawKg: mRaw,
        goodPartsKg: mGood,
        scrapKg: mScrap,
        yieldRatioPct,
        scrapRatioPct,
        targetScrapPct: cfg.benchmarkScrapRatePct
      };
    });
    const monthBuckets = /* @__PURE__ */ new Map();
    for (const o of reusedOffcuts) {
      const rawDate = o.reservedAt || o.createdAt || "";
      const monthKey = typeof rawDate === "string" && rawDate.length >= 7 ? rawDate.slice(0, 7) : "Unknown";
      const bucket = monthBuckets.get(monthKey) || { offcutsReusedKg: 0, savingsIdr: 0 };
      bucket.offcutsReusedKg = Number((bucket.offcutsReusedKg + (Number(o.approxWeightKg) || 0)).toFixed(1));
      bucket.savingsIdr += Math.round(Number(o.estimatedValue) || 0);
      monthBuckets.set(monthKey, bucket);
    }
    const monthlySavings = Array.from(monthBuckets.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, data]) => ({ month, ...data }));
    const woBuckets = /* @__PURE__ */ new Map();
    for (const l of logs) {
      const wo = String(l.workOrder || "UNASSIGNED").trim() || "UNASSIGNED";
      const existing = woBuckets.get(wo) || {
        workOrder: wo,
        projectName: l.projectName || wo,
        rawKg: 0,
        goodKg: 0,
        offcutKg: 0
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
      const variancePct = plannedKg > 0 ? Number((varianceKg / plannedKg * 100).toFixed(1)) : 0;
      const yieldPct = actualKg > 0 ? Number(((w.goodKg + w.offcutKg) / actualKg * 100).toFixed(1)) : 0;
      return {
        workOrder: w.workOrder,
        projectName: w.projectName,
        plannedKg,
        actualKg,
        varianceKg,
        variancePct,
        yieldPct
      };
    });
    const varianceRatePct = totalRaw > 0 ? Number(((totalRaw - (totalGood + totalOffcut)) / totalRaw * 100).toFixed(1)) : 0;
    const kpiResponse = {
      overallYieldPct: overallYield,
      targetYieldPct: 90,
      totalRawConsumedKg: totalRaw,
      totalGoodPartsKg: totalGood,
      totalScrapKg: totalScrap,
      totalOffcutsReusedKg,
      cumulativeCostSavedIdr: offcutSavings,
      varianceRatePct,
      machineMetrics,
      monthlySavings,
      consumptionVarianceByWO
    };
    res.json(kpiResponse);
  } catch (err) {
    sendRouteError(res, err, "Failed to compute variance analytics");
  }
});
materialRouter.get("/bom-items", async (_req, res) => {
  try {
    const firestore = getAdminFirestore();
    if (!firestore) {
      throw new FirestoreUnavailableError();
    }
    const snap = await firestore.collection("projects").limit(200).get();
    const bomItems = [];
    snap.forEach((docSnap) => {
      const proj = docSnap.data();
      const mps = Array.isArray(proj.materialProcessing) ? proj.materialProcessing : [];
      for (const mp of mps) {
        if (!mp) continue;
        const requiredQty = Math.max(0, Number(mp.qty || mp.requiredQty || 0));
        const processedQty = Math.max(0, Number(mp.processedQty || (mp.stages?.cutting?.status === "done" ? requiredQty : 0)));
        const lengthMm = Number(mp.lengthMm || mp.length || 0);
        const widthMm = Number(mp.widthMm || mp.width || 0);
        const thicknessMm = Number(mp.thicknessMm || mp.thickness || 0);
        const weightPerUnitKg = Number(mp.weightPerUnitKg || mp.unitWeightKg || 0);
        const totalPlannedWeightKg = Number(mp.totalWeightKg || mp.totalPlannedWeightKg || 0) || Number((weightPerUnitKg * requiredQty).toFixed(1));
        const stageStatus = mp.stages?.cutting?.status;
        const status = stageStatus === "done" ? "completed" : stageStatus === "in_progress" ? "in_progress" : "pending";
        const rawUnit = String(mp.unit || "pcs").toLowerCase();
        const unit = rawUnit === "sheet" || rawUnit === "meter" || rawUnit === "kg" ? rawUnit : "pcs";
        bomItems.push({
          id: String(mp.id || `${docSnap.id}_${bomItems.length}`),
          projectId: String(proj.id || docSnap.id),
          projectName: String(proj.name || mp.projectName || "Unnamed Project"),
          workOrder: String(proj.client || mp.workOrder || ""),
          partNumber: String(mp.partNo || mp.partNumber || mp.materialName || "PART"),
          description: String(mp.materialName || mp.description || mp.subAssembly || "BOM Item"),
          materialGrade: String(mp.grade || mp.materialGrade || mp.spec || "Steel"),
          thicknessMm,
          lengthMm,
          widthMm,
          nestingCode: mp.nestingCode || void 0,
          requiredQty,
          processedQty,
          unit,
          weightPerUnitKg,
          totalPlannedWeightKg,
          targetMachine: mp.targetMachine || "cnc_plasma",
          status,
          mtcRequired: Boolean(mp.mtcRequired),
          notes: mp.notes || void 0
        });
      }
    });
    res.json({ bomItems });
  } catch (err) {
    if (isCredentialError(err)) {
      firestoreUnavailable = true;
      sendRouteError(res, new FirestoreUnavailableError(), "Database connection unavailable.");
      return;
    }
    sendRouteError(res, err, "Failed to load BOM items");
  }
});

// src/server/adminUserRoutes.ts
import { Router as Router2 } from "express";
import { getApps as getApps2 } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore as getFirestore2 } from "firebase-admin/firestore";
var adminUserRouter = Router2();
var FIRESTORE_DB_ID2 = process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID || "";
var PORTAL_DOMAIN_DB_ID = (FIRESTORE_DB_ID2 || "default").toLowerCase();
var ALLOWED_ROLES = /* @__PURE__ */ new Set([
  "admin",
  "manager",
  "coordinator",
  "viewer",
  "facility maintanance",
  "facility maintenance",
  "quality control",
  "safety",
  "project control"
]);
var PORTAL_ID_REGEX = /^[a-z0-9_-]{2,50}$/;
var testDepsOverride = null;
function getAdminServices() {
  if (testDepsOverride?.auth && testDepsOverride?.firestore) {
    return { adminAuth: testDepsOverride.auth, adminDb: testDepsOverride.firestore };
  }
  if (getApps2().length === 0) {
    return { adminAuth: null, adminDb: null };
  }
  try {
    const adminAuth = getAuth();
    const adminDb = FIRESTORE_DB_ID2 ? getFirestore2(FIRESTORE_DB_ID2) : getFirestore2();
    return { adminAuth, adminDb };
  } catch {
    return { adminAuth: null, adminDb: null };
  }
}
function buildPortalEmail(portalId) {
  return `${portalId.toLowerCase()}@${PORTAL_DOMAIN_DB_ID}.austinbatam.xyz`;
}
async function requireAdminRole(req, res, next) {
  const user = req.user;
  if (!user || !user.uid) {
    res.status(401).json({ error: "Unauthorized: authentication required." });
    return;
  }
  try {
    const role = await resolveServerUserRole(user);
    if (role !== "admin") {
      res.status(403).json({ error: "Forbidden: administrator access is required." });
      return;
    }
    next();
  } catch (err) {
    console.error("[requireAdminRole] Error verifying admin role:", err);
    res.status(500).json({ error: "Failed to verify administrator permissions." });
  }
}
adminUserRouter.use(requireAdminRole);
adminUserRouter.post("/users", async (req, res) => {
  const { id, name, role, password, allowedFeatures, allowedPermissions } = req.body || {};
  const cleanId = String(id || "").trim().toLowerCase();
  const cleanName = String(name || "").trim();
  const cleanRole = String(role || "coordinator").trim().toLowerCase();
  const cleanPass = String(password || "");
  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({
      error: 'User ID must be 2\u201350 characters using lowercase letters, numbers, "_" or "-".'
    });
    return;
  }
  if (!cleanName || cleanName.length > 100) {
    res.status(400).json({ error: "Display name is required (max 100 characters)." });
    return;
  }
  if (!ALLOWED_ROLES.has(cleanRole)) {
    res.status(400).json({ error: `Invalid role "${cleanRole}".` });
    return;
  }
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    res.status(400).json({ error: "Password must be between 6 and 128 characters." });
    return;
  }
  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: "Firebase Admin services are unavailable. Check server credentials.",
      code: "ADMIN_UNAVAILABLE"
    });
    return;
  }
  const email = buildPortalEmail(cleanId);
  let createdAuthUser = null;
  try {
    const existingDoc = await adminDb.collection("users").doc(cleanId).get();
    if (existingDoc.exists) {
      res.status(409).json({ error: `User ID "${cleanId}" already exists.` });
      return;
    }
    createdAuthUser = await adminAuth.createUser({
      email,
      password: cleanPass,
      displayName: cleanName,
      disabled: false
    });
    const profileData = {
      id: cleanId,
      uid: createdAuthUser.uid,
      name: cleanName,
      role: cleanRole,
      allowedPermissions: allowedPermissions && typeof allowedPermissions === "object" && !Array.isArray(allowedPermissions) ? allowedPermissions : {},
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    if (Array.isArray(allowedFeatures) && allowedFeatures.length > 0) {
      profileData.allowedFeatures = allowedFeatures;
    }
    const batch = adminDb.batch();
    batch.set(adminDb.collection("users").doc(cleanId), profileData);
    batch.set(adminDb.collection("users").doc(createdAuthUser.uid), {
      ...profileData,
      id: cleanId,
      uid: createdAuthUser.uid
    });
    await batch.commit();
    res.status(201).json({
      success: true,
      user: profileData,
      email
    });
  } catch (err) {
    if (createdAuthUser?.uid) {
      try {
        await adminAuth.deleteUser(createdAuthUser.uid);
      } catch (cleanupErr) {
        console.warn("[admin/users] Failed to roll back Auth user:", cleanupErr);
      }
    }
    const code = String(err?.code || "");
    if (code === "auth/email-already-exists") {
      res.status(409).json({ error: `An authentication account already exists for "${cleanId}".` });
      return;
    }
    if (code === "auth/invalid-password") {
      res.status(400).json({ error: "Password does not meet Firebase Auth requirements (min 6 chars)." });
      return;
    }
    console.error("[POST /api/admin/users] Failed:", err);
    res.status(500).json({ error: "Failed to create user account." });
  }
});
adminUserRouter.post("/users/:id/reset-password", async (req, res) => {
  const cleanId = String(req.params.id || "").trim().toLowerCase();
  const cleanPass = String(req.body?.password || "");
  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({ error: "Invalid user ID." });
    return;
  }
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    res.status(400).json({ error: "New password must be between 6 and 128 characters." });
    return;
  }
  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: "Firebase Admin services are unavailable. Check server credentials.",
      code: "ADMIN_UNAVAILABLE"
    });
    return;
  }
  try {
    const userSnap = await adminDb.collection("users").doc(cleanId).get();
    let targetUid = userSnap.exists ? String(userSnap.data()?.uid || "").trim() || null : null;
    if (!targetUid) {
      const authRecord = await adminAuth.getUserByEmail(buildPortalEmail(cleanId));
      targetUid = authRecord.uid;
    }
    await adminAuth.updateUser(targetUid, { password: cleanPass });
    if (userSnap.exists) {
      await adminDb.collection("users").doc(cleanId).set(
        {
          uid: targetUid,
          passwordUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
        },
        { merge: true }
      );
    }
    res.json({ success: true, id: cleanId });
  } catch (err) {
    const code = String(err?.code || "");
    if (code === "auth/user-not-found") {
      res.status(404).json({
        error: `No Firebase Auth account found for "${cleanId}". Re-create the account to enable login.`
      });
      return;
    }
    console.error("[POST /api/admin/users/:id/reset-password] Failed:", err);
    res.status(500).json({ error: "Failed to reset user password." });
  }
});
adminUserRouter.delete("/users/:id", async (req, res) => {
  const cleanId = String(req.params.id || "").trim().toLowerCase();
  const caller = req.user;
  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({ error: "Invalid user ID." });
    return;
  }
  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: "Firebase Admin services are unavailable. Check server credentials.",
      code: "ADMIN_UNAVAILABLE"
    });
    return;
  }
  try {
    const userRef = adminDb.collection("users").doc(cleanId);
    const userSnap = await userRef.get();
    const mappedUid = userSnap.exists ? String(userSnap.data()?.uid || "").trim() || null : null;
    if (caller?.uid && (caller.uid === cleanId || mappedUid && caller.uid === mappedUid)) {
      res.status(400).json({ error: "You cannot delete your own active administrator account." });
      return;
    }
    let resolvedUid = mappedUid;
    if (!resolvedUid) {
      try {
        const authRecord = await adminAuth.getUserByEmail(buildPortalEmail(cleanId));
        resolvedUid = authRecord.uid;
      } catch (lookupErr) {
        if (String(lookupErr?.code || "") !== "auth/user-not-found") {
          throw lookupErr;
        }
      }
    }
    if (resolvedUid) {
      if (caller?.uid && caller.uid === resolvedUid) {
        res.status(400).json({ error: "You cannot delete your own active administrator account." });
        return;
      }
      try {
        await adminAuth.deleteUser(resolvedUid);
      } catch (delAuthErr) {
        if (String(delAuthErr?.code || "") !== "auth/user-not-found") {
          throw delAuthErr;
        }
      }
    }
    const batch = adminDb.batch();
    batch.delete(userRef);
    if (resolvedUid && resolvedUid !== cleanId) {
      batch.delete(adminDb.collection("users").doc(resolvedUid));
    }
    await batch.commit();
    res.json({ success: true, id: cleanId });
  } catch (err) {
    console.error("[DELETE /api/admin/users/:id] Failed:", err);
    res.status(500).json({ error: "Failed to delete user account." });
  }
});

// src/server/app.ts
var IS_PROD = process.env.NODE_ENV === "production";
function initFirebaseAdmin() {
  if (getApps3().length > 0) return;
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT;
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount);
      if (typeof parsed.private_key === "string") {
        parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
      }
      initializeApp({
        credential: cert(parsed),
        projectId: projectId || parsed.projectId || parsed.project_id || void 0
      });
      return;
    } catch {
      console.error(
        "[firebase-admin] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY JSON. Falling back to default credentials."
      );
    }
  }
  try {
    initializeApp({
      projectId: projectId || void 0
    });
  } catch (err) {
    console.error("[firebase-admin] Default initialization failed:", err?.message || err);
  }
}
initFirebaseAdmin();
var EXPLICIT_ALLOWED_ORIGINS = new Set(
  [
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
    ...(process.env.ALLOWED_ORIGINS || "").split(",")
  ].map((o) => String(o || "").trim().replace(/\/+$/, "").toLowerCase()).filter(Boolean)
);
function isOriginAllowed(origin, req) {
  if (!origin) return true;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }
  const normalizedOrigin = parsedOrigin.origin.toLowerCase();
  const host = String(req.get("host") || "").trim().toLowerCase();
  if (host && parsedOrigin.host.toLowerCase() === host) {
    return true;
  }
  if (EXPLICIT_ALLOWED_ORIGINS.has(normalizedOrigin)) {
    return true;
  }
  if (!IS_PROD && (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")) {
    return true;
  }
  return false;
}
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: missing token" });
    return;
  }
  const idToken = authHeader.split("Bearer ")[1]?.trim();
  if (!idToken) {
    res.status(401).json({ error: "Unauthorized: empty token" });
    return;
  }
  try {
    const decoded = await getAuth2().verifyIdToken(idToken);
    req.user = decoded;
    next();
  } catch (err) {
    console.error("[requireAuth] Token verification failed:", err?.message || err);
    res.status(401).json({
      error: "Unauthorized: invalid or expired session token"
    });
  }
}
var geminiLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many AI requests from your account. Please wait a few minutes and try again." },
  keyGenerator: (req) => {
    const uid = req.user?.uid;
    if (typeof uid === "string" && uid.length > 0) {
      return `uid:${uid}`;
    }
    return req.ip || "anonymous";
  },
  validate: {
    xForwardedForHeader: false,
    keyGeneratorIpFallback: false
  }
});
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is missing.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
var SYSTEM_INSTRUCTION = `You are the AI Project Intelligence Assistant for Austin Batam (Industrial Equipment & Steel Fabrication Contractor).
Your role is to analyze project schedules, budget hours compliance, worker productivity (welders, fitters, machinists), materials inventory, field issues (Focus 24 problem reports), and QC inspection requests.
Provide concise, professional, actionable, and structured operational advice.
Format your responses using clean Markdown with bold bullet points, risk ratings (CRITICAL, WARNING, SAFE), and concrete recommendations.`;
var app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=()"
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  if (IS_PROD && isHttps) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (IS_PROD) {
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://apis.google.com https://*.firebaseio.com https://*.gstatic.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebasestorage.app https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.run.app https://*.vercel.app",
        "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
        "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
        "object-src 'none'",
        "base-uri 'self'"
      ].join("; ")
    );
  }
  next();
});
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");
  const origin = req.headers.origin;
  if (origin) {
    if (!isOriginAllowed(origin, req)) {
      res.status(403).json({ error: "Origin not allowed by CORS policy." });
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: "2mb" }));
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    geminiConfigured: !!process.env.GEMINI_API_KEY,
    firebaseAdminConfigured: getApps3().length > 0,
    firebaseServiceAccountConfigured: !!process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim()
  });
});
app.use("/api/admin", requireAuth, adminUserRouter);
app.post("/api/materials/process-log", requireAuth, requireMaterialWriteRole);
app.post("/api/materials/reserve", requireAuth, requireMaterialWriteRole);
app.use("/api/materials", requireAuth, materialRouter);
app.post("/api/gemini/chat", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { prompt, context } = req.body || {};
    if (typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "Prompt is required." });
      return;
    }
    if (prompt.length > 8e3) {
      res.status(400).json({ error: "Prompt exceeds maximum allowed length (8000 characters)." });
      return;
    }
    if (context !== void 0 && (typeof context !== "object" || context === null || Array.isArray(context))) {
      res.status(400).json({ error: "Context must be a JSON object." });
      return;
    }
    const ai = getGeminiClient();
    const fullPrompt = `Context Data from Austin Batam System:
${JSON.stringify(context || {}, null, 2)}

User Question:
${prompt}

Instructions: Analyze the system context above and give a direct, highly accurate, site-operational answer addressing the user's question. Reference specific project names, client names, employee names, material stock numbers, or work orders where appropriate.`;
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: fullPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.2
      }
    });
    const replyText = response.text || "Unable to generate AI analysis at this time.";
    res.json({ text: replyText });
  } catch (err) {
    console.error("Gemini Chat API Error:", err);
    res.status(500).json({
      error: "Failed to process AI chat request. Please try again later."
    });
  }
});
app.post("/api/gemini/analyze-project", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { project, timesheets, problemReports, materials } = req.body || {};
    if (!project || typeof project !== "object" || Array.isArray(project)) {
      res.status(400).json({ error: "Valid project data object is required." });
      return;
    }
    const ai = getGeminiClient();
    const prompt = `Analyze this project for Austin Batam operational risks:
Project Details: ${JSON.stringify(project)}
Related Timesheet Logs: ${JSON.stringify(Array.isArray(timesheets) ? timesheets : [])}
Open Problem Reports: ${JSON.stringify(Array.isArray(problemReports) ? problemReports : [])}
Materials Inventory Status: ${JSON.stringify(Array.isArray(materials) ? materials : [])}

Perform an AI Audit covering:
1. Schedule & Completion Risk Assessment
2. Budgeted Hours vs Logged Hours Compliance
3. On-Site Bottlenecks & Critical Field Concerns
4. 3 Actionable Recommendations for Site Managers`;
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.3
      }
    });
    res.json({ analysis: response.text || "No analysis generated." });
  } catch (err) {
    console.error("Gemini Project Audit Error:", err);
    res.status(500).json({
      error: "Failed to analyze project. Please try again later."
    });
  }
});
app.post("/api/gemini/generate-report", requireAuth, geminiLimiter, async (req, res) => {
  try {
    const { date, summaryData } = req.body || {};
    if (date !== void 0 && (typeof date !== "string" || date.length > 40)) {
      res.status(400).json({ error: "Invalid date format." });
      return;
    }
    if (summaryData !== void 0 && (typeof summaryData !== "object" || summaryData === null || Array.isArray(summaryData))) {
      res.status(400).json({ error: "Invalid summaryData payload." });
      return;
    }
    const ai = getGeminiClient();
    const prompt = `Generate an Executive Site Daily Operations Summary for date ${date || "Today"}.
Summary Metrics: ${JSON.stringify(summaryData || {})}

Include:
- Executive Summary
- Key Accomplishments & Assemblies Progress
- Workforce Efficiency & Manpower Allocation
- Critical Risks & Outstanding Field Issues
- Key Objectives for Next Shift`;
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0.3
      }
    });
    res.json({ report: response.text || "Report generation failed." });
  } catch (err) {
    console.error("Gemini Report Generation Error:", err);
    res.status(500).json({
      error: "Failed to generate report. Please try again later."
    });
  }
});
var app_default = app;
export {
  app,
  app_default as default
};
