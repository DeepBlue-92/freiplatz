import React from "react";
import { createPortal } from "react-dom";
import { UsernameConflictResult } from "../../services/usernameRegistry";

interface Props {
  username: string;
  conflict: UsernameConflictResult;
  isSuperAdmin: boolean;
  onClose: () => void;
  onAssignExisting?: () => void;
  onOpenScanner?: () => void;
  loading?: boolean;
}

export default function UsernameConflictModal({
  username,
  conflict,
  isSuperAdmin,
  onClose,
  onAssignExisting,
  onOpenScanner,
  loading = false,
}: Props) {
  const isLegacy = conflict.isLegacyFormat || conflict.conflictType === "legacy_doc";
  const hasMultipleDocs = conflict.matchedDocIds.length > 1;

  return createPortal(
    <div
      className="fixed inset-0 z-[100001] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-amber-200 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0 text-lg">
            <i className="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
              Benutzername bereits vergeben
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5 leading-relaxed">
              Für <strong className="text-slate-800">„{username}“</strong> existiert bereits ein{" "}
              {isLegacy ? "verstecktes oder älteres Alt-Konto" : "bestehendes Konto"} in der Datenbank.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-lg"></i>
          </button>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs text-slate-700">
          {conflict.displayName && (
            <div className="flex justify-between gap-2">
              <span className="font-bold text-slate-500">Gefundener Name:</span>
              <span className="font-bold text-slate-900">{conflict.displayName}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="font-bold text-slate-500">Fundart:</span>
            <span className="font-bold text-amber-700">
              {hasMultipleDocs
                ? `${conflict.matchedDocIds.length} Einträge vorhanden (Konflikt)`
                : isLegacy
                  ? "Alt-Eintrag (Legacy-Format)"
                  : "Aktives Konto"}
            </span>
          </div>
          {isSuperAdmin && conflict.userId && (
            <div className="flex justify-between gap-2">
              <span className="font-bold text-slate-500">Konto-ID:</span>
              <span className="font-mono text-[11px] text-slate-800 break-all">{conflict.userId}</span>
            </div>
          )}
          {isSuperAdmin && conflict.tenantId && (
            <div className="flex justify-between gap-2">
              <span className="font-bold text-slate-500">Hauptverein:</span>
              <span className="font-bold text-slate-800">{conflict.tenantId}</span>
            </div>
          )}
          {conflict.hasAdminInOtherClub && !isSuperAdmin && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2">
              Hinweis: Diese Person besitzt bereits Verwaltungsrechte in einem anderen Verein. Bei
              Übernahme erhält sie in deinem Verein nur die hier gewählte Rolle.
            </p>
          )}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          {isSuperAdmin
            ? "Um Anmeldekonflikte zu vermeiden, wurde kein Zweitkonto erstellt. Du kannst das bestehende Konto direkt den ausgewählten Vereinen zuweisen oder den Konflikt zuerst im Rohdaten-Scanner bereinigen."
            : "Um doppelte Konten und Anmeldekonflikte zu vermeiden, wird automatisch keine Nummer (wie „name2“) angehängt. Du kannst das bestehende Konto direkt deinem Verein hinzufügen oder den Super-Admin um Bereinigung des Alt-Eintrags bitten."}
        </p>

        <div className="flex flex-wrap justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Abbrechen / Namen ändern
          </button>

          {isSuperAdmin && onOpenScanner && (
            <button
              type="button"
              onClick={onOpenScanner}
              disabled={loading}
              className="px-4 py-2 rounded-xl text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <i className="fa-solid fa-magnifying-glass"></i>
              Im Scanner prüfen
            </button>
          )}

          {onAssignExisting && conflict.userId && !hasMultipleDocs && (
            <button
              type="button"
              onClick={onAssignExisting}
              disabled={loading}
              className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider text-white bg-[#e47726] hover:bg-[#c8631b] transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {loading && <i className="fa-solid fa-spinner fa-spin"></i>}
              <i className="fa-solid fa-link"></i>
              Bestehendes Konto übernehmen
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
