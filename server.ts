import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";
import { doc, getDoc, updateDoc, collection, getDocs, query, where, setDoc, deleteDoc, deleteField } from "firebase/firestore";
import { db, auth, ensureServerAuthenticated, activeFirebaseConfig } from "./lib/firebase";
import { fetchUserDocWithToken } from "./services/firestoreRest";
import {
  getCanonicalClubId,
  isUserAuthorizedForTenant,
  TENANT_ACCESS_DENIED_MESSAGE,
} from "./lib/userUtils";
import {
  sendNotificationMail,
  getAllTemplates,
  saveCustomTemplate,
} from "./services/resendService";
import { renderEmail } from "./services/templateEngine";
import {
  loadClubEmailTemplatesData,
  getActiveTemplateForEvent,
  invalidateSystemEmailServiceCache,
  isSystemEmailServiceEnabled,
} from "./services/emailTemplateStorage";
import {
  bulkUpdateUserNotificationSettings,
  updateClubDefaultNotificationSettings,
  getClubDefaultNotificationSettings,
  getNormalizedVereinsId,
  deepCleanUndefined,
} from "./services/db";
import {
  broadcastHobbyligaNewPost,
  notifyMatchResultSubmitted,
  notifyBookingModified,
} from "./services/notificationDispatcher";
import {
  runHourlyQuotaCheck,
  getLatestQuotaSnapshot,
} from "./services/quotaService";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Initialize server-side superadmin authentication, then start hourly quota monitor
  ensureServerAuthenticated()
    .catch((authErr) => {
      console.warn("Server-side superadmin auth initialization:", authErr);
      return false;
    })
    .then(() => runHourlyQuotaCheck())
    .then((snap) => {
      console.log(
        `[QuotaService] Initialized: ${snap.storage.usedMb} MB used (${snap.storage.usedPercent}%), ${snap.reads.usedToday} reads, ${snap.writes.usedToday} writes.`
      );
    })
    .catch((err) => {
      console.warn("[QuotaService] Initial quota check error:", err);
    });

  // Schedule automated check strictly on the full hour (:00)
  const scheduleQuotaCheckOnTheHour = () => {
    const now = new Date();
    const msToNextHour =
      (60 - now.getMinutes()) * 60 * 1000 -
      now.getSeconds() * 1000 -
      now.getMilliseconds();

    setTimeout(() => {
      runHourlyQuotaCheck().catch((err) => {
        console.warn("[QuotaService] Hourly quota check failed:", err);
      });
      // Repeat every 60 minutes thereafter
      setInterval(() => {
        runHourlyQuotaCheck().catch((err) => {
          console.warn("[QuotaService] Hourly quota check failed:", err);
        });
      }, 60 * 60 * 1000);
    }, Math.max(1000, msToNextHour));
  };
  scheduleQuotaCheckOnTheHour();

  // JSON parsing middleware
  app.use(express.json());

  const PUBLIC_FEED_PREFIXES = ["/feed/", "/api/public/feeds/", "/api/feed/"];
  const isPublicFeedPath = (reqPath: string) =>
    PUBLIC_FEED_PREFIXES.some((prefix) => reqPath.startsWith(prefix));

  // MIDDLEWARE: Strict CORS (wildcard only for public anonymous feeds; same-host origin for authenticated APIs)
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/feed/")) {
      if (isPublicFeedPath(req.path)) {
        res.setHeader("Access-Control-Allow-Origin", "*");
      } else {
        const origin = req.headers.origin;
        const host = req.get("host");
        if (typeof origin === "string" && origin) {
          try {
            const originUrl = new URL(origin);
            const isLocal = originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1";
            if ((host && originUrl.host === host) || isLocal) {
              res.setHeader("Access-Control-Allow-Origin", origin);
              res.setHeader("Vary", "Origin");
            }
          } catch {
            // Ignore malformed Origin header
          }
        }
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      if (req.method === "OPTIONS") {
        return res.sendStatus(200);
      }
    }
    next();
  });

  // PASSWORD HASHING & LOGIN RATE LIMITING HELPERS
  function hashPasswordScrypt(password: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return `scrypt$${salt}$${derived}`;
  }

  function verifyScryptHash(password: string, storedHash: string): boolean {
    const parts = String(storedHash || "").split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
      const expectedBuf = Buffer.from(hexHash, "hex");
      const derivedBuf = crypto.scryptSync(password, salt, 64);
      if (expectedBuf.length !== derivedBuf.length) return false;
      return crypto.timingSafeEqual(expectedBuf, derivedBuf);
    } catch {
      return false;
    }
  }

  function timingSafeEqualString(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
  function checkAuthRateLimit(key: string, maxAttempts = 25, windowMs = 5 * 60 * 1000): boolean {
    const now = Date.now();
    const entry = authRateBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      authRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= maxAttempts) {
      return false;
    }
    entry.count += 1;
    return true;
  }

  // AUTHENTICATION & AUTHORIZATION HELPERS
  const SUPERADMIN_EMAILS = new Set([
    "hujubussunnah32@gmail.com",
    "patrick.taglinger@gmx.de",
    "superadmin@system.local",
  ]);

  let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

  async function getFirebasePublicCerts(): Promise<Record<string, string> | null> {
    if (cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
      return cachedFirebaseCerts.certs;
    }
    try {
      const certRes = await fetch(
        "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
      );
      if (!certRes.ok) return null;
      const certs = (await certRes.json()) as Record<string, string>;
      const cacheControl = certRes.headers.get("cache-control") || "";
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
      const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 60 * 60 * 1000;
      cachedFirebaseCerts = { certs, expiresAt: Date.now() + ttlMs };
      return certs;
    } catch {
      return null;
    }
  }

  interface VerifiedRequestUser {
    uid: string;
    email?: string;
    emailVerified: boolean;
    userData: Record<string, any> | null;
  }

  async function verifyBearerUser(req: express.Request): Promise<VerifiedRequestUser | null> {
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!idToken) return null;

    let uid: string | null = null;
    let email: string | undefined;
    let emailVerified = false;

    const apiKey = (activeFirebaseConfig as any)?.apiKey;
    const projectId = (activeFirebaseConfig as any)?.projectId;

    if (apiKey && apiKey !== "missing-api-key") {
      try {
        const lookupHeaders: Record<string, string> = { "Content-Type": "application/json" };
        const originHeader = req.headers.origin || req.headers.referer;
        if (typeof originHeader === "string" && originHeader) {
          lookupHeaders["Referer"] = originHeader;
        }
        const lookupRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: lookupHeaders,
            body: JSON.stringify({ idToken }),
          }
        );
        if (lookupRes.ok) {
          const lookupJson: any = await lookupRes.json();
          const fbUser = lookupJson?.users?.[0];
          if (fbUser?.localId) {
            uid = String(fbUser.localId);
            email = fbUser.email ? String(fbUser.email).toLowerCase() : undefined;
            emailVerified = !!fbUser.emailVerified;
          }
        } else {
          const errBody: any = await lookupRes.json().catch(() => ({}));
          const errMsg = String(errBody?.error?.message || "");
          if (errMsg.includes("INVALID_ID_TOKEN") || errMsg.includes("TOKEN_EXPIRED") || errMsg.includes("USER_DISABLED")) {
            return null;
          }
        }
      } catch {
        // Fall through to cryptographic JWT signature verification below
      }
    }

    if (!uid) {
      const parts = idToken.split(".");
      if (parts.length !== 3) return null;
      try {
        const headerJson = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
        const payloadJson = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        const kid = String(headerJson.kid || "");
        const candidateUid = String(payloadJson.user_id || payloadJson.sub || "");
        const exp = Number(payloadJson.exp || 0);
        const iat = Number(payloadJson.iat || 0);
        const aud = String(payloadJson.aud || "");
        const iss = String(payloadJson.iss || "");
        const nowSec = Math.floor(Date.now() / 1000);

        if (
          !kid ||
          !candidateUid ||
          (projectId && aud !== projectId) ||
          (projectId && iss !== `https://securetoken.google.com/${projectId}`) ||
          exp <= nowSec ||
          iat > nowSec + 300
        ) {
          return null;
        }

        const certs = await getFirebasePublicCerts();
        const certPem = certs?.[kid];
        if (!certPem) return null;

        const verifier = crypto.createVerify("RSA-SHA256");
        verifier.update(`${parts[0]}.${parts[1]}`);
        verifier.end();
        const sigValid = verifier.verify(certPem, parts[2], "base64url");
        if (!sigValid) return null;

        uid = candidateUid;
        email = payloadJson.email ? String(payloadJson.email).toLowerCase() : undefined;
        emailVerified = !!payloadJson.email_verified;
      } catch {
        return null;
      }
    }

    const serverAuthed = await ensureServerAuthenticated().catch(() => false);
    let userData: Record<string, any> | null = null;
    try {
      if (serverAuthed && auth.currentUser) {
        const uSnap = await getDoc(doc(db, "users", uid));
        if (uSnap.exists()) {
          userData = { id: uSnap.id, ...uSnap.data() };
        }
      } else {
        userData = await fetchUserDocWithToken(uid, email, idToken);
      }

      if (userData) {
        if (userData.isSuspended) return null;
      } else {
        const isHardcodedSuper =
          !!email &&
          (email === "superadmin@system.local" || (emailVerified && SUPERADMIN_EMAILS.has(email)));
        if (!isHardcodedSuper) return null;
      }
    } catch {
      return null;
    }

    return { uid, email, emailVerified, userData };
  }

  function isSuperAdminUser(u: VerifiedRequestUser): boolean {
    const email = (u.email || "").toLowerCase();
    if (email) {
      if (email === "superadmin@system.local") {
        return true;
      }
      if (u.emailVerified && SUPERADMIN_EMAILS.has(email)) {
        return true;
      }
    }
    const role = String(u.userData?.role || "").toLowerCase();
    return role === "super-admin" || role === "superadmin" || role === "super_admin";
  }

  function isClubMemberUser(u: VerifiedRequestUser, vereinsId: string): boolean {
    if (isSuperAdminUser(u)) return true;
    const norm = getNormalizedVereinsId(vereinsId);
    const data = u.userData;
    if (!data) return false;
    if (getNormalizedVereinsId(data.tenantId || data.vereinsId) === norm) return true;
    if (Array.isArray(data.clubIds) && data.clubIds.some((c: any) => getNormalizedVereinsId(String(c)) === norm)) {
      return true;
    }
    if (
      Array.isArray(data.clubs) &&
      data.clubs.some((c: any) => getNormalizedVereinsId(String(c?.vereinsId || c?.id || c)) === norm)
    ) {
      return true;
    }
    return false;
  }

  function isClubAdminUser(u: VerifiedRequestUser, vereinsId: string): boolean {
    if (isSuperAdminUser(u)) return true;
    const norm = getNormalizedVereinsId(vereinsId);
    const data = u.userData;
    if (!data) return false;
    const role = String(data.role || "").toLowerCase();
    const isPrimaryClub = getNormalizedVereinsId(data.tenantId || data.vereinsId) === norm;
    if (isPrimaryClub && (role === "admin" || data.hauptAdmin === true)) return true;
    if (
      Array.isArray(data.adminClubIds) &&
      data.adminClubIds.some((c: any) => getNormalizedVereinsId(String(c)) === norm)
    ) {
      return true;
    }
    if (
      Array.isArray(data.clubs) &&
      data.clubs.some((c: any) => {
        const cid = getNormalizedVereinsId(String(c?.vereinsId || c?.id || c));
        const cRole = String(c?.role || "").toLowerCase();
        return cid === norm && cRole === "admin";
      })
    ) {
      return true;
    }
    return false;
  }

  async function requireAuth(req: express.Request, res: express.Response): Promise<VerifiedRequestUser | null> {
    const user = await verifyBearerUser(req);
    if (!user) {
      res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Anmeldung erforderlich." });
      return null;
    }
    return user;
  }

  // Reusable handler for JSON feeds
  const handleFeedRequest = async (req: express.Request, res: express.Response) => {
    try {
      const requestedType = req.query.type || (req.path.includes("full") || req.path.includes("klarnamen") ? "klarnamen" : "anonymisiert");
      const rawClubId = (req.query.clubId || "sv-neuhausen").toString();
      const normalizedClubId = rawClubId.toLowerCase().replace(/\s/g, "");

      // Non-authenticated or non-member visitors strictly receive anonymized feed data ("Belegt" / Spieler X)
      let isAuthenticatedMember = false;
      if (requestedType === "klarnamen") {
        const verified = await verifyBearerUser(req);
        if (verified && isClubMemberUser(verified, normalizedClubId)) {
          isAuthenticatedMember = true;
        }
      }
      const isAnon = requestedType !== "klarnamen" || !isAuthenticatedMember;

      // Check if the feed is enabled in club settings
      const clubRef = doc(db, "vereine", normalizedClubId);
      const clubSnap = await getDoc(clubRef);

      let isEnabled = true;
      if (clubSnap.exists()) {
        const clubSettings = clubSnap.data();
        if (clubSettings.publicCalendar && clubSettings.publicCalendar.enabled === false) {
          isEnabled = false;
        } else if (isAnon && clubSettings.feedAnonEnabled === false) {
          isEnabled = false;
        } else if (!isAnon && clubSettings.feedRealEnabled === false) {
          isEnabled = false;
        }
      }

      if (!isEnabled) {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        return res.status(403).json({
          error: "Forbidden",
          message: `Der ${isAnon ? "anonymisierte" : "Klarnamen"} Buchungs-Feed ist für diesen Verein aktuell deaktiviert.`
        });
      }

      // Try reading pre-aggregated public state document
      const docName = isAnon ? "public_bookings" : "public_bookings_clear";
      const docRef = doc(db, "vereine", normalizedClubId, "state", docName);
      const docSnap = await getDoc(docRef);

      res.setHeader("Content-Type", "application/json; charset=utf-8");

      if (docSnap.exists() && Array.isArray(docSnap.data()?.bookings)) {
        return res.json(docSnap.data());
      }

      // Dynamic Fallback: fetch directly from bookings collection if pre-aggregated doc is not yet populated
      const bookingsRef = collection(db, "vereine", normalizedClubId, "bookings");
      const bookingsSnap = await getDocs(bookingsRef);

      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysAgoStr = sevenDaysAgo.toISOString().split("T")[0];

      const bookingsList: any[] = [];
      bookingsSnap.forEach((docSnapItem) => {
        const b = docSnapItem.data();
        if (b.date && b.date >= sevenDaysAgoStr) {
          const rawPlayers = Array.isArray(b.players) ? b.players : [];
          const players = isAnon
            ? rawPlayers.map((_, idx) => `Spieler ${idx + 1}`)
            : rawPlayers;

          bookingsList.push({
            id: b.id || docSnapItem.id,
            date: b.date,
            time: b.time,
            court: b.court,
            isLocked: b.isLocked || false,
            hasBallMachine: b.hasBallMachine || false,
            players,
            reason: b.isLocked ? b.reason || "Sperre" : "Privatspiel",
          });
        }
      });

      return res.json({ bookings: bookingsList });
    } catch (error: any) {
      console.error("Error fetching public feed:", error);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.status(500).json({ error: "Internal server error", message: error.message });
    }
  };

  // Bind feed routes
  const feedRoutes = [
    "/api/public/feeds/bookings",
    "/api/feed/anonymous",
    "/api/feed/anonymisiert",
    "/api/feed/full",
    "/api/feed/klarnamen",
    "/api/feed/bookings",
    "/feed/anonymous",
    "/feed/anonymisiert",
    "/feed/full",
    "/feed/klarnamen",
    "/feed/bookings"
  ];

  feedRoutes.forEach((route) => {
    app.get(route, handleFeedRequest);
  });

  // API Health check route
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Firebase Quota Monitor routes for SuperAdmin
  app.get("/api/superadmin/quota", async (req, res) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (!isSuperAdminUser(authUser)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      const quota = await getLatestQuotaSnapshot();
      res.json({ success: true, quota });
    } catch (err: any) {
      console.error("[Quota] Error fetching quota:", err);
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  app.post("/api/superadmin/quota/refresh", async (req, res) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (!isSuperAdminUser(authUser)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      const quota = await runHourlyQuotaCheck();
      res.json({ success: true, quota });
    } catch (err: any) {
      console.error("[Quota] Error refreshing quota:", err);
      res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // Super-Admin read-only email service status (never exposes API keys)
  app.get("/api/superadmin/email-service-status", async (req, res) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (!isSuperAdminUser(authUser)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      const rawKey = process.env.RESEND_API_KEY || "";
      const apiKeyConfigured = rawKey.trim() !== "" && rawKey !== "re_test_key";
      const enabled = await isSystemEmailServiceEnabled();
      return res.json({ success: true, apiKeyConfigured, enabled });
    } catch (err: any) {
      console.error("[EmailService] Status check failed:", err);
      return res.status(500).json({ success: false, error: "STATUS_CHECK_FAILED" });
    }
  });

  app.post("/api/superadmin/email-service-status/refresh", async (req, res) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (!isSuperAdminUser(authUser)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      invalidateSystemEmailServiceCache();
      const rawKey = process.env.RESEND_API_KEY || "";
      const apiKeyConfigured = rawKey.trim() !== "" && rawKey !== "re_test_key";
      const enabled = await isSystemEmailServiceEnabled();
      return res.json({ success: true, apiKeyConfigured, enabled });
    } catch (err: any) {
      console.error("[EmailService] Cache refresh failed:", err);
      return res.status(500).json({ success: false, error: "REFRESH_FAILED" });
    }
  });

  // Assistant Chat endpoint grounded on public/tutorial
  app.post("/api/assistant/chat", async (req, res) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { message, history, clubContext } = req.body || {};
      if (!message || typeof message !== "string") {
        return res.status(400).json({ error: "Missing message parameter" });
      }

      const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
      if (!apiKey) {
        return res.status(503).json({
          error: "AI_NOT_CONFIGURED",
          message: "No Gemini API key configured on server. Falling back to local knowledge base."
        });
      }

      let cachedTutorial = "";
      try {
        const tutorialPath = path.join(process.cwd(), "public", "tutorial");
        if (fs.existsSync(tutorialPath)) {
          cachedTutorial = fs.readFileSync(tutorialPath, "utf-8");
        }
      } catch (readErr) {
        console.warn("Could not read public/tutorial:", readErr);
      }

      let personalityInstruction = (req.body && req.body.systemInstruction) || "";
      if (!personalityInstruction) {
        try {
          const personalityPath = path.join(process.cwd(), "public", "personality");
          if (fs.existsSync(personalityPath)) {
            const rawPersona = fs.readFileSync(personalityPath, "utf-8");
            const cleanVorname = (req.body?.vorname || "").trim();
            if (cleanVorname) {
              personalityInstruction = rawPersona.replace(/\{\{VORNAME\}\}/g, cleanVorname);
            } else {
              personalityInstruction = rawPersona
                .replace(/Servus\s*\{\{VORNAME\}\}!/g, "Servus!")
                .replace(/\{\{VORNAME\}\}/g, "");
            }
          }
        } catch (personaErr) {
          console.warn("Could not read public/personality:", personaErr);
        }
      }

      const combinedSystemInstruction = `${personalityInstruction || 'Du bist "Ace", der persönliche, intelligente Vereins- und Tennis-Assistent der DJK Fürth.'}

---
${clubContext ? `AKTUELL GÜLTIGE VEREINSKONFIGURATION (ECHTZEIT-DATEN AUS DER DATENBANK):\n${clubContext}\n\n---\n` : ''}
AUTORITATIVE WISSENSBASIS AUS DEM VEREINSHANDBUCH (public/tutorial):
${cachedTutorial}
`;

      const ai = new GoogleGenAI({ apiKey });
      const contents: any[] = [];
      if (Array.isArray(history)) {
        for (const h of history) {
          if (h && h.text && h.sender) {
            contents.push({
              role: h.sender === "user" ? "user" : "model",
              parts: [{ text: h.text }]
            });
          }
        }
      }
      contents.push({ role: "user", parts: [{ text: message }] });

      let response;
      try {
        response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents,
          config: {
            systemInstruction: {
              parts: [{ text: combinedSystemInstruction }]
            },
            temperature: 0.25,
          }
        });
      } catch (genErr: any) {
        console.warn("Retrying with gemini-1.5-flash fallback:", genErr?.message || genErr);
        response = await ai.models.generateContent({
          model: "gemini-1.5-flash",
          contents,
          config: {
            systemInstruction: {
              parts: [{ text: combinedSystemInstruction }]
            },
            temperature: 0.25,
          }
        });
      }

      const reply = response.text || "";
      return res.json({ reply });
    } catch (error: any) {
      console.error("Error in /api/assistant/chat:", error);
      return res.status(500).json({
        error: "AI_GENERATION_FAILED",
        message: error.message || "Failed to generate AI response"
      });
    }
  });

  // EMAIL NOTIFICATION SYSTEM ROUTES

  // 1. Send Notification / Test Email via Resend
  app.post("/api/send-email", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const {
        eventKey,
        recipientEmail,
        payload,
        customTemplate,
        clubName,
        clubLogoUrl,
      } = req.body || {};

      if (!recipientEmail || !recipientEmail.includes("@")) {
        return res.status(400).json({
          success: false,
          status: "failed",
          error: "INVALID_RECIPIENT",
          message: "Bitte gib eine gültige Empfänger-E-Mail-Adresse an.",
        });
      }

      if (!eventKey) {
        return res.status(400).json({
          success: false,
          status: "failed",
          error: "MISSING_EVENT_KEY",
          message: "eventKey (z. B. RESERVATION_CONFIRMED) ist erforderlich.",
        });
      }

      const result = await sendNotificationMail({
        eventKey,
        recipientEmail,
        payload: payload || {},
        customTemplate,
        clubName: clubName || "Tennis-Club e.V.",
        clubLogoUrl,
      });

      return res.json(result);
    } catch (err: any) {
      console.error("Error in /api/send-email:", err);
      return res.status(500).json({
        success: false,
        status: "failed",
        error: "INTERNAL_ERROR",
        message: err.message || "Fehler beim Versenden der Benachrichtigungs-E-Mail.",
      });
    }
  });

  // 2. Fetch all templates
  app.get("/api/email-templates", async (req: express.Request, res: express.Response) => {
    const authUser = await requireAuth(req, res);
    if (!authUser) return;
    const templates = getAllTemplates();
    return res.json(templates);
  });

  // 3. Save / Update a template
  app.post("/api/email-templates", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const targetClub = String(req.body?.vereinsId || authUser.userData?.tenantId || "sv-neuhausen");
      if (!isClubAdminUser(authUser, targetClub)) {
        return res.status(403).json({ error: "FORBIDDEN" });
      }
      const template = req.body;
      if (!template || !template.id) {
        return res.status(400).json({ error: "Missing template id" });
      }
      saveCustomTemplate(template);
      return res.json({ success: true, template });
    } catch (err: any) {
      console.error("Error saving template:", err);
      return res.status(500).json({ error: "FAILED_TO_SAVE_TEMPLATE" });
    }
  });

  // 4. Render email preview
  app.post("/api/email-preview", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { subjectTemplate, bodyTemplate, blocks, globalSettings, payload, wrapperOptions } = req.body || {};
      const rendered = renderEmail({
        subjectTemplate: subjectTemplate || "",
        bodyTemplate: bodyTemplate || "",
        blocks,
        globalSettings,
        payload: payload || {},
        wrapperOptions,
      });
      return res.json(rendered);
    } catch (err: any) {
      console.error("Error in /api/email-preview:", err);
      return res.status(500).json({ error: "RENDER_FAILED", message: err.message });
    }
  });

  // 5. Bulk Update User Notification Settings (Database Mutation)
  app.post("/api/notifications/bulk-update", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { userIds, eventKey, enabled, vereinsId } = req.body || {};
      const targetClub = vereinsId || "sv-neuhausen";
      if (!isClubAdminUser(authUser, targetClub)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      if (!Array.isArray(userIds) || userIds.length === 0) {
        return res.status(400).json({
          success: false,
          error: "MISSING_USER_IDS",
          message: "Keine Benutzer-IDs für die Massenaktualisierung übergeben.",
        });
      }
      if (!eventKey) {
        return res.status(400).json({
          success: false,
          error: "MISSING_EVENT_KEY",
          message: "Event-Schlüssel erforderlich.",
        });
      }

      const result = await bulkUpdateUserNotificationSettings(
        targetClub,
        userIds,
        eventKey,
        enabled === true
      );

      return res.json(result);
    } catch (err: any) {
      console.error("Error in /api/notifications/bulk-update:", err);
      return res.status(500).json({
        success: false,
        error: "BULK_UPDATE_FAILED",
        message: err.message || "Fehler bei der Massenaktualisierung der Benachrichtigungen.",
      });
    }
  });

  // 6. Broadcast Hobbyliga New Post Event
  app.post("/api/notifications/broadcast-post", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { authorId, authorName, leagueId, leagueName, postTitle, postContent, vereinsId, clubName, users } = req.body || {};

      if (vereinsId && !isClubMemberUser(authUser, vereinsId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }

      if (!postTitle || !postContent) {
        return res.status(400).json({
          success: false,
          error: "MISSING_CONTENT",
          message: "Titel und Text des Beitrags erforderlich.",
        });
      }

      // If users are passed in request, use them; otherwise fetch scoped from DB
      let usersMap = users || {};
      if (Object.keys(usersMap).length === 0) {
        const serverAuthed = await ensureServerAuthenticated().catch(() => false);
        if (serverAuthed && auth.currentUser) {
          try {
            const usersQuery = vereinsId
              ? query(collection(db, "users"), where("tenantId", "==", getNormalizedVereinsId(vereinsId)))
              : collection(db, "users");
            const usersSnap = await getDocs(usersQuery);
            usersMap = {};
            usersSnap.docs.forEach((d) => {
              usersMap[d.id] = { id: d.id, ...d.data() };
            });
          } catch (dbErr) {
            console.warn("Could not fetch users collection from Firestore directly:", dbErr);
          }
        }
      }

      const result = await broadcastHobbyligaNewPost(
        {
          authorId: authorId || "system",
          authorName: authorName || "Pinnwand",
          leagueId,
          leagueName,
          postTitle,
          postContent,
          vereinsId,
        },
        usersMap,
        clubName || "Tennis-Club e.V."
      );

      return res.json(result);
    } catch (err: any) {
      console.error("Error in /api/notifications/broadcast-post:", err);
      return res.status(500).json({
        success: false,
        error: "BROADCAST_FAILED",
        message: err.message || "Fehler beim Versenden des Hobbyliga-Broadcasts.",
      });
    }
  });

  // 7. Match Result Submitted Event (Strictly to Opponent)
  app.post("/api/notifications/match-result", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const {
        submitterId,
        submitterName,
        opponentId,
        opponentName,
        resultScore,
        matchDate,
        leagueName,
        courtName,
        clubName,
        users,
      } = req.body || {};

      if (!opponentId || !resultScore) {
        return res.status(400).json({
          success: false,
          error: "MISSING_DATA",
          message: "Gegner-ID und Ergebnis erforderlich.",
        });
      }

      let usersMap = users || {};
      if (Object.keys(usersMap).length === 0) {
        const serverAuthed = await ensureServerAuthenticated().catch(() => false);
        if (serverAuthed && auth.currentUser) {
          try {
            const opSnap = await getDoc(doc(db, "users", String(opponentId)));
            if (opSnap.exists()) {
              usersMap[opSnap.id] = { id: opSnap.id, ...opSnap.data() };
            }
          } catch (dbErr) {
            console.warn("Could not fetch opponent doc from Firestore directly:", dbErr);
          }
        }
      }

      const result = await notifyMatchResultSubmitted(
        {
          submitterId: submitterId || "unknown",
          submitterName: submitterName || "Spielpartner",
          opponentId,
          opponentName,
          resultScore,
          matchDate,
          leagueName,
          courtName,
        },
        usersMap,
        clubName || "Tennis-Club e.V."
      );

      return res.json(result);
    } catch (err: any) {
      console.error("Error in /api/notifications/match-result:", err);
      return res.status(500).json({
        success: false,
        error: "MATCH_RESULT_NOTIFY_FAILED",
        message: err.message || "Fehler beim Versenden der Ergebnis-Benachrichtigung.",
      });
    }
  });

  // 7b. Booking Modified Event (Sent to booking owner & partners)
  app.post("/api/notifications/booking-modified", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const {
        bookingId,
        userId,
        userName,
        userEmail,
        recipientEmail,
        courtName,
        date,
        time,
        oldCourtName,
        oldDate,
        oldTime,
        players,
        cancellationLink,
        comment,
        vereinsId,
        clubName,
        users,
      } = req.body || {};

      if (vereinsId && !isClubMemberUser(authUser, vereinsId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }

      if (!courtName || !date || !time) {
        return res.status(400).json({
          success: false,
          error: "MISSING_DATA",
          message: "Platz, Datum und Uhrzeit erforderlich.",
        });
      }

      let usersMap = users || {};
      if (Object.keys(usersMap).length === 0) {
        const serverAuthed = await ensureServerAuthenticated().catch(() => false);
        if (serverAuthed && auth.currentUser) {
          try {
            const usersQuery = vereinsId
              ? query(collection(db, "users"), where("tenantId", "==", getNormalizedVereinsId(vereinsId)))
              : collection(db, "users");
            const usersSnap = await getDocs(usersQuery);
            usersMap = {};
            usersSnap.docs.forEach((d) => {
              usersMap[d.id] = { id: d.id, ...d.data() };
            });
          } catch (dbErr) {
            console.warn("Could not fetch users collection from Firestore directly:", dbErr);
          }
        }
      }

      const result = await notifyBookingModified(
        {
          bookingId: bookingId || "BK-UPDATE",
          userId,
          userName,
          userEmail,
          recipientEmail,
          courtName,
          date,
          time,
          oldCourtName,
          oldDate,
          oldTime,
          players,
          cancellationLink,
          comment,
          vereinsId,
        },
        usersMap,
        clubName || "Tennis-Club e.V."
      );

      return res.json(result);
    } catch (err: any) {
      console.error("Error in /api/notifications/booking-modified:", err);
      return res.status(500).json({
        success: false,
        error: "BOOKING_MODIFIED_NOTIFY_FAILED",
        message: err.message || "Fehler beim Versenden der Umbuchungs-Benachrichtigung.",
      });
    }
  });

  // 8. Onboarding / Club Notification Defaults
  app.get("/api/notifications/defaults", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const vereinsId = (req.query.vereinsId as string) || "sv-neuhausen";
      if (!isClubMemberUser(authUser, vereinsId)) {
        return res.status(403).json({ error: "FORBIDDEN" });
      }
      const defaults = await getClubDefaultNotificationSettings(vereinsId);
      return res.json({ defaults });
    } catch (err: any) {
      console.error("Error in GET /api/notifications/defaults:", err);
      return res.status(500).json({ error: "LOAD_DEFAULTS_FAILED" });
    }
  });

  app.post("/api/notifications/defaults", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { vereinsId, defaults } = req.body || {};
      const targetClub = vereinsId || "sv-neuhausen";
      if (!isClubAdminUser(authUser, targetClub)) {
        return res.status(403).json({ error: "FORBIDDEN" });
      }
      if (!defaults) {
        return res.status(400).json({ error: "Missing defaults payload" });
      }
      await updateClubDefaultNotificationSettings(targetClub, defaults);
      return res.json({ success: true, defaults });
    } catch (err: any) {
      console.error("Error in POST /api/notifications/defaults:", err);
      return res.status(500).json({ error: "SAVE_DEFAULTS_FAILED" });
    }
  });

  // HELPER: Resolve user document in Firestore by ID or name
  async function resolveUserDoc(userId: string, userHint?: any): Promise<{ docRef: any; data: any } | null> {
    try {
      const serverAuthed = await ensureServerAuthenticated().catch(() => false);
      if (!serverAuthed || !auth.currentUser) {
        return null;
      }
      if (userId) {
        const userRef = doc(db, "users", userId);
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          return { docRef: userRef, data: { id: snap.id, ...snap.data() } };
        }
      }
      if (userId) {
        const q = query(collection(db, "users"), where("name", "==", userId));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          const d = qSnap.docs[0];
          return { docRef: doc(db, "users", d.id), data: { id: d.id, ...d.data() } };
        }
      }
      if (userId && userId.includes("@")) {
        const qEmail = query(collection(db, "users"), where("email", "==", userId));
        const emSnap = await getDocs(qEmail);
        if (!emSnap.empty) {
          const d = emSnap.docs[0];
          return { docRef: doc(db, "users", d.id), data: { id: d.id, ...d.data() } };
        }
      }
      if (userHint && userHint.id) {
        const hRef = doc(db, "users", userHint.id);
        const snap = await getDoc(hRef);
        if (snap.exists()) {
          return { docRef: hRef, data: { id: snap.id, ...snap.data() } };
        }
        return { docRef: hRef, data: userHint };
      }
    } catch (err) {
      console.warn("[resolveUserDoc] Error querying user:", err);
    }
    return null;
  }

  // 9. ADMIN: Send Initial Account Activation Email with Token
  app.post("/api/admin/users/:id/send-activation", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const rawUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { vereinsId = "sv-neuhausen", clubName = "Tennis-Club e.V.", user: userHint } = req.body || {};

      if (!isClubAdminUser(authUser, vereinsId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Nur Vereins-Admins dürfen Aktivierungs-Mails versenden." });
      }

      const resolved = await resolveUserDoc(rawUserId, userHint);
      if (!resolved || !resolved.data) {
        return res.status(404).json({
          success: false,
          error: "USER_NOT_FOUND",
          message: `Benutzer „${rawUserId}“ konnte in der Datenbank nicht gefunden werden.`,
        });
      }

      const userData = resolved.data;
      const normalizedTargetClub = getNormalizedVereinsId(vereinsId);
      const userBelongsToClub =
        getNormalizedVereinsId(userData.tenantId || userData.vereinsId) === normalizedTargetClub ||
        (Array.isArray(userData.clubIds) && userData.clubIds.some((c: any) => getNormalizedVereinsId(String(c)) === normalizedTargetClub)) ||
        (Array.isArray(userData.clubs) && userData.clubs.some((c: any) => getNormalizedVereinsId(String(c?.vereinsId || c?.id || c)) === normalizedTargetClub));
      if (!isSuperAdminUser(authUser) && !userBelongsToClub) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Benutzer gehört nicht zu diesem Verein." });
      }
      const recipientEmail = userData.email || userHint?.email;

      if (
        !recipientEmail ||
        !recipientEmail.includes("@") ||
        userData.is_placeholder_email ||
        recipientEmail.endsWith("@internal.app") ||
        recipientEmail.startsWith("no-email.")
      ) {
        return res.status(400).json({
          success: false,
          error: "MISSING_EMAIL",
          message: `Für das Mitglied „${userData.klarname || userData.name || rawUserId}“ ist keine gültige E-Mail-Adresse hinterlegt.`,
        });
      }

      // 1. Generate cryptographically secure one-time activation token (valid 24h)
      const token = `act_${crypto.randomBytes(24).toString("hex")}`;
      const validityHours = 24;
      const expiresAt = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();
      const sentAt = new Date().toISOString();

      // 2. Build secure activation URL
      const host = req.get("host") || `localhost:${PORT}`;
      const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
      const baseUrl = req.get("origin") || `${protocol}://${host}`;
      const activationLink = `${baseUrl}/#activate?token=${token}&userId=${encodeURIComponent(userData.id || rawUserId)}&clubId=${encodeURIComponent(vereinsId)}`;

      // 3. Load active email template for USER_ACTIVATION
      const clubData = await loadClubEmailTemplatesData(vereinsId);
      const activeTemplate = getActiveTemplateForEvent("USER_ACTIVATION", clubData.templates, clubData.assignments);

      // Member display name
      const memberName =
        userData.klarname ||
        (userData.firstName && userData.lastName ? `${userData.firstName} ${userData.lastName}`.trim() : "") ||
        userData.firstName ||
        userData.name ||
        "Mitglied";

      // 4. Send email via notification engine
      const mailResult = await sendNotificationMail({
        eventKey: "USER_ACTIVATION",
        recipientEmail,
        recipientName: memberName,
        payload: {
          user_name: memberName,
          club_name: clubName || "Tennis-Club e.V.",
          activation_link: activationLink,
          link_validity_hours: String(validityHours),
        },
        customTemplate: activeTemplate,
        clubName: clubName || "Tennis-Club e.V.",
        vereinsId,
      });

      // 5. Update user record with token and timestamp
      try {
        await updateDoc(resolved.docRef, {
          activationToken: token,
          activationTokenExpiresAt: expiresAt,
          activationSentAt: sentAt,
        });
      } catch (dbErr) {
        console.warn("[send-activation] Warning updating user doc in Firestore:", dbErr);
      }

      return res.json({
        success: true,
        sentAt,
        expiresAt,
        recipientEmail,
        recipientName: memberName,
        templateName: activeTemplate.name,
        message: `Aktivierungs-Mail erfolgreich an ${recipientEmail} versendet!`,
        mailResult,
      });
    } catch (err: any) {
      console.error("Error in /api/admin/users/:id/send-activation:", err);
      return res.status(500).json({
        success: false,
        error: "SEND_ACTIVATION_FAILED",
        message: err.message || "Fehler beim Versenden der Aktivierungs-E-Mail.",
      });
    }
  });

  // 10. ADMIN: Send Password Reset Email with Token
  app.post("/api/admin/users/:id/send-password-reset", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const rawUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { vereinsId = "sv-neuhausen", clubName = "Tennis-Club e.V.", user: userHint } = req.body || {};

      if (!isClubAdminUser(authUser, vereinsId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Nur Vereins-Admins dürfen Passwort-Reset-Mails versenden." });
      }

      const resolved = await resolveUserDoc(rawUserId, userHint);
      if (!resolved || !resolved.data) {
        return res.status(404).json({
          success: false,
          error: "USER_NOT_FOUND",
          message: `Benutzer „${rawUserId}“ konnte in der Datenbank nicht gefunden werden.`,
        });
      }

      const userData = resolved.data;
      const normalizedTargetClub = getNormalizedVereinsId(vereinsId);
      const userBelongsToClub =
        getNormalizedVereinsId(userData.tenantId || userData.vereinsId) === normalizedTargetClub ||
        (Array.isArray(userData.clubIds) && userData.clubIds.some((c: any) => getNormalizedVereinsId(String(c)) === normalizedTargetClub)) ||
        (Array.isArray(userData.clubs) && userData.clubs.some((c: any) => getNormalizedVereinsId(String(c?.vereinsId || c?.id || c)) === normalizedTargetClub));
      if (!isSuperAdminUser(authUser) && !userBelongsToClub) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Benutzer gehört nicht zu diesem Verein." });
      }
      const recipientEmail = userData.email || userHint?.email;

      if (
        !recipientEmail ||
        !recipientEmail.includes("@") ||
        userData.is_placeholder_email ||
        recipientEmail.endsWith("@internal.app") ||
        recipientEmail.startsWith("no-email.")
      ) {
        return res.status(400).json({
          success: false,
          error: "MISSING_EMAIL",
          message: `Für das Mitglied „${userData.klarname || userData.name || rawUserId}“ ist keine gültige E-Mail-Adresse hinterlegt.`,
        });
      }

      // 1. Generate cryptographically secure one-time reset token (valid 1h)
      const token = `rst_${crypto.randomBytes(24).toString("hex")}`;
      const validityHours = 1;
      const expiresAt = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();
      const sentAt = new Date().toISOString();

      // 2. Build secure password reset URL
      const host = req.get("host") || `localhost:${PORT}`;
      const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
      const baseUrl = req.get("origin") || `${protocol}://${host}`;
      const passwordResetLink = `${baseUrl}/#reset-password?token=${token}&userId=${encodeURIComponent(userData.id || rawUserId)}&clubId=${encodeURIComponent(vereinsId)}`;

      // 3. Load active email template for PASSWORD_RESET
      const clubData = await loadClubEmailTemplatesData(vereinsId);
      const activeTemplate = getActiveTemplateForEvent("PASSWORD_RESET", clubData.templates, clubData.assignments);

      // Member display name
      const memberName =
        userData.klarname ||
        (userData.firstName && userData.lastName ? `${userData.firstName} ${userData.lastName}`.trim() : "") ||
        userData.firstName ||
        userData.name ||
        "Mitglied";

      // 4. Send email via notification engine
      const mailResult = await sendNotificationMail({
        eventKey: "PASSWORD_RESET",
        recipientEmail,
        recipientName: memberName,
        payload: {
          user_name: memberName,
          club_name: clubName || "Tennis-Club e.V.",
          password_reset_link: passwordResetLink,
          link_validity_hours: String(validityHours),
        },
        customTemplate: activeTemplate,
        clubName: clubName || "Tennis-Club e.V.",
        vereinsId,
      });

      // 5. Update user record with token and timestamp
      try {
        await updateDoc(resolved.docRef, {
          passwordResetToken: token,
          passwordResetTokenExpiresAt: expiresAt,
          passwordResetSentAt: sentAt,
        });
      } catch (dbErr) {
        console.warn("[send-password-reset] Warning updating user doc in Firestore:", dbErr);
      }

      return res.json({
        success: true,
        sentAt,
        expiresAt,
        recipientEmail,
        recipientName: memberName,
        templateName: activeTemplate.name,
        message: `Passwort-Reset-Mail erfolgreich an ${recipientEmail} versendet!`,
        mailResult,
      });
    } catch (err: any) {
      console.error("Error in /api/admin/users/:id/send-password-reset:", err);
      return res.status(500).json({
        success: false,
        error: "SEND_PASSWORD_RESET_FAILED",
        message: err.message || "Fehler beim Versenden der Passwort-Reset-E-Mail.",
      });
    }
  });

  // 11. ADMIN: Bulk Send Activation Emails
  app.post("/api/admin/users/bulk-send-activation", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { userIds, users: usersPayload, vereinsId = "sv-neuhausen", clubName = "Tennis-Club e.V." } = req.body || {};

      if (!isClubAdminUser(authUser, vereinsId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Nur Vereins-Admins dürfen Massenaktivierungen senden." });
      }

      if (!Array.isArray(userIds) || userIds.length === 0) {
        return res.status(400).json({
          success: false,
          error: "MISSING_USER_IDS",
          message: "Keine Benutzer-IDs übergeben.",
        });
      }

      const host = req.get("host") || `localhost:${PORT}`;
      const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
      const baseUrl = req.get("origin") || `${protocol}://${host}`;

      const clubData = await loadClubEmailTemplatesData(vereinsId);
      const activeTemplate = getActiveTemplateForEvent("USER_ACTIVATION", clubData.templates, clubData.assignments);

      let sentCount = 0;
      let failedCount = 0;
      const skippedUsers: { id: string; name?: string; reason: string }[] = [];
      const updatedTimestamps: Record<string, string> = {};

      for (const uid of userIds) {
        const userHint = usersPayload && usersPayload[uid] ? usersPayload[uid] : null;
        const resolved = await resolveUserDoc(uid, userHint);

        if (!resolved || !resolved.data) {
          skippedUsers.push({ id: uid, reason: "Benutzer nicht gefunden" });
          failedCount++;
          continue;
        }

        const u = resolved.data;
        const normalizedTargetClub = getNormalizedVereinsId(vereinsId);
        const targetBelongs =
          getNormalizedVereinsId(u.tenantId || u.vereinsId) === normalizedTargetClub ||
          (Array.isArray(u.clubIds) && u.clubIds.some((c: any) => getNormalizedVereinsId(String(c)) === normalizedTargetClub)) ||
          (Array.isArray(u.clubs) && u.clubs.some((c: any) => getNormalizedVereinsId(String(c?.vereinsId || c?.id || c)) === normalizedTargetClub));
        if (!isSuperAdminUser(authUser) && !targetBelongs) {
          skippedUsers.push({ id: uid, name: u.klarname || u.name, reason: "Gehört nicht zu diesem Verein" });
          failedCount++;
          continue;
        }

        const email = u.email;

        if (!email || !email.includes("@") || u.is_placeholder_email || email.endsWith("@internal.app") || email.startsWith("no-email.")) {
          skippedUsers.push({ id: uid, name: u.klarname || u.name, reason: "Keine gültige E-Mail hinterlegt" });
          failedCount++;
          continue;
        }

        const token = `act_${crypto.randomBytes(24).toString("hex")}`;
        const validityHours = 24;
        const expiresAt = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();
        const sentAt = new Date().toISOString();
        const activationLink = `${baseUrl}/#activate?token=${token}&userId=${encodeURIComponent(u.id || uid)}&clubId=${encodeURIComponent(vereinsId)}`;

        const memberName =
          u.klarname ||
          (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}`.trim() : "") ||
          u.name ||
          "Mitglied";

        try {
          await sendNotificationMail({
            eventKey: "USER_ACTIVATION",
            recipientEmail: email,
            recipientName: memberName,
            payload: {
              user_name: memberName,
              club_name: clubName || "Tennis-Club e.V.",
              activation_link: activationLink,
              link_validity_hours: String(validityHours),
            },
            customTemplate: activeTemplate,
            clubName: clubName || "Tennis-Club e.V.",
            vereinsId,
          });

          await updateDoc(resolved.docRef, {
            activationToken: token,
            activationTokenExpiresAt: expiresAt,
            activationSentAt: sentAt,
          });

          updatedTimestamps[uid] = sentAt;
          sentCount++;
        } catch (subErr: any) {
          console.error(`Bulk send activation failed for user ${uid}:`, subErr);
          skippedUsers.push({ id: uid, name: memberName, reason: subErr.message || "Versandfehler" });
          failedCount++;
        }
      }

      return res.json({
        success: true,
        sentCount,
        failedCount,
        skippedUsers,
        updatedTimestamps,
        message: `Aktivierungs-Mails an ${sentCount} Mitglied(er) erfolgreich versendet.${failedCount > 0 ? ` (${failedCount} übersprungen)` : ""}`,
      });
    } catch (err: any) {
      console.error("Error in /api/admin/users/bulk-send-activation:", err);
      return res.status(500).json({
        success: false,
        error: "BULK_ACTIVATION_FAILED",
        message: err.message || "Fehler bei der Massenaktivierung.",
      });
    }
  });

  // 12. AUTH: Verify Token (Activation or Reset)
  app.get("/api/auth/verify-token", async (req: express.Request, res: express.Response) => {
    try {
      const { token, userId } = req.query as { token?: string; userId?: string };
      if (!token || !userId) {
        return res.status(400).json({ valid: false, error: "MISSING_PARAMS", message: "Token und Benutzer-ID erforderlich." });
      }

      const resolved = await resolveUserDoc(userId);
      if (!resolved || !resolved.data) {
        return res.status(404).json({ valid: false, error: "USER_NOT_FOUND", message: "Benutzerkonto nicht gefunden." });
      }

      const u = resolved.data;
      const isActivation = token.startsWith("act_");
      const isReset = token.startsWith("rst_");

      let storedToken = "";
      let expiresAt = "";

      if (isActivation) {
        storedToken = u.activationToken || "";
        expiresAt = u.activationTokenExpiresAt || "";
      } else if (isReset) {
        storedToken = u.passwordResetToken || "";
        expiresAt = u.passwordResetTokenExpiresAt || "";
      } else {
        storedToken = u.activationToken === token ? u.activationToken : (u.passwordResetToken || "");
        expiresAt = u.activationToken === token ? (u.activationTokenExpiresAt || "") : (u.passwordResetTokenExpiresAt || "");
      }

      if (!storedToken || storedToken !== token) {
        return res.status(400).json({
          valid: false,
          error: "INVALID_TOKEN",
          message: "Dieser Sicherheits-Link ist ungültig oder wurde bereits verwendet.",
        });
      }

      if (expiresAt && new Date(expiresAt).getTime() < Date.now()) {
        return res.status(400).json({
          valid: false,
          error: "TOKEN_EXPIRED",
          message: "Dieser Sicherheits-Link ist abgelaufen. Bitte fordere einen neuen Link an.",
        });
      }

      return res.json({
        valid: true,
        type: isActivation ? "activation" : "reset",
        user: {
          id: u.id,
          name: u.name,
          klarname: u.klarname || `${u.firstName || ""} ${u.lastName || ""}`.trim(),
          email: u.email,
        },
      });
    } catch (err: any) {
      console.error("Error in /api/auth/verify-token:", err);
      return res.status(500).json({ valid: false, error: "VERIFY_FAILED", message: err.message });
    }
  });

  // 13. AUTH: Setup / Reset Password with Token
  app.post("/api/auth/setup-password", async (req: express.Request, res: express.Response) => {
    try {
      const { token, userId, newPassword } = req.body || {};
      if (!token || !userId || !newPassword) {
        return res.status(400).json({
          success: false,
          error: "MISSING_DATA",
          message: "Token, Benutzer-ID und neues Passwort erforderlich.",
        });
      }

      if (typeof newPassword !== "string" || newPassword.length < 6) {
        return res.status(400).json({
          success: false,
          error: "PASSWORD_TOO_SHORT",
          message: "Das Passwort muss mindestens 6 Zeichen lang sein.",
        });
      }

      const resolved = await resolveUserDoc(userId);
      if (!resolved || !resolved.data) {
        return res.status(404).json({
          success: false,
          error: "USER_NOT_FOUND",
          message: "Benutzerkonto nicht gefunden.",
        });
      }

      const u = resolved.data;
      const isActivation = token.startsWith("act_") || u.activationToken === token;
      const storedToken = isActivation ? u.activationToken : u.passwordResetToken;
      const expiresAt = isActivation ? u.activationTokenExpiresAt : u.passwordResetTokenExpiresAt;

      if (!storedToken || storedToken !== token) {
        return res.status(400).json({
          success: false,
          error: "INVALID_TOKEN",
          message: "Dieser Sicherheits-Link ist ungültig oder wurde bereits verwendet.",
        });
      }

      if (expiresAt && new Date(expiresAt).getTime() < Date.now()) {
        return res.status(400).json({
          success: false,
          error: "TOKEN_EXPIRED",
          message: "Dieser Sicherheits-Link ist abgelaufen. Bitte fordere einen neuen Link an.",
        });
      }

      // Update password hash, remove legacy plaintext fields, clear used token, mark active
      const now = new Date().toISOString();
      const updateData: Record<string, any> = {
        passwordHash: hashPasswordScrypt(newPassword),
        password: deleteField(),
        passwort: deleteField(),
        mustChangePassword: false,
        lastLogin: now,
        lastLoginAt: now,
        status: "active",
      };

      if (isActivation) {
        updateData.activationToken = null;
        updateData.activationTokenExpiresAt = null;
        updateData.activatedAt = now;
      } else {
        updateData.passwordResetToken = null;
        updateData.passwordResetTokenExpiresAt = null;
        updateData.passwordResetAt = now;
      }

      await updateDoc(resolved.docRef, updateData);

      return res.json({
        success: true,
        message: isActivation
          ? "Konto erfolgreich aktiviert und persönliches Passwort gespeichert!"
          : "Passwort erfolgreich zurückgesetzt!",
        username: u.name,
      });
    } catch (err: any) {
      console.error("Error in /api/auth/setup-password:", err);
      return res.status(500).json({
        success: false,
        error: "SETUP_PASSWORD_FAILED",
        message: err.message || "Fehler beim Speichern des neuen Passworts.",
      });
    }
  });

  // 13b. AUTH: Hash password for authenticated clients before Firestore writes
  app.post("/api/auth/hash-password", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { password } = req.body || {};
      if (typeof password !== "string" || password.length < 4 || password.length > 256) {
        return res.status(400).json({
          success: false,
          error: "INVALID_PASSWORD",
          message: "Das Passwort muss zwischen 4 und 256 Zeichen lang sein.",
        });
      }
      return res.json({
        success: true,
        passwordHash: hashPasswordScrypt(password),
      });
    } catch (err: any) {
      console.error("Error in /api/auth/hash-password:", err);
      return res.status(500).json({
        success: false,
        error: "HASH_FAILED",
        message: "Passwort konnte nicht verarbeitet werden.",
      });
    }
  });

  // 13c. AUTH: Resolve username/email -> Firebase Auth email on backend (avoids public /users reads)
  app.post("/api/auth/login-resolve", async (req: express.Request, res: express.Response) => {
    try {
      const clientIp = req.ip || req.socket?.remoteAddress || "unknown";
      const { username, password, vereinsId, forceAuthCheck } = req.body || {};
      const rawInput = typeof username === "string" ? username.trim() : "";
      const enteredPass = typeof password === "string" ? password.trim() : "";
      const normalizedVereinsId = getNormalizedVereinsId(vereinsId || "sv-neuhausen");
      const normalizedUsername = rawInput.toLowerCase().replace(/\s/g, "");

      const isSuperadmin =
        normalizedUsername === "superadmin" || normalizedUsername === "superadmin@system.local";
      if (!checkAuthRateLimit(`login:${clientIp}:${normalizedUsername}`, isSuperadmin ? 10 : 25)) {
        return res.status(429).json({
          ok: false,
          error: "RATE_LIMITED",
          message: "Zu viele Anmeldeversuche. Bitte warte einen Moment.",
        });
      }

      if (!rawInput || !enteredPass) {
        return res.status(401).json({
          ok: false,
          error: "INVALID_CREDENTIALS",
          message: "Benutzername oder Passwort falsch.",
        });
      }

      const isServerAuthed = await ensureServerAuthenticated();
      if (!isServerAuthed) {
        return res.status(503).json({
          ok: false,
          error: "SERVER_AUTH_NOT_CONFIGURED",
          message: "Server-Authentifizierung ist noch nicht konfiguriert.",
        });
      }

      const logAuthConflict = async (params: {
        conflictType:
          | "duplicate_docs"
          | "auth_email_mismatch"
          | "legacy_migration_blocked"
          | "orphaned_auth_suspect"
          | "username_registry_mismatch";
        usernameKey: string;
        docIds: string[];
        primaryDocId: string | null;
        message: string;
      }) => {
        try {
          const safeU = (params.usernameKey || "unknown").replace(/[^a-z0-9._\-]/g, "_");
          const conflictId = `${params.conflictType}_${safeU}`.slice(0, 140);
          const conflictRef = doc(db, "system_auth_conflicts", conflictId);
          const existingSnap = await getDoc(conflictRef).catch(() => null);
          const nowIso = new Date().toISOString();
          const prevCount = existingSnap && existingSnap.exists() ? Number(existingSnap.data()?.occurrences || 0) : 0;
          const firstSeenAt =
            existingSnap && existingSnap.exists() && existingSnap.data()?.firstSeenAt
              ? String(existingSnap.data()?.firstSeenAt)
              : nowIso;
          await setDoc(
            conflictRef,
            {
              id: conflictId,
              username: params.usernameKey || "unknown",
              conflictType: params.conflictType,
              docIds: Array.from(new Set(params.docIds.filter(Boolean))).slice(0, 50),
              primaryDocId: params.primaryDocId || null,
              tenantId: normalizedVereinsId || null,
              message: params.message.slice(0, 480),
              status: "open",
              occurrences: prevCount + 1,
              firstSeenAt,
              lastSeenAt: nowIso,
              resolvedAt: null,
            },
            { merge: true }
          );
        } catch (logErr) {
          console.warn("[login-resolve] Conflict log write skipped:", logErr);
        }
      };

      const isLegacyId = (id: string) => id.includes("_") || id.startsWith("temp_") || id === "superadmin";
      const hasTimestampEmail = (val: unknown) => typeof val === "string" && /\.\d{10,}@/.test(val.toLowerCase());

      const pickPreferredDoc = (docs: any[]) => {
        const sorted = [...docs].sort((a, b) => {
          const ua = a.data() || {};
          const ub = b.data() || {};
          const score = (dId: string, u: any) => {
            let s = 0;
            if (!isLegacyId(dId)) s += 40;
            if (!hasTimestampEmail(u.authEmail)) s += 25;
            if (!u.isSuspended) s += 15;
            const tId = getNormalizedVereinsId(u.tenantId || u.vereinsId || "");
            if (tId === normalizedVereinsId) s += 10;
            const clubIds = (u.clubs || []).map((c: any) =>
              getNormalizedVereinsId(c?.vereinsId || c?.id || "")
            );
            if (clubIds.includes(normalizedVereinsId)) s += 8;
            return s;
          };
          const diff = score(b.id, ub) - score(a.id, ua);
          if (diff !== 0) return diff;
          return String(ub.updatedAt || ub.createdAt || "").localeCompare(
            String(ua.updatedAt || ua.createdAt || "")
          );
        });
        return sorted[0];
      };

      // 0. Check global /usernames registry first for canonical 1:1 resolution
      let matchedDoc: any = null;
      let registryUserId: string | null = null;
      try {
        const regSnap = await getDoc(doc(db, "usernames", normalizedUsername));
        if (regSnap.exists()) {
          registryUserId = regSnap.data()?.userId ? String(regSnap.data()?.userId) : null;
          if (registryUserId) {
            const regUserSnap = await getDoc(doc(db, "users", registryUserId));
            if (regUserSnap.exists()) {
              matchedDoc = regUserSnap;
            } else {
              await logAuthConflict({
                conflictType: "username_registry_mismatch",
                usernameKey: normalizedUsername,
                docIds: [registryUserId],
                primaryDocId: null,
                message: `Namensregister verweist auf fehlendes Benutzerdokument (${registryUserId}).`,
              });
            }
          }
        }
      } catch {
        // Fallback to direct query below
      }

      // Fast path: when /usernames resolved a valid active user document, skip the full
      // collection cross-check queries to cut login latency and read quota. Duplicate docs
      // remain covered by the Super-Admin Rohdaten-Scanner.
      let candidateDocs: any[] = [];
      if (!matchedDoc) {
        const qUsername = query(collection(db, "users"), where("username", "==", normalizedUsername));
        const snapUsername = await getDocs(qUsername);
        candidateDocs = [...snapUsername.docs];

        if (candidateDocs.length === 0) {
          const qName = query(collection(db, "users"), where("name", "==", normalizedUsername));
          const snapName = await getDocs(qName);
          candidateDocs = [...snapName.docs];
        }

        if (candidateDocs.length === 0) {
          const qEmail = query(collection(db, "users"), where("email", "==", rawInput.toLowerCase()));
          const snapEmail = await getDocs(qEmail);
          candidateDocs = [...snapEmail.docs];
        }

        if (candidateDocs.length > 0) {
          matchedDoc = pickPreferredDoc(candidateDocs);
        }

        if (candidateDocs.length > 1) {
          void logAuthConflict({
            conflictType: "duplicate_docs",
            usernameKey: normalizedUsername,
            docIds: candidateDocs.map((d) => d.id),
            primaryDocId: matchedDoc?.id || null,
            message: `Beim Login wurden ${candidateDocs.length} Dokumente für denselben Benutzernamen gefunden.`,
          });
        }
      }

      if (!matchedDoc && isSuperadmin) {
        const directDoc = await getDoc(doc(db, "users", "superadmin"));
        if (directDoc.exists()) {
          matchedDoc = directDoc;
        }
      }

      if (!matchedDoc && !isSuperadmin) {
        return res.status(401).json({
          ok: false,
          error: "INVALID_CREDENTIALS",
          message: "Benutzername oder Passwort falsch.",
        });
      }

      const userData = matchedDoc ? (matchedDoc.data() as Record<string, any>) : null;
      const docId = matchedDoc ? matchedDoc.id : null;

      if (userData?.isSuspended) {
        return res.status(403).json({
          ok: false,
          error: "ACCOUNT_SUSPENDED",
          message: "Dein Konto wurde gesperrt. Bitte kontaktiere den Administrator.",
        });
      }

      const pwd = enteredPass.length < 6 ? `${enteredPass}-tennis` : enteredPass;
      const userTenantId = getNormalizedVereinsId(
        userData?.tenantId || userData?.vereinsId || normalizedVereinsId
      );
      const userTenantSysEmail = isSuperadmin
        ? "superadmin@system.local"
        : `${normalizedUsername}@${userTenantId}.system.local`;
      const defaultSysEmail = isSuperadmin
        ? "superadmin@system.local"
        : `${normalizedUsername}@${normalizedVereinsId}.system.local`;

      const rawEnvSuperEmail = isSuperadmin
        ? process.env.SERVER_SUPERADMIN_EMAIL?.trim().toLowerCase() || null
        : null;
      const envSuperEmail =
        rawEnvSuperEmail && SUPERADMIN_EMAILS.has(rawEnvSuperEmail) ? rawEnvSuperEmail : null;

      const isPlaceholderEmail = (e: string) =>
        e.startsWith("no-email.") && e.endsWith("@internal.app");
      const authEmailsToTry = Array.from(
        new Set(
          [userData?.authEmail, userData?.email, envSuperEmail, userTenantSysEmail, defaultSysEmail]
            .filter(Boolean)
            .map((e) => String(e).trim().toLowerCase())
            .filter((e) => !isPlaceholderEmail(e))
        )
      );

      const apiKey = (activeFirebaseConfig as any)?.apiKey;
      const lookupHeaders: Record<string, string> = { "Content-Type": "application/json" };
      const originHeader = req.headers.origin || req.headers.referer;
      if (typeof originHeader === "string" && originHeader) {
        lookupHeaders["Referer"] = originHeader;
      }

      // 1. Verify against existing Firebase Auth accounts without touching the server's SDK session.
      // Also run for temp/legacy IDs (e.g. username_club) so an already-existing Auth account with
      // the same password is automatically adopted instead of failing with EMAIL_EXISTS.
      // Check whether the authenticated user actually belongs to the requested tenant
      // (as member/player, club admin, or super-admin). Only ever called AFTER credentials
      // are verified so callers cannot probe which clubs a username belongs to.
      const hasTenantMembership = async (
        uData: Record<string, any> | null,
        ...candidateDocIds: Array<string | null | undefined>
      ): Promise<boolean> => {
        if (isSuperadmin) return true;
        if (!uData) return false;
        if (isUserAuthorizedForTenant(uData, normalizedVereinsId)) return true;

        // If the document has an explicit `clubs` array and did not match above,
        // do not fall back to potentially orphaned subcollection docs.
        if (Array.isArray(uData.clubs)) {
          return false;
        }

        const canonClub = getCanonicalClubId(normalizedVereinsId) || normalizedVereinsId;
        const clubIdsToCheck = Array.from(new Set([normalizedVereinsId, canonClub].filter(Boolean)));
        const idsToCheck = Array.from(
          new Set(candidateDocIds.filter((id): id is string => Boolean(id && String(id).trim())))
        );

        for (const cId of clubIdsToCheck) {
          for (const memberId of idsToCheck) {
            try {
              const memSnap = await getDoc(doc(db, "vereine", cId, "mitglieder", memberId));
              if (
                memSnap.exists() &&
                memSnap.data()?.geloescht !== true &&
                memSnap.data()?.deleted !== true
              ) {
                return true;
              }
            } catch {
              // ignore lookup failure
            }
          }
        }
        return false;
      };

      const isTempId = !docId || isLegacyId(docId);

      // Fast path: verify local scrypt passwordHash + tenant membership BEFORE calling
      // Google Identity Toolkit REST API, eliminating the duplicate password round-trip.
      // Client still performs the authoritative Firebase Auth signInWithEmailAndPassword
      // (and retries once with forceAuthCheck=true if Firebase Auth password drifted).
      const storedAuthEmail =
        typeof userData?.authEmail === "string" ? userData.authEmail.trim().toLowerCase() : "";
      const hasScryptHash =
        typeof userData?.passwordHash === "string" && userData.passwordHash.startsWith("scrypt$");

      if (
        !forceAuthCheck &&
        !isTempId &&
        docId &&
        userData &&
        storedAuthEmail &&
        hasScryptHash &&
        verifyScryptHash(enteredPass, userData.passwordHash)
      ) {
        if (!isSuperadmin) {
          const allowedInTenant = await hasTenantMembership(userData, docId);
          if (!allowedInTenant) {
            return res.status(403).json({
              ok: false,
              error: "TENANT_ACCESS_DENIED",
              message: TENANT_ACCESS_DENIED_MESSAGE,
            });
          }
        }
        return res.json({
          ok: true,
          authEmail: storedAuthEmail,
          uid: docId,
          usedFastPath: true,
        });
      }

      let matchedAuthEmail: string | null = null;
      let matchedAuthUid: string | null = null;
      let hitFirebaseRateLimit = false;

      if (apiKey && apiKey !== "missing-api-key") {
        for (const candidateEmail of authEmailsToTry) {
          for (const candidatePwd of Array.from(new Set([pwd, enteredPass]))) {
            try {
              const signInRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
                {
                  method: "POST",
                  headers: lookupHeaders,
                  body: JSON.stringify({
                    email: candidateEmail,
                    password: candidatePwd,
                    returnSecureToken: false,
                  }),
                }
              );
              if (signInRes.ok) {
                const signInJson: any = await signInRes.json().catch(() => ({}));
                matchedAuthEmail = candidateEmail;
                matchedAuthUid = signInJson?.localId ? String(signInJson.localId) : null;
                break;
              } else {
                const errJson: any = await signInRes.json().catch(() => ({}));
                const errMsg = String(errJson?.error?.message || "");
                if (errMsg.includes("TOO_MANY_ATTEMPTS_TRY_LATER")) {
                  hitFirebaseRateLimit = true;
                  break;
                }
              }
            } catch {
              // continue trying next candidate
            }
          }
          if (matchedAuthEmail || hitFirebaseRateLimit) break;
        }
      }

      if (hitFirebaseRateLimit && !matchedAuthEmail) {
        return res.status(429).json({
          ok: false,
          error: "RATE_LIMITED",
          message:
            "Zu viele Anmeldeversuche. Firebase hat dieses Konto kurzzeitig pausiert – bitte warte einige Minuten und versuche es erneut.",
        });
      }

      if (matchedAuthEmail) {
        if (!isSuperadmin) {
          const allowedInTenant = await hasTenantMembership(userData, matchedAuthUid, docId);
          if (!allowedInTenant) {
            return res.status(403).json({
              ok: false,
              error: "TENANT_ACCESS_DENIED",
              message: TENANT_ACCESS_DENIED_MESSAGE,
            });
          }
        }
        if (docId && userData) {
          if (isTempId && matchedAuthUid && matchedAuthUid !== docId) {
            // Seamlessly migrate legacy/temp doc (username_club) onto the matching Firebase Auth UID
            const migratedDoc: Record<string, any> = {
              ...userData,
              id: matchedAuthUid,
              email: userData.email || "",
              authEmail: matchedAuthEmail,
              passwordHash: userData.passwordHash || hashPasswordScrypt(enteredPass),
              updatedAt: new Date().toISOString(),
            };
            delete migratedDoc.password;
            delete migratedDoc.passwort;

            await setDoc(
              doc(db, "users", matchedAuthUid),
              {
                ...migratedDoc,
                password: deleteField(),
                passwort: deleteField(),
              },
              { merge: true }
            ).catch(() => {});

            await setDoc(doc(db, "usernames", normalizedUsername), {
              username: normalizedUsername,
              userId: matchedAuthUid,
              tenantId: userTenantId,
              status: "active",
              updatedAt: new Date().toISOString(),
            }).catch(() => {});

            await deleteDoc(doc(db, "users", docId)).catch(() => {});
            return res.json({ ok: true, authEmail: matchedAuthEmail, uid: matchedAuthUid });
          }

          if (matchedAuthUid && matchedAuthUid !== docId && !isTempId) {
            await logAuthConflict({
              conflictType: "auth_email_mismatch",
              usernameKey: normalizedUsername,
              docIds: [docId, matchedAuthUid],
              primaryDocId: matchedAuthUid,
              message: `Auth-UID (${matchedAuthUid}) weicht vom Benutzerdokument (${docId}) ab.`,
            });
          }
          // Silently remove any leftover legacy plaintext password field and keep scrypt hash fresh
          // (non-blocking so the login response returns immediately).
          const needsHashRefresh =
            !userData.passwordHash ||
            (hasScryptHash && !verifyScryptHash(enteredPass, userData.passwordHash));
          if (userData.password || userData.passwort || needsHashRefresh || storedAuthEmail !== matchedAuthEmail) {
            void updateDoc(doc(db, "users", docId), {
              passwordHash: needsHashRefresh ? hashPasswordScrypt(enteredPass) : userData.passwordHash,
              password: deleteField(),
              passwort: deleteField(),
              authEmail: matchedAuthEmail,
            }).catch(() => {});
          }
        } else if (isSuperadmin && matchedAuthUid) {
          const nowIso = new Date().toISOString();
          await setDoc(
            doc(db, "users", matchedAuthUid),
            {
              id: matchedAuthUid,
              username: "superadmin",
              name: "Superadmin",
              firstName: "Super",
              lastName: "Admin",
              email: matchedAuthEmail,
              authEmail: matchedAuthEmail,
              role: "super-admin",
              hauptAdmin: true,
              isSuspended: false,
              status: "active",
              passwordHash: hashPasswordScrypt(enteredPass),
              createdAt: nowIso,
            },
            { merge: true }
          ).catch(() => {});
        }
        return res.json({ ok: true, authEmail: matchedAuthEmail, uid: matchedAuthUid || docId });
      }

      if (!userData || !docId) {
        return res.status(401).json({
          ok: false,
          error: "INVALID_CREDENTIALS",
          message: "Benutzername oder Passwort falsch.",
        });
      }

      // 2. Verify against scrypt passwordHash or legacy plaintext password for one-time migration
      const hashMatches =
        typeof userData.passwordHash === "string" &&
        userData.passwordHash.startsWith("scrypt$") &&
        verifyScryptHash(enteredPass, userData.passwordHash);

      const storedPlain = String(userData.password || userData.passwort || "").trim();
      const plainMatches =
        storedPlain !== "" &&
        (timingSafeEqualString(enteredPass, storedPlain) ||
          timingSafeEqualString(pwd, storedPlain) ||
          timingSafeEqualString(`${enteredPass}-tennis`, storedPlain));

      if (!hashMatches && !plainMatches) {
        return res.status(401).json({
          ok: false,
          error: "INVALID_CREDENTIALS",
          message: "Benutzername oder Passwort falsch.",
        });
      }

      if (!isSuperadmin) {
        const allowedInTenant = await hasTenantMembership(userData, docId);
        if (!allowedInTenant) {
          return res.status(403).json({
            ok: false,
            error: "TENANT_ACCESS_DENIED",
            message: TENANT_ACCESS_DENIED_MESSAGE,
          });
        }
      }

      if (!apiKey || apiKey === "missing-api-key") {
        return res.status(503).json({
          ok: false,
          error: "SERVER_AUTH_NOT_CONFIGURED",
          message: "Firebase API Key fehlt.",
        });
      }

      // Never generate timestamped alias emails (username.<Date.now()>@system.local).
      // Migrate strictly against the single canonical auth email belonging to the user's home tenant.
      const canonicalSignUpEmail = String(userData.authEmail || userTenantSysEmail).trim().toLowerCase();
      let createdUid: string | null = null;
      let createdEmail: string | null = null;
      let emailAlreadyExists = false;

      try {
        const signUpRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: lookupHeaders,
            body: JSON.stringify({
              email: canonicalSignUpEmail,
              password: pwd,
              returnSecureToken: false,
            }),
          }
        );
        if (signUpRes.ok) {
          const signUpJson: any = await signUpRes.json().catch(() => ({}));
          if (signUpJson?.localId) {
            createdUid = String(signUpJson.localId);
            createdEmail = canonicalSignUpEmail;
          }
        } else {
          const errJson: any = await signUpRes.json().catch(() => ({}));
          const errMsg = String(errJson?.error?.message || "");
          if (errMsg.includes("EMAIL_EXISTS")) {
            emailAlreadyExists = true;
          } else if (errMsg.includes("TOO_MANY_ATTEMPTS_TRY_LATER")) {
            return res.status(429).json({
              ok: false,
              error: "RATE_LIMITED",
              message:
                "Zu viele Anmeldeversuche. Firebase hat dieses Konto kurzzeitig pausiert – bitte warte einige Minuten.",
            });
          }
        }
      } catch {
        // handled below
      }

      if (!createdUid || !createdEmail) {
        if (emailAlreadyExists) {
          await logAuthConflict({
            conflictType: "orphaned_auth_suspect",
            usernameKey: normalizedUsername,
            docIds: [docId],
            primaryDocId: docId,
            message: `Firebase Auth enthält bereits ein Konto für "${canonicalSignUpEmail}", aber das Passwort stimmt nicht überein oder ein Alt-Konto blockiert die Übernahme. Kein Zweitkonto erstellt.`,
          });
          return res.status(409).json({
            ok: false,
            error: "ACCOUNT_CONFLICT",
            message: `In Firebase Authentication existiert bereits der Eintrag "${canonicalSignUpEmail}" mit anderem Passwort. Bitte entferne diesen Alt-Eintrag einmalig in der Firebase Console unter Authentication → Users (oder setze dort dasselbe Passwort). Es wurde bewusst kein Zweitkonto angelegt.`,
          });
        }
        return res.status(401).json({
          ok: false,
          error: "INVALID_CREDENTIALS",
          message: "Benutzername oder Passwort falsch.",
        });
      }

      const migratedDoc: Record<string, any> = {
        ...userData,
        id: createdUid,
        email: userData.email || "",
        authEmail: createdEmail,
        passwordHash: userData.passwordHash || hashPasswordScrypt(enteredPass),
        updatedAt: new Date().toISOString(),
      };
      delete migratedDoc.password;
      delete migratedDoc.passwort;

      await setDoc(
        doc(db, "users", createdUid),
        {
          ...migratedDoc,
          password: deleteField(),
          passwort: deleteField(),
        },
        { merge: true }
      );

      // Update global username registry to point canonically to the new UID
      await setDoc(doc(db, "usernames", normalizedUsername), {
        username: normalizedUsername,
        userId: createdUid,
        tenantId: getNormalizedVereinsId(userData.tenantId || userData.vereinsId || normalizedVereinsId),
        status: "active",
        updatedAt: new Date().toISOString(),
      }).catch(() => {});

      if (docId !== createdUid) {
        await deleteDoc(doc(db, "users", docId)).catch(() => {});
      }

      return res.json({ ok: true, authEmail: createdEmail, uid: createdUid });
    } catch (err: any) {
      console.error("Error in /api/auth/login-resolve:", err);
      return res.status(500).json({
        ok: false,
        error: "LOGIN_RESOLVE_FAILED",
        message: "Anmeldung fehlgeschlagen.",
      });
    }
  });

  // 14. ARBEITSEINSAETZE: Update Participation (Join/Leave shift)
  app.post("/api/arbeitseinsaetze/participation", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { vereinsId, entryId, coWorkers, auditLog } = req.body || {};
      if (!entryId) {
        return res.status(400).json({ success: false, error: "MISSING_ENTRY_ID" });
      }
      const normalizedId = getNormalizedVereinsId(vereinsId);
      if (!isClubMemberUser(authUser, normalizedId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      await ensureServerAuthenticated();
      const docRef = doc(db, "vereine", normalizedId, "arbeitseinsaetze", entryId);
      await setDoc(docRef, {
        coWorkers: deepCleanUndefined(coWorkers) || [],
        auditLog: deepCleanUndefined(auditLog) || []
      }, { merge: true });
      return res.json({ success: true });
    } catch (err: any) {
      console.error("Error updating arbeitseinsatz participation via backend:", err);
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // 15. ARBEITSEINSAETZE: Save / Edit Einsatz
  app.post("/api/arbeitseinsaetze/save", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { vereinsId, entry } = req.body || {};
      if (!entry || !entry.id) {
        return res.status(400).json({ success: false, error: "MISSING_ENTRY" });
      }
      const normalizedId = getNormalizedVereinsId(vereinsId);
      if (!isClubMemberUser(authUser, normalizedId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      await ensureServerAuthenticated();
      const docRef = doc(db, "vereine", normalizedId, "arbeitseinsaetze", entry.id);
      const cleanEntry = deepCleanUndefined(entry);
      await setDoc(docRef, cleanEntry, { merge: true });
      return res.json({ success: true });
    } catch (err: any) {
      console.error("Error saving arbeitseinsatz via backend:", err);
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // 16. ARBEITSEINSAETZE: Delete Einsatz
  app.post("/api/arbeitseinsaetze/delete", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { vereinsId, entryId } = req.body || {};
      if (!entryId) {
        return res.status(400).json({ success: false, error: "MISSING_ENTRY_ID" });
      }
      const normalizedId = getNormalizedVereinsId(vereinsId);
      if (!isClubMemberUser(authUser, normalizedId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }
      await ensureServerAuthenticated();
      const docRef = doc(db, "vereine", normalizedId, "arbeitseinsaetze", entryId);
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        const existingEntry = existingSnap.data();
        const isOwner = existingEntry?.userId === authUser.uid || existingEntry?.createdBy === authUser.userData?.username;
        if (!isOwner && !isClubAdminUser(authUser, normalizedId)) {
          return res.status(403).json({ success: false, error: "FORBIDDEN" });
        }
      }
      await deleteDoc(docRef);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("Error deleting arbeitseinsatz via backend:", err);
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // 17. ADMIN: Delete or detach user
  app.post("/api/admin/delete-user", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      const { vereinsId, username, userId } = req.body || {};
      const normalizedId = getNormalizedVereinsId(vereinsId || "sv-neuhausen");
      const normalizedUsername = (username || "").toLowerCase().replace(/\s/g, "");

      if (!isClubAdminUser(authUser, normalizedId)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Nur Vereins-Admins dürfen Mitglieder entfernen." });
      }

      await ensureServerAuthenticated();

      let targetDocRef: any = null;
      let targetUser: any = null;

      // 1. Resolve by direct userId if provided
      if (userId) {
        const uRef = doc(db, "users", userId);
        const uSnap = await getDoc(uRef);
        if (uSnap.exists()) {
          targetDocRef = uRef;
          targetUser = { id: uSnap.id, ...uSnap.data() };
        }
      }

      // 2. Fallback: Query by username and match tenantId / clubs
      if (!targetDocRef && normalizedUsername) {
        const q = query(collection(db, "users"), where("username", "==", normalizedUsername));
        const snap = await getDocs(q);
        if (!snap.empty) {
          const matched = snap.docs.find((d) => {
            const data = d.data();
            return (
              data.tenantId === normalizedId ||
              (data.clubIds && data.clubIds.includes(normalizedId)) ||
              (data.clubs && data.clubs.some((c: any) => (c.vereinsId || c.id) === normalizedId))
            );
          }) || snap.docs[0];
          targetDocRef = doc(db, "users", matched.id);
          targetUser = { id: matched.id, ...matched.data() };
        }
      }

      // 3. Fallback: Check if username is doc ID directly
      if (!targetDocRef && normalizedUsername) {
        const uRef = doc(db, "users", normalizedUsername);
        const uSnap = await getDoc(uRef);
        if (uSnap.exists()) {
          targetDocRef = uRef;
          targetUser = { id: uSnap.id, ...uSnap.data() };
        }
      }

      if (!targetDocRef || !targetUser) {
        return res.json({ success: true, message: "Benutzer existiert nicht mehr." });
      }

      // Cross-tenant safeguard: club admin may only delete/detach members of their own club
      const targetInClub =
        getNormalizedVereinsId(targetUser.tenantId || targetUser.vereinsId) === normalizedId ||
        (Array.isArray(targetUser.clubIds) && targetUser.clubIds.some((c: any) => getNormalizedVereinsId(String(c)) === normalizedId)) ||
        (Array.isArray(targetUser.clubs) && targetUser.clubs.some((c: any) => getNormalizedVereinsId(String(c?.vereinsId || c?.id || c)) === normalizedId));
      if (!isSuperAdminUser(authUser) && !targetInClub) {
        return res.status(403).json({ success: false, error: "FORBIDDEN", message: "Zielbenutzer gehört nicht zu diesem Verein." });
      }

      // Safeguard: Do not allow deleting hauptAdmin
      if (targetUser.hauptAdmin === true) {
        return res.status(403).json({
          success: false,
          error: "Der Haupt-Administrator des Vereins kann nicht gelöscht werden.",
        });
      }

      const targetCanon = getCanonicalClubId(normalizedId) || normalizedId;
      const matchesRemovedClub = (raw: any) => {
        const rawId = typeof raw === "string" ? raw : (raw?.vereinsId || raw?.id || "");
        const canon = getCanonicalClubId(rawId) || String(rawId).toLowerCase().replace(/\s/g, "");
        return canon === targetCanon;
      };

      // Clean up canonical membership documents in vereine/{clubId}/mitglieder
      const clubIdsForMemDelete = Array.from(new Set([normalizedId, targetCanon].filter(Boolean)));
      for (const cId of clubIdsForMemDelete) {
        try {
          const mitgliederRef = collection(db, "vereine", cId, "mitglieder");
          const [s1, s2, direct] = await Promise.all([
            getDocs(query(mitgliederRef, where("personId", "==", targetUser.id))).catch(() => null),
            getDocs(query(mitgliederRef, where("id", "==", targetUser.id))).catch(() => null),
            getDoc(doc(db, "vereine", cId, "mitglieder", targetUser.id)).catch(() => null),
          ]);
          const memIds = new Set<string>();
          s1?.forEach((d) => memIds.add(d.id));
          s2?.forEach((d) => memIds.add(d.id));
          if (direct && direct.exists()) memIds.add(direct.id);
          await Promise.all(
            Array.from(memIds).map((mId) =>
              deleteDoc(doc(db, "vereine", cId, "mitglieder", mId)).catch(() => {})
            )
          );
        } catch {
          // ignore cleanup failure
        }
      }

      // Multi-Club check: If user belongs to multiple clubs, detach cleanly from ALL club fields
      const userClubs = Array.isArray(targetUser.clubs) ? targetUser.clubs : [];
      const remainingClubs = userClubs.filter((c: any) => !matchesRemovedClub(c));

      if (remainingClubs.length > 0) {
        const remainingIds = Array.from(
          new Set(
            remainingClubs
              .map((c: any) =>
                String(c?.vereinsId || c?.id || c).toLowerCase().replace(/\s/g, "")
              )
              .filter(Boolean)
          )
        );
        const remainingAdminIds = Array.isArray(targetUser.adminClubIds)
          ? targetUser.adminClubIds.filter((c: any) => !matchesRemovedClub(c))
          : [];
        const newPrimaryTenant =
          !targetUser.tenantId || matchesRemovedClub(targetUser.tenantId)
            ? remainingIds[0]
            : targetUser.tenantId;
        const newPrimaryVereinsId =
          !targetUser.vereinsId || matchesRemovedClub(targetUser.vereinsId)
            ? newPrimaryTenant
            : targetUser.vereinsId;
        const newClubId =
          targetUser.clubId && matchesRemovedClub(targetUser.clubId)
            ? newPrimaryTenant
            : targetUser.clubId || null;

        await setDoc(
          targetDocRef,
          {
            clubs: remainingClubs,
            clubIds: remainingIds,
            adminClubIds: remainingAdminIds,
            tenantId: newPrimaryTenant,
            vereinsId: newPrimaryVereinsId,
            clubId: newClubId,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } else {
        await deleteDoc(targetDocRef);
      }

      return res.json({ success: true });
    } catch (err: any) {
      console.error("Error deleting user via backend:", err);
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // 18. PUBLIC WEEKS: Synchronize anonymized weekly schedules via server-authenticated superadmin session
  app.post("/api/public-weeks/sync", async (req: express.Request, res: express.Response) => {
    try {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;

      const { vereinsId, weeks } = req.body || {};
      const normalizedClub = getNormalizedVereinsId(vereinsId);
      if (!isClubMemberUser(authUser, normalizedClub)) {
        return res.status(403).json({ success: false, error: "FORBIDDEN" });
      }

      if (!Array.isArray(weeks) || weeks.length === 0) {
        return res.status(400).json({ success: false, error: "MISSING_WEEKS" });
      }

      const isAuthed = await ensureServerAuthenticated();
      if (!isAuthed) {
        return res.status(503).json({ success: false, error: "SERVER_AUTH_UNAVAILABLE" });
      }
      const updatedWeekIds: string[] = [];

      for (const rawWeek of weeks.slice(0, 52)) {
        const weekId = String(rawWeek?.week || "").trim();
        if (!/^\d{4}-W\d{2}$/.test(weekId)) continue;

        const rawSlots = Array.isArray(rawWeek?.slots) ? rawWeek.slots.slice(0, 2000) : [];
        const sanitizedSlots = rawSlots
          .filter((s: any) => s && typeof s.court === "string" && typeof s.date === "string")
          .map((s: any) => {
            const type: "booked" | "blocked" = s.type === "blocked" ? "blocked" : "booked";
            const slot: any = {
              court: String(s.court).trim().slice(0, 128),
              date: String(s.date).trim().slice(0, 32),
              start: String(s.start || "08:00").trim().slice(0, 16),
              end: String(s.end || "09:00").trim().slice(0, 16),
              type,
            };
            if (type === "blocked" && typeof s.label === "string" && s.label.trim()) {
              slot.label = s.label.trim().slice(0, 200);
            }
            return slot;
          });

        const weekDoc = {
          week: weekId,
          slots: sanitizedSlots,
          updatedAt: new Date().toISOString(),
          vereinsId: normalizedClub,
        };

        await setDoc(doc(db, "public_weeks", weekId), weekDoc);
        updatedWeekIds.push(weekId);

        if (normalizedClub && normalizedClub !== "default" && normalizedClub !== "sv-neuhausen") {
          await setDoc(doc(db, "public_weeks", `${normalizedClub}_${weekId}`), weekDoc);
        }
      }

      return res.json({ success: true, updatedWeekIds });
    } catch (err: any) {
      console.error("Error syncing public weeks via backend:", err);
      return res.status(500).json({ success: false, error: err?.message || String(err) });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
});
