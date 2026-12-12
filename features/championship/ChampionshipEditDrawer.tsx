import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Check, AlertTriangle, Settings, Calendar, Users } from 'lucide-react';
import {
  Participant,
  TieBreakRuleType,
  TournamentInstance,
  TournamentStageConfig,
  WithdrawalRuleType,
} from '../../types/championship';
import { User } from '../../types';
import { saveChampionshipTournament } from '../../services/championshipService';
import { reconcileTournamentEdits } from '../../utils/championshipLifecycle';
import { EditBasicsSection } from './edit/EditBasicsSection';
import { EditStagesSection } from './edit/EditStagesSection';
import { EditParticipantsSection } from './edit/EditParticipantsSection';

type EditDrawerTab = 'basics' | 'stages' | 'participants';

interface ChampionshipEditDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  tournament: TournamentInstance | null;
  clubId: string;
  currentUser: User | null;
  users: Record<string, User>;
  onSaved?: (updated: TournamentInstance) => void;
  initialTab?: EditDrawerTab;
}

export const ChampionshipEditDrawer: React.FC<ChampionshipEditDrawerProps> = ({
  isOpen,
  onClose,
  tournament,
  clubId,
  currentUser,
  users,
  onSaved,
  initialTab = 'basics',
}) => {
  const [activeTab, setActiveTab] = useState<EditDrawerTab>(initialTab);
  const [title, setTitle] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [useRankings, setUseRankings] = useState<boolean>(false);
  const [tieBreakRule, setTieBreakRule] = useState<TieBreakRuleType>('head_to_head');
  const [withdrawalRule, setWithdrawalRule] = useState<WithdrawalRuleType>(
    'keep_played_walkover_open'
  );
  const [stages, setStages] = useState<TournamentStageConfig[]>([]);
  const [stageDeadlines, setStageDeadlines] = useState<Record<string, string>>({});
  const [stageDeadlineTypes, setStageDeadlineTypes] = useState<
    Record<string, 'deadline' | 'date'>
  >({});
  const [participants, setParticipants] = useState<Participant[]>([]);

  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isAnimatingIn, setIsAnimatingIn] = useState<boolean>(false);
  const [isClosing, setIsClosing] = useState<boolean>(false);

  // Initialize complete form state defensively whenever opened
  useEffect(() => {
    if (isOpen && tournament) {
      setActiveTab(initialTab);
      setTitle(tournament.title || '');
      setStartDate(tournament.startDate || '');
      setEndDate(tournament.endDate || '');
      setUseRankings(Boolean(tournament.useRankings));
      setTieBreakRule(tournament.tieBreakRule || 'head_to_head');
      setWithdrawalRule(tournament.withdrawalRule || 'keep_played_walkover_open');
      setStages(JSON.parse(JSON.stringify(tournament.stages || [])));
      setStageDeadlines({ ...(tournament.stageDeadlines || {}) });
      setStageDeadlineTypes({ ...(tournament.stageDeadlineTypes || {}) });
      setParticipants(JSON.parse(JSON.stringify(tournament.participants || [])));
      setError(null);
      setIsClosing(false);
      const timer = setTimeout(() => setIsAnimatingIn(true), 20);
      return () => clearTimeout(timer);
    } else {
      setIsAnimatingIn(false);
      setIsClosing(false);
    }
  }, [isOpen, tournament?.id, initialTab]);

  const handleClose = () => {
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 220);
  };

  if (!isOpen || !tournament) {
    return null;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Bitte gib einen Namen für die Meisterschaft ein.');
      setActiveTab('basics');
      return;
    }
    if (stages.length === 0) {
      setError('Eine Meisterschaft benötigt mindestens eine Spielphase.');
      setActiveTab('stages');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const actorName =
        currentUser?.firstName && currentUser?.lastName
          ? `${currentUser.firstName} ${currentUser.lastName}`
          : currentUser?.name || 'Administrator';

      const updated = reconcileTournamentEdits({
        original: tournament,
        draft: {
          title,
          startDate,
          endDate,
          useRankings,
          tieBreakRule,
          withdrawalRule,
          stages,
          stageDeadlines,
          stageDeadlineTypes,
          participants,
        },
        actor: {
          id: currentUser?.id || 'admin',
          name: actorName,
          role: 'admin',
        },
        users,
      });

      await saveChampionshipTournament(clubId, updated);
      onSaved?.(updated);
      handleClose();
    } catch (err: any) {
      setError(err?.message || 'Speichern der Änderungen fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const withdrawnCount = participants.filter((p) => p.withdrawn).length;

  const drawerContent = (
    <div
      className="fixed inset-0 z-[99999] top-0 left-0 right-0 bottom-0 m-0 p-0 flex justify-end bg-slate-900/60 backdrop-blur-[2px] transition-opacity"
      onClick={handleClose}
      style={{
        opacity: !isAnimatingIn || isClosing ? 0 : 1,
        transitionDuration: isClosing ? '200ms' : '250ms',
        transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        pointerEvents: isClosing ? 'none' : 'auto',
      }}
    >
      <div
        className="w-full sm:w-[540px] max-w-[100vw] h-full h-screen top-0 bottom-0 m-0 bg-white shadow-2xl flex flex-col transform transition-transform pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: !isAnimatingIn || isClosing ? 'translateX(100%)' : 'translateX(0)',
          transitionDuration: isClosing ? '200ms' : '250ms',
          transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {/* Header */}
        <div className="bg-[var(--color-primary)] p-4 px-5 text-white flex justify-between items-start relative shrink-0 shadow-md overflow-hidden">
          <div className="relative z-10 min-w-0 pr-4">
            <div className="text-[11px] uppercase font-bold tracking-widest text-white/80">
              Meisterschaft bearbeiten
            </div>
            <h2 className="text-lg font-bold tracking-tight text-white mt-0.5 truncate">
              {title || tournament.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="relative z-10 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:bg-white/30 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            title="Schließen"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('basics')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'basics'
                ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Grunddaten</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('stages')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'stages'
                ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Phasen &amp; Daten</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('participants')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'participants'
                ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Rückzug{withdrawnCount > 0 ? ` (${withdrawnCount})` : ''}
            </span>
          </button>
        </div>

        {/* Form Body + Footer */}
        <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {error && (
              <div className="p-3 bg-rose-50 text-rose-900 border border-rose-200 rounded-xl text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {activeTab === 'basics' && (
              <EditBasicsSection
                title={title}
                onChangeTitle={setTitle}
                startDate={startDate}
                onChangeStartDate={setStartDate}
                endDate={endDate}
                onChangeEndDate={setEndDate}
                useRankings={useRankings}
                onChangeUseRankings={setUseRankings}
                tieBreakRule={tieBreakRule}
                onChangeTieBreakRule={setTieBreakRule}
                withdrawalRule={withdrawalRule}
                onChangeWithdrawalRule={setWithdrawalRule}
              />
            )}

            {activeTab === 'stages' && (
              <EditStagesSection
                stages={stages}
                originalMatches={tournament.matches || []}
                stageDeadlines={stageDeadlines}
                stageDeadlineTypes={stageDeadlineTypes}
                onChangeStages={setStages}
                onChangeDeadline={(stageId, val) =>
                  setStageDeadlines((prev) => ({ ...prev, [stageId]: val }))
                }
                onChangeDeadlineType={(stageId, mode) =>
                  setStageDeadlineTypes((prev) => ({ ...prev, [stageId]: mode }))
                }
              />
            )}

            {activeTab === 'participants' && (
              <EditParticipantsSection
                participants={participants}
                groups={tournament.groups || []}
                matches={tournament.matches || []}
                withdrawalRule={withdrawalRule}
                users={users}
                onChangeParticipants={setParticipants}
              />
            )}
          </div>

          <div className="p-4 px-5 bg-white border-t border-slate-200 shrink-0">
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-[var(--color-primary)] hover:opacity-95 active:scale-[0.99] text-white font-semibold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Speichert...' : 'Änderungen speichern'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(drawerContent, document.body);
};
