import { auth } from "../lib/firebase";

/**
 * Sends a password to the authenticated backend endpoint to derive a salted scrypt hash.
 * Plaintext passwords must never be persisted to Firestore or browser storage.
 */
export async function hashPasswordApi(password: string): Promise<string> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : "";
  if (!token) {
    throw new Error("Anmeldung erforderlich, um ein Passwort zu speichern.");
  }

  const res = await fetch("/api/auth/hash-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ password }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.passwordHash) {
    throw new Error(data?.message || "Passwort konnte nicht sicher verarbeitet werden.");
  }
  return String(data.passwordHash);
}
