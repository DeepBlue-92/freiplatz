import React, { useEffect, useState } from "react";
import {
  DEFAULT_NETLIFY_BASE_URL,
  normalizeHostingBaseUrl,
} from "../../lib/userUtils";
import { saveGlobalSystemSettings } from "../../services/db";

interface SuperAdminHostingUrlCardProps {
  baseUrl?: string;
  updatedByName: string;
  onFeedback: (message: string | null) => void;
}

/**
 * Allows the Super-Admin to optionally adjust the Netlify base URL used for
 * displaying expected live club URLs in the Super-Admin overview table.
 */
export const SuperAdminHostingUrlCard: React.FC<SuperAdminHostingUrlCardProps> = ({
  baseUrl,
  updatedByName,
  onFeedback,
}) => {
  const effectiveBaseUrl =
    normalizeHostingBaseUrl(baseUrl) || DEFAULT_NETLIFY_BASE_URL;
  const [draftUrl, setDraftUrl] = useState(effectiveBaseUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraftUrl(effectiveBaseUrl);
  }, [effectiveBaseUrl]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizeHostingBaseUrl(draftUrl);
    if (!normalized) {
      setError("Bitte gib eine gültige Adresse mit https:// oder http:// ein.");
      return;
    }

    setSaving(true);
    onFeedback(null);
    try {
      await saveGlobalSystemSettings(
        { netlifyBaseUrl: normalized },
        updatedByName || "SuperAdmin"
      );
      setDraftUrl(normalized);
      onFeedback("Die Netlify-Basis-URL wurde gespeichert.");
      setTimeout(() => onFeedback(null), 4000);
    } catch (err) {
      console.error("Fehler beim Speichern der Hosting-Basis-URL:", err);
      setError("Speichern fehlgeschlagen. Bitte versuche es erneut.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraftUrl(DEFAULT_NETLIFY_BASE_URL);
    setError(null);
  };

  const isDirty = (normalizeHostingBaseUrl(draftUrl) || draftUrl.trim()) !== effectiveBaseUrl;

  return (
    <div className="space-y-4 pt-6 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
          <i className="fa-solid fa-globe text-[#e47726]"></i>
          Hosting-Basis-URL (Netlify)
        </h3>
        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 font-mono">
          {effectiveBaseUrl.replace(/^https?:\/\//i, "")}
        </span>
      </div>

      <form
        onSubmit={handleSave}
        className="p-5 sm:p-6 bg-slate-50 rounded-2xl border border-slate-200/90 space-y-3"
      >
        <p className="text-xs text-slate-500 leading-relaxed">
          Diese Adresse dient als Grundlage für die erwartete Live-URL jedes Vereins in der
          Übersicht <strong>Allgemein → Vereine</strong> (z. B.{" "}
          <span className="font-mono text-slate-700">{effectiveBaseUrl}/sv-neuhausen</span>).
        </p>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => {
              setDraftUrl(e.target.value);
              if (error) setError(null);
            }}
            placeholder={DEFAULT_NETLIFY_BASE_URL}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#e47726]/30 focus:border-[#e47726]"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving || !isDirty}
              className="px-4 py-2.5 rounded-xl bg-[#e47726] hover:brightness-95 text-white text-xs font-black uppercase tracking-wider transition-all disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              {saving ? "Speichere..." : "Speichern"}
            </button>
            {draftUrl !== DEFAULT_NETLIFY_BASE_URL && (
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold transition-colors cursor-pointer"
                title="Auf Standardadresse zurücksetzen"
              >
                Standard
              </button>
            )}
          </div>
        </div>

        {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
      </form>
    </div>
  );
};

export default SuperAdminHostingUrlCard;
