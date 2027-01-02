// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import {
  materialRouter,
  requireMaterialWriteRole,
  setAdminFirestoreForTests,
} from '../materialRoutes';

let server: http.Server;
let baseUrl = '';

function createTestFirestore() {
  const store = new Map<string, Map<string, Record<string, any>>>();
  const ensureCol = (name: string) => {
    let col = store.get(name);
    if (!col) {
      col = new Map();
      store.set(name, col);
    }
    return col;
  };

  // Seed strictly inside this test stub (zero sample data in production code)
  ensureCol('offcut_inventory').set('OFC-TEST-AVAILABLE', {
    id: 'OFC-TEST-AVAILABLE',
    materialGrade: 'Hardox 450',
    thicknessMm: 12,
    lengthMm: 1850,
    widthMm: 850,
    approxWeightKg: 148,
    costPerKg: 42000,
    status: 'available',
    createdAt: new Date().toISOString(),
  });
  ensureCol('offcut_inventory').set('OFC-TEST-RESERVED', {
    id: 'OFC-TEST-RESERVED',
    materialGrade: 'S355JR',
    thicknessMm: 20,
    lengthMm: 1200,
    widthMm: 950,
    approxWeightKg: 179,
    costPerKg: 28000,
    status: 'reserved',
    allocatedWorkOrder: 'WO-TEST-LOCKED',
    createdAt: new Date().toISOString(),
  });
  ensureCol('users').set('uid-viewer', { role: 'viewer' });
  ensureCol('users').set('uid-manager', { role: 'manager' });

  const makeDocRef = (colName: string, docId: string) => ({
    __col: colName,
    __id: docId,
    async get() {
      const data = ensureCol(colName).get(docId);
      return {
        id: docId,
        exists: data !== undefined,
        data: () => (data ? { ...data } : undefined),
      };
    },
    async set(data: Record<string, any>) {
      ensureCol(colName).set(docId, { ...data });
    },
  });

  return {
    collection(colName: string) {
      return {
        doc: (docId: string) => makeDocRef(colName, docId),
        orderBy: () => ({
          limit: () => ({
            async get() {
              const docs = Array.from(ensureCol(colName).entries()).map(([id, data]) => ({
                id,
                data: () => ({ ...data }),
              }));
              return { docs };
            },
          }),
        }),
        limit: () => ({
          async get() {
            const docs = Array.from(ensureCol(colName).entries()).map(([id, data]) => ({
              id,
              data: () => ({ ...data }),
            }));
            return { docs };
          },
        }),
      };
    },
    batch() {
      const ops: Array<() => void> = [];
      return {
        set(ref: any, data: Record<string, any>) {
          ops.push(() => ensureCol(ref.__col).set(ref.__id, { ...data }));
        },
        async commit() {
          ops.forEach((fn) => fn());
        },
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      const tx = {
        async get(ref: any) {
          return ref.get();
        },
        update(ref: any, patch: Record<string, any>) {
          const prev = ensureCol(ref.__col).get(ref.__id) || {};
          ensureCol(ref.__col).set(ref.__id, { ...prev, ...patch });
        },
        set(ref: any, data: Record<string, any>) {
          ensureCol(ref.__col).set(ref.__id, { ...data });
        },
      };
      return fn(tx);
    },
  };
}

beforeAll(async () => {
  setAdminFirestoreForTests(createTestFirestore());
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
  setAdminFirestoreForTests(null);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('materialRoutes validation, pure Firestore & authorization safeguards', () => {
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

    const conflictRes = await fetch(`${baseUrl}/api/materials/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workOrder: 'WO-TEST-409',
        sourceType: 'reusable_offcut',
        sourceMaterialId: 'OFC-TEST-RESERVED',
      }),
    });
    expect(conflictRes.status).toBe(409);
  });

  it('returns 503 when Admin Firestore is unavailable (never serves sample records)', async () => {
    setAdminFirestoreForTests(null);
    const res = await fetch(`${baseUrl}/api/materials/offcuts`);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('FIRESTORE_UNAVAILABLE');
    setAdminFirestoreForTests(createTestFirestore());
  });

  it('enforces role checks in requireMaterialWriteRole (401 unauth, 403 viewer, allows manager)', async () => {
    const makeMockRes = () => {
      const state = { status: 200, body: null as any };
      return {
        state,
        status(code: number) {
          state.status = code;
          return this;
        },
        json(payload: any) {
          state.body = payload;
          return this;
        },
      };
    };

    const res401 = makeMockRes();
    let nextCalled = false;
    await requireMaterialWriteRole({} as any, res401 as any, () => {
      nextCalled = true;
    });
    expect(res401.state.status).toBe(401);
    expect(nextCalled).toBe(false);

    const res403 = makeMockRes();
    await requireMaterialWriteRole(
      { user: { uid: 'uid-viewer', email: 'viewer@example.com' } } as any,
      res403 as any,
      () => {
        nextCalled = true;
      }
    );
    expect(res403.state.status).toBe(403);
    expect(nextCalled).toBe(false);

    const res200 = makeMockRes();
    await requireMaterialWriteRole(
      { user: { uid: 'uid-manager', email: 'manager@example.com' } } as any,
      res200 as any,
      () => {
        nextCalled = true;
      }
    );
    expect(nextCalled).toBe(true);
  });
});
