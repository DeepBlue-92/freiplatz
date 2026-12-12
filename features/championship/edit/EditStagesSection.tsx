import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Flag,
  Lock,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import { Match, StageType, TournamentStageConfig } from '../../../types/championship';
import { getStageMatchStats } from '../../../utils/championshipLifecycle';

const KNOCKOUT_ROUND_OPTIONS = [
  { value: 16, title: 'Achtelfinale', label: 'Achtelfinale (16 Spieler / 8 Matches)' },
  { value: 8, title: 'Viertelfinale', label: 'Viertelfinale (8 Spieler / 4 Matches)' },
  { value: 4, title: 'Halbfinale', label: 'Halbfinale (4 Spieler / 2 Matches)' },
  { value: 2, title: 'Finale', label: 'Finale (2 Spieler / 1 Match)' },
];

interface EditStagesSectionProps {
  stages: TournamentStageConfig[];
  originalMatches: Match[];
  stageDeadlines: Record<string, string>;
  stageDeadlineTypes: Record<string, 'deadline' | 'date'>;
  onChangeStages: (stages: TournamentStageConfig[]) => void;
  onChangeDeadline: (stageId: string, value: string) => void;
  onChangeDeadlineType: (stageId: string, mode: 'deadline' | 'date') => void;
}

export const EditStagesSection: React.FC<EditStagesSectionProps> = ({
  stages,
  originalMatches,
  stageDeadlines,
  stageDeadlineTypes,
  onChangeStages,
  onChangeDeadline,
  onChangeDeadlineType,
}) => {
  const hasGroupStage = stages.some((s) => s.type === 'group');

  const updateStage = (idx: number, patch: Partial<TournamentStageConfig>) => {
    onChangeStages(stages.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const moveUnlockedStage = (idx: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= stages.length) return;
    if (
      getStageMatchStats(stages[idx].id, originalMatches).isLocked ||
      getStageMatchStats(stages[targetIdx].id, originalMatches).isLocked
    ) {
      return;
    }
    const copy = [...stages];
    const tmp = copy[idx];
    copy[idx] = copy[targetIdx];
    copy[targetIdx] = tmp;
    onChangeStages(copy.map((s, i) => ({ ...s, order: i })));
  };

  const removeUnlockedStage = (idx: number) => {
    if (stages.length <= 1) return;
    if (getStageMatchStats(stages[idx].id, originalMatches).isLocked) return;
    onChangeStages(
      stages.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i }))
    );
  };

  const addStage = (type: StageType) => {
    const id = `stage_${type}_${Date.now()}`;
    const order = stages.length;

    if (type === 'finals_day') {
      onChangeStages([
        ...stages,
        {
          id,
          name: 'Endrunde',
          type: 'finals_day',
          order,
          bracketSize: 4,
          placementMatchesMaxRank: 4,
          roundName: 'Großes Finale & Platzierungsspiele',
          isFinalsDay: true,
        },
      ]);
      onChangeDeadlineType(id, 'date');
      return;
    }

    onChangeStages([
      ...stages,
      {
        id,
        name: 'Halbfinale',
        type: 'knockout',
        order,
        bracketSize: 4,
        roundName: 'Halbfinale',
        isFinalsDay: false,
      },
    ]);
    onChangeDeadlineType(id, 'deadline');
  };

  const getTransitionCheck = (): { ok: boolean; text: string } => {
    for (let i = 0; i < stages.length - 1; i++) {
      const a = stages[i];
      const b = stages[i + 1];
      if (a.type === 'group' && (b.type === 'knockout' || b.type === 'finals_day' || b.isFinalsDay)) {
        const advancing = (a.groupCount || 2) * (a.advancingPerGroup || 2);
        const target =
          b.type === 'finals_day' || b.isFinalsDay
            ? b.placementMatchesMaxRank ?? (b.bracketSize || 4)
            : b.bracketSize || 4;
        if (advancing !== target) {
          return {
            ok: false,
            text: `${advancing} Qualifikanten aus ${a.name} treffen auf ein ${target}er Feld in ${b.name}.`,
          };
        }
      } else if (
        (a.type === 'knockout' || a.type === 'finals_day') &&
        (b.type === 'knockout' || b.type === 'finals_day' || b.isFinalsDay)
      ) {
        const winnersA = Math.max(1, Math.floor((a.bracketSize || 4) / 2));
        const isFinalsB = b.type === 'finals_day' || Boolean(b.isFinalsDay);
        const needed = isFinalsB
          ? (b.placementMatchesMaxRank ?? (b.bracketSize === 2 ? 2 : 4)) >= 4
            ? 2
            : 2
          : b.bracketSize || 2;
        if (winnersA !== needed) {
          return {
            ok: false,
            text: `${winnersA} Sieger aus ${a.name} passen nicht direkt zu ${b.name}.`,
          };
        }
      }
    }
    return { ok: true, text: 'Phasenübergänge schlüssig' };
  };

  const validation = getTransitionCheck();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <p className="text-xs text-slate-600 leading-snug">
          Termine &amp; Namen sind jederzeit änderbar. Phasen mit bereits gespielten Partien sind strukturell geschützt.
        </p>

        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
            validation.ok
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
              : 'bg-amber-50 text-amber-800 border border-amber-200/70'
          }`}
        >
          {validation.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          )}
          <span>{validation.text}</span>
        </div>
      </div>

      <div className="space-y-2.5">
        {stages.map((stage, idx) => {
          const stats = getStageMatchStats(stage.id, originalMatches);
          const locked = stats.isLocked;
          const isGroup = stage.type === 'group';
          const isFinals = stage.type === 'finals_day' || Boolean(stage.isFinalsDay);
          const mode: 'deadline' | 'date' = isGroup
            ? 'deadline'
            : stageDeadlineTypes[stage.id] || stage.deadlineType || (isFinals ? 'date' : 'deadline');
          const isDateMode = mode === 'date';

          const prevLocked = idx > 0 && getStageMatchStats(stages[idx - 1].id, originalMatches).isLocked;
          const nextLocked =
            idx < stages.length - 1 && getStageMatchStats(stages[idx + 1].id, originalMatches).isLocked;

          return (
            <div
              key={stage.id}
              className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/70 space-y-3"
            >
              {/* Stage Header */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-bold text-slate-400 tabular-nums w-4 shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={stage.name || ''}
                    onChange={(e) => updateStage(idx, { name: e.target.value })}
                    className="font-bold text-sm text-slate-900 bg-white border border-slate-200 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] min-w-[140px] flex-1"
                    placeholder="Phasenname"
                  />
                  {locked && (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0"
                      title="Struktur gesperrt, da bereits Ergebnisse vorliegen"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      <span className="hidden sm:inline tabular-nums">
                        {stats.played} gespielt
                      </span>
                    </span>
                  )}
                </div>

                {!locked && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveUnlockedStage(idx, 'up')}
                      disabled={idx === 0 || prevLocked}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      title="Nach oben"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveUnlockedStage(idx, 'down')}
                      disabled={idx === stages.length - 1 || nextLocked}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      title="Nach unten"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    {stages.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeUnlockedStage(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        title="Ungespielte Phase entfernen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Date / Deadline Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                      {isDateMode ? (
                        <Flag className="w-3 h-3 text-amber-600" />
                      ) : (
                        <Calendar className="w-3 h-3 text-slate-500" />
                      )}
                      {isDateMode ? 'Fester Spieltag / Datum' : 'Zu spielen bis (Frist)'}
                    </span>
                    {!isGroup && (
                      <div className="inline-flex p-0.5 bg-slate-200/80 rounded-md text-[10px]">
                        <button
                          type="button"
                          onClick={() => onChangeDeadlineType(stage.id, 'deadline')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${
                            !isDateMode ? 'bg-white text-slate-900 font-bold shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          Frist
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeDeadlineType(stage.id, 'date')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${
                            isDateMode ? 'bg-white text-slate-900 font-bold shadow-2xs' : 'text-slate-600'
                          }`}
                        >
                          Datum
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    type="date"
                    value={stageDeadlines[stage.id] || ''}
                    onChange={(e) => onChangeDeadline(stage.id, e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
                  />
                </div>

                {/* Stage-specific options */}
                {isGroup ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Weiterkommende je Gruppe
                    </label>
                    <div className="relative">
                      <select
                        value={stage.advancingPerGroup ?? 2}
                        onChange={(e) =>
                          updateStage(idx, { advancingPerGroup: Number(e.target.value) })
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 font-medium appearance-none pr-7 cursor-pointer"
                      >
                        <option value={1}>Top 1 (Nur Sieger)</option>
                        <option value={2}>Top 2 (Platz 1 &amp; 2)</option>
                        <option value={3}>Top 3</option>
                        <option value={4}>Top 4</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                ) : isFinals ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Ausspielung der Plätze
                    </label>
                    <div className="relative">
                      <select
                        value={stage.placementMatchesMaxRank ?? (stage.bracketSize === 2 ? 2 : 4)}
                        disabled={locked}
                        onChange={(e) => {
                          const maxRank = Number(e.target.value);
                          updateStage(idx, {
                            placementMatchesMaxRank: maxRank,
                            bracketSize: maxRank,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 font-medium appearance-none pr-7 cursor-pointer disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      >
                        <option value={2}>Nur Finale (Platz 1 &amp; 2)</option>
                        <option value={4}>+ Spiel um Platz 3 (Plätze 1–4)</option>
                        <option value={6}>+ Spiel um Platz 5 (Plätze 1–6)</option>
                        <option value={8}>+ Spiel um Platz 7 (Plätze 1–8)</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      K.-o.-Spielrunde
                    </label>
                    <div className="relative">
                      <select
                        value={stage.bracketSize ?? 4}
                        disabled={locked}
                        onChange={(e) => {
                          const size = Number(e.target.value);
                          const opt = KNOCKOUT_ROUND_OPTIONS.find((o) => o.value === size);
                          updateStage(idx, {
                            bracketSize: size,
                            roundName: opt?.title || stage.roundName,
                            name: opt?.title || stage.name,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 font-medium appearance-none pr-7 cursor-pointer disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                      >
                        {KNOCKOUT_ROUND_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Unplayed Stage */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500">
          Weitere Phase anfügen{!hasGroupStage ? '' : ' (ungespielt)'}:
        </span>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => addStage('knockout')}
            className="min-h-[38px] px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[var(--color-primary)] text-slate-700 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-slate-500" />
            <span>K.-o.-Runde</span>
          </button>
          <button
            type="button"
            onClick={() => addStage('finals_day')}
            className="min-h-[38px] px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[var(--color-primary)] text-slate-700 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-slate-500" />
            <span>Finaltag / Event</span>
          </button>
        </div>
      </div>
    </div>
  );
};
