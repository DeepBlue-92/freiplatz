import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  isLegacyUserDocId,
  isTimestampAliasEmail,
  normalizeLoginUsername,
  releaseUsernameReservation,
  syncUsernameReservationForMerge,
  UsernameReservation,
} from "./usernameRegistry";
import { mergePersons } from "./duplicateDetection";
import { purgeUserAccount } from "./accountPurge";

export interface RawUserSnapshot {
  docId: string;
  username: string;
  displayName: string;
  email: string;
  authEmail: string;
  tenantId: string;
  role: string;
  clubs: string[];
  adminClubIds: string[];
  isLegacyId: boolean;
  hasTimestampAlias: boolean;
  isSuspended: boolean;
  hasPasswordHash: boolean;
  onboardingPending: boolean;
  updatedAt: string;
  createdAt: string;
  priorityScore: number;
}

export interface DuplicateUsernameGroup {
  username: string;
  recommendedPrimaryId: string;
  severity: "critical" | "high";
  reason: string;
  registeredUserId: string | null;
  docs: RawUserSnapshot[];
}

export interface RegistryMismatchItem {
  username: string;
  registeredUserId: string;
  actualDocIds: string[];
  reason: string;
}

export interface OrphanedMembershipItem {
  vereinId: string;
  membershipDocId: string;
  personId: string;
  role: string;
}

export interface AuthConflictRecord {
  id: string;
  username: string;
  conflictType: string;
  docIds: string[];
  primaryDocId: string | null;
  tenantId: string | null;
  message: string;
  status: "open" | "resolved";
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
}

export interface RawArtifactScanReport {
  scannedAt: string;
  totalUserDocs: number;
  totalRegistryEntries: number;
  duplicateGroups: DuplicateUsernameGroup[];
  registryMismatches: RegistryMismatchItem[];
  orphanedMemberships: OrphanedMembershipItem[];
  timestampAliasSingles: RawUserSnapshot[];
  openAuthConflicts: AuthConflictRecord[];
}

function extractClubIds(data: any): string[] {
  const set = new Set<string>();
  const primary = String(data?.tenantId || data?.vereinsId || "").toLowerCase().trim();
  if (primary) set.add(primary);
  if (Array.isArray(data?.clubIds)) {
    data.clubIds.forEach((id: any) => {
      const clean = String(id || "").toLowerCase().trim();
      if (clean) set.add(clean);
    });
  }
  if (Array.isArray(data?.clubs)) {
    data.clubs.forEach((c: any) => {
      const clean = String(typeof c === "string" ? c : c?.vereinsId || c?.id || "")
        .toLowerCase()
        .trim();
      if (clean) set.add(clean);
    });
  }
  return Array.from(set);
}

function computePrimaryScore(dId: string, data: any, regUserId: string | null): number {
  let score = 0;
  const legacyId = isLegacyUserDocId(dId);
  const authEmail = String(data?.authEmail || "");
  const email = String(data?.email || "");
  const hasRealEmail =
    email !== "" &&
    !email.startsWith("no-email.") &&
    !email.endsWith("@system.local") &&
    !email.endsWith("@internal.app");

  if (!legacyId) score += 40;
  if (!isTimestampAliasEmail(authEmail)) score += 25;
  if (regUserId && regUserId === dId) score += 30;
  if (!data?.isSuspended) score += 15;
  if (hasRealEmail) score += 12;
  if (typeof data?.passwordHash === "string" && data.passwordHash.startsWith("scrypt$")) score += 8;
  const roleStr = String(data?.role || "").toLowerCase();
  if (roleStr === "super-admin" || roleStr === "superadmin") score += 20;
  else if (roleStr === "admin") score += 10;
  if (Array.isArray(data?.adminClubIds) && data.adminClubIds.length > 0) score += 8;
  if (!(data?.onboarding_pending ?? data?.onboardingPending)) score += 6;
  return score;
}

function toSnapshot(docId: string, data: any, regUserId: string | null): RawUserSnapshot {
  const fn = String(data?.firstName || "").trim();
  const ln = String(data?.lastName || "").trim();
  const rawU = String(data?.username || data?.name || "");
  const authEmail = String(data?.authEmail || "");
  const email = String(data?.email || "");
  return {
    docId,
    username: normalizeLoginUsername(rawU),
    displayName: `${fn} ${ln}`.trim() || String(data?.klarname || data?.name || docId),
    email,
    authEmail,
    tenantId: String(data?.tenantId || data?.vereinsId || ""),
    role: String(data?.role || "mitglied"),
    clubs: extractClubIds(data),
    adminClubIds: Array.isArray(data?.adminClubIds) ? data.adminClubIds.map(String) : [],
    isLegacyId: isLegacyUserDocId(docId),
    hasTimestampAlias: isTimestampAliasEmail(authEmail) || isTimestampAliasEmail(email),
    isSuspended: !!data?.isSuspended,
    hasPasswordHash: typeof data?.passwordHash === "string" && data.passwordHash.startsWith("scrypt$"),
    onboardingPending: !!(data?.onboarding_pending ?? data?.onboardingPending),
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : "",
    createdAt: typeof data?.createdAt === "string" ? data.createdAt : "",
    priorityScore: computePrimaryScore(docId, data, regUserId),
  };
}

/**
 * Runs an unfiltered Super-Admin scan across /users, /usernames, /vereine/{id}/mitglieder,
 * and /system_auth_conflicts to surface hidden legacy artifacts and login conflicts.
 */
export async function scanRawFirestoreArtifacts(): Promise<RawArtifactScanReport> {
  const [usersSnap, regSnap, vereineSnap, conflictsSnap] = await Promise.all([
    getDocs(collection(db, "users")),
    getDocs(collection(db, "usernames")),
    getDocs(collection(db, "vereine")),
    getDocs(collection(db, "system_auth_conflicts")).catch(() => ({ docs: [] } as any)),
  ]);

  const userDocIds = new Set<string>();
  const registryMap = new Map<string, UsernameReservation>();
  regSnap.docs.forEach((d) => {
    registryMap.set(d.id, d.data() as UsernameReservation);
  });

  const byUsername = new Map<string, RawUserSnapshot[]>();
  const timestampAliasSingles: RawUserSnapshot[] = [];

  usersSnap.docs.forEach((d) => {
    userDocIds.add(d.id);
    const data = d.data();
    const normU = normalizeLoginUsername(data?.username || data?.name || "");
    const regUserId = normU ? registryMap.get(normU)?.userId || null : null;
    const snap = toSnapshot(d.id, data, regUserId);
    if (!normU) return;
    if (!byUsername.has(normU)) byUsername.set(normU, []);
    byUsername.get(normU)!.push(snap);
  });

  const duplicateGroups: DuplicateUsernameGroup[] = [];
  byUsername.forEach((docs, username) => {
    if (docs.length > 1) {
      const sorted = [...docs].sort((a, b) => {
        if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
        return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
      });
      const hasTimestamp = sorted.some((d) => d.hasTimestampAlias);
      const hasLegacy = sorted.some((d) => d.isLegacyId);
      const reasonParts: string[] = [];
      reasonParts.push(`${sorted.length} Dokumente teilen den Login-Namen`);
      if (hasTimestamp) reasonParts.push("inkl. Zeitstempel-Alias");
      if (hasLegacy) reasonParts.push("inkl. Alt-ID (name_verein)");

      duplicateGroups.push({
        username,
        recommendedPrimaryId: sorted[0].docId,
        severity: hasTimestamp || sorted.length >= 3 ? "critical" : "high",
        reason: reasonParts.join(" · "),
        registeredUserId: registryMap.get(username)?.userId || null,
        docs: sorted,
      });
    } else if (docs[0].hasTimestampAlias) {
      timestampAliasSingles.push(docs[0]);
    }
  });

  duplicateGroups.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
    return b.docs.length - a.docs.length;
  });

  // Check registry mismatches (points to deleted doc or wrong doc)
  const registryMismatches: RegistryMismatchItem[] = [];
  registryMap.forEach((reg, username) => {
    const docsForName = byUsername.get(username) || [];
    const actualIds = docsForName.map((d) => d.docId);
    if (!userDocIds.has(reg.userId)) {
      registryMismatches.push({
        username,
        registeredUserId: reg.userId,
        actualDocIds: actualIds,
        reason:
          actualIds.length === 0
            ? "Eintrag verweist auf ein gelöschtes Konto (verwaiste Reservierung)."
            : "Eintrag verweist auf ein nicht mehr vorhandenes Dokument; aktives Konto weicht ab.",
      });
    } else if (actualIds.length === 1 && actualIds[0] !== reg.userId) {
      registryMismatches.push({
        username,
        registeredUserId: reg.userId,
        actualDocIds: actualIds,
        reason: "Namensregister zeigt auf ein anderes Dokument als der aktuelle Login-Name.",
      });
    }
  });

  // Check orphaned memberships inside vereine/{id}/mitglieder
  const orphanedMemberships: OrphanedMembershipItem[] = [];
  for (const clubDoc of vereineSnap.docs) {
    const vId = clubDoc.id;
    try {
      const mSnap = await getDocs(collection(db, "vereine", vId, "mitglieder"));
      mSnap.docs.forEach((mDoc) => {
        const mData = mDoc.data();
        const personId = String(mData?.personId || mDoc.id || "");
        if (personId && !userDocIds.has(personId)) {
          orphanedMemberships.push({
            vereinId: vId,
            membershipDocId: mDoc.id,
            personId,
            role: String(mData?.role || "mitglied"),
          });
        }
      });
    } catch {
      // Skip unreadable club subcollections safely
    }
  }

  // Open auth conflicts logged by /api/auth/login-resolve
  const openAuthConflicts: AuthConflictRecord[] = (conflictsSnap.docs || [])
    .map((d: any) => {
      const data = d.data();
      return {
        id: d.id,
        username: String(data?.username || ""),
        conflictType: String(data?.conflictType || "duplicate_docs"),
        docIds: Array.isArray(data?.docIds) ? data.docIds.map(String) : [],
        primaryDocId: data?.primaryDocId ? String(data.primaryDocId) : null,
        tenantId: data?.tenantId ? String(data.tenantId) : null,
        message: String(data?.message || ""),
        status: data?.status === "resolved" ? "resolved" : "open",
        occurrences: Number(data?.occurrences || 1),
        firstSeenAt: String(data?.firstSeenAt || ""),
        lastSeenAt: String(data?.lastSeenAt || ""),
        resolvedAt: data?.resolvedAt ? String(data.resolvedAt) : null,
      } as AuthConflictRecord;
    })
    .filter((c: AuthConflictRecord) => c.status === "open")
    .sort((a: AuthConflictRecord, b: AuthConflictRecord) => b.lastSeenAt.localeCompare(a.lastSeenAt));

  return {
    scannedAt: new Date().toISOString(),
    totalUserDocs: usersSnap.size,
    totalRegistryEntries: registryMap.size,
    duplicateGroups,
    registryMismatches,
    orphanedMemberships,
    timestampAliasSingles,
    openAuthConflicts,
  };
}

/**
 * Resolves a duplicate username group by merging all selected source docs into the chosen primary doc,
 * updating the global /usernames registry, and closing related open auth conflicts.
 */
export async function resolveArtifactGroupMerge(
  targetDocId: string,
  sourceDocIds: string[],
  username: string,
  targetTenantId: string
): Promise<{ mergedCount: number; errors: string[] }> {
  let mergedCount = 0;
  const errors: string[] = [];

  for (const srcId of sourceDocIds) {
    if (!srcId || srcId === targetDocId) continue;
    try {
      await mergePersons(targetDocId, srcId, { skipRecalculation: true });
      mergedCount++;
    } catch (err: any) {
      errors.push(`${srcId}: ${err?.message || String(err)}`);
    }
  }

  // Always update registry to canonical primary doc if no fatal error blocked target
  if (errors.length === 0) {
    await syncUsernameReservationForMerge(username, targetDocId, targetTenantId);
    await resolveOpenConflictsForUsername(username);
  }

  return { mergedCount, errors };
}

/**
 * Deletes a single obsolete user document safely and keeps registry/conflict log clean.
 */
export async function deleteArtifactDocSafely(
  docId: string,
  username?: string,
  isOnlyDocForUsername?: boolean
): Promise<void> {
  await purgeUserAccount(docId, { skipRecalculation: false });
  if (username && isOnlyDocForUsername) {
    await releaseUsernameReservation(username, docId).catch(() => {});
  }
}

/**
 * Removes an orphaned membership document from vereine/{vereinId}/mitglieder.
 */
export async function deleteOrphanedMembership(
  vereinId: string,
  membershipDocId: string
): Promise<void> {
  await deleteDoc(doc(db, "vereine", vereinId, "mitglieder", membershipDocId));
}

/**
 * Marks a single login/auth conflict record as resolved.
 */
export async function markAuthConflictResolved(conflictId: string): Promise<void> {
  await updateDoc(doc(db, "system_auth_conflicts", conflictId), {
    status: "resolved",
    resolvedAt: new Date().toISOString(),
  });
}

async function resolveOpenConflictsForUsername(rawUsername: string): Promise<void> {
  const norm = normalizeLoginUsername(rawUsername);
  if (!norm) return;
  try {
    const snap = await getDocs(collection(db, "system_auth_conflicts"));
    const nowIso = new Date().toISOString();
    for (const d of snap.docs) {
      const data = d.data();
      if (data?.status === "open" && normalizeLoginUsername(data?.username) === norm) {
        await updateDoc(doc(db, "system_auth_conflicts", d.id), {
          status: "resolved",
          resolvedAt: nowIso,
        });
      }
    }
  } catch {
    // Non-fatal
  }
}
