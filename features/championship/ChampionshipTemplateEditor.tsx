import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Check,
  Lock,
  Copy,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
} from 'lucide-react';
import {
  TournamentTemplate,
  TournamentStageConfig,
  DisciplineType,
  TieBreakRuleType,
  WithdrawalRuleType,
  StageType,
} from '../../types/championship';
import { saveChampionshipTemplate } from '../../services/championshipService';

const normalizeStages = (rawStages?: TournamentStageConfig[]): TournamentStageConfig[] => {
  if (!rawStages || rawStages.length === 0) {
    return [
      {
        id: 'stage_group_1',
        name: 'Gruppenphase',
        type: 'group',
        order: 0,
        groupCount: 2,
        playersPerGroup: 4,
        advancingPerGroup: 2,
        roundName: '',
        bracketSize: 4,
        isFinalsDay: false,
      },
      {
        id: 'stage_ko_2',
        name: 'Halbfinale',
        type: 'knockout',
        order: 1,
        bracketSize: 4,
        roundName: 'Halbfinale',
        groupCount: 2,
        playersPerGroup: 4,
        advancingPerGroup: 2,
        isFinalsDay: false,
      },
    ];
  }
  return rawStages.map((s, idx) => ({
    ...s,
    order: idx,
    name:
      s.name ||
      (s.type === 'group'
        ? `Phase ${idx + 1}: Gruppenphase`
        : s.type === 'finals_day'
        ? 'Finaltag / Endspiele'
        : `Phase ${idx + 1}: K.-o.-Endrunde`),
    type: s.type || (s.isFinalsDay ? 'finals_day' : 'group'),
    groupCount: s.groupCount ?? 2,
    playersPerGroup: s.playersPerGroup ?? 4,
    advancingPerGroup: s.advancingPerGroup ?? 2,
    bracketSize: s.bracketSize ?? 4,
    placementMatchesMaxRank:
      s.placementMatchesMaxRank ?? (s.type === 'finals_day' ? (s.bracketSize === 4 ? 4 : 2) : undefined),
    roundName:
      s.roundName ||
      (s.type === 'finals_day'
        ? 'Großes Finale & Platzierungsspiele'
        : s.type === 'knockout'
        ? 'Halbfinale & Finale'
        : ''),
    isFinalsDay: s.type === 'finals_day' || !!s.isFinalsDay,
  }));
};

const KNOCKOUT_ROUND_OPTIONS = [
  { value: 16, title: 'Achtelfinale', label: 'Achtelfinale (16 Spieler / 8 Matches)' },
  { value: 8, title: 'Viertelfinale', label: 'Viertelfinale (8 Spieler / 4 Matches)' },
  { value: 4, title: 'Halbfinale', label: 'Halbfinale (4 Spieler / 2 Matches)' },
  { value: 2, title: 'Finale', label: 'Finale (2 Spieler / 1 Match)' },
];

interface ChampionshipTemplateEditorProps {
  clubId: string;
  templateToEdit?: TournamentTemplate | null;
  onBack: () => void;
  onSaved?: (savedTemplate: TournamentTemplate) => void;
}

export const ChampionshipTemplateEditor: React.FC<ChampionshipTemplateEditorProps> = ({
  clubId,
  templateToEdit,
  onBack,
  onSaved,
}) => {
  const isEditing = !!templateToEdit;
  const isLocked = !!templateToEdit?.isLocked;

  const [title, setTitle] = useState<string>(templateToEdit?.title || '');
  const [discipline, setDiscipline] = useState<DisciplineType>(templateToEdit?.discipline || 'singles');
  const [tieBreakRule, setTieBreakRule] = useState<TieBreakRuleType>(
    templateToEdit?.tieBreakRule || 'head_to_head'
  );
  const [withdrawalRule, setWithdrawalRule] = useState<WithdrawalRuleType>(
    templateToEdit?.withdrawalRule || 'keep_played_walkover_open'
  );
  const [stages, setStages] = useState<TournamentStageConfig[]>(() =>
    normalizeStages(templateToEdit?.stages)
  );

  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (templateToEdit) {
      setTitle(templateToEdit.title || '');
      setDiscipline(templateToEdit.discipline || 'singles');
      setTieBreakRule(templateToEdit.tieBreakRule || 'head_to_head');
      setWithdrawalRule(templateToEdit.withdrawalRule || 'keep_played_walkover_open');
      setStages(normalizeStages(templateToEdit.stages));
    } else {
      setTitle('Neue Vereinsmeisterschaft Vorlage');
      setDiscipline('singles');
      setTieBreakRule('head_to_head');
      setWithdrawalRule('keep_played_walkover_open');
      setStages(normalizeStages());
    }
    setError(null);
  }, [templateToEdit]);

  const handleMoveStage = (index: number, direction: 'up' | 'down') => {
    if (isLocked) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= stages.length) return;

    const newStages = [...stages];
    const temp = newStages[index];
    newStages[index] = newStages[targetIndex];
    newStages[targetIndex] = temp;

    setStages(newStages.map((s, idx) => ({ ...s, order: idx })));
  };

  const handleAddStage = (type: StageType) => {
    if (isLocked) return;
    const newStageId = `stage_${type}_${Date.now()}`;
    const newOrder = stages.length;

    if (type === 'group') {
      setStages([
        ...stages,
        {
          id: newStageId,
          name: stages.length === 0 ? 'Gruppenphase' : `Gruppenphase ${stages.length + 1}`,
          type: 'group',
          order: newOrder,
          groupCount: 2,
          playersPerGroup: 4,
          advancingPerGroup: 2,
          isFinalsDay: false,
        },
      ]);
    } else if (type === 'finals_day') {
      setStages([
        ...stages,
        {
          id: newStageId,
          name: 'Endrunde / Finaltag',
          type: 'finals_day',
          order: newOrder,
          bracketSize: 4,
          placementMatchesMaxRank: 4,
          roundName: 'Großes Finale & Platzierungsspiele',
          isFinalsDay: true,
        },
      ]);
    } else {
      setStages([
        ...stages,
        {
          id: newStageId,
          name: 'Halbfinale',
          type: 'knockout',
          order: newOrder,
          bracketSize: 4,
          roundName: 'Halbfinale',
          isFinalsDay: false,
        },
      ]);
    }
  };

  const handleRemoveStage = (index: number) => {
    if (isLocked) return;
    if (stages.length <= 1) {
      setError('Eine Vorlage muss mindestens eine Spielphase enthalten.');
      return;
    }
    const updated = stages.filter((_, idx) => idx !== index).map((s, idx) => ({ ...s, order: idx }));
    setStages(updated);
  };

  const handleUpdateStage = (index: number, patch: Partial<TournamentStageConfig>) => {
    if (isLocked) return;
    setStages((prev) => prev.map((s, idx) => (idx === index ? { ...s, ...patch } : s)));
  };

  const getTotalPreliminaryParticipants = () => {
    const firstGroupStage = stages.find((s) => s.type === 'group');
    if (firstGroupStage) {
      return (firstGroupStage.groupCount || 2) * (firstGroupStage.playersPerGroup || 4);
    }
    const firstKoStage = stages.find((s) => s.type === 'knockout');
    if (firstKoStage) {
      return firstKoStage.bracketSize || 8;
    }
    return 8;
  };

  const getFinalsDayPlacementOptions = () => {
    const total = getTotalPreliminaryParticipants();
    const maxEven = Math.max(2, total % 2 === 0 ? total : total - 1);
    const options: { value: number; label: string; matchesCount: number }[] = [
      { value: 2, label: 'Nur Finale (Platz 1 & 2)', matchesCount: 1 },
    ];

    for (let r = 4; r <= maxEven; r += 2) {
      const matchForRank = r - 1;
      options.push({
        value: r,
        label: `+ Spiel um Platz ${matchForRank} (Plätze 1 bis ${r})`,
        matchesCount: r / 2,
      });
    }

    return options;
  };

  const handleKnockoutSizeChange = (stageIndex: number, newSize: number) => {
    const opt = KNOCKOUT_ROUND_OPTIONS.find((o) => o.value === newSize);
    const newTitle = opt ? opt.title : 'K.-o.-Runde';
    handleUpdateStage(stageIndex, {
      bracketSize: newSize,
      name: newTitle,
      roundName: newTitle,
    });
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isLocked) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Bitte gib einen aussagekräftigen Titel für die Vorlage ein.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (stages.length === 0) {
      setError('Bitte definiere mindestens eine Spielphase (z. B. Gruppenphase oder K.-o.-Runde).');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const templateId = templateToEdit?.id || `tpl_${Date.now()}`;
      const payload: TournamentTemplate = {
        id: templateId,
        tenantId: clubId,
        title: trimmedTitle,
        discipline,
        stages: stages.map((s, idx) => ({
          ...s,
          order: idx,
          name:
            s.name.trim() ||
            (s.type === 'group'
              ? `Gruppenphase ${idx + 1}`
              : s.type === 'finals_day'
              ? 'Finaltag'
              : 'K.-o.-Runde'),
          type: s.type || (s.isFinalsDay ? 'finals_day' : 'knockout'),
          groupCount: s.type === 'group' ? Number(s.groupCount) || 2 : undefined,
          playersPerGroup: s.type === 'group' ? Number(s.playersPerGroup) || 4 : undefined,
          advancingPerGroup: s.type === 'group' ? Number(s.advancingPerGroup) || 2 : undefined,
          bracketSize:
            s.type === 'knockout' || s.type === 'finals_day' ? Number(s.bracketSize) || 2 : undefined,
          roundName:
            s.type === 'knockout' || s.type === 'finals_day' ? s.roundName || 'Endrunde' : undefined,
          placementMatchesMaxRank:
            s.type === 'finals_day' ? Number(s.placementMatchesMaxRank) || 4 : undefined,
          isFinalsDay: s.type === 'finals_day' || !!s.isFinalsDay,
        })),
        tieBreakRule,
        withdrawalRule,
        matchFormat: {
          setsToWin: 2,
          tiebreakAt: 6,
          championsTiebreakFinalSet: true,
        },
        isLocked: false,
        status: templateToEdit?.status || 'active',
        deletedAt: templateToEdit?.deletedAt ?? null,
        createdAt: templateToEdit?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveChampionshipTemplate(clubId, payload);
      if (onSaved) onSaved(payload);
    } catch (err: any) {
      console.error('[ChampionshipTemplateEditor] Fehler beim Speichern:', err);
      let msg = 'Fehler beim Speichern der Vorlage.';
      if (typeof err?.message === 'string') {
        try {
          const parsed = JSON.parse(err.message);
          if (parsed.error?.includes('insufficient permissions')) {
            msg = 'Berechtigungsfehler: Bitte stellen Sie sicher, dass Sie als Administrator angemeldet sind.';
          } else if (parsed.error) {
            msg = `Fehler beim Speichern: ${parsed.error}`;
          }
        } catch {
          msg = err.message;
        }
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateFromLocked = async () => {
    if (!templateToEdit) return;
    setSaving(true);
    try {
      const duplicated: TournamentTemplate = {
        ...templateToEdit,
        id: `tpl_${Date.now()}`,
        title: `${templateToEdit.title} (Kopie)`,
        isLocked: false,
        status: 'active',
        deletedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveChampionshipTemplate(clubId, duplicated);
      if (onSaved) onSaved(duplicated);
    } catch (err: any) {
      console.error('[ChampionshipTemplateEditor] Fehler beim Duplizieren:', err);
      let msg = 'Kopieren fehlgeschlagen.';
      if (typeof err?.message === 'string') {
        try {
          const parsed = JSON.parse(err.message);
          if (parsed.error) msg = `Fehler beim Kopieren: ${parsed.error}`;
        } catch {
          msg = err.message;
        }
      }
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const getPipelineTransitionInfo = (
    stageA: TournamentStageConfig,
    stageB: TournamentStageConfig,
    idxA: number
  ) => {
    if (stageA.type === 'group' && (stageB.type === 'knockout' || stageB.type === 'finals_day' || stageB.isFinalsDay)) {
      const groupCount = stageA.groupCount || 2;
      const advancingPerGroup = stageA.advancingPerGroup || 2;
      const advancingPlayers = groupCount * advancingPerGroup;

      const isFinalsB = stageB.type === 'finals_day' || !!stageB.isFinalsDay;
      const bracketSize = isFinalsB
        ? stageB.placementMatchesMaxRank ?? (stageB.bracketSize || 4)
        : stageB.bracketSize || 4;
      const isExact = advancingPlayers === bracketSize;

      return {
        isExact,
        message: isExact
          ? `${advancingPlayers} Qualifikanten passen exakt ins ${bracketSize}er Feld.`
          : advancingPlayers < bracketSize
          ? `${advancingPlayers} Qualifikanten aus Phase ${idxA + 1}, aber ${bracketSize}er Feld (Freilose nötig).`
          : `${advancingPlayers} Qualifikanten aus Phase ${idxA + 1} überschreiten das ${bracketSize}er Feld.`,
      };
    }

    if (
      (stageA.type === 'knockout' || stageA.type === 'finals_day') &&
      (stageB.type === 'knockout' || stageB.type === 'finals_day' || stageB.isFinalsDay)
    ) {
      const playerCountA = stageA.bracketSize || 4;
      const matchCountA = Math.max(1, Math.floor(playerCountA / 2));
      const winnersCountA = matchCountA;
      const isFinalsB = stageB.type === 'finals_day' || !!stageB.isFinalsDay;

      if (isFinalsB) {
        const placementMaxRank = stageB.placementMatchesMaxRank ?? (stageB.bracketSize === 2 ? 2 : 4);
        if (placementMaxRank >= 4 || stageB.bracketSize === 4) {
          const isExact = playerCountA === 4 || matchCountA === 2;
          return {
            isExact,
            message: isExact
              ? `Sieger & Verlierer aus Phase ${idxA + 1} belegen beide Finaltag-Matches.`
              : `Teilnehmerzahl aus Phase ${idxA + 1} passt nicht zum Finaltag.`,
          };
        }
        const isExact = winnersCountA === 2;
        return {
          isExact,
          message: isExact
            ? `${winnersCountA} Sieger bestreiten das Finale.`
            : `${winnersCountA} Sieger treffen auf das Finale.`,
        };
      }

      const playerCountB = stageB.bracketSize || 2;
      const isExact = winnersCountA === playerCountB;
      return {
        isExact,
        message: isExact
          ? `${winnersCountA} Sieger ziehen in Phase ${idxA + 2} ein.`
          : `${winnersCountA} Sieger aus Phase ${idxA + 1} treffen auf ein ${playerCountB}er Feld.`,
      };
    }

    return {
      isExact: true,
      message: '',
    };
  };

  const getPipelineValidation = () => {
    if (stages.length === 0) return null;
    const issues: string[] = [];

    for (let i = 0; i < stages.length - 1; i++) {
      const trans = getPipelineTransitionInfo(stages[i], stages[i + 1], i);
      if (!trans.isExact) {
        issues.push(trans.message);
      }
    }

    return {
      isConsistent: issues.length === 0,
      text:
        issues.length === 0
          ? 'Phasenübergänge schlüssig'
          : issues[0] || 'Phasenübergang prüfen',
    };
  };

  const pipelineValidation = getPipelineValidation();

  return (
    <form onSubmit={handleSave} className="w-full space-y-4 animate-in fade-in duration-200">
      {/* Top Header & Single Action Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 font-semibold text-[13px] transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
            title="Zurück zur Vorlagenübersicht"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Zurück</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base font-bold text-slate-900 tracking-tight truncate">
              {isLocked
                ? 'Turniervorlage ansehen'
                : isEditing
                ? 'Turniervorlage bearbeiten'
                : 'Neue Turniervorlage'}
            </h2>
            {isLocked && (
              <span
                title="Vorlage wird in Meisterschaften verwendet und ist schreibgeschützt"
                className="text-slate-400 shrink-0"
              >
                <Lock className="w-4 h-4" />
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-2 text-[13px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            Abbrechen
          </button>

          {!isLocked ? (
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-[var(--color-primary)] hover:opacity-90 active:scale-95 text-white font-bold text-[13px] rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Speichert...' : 'Vorlage speichern'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDuplicateFromLocked}
              disabled={saving}
              className="px-4 py-2 bg-[var(--color-primary)] hover:opacity-90 text-white font-bold text-[13px] rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Als neue Vorlage duplizieren</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Locked Notice */}
      {isLocked && (
        <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2.5 text-[13px] text-slate-600">
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            Diese Vorlage ist in Meisterschaften aktiv und schreibgeschützt. Erstelle eine Kopie, um sie anzupassen.
          </span>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="px-3.5 py-2.5 bg-rose-50 text-rose-800 border border-rose-200 rounded-xl text-[13px] font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Grunddaten */}
        <div className="lg:col-span-4 lg:sticky lg:top-4 bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 pb-2.5 border-b border-slate-100">
            Grunddaten
          </h3>

          <div className="space-y-3">
            <div>
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                Titel der Vorlage <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={title || ''}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLocked}
                placeholder="z. B. Herreneinzel (Gruppen & K.-o.)"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:bg-slate-100 disabled:text-slate-500"
                required
              />
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                Disziplin
              </label>
              <div className="relative">
                <select
                  value={discipline}
                  onChange={(e) => setDiscipline(e.target.value as DisciplineType)}
                  disabled={isLocked}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:bg-slate-100 disabled:text-slate-500 cursor-pointer appearance-none pr-8"
                >
                  <option value="singles">Einzel (1 vs. 1)</option>
                  <option value="doubles">Doppel (2 vs. 2)</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                Regel bei Punktgleichstand
              </label>
              <div className="relative">
                <select
                  value={tieBreakRule}
                  onChange={(e) => setTieBreakRule(e.target.value as TieBreakRuleType)}
                  disabled={isLocked}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:bg-slate-100 disabled:text-slate-500 cursor-pointer appearance-none pr-8"
                >
                  <option value="head_to_head">Direkter Vergleich</option>
                  <option value="set_difference">Satz- &amp; Spieledifferenz</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-slate-700 mb-1">
                Wertung bei Spielerrückzug
              </label>
              <div className="relative">
                <select
                  value={withdrawalRule}
                  onChange={(e) => setWithdrawalRule(e.target.value as WithdrawalRuleType)}
                  disabled={isLocked}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:bg-slate-100 disabled:text-slate-500 cursor-pointer appearance-none pr-8"
                >
                  <option value="keep_played_walkover_open">Gespielte behalten · Offene 6:0 / 6:0 w/o</option>
                  <option value="annul_all_walkover">Alle Spiele als 6:0 / 6:0 w/o werten</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                {withdrawalRule === 'annul_all_walkover'
                  ? 'Auch bereits ausgetragene Partien des zurückgezogenen Spielers werden auf 6:0, 6:0 (w/o) gesetzt.'
                  : 'Bereits gespielte Ergebnisse bleiben erhalten; nur offene Spiele werden 6:0, 6:0 (w/o) gewertet.'}
              </p>
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 text-xs text-slate-400">
            Satzformat: Best of 3 · Match-Tiebreak im 3. Satz
          </div>
        </div>

        {/* Right Column: Phasenpipeline */}
        <div className="lg:col-span-8 bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Phasenpipeline</h3>

            {pipelineValidation && (
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  pipelineValidation.isConsistent
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
                    : 'bg-amber-50 text-amber-800 border border-amber-200/70'
                }`}
              >
                {pipelineValidation.isConsistent ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
                <span>{pipelineValidation.text}</span>
              </div>
            )}
          </div>

          {/* Stages */}
          <div className="space-y-1">
            {stages.map((stage, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === stages.length - 1;
              const nextStage = !isLast ? stages[idx + 1] : null;
              const transitionInfo = nextStage ? getPipelineTransitionInfo(stage, nextStage, idx) : null;

              return (
                <div key={stage.id || idx}>
                  <div className="bg-slate-50/70 border border-slate-200/90 rounded-xl p-3.5 space-y-3">
                    {/* Phase Header */}
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                      <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap sm:flex-nowrap">
                        <span className="text-[13px] font-bold text-slate-400 tabular-nums shrink-0 w-4">
                          {idx + 1}.
                        </span>

                        <input
                          type="text"
                          value={stage.name || ''}
                          onChange={(e) => handleUpdateStage(idx, { name: e.target.value })}
                          disabled={isLocked}
                          placeholder="Phasenname (z. B. Vorrunde)"
                          className="font-bold text-sm text-slate-900 bg-white border border-slate-200 rounded-lg px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] disabled:bg-transparent disabled:border-transparent min-w-[160px] flex-1 max-w-xs"
                        />

                        <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                          {stage.type === 'group'
                            ? 'Gruppenphase'
                            : stage.type === 'finals_day'
                            ? 'Finaltag / Event'
                            : 'K.-o.-Runde'}
                        </span>
                      </div>

                      {!isLocked && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveStage(idx, 'up')}
                            disabled={isFirst}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="Phase nach oben verschieben"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveStage(idx, 'down')}
                            disabled={isLast}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="Phase nach unten verschieben"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>

                          {stages.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveStage(idx)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer ml-0.5"
                              title="Phase entfernen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Stage Fields */}
                    {stage.type === 'group' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Anzahl Gruppen
                          </label>
                          <div className="relative">
                            <select
                              value={stage.groupCount || 2}
                              onChange={(e) =>
                                handleUpdateStage(idx, { groupCount: Number(e.target.value) })
                              }
                              disabled={isLocked}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] text-slate-800 font-medium appearance-none pr-7 cursor-pointer"
                            >
                              <option value={1}>1 Gruppe</option>
                              <option value={2}>2 Gruppen (A &amp; B)</option>
                              <option value={4}>4 Gruppen (A bis D)</option>
                              <option value={8}>8 Gruppen (A bis H)</option>
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Spieler pro Gruppe (Soll)
                          </label>
                          <input
                            type="number"
                            min={2}
                            max={16}
                            value={stage.playersPerGroup ?? 4}
                            onChange={(e) =>
                              handleUpdateStage(idx, {
                                playersPerGroup: e.target.value === '' ? 4 : Number(e.target.value),
                              })
                            }
                            disabled={isLocked}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] text-slate-800 font-medium tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Weiterkommende je Gruppe
                          </label>
                          <div className="relative">
                            <select
                              value={stage.advancingPerGroup ?? 2}
                              onChange={(e) =>
                                handleUpdateStage(idx, { advancingPerGroup: Number(e.target.value) })
                              }
                              disabled={isLocked}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] text-slate-800 font-medium appearance-none pr-7 cursor-pointer"
                            >
                              <option value={1}>Top 1 (Nur Sieger)</option>
                              <option value={2}>Top 2 (Platz 1 &amp; 2)</option>
                              <option value={3}>Top 3</option>
                              <option value={4}>Top 4</option>
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                      </div>
                    ) : stage.type === 'finals_day' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">
                            Ausspielung der Plätze bis:
                          </label>
                          <div className="relative">
                            <select
                              value={stage.placementMatchesMaxRank ?? (stage.bracketSize === 2 ? 2 : 4)}
                              onChange={(e) => {
                                const newRank = Number(e.target.value);
                                handleUpdateStage(idx, {
                                  placementMatchesMaxRank: newRank,
                                  bracketSize: newRank,
                                });
                              }}
                              disabled={isLocked}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] text-slate-800 font-medium appearance-none pr-7 cursor-pointer"
                            >
                              {getFinalsDayPlacementOptions().map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>

                        {(() => {
                          const currentMaxRank =
                            stage.placementMatchesMaxRank ?? (stage.bracketSize === 2 ? 2 : 4);
                          const totalMatches = Math.max(1, Math.floor(currentMaxRank / 2));
                          return (
                            <div className="text-xs text-slate-500 pb-1.5 tabular-nums">
                              {totalMatches} {totalMatches === 1 ? 'Match' : 'Matches'} am Finaltag (Plätze 1–{currentMaxRank})
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <div className="max-w-sm">
                        <label className="block text-xs font-semibold text-slate-600 mb-1">
                          K.-o.-Spielrunde
                        </label>
                        <div className="relative">
                          <select
                            value={stage.bracketSize ?? 4}
                            onChange={(e) => handleKnockoutSizeChange(idx, Number(e.target.value))}
                            disabled={isLocked}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] text-slate-800 font-medium appearance-none pr-7 cursor-pointer"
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

                  {/* Compact Connector */}
                  {!isLast && (
                    <div className="py-1 flex items-center justify-center gap-1.5 text-xs">
                      <ArrowDown
                        className={`w-3.5 h-3.5 shrink-0 ${
                          transitionInfo && !transitionInfo.isExact ? 'text-amber-600' : 'text-slate-300'
                        }`}
                      />
                      {transitionInfo && !transitionInfo.isExact && (
                        <span className="text-amber-700 font-medium">{transitionInfo.message}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Compact Add-Phase Bar */}
          {!isLocked && (
            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-slate-500">Phase hinzufügen:</span>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddStage('group')}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[var(--color-primary)] text-slate-700 text-[13px] font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>Gruppenphase</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAddStage('knockout')}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[var(--color-primary)] text-slate-700 text-[13px] font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>K.-o.-Runde</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAddStage('finals_day')}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[var(--color-primary)] text-slate-700 text-[13px] font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-500" />
                  <span>Finaltag / Event</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </form>
  );
};
