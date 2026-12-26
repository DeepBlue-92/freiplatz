import React, { useEffect, useState } from "react";
import { auth } from "../../lib/firebase";
import { invalidateSystemEmailServiceCache } from "../../services/emailTemplateStorage";
import { saveGlobalSystemSettings } from "../../services/db";

interface SuperAdminEmailServiceCardProps {
  enabled: boolean;
  updatedByName: string;
  onFeedback: (message: string | null) => void;
}

/**
 * Global Super-Admin switch to enable/disable the external email service (Resend) across all clubs.
 * Keeps every club's individual notification settings untouched.
 */
export const SuperAdminEmailServiceCard: React.FC<SuperAdminEmailServiceCardProps> = ({
  enabled,
  updatedByName,
  onFeedback,
}) => {
  const [saving, setSaving] = useState(false);
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadServerStatus = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch("/api/superadmin/email-service-status", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && typeof data?.apiKeyConfigured === "boolean") {
          setApiKeyConfigured(data.apiKeyConfigured);
        }
      } catch {
        // Ignore transient status fetch issues; toggle remains usable via Firestore.
      }
    };
    loadServerStatus();
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (nextEnabled: boolean) => {
    setSaving(true);
    setStatusError(null);
    onFeedback(null);
    try {
      await saveGlobalSystemSettings(
        { emailServiceEnabled: nextEnabled },
        updatedByName || "SuperAdmin"
      );
      invalidateSystemEmailServiceCache();

      // Best-effort instant server cache refresh so outgoing server calls react immediately.
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const res = await fetch("/api/superadmin/email-service-status/refresh", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            if (typeof data?.apiKeyConfigured === "boolean") {
              setApiKeyConfigured(data.apiKeyConfigured);
            }
          }
        }
      } catch {
        // Short server TTL cache ensures propagation even if refresh request fails.
      }

      onFeedback(
        nextEnabled
          ? "Der E-Mail-Service wurde global für alle Vereine aktiviert."
          : "Der E-Mail-Service wurde global für alle Vereine abgeschaltet. Es werden keine E-Mails versendet."
      );
      setTimeout(() => onFeedback(null), 4500);
    } catch (err: any) {
      console.error("Fehler beim Speichern des globalen E-Mail-Status:", err);
      setStatusError("Die Einstellung konnte nicht gespeichert werden. Bitte versuche es erneut.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pt-6 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
          <i className="fa-solid fa-envelope text-[#e47726]"></i>
          E-Mail-Service &amp; Versand
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          {apiKeyConfigured !== null && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                apiKeyConfigured
                  ? "bg-slate-100 text-slate-700 border-slate-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {apiKeyConfigured
                ? "API-Schlüssel hinterlegt"
                : "Kein API-Schlüssel (Simulationsmodus)"}
            </span>
          )}
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
              enabled
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            {enabled ? "Aktiv" : "Global abgeschaltet"}
          </span>
        </div>
      </div>

      <div className="p-5 sm:p-6 bg-slate-50 rounded-2xl border border-slate-200/90 space-y-4">
        <label className="flex items-start gap-4 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => handleToggle(e.target.checked)}
            disabled={saving}
            className="mt-1 w-5 h-5 rounded-md border-slate-300 text-[#e47726] focus:ring-[#e47726] accent-[#e47726] cursor-pointer disabled:opacity-50"
          />
          <div className="flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-800">
                E-Mail-Service global für alle Vereine aktivieren
              </span>
              {saving && (
                <span className="text-[11px] text-slate-400 italic">Speichere...</span>
              )}
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Schaltet den Versand von E-Mails (z. B. Buchungsbestätigungen, Einladungen,
              Passwort-Links und Liga-Meldungen) für alle Vereine auf einmal ein oder aus.
            </p>

            {statusError && (
              <p className="text-xs font-bold text-rose-600 pt-1">{statusError}</p>
            )}

            <div className="pt-2 text-[11px] text-slate-600 bg-white/80 p-3 rounded-xl border border-slate-200/60 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-700">
                <i className="fa-solid fa-circle-info text-[#e47726]"></i>
                Auswirkung beim Abschalten:
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-slate-500">
                <li>
                  Es werden systemweit keine E-Mails über den externen Versanddienst (Resend)
                  abgeschickt — auch dann nicht, wenn ein API-Schlüssel fehlt oder abgelaufen ist.
                </li>
                <li>
                  Alle Funktionen in den Vereinen laufen normal und ohne Fehlermeldung weiter.
                </li>
                <li>
                  Die persönlichen Einstellungen und Vorlagen jedes Vereins bleiben gespeichert;
                  Vereins-Admins sehen im Bereich „Benachrichtigungen“ lediglich einen Hinweis.
                </li>
              </ul>
            </div>

            <div className="mt-2 p-3 rounded-xl bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-900 leading-relaxed flex items-start gap-2">
              <i className="fa-solid fa-lightbulb text-amber-600 mt-0.5 shrink-0"></i>
              <span>
                <strong>Hinweis zum E-Mail-API-Schlüssel:</strong> Die App läuft auch ohne
                hinterlegten <code>RESEND_API_KEY</code> fehlerfrei im Simulationsmodus. Für echten
                E-Mail-Versand im Live-Betrieb kann der Schlüssel jederzeit optional in den
                Server-Umgebungsvariablen ergänzt werden.
              </span>
            </div>
          </div>
        </label>
      </div>
    </div>
  );
};

export default SuperAdminEmailServiceCard;
