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
import { getUserClubs } from './userUtils';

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

export async function loginWithUsername(username: string, passwordRaw: string, vereinsId: string): Promise<User> {
  const rawInput = (username || '').trim();
  const normalizedVereinsId = (vereinsId || 'sv-neuhausen').toLowerCase().replace(/\s/g, '');
  const normalizedUsername = rawInput.toLowerCase().replace(/\s/g, '');
  const enteredPass = (passwordRaw || '').trim();
  const pwd = enteredPass.length < 6 ? `${enteredPass}-tennis` : enteredPass;

  const isSuperadmin = normalizedUsername === 'superadmin';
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

    // 1. Direct Firebase Auth sign-in when user enters an email address
    if (rawInput.includes('@')) {
      try {
        const cred = await signInWithEmailAndPassword(auth, rawInput.toLowerCase(), pwd);
        signedInUid = cred.user.uid;
      } catch {
        // Retry with raw enteredPass in case account was created directly with >=6 chars without suffix logic
        if (enteredPass !== pwd) {
          try {
            const cred = await signInWithEmailAndPassword(auth, rawInput.toLowerCase(), enteredPass);
            signedInUid = cred.user.uid;
          } catch {
            // Fall through to backend resolver for legacy / authEmail migration
          }
        }
      }
    }

    // 2. Resolve username -> authEmail via authenticated backend endpoint (or fallback to default system email)
    if (!signedInUid) {
      let resolvedAuthEmail: string | null = null;
      let serverFallbackAllowed = false;

      try {
        const resolveRes = await fetch('/api/auth/login-resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: rawInput,
            password: enteredPass,
            vereinsId: normalizedVereinsId,
          }),
        });

        const resolveData = await resolveRes.json().catch(() => ({}));

        if (resolveRes.ok && resolveData?.authEmail) {
          resolvedAuthEmail = String(resolveData.authEmail);
        } else if (resolveRes.status === 503 && resolveData?.error === 'SERVER_AUTH_NOT_CONFIGURED') {
          serverFallbackAllowed = true;
        } else if (resolveRes.status === 401 || resolveRes.status === 403 || resolveRes.status === 429) {
          throw new Error(resolveData?.message || 'Benutzername oder Passwort falsch.');
        } else {
          serverFallbackAllowed = true;
        }
      } catch (err: any) {
        if (
          err?.message?.includes('Benutzername oder Passwort falsch') ||
          err?.message?.includes('gesperrt') ||
          err?.message?.includes('Zu viele')
        ) {
          throw err;
        }
        serverFallbackAllowed = true;
      }

      if (resolvedAuthEmail) {
        try {
          const cred = await signInWithEmailAndPassword(auth, resolvedAuthEmail, pwd);
          signedInUid = cred.user.uid;
        } catch {
          if (enteredPass !== pwd) {
            const cred = await signInWithEmailAndPassword(auth, resolvedAuthEmail, enteredPass);
            signedInUid = cred.user.uid;
          } else {
            throw new Error('Benutzername oder Passwort falsch.');
          }
        }
      } else if (serverFallbackAllowed && !rawInput.includes('@')) {
        try {
          const cred = await signInWithEmailAndPassword(auth, defaultSysEmail, pwd);
          signedInUid = cred.user.uid;
        } catch {
          throw new Error('Benutzername oder Passwort falsch.');
        }
      } else {
        throw new Error('Benutzername oder Passwort falsch.');
      }
    }

    if (!signedInUid) {
      throw new Error('Benutzername oder Passwort falsch.');
    }

    const profile = await fetchUserProfileByUid(signedInUid, normalizedVereinsId);
    if (!profile) {
      await signOut(auth).catch(() => {});
      throw new Error('Dein Konto wurde gesperrt oder konnte nicht geladen werden.');
    }

    // Preserve auto-promotion behavior for club admins
    const isSuper = profile.role === Role.SUPER_ADMIN;
    if (!isSuper && profile.role === Role.ADMIN) {
      try {
        const snap = await getDoc(doc(db, 'users', signedInUid));
        const userData = snap.exists() ? snap.data() : {};
        if (userData.role !== 'admin' || !userData.adminClubIds?.includes(normalizedVereinsId)) {
          const adminClubs = Array.from(new Set([
            ...(userData.adminClubIds || []),
            normalizedVereinsId,
            ...(profile.clubs || [])
              .filter(c => c.role === 'admin' || c.role === Role.ADMIN)
              .map(c => (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, ''))
          ])).filter(Boolean);
          await setDoc(doc(db, 'users', signedInUid), {
            role: 'admin',
            adminClubIds: adminClubs
          }, { merge: true });
        }
      } catch (e) {
        console.warn("Could not auto-promote user doc to admin:", e);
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
  await signOut(auth);
}

export async function fetchUserProfileByUid(uid: string, targetVereinsId?: string): Promise<User | null> {
  if (!uid) return null;
  try {
    const normVereinsId = (targetVereinsId || 'sv-neuhausen').toLowerCase().replace(/\s/g, '');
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
      if (uid === 'superadmin' || auth.currentUser?.email?.toLowerCase() === 'superadmin@system.local') {
        const saSnap = await getDoc(doc(db, 'users', 'superadmin'));
        if (saSnap.exists()) {
          userData = saSnap.data();
          docId = 'superadmin';
        }
      }
    }

    if (!userData || userData.isSuspended) {
      return null;
    }

    const resolvedClubs = getUserClubs(userData);
    const isSuper = (userData.role === 'super-admin' || userData.role === 'superadmin' || userData.role === 'SUPER_ADMIN');
    const clubRole = resolvedClubs.find(c => {
      const cid = (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, '');
      return cid === normVereinsId;
    })?.role;
    const isAdminOfCurrentClub = (
      userData.role === 'admin' ||
      userData.role === Role.ADMIN ||
      clubRole === 'admin' ||
      clubRole === Role.ADMIN ||
      userData.hauptAdmin === true ||
      (Array.isArray(userData.adminClubIds) && userData.adminClubIds.includes(normVereinsId))
    );

    return {
      id: docId,
      name: userData.username || userData.name || '',
      role: isSuper ? Role.SUPER_ADMIN : (isAdminOfCurrentClub ? Role.ADMIN : Role.MITGLIED),
      vereinsId: userData.tenantId || userData.vereinsId || normVereinsId,
      clubs: resolvedClubs.length > 0 ? resolvedClubs : [{ vereinsId: normVereinsId, clubName: normVereinsId, role: isAdminOfCurrentClub ? Role.ADMIN : Role.MITGLIED }],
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
  } catch (err) {
    console.warn("fetchUserProfileByUid error:", err);
    return null;
  }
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
export async function ensureServerAuthenticated(): Promise<boolean> {
  if (isBrowser) return false;
  if (auth.currentUser) return true;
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
        console.log(`[ServerAuth] Authenticated backend via environment credentials as ${envEmail}`);
        return true;
      } catch {
        // Try next form
      }
    }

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

