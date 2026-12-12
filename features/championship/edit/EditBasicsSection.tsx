import React from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { TieBreakRuleType, WithdrawalRuleType } from '../../../types/championship';

interface EditBasicsSectionProps {
  title: string;
  onChangeTitle: (value: string) => void;
  startDate: string;
  onChangeStartDate: (value: string) => void;
  endDate: string;
  onChangeEndDate: (value: string) => void;
  useRankings: boolean;
  onChangeUseRankings: (value: boolean) => void;
  tieBreakRule: TieBreakRuleType;
  onChangeTieBreakRule: (rule: TieBreakRuleType) => void;
  withdrawalRule: WithdrawalRuleType;
  onChangeWithdrawalRule: (rule: WithdrawalRuleType) => void;
}

export const EditBasicsSection: React.FC<EditBasicsSectionProps> = ({
  title,
  onChangeTitle,
  startDate,
  onChangeStartDate,
  endDate,
  onChangeEndDate,
  useRankings,
  onChangeUseRankings,
  tieBreakRule,
  onChangeTieBreakRule,
  withdrawalRule,
  onChangeWithdrawalRule,
}) => {
  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          Name der Meisterschaft <span className="text-rose-500">*</span>
        </label>
        <input
          type="text"
          value={title || ''}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder="z. B. Vereinsmeisterschaft Sommer 2026"
          className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]"
          required
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Startdatum
          </label>
          <input
            type="date"
            value={startDate || ''}
            onChange={(e) => onChangeStartDate(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Enddatum
          </label>
          <input
            type="date"
            value={endDate || ''}
            onChange={(e) => onChangeEndDate(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] tabular-nums"
          />
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
        <div>
          <span className="text-xs font-semibold text-slate-800 block">
            Rangliste berücksichtigen
          </span>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            Zeigt neben den Spielern die aktuelle Vereinsposition (#1, #2, ...) an.
          </span>
        </div>
        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={Boolean(useRankings)}
            onChange={(e) => onChangeUseRankings(e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--color-primary)]" />
        </label>
      </div>

      <div className="pt-3 border-t border-slate-100 space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Regel bei Punktgleichstand
          </label>
          <div className="relative">
            <select
              value={tieBreakRule}
              onChange={(e) => onChangeTieBreakRule(e.target.value as TieBreakRuleType)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] cursor-pointer appearance-none pr-8"
            >
              <option value="head_to_head">Direkter Vergleich</option>
              <option value="set_difference">Satz- &amp; Spieledifferenz</option>
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Wertung bei Spielerrückzug
          </label>
          <div className="relative">
            <select
              value={withdrawalRule}
              onChange={(e) => onChangeWithdrawalRule(e.target.value as WithdrawalRuleType)}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] cursor-pointer appearance-none pr-8"
            >
              <option value="keep_played_walkover_open">
                Gespielte behalten · Offene 6:0 / 6:0 w/o
              </option>
              <option value="annul_all_walkover">
                Bereits gespielte annullieren · Alle 6:0 / 6:0 w/o
              </option>
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 flex items-start gap-1.5 leading-snug">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              {withdrawalRule === 'annul_all_walkover'
                ? 'Alle Partien eines zurückgezogenen Spielers (auch bereits gespielte) werden einheitlich mit 6:0, 6:0 w/o für den Gegner gewertet.'
                : 'Bereits ausgetragene Partien bleiben bestehen; nur noch offene Spiele eines zurückgezogenen Spielers werden mit 6:0, 6:0 w/o gewertet.'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
