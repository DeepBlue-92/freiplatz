import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Trophy,
  Clock,
  Settings,
  AlertCircle,
} from 'lucide-react';
import {
  TournamentInstance,
  TournamentTemplate,
  Match,
  MatchResult,
  ChampionshipAuditLogEntry,
} from '../../types/championship';
import {
  listenToChampionshipTemplates,
  listenToChampionshipTournaments,
  saveChampionshipTournament,
  purgeExpiredTrashTournaments,
  purgeExpiredTrashTemplates,
} from '../../services/championshipService';
import { listenToRankings } from '../../services/db';
import { propagateWinnersInTournament } from '../../utils/championshipCalculator';
import { canUserEditChampionshipMatch, isChampionshipAdmin } from '../../utils/championshipPermissions';
import { formatParticipantById } from '../../utils/championshipNameResolver';
import { ChampionshipGroupView } from './ChampionshipGroupView';
import { ChampionshipMatchCard } from './ChampionshipMatchCard';
import { ChampionshipResultModal } from './ChampionshipResultModal';
import { ChampionshipAdmin } from './ChampionshipAdmin';
import { ChampionshipBentoHeader, ChampionshipPhaseKey } from './ChampionshipBentoHeader';
import { ChampionshipPrintView } from './ChampionshipPrintView';
import { ChampionshipPrintModal } from './ChampionshipPrintModal';
import { ChampionshipEditDrawer } from './ChampionshipEditDrawer';
import { LoadingStateCard } from '../../components/common/LoadingStateCard';
import { User, RankingState } from '../../types';

interface ChampionshipHubProps {
  currentUser: User | null;
  clubId: string;
  users: Record<string, User>;
  rankings?: RankingState | null;
  onNavigateToReservations: () => void;
  onNavigateToAdmin?: () => void;
  initialAdminView?: boolean;
  clubName?: string;
  logoUrl?: string;
}

export const ChampionshipHub: React.FC<ChampionshipHubProps> = ({
  currentUser,
  clubId,
  users,
  rankings,
  onNavigateToReservations,
  onNavigateToAdmin,
  initialAdminView = false,
  clubName = 'Tennisclub',
  logoUrl,
}) => {
  const [tournaments, setTournaments] = useState<TournamentInstance[]>([]);
  const [templates, setTemplates] = useState<TournamentTemplate[]>([]);
  const [isLoadingTournaments, setIsLoadingTournaments] = useState<boolean>(true);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>('');
  const [activePhase, setActivePhase] = useState<ChampionshipPhaseKey>(
    initialAdminView ? 'admin' : 'groups'
  );
  const [selectedParticipantFilter, setSelectedParticipantFilter] = useState<string | null>(null);

  // Fallback real-time rankings listener if not provided as prop
  const [localRankings, setLocalRankings] = useState<RankingState | null>(null);

  // Result entry modal
  const [modalMatch, setModalMatch] = useState<Match | null>(null);
  const [isResultModalOpen, setIsResultModalOpen] = useState<boolean>(false);

  // Print & PDF Preview modal
  const [isPrintModalOpen, setIsPrintModalOpen] = useState<boolean>(false);

  // Admin tournament edit drawer
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState<boolean>(false);

  const isAdmin = isChampionshipAdmin(currentUser);

  // Listen to Firestore
  useEffect(() => {
    if (!clubId) {
      setIsLoadingTournaments(false);
      return;
    }

    setIsLoadingTournaments(true);

    const unsubTemplates = listenToChampionshipTemplates(clubId, (tpls) => {
      setTemplates(tpls);
      purgeExpiredTrashTemplates(clubId, tpls);
    });

    const unsubTournaments = listenToChampionshipTournaments(clubId, (tourns) => {
      setTournaments(tourns);
      setIsLoadingTournaments(false);
      purgeExpiredTrashTournaments(clubId, tourns);

      // Default selected tournament: first active tournament on the far left
      if (tourns.length > 0) {
        const visible = [...tourns]
          .filter((t) => t.status !== 'trash')
          .sort((a, b) => (a.status === 'archived' ? 1 : 0) - (b.status === 'archived' ? 1 : 0));
        if (visible.length > 0) {
          setSelectedTournamentId((prev) => {
            if (prev && visible.some((t) => t.id === prev)) {
              return prev;
            }
            return visible[0].id;
          });
        }
      }
    });

    const unsubRankings = listenToRankings(clubId, (r) => {
      setLocalRankings(r);
    });

    return () => {
      unsubTemplates();
      unsubTournaments();
      unsubRankings();
    };
  }, [clubId]);

  const effectiveRankings = rankings || localRankings;

  const activeTournaments = useMemo(() => {
    const visible = tournaments.filter((t) => t.status !== 'trash');
    return [...visible].sort(
      (a, b) => (a.status === 'archived' ? 1 : 0) - (b.status === 'archived' ? 1 : 0)
    );
  }, [tournaments]);

  const runningTournaments = useMemo(
    () => activeTournaments.filter((t) => t.status !== 'archived'),
    [activeTournaments]
  );

  const archivedTournaments = useMemo(
    () =>
      activeTournaments
        .filter((t) => t.status === 'archived')
        .sort((a, b) => {
          const da = new Date(b.updatedAt || b.startDate || b.createdAt || 0).getTime();
          const db = new Date(a.updatedAt || a.startDate || a.createdAt || 0).getTime();
          return da - db;
        }),
    [activeTournaments]
  );

  const activeTemplates = useMemo(
    () => templates.filter((t) => t.status !== 'trash'),
    [templates]
  );

  // Always default to first tournament on far left
  const currentTournament = useMemo(() => {
    if (activeTournaments.length === 0) return null;
    return activeTournaments.find((t) => t.id === selectedTournamentId) || activeTournaments[0];
  }, [activeTournaments, selectedTournamentId]);

  // Sync selectedTournamentId when tournaments arrive
  useEffect(() => {
    if (activeTournaments.length > 0) {
      if (!selectedTournamentId || !activeTournaments.some((t) => t.id === selectedTournamentId)) {
        setSelectedTournamentId(activeTournaments[0].id);
      }
    }
  }, [activeTournaments, selectedTournamentId]);

  // Dynamic stage tabs derived from currentTournament.stages
  const stageTabs = useMemo(() => {
    const sortedStages = [...(currentTournament?.stages || [])].sort((a, b) => a.order - b.order);
    if (sortedStages.length === 0) {
      return [
        { key: 'groups', num: 1, label: 'Gruppenphase', mobileLabel: 'Gruppen', stage: null },
        { key: 'semis', num: 2, label: 'Halbfinale', mobileLabel: 'Halbfinale', stage: null },
        { key: 'finals', num: 3, label: 'Endrunde', mobileLabel: 'Endrunde', stage: null },
      ];
    }
    let seenGroup = false;
    return sortedStages.map((stage, idx) => {
      let key = stage.id;
      if (stage.type === 'group' && !seenGroup) {
        key = 'groups';
        seenGroup = true;
      }
      const mobileLabel = stage.type === 'group' && stage.name === 'Gruppenphase'
        ? 'Gruppen'
        : stage.name;
      return {
        key,
        num: idx + 1,
        label: stage.name,
        mobileLabel,
        stage,
      };
    });
  }, [currentTournament]);

  // Keep activePhase aligned when switching tournaments or editing stages
  useEffect(() => {
    if (activePhase === 'admin' || stageTabs.length === 0) return;
    if (!stageTabs.some((t) => t.key === activePhase)) {
      setActivePhase(stageTabs[0].key);
    }
  }, [stageTabs, activePhase]);

  const activeStageTab = useMemo(
    () => stageTabs.find((t) => t.key === activePhase) || null,
    [stageTabs, activePhase]
  );

  const activeStageMatches = useMemo(() => {
    if (!currentTournament?.matches || !activeStageTab?.stage) return [];
    const targetStage = activeStageTab.stage;
    if (targetStage.type === 'group') return [];

    const directMatches = currentTournament.matches.filter((m) => m.stageId === targetStage.id);

    // Sort Großes Finale before Kleines Finale on finals_day
    if (targetStage.type === 'finals_day' || targetStage.isFinalsDay) {
      return [...directMatches].sort((a, b) => {
        const aGrand =
          (a.roundLabel || '').toLowerCase().includes('großes') || a.roundLabel === 'Finale';
        const bGrand =
          (b.roundLabel || '').toLowerCase().includes('großes') || b.roundLabel === 'Finale';
        if (aGrand && !bGrand) return -1;
        if (!aGrand && bGrand) return 1;
        return (a.matchNumberInStage || 0) - (b.matchNumberInStage || 0);
      });
    }

    return [...directMatches].sort((a, b) => (a.matchNumberInStage || 0) - (b.matchNumberInStage || 0));
  }, [currentTournament, activeStageTab]);

  // Save match result with transaction audit log
  const handleSaveResult = async (matchId: string, result: MatchResult) => {
    if (!currentTournament) return;

    const existingMatch = currentTournament.matches.find((m) => m.id === matchId);
    if (!existingMatch || !canUserEditChampionshipMatch(existingMatch, currentTournament, currentUser)) {
      return;
    }

    const formatScoreSummary = (res?: MatchResult | null) => {
      if (!res) return null;
      if (res.isWalkover) {
        if (
          !res.walkoverReason ||
          res.walkoverReason === 'Verletzung / Aufgabe' ||
          res.walkoverReason === 'Aufgabe'
        ) {
          return 'w/o (Aufgabe)';
        }
        return `w/o (${res.walkoverReason})`;
      }
      return (res.sets || [])
        .map((s) => `${s.player1Games}:${s.player2Games}`)
        .join(', ');
    };

    const isCorrection = !!existingMatch.result;
    const oldScoreSummary = formatScoreSummary(existingMatch.result);
    const newScoreSummary = formatScoreSummary(result);

    const p1Name = formatParticipantById(existingMatch.participant1Id, currentTournament.participants || [], users);
    const p2Name = formatParticipantById(existingMatch.participant2Id, currentTournament.participants || [], users);
    const winnerName = formatParticipantById(result.winnerParticipantId, currentTournament.participants || [], users);
    const resolvedUserName = currentUser?.firstName && currentUser?.lastName
      ? `${currentUser.firstName} ${currentUser.lastName}`
      : currentUser?.name || currentUser?.username || 'Unbekannt';

    const auditEntry: ChampionshipAuditLogEntry = {
      id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      matchId,
      userId: currentUser?.id || 'unknown',
      userName: resolvedUserName,
      userRole: isAdmin ? 'admin' : 'player',
      actorId: currentUser?.id || 'unknown',
      actorName: resolvedUserName,
      actorRole: isAdmin ? 'admin' : 'player',
      action: result.isWalkover ? 'walkover' : (isCorrection ? 'update_result' : 'create_result'),
      roundLabel: existingMatch.roundLabel || 'Begegnung',
      stageName: currentTournament.stages?.find((s) => s.id === existingMatch.stageId)?.name || '',
      participant1Name: p1Name,
      participant2Name: p2Name,
      previousResultSummary: oldScoreSummary,
      newResultSummary: newScoreSummary || 'Ergebnis erfasst',
      winnerName: winnerName || (result.isWalkover ? 'Aufgabe' : ''),
      isWalkover: result.isWalkover,
      walkoverReason: result.walkoverReason,
      details: {
        roundLabel: existingMatch.roundLabel,
        participant1Id: existingMatch.participant1Id,
        participant2Id: existingMatch.participant2Id,
        participant1Name: p1Name,
        participant2Name: p2Name,
        winnerParticipantId: result.winnerParticipantId,
        winnerName,
        oldResult: existingMatch.result || null,
        newResult: result,
        oldScoreSummary,
        newScoreSummary,
        isWalkover: result.isWalkover,
        walkoverReason: result.walkoverReason,
      },
    };

    let updatedMatches = currentTournament.matches.map((m) => {
      if (m.id === matchId) {
        return {
          ...m,
          status: (result.isWalkover ? 'walkover' : 'completed') as Match['status'],
          result,
        };
      }
      return m;
    });

    updatedMatches = propagateWinnersInTournament(updatedMatches, currentTournament.stages || []);

    const updatedTournament: TournamentInstance = {
      ...currentTournament,
      matches: updatedMatches,
      auditLog: [...(currentTournament.auditLog || []), auditEntry],
      updatedAt: new Date().toISOString(),
    };

    await saveChampionshipTournament(clubId, updatedTournament);
    setIsResultModalOpen(false);
    setModalMatch(null);
  };

  const handleOpenResultModal = (match: Match) => {
    if (!canUserEditChampionshipMatch(match, currentTournament, currentUser)) {
      return;
    }
    setModalMatch(match);
    setIsResultModalOpen(true);
  };

  return (
    <div className="max-w-[1600px] mx-auto lg:px-4 lg:py-4 flex flex-col gap-3.5 sm:gap-4 w-full flex-grow lg:animate-in lg:fade-in lg:duration-500 min-h-0">
      {/* ======================================================== */}
      {/* BENTO-CARD 1: Globaler Steuerungsheader (Oben)          */}
      {/* ======================================================== */}
      {currentTournament && (
        <ChampionshipBentoHeader
          tournament={currentTournament}
          activeTournaments={activeTournaments}
          runningTournaments={runningTournaments}
          archivedTournaments={archivedTournaments}
          selectedTournamentId={selectedTournamentId}
          onSelectTournamentId={(nextId) => {
            setSelectedTournamentId(nextId);
            setSelectedParticipantFilter(null);
          }}
          activePhase={activePhase}
          isAdmin={isAdmin}
          onEditTournament={() => setIsEditDrawerOpen(true)}
          onNavigateToAdmin={onNavigateToAdmin}
          onSelectAdmin={() => setActivePhase('admin')}
          users={users}
          clubName={clubName}
          onOpenPrintPreview={() => setIsPrintModalOpen(true)}
        />
      )}

      {/* ======================================================== */}
      {/* BENTO-CARD 2: Dynamischer Inhaltscontainer (Unten)      */}
      {/* ======================================================== */}
      {isLoadingTournaments && activePhase !== 'admin' ? (
        <LoadingStateCard message="Meisterschaft wird geladen..." className="print:hidden" />
      ) : (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-4 sm:p-6 min-h-[360px] space-y-4 sm:space-y-5 print:hidden">
        {/* Phasennavigation */}
        {currentTournament && stageTabs.length > 0 && (
          <div className="grid grid-flow-col auto-cols-fr gap-1.5 sm:gap-3 pb-3 sm:pb-4 border-b border-slate-100 overflow-x-auto no-scrollbar">
            {stageTabs.map((phase) => {
              const isActive = activePhase === phase.key;
              return (
                <button
                  key={phase.key}
                  type="button"
                  onClick={() => {
                    setActivePhase(phase.key);
                    setSelectedParticipantFilter(null);
                  }}
                  className={`flex items-center justify-center gap-1 sm:gap-2 px-2.5 py-1.5 sm:px-4 sm:py-2.5 rounded-xl border text-xs sm:text-sm font-medium transition-all cursor-pointer text-center min-w-[96px] ${
                    isActive
                      ? 'bg-slate-50 border-[var(--color-primary,#1b4332)] text-[var(--color-primary,#1b4332)] font-bold shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span
                    className={`w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full text-[10px] sm:text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-[var(--color-primary,#1b4332)] text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {phase.num}
                  </span>
                  <span className="hidden sm:inline whitespace-nowrap truncate">{phase.label}</span>
                  <span className="inline sm:hidden whitespace-nowrap truncate">{phase.mobileLabel}</span>
                </button>
              );
            })}
          </div>
        )}

        <AnimatePresence mode="wait">
          {activePhase === 'admin' && isAdmin ? (
            <motion.div
              key="championship-admin"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12, ease: 'easeInOut' }}
            >
              <ChampionshipAdmin
                tournaments={tournaments}
                templates={activeTemplates}
                clubId={clubId}
                currentUser={currentUser}
                users={users}
                onSelectTournament={(id) => {
                  setSelectedTournamentId(id);
                  setActivePhase('groups');
                }}
                activeTournamentId={selectedTournamentId}
                clubName={clubName}
              />
            </motion.div>
          ) : currentTournament ? (
            <motion.div
              key={`${currentTournament.id}_${activePhase}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12, ease: 'easeInOut' }}
            >
              {/* ---------------------------------------------------- */}
              {/* GRUPPENPHASE                                         */}
              {/* ---------------------------------------------------- */}
              {(activePhase === 'groups' || activeStageTab?.stage?.type === 'group') && (
                <ChampionshipGroupView
                  tournament={currentTournament}
                  selectedParticipantId={selectedParticipantFilter}
                  onSelectParticipant={(pId) => {
                    setSelectedParticipantFilter(pId);
                  }}
                  onEnterResult={handleOpenResultModal}
                  currentUser={currentUser}
                  users={users}
                  rankings={effectiveRankings}
                />
              )}

              {/* ---------------------------------------------------- */}
              {/* K.-O.- & ENDRUNDENPHASEN                             */}
              {/* ---------------------------------------------------- */}
              {activePhase !== 'groups' && activeStageTab?.stage && activeStageTab.stage.type !== 'group' && (
                <div className="space-y-3 sm:space-y-4">
                  <div className="flex items-center justify-between pb-2.5 sm:pb-3 border-b border-slate-100">
                    <h3 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
                      Begegnungen {activeStageTab.stage.name}
                    </h3>
                  </div>

                  {activeStageMatches.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      {activeStageTab.stage.type === 'finals_day' || activeStageTab.stage.isFinalsDay ? (
                        <Trophy className="w-9 h-9 text-slate-300 mx-auto" />
                      ) : (
                        <Clock className="w-9 h-9 text-slate-300 mx-auto" />
                      )}
                      <h4 className="font-bold text-slate-800 text-sm">
                        Noch keine Partien für „{activeStageTab.stage.name}“ eingeteilt
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Die Paarungen dieser Phase werden nach Abschluss der vorangegangenen Runde automatisch ermittelt.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 sm:gap-2.5">
                      {activeStageMatches.map((match) => (
                        <ChampionshipMatchCard
                          key={match.id}
                          match={match}
                          tournament={currentTournament}
                          users={users}
                          currentUser={currentUser}
                          isAdmin={isAdmin}
                          onEnterResult={handleOpenResultModal}
                          rankings={effectiveRankings}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="championship-empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12, ease: 'easeInOut' }}
              className="py-12 text-center"
            >
              <div className="w-14 h-14 bg-slate-50 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-3 border border-slate-100">
                <Trophy className="w-7 h-7" />
              </div>
              <h4 className="font-bold text-slate-800 text-sm">Aktuell keine Meisterschaft aktiv</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 leading-relaxed">
                Die Vereinsleitung hat noch kein Turnier gestartet. Sobald die Meisterschaft eröffnet wird, findest du hier alle Spielpläne.
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      )}

      {/* Result Entry Modal */}
      {currentTournament && (
        <ChampionshipResultModal
          isOpen={isResultModalOpen}
          onClose={() => {
            setIsResultModalOpen(false);
            setModalMatch(null);
          }}
          match={modalMatch}
          tournament={currentTournament}
          currentUser={currentUser}
          onSaveResult={handleSaveResult}
          users={users}
        />
      )}

      {/* Admin Edit Tournament Drawer */}
      {currentTournament && isAdmin && (
        <ChampionshipEditDrawer
          isOpen={isEditDrawerOpen}
          onClose={() => setIsEditDrawerOpen(false)}
          tournament={currentTournament}
          clubId={clubId}
          currentUser={currentUser}
          users={users}
        />
      )}

      {/* Print & PDF Preview Modal */}
      {currentTournament && (
        <ChampionshipPrintModal
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
          tournament={currentTournament}
          users={users}
          clubName={clubName}
          logoUrl={logoUrl}
          rankings={effectiveRankings}
        />
      )}

      {/* Clean DIN A4 Print & PDF View */}
      {currentTournament && (
        <ChampionshipPrintView
          tournament={currentTournament}
          users={users}
          clubName={clubName}
          logoUrl={logoUrl}
          rankings={effectiveRankings}
        />
      )}
    </div>
  );
};
