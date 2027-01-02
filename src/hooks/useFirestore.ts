import { db } from '../services/firebase';
import { doc, setDoc, deleteDoc, writeBatch, runTransaction } from 'firebase/firestore';

const PERMANENT_ERROR_CODES = new Set([
  'permission-denied',
  'invalid-argument',
  'failed-precondition',
  'unauthenticated',
  'not-found',
  'already-exists',
  'resource-exhausted',
  'out-of-range',
]);

// Firestore hard limit is 1 MiB (1,048,576 bytes); warn early at 900 KB
const FIRESTORE_DOC_WARN_BYTES = 900 * 1024;
const FIRESTORE_DOC_HARD_BYTES = 1024 * 1024;

export interface StockAdjustment {
  materialId: string;
  delta: number;
  extraUpdates?: Record<string, any>;
}

export interface StockAdjustmentResult {
  materialId: string;
  previousStock: number;
  nextStock: number;
  appliedDelta: number;
}

export interface SetMaterialStockResult {
  committed: boolean;
  conflict?: boolean;
  previousStock?: number;
  serverStock?: number;
  nextStock?: number;
}

let lastSyncWarnTs = 0;
let lastErrorToastTs = 0;

function isPermanentFirestoreError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  if (PERMANENT_ERROR_CODES.has(code)) return true;
  const msg = String((err as any)?.message || '').toLowerCase();
  return (
    msg.includes('permission') ||
    msg.includes('maximum size') ||
    msg.includes('exceeds the maximum') ||
    msg.includes('too large')
  );
}

function getFriendlyErrorReason(err: unknown): string {
  const code = String((err as any)?.code || '').toLowerCase();
  if (code === 'permission-denied') return 'Insufficient permission';
  if (code === 'unauthenticated') return 'Session expired — please log in again';
  if (code === 'resource-exhausted') return 'Database quota reached — try again shortly';
  const msg = String((err as any)?.message || '').toLowerCase();
  if (msg.includes('maximum size') || msg.includes('exceeds the maximum') || msg.includes('too large')) {
    return 'Record exceeds 1 MB limit';
  }
  return (err as any)?.message || 'Server rejected the update';
}

function estimatePayloadBytes(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return 0;
  }
}

export function useFirestore() {
  const cleanFirestoreData = (obj: any): any => {
    if (obj === null || typeof obj !== 'object') {
      return obj === undefined ? null : obj;
    }
    if (Array.isArray(obj)) {
      return obj.map(cleanFirestoreData);
    }
    const cleaned: any = {};
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      if (value !== undefined) {
        cleaned[key] = cleanFirestoreData(value);
      }
    }
    return cleaned;
  };

  const notifySyncPending = (colName: string) => {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    if (now - lastSyncWarnTs < 8000) return;
    lastSyncWarnTs = now;
    window.dispatchEvent(
      new CustomEvent('app-toast', {
        detail: {
          message: `Changes (${colName}) saved locally & awaiting cloud sync.`,
          type: 'warning',
        },
      })
    );
  };

  const notifyWriteError = (colName: string, err: unknown) => {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    if (now - lastErrorToastTs < 3000) return;
    lastErrorToastTs = now;
    window.dispatchEvent(
      new CustomEvent('app-toast', {
        detail: {
          message: `Failed to save ${colName}: ${getFriendlyErrorReason(err)}`,
          type: 'error',
        },
      })
    );
  };

  const handleWriteFailure = (colName: string, contextId: string, err: unknown) => {
    if (isPermanentFirestoreError(err)) {
      console.error(`Permanent Firestore write error on ${colName}/${contextId}:`, err);
      notifyWriteError(colName, err);
    } else {
      console.warn(`Firestore transient write warning on ${colName}/${contextId}:`, err);
      notifySyncPending(colName);
    }
  };

  const checkPayloadSize = (colName: string, payload: unknown): boolean => {
    const bytes = estimatePayloadBytes(payload);
    if (bytes >= FIRESTORE_DOC_HARD_BYTES) {
      const mb = (bytes / (1024 * 1024)).toFixed(2);
      const err = new Error(`Document exceeds the maximum size of 1 MB (${mb} MB).`);
      handleWriteFailure(colName, 'size_limit', err);
      return false;
    }
    if (bytes >= FIRESTORE_DOC_WARN_BYTES) {
      console.warn(
        `[Firestore] Large document warning on ${colName}: ${Math.round(bytes / 1024)} KB (1 MB max).`
      );
    }
    return true;
  };

  const saveItem = async (colName: string, item: any) => {
    const cleaned = cleanFirestoreData(item);
    if (!checkPayloadSize(colName, cleaned)) {
      return;
    }
    try {
      await setDoc(doc(db, colName, item.id), cleaned, { merge: true });
    } catch (err) {
      handleWriteFailure(colName, item.id, err);
    }
  };

  const removeItem = async (colName: string, id: string) => {
    try {
      await deleteDoc(doc(db, colName, id));
    } catch (err) {
      handleWriteFailure(colName, id, err);
    }
  };

  const saveBatch = async (colName: string, items: any[]) => {
    const chunks: any[][] = [];
    for (let i = 0; i < items.length; i += 500) {
      chunks.push(items.slice(i, i + 500));
    }
    for (const chunk of chunks) {
      const batch = writeBatch(db);
      let hasValidWrite = false;
      for (const item of chunk) {
        const cleaned = cleanFirestoreData(item);
        if (!checkPayloadSize(colName, cleaned)) continue;
        batch.set(doc(db, colName, item.id), cleaned, { merge: true });
        hasValidWrite = true;
      }
      if (!hasValidWrite) continue;
      try {
        await batch.commit();
      } catch (err) {
        handleWriteFailure(colName, 'batch', err);
      }
    }
  };

  const removeBatch = async (colName: string, ids: string[]) => {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 500) {
      chunks.push(ids.slice(i, i + 500));
    }
    for (const chunk of chunks) {
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, colName, id));
      }
      try {
        await batch.commit();
      } catch (err) {
        handleWriteFailure(colName, 'batch_delete', err);
      }
    }
  };

  /**
   * Atomically adjusts one or more material stock quantities using a Firestore
   * transaction so concurrent issues, deductions, or restocks never overwrite each other.
   */
  const adjustMaterialStocksAtomic = async (
    adjustments: StockAdjustment[],
    fallbackStockMap?: Map<string, number>
  ): Promise<StockAdjustmentResult[]> => {
    if (adjustments.length === 0) return [];
    const now = new Date().toISOString();

    // Combine multiple deltas targeting the same materialId
    const combined = new Map<string, { delta: number; extraUpdates: Record<string, any> }>();
    for (const adj of adjustments) {
      const existing = combined.get(adj.materialId);
      if (existing) {
        existing.delta += adj.delta;
        if (adj.extraUpdates) {
          existing.extraUpdates = { ...existing.extraUpdates, ...adj.extraUpdates };
        }
      } else {
        combined.set(adj.materialId, {
          delta: adj.delta,
          extraUpdates: adj.extraUpdates ? { ...adj.extraUpdates } : {},
        });
      }
    }

    const entries = Array.from(combined.entries());
    const isOnline = typeof window === 'undefined' ? true : window.navigator.onLine;

    if (!isOnline) {
      const offlineResults: StockAdjustmentResult[] = [];
      for (const [materialId, { delta, extraUpdates }] of entries) {
        const base = fallbackStockMap?.get(materialId) ?? 0;
        const nextStock = Math.max(0, Number((base + delta).toFixed(4)));
        const patch = cleanFirestoreData({ id: materialId, currentStock: nextStock, updatedAt: now, ...extraUpdates });
        setDoc(doc(db, 'materials', materialId), patch, { merge: true }).catch(() => {});
        offlineResults.push({
          materialId,
          previousStock: base,
          nextStock,
          appliedDelta: Number((nextStock - base).toFixed(4)),
        });
      }
      notifySyncPending('materials');
      return offlineResults;
    }

    try {
      const results = await runTransaction(db, async (tx) => {
        const refs = entries.map(([materialId]) => doc(db, 'materials', materialId));
        const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
        const txResults: StockAdjustmentResult[] = [];

        for (let i = 0; i < entries.length; i++) {
          const [materialId, { delta, extraUpdates }] = entries[i];
          const snap = snaps[i];
          if (!snap.exists()) continue;

          const data = snap.data();
          const serverStock = typeof data?.currentStock === 'number' && Number.isFinite(data.currentStock)
            ? data.currentStock
            : (fallbackStockMap?.get(materialId) ?? 0);

          const nextStock = Math.max(0, Number((serverStock + delta).toFixed(4)));
          const patch = cleanFirestoreData({
            currentStock: nextStock,
            updatedAt: now,
            ...extraUpdates,
          });
          tx.update(refs[i], patch);
          txResults.push({
            materialId,
            previousStock: serverStock,
            nextStock,
            appliedDelta: Number((nextStock - serverStock).toFixed(4)),
          });
        }

        return txResults;
      });

      return results;
    } catch (err) {
      handleWriteFailure('materials', 'stock_transaction', err);
      return [];
    }
  };

  const updateMaterialStockAtomic = async (
    materialId: string,
    delta: number,
    extraUpdates?: Record<string, any>,
    fallbackCurrentStock?: number
  ): Promise<StockAdjustmentResult | null> => {
    const fallbackMap =
      fallbackCurrentStock !== undefined
        ? new Map([[materialId, fallbackCurrentStock]])
        : undefined;
    const results = await adjustMaterialStocksAtomic(
      [{ materialId, delta, extraUpdates }],
      fallbackMap
    );
    return results[0] || null;
  };

  /**
   * Atomically updates a project document using a Firestore transaction so
   * concurrent edits to different tasks, assemblies, or materialProcessing
   * entries on the same project never overwrite each other.
   *
   * `updater` receives the latest server project data and must return ONLY the
   * partial patch object of fields to modify (or null to abort/skip write).
   */
  const updateProjectAtomic = async (
    projectId: string,
    updater: (latestProject: Record<string, any>) => Record<string, any> | null,
    localFallbackProject?: Record<string, any>
  ): Promise<boolean> => {
    const ref = doc(db, 'projects', projectId);
    const now = new Date().toISOString();
    const isOnline = typeof window === 'undefined' ? true : window.navigator.onLine;

    if (!isOnline) {
      if (!localFallbackProject) return false;
      const patch = updater(localFallbackProject);
      if (!patch) return false;
      const cleaned = cleanFirestoreData({ ...patch, updatedAt: now });
      if (!checkPayloadSize('projects', cleaned)) return false;
      setDoc(ref, cleaned, { merge: true }).catch(() => {});
      notifySyncPending('projects');
      return true;
    }

    try {
      let committedPatch: Record<string, any> | null = null;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const latest = snap.data() as Record<string, any>;
        const patch = updater(latest);
        if (!patch) return;

        const cleaned = cleanFirestoreData({ ...patch, updatedAt: now });
        // Estimate resulting doc size before committing
        const estimatedDoc = { ...latest, ...cleaned };
        if (!checkPayloadSize('projects', estimatedDoc)) {
          throw new Error('Document exceeds the maximum size of 1 MB.');
        }
        tx.update(ref, cleaned);
        committedPatch = cleaned;
      });

      return Boolean(committedPatch);
    } catch (err) {
      handleWriteFailure('projects', projectId, err);
      return false;
    }
  };

  /**
   * Atomically sets a material's currentStock (and optional metadata updates) using
   * a Firestore transaction. When `expectedPreviousStock` is provided, rejects with
   * `{ committed: false, conflict: true, serverStock }` if another user changed the
   * stock in the meantime, preventing silent overwrites of concurrent MR issues.
   */
  const setMaterialStockAtomic = async (
    materialId: string,
    nextStock: number,
    expectedPreviousStock?: number,
    extraUpdates?: Record<string, any>
  ): Promise<SetMaterialStockResult> => {
    const safeInput = Number(nextStock);
    if (!Number.isFinite(safeInput) || safeInput < 0) {
      handleWriteFailure(
        'materials',
        materialId,
        new Error('Stock quantity must be a valid number of 0 or greater.')
      );
      return { committed: false };
    }

    const clampedNext = Math.max(0, Number(safeInput.toFixed(4)));
    const now = new Date().toISOString();
    const ref = doc(db, 'materials', materialId);
    const isOnline = typeof window === 'undefined' ? true : window.navigator.onLine;

    if (!isOnline) {
      const patch = cleanFirestoreData({
        id: materialId,
        currentStock: clampedNext,
        updatedAt: now,
        ...(extraUpdates || {}),
      });
      if (!checkPayloadSize('materials', patch)) return { committed: false };
      setDoc(ref, patch, { merge: true }).catch(() => {});
      notifySyncPending('materials');
      return {
        committed: true,
        previousStock: expectedPreviousStock,
        nextStock: clampedNext,
      };
    }

    try {
      const result = await runTransaction(db, async (tx): Promise<SetMaterialStockResult> => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          return { committed: false };
        }
        const data = snap.data();
        const serverStock =
          typeof data?.currentStock === 'number' && Number.isFinite(data.currentStock)
            ? data.currentStock
            : 0;

        if (
          expectedPreviousStock !== undefined &&
          Number.isFinite(expectedPreviousStock) &&
          Math.abs(serverStock - expectedPreviousStock) > 0.0001
        ) {
          return {
            committed: false,
            conflict: true,
            previousStock: expectedPreviousStock,
            serverStock,
          };
        }

        const patch = cleanFirestoreData({
          ...(extraUpdates || {}),
          currentStock: clampedNext,
          updatedAt: now,
        });
        tx.update(ref, patch);
        return {
          committed: true,
          previousStock: serverStock,
          serverStock: clampedNext,
          nextStock: clampedNext,
        };
      });

      if (result.conflict && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('app-toast', {
            detail: {
              message: `Stock changed by another user (now ${result.serverStock}). Refreshing latest value — please re-apply if needed.`,
              type: 'warning',
            },
          })
        );
      }

      return result;
    } catch (err) {
      handleWriteFailure('materials', materialId, err);
      return { committed: false };
    }
  };

  return {
    cleanFirestoreData,
    saveItem,
    removeItem,
    saveBatch,
    removeBatch,
    adjustMaterialStocksAtomic,
    updateMaterialStockAtomic,
    setMaterialStockAtomic,
    updateProjectAtomic,
  };
}

export default useFirestore;
