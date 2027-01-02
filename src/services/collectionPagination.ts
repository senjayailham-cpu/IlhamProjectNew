import { create } from 'zustand';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  startAfter,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firebase';
import { useAppStore } from '../store/useAppStore';
import { showToast } from '../components/Toast';

export type PaginatedCollectionName =
  | 'timesheets'
  | 'inspections'
  | 'materialRequests'
  | 'consumptionLogs'
  | 'wireLogs';

interface CollectionConfig {
  dateField: 'date' | 'requestedDate';
  initialLimit: number;
  pageSize: number;
  rangeLimit: number;
  label: string;
}

export const PAGINATED_COLLECTION_CONFIG: Record<PaginatedCollectionName, CollectionConfig> = {
  timesheets: {
    dateField: 'date',
    initialLimit: 600,
    pageSize: 300,
    rangeLimit: 1000,
    label: 'timesheets',
  },
  inspections: {
    dateField: 'requestedDate',
    initialLimit: 350,
    pageSize: 200,
    rangeLimit: 600,
    label: 'inspections',
  },
  materialRequests: {
    dateField: 'requestedDate',
    initialLimit: 350,
    pageSize: 200,
    rangeLimit: 600,
    label: 'material requests',
  },
  consumptionLogs: {
    dateField: 'date',
    initialLimit: 250,
    pageSize: 200,
    rangeLimit: 800,
    label: 'consumption logs',
  },
  wireLogs: {
    dateField: 'date',
    initialLimit: 200,
    pageSize: 150,
    rangeLimit: 600,
    label: 'wire logs',
  },
};

export interface CollectionPageState {
  isLoading: boolean;
  isRangeLoading: boolean;
  hasMore: boolean;
  loadedCount: number;
  oldestDate: string | null;
  olderFetchedCount: number;
  lastError: string | null;
}

const DEFAULT_PAGE_STATE: CollectionPageState = {
  isLoading: false,
  isRangeLoading: false,
  hasMore: true,
  loadedCount: 0,
  oldestDate: null,
  olderFetchedCount: 0,
  lastError: null,
};

interface PaginationStore {
  collections: Record<PaginatedCollectionName, CollectionPageState>;
  setCollectionState: (
    colName: PaginatedCollectionName,
    patch: Partial<CollectionPageState>
  ) => void;
  resetAll: () => void;
}

export const usePaginationStore = create<PaginationStore>((set) => ({
  collections: {
    timesheets: { ...DEFAULT_PAGE_STATE },
    inspections: { ...DEFAULT_PAGE_STATE },
    materialRequests: { ...DEFAULT_PAGE_STATE },
    consumptionLogs: { ...DEFAULT_PAGE_STATE },
    wireLogs: { ...DEFAULT_PAGE_STATE },
  },
  setCollectionState: (colName, patch) =>
    set((state) => ({
      collections: {
        ...state.collections,
        [colName]: { ...state.collections[colName], ...patch },
      },
    })),
  resetAll: () =>
    set({
      collections: {
        timesheets: { ...DEFAULT_PAGE_STATE },
        inspections: { ...DEFAULT_PAGE_STATE },
        materialRequests: { ...DEFAULT_PAGE_STATE },
        consumptionLogs: { ...DEFAULT_PAGE_STATE },
        wireLogs: { ...DEFAULT_PAGE_STATE },
      },
    }),
}));

// Non-reactive caches for DocumentSnapshot cursors, live heads, and older fetched docs
const liveHeadCache: Record<PaginatedCollectionName, any[]> = {
  timesheets: [],
  inspections: [],
  materialRequests: [],
  consumptionLogs: [],
  wireLogs: [],
};

const olderDocsCache: Record<PaginatedCollectionName, Map<string, any>> = {
  timesheets: new Map(),
  inspections: new Map(),
  materialRequests: new Map(),
  consumptionLogs: new Map(),
  wireLogs: new Map(),
};

const cursorCache: Record<PaginatedCollectionName, QueryDocumentSnapshot<DocumentData> | null> = {
  timesheets: null,
  inspections: null,
  materialRequests: null,
  consumptionLogs: null,
  wireLogs: null,
};

const cursorInitialized: Record<PaginatedCollectionName, boolean> = {
  timesheets: false,
  inspections: false,
  materialRequests: false,
  consumptionLogs: false,
  wireLogs: false,
};

function isPaginatedCollection(colName: string): colName is PaginatedCollectionName {
  return (
    colName === 'timesheets' ||
    colName === 'inspections' ||
    colName === 'materialRequests' ||
    colName === 'consumptionLogs' ||
    colName === 'wireLogs'
  );
}

function normalizeDateStr(val: unknown): string {
  if (!val) return '';
  return String(val).slice(0, 10);
}

function mergeAndSort(colName: PaginatedCollectionName): any[] {
  const { dateField } = PAGINATED_COLLECTION_CONFIG[colName];
  const merged = new Map<string, any>();

  // Older docs first so live real-time head always wins for overlapping IDs
  olderDocsCache[colName].forEach((docData, id) => {
    merged.set(id, docData);
  });
  for (const item of liveHeadCache[colName]) {
    const id = item?.id;
    if (id) {
      merged.set(id, item);
    }
  }

  const list = Array.from(merged.values());
  list.sort((a, b) => {
    const da = normalizeDateStr(a?.[dateField]);
    const dbDate = normalizeDateStr(b?.[dateField]);
    if (dbDate !== da) return dbDate.localeCompare(da);
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
  return list;
}

function findOldestDate(colName: PaginatedCollectionName, list: any[]): string | null {
  const { dateField } = PAGINATED_COLLECTION_CONFIG[colName];
  let oldest: string | null = null;
  for (const item of list) {
    const d = normalizeDateStr(item?.[dateField]);
    if (!d) continue;
    if (!oldest || d < oldest) {
      oldest = d;
    }
  }
  return oldest;
}

function pushMergedToAppStore(colName: PaginatedCollectionName, merged: any[]) {
  const store = useAppStore.getState();
  if (colName === 'timesheets') store.setTimesheets(merged);
  else if (colName === 'inspections') store.setInspections(merged);
  else if (colName === 'materialRequests') store.setMaterialRequests(merged);
  else if (colName === 'consumptionLogs') store.setConsumptionLogs(merged);
  else if (colName === 'wireLogs') store.setWireLogs(merged);
}

/**
 * Called by App.tsx onSnapshot for paginated collections.
 * Preserves previously loaded older records and initializes the pagination cursor
 * from the tail of the first live head snapshot.
 */
export function applyLiveHeadSnapshot(
  colName: string,
  liveList: any[],
  docSnapshots?: QueryDocumentSnapshot<DocumentData>[]
): any[] {
  if (!isPaginatedCollection(colName)) return liveList;

  const cfg = PAGINATED_COLLECTION_CONFIG[colName];
  liveHeadCache[colName] = liveList;

  // Keep cursor anchored to the oldest doc of the initial live head until user paginates
  if (!cursorInitialized[colName] && docSnapshots) {
    cursorInitialized[colName] = true;
    cursorCache[colName] = docSnapshots.length > 0 ? docSnapshots[docSnapshots.length - 1] : null;
    usePaginationStore.getState().setCollectionState(colName, {
      hasMore: docSnapshots.length >= cfg.initialLimit,
    });
  } else if (
    !usePaginationStore.getState().collections[colName].olderFetchedCount &&
    docSnapshots
  ) {
    // Before user has loaded older pages, refresh tail cursor cleanly
    cursorCache[colName] = docSnapshots.length > 0 ? docSnapshots[docSnapshots.length - 1] : null;
    usePaginationStore.getState().setCollectionState(colName, {
      hasMore: docSnapshots.length >= cfg.initialLimit,
    });
  }

  const merged = mergeAndSort(colName);
  usePaginationStore.getState().setCollectionState(colName, {
    loadedCount: merged.length,
    oldestDate: findOldestDate(colName, merged),
  });
  return merged;
}

/**
 * Removes a deleted document ID from the older-docs cache so future live snapshots
 * never resurrect a record that was deleted while viewing historical pages.
 */
export function removeOlderCachedDoc(colName: PaginatedCollectionName, id: string) {
  if (!id) return;
  const deleted = olderDocsCache[colName].delete(id);
  if (deleted) {
    const merged = mergeAndSort(colName);
    usePaginationStore.getState().setCollectionState(colName, {
      loadedCount: merged.length,
      oldestDate: findOldestDate(colName, merged),
      olderFetchedCount: olderDocsCache[colName].size,
    });
  }
}

/**
 * Resets all pagination caches and Zustand metadata (call on logout / account switch).
 */
export function resetAllPagination() {
  (
    [
      'timesheets',
      'inspections',
      'materialRequests',
      'consumptionLogs',
      'wireLogs',
    ] as PaginatedCollectionName[]
  ).forEach(
    (colName) => {
      liveHeadCache[colName] = [];
      olderDocsCache[colName].clear();
      cursorCache[colName] = null;
      cursorInitialized[colName] = false;
    }
  );
  usePaginationStore.getState().resetAll();
}

/**
 * Loads the next older page using Firestore's DocumentSnapshot cursor (`startAfter`).
 * Uses default single-field descending index — zero composite index required.
 */
export async function loadOlderRecords(colName: PaginatedCollectionName): Promise<number> {
  const cfg = PAGINATED_COLLECTION_CONFIG[colName];
  const state = usePaginationStore.getState().collections[colName];
  if (state.isLoading || !state.hasMore) return 0;

  const cursor = cursorCache[colName];
  if (!cursor) {
    usePaginationStore.getState().setCollectionState(colName, { hasMore: false });
    return 0;
  }

  usePaginationStore.getState().setCollectionState(colName, {
    isLoading: true,
    lastError: null,
  });

  try {
    const colRef = collection(db, colName);
    const q = query(
      colRef,
      orderBy(cfg.dateField, 'desc'),
      startAfter(cursor),
      limit(cfg.pageSize)
    );
    const snap = await getDocs(q);

    let added = 0;
    const liveIds = new Set(liveHeadCache[colName].map((x) => x?.id).filter(Boolean));
    snap.docs.forEach((d) => {
      const data = d.data();
      const id = data.id || d.id;
      if (!id) return;
      if (!liveIds.has(id) && !olderDocsCache[colName].has(id)) {
        added++;
      }
      olderDocsCache[colName].set(id, { ...data, id });
    });

    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : cursor;
    cursorCache[colName] = nextCursor;
    const hasMore = snap.docs.length >= cfg.pageSize;

    const merged = mergeAndSort(colName);
    pushMergedToAppStore(colName, merged);
    usePaginationStore.getState().setCollectionState(colName, {
      isLoading: false,
      hasMore,
      loadedCount: merged.length,
      oldestDate: findOldestDate(colName, merged),
      olderFetchedCount: olderDocsCache[colName].size,
    });

    if (added > 0) {
      showToast(`Loaded ${added} older ${cfg.label}.`, 'success');
    } else if (!hasMore) {
      showToast(`All historical ${cfg.label} are loaded.`, 'info');
    }
    return added;
  } catch (err: any) {
    const msg = err?.message || `Failed to load older ${cfg.label}.`;
    console.error(`Pagination error on ${colName}:`, err);
    usePaginationStore.getState().setCollectionState(colName, {
      isLoading: false,
      lastError: msg,
    });
    showToast(msg, 'error');
    return 0;
  }
}

/**
 * Fetches records for an explicit YYYY-MM-DD date range from Firestore and merges
 * them into the in-memory store so historical months/dates load in one shot.
 */
export async function loadRecordsByDateRange(
  colName: PaginatedCollectionName,
  fromDate: string,
  toDate: string
): Promise<{ fetched: number; added: number; truncated: boolean }> {
  const cfg = PAGINATED_COLLECTION_CONFIG[colName];
  if (!fromDate || !toDate) {
    showToast('Please select both start and end dates.', 'warning');
    return { fetched: 0, added: 0, truncated: false };
  }

  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;

  usePaginationStore.getState().setCollectionState(colName, {
    isRangeLoading: true,
    lastError: null,
  });

  try {
    const colRef = collection(db, colName);
    const q = query(
      colRef,
      where(cfg.dateField, '>=', start),
      where(cfg.dateField, '<=', `${end}\uf8ff`),
      orderBy(cfg.dateField, 'desc'),
      limit(cfg.rangeLimit)
    );
    const snap = await getDocs(q);

    let added = 0;
    const liveIds = new Set(liveHeadCache[colName].map((x) => x?.id).filter(Boolean));
    snap.docs.forEach((d) => {
      const data = d.data();
      const id = data.id || d.id;
      if (!id) return;
      if (!liveIds.has(id) && !olderDocsCache[colName].has(id)) {
        added++;
      }
      olderDocsCache[colName].set(id, { ...data, id });
    });

    const merged = mergeAndSort(colName);
    pushMergedToAppStore(colName, merged);
    usePaginationStore.getState().setCollectionState(colName, {
      isRangeLoading: false,
      loadedCount: merged.length,
      oldestDate: findOldestDate(colName, merged),
      olderFetchedCount: olderDocsCache[colName].size,
    });

    const truncated = snap.docs.length >= cfg.rangeLimit;
    if (snap.docs.length === 0) {
      showToast(`No ${cfg.label} found between ${start} and ${end}.`, 'info');
    } else if (truncated) {
      showToast(
        `Loaded ${snap.docs.length} ${cfg.label} (cap reached — narrow the date range for older entries).`,
        'warning'
      );
    } else if (added > 0) {
      showToast(`Loaded ${added} additional ${cfg.label} (${start} to ${end}).`, 'success');
    } else {
      showToast(`All ${snap.docs.length} ${cfg.label} in ${start} to ${end} are already loaded.`, 'info');
    }

    return { fetched: snap.docs.length, added, truncated };
  } catch (err: any) {
    const msg = err?.message || `Failed to load ${cfg.label} for date range.`;
    console.error(`Date-range fetch error on ${colName}:`, err);
    usePaginationStore.getState().setCollectionState(colName, {
      isRangeLoading: false,
      lastError: msg,
    });
    showToast(msg, 'error');
    return { fetched: 0, added: 0, truncated: false };
  }
}
