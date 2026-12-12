import { activeFirebaseConfig } from "../lib/firebase";

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) return String(val.timestampValue);
  if ("stringValue" in val) return String(val.stringValue);
  if ("referenceValue" in val) return String(val.referenceValue);
  if ("arrayValue" in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreValue).filter((item: any) => item !== undefined);
  }
  if ("mapValue" in val) {
    return decodeFirestoreFields(val.mapValue?.fields);
  }
  return undefined;
}

function decodeFirestoreFields(fields?: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  if (!fields || typeof fields !== "object") return result;
  for (const [key, rawVal] of Object.entries(fields)) {
    const decoded = decodeFirestoreValue(rawVal);
    if (decoded !== undefined) {
      result[key] = decoded;
    }
  }
  return result;
}

function extractDocId(resourceName?: string): string {
  if (!resourceName) return "";
  const parts = resourceName.split("/");
  return parts[parts.length - 1] || "";
}

/**
 * Fetches a user document from Firestore REST API using the caller's own verified Firebase ID token.
 * Used when the Node.js server SDK does not hold a SERVER_SUPERADMIN_* session.
 */
export async function fetchUserDocWithToken(
  uid: string,
  email: string | undefined,
  idToken: string
): Promise<Record<string, any> | null> {
  const projectId = (activeFirebaseConfig as any)?.projectId;
  const databaseId = (activeFirebaseConfig as any)?.firestoreDatabaseId || "(default)";
  if (!projectId || !idToken || !uid) return null;

  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
  const headers = {
    Authorization: `Bearer ${idToken}`,
    "Content-Type": "application/json",
  };

  try {
    const directRes = await fetch(`${baseDocsUrl}/users/${encodeURIComponent(uid)}`, { headers });
    if (directRes.ok) {
      const docJson: any = await directRes.json().catch(() => null);
      if (docJson?.fields) {
        return { id: extractDocId(docJson.name) || uid, ...decodeFirestoreFields(docJson.fields) };
      }
    }

    // Fallback 1: Query by authUid == uid
    const queryRes = await fetch(`${baseDocsUrl}:runQuery`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "users" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "authUid" },
              op: "EQUAL",
              value: { stringValue: uid },
            },
          },
          limit: 1,
        },
      }),
    });

    if (queryRes.ok) {
      const rows: any[] = await queryRes.json().catch(() => []);
      const firstDoc = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : null;
      if (firstDoc?.document) {
        return {
          id: extractDocId(firstDoc.document.name) || uid,
          ...decodeFirestoreFields(firstDoc.document.fields),
        };
      }
    }

    // Fallback 2: Legacy superadmin doc when authenticated as superadmin@system.local
    if (email?.toLowerCase() === "superadmin@system.local" || uid === "superadmin") {
      const saRes = await fetch(`${baseDocsUrl}/users/superadmin`, { headers });
      if (saRes.ok) {
        const saJson: any = await saRes.json().catch(() => null);
        if (saJson?.fields) {
          return { id: "superadmin", ...decodeFirestoreFields(saJson.fields) };
        }
      }
    }
  } catch {
    // Caller handles missing profile cleanly
  }

  return null;
}
