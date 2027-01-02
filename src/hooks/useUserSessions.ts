import { useState, useEffect, useCallback } from 'react';
import { UserSessionLog, UserRoleType } from '../types';
import { db, auth } from '../services/firebase';
import { csvSafeCell, getLocalDateStr } from '../utils/helpers';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit
} from 'firebase/firestore';

function getDeviceDescription(): string {
  if (typeof window === 'undefined' || !window.navigator) return 'Web Browser';
  const ua = window.navigator.userAgent;
  let browser = 'Browser';
  if (ua.includes('Chrome') && !ua.includes('Edg')) browser = 'Chrome';
  else if (ua.includes('Edg')) browser = 'Edge';
  else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';
  else if (ua.includes('Firefox')) browser = 'Firefox';

  let platform = 'Desktop';
  if (/Android/i.test(ua)) platform = 'Mobile (Android)';
  else if (/iPhone|iPad|iPod/i.test(ua)) platform = 'Mobile (iOS)';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Macintosh|Mac OS/i.test(ua)) platform = 'macOS';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  return `${browser} (${platform})`;
}

export function useUserSessions() {
  const [sessions, setSessions] = useState<UserSessionLog[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Firestore Real-Time Subscription gated cleanly on onAuthStateChanged
  useEffect(() => {
    let unsubSnapshot: (() => void) | null = null;

    const cleanupSnapshot = () => {
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      cleanupSnapshot();
      if (!user) {
        setSessions([]);
        setIsLoading(false);
        return;
      }

      try {
        const q = query(
          collection(db, 'userSessions'),
          orderBy('loginTs', 'desc'),
          limit(200)
        );

        unsubSnapshot = onSnapshot(
          q,
          (snapshot) => {
            const list: UserSessionLog[] = [];
            snapshot.forEach((docSnap) => {
              const data = docSnap.data() as UserSessionLog;
              list.push({
                ...data,
                id: docSnap.id
              });
            });

            list.sort((a, b) => new Date(b.loginTs).getTime() - new Date(a.loginTs).getTime());
            setSessions(list);
            setIsLoading(false);
          },
          (error) => {
            console.warn('userSessions subscription error:', error);
            setIsLoading(false);
          }
        );
      } catch (err) {
        console.warn('Could not establish userSessions listener:', err);
        setIsLoading(false);
      }
    });

    return () => {
      cleanupSnapshot();
      unsubAuth();
    };
  }, []);

  // Record a Login Event
  const recordLogin = useCallback(async (
    user: { id: string; name: string; role: UserRoleType },
    sessionId: string
  ): Promise<string> => {
    const logId = `sess_${user.id}_${Date.now()}`;
    const nowIso = new Date().toISOString();
    const newSession: UserSessionLog = {
      id: logId,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      loginTs: nowIso,
      logoutTs: null,
      status: 'active',
      deviceInfo: getDeviceDescription(),
      sessionId: sessionId,
      durationMinutes: null
    };

    // Optimistic in-memory update; Firestore listener stays authoritative
    setSessions((prev) => [newSession, ...prev.filter(s => s.id !== logId)]);

    sessionStorage.setItem('w2proj_active_log_id', logId);
    sessionStorage.setItem('w2proj_active_login_ts', nowIso);

    try {
      await setDoc(doc(db, 'userSessions', logId), newSession, { merge: true });
    } catch (err) {
      console.warn('Could not save login session to Firestore:', err);
    }

    return logId;
  }, []);

  // Record a Logout Event
  const recordLogout = useCallback(async (
    userId?: string,
    sessionId?: string,
    explicitLogId?: string
  ) => {
    const activeLogId = explicitLogId || sessionStorage.getItem('w2proj_active_log_id');
    const loginTsStr = sessionStorage.getItem('w2proj_active_login_ts');
    const nowIso = new Date().toISOString();

    let durationMinutes: number | null = null;
    if (loginTsStr) {
      const loginTime = new Date(loginTsStr).getTime();
      const nowTime = new Date(nowIso).getTime();
      durationMinutes = Math.max(1, Math.round((nowTime - loginTime) / (1000 * 60)));
    }

    setSessions((prev) =>
      prev.map((s) => {
        if (
          (activeLogId && s.id === activeLogId) ||
          (sessionId && s.sessionId === sessionId) ||
          (userId && s.userId === userId && s.status === 'active')
        ) {
          const calcDuration = s.loginTs
            ? Math.max(1, Math.round((new Date(nowIso).getTime() - new Date(s.loginTs).getTime()) / (1000 * 60)))
            : durationMinutes || 1;
          return {
            ...s,
            logoutTs: nowIso,
            status: 'logged_out' as const,
            durationMinutes: calcDuration
          };
        }
        return s;
      })
    );

    if (activeLogId) {
      try {
        await updateDoc(doc(db, 'userSessions', activeLogId), {
          logoutTs: nowIso,
          status: 'logged_out',
          durationMinutes: durationMinutes || 1
        });
      } catch (err) {
        console.warn('Could not update logout session in Firestore:', err);
      }
    }

    sessionStorage.removeItem('w2proj_active_log_id');
    sessionStorage.removeItem('w2proj_active_login_ts');
  }, []);

  // Delete a specific session log
  const deleteSessionLog = useCallback(async (id: string) => {
    setSessions((prev) => prev.filter(s => s.id !== id));

    try {
      await deleteDoc(doc(db, 'userSessions', id));
    } catch (err) {
      console.warn('Could not delete session log from Firestore:', err);
    }
  }, []);

  // Clear local view state (Firestore deletion remains admin-controlled per record)
  const clearSessionLogs = useCallback(async () => {
    setSessions([]);
  }, []);

  // Export to CSV helper
  const exportSessionsToCSV = useCallback((dataToExport: UserSessionLog[]) => {
    if (!dataToExport || dataToExport.length === 0) return;

    const headers = [
      'Log ID',
      'User ID',
      'User Name',
      'Role / Position',
      'Session Status',
      'Login Time',
      'Logout Time',
      'Duration (Minutes)',
      'Device / Browser',
      'Session ID'
    ];

    const rows = dataToExport.map((s) => {
      const loginFormatted = new Date(s.loginTs).toLocaleString('en-US');
      const logoutFormatted = s.logoutTs ? new Date(s.logoutTs).toLocaleString('en-US') : 'Active Now';
      const durationStr = s.durationMinutes !== null && s.durationMinutes !== undefined 
        ? `${s.durationMinutes} min` 
        : (s.status === 'active' ? 'Active' : '-');

      return [
        csvSafeCell(s.id, true),
        csvSafeCell(s.userId, true),
        csvSafeCell(s.userName, true),
        csvSafeCell(s.userRole, true),
        csvSafeCell(s.status === 'active' ? 'ONLINE / ACTIVE' : 'LOGGED OUT', true),
        csvSafeCell(loginFormatted, true),
        csvSafeCell(logoutFormatted, true),
        csvSafeCell(durationStr, true),
        csvSafeCell(s.deviceInfo || 'Web', true),
        csvSafeCell(s.sessionId, true)
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Austin_User_Login_Audit_Logs_${getLocalDateStr()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, []);

  return {
    sessions,
    isLoading,
    recordLogin,
    recordLogout,
    deleteSessionLog,
    clearSessionLogs,
    exportSessionsToCSV
  };
}
