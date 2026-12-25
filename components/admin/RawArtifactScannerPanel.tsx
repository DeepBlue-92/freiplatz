import React, { useState } from "react";
import {
  deleteArtifactDocSafely,
  deleteOrphanedMembership,
  DuplicateUsernameGroup,
  markAuthConflictResolved,
  RawArtifactScanReport,
  scanRawFirestoreArtifacts,
} from "../../services/rawArtifactScanner";
import {
  bootstrapUsernameRegistry,
  RegistryBootstrapResult,
} from "../../services/usernameRegistry";
import RawArtifactMergeModal from "./RawArtifactMergeModal";

interface Props {
  onShowToast?: (message: string, type?: "success" | "error") => void;
}

export default function RawArtifactScannerPanel({ onShowToast }: Props) {
  const [report, setReport] = useState<RawArtifactScanReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [mergeGroup, setMergeGroup] = useState<DuplicateUsernameGroup | null>(null);
  const [registryPreview, setRegistryPreview] = useState<RegistryBootstrapResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const notify = (text: string, type: "success" | "error" = "success") => {
    setStatusMessage({ type, text });
    if (onShowToast) onShowToast(text, type);
  };

  const runScan = async () => {
    setScanning(true);
    setStatusMessage(null);
    try {
      const next = await scanRawFirestoreArtifacts();
      setReport(next);
    } catch (err: any) {
      notify(err?.message || "Fehler beim Rohdaten-Scan.", "error");
    } finally {
      setScanning(false);
    }
  };

  const handlePreviewRegistry = async () => {
    setBusyAction("registry_preview");
    try {
      const preview = await bootstrapUsernameRegistry({ dryRun: true });
      setRegistryPreview(preview);
    } catch (err: any) {
      notify(err?.message || "Fehler bei der Register-Vorschau.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleBuildRegistry = async () => {
    setBusyAction("registry_build");
    try {
      const res = await bootstrapUsernameRegistry({ dryRun: false });
      setRegistryPreview(null);
      notify(
        `Namensregister aktualisiert: ${res.created} neu, ${res.updated} korrigiert, ${res.skippedAmbiguous.length} mehrdeutige Gruppen zur Prüfung übersprungen.`
      );
      await runScan();
    } catch (err: any) {
      notify(err?.message || "Fehler beim Aufbau des Namensregisters.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteSingleDoc = async (docId: string, username: string, isOnlyDoc: boolean) => {
    setBusyAction(`del_${docId}`);
    try {
      await deleteArtifactDocSafely(docId, username, isOnlyDoc);
      notify(`Alt-Dokument „${docId}“ wurde sicher entfernt.`);
      await runScan();
    } catch (err: any) {
      notify(err?.message || `Fehler beim Löschen von ${docId}.`, "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveConflict = async (conflictId: string) => {
    setBusyAction(`conf_${conflictId}`);
    try {
      await markAuthConflictResolved(conflictId);
      notify("Login-Konflikt als erledigt markiert.");
      await runScan();
    } catch (err: any) {
      notify(err?.message || "Fehler beim Aktualisieren des Konflikts.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveOrphanMembership = async (vereinId: string, mId: string) => {
    setBusyAction(`mem_${vereinId}_${mId}`);
    try {
      await deleteOrphanedMembership(vereinId, mId);
      notify(`Verwaiste Mitgliedschaft „${mId}“ in ${vereinId} entfernt.`);
      await runScan();
    } catch (err: any) {
      notify(err?.message || "Fehler beim Entfernen der Mitgliedschaft.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const totalIssues = report
    ? report.duplicateGroups.length +
      report.registryMismatches.length +
      report.orphanedMemberships.length +
      report.openAuthConflicts.length
    : 0;

  return (
    <div className="space-y-6">
      {mergeGroup && (
        <RawArtifactMergeModal
          group={mergeGroup}
          onClose={() => setMergeGroup(null)}
          onResolved={async (msg) => {
            setMergeGroup(null);
            notify(msg, "success");
            await runScan();
          }}
        />
      )}

      {/* Actions Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-50 border border-slate-200 rounded-2xl p-4">
        <div className="space-y-1">
          <h3 className="text-sm font-black text-slate-900">
            Ungefilterter Rohdaten- &amp; Altartefakt-Scanner
          </h3>
          <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
            Prüft <strong>alle</strong> Dokumente direkt in der Datenbank (inklusive versteckter
            Alt-IDs, Zeitstempel-Aliase, Register-Abweichungen und offener Login-Konflikte).
            Veränderungen erfolgen ausschließlich nach deiner Vorschau und Freigabe.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePreviewRegistry}
            disabled={busyAction !== null || scanning}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white border-2 border-slate-200 text-slate-700 hover:border-slate-300 cursor-pointer disabled:opacity-50"
          >
            {busyAction === "registry_preview" ? (
              <i className="fa-solid fa-spinner fa-spin mr-1.5"></i>
            ) : (
              <i className="fa-solid fa-shield-halved mr-1.5 text-slate-500"></i>
            )}
            Namensregister prüfen
          </button>
          <button
            type="button"
            onClick={runScan}
            disabled={scanning}
            className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-[#e47726] hover:bg-[#c8631b] text-white shadow-sm cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            {scanning ? (
              <i className="fa-solid fa-spinner fa-spin"></i>
            ) : (
              <i className="fa-solid fa-radar"></i>
            )}
            {scanning ? "Scanne Datenbank..." : "Datenbank ungefiltert scannen"}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            statusMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <i
            className={`fa-solid ${
              statusMessage.type === "success" ? "fa-circle-check" : "fa-triangle-exclamation"
            }`}
          ></i>
          <span>{statusMessage.text}</span>
        </div>
      )}

      {registryPreview && (
        <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-900 space-y-1">
              <div className="font-black uppercase tracking-wider">
                Vorschau: Globales Namensregister aufbauen
              </div>
              <div>
                Geprüfte Dokumente: <strong>{registryPreview.totalUsersScanned}</strong> · Neu
                anlegen: <strong>{registryPreview.created}</strong> · Aktualisieren:{" "}
                <strong>{registryPreview.updated}</strong> · Bereits aktuell:{" "}
                <strong>{registryPreview.alreadySynced}</strong> · Mehrdeutige Gruppen übersprungen:{" "}
                <strong>{registryPreview.skippedAmbiguous.length}</strong>
              </div>
              {registryPreview.skippedAmbiguous.length > 0 && (
                <div className="text-[11px] text-amber-800">
                  Übersprungen (manuell prüfen):{" "}
                  <span className="font-mono">{registryPreview.skippedAmbiguous.join(", ")}</span>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRegistryPreview(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-amber-200 text-amber-800 cursor-pointer"
              >
                Schließen
              </button>
              <button
                type="button"
                onClick={handleBuildRegistry}
                disabled={busyAction === "registry_build"}
                className="px-4 py-1.5 rounded-lg text-xs font-black bg-[#e47726] text-white hover:bg-[#c8631b] cursor-pointer disabled:opacity-50"
              >
                {busyAction === "registry_build"
                  ? "Speichere..."
                  : "Eindeutige Namen registrieren"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!report ? (
        <div className="border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <i className="fa-solid fa-database text-3xl text-slate-300"></i>
          <p className="text-sm font-bold text-slate-700">Noch kein Rohdaten-Scan ausgeführt</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Starte oben den Scan, um alle versteckten Dubletten, Zeitstempel-Aliase und offenen
            Login-Konflikte sichtbar zu machen.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <KpiCard label="Benutzerdokumente" value={report.totalUserDocs} />
            <KpiCard label="Namensregister" value={report.totalRegistryEntries} />
            <KpiCard
              label="Doppelte Login-Namen"
              value={report.duplicateGroups.length}
              tone={report.duplicateGroups.length > 0 ? "danger" : "ok"}
            />
            <KpiCard
              label="Offene Login-Konflikte"
              value={report.openAuthConflicts.length}
              tone={report.openAuthConflicts.length > 0 ? "warn" : "ok"}
            />
            <KpiCard
              label="Register / Mitgliedsch."
              value={report.registryMismatches.length + report.orphanedMemberships.length}
              tone={
                report.registryMismatches.length + report.orphanedMemberships.length > 0
                  ? "warn"
                  : "ok"
              }
            />
          </div>

          <div className="text-[11px] text-slate-400">
            Letzter Scan: {new Date(report.scannedAt).toLocaleString("de-DE")}
          </div>

          {totalIssues === 0 && report.timestampAliasSingles.length === 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center space-y-1">
              <i className="fa-solid fa-circle-check text-2xl text-emerald-500"></i>
              <p className="text-sm font-black text-emerald-900">
                Keine versteckten Dubletten oder Altartefakte gefunden
              </p>
              <p className="text-xs text-emerald-700">
                Alle Login-Namen, Register-Einträge und Vereinsmitgliedschaften sind konsistent.
              </p>
            </div>
          )}

          {/* 1. Open Auth Conflicts */}
          {report.openAuthConflicts.length > 0 && (
            <section className="space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-rose-700">
                Offene Login- &amp; Auth-Konflikte ({report.openAuthConflicts.length})
              </h4>
              {report.openAuthConflicts.map((c) => (
                <div
                  key={c.id}
                  className="bg-rose-50/60 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="font-black text-slate-900">
                      {c.username}{" "}
                      <span className="font-normal text-rose-700">
                        ({c.conflictType} · {c.occurrences}x)
                      </span>
                    </div>
                    <p className="text-slate-700">{c.message}</p>
                    <p className="text-[10px] font-mono text-slate-500">
                      Beteiligte IDs: {c.docIds.join(", ") || "—"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `conf_${c.id}`}
                    onClick={() => handleResolveConflict(c.id)}
                    className="self-start sm:self-center px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                  >
                    Als erledigt markieren
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* 2. Duplicate Username Groups */}
          {report.duplicateGroups.length > 0 && (
            <section className="space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                Doppelte Benutzernamen ({report.duplicateGroups.length} Gruppen)
              </h4>
              {report.duplicateGroups.map((group) => (
                <div
                  key={group.username}
                  className="bg-white border-2 border-slate-200 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-slate-900">{group.username}</span>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded uppercase ${
                            group.severity === "critical"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {group.severity === "critical" ? "Kritisch" : "Hoch"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{group.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMergeGroup(group)}
                      className="px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-[#e47726] hover:bg-[#c8631b] text-white cursor-pointer shrink-0"
                    >
                      Vorschau &amp; Zusammenführen
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {group.docs.map((d) => (
                      <div
                        key={d.docId}
                        className={`p-3 rounded-xl border text-xs space-y-1 ${
                          d.docId === group.recommendedPrimaryId
                            ? "border-emerald-200 bg-emerald-50/40"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{d.displayName}</span>
                          <div className="flex gap-1">
                            {d.docId === group.recommendedPrimaryId && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                Hauptkonto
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
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 break-all">
                          {d.docId}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Verein: <strong>{d.tenantId || "—"}</strong> · Rolle:{" "}
                          <strong>{d.role}</strong> · E-Mail: {d.email || "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* 3. Registry Mismatches */}
          {report.registryMismatches.length > 0 && (
            <section className="space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-amber-700">
                Abweichungen im Namensregister ({report.registryMismatches.length})
              </h4>
              {report.registryMismatches.map((m) => (
                <div
                  key={m.username}
                  className="bg-amber-50/50 border border-amber-200 rounded-xl p-3.5 text-xs flex flex-col sm:flex-row justify-between gap-2"
                >
                  <div>
                    <strong className="text-slate-900">{m.username}</strong> — {m.reason}
                    <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                      Register: {m.registeredUserId} | Aktiv: {m.actualDocIds.join(", ") || "keins"}
                    </div>
                  </div>
                </div>
              ))}
            </section>
          )}

          {/* 4. Orphaned Memberships */}
          {report.orphanedMemberships.length > 0 && (
            <section className="space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Verwaiste Vereinsmitgliedschaften ({report.orphanedMemberships.length})
              </h4>
              {report.orphanedMemberships.map((m) => (
                <div
                  key={`${m.vereinId}_${m.membershipDocId}`}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs flex items-center justify-between gap-2"
                >
                  <div>
                    <strong>{m.vereinId}</strong> · Dokument{" "}
                    <span className="font-mono">{m.membershipDocId}</span> (Person:{" "}
                    <span className="font-mono">{m.personId}</span>)
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `mem_${m.vereinId}_${m.membershipDocId}`}
                    onClick={() => handleRemoveOrphanMembership(m.vereinId, m.membershipDocId)}
                    className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                  >
                    Entfernen
                  </button>
                </div>
              ))}
            </section>
          )}

          {/* 5. Single Docs With Legacy Timestamp Alias */}
          {report.timestampAliasSingles.length > 0 && (
            <section className="space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-600">
                Hinweis: Einzelkonten mit altem Zeitstempel-Alias (
                {report.timestampAliasSingles.length})
              </h4>
              {report.timestampAliasSingles.map((d) => (
                <div
                  key={d.docId}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs flex flex-col sm:flex-row justify-between gap-2"
                >
                  <div>
                    <strong className="text-slate-900">{d.username}</strong> ({d.displayName}) ·{" "}
                    <span className="font-mono text-[10px] text-slate-500">{d.docId}</span>
                    <div className="text-[11px] text-slate-500">Auth-Alias: {d.authEmail}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `del_${d.docId}`}
                    onClick={() => handleDeleteSingleDoc(d.docId, d.username, true)}
                    className="self-start sm:self-center px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                  >
                    Nach Prüfung löschen
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "ok" | "warn" | "danger";
}) {
  const toneClass =
    tone === "danger"
      ? "bg-rose-50 border-rose-200 text-rose-900"
      : tone === "warn"
        ? "bg-amber-50 border-amber-200 text-amber-900"
        : tone === "ok"
          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
          : "bg-white border-slate-200 text-slate-900";
  return (
    <div className={`border rounded-xl p-3 ${toneClass}`}>
      <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">{label}</div>
      <div className="text-xl font-black mt-0.5">{value}</div>
    </div>
  );
}
