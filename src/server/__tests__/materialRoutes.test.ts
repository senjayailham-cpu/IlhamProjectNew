// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import { materialRouter } from '../materialRoutes';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/materials', materialRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('materialRoutes validation & reservation safeguards', () => {
  it('rejects zero or negative rawStockWeightKg in POST /process-log', async () => {
    const resZero = await fetch(`${baseUrl}/api/materials/process-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-001',
        partNumber: 'PART-101',
        rawStockWeightKg: 0,
      }),
    });
    expect(resZero.status).toBe(400);

    const resNeg = await fetch(`${baseUrl}/api/materials/process-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-001',
        partNumber: 'PART-101',
        rawStockWeightKg: -25,
      }),
    });
    expect(resNeg.status).toBe(400);
  });

  it('rejects negative weight metrics in POST /process-log', async () => {
    const res = await fetch(`${baseUrl}/api/materials/process-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-001',
        partNumber: 'PART-101',
        rawStockWeightKg: 500,
        scrapWeightKg: -10,
      }),
    });
    expect(res.status).toBe(400);
  });

  it('guards /offcuts/suggest against invalid dimensions and returns finite scores', async () => {
    const res = await fetch(
      `${baseUrl}/api/materials/offcuts/suggest?grade=Hardox%20450&thicknessMm=12&lengthMm=0&widthMm=0&requiredQty=1`
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.suggestions)).toBe(true);
    for (const s of body.suggestions) {
      expect(Number.isFinite(s.fitScorePct)).toBe(true);
      expect(Number.isFinite(s.areaUtilizationPct)).toBe(true);
    }
  });

  it('returns 404 for unknown offcut and 409 when reserving an already-reserved offcut', async () => {
    const missingRes = await fetch(`${baseUrl}/api/materials/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-404',
        sourceType: 'reusable_offcut',
        sourceMaterialId: 'OFC-DOES-NOT-EXIST',
      }),
    });
    expect(missingRes.status).toBe(404);

    // OFC-2026-004 is pre-seeded with status 'reserved'
    const conflictRes = await fetch(`${baseUrl}/api/materials/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-409',
        sourceType: 'reusable_offcut',
        sourceMaterialId: 'OFC-2026-004',
      }),
    });
    expect(conflictRes.status).toBe(409);
  });
});
