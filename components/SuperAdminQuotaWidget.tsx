import React, { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  QuotaSnapshot,
  FIREBASE_CONSOLE_USAGE_URL,
  getLatestQuotaSnapshot,
  runHourlyQuotaCheck,
} from "../services/quotaService";
import { auth } from "../lib/firebase";

export default function SuperAdminQuotaWidget() {
  const { t, i18n } = useTranslation();
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState<boolean>(false);

  // Load latest saved quota snapshot directly from Firestore (works on static Netlify hosting)
  const fetchQuota = useCallback(async () => {
    try {
      setError(null);
      if (!auth.currentUser) {
        setLoading(false);
        return;
      }
      const snapshot = await getLatestQuotaSnapshot();
      setQuota(snapshot);
    } catch (err: any) {
      console.warn("Fehler beim Abrufen der Quota-Daten:", err);
      setError(err?.message || t("superadmin.quotaLoadError", "Speicherdaten konnten nicht geladen werden."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  // Trigger manual recalculation directly in the browser via Firestore
  const handleRefresh = async () => {
    try {
      setRefreshing(true);
      setError(null);
      if (!auth.currentUser) {
        throw new Error(t("superadmin.quotaAuthRequired", "Bitte melde dich erneut als Super-Admin an."));
      }
      const snapshot = await runHourlyQuotaCheck();
      setQuota(snapshot);
    } catch (err: any) {
      console.warn("Fehler beim Aktualisieren der Quota-Daten:", err);
      setError(err?.message || t("superadmin.quotaRefreshError", "Aktualisierung fehlgeschlagen."));
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchQuota();
  }, [fetchQuota]);

  const getProgressColor = (percent: number) => {
    if (percent >= 90) return "bg-red-500";
    if (percent >= 75) return "bg-amber-500";
    return "bg-emerald-500";
  };

  const getBadgeColor = (percent: number) => {
    if (percent >= 90) return "bg-red-50 text-red-700 border-red-200";
    if (percent >= 75) return "bg-amber-50 text-amber-700 border-amber-200";
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  };

  const locale = i18n.language === "en" ? "en-US" : "de-DE";

  const formatTimestamp = (isoString?: string) => {
    if (!isoString) return "-";
    try {
      const d = new Date(isoString);
      return d.toLocaleString(locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
            <i className="fa-solid fa-server"></i>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                {t("superadmin.quotaTitle", "Firebase-Kontingent")}
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                Spark Plan
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5">
              {t(
                "superadmin.quotaSubtitle",
                "Direkte Abfrage aus Firestore – funktioniert auch auf Netlify ohne eigenen Server."
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-end sm:self-auto">
          {quota && (
            <div className="text-right hidden sm:block">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                {t("superadmin.quotaLastCheck", "Letzte Prüfung")}
              </div>
              <div className="text-xs font-semibold text-slate-700">
                {formatTimestamp(quota.timestamp)}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing || loading}
            title={t(
              "superadmin.quotaFetchTooltip",
              "Dokumentenzahl und Speicherverbrauch jetzt direkt aus Firestore neu zählen"
            )}
            className="px-4 py-2.5 bg-[#e47726] hover:bg-[#c8631b] text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <i
              className={`fa-solid fa-arrows-rotate text-white ${
                refreshing ? "animate-spin" : ""
              }`}
            ></i>
            <span>
              {refreshing
                ? t("superadmin.quotaLoadingButton", "Lädt...")
                : t("superadmin.quotaFetchNow", "Sofort abrufen")}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <i className="fa-solid fa-circle-exclamation text-red-500 shrink-0"></i>
          <span>{error}</span>
        </div>
      )}

      {loading && !quota ? (
        <div className="py-8 flex flex-col items-center justify-center text-slate-400 gap-2">
          <i className="fa-solid fa-spinner animate-spin text-2xl text-[#e47726]"></i>
          <span className="text-xs font-medium">
            {t("superadmin.quotaLoadingData", "Lade Kontingentdaten...")}
          </span>
        </div>
      ) : quota ? (
        <div className="space-y-6">
          {/* 2 Balanced Cards: Storage (live Firestore count) & Daily Ops (official Console link) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Card 1: Speicherplatz */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-800 uppercase tracking-tight">
                  {t("superadmin.quotaStorage", "Speicherplatz")}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${getBadgeColor(
                    quota.storage.usedPercent
                  )}`}
                >
                  {quota.storage.usedPercent.toFixed(1)}%
                </span>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs mb-1.5">
                  <span className="font-black text-slate-900 text-base">
                    {quota.storage.usedMb} MB
                  </span>
                  <span className="text-slate-500 font-medium">
                    {t("superadmin.quotaOfLimitMb", "von {{limit}} MB (1 GB)", {
                      limit: quota.storage.limitMb,
                    })}
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${getProgressColor(
                      quota.storage.usedPercent
                    )}`}
                    style={{ width: `${Math.min(100, quota.storage.usedPercent)}%` }}
                  ></div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 text-[11px] text-slate-500">
                <span>{t("superadmin.quotaTotalDocs", "Dokumente gesamt:")}</span>
                <span className="font-bold text-slate-700">
                  {quota.storage.documentCount.toLocaleString(locale)}
                </span>
              </div>
            </div>

            {/* Card 2: Daily Reads/Writes/Deletes (honest direct link to Firebase Console) */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 uppercase tracking-tight">
                  {t("superadmin.quotaDailyUsageTitle", "Tageszugriffe (Lesen / Schreiben / Löschen)")}
                </span>
                <i className="fa-solid fa-chart-line text-slate-400 text-xs shrink-0"></i>
              </div>

              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                {t(
                  "superadmin.quotaDailyUsageDesc",
                  "Die offiziellen Tageszähler können aus Sicherheitsgründen nicht direkt im Browser abgefragt werden. Du findest die exakten Live-Werte in der Firebase Console."
                )}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
                <span className="text-[11px] text-slate-500 font-medium">
                  {t(
                    "superadmin.quotaSparkDailyLimits",
                    "Limit: {{reads}} Lesen · {{writes}} Schreiben · {{deletes}} Löschen / Tag",
                    {
                      reads: quota.reads.limitDaily.toLocaleString(locale),
                      writes: quota.writes.limitDaily.toLocaleString(locale),
                      deletes: quota.deletes.limitDaily.toLocaleString(locale),
                    }
                  )}
                </span>
                <a
                  href={FIREBASE_CONSOLE_USAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#e47726] hover:text-[#c8631b] transition-colors whitespace-nowrap"
                >
                  <span>{t("superadmin.quotaOpenConsole", "In Firebase Console öffnen")}</span>
                  <i className="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
                </a>
              </div>
            </div>
          </div>

          {/* Details Toggle Button & Table */}
          {quota.storage.collections && Object.keys(quota.storage.collections).length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/30">
              <button
                type="button"
                onClick={() => setShowDetails(!showDetails)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <i
                    className={`fa-solid fa-chevron-${
                      showDetails ? "down" : "right"
                    } text-slate-400 text-[10px]`}
                  ></i>
                  <span>{t("superadmin.quotaCollectionDetails", "Details")}</span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  {t(
                    "superadmin.quotaCollectionsRecorded",
                    "{{count}} Sammlungen erfasst",
                    { count: Object.keys(quota.storage.collections).length }
                  )}
                </span>
              </button>

              {showDetails && (
                <div className="p-4 border-t border-slate-200 bg-white">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {(Object.entries(quota.storage.collections) as Array<[string, { count: number; estimatedBytes: number }]>).map(([collName, stats]) => (
                      <div
                        key={collName}
                        className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/50 flex flex-col"
                      >
                        <span className="font-mono text-xs font-bold text-slate-800 truncate">
                          {collName}
                        </span>
                        <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500">
                          <span>
                            {stats.count} {t("superadmin.quotaDocs", "Docs")}
                          </span>
                          <span>{(stats.estimatedBytes / 1024).toFixed(1)} KB</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
