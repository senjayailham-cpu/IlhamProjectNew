import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { User } from '../types';

type Preferences = NonNullable<User['preferences']>;

const safeGetLS = (key: string): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const safeSetLS = (key: string, value: string) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch {}
};

export function useUserPreferences(currentUser: User | null) {
  const [prefs, setPrefs] = useState<Preferences>({});
  const [loaded, setLoaded] = useState(false);
  const userPrefsRef = useRef<User['preferences'] | undefined>(currentUser?.preferences);
  userPrefsRef.current = currentUser?.preferences;

  const getLocalFallback = useCallback((): Preferences => {
    return {
      sidebarCollapsed: safeGetLS('w2proj_sidebar_collapsed') === 'true',
      projectsViewMode: (safeGetLS('gantt_projects_viewMode') as any) || 'list',
      projectsFilterTab: safeGetLS('projectsFilterTab') || 'current',
      projectsSortBy: (safeGetLS('gantt_projects_sortBy') as any) || 'deadline',
      ganttShowSCurve: safeGetLS('gantt_showSCurve') === 'true',
      ganttAutoSchedule: safeGetLS('gantt_autoSchedule') !== 'false',
      ganttShowResourceLoad: safeGetLS('gantt_showResourceLoad') === 'true',
      matProcessingViewMode: safeGetLS('matProcessingViewMode') || 'board',
      ...(userPrefsRef.current || {}),
    };
  }, []);

  // Load on mount / user switch
  useEffect(() => {
    const localVals = getLocalFallback();

    if (!currentUser) {
      setPrefs(localVals);
      setLoaded(true);
      return;
    }

    const loadPrefs = async () => {
      setPrefs(localVals);

      try {
        const targetId = auth.currentUser?.uid || currentUser.id;
        const userDoc = await getDoc(doc(db, 'users', targetId));
        if (userDoc.exists()) {
          const data = userDoc.data();
          if (data.preferences) {
            setPrefs(prev => ({ ...prev, ...data.preferences }));
          }
        }
      } catch (err: any) {
        console.warn('Using local preferences fallback');
      } finally {
        setLoaded(true);
      }
    };
    loadPrefs();
  }, [currentUser?.id, getLocalFallback]);

  // Save a preference value
  const setPref = useCallback(async <K extends keyof Preferences>(
    key: K,
    value: Preferences[K]
  ) => {
    setPrefs(prev => ({ ...prev, [key]: value }));

    const lsMap: Partial<Record<keyof Preferences, string>> = {
      sidebarCollapsed: 'w2proj_sidebar_collapsed',
      projectsViewMode: 'gantt_projects_viewMode',
      projectsFilterTab: 'projectsFilterTab',
      projectsSortBy: 'gantt_projects_sortBy',
      ganttShowSCurve: 'gantt_showSCurve',
      ganttAutoSchedule: 'gantt_autoSchedule',
      ganttShowResourceLoad: 'gantt_showResourceLoad',
      matProcessingViewMode: 'matProcessingViewMode',
    };
    const lsKey = lsMap[key];
    if (lsKey) safeSetLS(lsKey, String(value));

    if (!currentUser) return;

    try {
      const targetId = auth.currentUser?.uid || currentUser.id;
      await updateDoc(doc(db, 'users', targetId), {
        [`preferences.${key}`]: value
      });
    } catch (err) {
      // Ignore permission or offline save errors gracefully
    }
  }, [currentUser?.id]);

  return { prefs, setPref, loaded };
}
