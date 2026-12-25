import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "../lib/firebase";

export type UsernameStatus = "active" | "reserved" | "legacy";

export interface UsernameReservation {
  username: string;
  userId: string;
  tenantId: string;
  status: UsernameStatus;
  updatedAt: string;
}

export interface UsernameConflictResult {
  exists: boolean;
  conflictType: "none" | "registry" | "raw_doc" | "legacy_doc";
  userId: string | null;
  tenantId: string | null;
  status: string | null;
  matchedDocIds: string[];
  displayName: string | null;
  isLegacyFormat: boolean;
  hasAdminInOtherClub: boolean;
}

/**
 * Normalizes a login username into a safe Firestore document key for /usernames/{key}.
 */
export function normalizeLoginUsername(raw: string | null | undefined): string {
  if (!raw) return "";
  return String(raw)
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9._\-@]/g, "");
}

/**
 * Checks whether a document ID looks like a legacy "name_verein" doc rather than a Firebase Auth UID.
 */
export function isLegacyUserDocId(docId: string): boolean {
  if (!docId) return false;
  return docId.includes("_") || docId.startsWith("temp_") || docId === "superadmin";
}

/**
 * Checks whether an auth email contains a generated timestamp alias (e.g. name.1788123456789@system.local).
 */
export function isTimestampAliasEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return /\.\d{10,}@/.test(String(email).toLowerCase());
}

/**
 * Globally checks if a normalized username is already reserved or present in raw Firestore /users docs.
 * Returns privacy-safe metadata (no emails, phones, or password hashes).
 */
export async function checkUsernameAvailabilityGlobal(
  rawUsername: string,
  excludeUserId?: string,
  currentClubId?: string
): Promise<UsernameConflictResult> {
  const normalized = normalizeLoginUsername(rawUsername);
  const emptyResult: UsernameConflictResult = {
    exists: false,
    conflictType: "none",
    userId: null,
    tenantId: null,
    status: null,
    matchedDocIds: [],
    displayName: null,
    isLegacyFormat: false,
    hasAdminInOtherClub: false,
  };

  if (!normalized) return emptyResult;

  const matchedIds = new Set<string>();
  let primaryUserId: string | null = null;
  let primaryTenantId: string | null = null;
  let primaryStatus: string | null = null;
  let conflictType: UsernameConflictResult["conflictType"] = "none";
  let displayName: string | null = null;
  let hasAdminInOtherClub = false;

  const normCurrentClub = (currentClubId || "").toLowerCase().replace(/\s+/g, "");

  // 1. Check global /usernames registry first (fast O(1) lookup)
  try {
    const regSnap = await getDoc(doc(db, "usernames", normalized));
    if (regSnap.exists()) {
      const reg = regSnap.data() as Partial<UsernameReservation>;
      const regUserId = reg.userId ? String(reg.userId) : "";
      if (regUserId && regUserId !== excludeUserId) {
        matchedIds.add(regUserId);
        primaryUserId = regUserId;
        primaryTenantId = reg.tenantId ? String(reg.tenantId) : null;
        primaryStatus = reg.status ? String(reg.status) : "active";
        conflictType = "registry";
      }
    }
  } catch (err) {
    console.warn("[usernameRegistry] Registry lookup skipped:", err);
  }

  // 2. Always cross-check raw /users docs so unindexed legacy artifacts cannot slip through
  try {
    const [byUsername, byName] = await Promise.all([
      getDocs(query(collection(db, "users"), where("username", "==", normalized))),
      getDocs(query(collection(db, "users"), where("name", "==", normalized))),
    ]);

    const seenDocs = new Map<string, any>();
    byUsername.docs.forEach((d) => seenDocs.set(d.id, d.data()));
    byName.docs.forEach((d) => seenDocs.set(d.id, d.data()));

    seenDocs.forEach((uData, dId) => {
      if (excludeUserId && dId === excludeUserId) return;
      matchedIds.add(dId);

      const uTenant = String(uData?.tenantId || uData?.vereinsId || "").toLowerCase().replace(/\s+/g, "");
      if (!primaryUserId || (isLegacyUserDocId(primaryUserId) && !isLegacyUserDocId(dId))) {
        primaryUserId = dId;
        primaryTenantId = uTenant || primaryTenantId;
      }
      if (!displayName) {
        const fn = String(uData?.firstName || "").trim();
        const ln = String(uData?.lastName || "").trim();
        displayName = `${fn} ${ln}`.trim() || String(uData?.klarname || uData?.name || normalized);
      }

      const roleStr = String(uData?.role || "").toLowerCase();
      if (
        (roleStr === "admin" || roleStr === "super-admin") &&
        normCurrentClub &&
        uTenant &&
        uTenant !== normCurrentClub &&
        uTenant !== "system" &&
        uTenant !== "super-admin"
      ) {
        hasAdminInOtherClub = true;
      }

      if (conflictType === "none") {
        conflictType = isLegacyUserDocId(dId) ? "legacy_doc" : "raw_doc";
      }
    });
  } catch (err) {
    console.warn("[usernameRegistry] Raw user lookup skipped:", err);
  }

  if (matchedIds.size === 0) return emptyResult;

  const matchedDocIds = Array.from(matchedIds);
  const isLegacyFormat = matchedDocIds.some((id) => isLegacyUserDocId(id));

  return {
    exists: true,
    conflictType,
    userId: primaryUserId || matchedDocIds[0] || null,
    tenantId: primaryTenantId || null,
    status: primaryStatus || (isLegacyFormat ? "legacy" : "active"),
    matchedDocIds,
    displayName: displayName || null,
    isLegacyFormat,
    hasAdminInOtherClub,
  };
}

/**
 * Atomically reserves a normalized username for a specific userId inside /usernames/{key}.
 * Throws a clear German error if the username already belongs to a different account.
 */
export async function reserveUsernameAtomically(
  rawUsername: string,
  userId: string,
  tenantId: string,
  status: UsernameStatus = "active"
): Promise<void> {
  const normalized = normalizeLoginUsername(rawUsername);
  if (!normalized || !userId) return;

  const safeTenantId = String(tenantId || "").toLowerCase().replace(/\s+/g, "");
  const regRef = doc(db, "usernames", normalized);
  const nowIso = new Date().toISOString();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(regRef);
    if (snap.exists()) {
      const existing = snap.data() as Partial<UsernameReservation>;
      if (existing.userId && existing.userId !== userId) {
        throw new Error(
          `Der Benutzername "${normalized}" ist systemweit bereits für ein anderes Konto (${existing.userId}) reserviert.`
        );
      }
    }
    const payload: UsernameReservation = {
      username: normalized,
      userId: String(userId),
      tenantId: safeTenantId,
      status,
      updatedAt: nowIso,
    };
    tx.set(regRef, payload);
  });
}

/**
 * Forces the username registry entry to point to the chosen canonical target user (Super-Admin merges).
 */
export async function syncUsernameReservationForMerge(
  rawUsername: string,
  targetUserId: string,
  targetTenantId: string
): Promise<void> {
  const normalized = normalizeLoginUsername(rawUsername);
  if (!normalized || !targetUserId) return;
  const safeTenantId = String(targetTenantId || "").toLowerCase().replace(/\s+/g, "");
  const payload: UsernameReservation = {
    username: normalized,
    userId: String(targetUserId),
    tenantId: safeTenantId,
    status: isLegacyUserDocId(targetUserId) ? "legacy" : "active",
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(db, "usernames", normalized), payload);
}

/**
 * Safely releases a username reservation if it still belongs to expectedUserId.
 */
export async function releaseUsernameReservation(
  rawUsername: string,
  expectedUserId?: string
): Promise<void> {
  const normalized = normalizeLoginUsername(rawUsername);
  if (!normalized) return;

  const regRef = doc(db, "usernames", normalized);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(regRef);
    if (!snap.exists()) return;
    const existing = snap.data() as Partial<UsernameReservation>;
    if (!expectedUserId || !existing.userId || existing.userId === expectedUserId) {
      tx.delete(regRef);
    }
  });
}

export interface RegistryBootstrapResult {
  totalUsersScanned: number;
  created: number;
  updated: number;
  alreadySynced: number;
  skippedAmbiguous: string[];
}

/**
 * Builds/repairs /usernames reservations from existing /users docs.
 * Unambiguous single-doc usernames are registered automatically; multi-doc duplicates
 * are intentionally skipped so Super-Admins can review and approve them manually.
 */
export async function bootstrapUsernameRegistry(
  options?: { dryRun?: boolean }
): Promise<RegistryBootstrapResult> {
  const dryRun = !!options?.dryRun;
  const [usersSnap, regSnap] = await Promise.all([
    getDocs(collection(db, "users")),
    getDocs(collection(db, "usernames")),
  ]);

  const existingReg = new Map<string, UsernameReservation>();
  regSnap.docs.forEach((d) => {
    existingReg.set(d.id, d.data() as UsernameReservation);
  });

  const grouped = new Map<string, { id: string; data: any }[]>();
  usersSnap.docs.forEach((d) => {
    const data = d.data();
    const rawU = data?.username || data?.name || "";
    const norm = normalizeLoginUsername(rawU);
    if (!norm) return;
    if (!grouped.has(norm)) grouped.set(norm, []);
    grouped.get(norm)!.push({ id: d.id, data });
  });

  const result: RegistryBootstrapResult = {
    totalUsersScanned: usersSnap.size,
    created: 0,
    updated: 0,
    alreadySynced: 0,
    skippedAmbiguous: [],
  };

  const nowIso = new Date().toISOString();

  for (const [normUsername, docs] of grouped.entries()) {
    if (docs.length > 1) {
      result.skippedAmbiguous.push(normUsername);
      continue;
    }

    const entry = docs[0];
    const tenantId = String(entry.data?.tenantId || entry.data?.vereinsId || "")
      .toLowerCase()
      .replace(/\s+/g, "");
    const status: UsernameStatus = isLegacyUserDocId(entry.id) ? "legacy" : "active";
    const current = existingReg.get(normUsername);

    if (
      current &&
      current.userId === entry.id &&
      current.tenantId === tenantId &&
      current.status === status
    ) {
      result.alreadySynced++;
      continue;
    }

    if (!dryRun) {
      const payload: UsernameReservation = {
        username: normUsername,
        userId: entry.id,
        tenantId,
        status,
        updatedAt: nowIso,
      };
      await setDoc(doc(db, "usernames", normUsername), payload);
    }

    if (current) result.updated++;
    else result.created++;
  }

  return result;
}
