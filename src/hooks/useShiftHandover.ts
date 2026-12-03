import { useState, useEffect, useCallback } from 'react';
import { ShiftHandoverNote } from '../types';

const STORAGE_KEY = 'epc_shift_handover_notes';
const LEGACY_STORAGE_KEY = 'austin_shift_handover_notes';

const INITIAL_NOTES: ShiftHandoverNote[] = [
  {
    id: 'handover-init-1',
    note: 'Sub-assembly Tray Section A welding is 80% complete. Night shift please continue welding joints 4 & 5 and prepare fitting for Assembly B.',
    authorName: 'Coordinator Senjaya',
    authorRole: 'coordinator',
    targetShift: 'Night Shift',
    priority: 'important',
    createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    isPinned: true,
    station: 'Workshop 1 - Bay 2',
    acknowledgedBy: ['Supervisor Hendra', 'Operator Joko']
  },
  {
    id: 'handover-init-2',
    note: '12mm plate cutting for Hopper Project is 100% complete. Leftover plate material has been stacked in Bay 1 buffer rack. Please have QC perform dimensional checks before handover to the fit-up team.',
    authorName: 'Coordinator Bambang',
    authorRole: 'coordinator',
    targetShift: 'Day Shift',
    priority: 'normal',
    createdAt: new Date(Date.now() - 3600000 * 10).toISOString(),
    isPinned: false,
    station: 'Cutting & CNC Station',
    acknowledgedBy: ['Coordinator Senjaya']
  },
  {
    id: 'handover-init-3',
    note: 'ATTENTION: Hydraulic Bending Machine 2 has a minor oil leak. Maintenance has been notified for early morning shift check. Use Bending Machine 1 for L-profile flange bending.',
    authorName: 'Shift Leader Ridwan',
    authorRole: 'coordinator',
    targetShift: 'Day Shift',
    priority: 'urgent',
    createdAt: new Date(Date.now() - 3600000 * 18).toISOString(),
    isPinned: false,
    station: 'Forming & Bending Bay',
    acknowledgedBy: ['Coordinator Bambang', 'Coordinator Senjaya', 'Maintenance Rudi']
  },
  {
    id: 'handover-init-4',
    note: 'NDT (MPI) inspection for critical main frame joints has been submitted to Quality Control (RFI-084). Test results are scheduled for 10:00 AM.',
    authorName: 'QC Inspector Arif',
    authorRole: 'quality_control',
    targetShift: 'Shift 1',
    priority: 'important',
    createdAt: new Date(Date.now() - 3600000 * 26).toISOString(),
    isPinned: false,
    station: 'QC Inspection Bay',
    acknowledgedBy: ['Coordinator Senjaya']
  },
  {
    id: 'handover-init-5',
    note: 'Night overtime crew completed assembly of 4 baseplate structure units. Note: LB-52 welding wire stock in locker has 2 boxes left, please request logistics restock.',
    authorName: 'Coordinator Darmawan',
    authorRole: 'coordinator',
    targetShift: 'Night Shift',
    priority: 'normal',
    createdAt: new Date(Date.now() - 3600000 * 34).toISOString(),
    isPinned: false,
    station: 'Assembly Line 3',
    acknowledgedBy: ['Shift Leader Ridwan']
  }
];

export function useShiftHandover(currentUser?: { name: string; role?: string } | null) {
  const [notes, setNotes] = useState<ShiftHandoverNote[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // If fewer than 5 notes, merge non-existing INITIAL_NOTES to ensure rich 5-shift history
          if (parsed.length < 5) {
            const existingIds = new Set(parsed.map(n => n.id));
            const merged = [...parsed];
            for (const initNote of INITIAL_NOTES) {
              if (!existingIds.has(initNote.id)) {
                merged.push(initNote);
              }
            }
            return merged;
          }
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse shift handover notes from localStorage:', e);
    }
    return INITIAL_NOTES;
  });

  // Save changes to localStorage and dispatch custom event
  const persistNotes = useCallback((newNotes: ShiftHandoverNote[]) => {
    setNotes(newNotes);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newNotes));
      window.dispatchEvent(new Event('epc_shift_handover_update'));
    } catch (e) {
      console.error('Failed to save shift handover notes:', e);
    }
  }, []);

  // Sync across tabs or multi-instance
  useEffect(() => {
    const handleStorageUpdate = () => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setNotes(parsed);
          }
        }
      } catch (e) {
        // ignore
      }
    };

    window.addEventListener('storage', handleStorageUpdate);
    window.addEventListener('epc_shift_handover_update', handleStorageUpdate);

    return () => {
      window.removeEventListener('storage', handleStorageUpdate);
      window.removeEventListener('epc_shift_handover_update', handleStorageUpdate);
    };
  }, []);

  // Active / Pinned Note (The newest pinned note)
  const pinnedNote = notes.find(n => n.isPinned) || null;

  // Pin a new note
  const pinNote = useCallback((params: {
    note: string;
    targetShift?: string;
    priority?: 'normal' | 'important' | 'urgent';
    station?: string;
    authorName?: string;
    authorRole?: string;
  }) => {
    const now = new Date().toISOString();
    const newNote: ShiftHandoverNote = {
      id: `handover-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      note: params.note.trim(),
      authorName: params.authorName || currentUser?.name || 'Field Coordinator',
      authorRole: params.authorRole || currentUser?.role || 'coordinator',
      targetShift: params.targetShift || 'Next Shift',
      priority: params.priority || 'normal',
      createdAt: now,
      isPinned: true,
      station: params.station || '',
      acknowledgedBy: []
    };

    // Unpin other notes when pinning a new active one, and prepend
    const updated = [
      newNote,
      ...notes.map(n => ({ ...n, isPinned: false }))
    ];

    persistNotes(updated);
    return newNote;
  }, [currentUser, notes, persistNotes]);

  // Unpin active note
  const unpinNote = useCallback((id: string) => {
    const updated = notes.map(n => n.id === id ? { ...n, isPinned: false } : n);
    persistNotes(updated);
  }, [notes, persistNotes]);

  // Toggle pin status
  const togglePin = useCallback((id: string) => {
    const target = notes.find(n => n.id === id);
    if (!target) return;
    const willPin = !target.isPinned;
    const updated = notes.map(n => {
      if (n.id === id) {
        return { ...n, isPinned: willPin };
      }
      // If we are pinning this, unpin others to keep single primary pinned note
      if (willPin) {
        return { ...n, isPinned: false };
      }
      return n;
    });
    persistNotes(updated);
  }, [notes, persistNotes]);

  // Acknowledge note
  const acknowledgeNote = useCallback((id: string, userName?: string) => {
    const nameToUse = userName || currentUser?.name || 'Field Staff';
    const updated = notes.map(n => {
      if (n.id === id) {
        const currentAck = n.acknowledgedBy || [];
        if (!currentAck.includes(nameToUse)) {
          return { ...n, acknowledgedBy: [...currentAck, nameToUse] };
        }
      }
      return n;
    });
    persistNotes(updated);
  }, [currentUser, notes, persistNotes]);

  // Update an existing note
  const updateNote = useCallback((id: string, updates: Partial<ShiftHandoverNote>) => {
    const updated = notes.map(n => n.id === id ? { ...n, ...updates } : n);
    persistNotes(updated);
  }, [notes, persistNotes]);

  // Delete note
  const deleteNote = useCallback((id: string) => {
    const updated = notes.filter(n => n.id !== id);
    persistNotes(updated);
  }, [notes, persistNotes]);

  return {
    notes,
    pinnedNote,
    pinNote,
    unpinNote,
    togglePin,
    acknowledgeNote,
    updateNote,
    deleteNote
  };
}
