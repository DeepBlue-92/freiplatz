import React, { useMemo, useState } from "react";
import { DuplicatePair } from "../../services/duplicateDetection";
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
import {
  CompactIssueRow,
  DuplicateGroupRow,
  FuzzyPairRow,
  mapAuthConflictRow,
  mapOrphanMembershipRow,
  mapRegistryMismatchRow,
  mapTimestampSingleRow,
} from "./UnifiedDuplicateRows";

type FilterCategory =
  | "all"
  | "login_dup"
  | "fuzzy"
  | "auth_conflict"
  | "integrity"
  | "timestamp";

interface Props {
  allSystemDuplicates: DuplicatePair[];
  filteredDuplicates: DuplicatePair[];
  duplicateFilterLevel: string;
  onChangeFilterLevel: (val: string) => void;
  duplicateTenantFilter: "all" | "intra" | "cross";
  onChangeTenantFilter: (val: "all" | "intra" | "cross") => void;
  selectedPairIds: string[];
  onToggleSelectPair: (id: string) => void;
  onToggleSelectAllFiltered: () => void;
  isAllFilteredSelected: boolean;
  pairMergeTargets: Record<string, string>;
  onSelectPairTarget: (pairId: string, targetId: string) => void;
  onIgnorePair: (pair: DuplicatePair) => void;
  onMergePairClick: (pair: DuplicatePair) => void;
  onBatchMergeClick: () => void;
  ignoreLoadingId: string | null;
  mergeLoadingId: string | null;
  batchLoading: boolean;
  batchProgress: { current: number; total: number; message: string } | null;
}

export default function UnifiedDuplicateCenter({
  allSystemDuplicates,
  filteredDuplicates,
  duplicateFilterLevel,
  onChangeFilterLevel,
  duplicateTenantFilter,
  onChangeTenantFilter,
  selectedPairIds,
  onToggleSelectPair,
  onToggleSelectAllFiltered,
  isAllFilteredSelected,
  pairMergeTargets,
  onSelectPairTarget,
  onIgnorePair,
  onMergePairClick,
  onBatchMergeClick,
  ignoreLoadingId,
  mergeLoadingId,
  batchLoading,
  batchProgress,
}: Props) {
  const [report, setReport] = useState<RawArtifactScanReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [category, setCategory] = useState<FilterCategory>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [mergeGroup, setMergeGroup] = useState<DuplicateUsernameGroup | null>(null);
  const [registryPreview, setRegistryPreview] = useState<RegistryBootstrapResult | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runScan = async () => {
    setScanning(true);
    setNotice(null);
    try {
      const next = await scanRawFirestoreArtifacts();
      setReport(next);
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Fehler beim Rohdaten-Scan." });
    } finally {
      setScanning(false);
    }
  };

  const handlePreviewRegistry = async () => {
    setBusyAction("registry_preview");
    try {
      setRegistryPreview(await bootstrapUsernameRegistry({ dryRun: true }));
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Fehler bei der Register-Vorschau." });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBuildRegistry = async () => {
    setBusyAction("registry_build");
    try {
      const res = await bootstrapUsernameRegistry({ dryRun: false });
      setRegistryPreview(null);
      setNotice({
        type: "success",
        text: `Namensregister aktualisiert: ${res.created} neu, ${res.updated} korrigiert, ${res.skippedAmbiguous.length} mehrdeutige Gruppen übersprungen.`,
      });
      await runScan();
    } catch (err: any) {
      setNotice({ type: "error", text: err?.message || "Fehler beim Aufbau des Namensregisters." });
    } finally {
      setBusyAction(null);
    }
  };

  const normSearch = searchTerm.trim().toLowerCase();
  const matches = (haystack: string) => !normSearch || haystack.toLowerCase().includes(normSearch);

  const visibleLoginGroups = useMemo(
    () =>
      (report?.duplicateGroups || []).filter((g) =>
        matches(`${g.username} ${g.reason} ${g.docs.map((d) => `${d.displayName} ${d.docId} ${d.tenantId}`).join(" ")}`)
      ),
    [report, normSearch]
  );

  const visibleFuzzyPairs = useMemo(
    () =>
      filteredDuplicates.filter((p) =>
        matches(
          `${p.personA.firstName} ${p.personA.lastName} ${p.personA.id} ${p.personB.firstName} ${p.personB.lastName} ${p.personB.id}`
        )
      ),
    [filteredDuplicates, normSearch]
  );

  const visibleConflicts = useMemo(
    () =>
      (report?.openAuthConflicts || []).filter((c) =>
        matches(`${c.username} ${c.message} ${c.docIds.join(" ")}`)
      ),
    [report, normSearch]
  );

  const visibleMismatches = useMemo(
    () =>
      (report?.registryMismatches || []).filter((m) =>
        matches(`${m.username} ${m.reason} ${m.registeredUserId} ${m.actualDocIds.join(" ")}`)
      ),
    [report, normSearch]
  );

  const visibleOrphans = useMemo(
    () =>
      (report?.orphanedMemberships || []).filter((m) =>
        matches(`${m.vereinId} ${m.membershipDocId} ${m.personId}`)
      ),
    [report, normSearch]
  );

  const visibleTimestampSingles = useMemo(
    () =>
      (report?.timestampAliasSingles || []).filter((d) =>
        matches(`${d.username} ${d.displayName} ${d.docId} ${d.authEmail}`)
      ),
    [report, normSearch]
  );

  const counts = {
    login_dup: report?.duplicateGroups.length || 0,
    fuzzy: allSystemDuplicates.length,
    auth_conflict: report?.openAuthConflicts.length || 0,
    integrity: (report?.registryMismatches.length || 0) + (report?.orphanedMemberships.length || 0),
    timestamp: report?.timestampAliasSingles.length || 0,
  };
  const totalCount =
    counts.login_dup + counts.fuzzy + counts.auth_conflict + counts.integrity + counts.timestamp;

  const showLoginDup = (category === "all" || category === "login_dup") && visibleLoginGroups.length > 0;
  const showFuzzy = (category === "all" || category === "fuzzy") && visibleFuzzyPairs.length > 0;
  const showConflicts = (category === "all" || category === "auth_conflict") && visibleConflicts.length > 0;
  const showIntegrity =
    (category === "all" || category === "integrity") &&
    (visibleMismatches.length > 0 || visibleOrphans.length > 0);
  const showTimestamp =
    (category === "all" || category === "timestamp") && visibleTimestampSingles.length > 0;

  const hasVisibleRows = showLoginDup || showFuzzy || showConflicts || showIntegrity || showTimestamp;

  const expandAllVisible = () => {
    const next: Record<string, boolean> = {};
    visibleLoginGroups.forEach((g) => {
      next[`grp_${g.username}`] = true;
    });
    visibleFuzzyPairs.forEach((p) => {
      next[`fuz_${p.id}`] = true;
    });
    setExpandedKeys(next);
  };

  const anyExpanded = Object.values(expandedKeys).some(Boolean);

  return (
    <div className="space-y-4">
      {mergeGroup && (
        <RawArtifactMergeModal
          group={mergeGroup}
          onClose={() => setMergeGroup(null)}
          onResolved={async (msg) => {
            setMergeGroup(null);
            setNotice({ type: "success", text: msg });
            await runScan();
          }}
        />
      )}

      {/* Unified Compact Action Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
        <div className="text-xs text-slate-600 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 font-bold text-slate-800">
            <span>
              Bestand:{" "}
              <strong>{report ? `${report.totalUserDocs} Dokumente` : "noch nicht gescannt"}</strong>
            </span>
            {report && (
              <>
                <span className="text-slate-300">•</span>
                <span>
                  Namensregister: <strong>{report.totalRegistryEntries}</strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="font-normal text-slate-500">
                  Scan: {new Date(report.scannedAt).toLocaleString("de-DE")}
                </span>
              </>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Kombiniert Live-Personenabgleich und ungefilterten Datenbank-Scan in einer kompakten Übersicht.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePreviewRegistry}
            disabled={busyAction !== null || scanning}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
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
            className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-[#e47726] hover:bg-[#c8631b] text-white shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            <i className={`fa-solid ${scanning ? "fa-spinner fa-spin" : "fa-radar"}`}></i>
            {scanning ? "Scanne..." : report ? "Erneut scannen" : "Datenbank scannen"}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            notice.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer px-1"
          >
            ×
          </button>
        </div>
      )}

      {/* Registry Preview Strip */}
      {registryPreview && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="space-y-0.5">
            <div className="font-black">Vorschau Namensregister</div>
            <div>
              Neu: <strong>{registryPreview.created}</strong> · Korrigieren:{" "}
              <strong>{registryPreview.updated}</strong> · Aktuell:{" "}
              <strong>{registryPreview.alreadySynced}</strong> · Mehrdeutig übersprungen:{" "}
              <strong>{registryPreview.skippedAmbiguous.length}</strong>
            </div>
            {registryPreview.skippedAmbiguous.length > 0 && (
              <div className="text-[11px] font-mono text-amber-800">
                Übersprungen: {registryPreview.skippedAmbiguous.join(", ")}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setRegistryPreview(null)}
              className="px-3 py-1.5 rounded-lg font-bold bg-white border border-amber-200 text-amber-800 cursor-pointer"
            >
              Schließen
            </button>
            <button
              type="button"
              disabled={busyAction === "registry_build"}
              onClick={handleBuildRegistry}
              className="px-3.5 py-1.5 rounded-lg font-black bg-[#e47726] text-white hover:bg-[#c8631b] cursor-pointer disabled:opacity-50"
            >
              {busyAction === "registry_build" ? "Speichere..." : "Eindeutige registrieren"}
            </button>
          </div>
        </div>
      )}

      {/* Clickable Filter-KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { id: "all" as FilterCategory, label: "Alle Befunde", value: totalCount },
          { id: "login_dup" as FilterCategory, label: "Login-Dubletten", value: counts.login_dup },
          { id: "fuzzy" as FilterCategory, label: "Ähnliche Personen", value: counts.fuzzy },
          { id: "auth_conflict" as FilterCategory, label: "Login-Konflikte", value: counts.auth_conflict },
          { id: "integrity" as FilterCategory, label: "Register / Mitgliedsch.", value: counts.integrity },
          { id: "timestamp" as FilterCategory, label: "Zeitstempel-Aliase", value: counts.timestamp },
        ].map((tile) => {
          const active = category === tile.id;
          const hasIssues = tile.value > 0;
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => setCategory(tile.id)}
              className={`text-left border rounded-xl px-3 py-2.5 transition-all cursor-pointer ${
                active
                  ? "border-[#e47726] bg-orange-50/70 ring-1 ring-[#e47726]/30"
                  : hasIssues
                    ? "border-amber-200 bg-amber-50/40 hover:border-amber-300"
                    : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                {tile.label}
              </div>
              <div
                className={`text-lg font-black mt-0.5 ${
                  hasIssues ? "text-amber-700" : "text-emerald-700"
                }`}
              >
                {tile.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Compact Toolbar: Search, Fuzzy Filters & Batch Actions */}
      {(totalCount > 0 || searchTerm) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
            <div className="relative flex-1 max-w-xs">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[11px]"></i>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Name, Benutzername oder ID filtern..."
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-[#e47726]"
              />
            </div>

            {counts.fuzzy > 0 && (category === "all" || category === "fuzzy") && (
              <>
                <select
                  value={duplicateFilterLevel}
                  onChange={(e) => onChangeFilterLevel(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-[#e47726]"
                >
                  <option value="all">Alle Relevanzstufen</option>
                  <option value="very_high">Sehr hoch (≥85%)</option>
                  <option value="high">Hoch (65–84%)</option>
                  <option value="medium">Mittel (40–64%)</option>
                </select>
                <select
                  value={duplicateTenantFilter}
                  onChange={(e) => onChangeTenantFilter(e.target.value as "all" | "intra" | "cross")}
                  className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-[#e47726]"
                >
                  <option value="all">Alle Vereine</option>
                  <option value="intra">Selber Verein</option>
                  <option value="cross">Übergreifend</option>
                </select>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {visibleFuzzyPairs.length > 0 && (category === "all" || category === "fuzzy") && (
              <>
                <button
                  type="button"
                  onClick={onToggleSelectAllFiltered}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  {isAllFilteredSelected ? "Auswahl leeren" : "Ähnliche auswählen"}
                </button>
                {selectedPairIds.length > 0 && (
                  <button
                    type="button"
                    disabled={batchLoading}
                    onClick={onBatchMergeClick}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider bg-[#e47726] text-white hover:bg-[#c8631b] cursor-pointer disabled:opacity-50"
                  >
                    Auswahl vereinen ({selectedPairIds.length})
                  </button>
                )}
              </>
            )}
            {(visibleLoginGroups.length > 0 || visibleFuzzyPairs.length > 0) && (
              <button
                type="button"
                onClick={() => (anyExpanded ? setExpandedKeys({}) : expandAllVisible())}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {anyExpanded ? "Alle zuklappen" : "Alle aufklappen"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Batch Progress */}
      {batchProgress && (
        <div className="bg-orange-50/70 border border-orange-200 rounded-xl p-3.5 space-y-2 text-xs">
          <div className="flex justify-between font-bold text-[#e47726]">
            <span>Stapelverarbeitung läuft...</span>
            <span>
              {batchProgress.current} / {batchProgress.total}
            </span>
          </div>
          <div className="w-full h-2 bg-white rounded-full overflow-hidden border border-orange-200/70">
            <div
              className="h-full bg-[#e47726] transition-all"
              style={{ width: `${Math.max(5, (batchProgress.current / batchProgress.total) * 100)}%` }}
            />
          </div>
          <div className="text-slate-600">{batchProgress.message}</div>
        </div>
      )}

      {/* Unified Compact List */}
      {!hasVisibleRows ? (
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-2xl p-6 text-center space-y-1">
          <i className="fa-solid fa-circle-check text-2xl text-emerald-500"></i>
          <div className="text-sm font-black text-emerald-900">
            {totalCount === 0
              ? report
                ? "Keine Dubletten oder Altartefakte gefunden"
                : "Keine aktiven Dubletten — für Alt-Einträge einmal scannen"
              : "Keine Treffer für den aktuellen Filter"}
          </div>
          <p className="text-xs text-emerald-700/90">
            {totalCount === 0 && !report
              ? "Der Personen-Abgleich ist sauber. Starte oben „Datenbank scannen“, um auch versteckte Einträge zu prüfen."
              : "Alle angezeigten Login-Namen, Register-Einträge und Mitgliedschaften sind konsistent."}
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden">
          {showLoginDup &&
            visibleLoginGroups.map((group) => (
              <DuplicateGroupRow
                key={`grp_${group.username}`}
                group={group}
                expanded={!!expandedKeys[`grp_${group.username}`]}
                onToggle={() => toggleExpand(`grp_${group.username}`)}
                onOpenMerge={() => setMergeGroup(group)}
              />
            ))}

          {showConflicts &&
            visibleConflicts.map((c) => {
              const row = mapAuthConflictRow(c);
              return (
                <CompactIssueRow
                  key={row.key}
                  badge="Login-Konflikt"
                  badgeTone="rose"
                  title={row.title}
                  meta={row.meta}
                  detail={row.detail}
                  actionLabel="Erledigen"
                  busy={busyAction === `conf_${c.id}`}
                  onAction={async () => {
                    setBusyAction(`conf_${c.id}`);
                    try {
                      await markAuthConflictResolved(c.id);
                      setNotice({ type: "success", text: `Konflikt „${c.username}“ als erledigt markiert.` });
                      await runScan();
                    } catch (err: any) {
                      setNotice({ type: "error", text: err?.message || "Fehler beim Aktualisieren." });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                />
              );
            })}

          {showIntegrity && (
            <>
              {visibleMismatches.map((m) => {
                const row = mapRegistryMismatchRow(m);
                return (
                  <CompactIssueRow
                    key={row.key}
                    badge="Register"
                    badgeTone="amber"
                    title={row.title}
                    meta={row.meta}
                    detail={row.detail}
                  />
                );
              })}
              {visibleOrphans.map((m) => {
                const row = mapOrphanMembershipRow(m);
                const busyKey = `mem_${m.vereinId}_${m.membershipDocId}`;
                return (
                  <CompactIssueRow
                    key={row.key}
                    badge="Mitgliedschaft"
                    badgeTone="slate"
                    title={row.title}
                    meta={row.meta}
                    detail={row.detail}
                    actionLabel="Entfernen"
                    actionTone="danger"
                    busy={busyAction === busyKey}
                    onAction={async () => {
                      setBusyAction(busyKey);
                      try {
                        await deleteOrphanedMembership(m.vereinId, m.membershipDocId);
                        setNotice({ type: "success", text: `Verwaiste Mitgliedschaft „${m.membershipDocId}“ entfernt.` });
                        await runScan();
                      } catch (err: any) {
                        setNotice({ type: "error", text: err?.message || "Fehler beim Entfernen." });
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  />
                );
              })}
            </>
          )}

          {showFuzzy &&
            visibleFuzzyPairs.map((pair) => (
              <FuzzyPairRow
                key={`fuz_${pair.id}`}
                pair={pair}
                expanded={!!expandedKeys[`fuz_${pair.id}`]}
                onToggle={() => toggleExpand(`fuz_${pair.id}`)}
                isSelected={selectedPairIds.includes(pair.id)}
                onToggleSelect={() => onToggleSelectPair(pair.id)}
                targetId={pairMergeTargets[pair.id] || pair.personA.id}
                onSelectTarget={(id) => onSelectPairTarget(pair.id, id)}
                onIgnore={() => onIgnorePair(pair)}
                onMerge={() => onMergePairClick(pair)}
                ignoreLoading={ignoreLoadingId === pair.id}
                mergeLoading={mergeLoadingId === pair.id}
                disabled={batchLoading}
              />
            ))}

          {showTimestamp &&
            visibleTimestampSingles.map((d) => {
              const row = mapTimestampSingleRow(d);
              const busyKey = `ts_${d.docId}`;
              return (
                <CompactIssueRow
                  key={row.key}
                  badge="Zeitstempel"
                  badgeTone="slate"
                  title={row.title}
                  meta={row.meta}
                  detail={row.detail}
                  actionLabel="Löschen"
                  actionTone="danger"
                  busy={busyAction === busyKey}
                  onAction={async () => {
                    setBusyAction(busyKey);
                    try {
                      await deleteArtifactDocSafely(d.docId, d.username, true);
                      setNotice({ type: "success", text: `Eintrag „${d.docId}“ gelöscht.` });
                      await runScan();
                    } catch (err: any) {
                      setNotice({ type: "error", text: err?.message || "Fehler beim Löschen." });
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                />
              );
            })}
        </div>
      )}
    </div>
  );
}
