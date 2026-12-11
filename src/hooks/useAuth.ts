import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { DEFAULT_USERS } from '../mockData';
import { db, auth, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, firebaseConfig } from '../services/firebase';
import { EmailAuthProvider, onAuthStateChanged, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { sha256, cleanFirestoreData, handleFirestoreError, OperationType, getLocalDateStr, isAustinEmailDomain } from '../utils/helpers';
import { showToast } from '../components/Toast';

interface AuthContextType {
  currentUser: User | null;
  setCurrentUser: React.Dispatch<React.SetStateAction<User | null>>;
  fbUser: any;
  setFbUser: React.Dispatch<React.SetStateAction<any>>;
  users: User[];
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  loginId: string;
  setLoginId: (id: string) => void;
  loginPass: string;
  setLoginPass: (pass: string) => void;
  loginError: string;
  setLoginError: (err: string) => void;
  logoutConfirmOpen: boolean;
  setLogoutConfirmOpen: (open: boolean) => void;
  changePasswordModalOpen: boolean;
  setChangePasswordModalOpen: (open: boolean) => void;
  currentPasswordInput: string;
  setCurrentPasswordInput: (pass: string) => void;
  newPasswordInput: string;
  setNewPasswordInput: (pass: string) => void;
  confirmPasswordInput: string;
  setConfirmPasswordInput: (pass: string) => void;
  changePasswordError: string;
  setChangePasswordError: (err: string) => void;
  changePasswordSuccess: string;
  setChangePasswordSuccess: (success: string) => void;
  handleLoginSubmit: (e: React.FormEvent) => Promise<void>;
  handleLogout: () => void;
  executeLogout: () => Promise<void>;
  handleChangePasswordSubmit: (e: React.FormEvent, logActivity: any) => Promise<void>;
  isAuthLoading: boolean;
  setIsAuthLoading: React.Dispatch<React.SetStateAction<boolean>>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [fbUser, setFbUser] = useState<any>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [loginId, setLoginId] = useState<string>('');
  const [loginPass, setLoginPass] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState<boolean>(false);
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState<boolean>(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState<string>('');
  const [newPasswordInput, setNewPasswordInput] = useState<string>('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState<string>('');
  const [changePasswordError, setChangePasswordError] = useState<string>('');
  const [changePasswordSuccess, setChangePasswordSuccess] = useState<string>('');
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(false);

  // Parse session on mount
  useEffect(() => {
    const initializeSessionAndUsers = async () => {
      try {
        const sess = sessionStorage.getItem('w2proj_session_v1');
        if (sess) {
          const parsed = JSON.parse(sess);
          if (parsed && parsed.id && !(parsed.id.startsWith('google-') || parsed.id.length > 20)) {
            setCurrentUser(parsed);
          }
        }
      } catch (e) {
        console.warn('Corrupted session cache ignored:', e);
        try { sessionStorage.removeItem('w2proj_session_v1'); } catch {}
      }

      const defaults = await DEFAULT_USERS();
      try {
        const loadedUsers = localStorage.getItem('w2proj_users_v1');
        if (!loadedUsers) {
          try {
            localStorage.setItem('w2proj_users_v1', JSON.stringify(defaults));
          } catch {}
          setUsers(defaults);
        } else {
          const parsedUsers = JSON.parse(loadedUsers);
          if (!Array.isArray(parsedUsers)) {
            setUsers(defaults);
            return;
          }
          let updated = false;
          for (const defU of defaults) {
            if (!parsedUsers.some((u: any) => u.id === defU.id)) {
              parsedUsers.push(defU);
              updated = true;
            }
          }
          if (updated) {
            try {
              localStorage.setItem('w2proj_users_v1', JSON.stringify(parsedUsers));
            } catch {}
          }
          setUsers(parsedUsers);
        }
      } catch (e) {
        console.warn('Corrupted users cache reset to defaults:', e);
        setUsers(defaults);
      }
    };

    initializeSessionAndUsers();
  }, []);

  // Listen for Firebase Auth changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setFbUser(firebaseUser || null);

      if (firebaseUser?.isAnonymous) {
        try {
          await signOut(auth);
        } catch {}
        setCurrentUser(null);
        setFbUser(null);
        return;
      }

      if (firebaseUser) {
        // Every time they close the app/web, sessionStorage is cleared.
        // If there is no session in sessionStorage, log out of Firebase Auth automatically!
        const sess = sessionStorage.getItem('w2proj_session_v1');
        const loggingIn = sessionStorage.getItem('w2proj_logging_in');
        if (!sess && !loggingIn) {
          try {
            await signOut(auth);
          } catch (e) {
            console.warn("Auto signout on stale session failed:", e);
          }
          setCurrentUser(null);
          setFbUser(null);
          return;
        }

        try {
          const emailPrefix = firebaseUser.email ? firebaseUser.email.split('@')[0].toLowerCase() : '';
          const isAppletEmailDomain = isAustinEmailDomain(firebaseUser.email);
          const isDev = firebaseUser.email === 'senjayailham@gmail.com' ||
            firebaseUser.uid === 'psToBehuTudgpMsgg5xT3h63H6C3' ||
            (isAppletEmailDomain && ['ilhamsenjaya', 'irwanr', 'admin'].includes(emailPrefix));
          const portalId = (firebaseUser.email && isAppletEmailDomain)
            ? emailPrefix
            : firebaseUser.uid;

          const docRef = doc(db, 'users', portalId);
          const docSnap = await getDoc(docRef);

          if (docSnap.exists()) {
            const data = docSnap.data();
            const session: User = {
              id: portalId,
              name: data.name || firebaseUser.displayName || portalId || 'Team User',
              role: isDev ? 'admin' : (data.role || 'coordinator'),
              allowedFeatures: (data.allowedFeatures && Array.isArray(data.allowedFeatures) && data.allowedFeatures.length > 0) ? data.allowedFeatures : undefined,
              allowedPermissions: data.allowedPermissions || {},
              currentSessionId: data.currentSessionId || undefined
            };
            setCurrentUser(session);
            sessionStorage.setItem('w2proj_session_v1', JSON.stringify(session));
            setLoginError('');

            // Safe dynamic creation of UID user doc copy for seamless Firestore rules matching
            if (firebaseUser.uid !== portalId) {
              const uidDocRef = doc(db, 'users', firebaseUser.uid);
              try {
                const uidDocSnap = await getDoc(uidDocRef);
                const uidData = uidDocSnap.exists() ? uidDocSnap.data() : null;
                const needsUpdate = !uidDocSnap.exists() ||
                  uidData.role !== session.role ||
                  uidData.name !== session.name ||
                  JSON.stringify(uidData.allowedPermissions || {}) !== JSON.stringify(session.allowedPermissions || {}) ||
                  JSON.stringify(uidData.allowedFeatures || []) !== JSON.stringify(session.allowedFeatures || []);
                if (needsUpdate) {
                  const isOnline = typeof window !== 'undefined' ? window.navigator.onLine : true;
                  const isFullyAuth = auth.currentUser && auth.currentUser.uid === firebaseUser.uid;
                  if (isOnline && isFullyAuth) {
                    await setDoc(uidDocRef, cleanFirestoreData({
                      ...session,
                      id: portalId,
                      uid: firebaseUser.uid,
                      currentSessionId: uidData?.currentSessionId || null
                    }));
                  } else {
                    console.warn("Skipping UID mapping write: Client is offline or authentication state is unresolved.");
                  }
                }
              } catch (writeErr) {
                console.warn("Could not save UID mapping document:", writeErr);
              }
            }
          } else {
            const defaultRole = isDev ? 'admin' : 'viewer';
            const defaultName = firebaseUser.displayName || (isDev ? 'Senjaya Ilham' : portalId || 'Team Member');
            
            const session: User = {
              id: portalId,
              name: defaultName,
              role: defaultRole,
              allowedFeatures: undefined,
              allowedPermissions: {}
            };
            
            const isOnline = typeof window !== 'undefined' ? window.navigator.onLine : true;
            const isFullyAuth = auth.currentUser && auth.currentUser.uid === firebaseUser.uid;
            if (isOnline && isFullyAuth) {
              await setDoc(docRef, cleanFirestoreData(session));
              setCurrentUser(session);
              sessionStorage.setItem('w2proj_session_v1', JSON.stringify(session));
              setLoginError('');

              // Safe dynamic creation of UID user doc copy for seamless Firestore rules matching
              if (firebaseUser.uid !== portalId) {
                const uidDocRef = doc(db, 'users', firebaseUser.uid);
                try {
                  await setDoc(uidDocRef, cleanFirestoreData({
                    ...session,
                    id: portalId,
                    uid: firebaseUser.uid
                  }));
                } catch (writeErr) {
                  console.warn("Could not save UID mapping document:", writeErr);
                }
              }
            } else {
              console.warn("Skipping initial user registration and UID mapping write: Client is offline or authentication state is unresolved.");
              setCurrentUser(session);
              sessionStorage.setItem('w2proj_session_v1', JSON.stringify(session));
              setLoginError('');
            }
          }
        } catch (err) {
          console.error("Firestore loading user profile error:", err);
          const emailPrefix = firebaseUser.email ? firebaseUser.email.split('@')[0].toLowerCase() : '';
          const isAppletEmailDomain = isAustinEmailDomain(firebaseUser.email);
          const isDev = firebaseUser.email === 'senjayailham@gmail.com' ||
            firebaseUser.uid === 'psToBehuTudgpMsgg5xT3h63H6C3' ||
            (isAppletEmailDomain && ['ilhamsenjaya', 'irwanr', 'admin'].includes(emailPrefix));
          const portalId = (firebaseUser.email && isAppletEmailDomain)
            ? emailPrefix
            : firebaseUser.uid;
          const session: User = {
            id: portalId,
            name: firebaseUser.displayName || portalId || 'Team Member',
            role: isDev ? 'admin' : 'viewer',
            allowedFeatures: undefined,
            allowedPermissions: {}
          };
          setCurrentUser(session);
        }
      } else {
        const sess = sessionStorage.getItem('w2proj_session_v1');
        if (sess) {
          try {
            const parsed = JSON.parse(sess);
            if (parsed.allowedFeatures && Array.isArray(parsed.allowedFeatures) && parsed.allowedFeatures.length === 0) {
              parsed.allowedFeatures = undefined;
            }
            setCurrentUser(parsed);
          } catch {
            setCurrentUser(null);
          }
        } else {
          setCurrentUser(null);
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // Subscription for single active session control (concurrent login prevention)
  useEffect(() => {
    if (!currentUser || !currentUser.id || !fbUser) return;

    const userDocRef = doc(db, 'users', currentUser.id);
    const unsubscribe = onSnapshot(userDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        const serverSessionId = data.currentSessionId;
        const localSessionId = sessionStorage.getItem('w2proj_active_session_id');

        // Only invalidate if both exist and are different
        if (serverSessionId && localSessionId && serverSessionId !== localSessionId) {
          console.warn(`Concurrent session detected for ${currentUser.id}. Logging out...`);
          executeLogout();
          showToast('Session invalidated: This account has been logged in from another device or window.', 'warning');
        }
      }
    }, (err) => {
      console.warn("Failed to listen to session status changes:", err);
      handleFirestoreError(err, OperationType.GET, `users/${currentUser.id}`);
    });

    return () => unsubscribe();
  }, [currentUser?.id, fbUser]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    let targetId = loginId.trim().toLowerCase();
    if (targetId.includes('@')) {
      targetId = targetId.split('@')[0];
    }
    if (!targetId || !loginPass) {
      setLoginError('Complete ID and password fields.');
      return;
    }

    let testUser = users.find(u => u.id === targetId);
    const defUsers = await DEFAULT_USERS();
    const foundDef = defUsers.find(u => u.id === targetId);

    if (!testUser && foundDef) {
      testUser = foundDef;
    }

    // Set transition flag to prevent premature signout inside onAuthStateChanged listener
    sessionStorage.setItem('w2proj_logging_in', 'true');

    try {
      const dbId = (firebaseConfig && firebaseConfig.firestoreDatabaseId) ? firebaseConfig.firestoreDatabaseId.toLowerCase() : 'default';
      const email = `${targetId.toLowerCase()}@${dbId}.austinbatam.xyz`;
      const firebasePass = loginPass.length >= 6 ? loginPass : `${loginPass}_austin`;
      const isOnline = typeof window !== 'undefined' ? window.navigator.onLine : true;

      // Attempt Firebase Auth sign-in first (no unauthenticated Firestore read required)
      let authenticated = false;
      let offlineAuthorized = false;

      if (isOnline) {
        try {
          await signInWithEmailAndPassword(auth, email, firebasePass);
          authenticated = true;
        } catch (authErr: any) {
          // Auto-provision Firebase Auth ONLY on first login for verified default/local users
          const hash = await sha256(loginPass);
          const validUserMatch = !!(testUser && hash === testUser.passHash);
          if (validUserMatch && (authErr?.code === 'auth/user-not-found' || authErr?.code === 'auth/invalid-credential')) {
            try {
              await createUserWithEmailAndPassword(auth, email, firebasePass);
              authenticated = true;
            } catch (regErr: any) {
              if (regErr?.code === 'auth/email-already-in-use') {
                // Account already exists in Firebase Auth: password was genuinely wrong
                setLoginError('Incorrect password value entered.');
                return;
              }
              console.warn('Could not register on-the-fly Firebase user:', regErr);
            }
          }
        }
      } else {
        // Explicit offline-only fallback when device has no network
        const hash = await sha256(loginPass);
        if (testUser && hash === testUser.passHash) {
          offlineAuthorized = true;
        }
      }

      if (!authenticated && !offlineAuthorized) {
        setLoginError(testUser ? 'Incorrect password value entered.' : 'Invalid User ID or password.');
        return;
      }

      // Now that we are authenticated (when online), safely fetch/hydrate the user profile
      const docRef = doc(db, 'users', targetId);
      let docSnap;
      const isFullyAuth = authenticated && !!auth.currentUser;

      if (isFullyAuth && isOnline) {
        try {
          docSnap = await getDoc(docRef);
        } catch (getErr) {
          console.warn("Could not get user document from Firestore:", getErr);
        }

        if ((!docSnap || !docSnap.exists()) && foundDef) {
          try {
            await setDoc(docRef, cleanFirestoreData(foundDef));
            docSnap = await getDoc(docRef);
          } catch (writeErr) {
            console.warn("Could not write missing default user during login:", writeErr);
          }
        }
      }

      if (docSnap && docSnap.exists()) {
        testUser = docSnap.data() as User;
      } else if (!testUser && auth.currentUser) {
        const emailPrefix = auth.currentUser.email ? auth.currentUser.email.split('@')[0].toLowerCase() : targetId;
        testUser = {
          id: emailPrefix,
          name: auth.currentUser.displayName || emailPrefix,
          role: 'viewer',
          passHash: '',
          allowedPermissions: {},
        };
      }

      if (!testUser) {
        setLoginError('User profile could not be loaded.');
        return;
      }

      setUsers(prev => {
        const exists = prev.some(u => u.id === testUser!.id);
        const next = exists ? prev.map(u => u.id === testUser!.id ? testUser! : u) : [...prev, testUser!];
        try {
          localStorage.setItem('w2proj_users_v1', JSON.stringify(next));
        } catch {}
        return next;
      });

      const nextSessionId = Math.random().toString(36).substring(2) + Date.now();
      sessionStorage.setItem('w2proj_active_session_id', nextSessionId);

      // Persist currentSessionId to Firestore BEFORE updating currentUser so the onSnapshot listener doesn't race with stale serverSessionId
      if (isFullyAuth && isOnline) {
        try {
          await updateDoc(doc(db, 'users', testUser.id), {
            currentSessionId: nextSessionId,
            uid: auth.currentUser?.uid || null
          });
        } catch (saveErr) {
          console.warn("Could not save currentSessionId on master profile:", saveErr);
        }
      }

      const session: User = {
        id: testUser.id,
        name: testUser.name,
        role: testUser.role,
        allowedFeatures: (testUser.allowedFeatures && Array.isArray(testUser.allowedFeatures) && testUser.allowedFeatures.length > 0) ? testUser.allowedFeatures : undefined,
        allowedPermissions: testUser.allowedPermissions || {},
        currentSessionId: nextSessionId
      };
      sessionStorage.setItem('w2proj_session_v1', JSON.stringify(session));
      setCurrentUser(session);

      // Record Login Audit Log
      const nowIso = new Date().toISOString();
      const logId = `sess_${testUser.id}_${Date.now()}`;
      const deviceDesc = getDeviceDescription();

      sessionStorage.setItem('w2proj_active_log_id', logId);
      sessionStorage.setItem('w2proj_active_login_ts', nowIso);

      const sessionLogRecord = {
        id: logId,
        userId: testUser.id,
        userName: testUser.name,
        userRole: testUser.role,
        loginTs: nowIso,
        logoutTs: null,
        status: 'active',
        deviceInfo: deviceDesc,
        sessionId: nextSessionId,
        durationMinutes: null
      };

      if (isFullyAuth && isOnline) {
        try {
          await setDoc(doc(db, 'userSessions', logId), cleanFirestoreData(sessionLogRecord), { merge: true });
        } catch (sessErr) {
          console.warn("Could not record login session log in Firestore:", sessErr);
        }

        try {
          const actId = `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
          const now = new Date();
          const actLog = {
            id: actId,
            ts: now.toISOString(),
            date: getLocalDateStr(now),
            time: now.toTimeString().slice(0, 8),
            userId: testUser.id,
            userName: testUser.name,
            userRole: testUser.role,
            type: 'user_login' as any,
            action: 'User signed in to portal',
            detail: `User ${testUser.name} (${testUser.role}) logged in successfully via ${deviceDesc}`
          };
          await setDoc(doc(db, 'activities', actId), cleanFirestoreData(actLog));
        } catch (actErr) {
          console.warn("Could not log user_login activity:", actErr);
        }
      }

      setLoginId('');
      setLoginPass('');
    } finally {
      sessionStorage.removeItem('w2proj_logging_in');
    }
  };

  const handleLogout = () => {
    setLogoutConfirmOpen(true);
  };

  const executeLogout = async () => {
    setLogoutConfirmOpen(false);

    const activeLogId = sessionStorage.getItem('w2proj_active_log_id');
    const loginTsStr = sessionStorage.getItem('w2proj_active_login_ts');
    const nowIso = new Date().toISOString();
    let durationMinutes: number | null = null;
    if (loginTsStr) {
      const loginTime = new Date(loginTsStr).getTime();
      const nowTime = new Date(nowIso).getTime();
      durationMinutes = Math.max(1, Math.round((nowTime - loginTime) / 60000));
    }

    // Update session log to logged_out in Firestore
    if (activeLogId) {
      try {
        await updateDoc(doc(db, 'userSessions', activeLogId), {
          logoutTs: nowIso,
          status: 'logged_out',
          durationMinutes: durationMinutes || 1
        });
      } catch (sessErr) {
        console.warn("Could not update logout session log in Firestore:", sessErr);
      }
    }

    // Record Activity Log for logout
    if (currentUser) {
      try {
        const actId = `act_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const now = new Date();
        const actLog = {
          id: actId,
          ts: now.toISOString(),
          date: getLocalDateStr(now),
          time: now.toTimeString().slice(0, 8),
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          type: 'user_logout' as any,
          action: 'User logged out',
          detail: `User ${currentUser.name} (${currentUser.role}) signed out. Session duration: ${durationMinutes ? `${durationMinutes} min` : 'N/A'}`
        };
        await setDoc(doc(db, 'activities', actId), cleanFirestoreData(actLog));
      } catch (actErr) {
        console.warn("Could not log user_logout activity:", actErr);
      }
    }

    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch (err) {
      console.error("Error signing out:", err);
    }
    setCurrentUser(null);
    sessionStorage.removeItem('w2proj_session_v1');
    sessionStorage.removeItem('w2proj_active_session_id');
    sessionStorage.removeItem('w2proj_active_log_id');
    sessionStorage.removeItem('w2proj_active_login_ts');
    try {
      const sensitiveCacheKeys = [
        'epc_projects_cache_v1',
        'epc_employees_cache_v1',
        'epc_timesheets_cache_v1',
        'epc_materials_cache_v1',
        'epc_masterdata_cache_v1',
        'w2proj_users_v1',
        'w2proj_user_sessions_v1',
        'austin_projects_cache_v1',
        'austin_employees_cache_v1',
        'austin_timesheets_cache_v1',
        'austin_masterdata_cache_v1'
      ];
      sensitiveCacheKeys.forEach((k) => localStorage.removeItem(k));
    } catch {}
    setLoginId('');
    setLoginPass('');
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent, logActivity: any) => {
    e.preventDefault();
    setChangePasswordError('');
    setChangePasswordSuccess('');

    if (!currentUser) {
      setChangePasswordError('You must be logged in to change your password.');
      return;
    }

    const oldPass = currentPasswordInput.trim();
    const newPass = newPasswordInput.trim();
    const confirmPass = confirmPasswordInput.trim();

    if (!oldPass || !newPass || !confirmPass) {
      setChangePasswordError('Please fill in all the password fields.');
      return;
    }

    if (newPass !== confirmPass) {
      setChangePasswordError('The new passwords do not match.');
      return;
    }

    if (newPass.length < 4) {
      setChangePasswordError('New password must be at least 4 characters long.');
      return;
    }

    let testUser = users.find(u => u.id === currentUser.id);
    if (!testUser) {
      try {
        const userDocRef = doc(db, 'users', currentUser.id);
        const userDocSnap = await getDoc(userDocRef);
        if (userDocSnap.exists()) {
          testUser = { id: currentUser.id, ...userDocSnap.data() } as User;
        }
      } catch (err) {
        console.warn("Could not fetch user profile for password verification:", err);
      }
    }

    if (!testUser) {
      setChangePasswordError('Unable to locate your user account.');
      return;
    }

    const hashedOld = await sha256(oldPass);
    if (testUser.passHash && hashedOld !== testUser.passHash) {
      setChangePasswordError('Incorrect current password.');
      return;
    }

    // Reauthenticate and update Firebase Auth BEFORE mutating passHash so credentials stay synchronized
    if (auth.currentUser && auth.currentUser.email) {
      try {
        const firebaseOldPass = oldPass.length >= 6 ? oldPass : `${oldPass}_austin`;
        const firebaseNewPass = newPass.length >= 6 ? newPass : `${newPass}_austin`;
        const credential = EmailAuthProvider.credential(auth.currentUser.email, firebaseOldPass);
        await reauthenticateWithCredential(auth.currentUser, credential);
        await updatePassword(auth.currentUser, firebaseNewPass);
      } catch (authErr: any) {
        console.error("Failed to reauthenticate/update Firebase Auth password:", authErr);
        setChangePasswordError(
          authErr?.code === 'auth/wrong-password' || authErr?.code === 'auth/invalid-credential'
            ? 'Incorrect current password.'
            : 'Failed to update authentication password. Please sign in again and retry.'
        );
        return;
      }
    }

    const hashedNew = await sha256(newPass);

    try {
      const userDocRef = doc(db, 'users', currentUser.id);
      await updateDoc(userDocRef, {
        passHash: hashedNew
      });
    } catch (dbErr) {
      console.warn("Could not write password change to Firestore:", dbErr);
    }

    setUsers(prev => prev.map(u => u.id === currentUser.id ? { ...u, passHash: hashedNew } : u));

    logActivity('user_edit', `Changed own password`, undefined, undefined, undefined, undefined, undefined, undefined, `User ${currentUser.name} updated their sign-in password`);

    setChangePasswordSuccess('Password updated successfully!');
    setCurrentPasswordInput('');
    setNewPasswordInput('');
    setConfirmPasswordInput('');
  };

  const value = {
    currentUser,
    setCurrentUser,
    fbUser,
    setFbUser,
    users,
    setUsers,
    loginId,
    setLoginId,
    loginPass,
    setLoginPass,
    loginError,
    setLoginError,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    changePasswordModalOpen,
    setChangePasswordModalOpen,
    currentPasswordInput,
    setCurrentPasswordInput,
    newPasswordInput,
    setNewPasswordInput,
    confirmPasswordInput,
    setConfirmPasswordInput,
    changePasswordError,
    setChangePasswordError,
    changePasswordSuccess,
    setChangePasswordSuccess,
    handleLoginSubmit,
    handleLogout,
    executeLogout,
    handleChangePasswordSubmit,
    isAuthLoading,
    setIsAuthLoading,
  };

  return React.createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
