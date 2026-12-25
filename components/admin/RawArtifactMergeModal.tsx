import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  DuplicateUsernameGroup,
  resolveArtifactGroupMerge,
} from "../../services/rawArtifactScanner";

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

  return createPortal(
    <div
      className="fixed inset-0 z-[100001] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
              Vorschau: „{group.username}“ zusammenführen
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Wähle das führende Hauptkonto. Alle anderen Einträge werden übertragen und danach
              entfernt.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-lg"></i>
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <div className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
            Hauptkonto auswählen (bleibt erhalten) · {group.docs.length} Einträge
          </div>
          <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 w-10">Ziel</th>
                  <th className="px-3 py-2">Name &amp; ID</th>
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
                              Alt-ID
                            </span>
                          )}
                          {d.hasTimestampAlias && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                              Zeitstempel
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

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 space-y-1">
          <div className="font-black">Zusammenfassung vor Freigabe:</div>
          <div>
            • Behalten: <span className="font-mono font-bold">{targetId}</span>
          </div>
          <div>
            • Übertragen &amp; löschen:{" "}
            <strong>{sourceDocs.length} Alt-Dokument(e)</strong>{" "}
            <span className="font-mono text-[11px]">
              ({sourceDocs.map((s) => s.docId).join(", ")})
            </span>
          </div>
          <div>
            • Das globale Namensregister wird fest auf <span className="font-mono">{targetId}</span>{" "}
            gesetzt und offene Login-Konflikte werden als erledigt markiert.
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading || sourceDocs.length === 0}
            className="px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider text-white bg-[#e47726] hover:bg-[#c8631b] disabled:opacity-50 cursor-pointer flex items-center gap-2"
          >
            {loading && <i className="fa-solid fa-spinner fa-spin"></i>}
            Zusammenführen &amp; bereinigen
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
