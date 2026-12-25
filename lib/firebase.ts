import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { 
  initializeFirestore, 
  persistentLocalCache, 
  persistentMultipleTabManager,
  doc, 
  getDoc, 
  getDocFromServer, 
  collection, 
  getDocs, 
  setDoc, 
  query, 
  where, 
  deleteDoc, 
  setLogLevel 
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import defaultFirebaseConfig from '../firebase-applet-config.json';
import { User, Role } from '../types';
import {
  getUserClubs,
  getCanonicalClubId,
  isUserAuthorizedForTenant,
  TENANT_ACCESS_DENIED_MESSAGE,
} from './userUtils';

setLogLevel('error');

const isBrowser = typeof window !== 'undefined';

// Liest Firebase-Konfiguration primär aus import.meta.env
export const getEnvFirebaseConfig = () => {
  const meta = typeof import.meta !== 'undefined' ? (import.meta as any) : {};
  const env = meta.env || {};
  const apiKey = env.VITE_FIREBASE_API_KEY;
  const projectId = env.VITE_FIREBASE_PROJECT_ID;

  if (apiKey && projectId) {
    return {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: env.VITE_FIREBASE_APP_ID || '',
      measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || '',
      firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || undefined,
    };
  }
  return null;
};

export const getActiveFirebaseConfig = () => {
  if (isBrowser) {
    try {
      const stored = localStorage.getItem('custom_firebase_config');
      if (stored) {
        return { ...defaultFirebaseConfig, ...JSON.parse(stored) };
      }
    } catch (e) {
      console.warn("Could not load custom firebase config:", e);
    }
  }

  // 1. Primär: import.meta.env
  const envConfig = getEnvFirebaseConfig();
  if (envConfig) {
    return envConfig;
  }

  // 2. Fallback: firebase-applet-config.json (für bestehende Installationen)
  if (defaultFirebaseConfig && (defaultFirebaseConfig as any).apiKey && (defaultFirebaseConfig as any).projectId) {
    return defaultFirebaseConfig;
  }

  // 3. Wenn keine gültigen Keys vorhanden sind
  return null;
};

export const activeFirebaseConfig = getActiveFirebaseConfig();
export const isFirebaseConfigured = Boolean(
  activeFirebaseConfig &&
  activeFirebaseConfig.apiKey &&
  activeFirebaseConfig.apiKey !== 'your-api-key-here' &&
  activeFirebaseConfig.projectId &&
  activeFirebaseConfig.projectId !== 'your-project-id'
);
export const firebaseConfig = activeFirebaseConfig || defaultFirebaseConfig;

// Initialisiere nur mit Dummy oder gültiger Config, damit Module nicht crashen
const fallbackDummyConfig = {
  apiKey: "missing-api-key",
  authDomain: "missing.firebaseapp.com",
  projectId: "missing-project",
  storageBucket: "missing.firebasestorage.app",
  messagingSenderId: "0000000000",
  appId: "1:0000000000:web:0000000000",
};

const app = initializeApp(activeFirebaseConfig || fallbackDummyConfig);
export const db = isBrowser
  ? initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      }),
      experimentalForceLongPolling: true,
    }, (activeFirebaseConfig as any)?.firestoreDatabaseId)
  : initializeFirestore(app, {
      experimentalForceLongPolling: true,
    }, (activeFirebaseConfig as any)?.firestoreDatabaseId);

export const auth = getAuth(app);
export const storage = getStorage(app);
if (isBrowser) {
  storage.maxUploadRetryTime = 1200;
  storage.maxOperationRetryTime = 1200;
}

export const googleProvider = new GoogleAuthProvider();

export const waitForAuth = isBrowser
  ? new Promise<void>((resolve) => {
      const unsub = auth.onAuthStateChanged(() => {
        unsub();
        resolve();
      });
    })
  : Promise.resolve();

export async function testConnection() {
  if (!isBrowser) return;
  try {
    // Wait a brief moment to let network adapters and security rules load
    await new Promise(resolve => setTimeout(resolve, 1000));
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log("Firebase Connection Initialized");
  } catch (error: any) {
    // Catch all connect/offline errors softly so they don't produce uncaught promise rejection logs
    console.log("Firebase client initialized in offline-first / adaptive mode");
  }
}

// testConnection is exported for explicit diagnostics if needed, but not run automatically to conserve reads

const DOMAIN = '.system.local';

const PROFILE_CACHE_TTL_MS = 5000;
const inFlightProfileLoads = new Map<string, Promise<User | null>>();
const recentProfileCache = new Map<string, { profile: User; ts: number }>();

function clearProfileLoadCache() {
  inFlightProfileLoads.clear();
  recentProfileCache.clear();
}

export async function loginWithUsername(username: string, passwordRaw: string, vereinsId: string): Promise<User> {
  clearProfileLoadCache();
  const rawInput = (username || '').trim();
  const normalizedVereinsId = (vereinsId || 'sv-neuhausen').toLowerCase().replace(/\s/g, '');
  const normalizedUsername = rawInput.toLowerCase().replace(/\s/g, '');
  const enteredPass = (passwordRaw || '').trim();
  const pwd = enteredPass.length < 6 ? `${enteredPass}-tennis` : enteredPass;

  const isSuperadmin =
    normalizedUsername === 'superadmin' || normalizedUsername === 'superadmin@system.local';
  const defaultSysEmail = isSuperadmin
    ? 'superadmin@system.local'
    : `${normalizedUsername}@${normalizedVereinsId}.system.local`;

  try {
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch (signOutErr) {
      console.warn("Signout during login warning:", signOutErr);
    }

    if (!rawInput || !enteredPass) {
      throw new Error('Benutzername oder Passwort falsch.');
    }

    let signedInUid: string | null = null;

    const isTooManyRequestsErr = (err: any) => {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      return code === 'auth/too-many-requests' || msg.includes('TOO_MANY_ATTEMPTS_TRY_LATER');
    };
    const TOO_MANY_MSG =
      'Zu viele Anmeldeversuche. Firebase hat dieses Konto kurzzeitig pausiert – bitte warte einige Minuten und versuche es erneut.';

    // 1. Direct Firebase Auth sign-in when user enters an email address
    if (rawInput.includes('@')) {
      for (const candidatePwd of Array.from(new Set([pwd, enteredPass]))) {
        try {
          const cred = await signInWithEmailAndPassword(auth, rawInput.toLowerCase(), candidatePwd);
          signedInUid = cred.user.uid;
          break;
        } catch (emailErr: any) {
          if (isTooManyRequestsErr(emailErr)) {
            throw new Error(TOO_MANY_MSG);
          }
          // Retry with next password variant or fall through to backend resolver
        }
      }
    }

    // 2. Resolve username -> authEmail via authenticated backend endpoint (or fallback to default system email)
    if (!signedInUid) {
      let resolvedAuthEmail: string | null = null;
      let resolvedUsedFastPath = false;
      let serverFallbackAllowed = false;

      const callLoginResolve = async (forceAuthCheck: boolean) => {
        const resolveRes = await fetch('/api/auth/login-resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: rawInput,
            password: enteredPass,
            vereinsId: normalizedVereinsId,
            ...(forceAuthCheck ? { forceAuthCheck: true } : {}),
          }),
        });
        const resolveData = await resolveRes.json().catch(() => ({}));
        return { resolveRes, resolveData };
      };

      try {
        const { resolveRes, resolveData } = await callLoginResolve(false);

        if (resolveRes.ok && resolveData?.authEmail) {
          resolvedAuthEmail = String(resolveData.authEmail);
          resolvedUsedFastPath = Boolean(resolveData.usedFastPath);
        } else if (resolveRes.status === 503 && resolveData?.error === 'SERVER_AUTH_NOT_CONFIGURED') {
          serverFallbackAllowed = true;
        } else if (
          resolveRes.status === 401 ||
          resolveRes.status === 403 ||
          resolveRes.status === 409 ||
          resolveRes.status === 429
        ) {
          throw new Error(resolveData?.message || 'Benutzername oder Passwort falsch.');
        } else {
          serverFallbackAllowed = true;
        }
      } catch (err: any) {
        if (
          err?.message?.includes('Benutzername oder Passwort falsch') ||
          err?.message?.includes('gesperrt') ||
          err?.message?.includes('Zu viele') ||
          err?.message?.includes('Zweitkonto') ||
          err?.message?.includes('Anmeldekonto') ||
          err?.message?.includes('Für diesen Verein') ||
          err?.message === TENANT_ACCESS_DENIED_MESSAGE
        ) {
          throw err;
        }
        serverFallbackAllowed = true;
      }

      if (resolvedAuthEmail) {
        let resolvedSignedIn = false;
        const tryClientSignIn = async (email: string) => {
          for (const candidatePwd of Array.from(new Set([pwd, enteredPass]))) {
            try {
              const cred = await signInWithEmailAndPassword(auth, email, candidatePwd);
              signedInUid = cred.user.uid;
              return true;
            } catch (resErr: any) {
              if (isTooManyRequestsErr(resErr)) {
                throw new Error(TOO_MANY_MSG);
              }
            }
          }
          return false;
        };

        resolvedSignedIn = await tryClientSignIn(resolvedAuthEmail);

        // If the server used the fast local passwordHash check and Firebase Auth rejected
        // (e.g. password drifted or Auth account still needs migration), retry once with forceAuthCheck.
        if (!resolvedSignedIn && resolvedUsedFastPath) {
          const { resolveRes: retryRes, resolveData: retryData } = await callLoginResolve(true);
          if (retryRes.ok && retryData?.authEmail) {
            resolvedSignedIn = await tryClientSignIn(String(retryData.authEmail));
          } else if (
            retryRes.status === 401 ||
            retryRes.status === 403 ||
            retryRes.status === 409 ||
            retryRes.status === 429
          ) {
            throw new Error(retryData?.message || 'Benutzername oder Passwort falsch.');
          }
        }

        if (!resolvedSignedIn) {
          throw new Error('Benutzername oder Passwort falsch.');
        }
      } else if (serverFallbackAllowed && !rawInput.includes('@')) {
        let fallbackSignedIn = false;
        for (const candidatePwd of Array.from(new Set([pwd, enteredPass]))) {
          try {
            const cred = await signInWithEmailAndPassword(auth, defaultSysEmail, candidatePwd);
            signedInUid = cred.user.uid;
            fallbackSignedIn = true;
            break;
          } catch (fbErr: any) {
            if (isTooManyRequestsErr(fbErr)) {
              throw new Error(TOO_MANY_MSG);
            }
            // Try next password form
          }
        }
        if (!fallbackSignedIn) {
          throw new Error('Benutzername oder Passwort falsch.');
        }
      } else {
        throw new Error('Benutzername oder Passwort falsch.');
      }
    }

    if (!signedInUid) {
      throw new Error('Benutzername oder Passwort falsch.');
    }

    let profile: User | null = null;
    try {
      profile = await fetchUserProfileByUid(signedInUid, normalizedVereinsId, {
        enforceTenantAccess: true,
      });
    } catch (profileErr: any) {
      await signOut(auth).catch(() => {});
      if (
        profileErr?.code === 'TENANT_ACCESS_DENIED' ||
        profileErr?.message === TENANT_ACCESS_DENIED_MESSAGE
      ) {
        throw new Error(TENANT_ACCESS_DENIED_MESSAGE);
      }
      throw profileErr;
    }
    if (!profile) {
      await signOut(auth).catch(() => {});
      throw new Error('Dein Konto wurde gesperrt oder konnte nicht geladen werden.');
    }

    // Preserve auto-promotion behavior for club admins without blocking login on redundant reads
    const isSuper = profile.role === Role.SUPER_ADMIN;
    if (!isSuper && profile.role === Role.ADMIN) {
      const hasAdminClub = (profile.adminClubIds || []).some(
        (cid) => (getCanonicalClubId(cid) || cid) === (getCanonicalClubId(normalizedVereinsId) || normalizedVereinsId)
      );
      if (!hasAdminClub) {
        void (async () => {
          try {
            const snap = await getDoc(doc(db, 'users', signedInUid!));
            const userData = snap.exists() ? snap.data() : {};
            if (userData.role !== 'admin' || !userData.adminClubIds?.includes(normalizedVereinsId)) {
              const adminClubs = Array.from(new Set([
                ...(userData.adminClubIds || []),
                normalizedVereinsId,
                ...(profile!.clubs || [])
                  .filter(c => c.role === 'admin' || c.role === Role.ADMIN)
                  .map(c => (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, ''))
              ])).filter(Boolean);
              await setDoc(doc(db, 'users', signedInUid!), {
                role: 'admin',
                adminClubIds: adminClubs
              }, { merge: true });
            }
          } catch (e) {
            console.warn("Could not auto-promote user doc to admin:", e);
          }
        })();
      }
    }

    return {
      ...profile,
      password: '',
    };

  } catch (err: any) {
    const msg = err.message || String(err);
    if (msg.includes('permission') || msg.includes('Permission') || err.code === 'permission-denied') {
      console.error("loginWithUsername permission error:", err);
      throw new Error('Fehler bei der Datenbankberechtigung. Der Login oder Verein ist blockiert.');
    }
    if (msg.includes('Benutzername oder Passwort falsch') || msg.includes('gesperrt')) {
      console.warn("Login rejected:", msg);
      throw err;
    }
    console.warn("loginWithUsername warning:", msg);
    throw err;
  }
}

export async function logout() {
  clearProfileLoadCache();
  await signOut(auth);
}

export async function fetchUserProfileByUid(
  uid: string,
  targetVereinsId?: string,
  options?: { enforceTenantAccess?: boolean }
): Promise<User | null> {
  if (!uid) return null;
  const normVereinsId = (targetVereinsId || 'sv-neuhausen').toLowerCase().replace(/\s/g, '');
  const canonTarget = getCanonicalClubId(normVereinsId) || normVereinsId;
  const cacheKey = `${uid}::${canonTarget}`;

  if (!options?.enforceTenantAccess) {
    const cached = recentProfileCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < PROFILE_CACHE_TTL_MS) {
      return cached.profile;
    }
    const existing = inFlightProfileLoads.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const loadPromise = (async (): Promise<User | null> => {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    let userData: any = null;
    let docId = uid;

    if (snap.exists()) {
      userData = snap.data();
    } else {
      // Try searching by authUid field
      const qAuth = query(collection(db, 'users'), where('authUid', '==', uid));
      const qSnap = await getDocs(qAuth);
      if (!qSnap.empty) {
        const found = qSnap.docs[0];
        userData = found.data();
        docId = uid;
        try {
          await setDoc(doc(db, 'users', uid), { ...userData, id: uid }, { merge: true });
          if (found.id !== uid) {
            await deleteDoc(doc(db, 'users', found.id)).catch(() => {});
          }
        } catch {
          docId = found.id;
        }
      }
    }

    if (!userData) {
      // Check superadmin fallback (only exact superadmin@system.local or superadmin uid)
      const currentEmailLower = auth.currentUser?.email?.toLowerCase() || '';
      if (uid === 'superadmin' || currentEmailLower === 'superadmin@system.local') {
        const saSnap = await getDoc(doc(db, 'users', 'superadmin')).catch(() => null);
        if (saSnap && saSnap.exists()) {
          userData = saSnap.data();
          docId = 'superadmin';
        } else if (currentEmailLower === 'superadmin@system.local') {
          const nowIso = new Date().toISOString();
          userData = {
            id: uid,
            username: 'superadmin',
            name: 'Superadmin',
            firstName: 'Super',
            lastName: 'Admin',
            email: currentEmailLower,
            authEmail: currentEmailLower,
            role: 'super-admin',
            hauptAdmin: true,
            isSuspended: false,
            status: 'active',
            createdAt: nowIso,
          };
          docId = uid;
          setDoc(doc(db, 'users', uid), userData, { merge: true }).catch(() => {});
        }
      }
    }

    if (!userData || userData.isSuspended) {
      return null;
    }

    const canonTarget = getCanonicalClubId(normVereinsId) || normVereinsId;
    const isSuper = (userData.role === 'super-admin' || userData.role === 'superadmin' || userData.role === 'SUPER_ADMIN');

    if (options?.enforceTenantAccess && !isSuper) {
      let authorized = isUserAuthorizedForTenant(userData, normVereinsId);
      if (!authorized && !Array.isArray(userData.clubs)) {
        const clubIdsToCheck = Array.from(new Set([normVereinsId, canonTarget].filter(Boolean)));
        const idsToCheck = Array.from(new Set([uid, docId].filter(Boolean)));
        for (const cId of clubIdsToCheck) {
          for (const memberId of idsToCheck) {
            try {
              const memSnap = await getDoc(doc(db, 'vereine', cId, 'mitglieder', memberId));
              if (
                memSnap.exists() &&
                memSnap.data()?.geloescht !== true &&
                memSnap.data()?.deleted !== true
              ) {
                authorized = true;
                break;
              }
            } catch {
              // ignore lookup error
            }
          }
          if (authorized) break;
        }
      }
      if (!authorized) {
        const tenantErr: any = new Error(TENANT_ACCESS_DENIED_MESSAGE);
        tenantErr.code = 'TENANT_ACCESS_DENIED';
        throw tenantErr;
      }
    }

    const resolvedClubs = getUserClubs(userData);
    const normalizedAdminClubIds = Array.isArray(userData.adminClubIds)
      ? userData.adminClubIds.filter(Boolean).map((id: any) => String(id).trim().toLowerCase().replace(/\s/g, ''))
      : [];
    const clubRole = resolvedClubs.find(c => {
      const cid = getCanonicalClubId(c.vereinsId || c.id || '') || (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, '');
      return cid === canonTarget;
    })?.role;
    const isAdminInList = normalizedAdminClubIds.some(
      (cid: string) => (getCanonicalClubId(cid) || cid) === canonTarget
    );
    const isAdminOfCurrentClub = (
      String(userData.role || '').toLowerCase() === 'admin' ||
      userData.role === Role.ADMIN ||
      String(clubRole || '').toLowerCase() === 'admin' ||
      clubRole === Role.ADMIN ||
      userData.hauptAdmin === true ||
      isAdminInList
    );

    const normalizedProfileClubs = resolvedClubs.map((c) => {
      const cid = getCanonicalClubId(c.vereinsId || c.id || '') || (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, '');
      if (isAdminInList && cid === canonTarget) {
        return { ...c, role: Role.ADMIN };
      }
      return c;
    });

    const profileObj = {
      id: docId,
      name: userData.username || userData.name || '',
      role: isSuper ? Role.SUPER_ADMIN : (isAdminOfCurrentClub ? Role.ADMIN : Role.MITGLIED),
      vereinsId: userData.tenantId || userData.vereinsId || normVereinsId,
      adminClubIds: normalizedAdminClubIds,
      clubs: normalizedProfileClubs.length > 0 ? normalizedProfileClubs : [{ vereinsId: normVereinsId, clubName: normVereinsId, role: isAdminOfCurrentClub ? Role.ADMIN : Role.MITGLIED }],
      password: '',
      klarname: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.klarname || userData.username,
      firstName: userData.firstName || '',
      lastName: userData.lastName || '',
      email: userData.email || auth.currentUser?.email || '',
      phone: userData.phone || userData.telefon || '',
      gender: (userData.gender || userData.geschlecht || 'm') as any,
      birthDate: userData.birthDate || null,
      isSuspended: !!userData.isSuspended,
      hauptAdmin: !!userData.hauptAdmin,
      showAiAssistant: userData.showAiAssistant !== false,
      showContactInfo: userData.showContactInfo !== undefined ? !!userData.showContactInfo : (userData.kontaktfreigabe !== undefined ? !!userData.kontaktfreigabe : true),
      onboarding_pending: !!(userData.onboarding_pending ?? userData.onboardingPending ?? userData.onboardingRequired),
      onboardingPending: !!(userData.onboarding_pending ?? userData.onboardingPending ?? userData.onboardingRequired),
      avatarUrl: userData.avatarUrl || null,
      avatarIcon: userData.avatarIcon || null,
      avatarColor: userData.avatarColor || null,
      avatarId: userData.avatarId || null,
      createdAt: userData.createdAt || new Date().toISOString(),
      language: userData.language || 'de',
      notification_settings: userData.notification_settings || userData.notificationSettings || userData.notificationPreferences || null
    } as User;

    recentProfileCache.set(cacheKey, { profile: profileObj, ts: Date.now() });
    return profileObj;
  } catch (err: any) {
    if (err?.code === 'TENANT_ACCESS_DENIED' || err?.message === TENANT_ACCESS_DENIED_MESSAGE) {
      throw err;
    }
    console.warn("fetchUserProfileByUid error:", err);
    return null;
  }
  })();

  inFlightProfileLoads.set(cacheKey, loadPromise);
  loadPromise.finally(() => {
    if (inFlightProfileLoads.get(cacheKey) === loadPromise) {
      inFlightProfileLoads.delete(cacheKey);
    }
  });
  return loadPromise;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null, shouldThrow: boolean = true) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path
  }
  if (shouldThrow) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  } else {
    console.warn('Firestore Warning (Handled): ', JSON.stringify(errInfo));
  }
}

/**
 * Ensures server-side Node.js environment is authenticated as superadmin to perform administrative backend mutations.
 */
let serverAuthPromise: Promise<boolean> | null = null;
let serverAuthNoticeLogged = false;
let serverAuthCooldownUntil = 0;
export async function ensureServerAuthenticated(): Promise<boolean> {
  if (isBrowser) return false;
  if (auth.currentUser) return true;
  if (Date.now() < serverAuthCooldownUntil) return false;
  if (serverAuthPromise) return serverAuthPromise;

  serverAuthPromise = (async () => {
    const envEmail = process.env.SERVER_SUPERADMIN_EMAIL?.trim();
    const envPass = process.env.SERVER_SUPERADMIN_PASSWORD?.trim();
    if (!envEmail || !envPass) {
      if (!serverAuthNoticeLogged) {
        serverAuthNoticeLogged = true;
        console.info('[ServerAuth] SERVER_SUPERADMIN_EMAIL/PASSWORD not configured; running without server superadmin Firestore session.');
      }
      return false;
    }

    const normalizedPwd = envPass.length < 6 ? `${envPass}-tennis` : envPass;
    for (const candidatePwd of Array.from(new Set([envPass, normalizedPwd]))) {
      try {
        await signInWithEmailAndPassword(auth, envEmail, candidatePwd);
        serverAuthCooldownUntil = 0;
        console.log(`[ServerAuth] Authenticated backend via environment credentials as ${envEmail}`);
        return true;
      } catch (err: any) {
        const code = String(err?.code || '');
        const msg = String(err?.message || '');
        if (code === 'auth/too-many-requests' || msg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
          serverAuthCooldownUntil = Date.now() + 15 * 60 * 1000;
          console.warn(`[ServerAuth] Rate-limited by Firebase Auth for ${envEmail}; pausing retries for 15 minutes.`);
          return false;
        }
        // Try next form
      }
    }

    serverAuthCooldownUntil = Date.now() + 30 * 1000;
    if (!serverAuthNoticeLogged) {
      serverAuthNoticeLogged = true;
      console.warn(`[ServerAuth] Could not sign in with configured SERVER_SUPERADMIN_EMAIL (${envEmail}).`);
    }

    return !!auth.currentUser;
  })().finally(() => {
    serverAuthPromise = null;
  });

  return serverAuthPromise;
}

