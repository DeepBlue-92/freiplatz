import React from "react";
import { DuplicatePair } from "../../services/duplicateDetection";
import {
  AuthConflictRecord,
  DuplicateUsernameGroup,
  OrphanedMembershipItem,
  RawUserSnapshot,
  RegistryMismatchItem,
} from "../../services/rawArtifactScanner";

interface ExpandBtnProps {
  expanded: boolean;
  onToggle: () => void;
}

function ExpandBtn({ expanded, onToggle }: ExpandBtnProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="w-6 h-6 rounded-md hover:bg-slate-200/70 flex items-center justify-center text-slate-500 transition-transform shrink-0 cursor-pointer"
      aria-label={expanded ? "Details zuklappen" : "Details aufklappen"}
    >
      <i className={`fa-solid fa-chevron-right text-[10px] transition-transform ${expanded ? "rotate-90" : ""}`}></i>
    </button>
  );
}

interface DuplicateGroupRowProps {
  group: DuplicateUsernameGroup;
  expanded: boolean;
  onToggle: () => void;
  onOpenMerge: () => void;
}

export const DuplicateGroupRow: React.FC<DuplicateGroupRowProps> = ({
  group,
  expanded,
  onToggle,
  onOpenMerge,
}) => {
  return (
    <div className="border-b border-slate-100 last:border-b-0">
      <div
        onClick={onToggle}
        className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 py-3 hover:bg-slate-50/90 transition-colors cursor-pointer"
      >
        <ExpandBtn expanded={expanded} onToggle={() => {}} />
        <span
          className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md shrink-0 border ${
            group.severity === "critical"
              ? "bg-rose-50 text-rose-700 border-rose-200"
              : "bg-amber-50 text-amber-700 border-amber-200"
          }`}
        >
          Login-Name doppelt
        </span>
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="font-black text-sm text-slate-900 truncate">{group.username}</span>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
            {group.docs.length} Einträge
          </span>
          <span className="text-xs text-slate-500 truncate">{group.reason}</span>
        </div>
        <button
          type="button"
          title="Vorschau öffnen und Hauptkonto auswählen"
          onClick={(e) => {
            e.stopPropagation();
            onOpenMerge();
          }}
          className="px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider bg-[#e47726] hover:bg-[#c8631b] text-white cursor-pointer shrink-0"
        >
          Prüfen &amp; zusammenlegen
        </button>
      </div>

      {expanded && (
        <div className="px-4 pb-3 pl-11 bg-slate-50/70">
          <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Konto-ID</th>
                  <th className="px-3 py-2">Verein</th>
                  <th className="px-3 py-2">Rolle</th>
                  <th className="px-3 py-2">E-Mail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {group.docs.map((d) => (
                  <tr
                    key={d.docId}
                    className={d.docId === group.recommendedPrimaryId ? "bg-emerald-50/40" : ""}
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        {d.docId === group.recommendedPrimaryId && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Hauptkonto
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
                        {d.docId !== group.recommendedPrimaryId && !d.isLegacyId && !d.hasTimestampAlias && (
                          <span className="text-[9px] text-slate-400">Zweitkonto</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 font-bold text-slate-800 whitespace-nowrap">{d.displayName}</td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-slate-500 whitespace-nowrap">{d.docId}</td>
                    <td className="px-3 py-1.5 text-slate-600 whitespace-nowrap">{d.tenantId || "—"}</td>
                    <td className="px-3 py-1.5 text-slate-600 whitespace-nowrap">{d.role}</td>
                    <td className="px-3 py-1.5 text-slate-500 whitespace-nowrap">{d.email || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface FuzzyPairRowProps {
  pair: DuplicatePair;
  expanded: boolean;
  onToggle: () => void;
  isSelected: boolean;
  onToggleSelect: () => void;
  targetId: string;
  onSelectTarget: (id: string) => void;
  onIgnore: () => void;
  onMerge: () => void;
  ignoreLoading: boolean;
  mergeLoading: boolean;
  disabled: boolean;
}

export const FuzzyPairRow: React.FC<FuzzyPairRowProps> = ({
  pair,
  expanded,
  onToggle,
  isSelected,
  onToggleSelect,
  targetId,
  onSelectTarget,
  onIgnore,
  onMerge,
  ignoreLoading,
  mergeLoading,
  disabled,
}) => {
  const isIntraTenant =
    pair.membershipsA.some((ma) => pair.membershipsB.some((mb) => ma.vereinId === mb.vereinId)) ||
    (pair.personA.vereinsId && pair.personB.vereinsId && pair.personA.vereinsId === pair.personB.vereinsId);

  const displayEmail = (p: any) =>
    p.is_placeholder_email || (p.email && p.email.startsWith("no-email.") && p.email.endsWith("@internal.app"))
      ? "—"
      : p.email || "—";

  const formatClubs = (p: any, mems: any[]) =>
    mems.length > 0 ? mems.map((m) => m.vereinId).join(", ") : p.vereinsId || "—";

  const scoreTone =
    pair.score >= 85
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : pair.score >= 65
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-blue-50 text-blue-700 border-blue-200";

  return (
    <div className={`border-b border-slate-100 last:border-b-0 ${isSelected ? "bg-orange-50/30" : ""}`}>
      <div
        onClick={onToggle}
        className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 py-3 hover:bg-slate-50/90 transition-colors cursor-pointer"
      >
        <input
          type="checkbox"
          checked={isSelected}
          onClick={(e) => e.stopPropagation()}
          onChange={onToggleSelect}
          className="w-4 h-4 accent-[#e47726] rounded cursor-pointer shrink-0"
        />
        <ExpandBtn expanded={expanded} onToggle={() => {}} />
        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md shrink-0 border ${scoreTone}`}>
          Ähnlich · {pair.score}%
        </span>
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-black text-sm text-slate-900 truncate">
            {pair.personA.firstName} {pair.personA.lastName}
          </span>
          <span className="text-slate-400 text-xs">↔</span>
          <span className="font-bold text-xs text-slate-700 truncate">
            {pair.personB.firstName} {pair.personB.lastName}
          </span>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
            {isIntraTenant ? "Selber Verein" : "Übergreifend"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Eintrag als zwei verschiedene Personen merken"
            disabled={ignoreLoading || disabled}
            onClick={onIgnore}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-50"
          >
            {ignoreLoading ? <i className="fa-solid fa-spinner fa-spin"></i> : "Keine Dublette"}
          </button>
          <button
            type="button"
            title="Beide Einträge zu einem Hauptkonto zusammenlegen"
            disabled={mergeLoading || disabled}
            onClick={onMerge}
            className="px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider bg-[#e47726] hover:bg-[#c8631b] text-white cursor-pointer disabled:opacity-50"
          >
            {mergeLoading ? <i className="fa-solid fa-spinner fa-spin"></i> : "Prüfen & zusammenlegen"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-4 pb-3 pl-14 bg-slate-50/70 space-y-2">
          <div className="text-[11px] text-slate-500">
            Kriterien: <strong className="text-slate-700">{pair.matchedFields.join(" · ")}</strong>
          </div>
          <div className="border border-slate-200 rounded-xl bg-white overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 w-24">Hauptkonto</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Konto-ID</th>
                  <th className="px-3 py-2">Vereine</th>
                  <th className="px-3 py-2">E-Mail</th>
                  <th className="px-3 py-2">Telefon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  { person: pair.personA, mems: pair.membershipsA },
                  { person: pair.personB, mems: pair.membershipsB },
                ].map(({ person, mems }) => {
                  const chosen = targetId === person.id;
                  return (
                    <tr
                      key={person.id}
                      onClick={() => onSelectTarget(person.id)}
                      className={`cursor-pointer ${chosen ? "bg-orange-50/50" : "hover:bg-slate-50"}`}
                    >
                      <td className="px-3 py-2">
                        <input
                          type="radio"
                          checked={chosen}
                          onChange={() => onSelectTarget(person.id)}
                          className="accent-[#e47726]"
                        />
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">
                        {person.firstName} {person.lastName}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                        {person.id}
                      </td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {formatClubs(person, mems)}
                      </td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{displayEmail(person)}</td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{person.phone || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface CompactIssueRowProps {
  badge: string;
  badgeTone: "rose" | "amber" | "slate";
  title: string;
  meta: string;
  detail?: string;
  actionLabel?: string;
  actionTone?: "danger" | "neutral";
  busy?: boolean;
  onAction?: () => void;
}

export const CompactIssueRow: React.FC<CompactIssueRowProps> = ({
  badge,
  badgeTone,
  title,
  meta,
  detail,
  actionLabel,
  actionTone = "neutral",
  busy,
  onAction,
}) => {
  const pill =
    badgeTone === "rose"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : badgeTone === "amber"
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-slate-100 text-slate-700 border-slate-200";

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 py-3 border-b border-slate-100 last:border-b-0 hover:bg-slate-50/90 transition-colors">
      <div className="w-6 shrink-0" />
      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md shrink-0 border ${pill}`}>
        {badge}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="font-black text-sm text-slate-900 truncate">{title}</span>
          <span className="text-xs text-slate-500 truncate">{meta}</span>
        </div>
        {detail && <div className="font-mono text-[10px] text-slate-400 truncate mt-0.5">{detail}</div>}
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          disabled={busy}
          onClick={onAction}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50 border ${
            actionTone === "danger"
              ? "bg-white border-rose-200 text-rose-700 hover:bg-rose-50"
              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
          }`}
        >
          {busy ? <i className="fa-solid fa-spinner fa-spin"></i> : actionLabel}
        </button>
      )}
    </div>
  );
};

export function mapAuthConflictRow(c: AuthConflictRecord) {
  return {
    key: `conf_${c.id}`,
    title: c.username,
    meta: `${c.message} (${c.occurrences}x)`,
    detail: `Betroffene Konten: ${c.docIds.join(", ") || "—"}`,
  };
}

export function mapRegistryMismatchRow(m: RegistryMismatchItem) {
  return {
    key: `reg_${m.username}`,
    title: m.username,
    meta: m.reason,
    detail: `Gespeichert: ${m.registeredUserId} | Gefunden: ${m.actualDocIds.join(", ") || "keins"}`,
  };
}

export function mapOrphanMembershipRow(m: OrphanedMembershipItem) {
  return {
    key: `mem_${m.vereinId}_${m.membershipDocId}`,
    title: m.vereinId,
    meta: `Mitgliedschaft ohne zugehöriges Konto (${m.role})`,
    detail: `Eintrag: ${m.membershipDocId} · Person: ${m.personId}`,
  };
}

export function mapTimestampSingleRow(d: RawUserSnapshot) {
  return {
    key: `ts_${d.docId}`,
    title: d.username || d.displayName,
    meta: `${d.displayName} · Altes Hilfskonto (${d.authEmail})`,
    detail: `Konto-ID: ${d.docId}`,
  };
}
