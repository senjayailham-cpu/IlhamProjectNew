import { useState, useEffect } from 'react';
import { db, auth } from '../firebase';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { MasterDataEntry } from '../types';
import { uid } from '../utils';

export function useMasterData(enabled: boolean) {
  const [entries, setEntries] = useState<MasterDataEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!enabled) {
      setEntries([]);
      setLoading(false);
      return;
    }

    // Clear legacy localStorage cache once (IndexedDB handles offline persistence)
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('epc_masterdata_cache_v1');
        localStorage.removeItem('austin_masterdata_cache_v1');
      }
    } catch {}

    const colRef = collection(db, 'masterData');
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const list: MasterDataEntry[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...d.data() } as MasterDataEntry);
        });
        setEntries(list);
        setLoading(false);
      },
      (error) => {
        console.warn('Firestore real-time sync notice on masterData:', error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [enabled]);

  const ensureEntry = async (
    category: MasterDataEntry['category'],
    value: string,
    gaNumber?: string
  ): Promise<void> => {
    if (!value || !value.trim()) return;
    const trimmedValue = value.trim();
    const normalizedValue = trimmedValue.toLowerCase();

    // Optimistically update local entries state immediately
    const existing = entries.find(
      (e) => e.category === category && e.normalizedValue === normalizedValue
    );

    const generatedId = existing ? existing.id : 'md_' + uid();
    const nowIso = new Date().toISOString();

    if (existing) {
      const updatedList = entries.map(e =>
        e.id === existing.id
          ? {
              ...e,
              usageCount: (e.usageCount || 0) + 1,
              lastUsedAt: nowIso,
              ...(gaNumber && gaNumber.trim() && !e.gaNumber ? { gaNumber: gaNumber.trim().toUpperCase() } : {})
            }
          : e
      );
      setEntries(updatedList);
    } else {
      const tempEntry: MasterDataEntry = {
        id: generatedId,
        category,
        value: trimmedValue,
        normalizedValue,
        usageCount: 1,
        createdAt: nowIso,
        lastUsedAt: nowIso,
        createdBy: auth.currentUser?.displayName || auth.currentUser?.email || 'System',
        ...(gaNumber && gaNumber.trim() ? { gaNumber: gaNumber.trim().toUpperCase() } : {})
      };
      setEntries(prev => [...prev, tempEntry]);
    }

    // Only commit to Firestore cloud if user is fully authenticated
    if (!auth.currentUser) {
      return;
    }

    try {
      if (existing) {
        const docRef = doc(db, 'masterData', existing.id);
        const updates: Record<string, any> = {
          usageCount: increment(1),
          lastUsedAt: nowIso,
        };
        if (gaNumber && gaNumber.trim() && !existing.gaNumber) {
          updates.gaNumber = gaNumber.trim().toUpperCase();
        }
        await updateDoc(docRef, updates);
      } else {
        const docRef = doc(db, 'masterData', generatedId);
        const newEntry: MasterDataEntry = {
          id: generatedId,
          category,
          value: trimmedValue,
          normalizedValue,
          usageCount: 1,
          createdAt: nowIso,
          lastUsedAt: nowIso,
          createdBy: auth.currentUser?.displayName || auth.currentUser?.email || 'System',
        };
        if (gaNumber && gaNumber.trim()) {
          newEntry.gaNumber = gaNumber.trim().toUpperCase();
        }
        await setDoc(docRef, newEntry);
      }
    } catch (error: any) {
      if (error?.code !== 'permission-denied') {
        console.warn('Notice in ensureEntry Firestore sync:', error);
      }
    }
  };

  const getSuggestions = (category: MasterDataEntry['category'], query: string): MasterDataEntry[] => {
    if (!query || typeof query !== 'string' || !query.trim()) return [];
    const lowerQuery = query.toLowerCase().trim();
    return entries
      .filter((e) => e.category === category && (e.value || '').toLowerCase().includes(lowerQuery))
      .sort((a, b) => {
        if (b.usageCount !== a.usageCount) {
          return b.usageCount - a.usageCount;
        }
        return (new Date(b.lastUsedAt).getTime() || 0) - (new Date(a.lastUsedAt).getTime() || 0);
      })
      .slice(0, 8);
  };

  const deleteEntry = async (id: string): Promise<void> => {
    try {
      await deleteDoc(doc(db, 'masterData', id));
    } catch (error) {
      console.error('Error in deleteEntry:', error);
    }
  };

  const mergeEntries = async (keepId: string, mergeFromIds: string[]): Promise<void> => {
    try {
      const mainEntry = entries.find((e) => e.id === keepId);
      if (!mainEntry) return;

      let addedUsageCount = 0;
      let mergedGaNumber = mainEntry.gaNumber;

      for (const id of mergeFromIds) {
        const entry = entries.find((e) => e.id === id);
        if (entry) {
          addedUsageCount += entry.usageCount || 0;
          if (!mergedGaNumber && entry.gaNumber) {
            mergedGaNumber = entry.gaNumber;
          }
        }
      }

      const mainRef = doc(db, 'masterData', keepId);
      const mergeUpdates: Record<string, any> = {
        lastUsedAt: new Date().toISOString(),
        ...(mergedGaNumber ? { gaNumber: mergedGaNumber } : {}),
      };
      if (addedUsageCount > 0) {
        mergeUpdates.usageCount = increment(addedUsageCount);
      }
      await updateDoc(mainRef, mergeUpdates);

      const batch = writeBatch(db);
      for (const id of mergeFromIds) {
        batch.delete(doc(db, 'masterData', id));
      }
      await batch.commit();
    } catch (error) {
      console.error('Error in mergeEntries:', error);
    }
  };

  return {
    entries,
    loading,
    ensureEntry,
    getSuggestions,
    deleteEntry,
    mergeEntries,
  };
}

export default useMasterData;
