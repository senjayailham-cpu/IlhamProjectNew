import { Router, Request, Response } from 'express';
import { getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveServerUserRole } from './materialRoutes';

export const adminUserRouter = Router();

const FIRESTORE_DB_ID =
  process.env.VITE_FIREBASE_DATABASE_ID || process.env.FIREBASE_DATABASE_ID || '';

const PORTAL_DOMAIN_DB_ID = (FIRESTORE_DB_ID || 'default').toLowerCase();

const ALLOWED_ROLES = new Set([
  'admin',
  'manager',
  'coordinator',
  'viewer',
  'facility maintanance',
  'facility maintenance',
  'quality control',
  'safety',
  'project control',
]);

const PORTAL_ID_REGEX = /^[a-z0-9_-]{2,50}$/;

interface AdminDepsOverride {
  auth?: any;
  firestore?: any;
}

let testDepsOverride: AdminDepsOverride | null = null;

/**
 * Test-only injection helper for unit tests.
 */
export function setAdminUserDepsForTests(deps: AdminDepsOverride | null) {
  testDepsOverride = deps;
}

function getAdminServices() {
  if (testDepsOverride?.auth && testDepsOverride?.firestore) {
    return { adminAuth: testDepsOverride.auth, adminDb: testDepsOverride.firestore };
  }
  if (getApps().length === 0) {
    return { adminAuth: null, adminDb: null };
  }
  try {
    const adminAuth = getAuth();
    const adminDb = FIRESTORE_DB_ID ? getFirestore(FIRESTORE_DB_ID) : getFirestore();
    return { adminAuth, adminDb };
  } catch {
    return { adminAuth: null, adminDb: null };
  }
}

function buildPortalEmail(portalId: string): string {
  return `${portalId.toLowerCase()}@${PORTAL_DOMAIN_DB_ID}.austinbatam.xyz`;
}

export async function requireAdminRole(req: Request, res: Response, next: () => void) {
  const user = (req as any).user as { uid?: string; email?: string } | undefined;
  if (!user || !user.uid) {
    res.status(401).json({ error: 'Unauthorized: authentication required.' });
    return;
  }
  try {
    const role = await resolveServerUserRole(user);
    if (role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: administrator access is required.' });
      return;
    }
    next();
  } catch (err) {
    console.error('[requireAdminRole] Error verifying admin role:', err);
    res.status(500).json({ error: 'Failed to verify administrator permissions.' });
  }
}

adminUserRouter.use(requireAdminRole);

/**
 * POST /api/admin/users
 * Creates a Firebase Auth user AND synchronized Firestore profile + UID mapping docs.
 */
adminUserRouter.post('/users', async (req: Request, res: Response) => {
  const { id, name, role, password, allowedFeatures, allowedPermissions } = req.body || {};
  const cleanId = String(id || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanRole = String(role || 'coordinator').trim().toLowerCase();
  const cleanPass = String(password || '');

  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({
      error: 'User ID must be 2–50 characters using lowercase letters, numbers, "_" or "-".',
    });
    return;
  }
  if (!cleanName || cleanName.length > 100) {
    res.status(400).json({ error: 'Display name is required (max 100 characters).' });
    return;
  }
  if (!ALLOWED_ROLES.has(cleanRole)) {
    res.status(400).json({ error: `Invalid role "${cleanRole}".` });
    return;
  }
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    return;
  }

  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: 'Firebase Admin services are unavailable. Check server credentials.',
      code: 'ADMIN_UNAVAILABLE',
    });
    return;
  }

  const email = buildPortalEmail(cleanId);
  let createdAuthUser: { uid: string } | null = null;

  try {
    const existingDoc = await adminDb.collection('users').doc(cleanId).get();
    if (existingDoc.exists) {
      res.status(409).json({ error: `User ID "${cleanId}" already exists.` });
      return;
    }

    createdAuthUser = await adminAuth.createUser({
      email,
      password: cleanPass,
      displayName: cleanName,
      disabled: false,
    });

    const profileData: Record<string, any> = {
      id: cleanId,
      uid: createdAuthUser.uid,
      name: cleanName,
      role: cleanRole,
      allowedPermissions:
        allowedPermissions && typeof allowedPermissions === 'object' && !Array.isArray(allowedPermissions)
          ? allowedPermissions
          : {},
      createdAt: new Date().toISOString(),
    };
    if (Array.isArray(allowedFeatures) && allowedFeatures.length > 0) {
      profileData.allowedFeatures = allowedFeatures;
    }

    const batch = adminDb.batch();
    batch.set(adminDb.collection('users').doc(cleanId), profileData);
    batch.set(adminDb.collection('users').doc(createdAuthUser.uid), {
      ...profileData,
      id: cleanId,
      uid: createdAuthUser.uid,
    });
    await batch.commit();

    res.status(201).json({
      success: true,
      user: profileData,
      email,
    });
  } catch (err: any) {
    // Roll back Auth user if Firestore persistence failed
    if (createdAuthUser?.uid) {
      try {
        await adminAuth.deleteUser(createdAuthUser.uid);
      } catch (cleanupErr) {
        console.warn('[admin/users] Failed to roll back Auth user:', cleanupErr);
      }
    }

    const code = String(err?.code || '');
    if (code === 'auth/email-already-exists') {
      res.status(409).json({ error: `An authentication account already exists for "${cleanId}".` });
      return;
    }
    if (code === 'auth/invalid-password') {
      res.status(400).json({ error: 'Password does not meet Firebase Auth requirements (min 6 chars).' });
      return;
    }
    console.error('[POST /api/admin/users] Failed:', err);
    res.status(500).json({ error: 'Failed to create user account.' });
  }
});

/**
 * POST /api/admin/users/:id/reset-password
 * Updates the user's password directly in Firebase Auth.
 */
adminUserRouter.post('/users/:id/reset-password', async (req: Request, res: Response) => {
  const cleanId = String(req.params.id || '').trim().toLowerCase();
  const cleanPass = String(req.body?.password || '');

  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    return;
  }

  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: 'Firebase Admin services are unavailable. Check server credentials.',
      code: 'ADMIN_UNAVAILABLE',
    });
    return;
  }

  try {
    const userSnap = await adminDb.collection('users').doc(cleanId).get();
    let targetUid: string | null = userSnap.exists ? String(userSnap.data()?.uid || '').trim() || null : null;

    if (!targetUid) {
      const authRecord = await adminAuth.getUserByEmail(buildPortalEmail(cleanId));
      targetUid = authRecord.uid;
    }

    await adminAuth.updateUser(targetUid, { password: cleanPass });

    // Ensure profile stays linked to the resolved UID
    if (userSnap.exists) {
      await adminDb.collection('users').doc(cleanId).set(
        {
          uid: targetUid,
          passwordUpdatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }

    res.json({ success: true, id: cleanId });
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/user-not-found') {
      res.status(404).json({
        error: `No Firebase Auth account found for "${cleanId}". Re-create the account to enable login.`,
      });
      return;
    }
    console.error('[POST /api/admin/users/:id/reset-password] Failed:', err);
    res.status(500).json({ error: 'Failed to reset user password.' });
  }
});

/**
 * DELETE /api/admin/users/:id
 * Deletes the Firebase Auth account and corresponding Firestore user docs (blocks self-delete).
 */
adminUserRouter.delete('/users/:id', async (req: Request, res: Response) => {
  const cleanId = String(req.params.id || '').trim().toLowerCase();
  const caller = (req as any).user as { uid?: string } | undefined;

  if (!PORTAL_ID_REGEX.test(cleanId)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const { adminAuth, adminDb } = getAdminServices();
  if (!adminAuth || !adminDb) {
    res.status(503).json({
      error: 'Firebase Admin services are unavailable. Check server credentials.',
      code: 'ADMIN_UNAVAILABLE',
    });
    return;
  }

  try {
    const userRef = adminDb.collection('users').doc(cleanId);
    const userSnap = await userRef.get();
    const mappedUid: string | null = userSnap.exists
      ? String(userSnap.data()?.uid || '').trim() || null
      : null;

    if (caller?.uid && (caller.uid === cleanId || (mappedUid && caller.uid === mappedUid))) {
      res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
      return;
    }

    // Attempt to delete Firebase Auth record (by mapped UID or portal email)
    let resolvedUid = mappedUid;
    if (!resolvedUid) {
      try {
        const authRecord = await adminAuth.getUserByEmail(buildPortalEmail(cleanId));
        resolvedUid = authRecord.uid;
      } catch (lookupErr: any) {
        if (String(lookupErr?.code || '') !== 'auth/user-not-found') {
          throw lookupErr;
        }
      }
    }

    if (resolvedUid) {
      if (caller?.uid && caller.uid === resolvedUid) {
        res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
        return;
      }
      try {
        await adminAuth.deleteUser(resolvedUid);
      } catch (delAuthErr: any) {
        if (String(delAuthErr?.code || '') !== 'auth/user-not-found') {
          throw delAuthErr;
        }
      }
    }

    const batch = adminDb.batch();
    batch.delete(userRef);
    if (resolvedUid && resolvedUid !== cleanId) {
      batch.delete(adminDb.collection('users').doc(resolvedUid));
    }
    await batch.commit();

    res.json({ success: true, id: cleanId });
  } catch (err: any) {
    console.error('[DELETE /api/admin/users/:id] Failed:', err);
    res.status(500).json({ error: 'Failed to delete user account.' });
  }
});
