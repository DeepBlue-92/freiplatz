import { deleteDoc, deleteField, doc, getDoc, getDocs, collection, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { User } from '../types';
import { getNormalizedVereinsId } from './db';

export interface CompleteOnboardingParams {
  currentUser: User;
  currentClubId: string;
  updatedUser: User;
  isPreview?: boolean;
  editableFields: {
    name: boolean;
    demographics: boolean;
    avatar: boolean;
    password: boolean;
  };
  passwordHash?: string;
}

export function markOnboardingDismissedForSession(
  user: Pick<User, 'id' | 'name'> | null | undefined
): void {
  if (!user || typeof sessionStorage === 'undefined') return;
  try {
    if (user.id) sessionStorage.setItem(`onboarding_dismissed_${user.id}`, 'true');
    if (user.name) sessionStorage.setItem(`onboarding_dismissed_${user.name}`, 'true');
  } catch {
    // Ignore storage errors
  }
}

export function clearOnboardingDismissedForSession(
  user: Pick<User, 'id' | 'name'> | null | undefined
): void {
  if (!user || typeof sessionStorage === 'undefined') return;
  try {
    if (user.id) sessionStorage.removeItem(`onboarding_dismissed_${user.id}`);
    if (user.name) sessionStorage.removeItem(`onboarding_dismissed_${user.name}`);
  } catch {
    // Ignore storage errors
  }
}

export function isOnboardingDismissedForSession(
  user: Pick<User, 'id' | 'name'> | null | undefined
): boolean {
  if (!user || typeof sessionStorage === 'undefined') return false;
  try {
    return Boolean(
      (user.id && sessionStorage.getItem(`onboarding_dismissed_${user.id}`)) ||
      (user.name && sessionStorage.getItem(`onboarding_dismissed_${user.name}`))
    );
  } catch {
    return false;
  }
}

function sanitizeOptionalFields(obj: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    clean[key] = val === undefined ? null : val;
  }
  return clean;
}

/**
 * Completes member onboarding by persisting ONLY user-editable profile/onboarding fields
 * onto the user's authoritative Firestore document without mutating protected RBAC fields
 * (`role`, `clubs`, `adminClubIds`, `tenantId`, `vereinsId`, `hauptAdmin`), ensuring
 * Firestore security rules (`canSelfUpdateUser`) always succeed for regular members.
 */
export async function completeMemberOnboarding({
  currentUser,
  currentClubId,
  updatedUser,
  isPreview = false,
  editableFields,
  passwordHash,
}: CompleteOnboardingParams): Promise<User> {
  if (isPreview || currentUser.id === 'preview-user-id') {
    return {
      ...updatedUser,
      onboarding_pending: false,
      onboardingPending: false,
      password: '',
    };
  }

  const normalizedClubId = getNormalizedVereinsId(currentClubId);
  const authUid = auth.currentUser?.uid || null;
  const nowIso = new Date().toISOString();

  // Build strict, undefined-free onboarding field updates without touching RBAC/tenant fields
  const onboardingPatch: Record<string, any> = sanitizeOptionalFields({
    onboarding_pending: false,
    onboardingPending: false,
    updatedAt: nowIso,
  });

  if (editableFields.name) {
    onboardingPatch.firstName = updatedUser.firstName ? String(updatedUser.firstName).trim() : null;
    onboardingPatch.lastName = updatedUser.lastName ? String(updatedUser.lastName).trim() : null;
    onboardingPatch.klarname =
      (updatedUser.klarname && String(updatedUser.klarname).trim()) ||
      currentUser.name ||
      null;
  }

  if (editableFields.demographics) {
    onboardingPatch.gender = updatedUser.gender || 'm';
    onboardingPatch.birthDate = updatedUser.birthDate ? String(updatedUser.birthDate).trim() : null;
  }

  if (editableFields.avatar) {
    onboardingPatch.avatarUrl = updatedUser.avatarUrl || null;
    onboardingPatch.avatarIcon = updatedUser.avatarIcon || 'initials';
    onboardingPatch.avatarColor = updatedUser.avatarColor || null;
  }

  if (editableFields.password && passwordHash) {
    onboardingPatch.passwordHash = passwordHash;
    onboardingPatch.mustChangePassword = false;
  }

  // Strip legacy plaintext password fields and guard null-typed fields validated by isValidUser()
  onboardingPatch.password = deleteField();
  onboardingPatch.passwort = deleteField();

  // Resolve target Firestore document ID, strongly preferring the authenticated user's UID doc
  let targetDocId = currentUser.id || authUid || '';
  let existingData: Record<string, any> | null = null;

  if (authUid) {
    const uidRef = doc(db, 'users', authUid);
    const uidSnap = await getDoc(uidRef);
    if (uidSnap.exists()) {
      targetDocId = authUid;
      existingData = uidSnap.data();
    } else if (currentUser.id && currentUser.id !== authUid) {
      // Check legacy doc first; migrate to UID doc if permitted, otherwise update legacy doc (admin case)
      const legacyRef = doc(db, 'users', currentUser.id);
      const legacySnap = await getDoc(legacyRef);
      if (legacySnap.exists()) {
        const legacyData = legacySnap.data();
        const legacyPayload = sanitizeOptionalFields({
          ...legacyData,
          ...onboardingPatch,
          id: authUid,
          authUid,
        });
        delete legacyPayload.password;
        delete legacyPayload.passwort;
        try {
          await setDoc(uidRef, legacyPayload, { merge: true });
          targetDocId = authUid;
          existingData = legacyPayload;
          await deleteDoc(legacyRef).catch(() => {});
          return {
            ...updatedUser,
            id: targetDocId,
            onboarding_pending: false,
            onboardingPending: false,
            password: '',
          };
        } catch {
          targetDocId = currentUser.id;
          existingData = legacyData;
        }
      }
    }
  } else if (targetDocId) {
    const fallbackSnap = await getDoc(doc(db, 'users', targetDocId));
    if (fallbackSnap.exists()) {
      existingData = fallbackSnap.data();
    }
  }

  if (!targetDocId) {
    throw new Error('Benutzerkonto konnte nicht eindeutig zugeordnet werden. Bitte melde dich erneut an.');
  }

  // Guard against legacy null values in fields where Firestore rules enforce strict types
  if (existingData) {
    if (existingData.passwordHash === null && !onboardingPatch.passwordHash) {
      onboardingPatch.passwordHash = deleteField();
    }
    if (existingData.hasPassword === null) {
      onboardingPatch.hasPassword = deleteField();
    }
    if (existingData.is_placeholder_email === null) {
      onboardingPatch.is_placeholder_email = deleteField();
    }
    if (existingData.showAiAssistant === null) {
      onboardingPatch.showAiAssistant = true;
    }
  }

  await setDoc(doc(db, 'users', targetDocId), onboardingPatch, { merge: true });

  // Best-effort sync for any duplicate legacy docs with the same username & tenant
  // (succeeds for admins; safely ignored for regular members since listenToUsers prefers auth.uid)
  const normalizedUsername = (currentUser.name || '').toLowerCase().replace(/\s/g, '');
  if (normalizedUsername) {
    void (async () => {
      try {
        const q = query(collection(db, 'users'), where('username', '==', normalizedUsername));
        const dupSnap = await getDocs(q);
        for (const dup of dupSnap.docs) {
          if (dup.id === targetDocId) continue;
          const dupData = dup.data();
          if (dupData.tenantId !== normalizedClubId && dupData.vereinsId !== normalizedClubId) continue;
          const dupSyncPayload: Record<string, any> = {
            onboarding_pending: false,
            onboardingPending: false,
            updatedAt: nowIso,
          };
          await setDoc(doc(db, 'users', dup.id), dupSyncPayload, { merge: true }).catch(() => {});
        }
      } catch {
        // Silent ignore
      }
    })();
  }

  return {
    ...updatedUser,
    id: targetDocId,
    onboarding_pending: false,
    onboardingPending: false,
    password: '',
  };
}
