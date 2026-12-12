import React, { useState } from 'react';
import { Search, UserX, RotateCcw, AlertTriangle } from 'lucide-react';
import { Group, Match, Participant, WithdrawalRuleType } from '../../../types/championship';
import { User } from '../../../types';
import { resolveParticipantDisplayName } from '../../../utils/championshipNameResolver';
import { countAffectedMatchesForWithdrawal } from '../../../utils/championshipLifecycle';

interface EditParticipantsSectionProps {
  participants: Participant[];
  groups: Group[];
  matches: Match[];
  withdrawalRule: WithdrawalRuleType;
  users: Record<string, User>;
  onChangeParticipants: (nextParticipants: Participant[]) => void;
}

export const EditParticipantsSection: React.FC<EditParticipantsSectionProps> = ({
  participants,
  groups,
  matches,
  withdrawalRule,
  users,
  onChangeParticipants,
}) => {
  const [search, setSearch] = useState<string>('');
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<string | null>(null);
  const [withdrawReason, setWithdrawReason] = useState<string>('Verletzung');

  const groupNameMap = new Map<string, string>(groups.map((g) => [g.id, g.name]));

  const filtered = participants.filter((p) => {
    if (!search.trim()) return true;
    const name = resolveParticipantDisplayName(p, users).toLowerCase();
    return name.includes(search.trim().toLowerCase());
  });

  const handleConfirmWithdraw = (participantId: string) => {
    const cleanReason = withdrawReason.trim() || 'Verletzung / Rückzug';
    const nowIso = new Date().toISOString();
    onChangeParticipants(
      participants.map((p) =>
        p.id === participantId
          ? {
              ...p,
              withdrawn: true,
              withdrawnReason: cleanReason,
              withdrawnAt: nowIso,
            }
          : p
      )
    );
    setConfirmWithdrawId(null);
    setWithdrawReason('Verletzung');
  };

  const handleReactivate = (participantId: string) => {
    onChangeParticipants(
      participants.map((p) =>
        p.id === participantId
          ? {
              ...p,
              withdrawn: false,
              withdrawnReason: null,
              withdrawnAt: null,
            }
          : p
      )
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Teilnehmer suchen..."
          className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
        />
      </div>

      <p className="text-[11px] text-slate-500 leading-snug">
        {withdrawalRule === 'annul_all_walkover'
          ? 'Aktive Regel: Bei Rückzug werden alle Partien (auch gespielte) auf 6:0, 6:0 (w/o) gesetzt.'
          : 'Aktive Regel: Bereits gespielte Partien bleiben bestehen; offene Partien werden als 6:0, 6:0 (w/o) gewertet.'}
      </p>

      {filtered.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          Keine passenden Teilnehmer gefunden.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
          {filtered.map((p) => {
            const displayName = resolveParticipantDisplayName(p, users);
            const groupLabel = p.groupAssignment ? groupNameMap.get(p.groupAssignment) : null;
            const isConfirming = confirmWithdrawId === p.id;
            const impact = countAffectedMatchesForWithdrawal(matches, p.id, withdrawalRule);

            return (
              <div
                key={p.id}
                className={`p-3 space-y-2.5 ${p.withdrawn ? 'bg-amber-50/40' : 'bg-white'}`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs sm:text-sm font-semibold truncate ${
                          p.withdrawn ? 'text-slate-500 line-through' : 'text-slate-900'
                        }`}
                      >
                        {displayName}
                      </span>
                      {p.withdrawn && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                          Ausgeschieden
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                      {groupLabel && <span>{groupLabel}</span>}
                      {groupLabel && p.withdrawn && p.withdrawnReason && <span aria-hidden="true">·</span>}
                      {p.withdrawn && p.withdrawnReason && (
                        <span className="text-amber-800">{p.withdrawnReason}</span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {p.withdrawn ? (
                      <button
                        type="button"
                        onClick={() => handleReactivate(p.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                        <span>Rückzug aufheben</span>
                      </button>
                    ) : !isConfirming ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmWithdrawId(p.id);
                          setWithdrawReason('Verletzung');
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50/80 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <UserX className="w-3.5 h-3.5 text-amber-700" />
                        <span>Zurückziehen</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {isConfirming && !p.withdrawn && (
                  <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <span className="font-semibold block">
                          {displayName} wirklich zurückziehen?
                        </span>
                        <span className="text-[11px] text-amber-800 block tabular-nums">
                          {impact.openCount} offene {impact.openCount === 1 ? 'Partie wird' : 'Partien werden'} als 6:0, 6:0 (w/o) gewertet
                          {withdrawalRule === 'annul_all_walkover' && impact.playedCount > 0
                            ? ` und ${impact.playedCount} bereits gespielte ${impact.playedCount === 1 ? 'Partie wird' : 'Partien werden'} annulliert`
                            : ''}
                          .
                        </span>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={withdrawReason}
                      onChange={(e) => setWithdrawReason(e.target.value)}
                      placeholder="Grund (z. B. Verletzung)"
                      className="w-full px-2.5 py-1.5 bg-white border border-amber-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmWithdrawId(null)}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmWithdraw(p.id)}
                        className="min-h-[36px] px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                      >
                        Rückzug bestätigen
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
