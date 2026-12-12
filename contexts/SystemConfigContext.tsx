import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  collection,
  query,
  limit,
  getDocs,
  getDocsFromCache,
  doc,
  getDoc,
  getDocFromCache,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../lib/firebase';

const STORAGE_KEY_INITIALIZED = 'v2_system_initialized';
const STORAGE_KEY_MULTI_TENANT = 'v2_system_multi_tenant';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(`Timeout after ${ms}ms (${label})`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  });
}

function readCachedSystemFlags(): { initialized: boolean | null; multiTenant: boolean } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { initialized: null, multiTenant: true };
    }
    const rawInit = window.localStorage.getItem(STORAGE_KEY_INITIALIZED);
    const rawMt = window.localStorage.getItem(STORAGE_KEY_MULTI_TENANT);
    return {
      initialized: rawInit === 'true' ? true : rawInit === 'false' ? false : null,
      multiTenant: rawMt === 'false' ? false : true,
    };
  } catch {
    return { initialized: null, multiTenant: true };
  }
}

function writeCachedSystemFlags(initialized: boolean, multiTenant: boolean) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY_INITIALIZED, String(initialized));
    window.localStorage.setItem(STORAGE_KEY_MULTI_TENANT, String(multiTenant));
  } catch {
    // ignore storage quota errors
  }
}

export interface SystemStatus {
  isInitialized: boolean;
  multiTenantMode: boolean;
  initializedAt?: string;
}

interface SystemConfigContextType {
  isInitialized: boolean | null; // null = prüft noch (Loading-State)
  multiTenantMode: boolean;
  isLoading: boolean;
  error: Error | null;
  refreshSystemConfig: () => Promise<void>;
  setSystemConfigState: (status: Partial<SystemStatus>) => void;
}

const SystemConfigContext = createContext<SystemConfigContextType | undefined>(undefined);

export const SystemConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCache = readCachedSystemFlags();
  const [isInitialized, setIsInitialized] = useState<boolean | null>(initialCache.initialized);
  const [multiTenantMode, setMultiTenantMode] = useState<boolean>(initialCache.multiTenant);
  const [isLoading, setIsLoading] = useState<boolean>(initialCache.initialized === null);
  const [error, setError] = useState<Error | null>(null);

  const checkSystemInitialization = async () => {
    const cached = readCachedSystemFlags();
    if (cached.initialized === null) {
      setIsLoading(true);
    }
    setError(null);

    if (!isFirebaseConfigured) {
      setIsInitialized(false);
      setMultiTenantMode(true);
      setIsLoading(false);
      return;
    }

    const clubsRef = collection(db, 'vereine');
    const clubsQuery = query(clubsRef, limit(1));
    const statusDocRef = doc(db, 'system', 'status');

    // 1. Cache-First: IndexedDB-Cache prüfen, um sofort ohne Timeout-Blockade zu reagieren
    let resolvedFromIdbCache = false;
    try {
      const [clubsCacheRes, statusCacheRes] = await Promise.allSettled([
        getDocsFromCache(clubsQuery),
        getDocFromCache(statusDocRef),
      ]);

      if (
        (statusCacheRes.status === 'fulfilled' && statusCacheRes.value.exists() && statusCacheRes.value.data()?.isInitialized === true) ||
        (clubsCacheRes.status === 'fulfilled' && !clubsCacheRes.value.empty)
      ) {
        const cachedMt =
          statusCacheRes.status === 'fulfilled' && statusCacheRes.value.exists()
            ? statusCacheRes.value.data()?.multiTenantMode !== false
            : cached.multiTenant;
        setIsInitialized(true);
        setMultiTenantMode(cachedMt);
        writeCachedSystemFlags(true, cachedMt);
        setIsLoading(false);
        resolvedFromIdbCache = true;
      }
    } catch {
      // Cache miss ist normal beim ersten Start
    }

    // 2. Parallele Netzwerkabfragen mit 6-Sekunden-Timeout (ohne unauthentifizierten /users-Zugriff)
    try {
      const [clubsRes, statusRes] = await Promise.allSettled([
        withTimeout(getDocs(clubsQuery), 6000, 'vereine collection'),
        withTimeout(getDoc(statusDocRef), 6000, 'system/status'),
      ]);

      let nextInitialized = cached.initialized ?? (resolvedFromIdbCache ? true : null);
      let nextMultiTenant = cached.multiTenant;

      if (statusRes.status === 'fulfilled' && statusRes.value.exists()) {
        const statusData = statusRes.value.data();
        if (typeof statusData?.isInitialized === 'boolean') {
          nextInitialized = statusData.isInitialized;
        }
        nextMultiTenant = statusData?.multiTenantMode !== false;
      } else if (statusRes.status === 'rejected') {
        const msg = String(statusRes.reason?.message || statusRes.reason || '');
        console.warn('Could not read system/status document, fallback to multiTenantMode:', msg);
      }

      if (nextInitialized === null || nextInitialized === false) {
        if (clubsRes.status === 'fulfilled') {
          if (!clubsRes.value.empty) {
            nextInitialized = true;
          } else if (nextInitialized === null) {
            nextInitialized = false;
          }
        } else {
          const msg = String(clubsRes.reason?.message || clubsRes.reason || '');
          console.warn('System initialization clubs check warning (using fallback):', msg);
          if (nextInitialized === null) {
            nextInitialized = true;
          }
          setError(clubsRes.reason instanceof Error ? clubsRes.reason : new Error(msg));
        }
      }

      setIsInitialized(nextInitialized);
      setMultiTenantMode(nextMultiTenant);
      if (nextInitialized !== null) {
        writeCachedSystemFlags(nextInitialized, nextMultiTenant);
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err);
      console.warn('System initialization check fallback triggered:', errMsg);
      setError(err instanceof Error ? err : new Error(errMsg));
      const fallbackInit = cached.initialized ?? true;
      setIsInitialized(fallbackInit);
      setMultiTenantMode(cached.multiTenant);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    checkSystemInitialization();
  }, []);

  const setSystemConfigState = (status: Partial<SystemStatus>) => {
    const current = readCachedSystemFlags();
    const nextInit =
      typeof status.isInitialized === 'boolean'
        ? status.isInitialized
        : (isInitialized ?? current.initialized ?? true);
    const nextMt =
      typeof status.multiTenantMode === 'boolean' ? status.multiTenantMode : multiTenantMode;

    if (typeof status.isInitialized === 'boolean') {
      setIsInitialized(status.isInitialized);
    }
    if (typeof status.multiTenantMode === 'boolean') {
      setMultiTenantMode(status.multiTenantMode);
    }
    writeCachedSystemFlags(nextInit, nextMt);
  };

  return (
    <SystemConfigContext.Provider
      value={{
        isInitialized,
        multiTenantMode,
        isLoading,
        error,
        refreshSystemConfig: checkSystemInitialization,
        setSystemConfigState,
      }}
    >
      {children}
    </SystemConfigContext.Provider>
  );
};

export const useSystemConfig = (): SystemConfigContextType => {
  const context = useContext(SystemConfigContext);
  if (!context) {
    throw new Error('useSystemConfig must be used within a SystemConfigProvider');
  }
  return context;
};
