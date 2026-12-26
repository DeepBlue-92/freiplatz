import React from "react";
import { UsernameConflictResult } from "../../services/usernameRegistry";
import SuperAdminDrawer, {
  SA_DRAWER_BTN_PRIMARY_CLASS,
  SA_DRAWER_BTN_SECONDARY_CLASS,
} from "./SuperAdminDrawer";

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

  return (
    <SuperAdminDrawer
      title="Benutzername vergeben"
      subtitle={`Für „${username}“ existiert bereits ein ${isLegacy ? "Alt-Konto" : "bestehendes Konto"}`}
      subtitleIcon="fa-triangle-exclamation"
      headerBgClass="bg-amber-600"
      zIndexClass="z-[100001]"
      onClose={onClose}
    >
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
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2 font-medium">
            Hinweis: Diese Person besitzt bereits Verwaltungsrechte in einem anderen Verein. Bei
            Übernahme erhält sie in deinem Verein nur die hier gewählte Rolle.
          </p>
        )}
      </div>

      <p className="text-xs text-slate-600 leading-relaxed font-medium">
        {isSuperAdmin
          ? "Um Anmeldekonflikte zu vermeiden, wurde kein Zweitkonto erstellt. Du kannst das bestehende Konto direkt den ausgewählten Vereinen zuweisen oder den Konflikt zuerst im Rohdaten-Scanner bereinigen."
          : "Um doppelte Konten und Anmeldekonflikte zu vermeiden, wird automatisch keine Nummer (wie „name2“) angehängt. Du kannst das bestehende Konto direkt deinem Verein hinzufügen oder den Super-Admin um Bereinigung des Alt-Eintrags bitten."}
      </p>

      <div className="flex flex-col gap-2.5 pt-3 border-t border-slate-100">
        {onAssignExisting && conflict.userId && !hasMultipleDocs && (
          <button
            type="button"
            onClick={onAssignExisting}
            disabled={loading}
            className={`w-full ${SA_DRAWER_BTN_PRIMARY_CLASS}`}
          >
            {loading && <i className="fa-solid fa-spinner fa-spin"></i>}
            <i className="fa-solid fa-link"></i>
            Bestehendes Konto übernehmen
          </button>
        )}

        {isSuperAdmin && onOpenScanner && (
          <button
            type="button"
            onClick={onOpenScanner}
            disabled={loading}
            className="w-full h-10 px-4 rounded-xl text-sm font-black uppercase tracking-widest text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            <i className="fa-solid fa-magnifying-glass"></i>
            Im Scanner prüfen
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className={`w-full ${SA_DRAWER_BTN_SECONDARY_CLASS}`}
        >
          Abbrechen / Namen ändern
        </button>
      </div>
    </SuperAdminDrawer>
  );
}
