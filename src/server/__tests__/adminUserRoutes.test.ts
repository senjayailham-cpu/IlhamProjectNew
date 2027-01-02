// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'http';
import { adminUserRouter, setAdminUserDepsForTests } from '../adminUserRoutes';
import { setAdminFirestoreForTests } from '../materialRoutes';

let server: http.Server;
let baseUrl = '';

function createTestAdminDeps(failFirestoreCommit = false) {
  const docs = new Map<string, Record<string, any>>();
  const authUsersByUid = new Map<string, { uid: string; email: string; password: string; displayName: string }>();
  const authUsersByEmail = new Map<string, string>();
  let uidSeq = 1;

  // Seed admin, manager, and viewer role docs strictly for test auth checks
  docs.set('uid-admin', { id: 'admin', uid: 'uid-admin', role: 'admin', name: 'Admin' });
  docs.set('uid-manager', { id: 'manager', uid: 'uid-manager', role: 'manager', name: 'Manager' });
  docs.set('admin', { id: 'admin', uid: 'uid-admin', role: 'admin', name: 'Admin' });

  const makeDocRef = (col: string, id: string) => ({
    __col: col,
    __id: id,
    async get() {
      const data = docs.get(id);
      return { id, exists: data !== undefined, data: () => (data ? { ...data } : undefined) };
    },
    async set(data: Record<string, any>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? docs.get(id) || {} : {};
      docs.set(id, { ...prev, ...data });
    },
  });

  const adminDb = {
    collection: (col: string) => ({
      doc: (id: string) => makeDocRef(col, id),
    }),
    batch() {
      const ops: Array<() => void> = [];
      return {
        set(ref: any, data: Record<string, any>) {
          ops.push(() => docs.set(ref.__id, { ...data }));
        },
        delete(ref: any) {
          ops.push(() => docs.delete(ref.__id));
        },
        async commit() {
          if (failFirestoreCommit) {
            throw new Error('Simulated Firestore commit failure');
          }
          ops.forEach((op) => op());
        },
      };
    },
  };

  const adminAuth = {
    async createUser(input: { email: string; password: string; displayName: string }) {
      if (authUsersByEmail.has(input.email)) {
        const err = new Error('Email exists');
        (err as any).code = 'auth/email-already-exists';
        throw err;
      }
      const uid = `auth-uid-${uidSeq++}`;
      const record = { uid, email: input.email, password: input.password, displayName: input.displayName };
      authUsersByUid.set(uid, record);
      authUsersByEmail.set(input.email, uid);
      return { uid, email: input.email };
    },
    async getUserByEmail(email: string) {
      const uid = authUsersByEmail.get(email);
      if (!uid) {
        const err = new Error('Not found');
        (err as any).code = 'auth/user-not-found';
        throw err;
      }
      return authUsersByUid.get(uid);
    },
    async updateUser(uid: string, patch: { password?: string }) {
      const existing = authUsersByUid.get(uid);
      if (!existing) {
        const err = new Error('Not found');
        (err as any).code = 'auth/user-not-found';
        throw err;
      }
      if (patch.password) {
        existing.password = patch.password;
      }
      return existing;
    },
    async deleteUser(uid: string) {
      const existing = authUsersByUid.get(uid);
      if (!existing) {
        const err = new Error('Not found');
        (err as any).code = 'auth/user-not-found';
        throw err;
      }
      authUsersByUid.delete(uid);
      authUsersByEmail.delete(existing.email);
    },
  };

  return { adminAuth, adminDb, docs, authUsersByUid, authUsersByEmail };
}

let testDeps: ReturnType<typeof createTestAdminDeps>;

beforeAll(async () => {
  testDeps = createTestAdminDeps(false);
  setAdminFirestoreForTests(testDeps.adminDb);
  setAdminUserDepsForTests({ auth: testDeps.adminAuth, firestore: testDeps.adminDb });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const uid = req.headers['x-test-uid'];
    if (typeof uid === 'string' && uid) {
      (req as any).user = { uid, email: `${uid}@example.com` };
    }
    next();
  });
  app.use('/api/admin', adminUserRouter);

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
  setAdminUserDepsForTests(null);
  setAdminFirestoreForTests(null);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('adminUserRoutes (Firebase Auth + Firestore sync)', () => {
  it('blocks unauthenticated (401) and non-admin (403) callers', async () => {
    const r401 = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'john', name: 'John', role: 'viewer', password: 'password123' }),
    });
    expect(r401.status).toBe(401);

    const r403 = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-manager' },
      body: JSON.stringify({ id: 'john', name: 'John', role: 'viewer', password: 'password123' }),
    });
    expect(r403.status).toBe(403);
  });

  it('rejects weak passwords (< 6 chars) and invalid IDs/roles', async () => {
    const shortPass = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'budi', name: 'Budi', role: 'coordinator', password: '123' }),
    });
    expect(shortPass.status).toBe(400);

    const badId = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'bad id!', name: 'Bad', role: 'coordinator', password: 'password123' }),
    });
    expect(badId.status).toBe(400);

    const badRole = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'budi', name: 'Budi', role: 'supergod', password: 'password123' }),
    });
    expect(badRole.status).toBe(400);
  });

  it('creates Auth user + portal & UID Firestore docs without storing password', async () => {
    const res = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'budi', name: 'Budi Santoso', role: 'coordinator', password: 'strongPassword1' }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.user.id).toBe('budi');
    expect(body.user.password).toBeUndefined();
    expect(body.user.passHash).toBeUndefined();

    const portalDoc = testDeps.docs.get('budi');
    expect(portalDoc).toBeDefined();
    expect(portalDoc?.uid).toBe(body.user.uid);
    expect(testDeps.docs.get(body.user.uid)?.id).toBe('budi');
    expect(testDeps.authUsersByUid.has(body.user.uid)).toBe(true);

    // Duplicate ID returns 409
    const dup = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'budi', name: 'Budi Dup', role: 'coordinator', password: 'strongPassword1' }),
    });
    expect(dup.status).toBe(409);
  });

  it('resets Firebase Auth password and deletes both Auth and Firestore records', async () => {
    const resetRes = await fetch(`${baseUrl}/api/admin/users/budi/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ password: 'newStrongPassword9' }),
    });
    expect(resetRes.status).toBe(200);
    const uid = testDeps.docs.get('budi')?.uid;
    expect(testDeps.authUsersByUid.get(uid)?.password).toBe('newStrongPassword9');

    // Blocks deleting own admin account
    const selfDel = await fetch(`${baseUrl}/api/admin/users/admin`, {
      method: 'DELETE',
      headers: { 'x-test-uid': 'uid-admin' },
    });
    expect(selfDel.status).toBe(400);

    // Deletes other user from Auth + Firestore
    const delRes = await fetch(`${baseUrl}/api/admin/users/budi`, {
      method: 'DELETE',
      headers: { 'x-test-uid': 'uid-admin' },
    });
    expect(delRes.status).toBe(200);
    expect(testDeps.docs.has('budi')).toBe(false);
    expect(testDeps.docs.has(uid)).toBe(false);
    expect(testDeps.authUsersByUid.has(uid)).toBe(false);
  });

  it('rolls back created Auth user if Firestore batch commit fails', async () => {
    const failing = createTestAdminDeps(true);
    setAdminUserDepsForTests({ auth: failing.adminAuth, firestore: failing.adminDb });
    setAdminFirestoreForTests(failing.adminDb);

    const res = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-uid': 'uid-admin' },
      body: JSON.stringify({ id: 'rollback_u', name: 'Rollback', role: 'viewer', password: 'password123' }),
    });
    expect(res.status).toBe(500);
    expect(failing.authUsersByUid.size).toBe(0);

    // Restore
    setAdminUserDepsForTests({ auth: testDeps.adminAuth, firestore: testDeps.adminDb });
    setAdminFirestoreForTests(testDeps.adminDb);
  });
});
