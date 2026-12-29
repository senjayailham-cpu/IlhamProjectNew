import type { Assembly, MaterialProcessing, Project, Task } from '../types';

const IGNORED_TOP_LEVEL_KEYS = new Set(['id', 'updatedAt']);

function normalizeValue(val: unknown): unknown {
  return val === undefined ? null : val;
}

/**
 * Key-order-insensitive deep equality check for plain Firestore JSON values.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  const na = normalizeValue(a);
  const nb = normalizeValue(b);
  if (Object.is(na, nb)) return true;
  if (na === null || nb === null || typeof na !== 'object' || typeof nb !== 'object') {
    return false;
  }
  if (Array.isArray(na) || Array.isArray(nb)) {
    if (!Array.isArray(na) || !Array.isArray(nb) || na.length !== nb.length) return false;
    for (let i = 0; i < na.length; i++) {
      if (!deepEqual(na[i], nb[i])) return false;
    }
    return true;
  }
  const objA = na as Record<string, unknown>;
  const objB = nb as Record<string, unknown>;
  const keys = new Set([...Object.keys(objA), ...Object.keys(objB)]);
  for (const k of keys) {
    if (!deepEqual(objA[k], objB[k])) return false;
  }
  return true;
}

function mergeById<T extends { id: string }>(
  baseList: T[] | undefined,
  nextList: T[] | undefined,
  latestList: T[] | undefined,
  mergeItem: (baseItem: T, nextItem: T, latestItem: T) => T
): T[] {
  const base = Array.isArray(baseList) ? baseList : [];
  const next = Array.isArray(nextList) ? nextList : [];
  const latest = Array.isArray(latestList) ? latestList : [];

  const baseMap = new Map(base.map((item) => [item.id, item]));
  const nextMap = new Map(next.map((item) => [item.id, item]));

  // Start from latest server list: delete removed items, patch modified items
  const result: T[] = [];
  const seenIds = new Set<string>();

  for (const latestItem of latest) {
    const id = latestItem.id;
    const baseItem = baseMap.get(id);
    const nextItem = nextMap.get(id);

    if (baseItem && !nextItem) {
      // Explicitly deleted by this user
      continue;
    }

    seenIds.add(id);
    if (baseItem && nextItem && !deepEqual(baseItem, nextItem)) {
      result.push(mergeItem(baseItem, nextItem, latestItem));
    } else if (!baseItem && nextItem && !deepEqual(latestItem, nextItem)) {
      // Both added/present with same ID: preserve latest and apply next's defined fields
      result.push({ ...latestItem, ...nextItem });
    } else {
      result.push(latestItem);
    }
  }

  // Append newly added items (in next, absent from base, and not yet in latest)
  for (const nextItem of next) {
    if (!baseMap.has(nextItem.id) && !seenIds.has(nextItem.id)) {
      result.push(nextItem);
      seenIds.add(nextItem.id);
    }
  }

  // Respect reordering only when the exact set of IDs matches base & no concurrent ID add/remove occurred
  const sameIdSet =
    base.length === next.length &&
    latest.length === result.length &&
    base.every((b) => nextMap.has(b.id));
  if (sameIdSet) {
    const baseOrder = base.map((b) => b.id);
    const nextOrder = next.map((n) => n.id);
    const userReordered = baseOrder.some((id, idx) => id !== nextOrder[idx]);
    if (userReordered) {
      const resultMap = new Map(result.map((r) => [r.id, r]));
      const reordered: T[] = [];
      for (const id of nextOrder) {
        const item = resultMap.get(id);
        if (item) {
          reordered.push(item);
          resultMap.delete(id);
        }
      }
      // Keep any concurrently added items at the end
      for (const leftover of resultMap.values()) {
        reordered.push(leftover);
      }
      return reordered;
    }
  }

  return result;
}

function patchObjectFields<T extends Record<string, any>>(
  baseObj: T,
  nextObj: T,
  latestObj: T,
  skipKeys?: Set<string>
): T {
  const merged: Record<string, any> = { ...latestObj };
  const keys = new Set([...Object.keys(baseObj), ...Object.keys(nextObj)]);
  for (const k of keys) {
    if (skipKeys?.has(k)) continue;
    if (!deepEqual(baseObj[k], nextObj[k])) {
      merged[k] = nextObj[k] === undefined ? null : nextObj[k];
    }
  }
  return merged as T;
}

function mergeTask(baseTask: Task, nextTask: Task, latestTask: Task): Task {
  return patchObjectFields(baseTask, nextTask, latestTask);
}

function mergeAssembly(baseAsm: Assembly, nextAsm: Assembly, latestAsm: Assembly): Assembly {
  const merged = patchObjectFields(baseAsm, nextAsm, latestAsm, new Set(['tasks']));
  if (!deepEqual(baseAsm.tasks, nextAsm.tasks)) {
    merged.tasks = mergeById<Task>(baseAsm.tasks, nextAsm.tasks, latestAsm.tasks, mergeTask);
  }
  return merged;
}

function mergeMaterialProcessing(
  baseMp: MaterialProcessing,
  nextMp: MaterialProcessing,
  latestMp: MaterialProcessing
): MaterialProcessing {
  return patchObjectFields(baseMp, nextMp, latestMp);
}

/**
 * Computes a minimal, concurrency-safe Firestore patch by diffing `baseProject -> nextProject`
 * and applying only those changes on top of the latest server snapshot (`latestServerProject`).
 *
 * Returns `null` when there are no actual differences to write.
 */
export function computeAtomicProjectPatch(
  baseProject: Partial<Project> | Record<string, any> | undefined,
  nextProject: Partial<Project> | Record<string, any>,
  latestServerProject: Record<string, any>
): Record<string, any> | null {
  if (!baseProject) {
    const fullPatch: Record<string, any> = {};
    for (const k of Object.keys(nextProject)) {
      if (IGNORED_TOP_LEVEL_KEYS.has(k)) continue;
      const val = (nextProject as Record<string, any>)[k];
      if (!deepEqual(latestServerProject[k], val)) {
        fullPatch[k] = val === undefined ? null : val;
      }
    }
    return Object.keys(fullPatch).length > 0 ? fullPatch : null;
  }

  const patch: Record<string, any> = {};
  const keys = new Set([...Object.keys(baseProject), ...Object.keys(nextProject)]);

  for (const k of keys) {
    if (IGNORED_TOP_LEVEL_KEYS.has(k)) continue;
    const baseVal = (baseProject as Record<string, any>)[k];
    const nextVal = (nextProject as Record<string, any>)[k];

    if (deepEqual(baseVal, nextVal)) continue;

    if (k === 'assemblies') {
      const mergedAssemblies = mergeById<Assembly>(
        baseVal as Assembly[] | undefined,
        nextVal as Assembly[] | undefined,
        latestServerProject.assemblies as Assembly[] | undefined,
        mergeAssembly
      );
      if (!deepEqual(latestServerProject.assemblies, mergedAssemblies)) {
        patch.assemblies = mergedAssemblies;
      }
    } else if (k === 'materialProcessing') {
      const mergedMps = mergeById<MaterialProcessing>(
        baseVal as MaterialProcessing[] | undefined,
        nextVal as MaterialProcessing[] | undefined,
        latestServerProject.materialProcessing as MaterialProcessing[] | undefined,
        mergeMaterialProcessing
      );
      if (!deepEqual(latestServerProject.materialProcessing, mergedMps)) {
        patch.materialProcessing = mergedMps;
      }
    } else {
      patch[k] = nextVal === undefined ? null : nextVal;
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Computes a concurrency-safe patch that appends new assemblies only if their IDs
 * do not already exist on the latest server project document.
 */
export function buildAppendAssembliesPatch(
  latestServerProject: Record<string, any>,
  newAssemblies: Assembly[]
): Record<string, any> | null {
  if (!newAssemblies.length) return null;
  const existing: Assembly[] = Array.isArray(latestServerProject.assemblies)
    ? latestServerProject.assemblies
    : [];
  const existingIds = new Set(existing.map((a) => a.id));
  const toAdd = newAssemblies.filter((a) => !existingIds.has(a.id));
  if (toAdd.length === 0) return null;
  return { assemblies: [...existing, ...toAdd] };
}
