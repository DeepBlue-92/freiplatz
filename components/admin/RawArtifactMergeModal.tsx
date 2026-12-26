import React, { useState } from "react";
import {
  DuplicateUsernameGroup,
  resolveArtifactGroupMerge,
} from "../../services/rawArtifactScanner";
import SuperAdminDrawer, {
  SA_DRAWER_BTN_PRIMARY_CLASS,
  SA_DRAWER_BTN_SECONDARY_CLASS,
} from "./SuperAdminDrawer";

interface Props {
  group: DuplicateUsernameGroup;
  onClose: () => void;
  onResolved: (message: string) => void;
}

export default function RawArtifactMergeModal({ group, onClose, onResolved }: Props) {
  const [targetId, setTargetId] = useState<string>(group.recommendedPrimaryId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceDocs = group.docs.filter((d) => d.docId !== targetId);
  const targetDoc = group.docs.find((d) => d.docId === targetId) || group.docs[0];

  const handleConfirm = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await resolveArtifactGroupMerge(
        targetId,
        sourceDocs.map((d) => d.docId),
        group.username,
        targetDoc?.tenantId || ""
      );
      if (res.errors.length > 0) {
        setError(
          `Teilweise fehlgeschlagen (${res.mergedCount} zusammengeführt). Offene Fehler: ${res.errors.join(" | ")}`
        );
        setLoading(false);
        return;
      }
      onResolved(
        `„${group.username}“ erfolgreich bereinigt: ${res.mergedCount} Alt-Dokument(e) wurden in „${targetId}“ zusammengeführt.`
      );
    } catch (err: any) {
      setError(err?.message || "Fehler beim Zusammenführen der Konten.");
      setLoading(false);
    }
  };

  return (
    <SuperAdminDrawer
      title={`Prüfen & zusammenlegen: „${group.username}“`}
      subtitle="Wähle das Hauptkonto, das bestehen bleibt."
      subtitleIcon="fa-code-merge"
      widthClass="w-[680px]"
      zIndexClass="z-[100001]"
      onClose={onClose}
      footer={
        <div className="flex w-full gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className={`flex-1 ${SA_DRAWER_BTN_SECONDARY_CLASS}`}
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading || sourceDocs.length === 0}
            className={`flex-1 ${SA_DRAWER_BTN_PRIMARY_CLASS}`}
          >
            {loading && <i className="fa-solid fa-spinner fa-spin"></i>}
            Zusammenlegen
          </button>
        </div>
      }
    >
      <p className="text-xs text-slate-600 font-medium leading-relaxed">
        Alle anderen Einträge werden dorthin übertragen und danach entfernt.
      </p>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium rounded-xl">
          {error}
        </div>
      )}

      <div className="space-y-2">
        <div className="text-[10px] font-black text-slate-500 uppercase tracking-wider">
          Hauptkonto behalten · {group.docs.length} Einträge
        </div>
        <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold sticky top-0 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2 w-10">Wahl</th>
                <th className="px-3 py-2">Name &amp; Konto-ID</th>
                <th className="px-3 py-2">Verein</th>
                <th className="px-3 py-2">Rolle</th>
                <th className="px-3 py-2">E-Mail</th>
                <th className="px-3 py-2">Hinweis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {group.docs.map((d) => {
                const isTarget = d.docId === targetId;
                return (
                  <tr
                    key={d.docId}
                    onClick={() => setTargetId(d.docId)}
                    className={`cursor-pointer transition-colors ${
                      isTarget ? "bg-orange-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="radio"
                        name="targetDocId"
                        checked={isTarget}
                        onChange={() => setTargetId(d.docId)}
                        className="accent-[#e47726]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-bold text-slate-900 whitespace-nowrap">{d.displayName}</div>
                      <div className="font-mono text-[10px] text-slate-400 whitespace-nowrap">{d.docId}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                      {d.tenantId || "—"}
                      {d.clubs.length > 1 && (
                        <div className="text-[10px] text-slate-400">+{d.clubs.length - 1} weitere</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{d.role}</td>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{d.email || "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        {d.docId === group.recommendedPrimaryId && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Empfohlen
                          </span>
                        )}
                        {d.isLegacyId && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            Altes Konto
                          </span>
                        )}
                        {d.hasTimestampAlias && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                            Übergangskonto
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 space-y-1 font-medium">
        <div className="font-bold">Zusammenfassung vor dem Zusammenlegen:</div>
        <div>
          • Hauptkonto behalten: <span className="font-mono font-bold">{targetId}</span>
        </div>
        <div>
          • Übertragen &amp; löschen:{" "}
          <strong>{sourceDocs.length} alte(s) Konto/Konten</strong>{" "}
          <span className="font-mono text-[11px]">
            ({sourceDocs.map((s) => s.docId).join(", ")})
          </span>
        </div>
        <div>
          • Der Login-Name wird fest auf <span className="font-mono">{targetId}</span>{" "}
          gesetzt und offene Login-Hinweise werden automatisch abgehakt.
        </div>
      </div>
    </SuperAdminDrawer>
  );
}
