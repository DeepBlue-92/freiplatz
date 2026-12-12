import {
  ChampionshipAuditLogEntry,
  Match,
  MatchResult,
  MatchSetScore,
  Participant,
  TieBreakRuleType,
  TournamentInstance,
  TournamentStageConfig,
  WithdrawalRuleType,
} from '../types/championship';
import { User } from '../types';
import {
  generateGroupMatches,
  generateKnockoutMatches,
  propagateWinnersInTournament,
} from './championshipCalculator';
import { formatParticipantById } from './championshipNameResolver';

export interface LifecycleActor {
  id: string;
  name: string;
  role?: string;
}

export interface TournamentEditDraft {
  title: string;
  startDate: string;
  endDate: string;
  useRankings: boolean;
  tieBreakRule: TieBreakRuleType;
  withdrawalRule: WithdrawalRuleType;
  stages: TournamentStageConfig[];
  stageDeadlines: Record<string, string>;
  stageDeadlineTypes: Record<string, 'deadline' | 'date'>;
  participants: Participant[];
}

export function getStageMatchStats(stageId: string, matches: Match[]) {
  const stageMatches = (matches || []).filter((m) => m.stageId === stageId);
  const played = stageMatches.filter(
    (m) => m.status === 'completed' || m.status === 'walkover' || Boolean(m.result)
  ).length;
  return {
    total: stageMatches.length,
    played,
    isLocked: played > 0,
  };
}

export function isStageStructurallyLocked(stageId: string, matches: Match[]): boolean {
  return getStageMatchStats(stageId, matches).isLocked;
}

export function countAffectedMatchesForWithdrawal(
  matches: Match[],
  participantId: string,
  rule: WithdrawalRuleType
): { openCount: number; playedCount: number } {
  let openCount = 0;
  let playedCount = 0;

  for (const m of matches || []) {
    const involves = m.participant1Id === participantId || m.participant2Id === participantId;
    if (!involves) continue;
    if (!m.participant1Id || !m.participant2Id) continue;

    const isRegularCompleted =
      m.status === 'completed' && Boolean(m.result) && !m.result?.isWalkover;
    if (isRegularCompleted) {
      if (rule === 'annul_all_walkover') {
        playedCount += 1;
      }
    } else if (m.status === 'scheduled' || m.status === 'in_progress') {
      openCount += 1;
    }
  }

  return { openCount, playedCount };
}

function createWalkoverResult(
  winnerId: string,
  winnerIsP1: boolean,
  reason: string,
  actor: LifecycleActor,
  nowIso: string
): MatchResult {
  const sets: MatchSetScore[] = winnerIsP1
    ? [
        { setNumber: 1, player1Games: 6, player2Games: 0 },
        { setNumber: 2, player1Games: 6, player2Games: 0 },
      ]
    : [
        { setNumber: 1, player1Games: 0, player2Games: 6 },
        { setNumber: 2, player1Games: 0, player2Games: 6 },
      ];

  return {
    winnerParticipantId: winnerId,
    sets,
    isWalkover: true,
    walkoverReason: reason || 'Aufgabe / Verletzung (6:0, 6:0 Wertung)',
    enteredByUserId: actor.id || 'admin',
    enteredByUserName: actor.name || 'Turnierleitung',
    enteredAt: nowIso,
  };
}

function summarizeResult(res?: MatchResult | null): string | null {
  if (!res) return null;
  if (res.isWalkover) {
    return res.walkoverReason ? `w/o (${res.walkoverReason})` : 'w/o (Aufgabe)';
  }
  return (res.sets || []).map((s) => `${s.player1Games}:${s.player2Games}`).join(', ') || null;
}

export function applyPlayerWithdrawalsToMatches(params: {
  matches: Match[];
  stages: TournamentStageConfig[];
  participants: Participant[];
  withdrawalRule: WithdrawalRuleType;
  actor: LifecycleActor;
  users: Record<string, User>;
}): { matches: Match[]; auditEntries: ChampionshipAuditLogEntry[] } {
  const { matches, stages, participants, withdrawalRule, actor, users } = params;
  const nowIso = new Date().toISOString();
  const withdrawnMap = new Map<string, Participant>();
  for (const p of participants) {
    if (p.withdrawn) {
      withdrawnMap.set(p.id, p);
    }
  }

  const auditEntries: ChampionshipAuditLogEntry[] = [];

  const nextMatches: Match[] = matches.map((match) => {
    const p1Withdrawn = match.participant1Id ? withdrawnMap.has(match.participant1Id) : false;
    const p2Withdrawn = match.participant2Id ? withdrawnMap.has(match.participant2Id) : false;

    // 1. Neither participant withdrawn -> restore from backup or revert system walkover if needed
    if (!p1Withdrawn && !p2Withdrawn) {
      if (match.preWithdrawalSnapshot) {
        return {
          ...match,
          status: match.preWithdrawalSnapshot.status,
          result: match.preWithdrawalSnapshot.result,
          preWithdrawalSnapshot: null,
        };
      }
      if (match.status === 'walkover' && match.result?.isWalkover) {
        return {
          ...match,
          status: 'scheduled',
          result: null,
          preWithdrawalSnapshot: null,
        };
      }
      return match;
    }

    // 2. Both participants withdrawn -> no winner should be awarded
    if (p1Withdrawn && p2Withdrawn) {
      if (match.status === 'walkover' && match.result?.isWalkover) {
        return {
          ...match,
          status: 'scheduled',
          result: null,
        };
      }
      return match;
    }

    // 3. Exactly one participant is withdrawn
    if (!match.participant1Id || !match.participant2Id) {
      return match;
    }

    const activeWinnerId = p1Withdrawn ? match.participant2Id : match.participant1Id;
    const winnerIsP1 = !p1Withdrawn;
    const withdrawnParticipant = p1Withdrawn
      ? withdrawnMap.get(match.participant1Id)
      : withdrawnMap.get(match.participant2Id);
    const reason =
      withdrawnParticipant?.withdrawnReason ||
      'Rückzug / Verletzung (6:0, 6:0 Wertung)';

    // If match was already a regular completed match:
    const isRegularCompleted =
      match.status === 'completed' && Boolean(match.result) && !match.result?.isWalkover;
    const wasAnnulledFromRegular =
      match.status === 'walkover' && Boolean(match.preWithdrawalSnapshot?.result);

    if (withdrawalRule === 'keep_played_walkover_open') {
      if (isRegularCompleted) {
        return match;
      }
      // If rule was switched back from annul_all_walkover, restore original played match
      if (wasAnnulledFromRegular && match.preWithdrawalSnapshot) {
        return {
          ...match,
          status: match.preWithdrawalSnapshot.status,
          result: match.preWithdrawalSnapshot.result,
          preWithdrawalSnapshot: null,
        };
      }
    }

    // Already a walkover for the right winner -> keep existing result intact
    if (
      match.status === 'walkover' &&
      match.result?.isWalkover &&
      match.result.winnerParticipantId === activeWinnerId
    ) {
      return match;
    }

    const previousSnapshot =
      match.preWithdrawalSnapshot ||
      (isRegularCompleted && match.result
        ? { status: match.status, result: match.result }
        : null);

    const newResult = createWalkoverResult(activeWinnerId, winnerIsP1, reason, actor, nowIso);
    const stageName = stages.find((s) => s.id === match.stageId)?.name || '';
    const p1Name = formatParticipantById(match.participant1Id, participants, users);
    const p2Name = formatParticipantById(match.participant2Id, participants, users);
    const winnerName = formatParticipantById(activeWinnerId, participants, users);

    auditEntries.push({
      id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: nowIso,
      matchId: match.id,
      userId: actor.id,
      userName: actor.name,
      userRole: actor.role || 'admin',
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role || 'admin',
      action: 'walkover',
      roundLabel: match.roundLabel || 'Begegnung',
      stageName,
      participant1Name: p1Name,
      participant2Name: p2Name,
      previousResultSummary: summarizeResult(match.result),
      newResultSummary: isRegularCompleted
        ? `Annulliert -> 6:0, 6:0 w/o`
        : '6:0, 6:0 w/o',
      winnerName,
      isWalkover: true,
      walkoverReason: reason,
    });

    return {
      ...match,
      status: 'walkover',
      result: newResult,
      preWithdrawalSnapshot: previousSnapshot,
    };
  });

  return {
    matches: propagateWinnersInTournament(nextMatches, stages),
    auditEntries,
  };
}

function stagesStructurallyEqual(
  a?: TournamentStageConfig,
  b?: TournamentStageConfig
): boolean {
  if (!a || !b) return false;
  return (
    a.type === b.type &&
    (a.groupCount ?? 2) === (b.groupCount ?? 2) &&
    (a.playersPerGroup ?? 4) === (b.playersPerGroup ?? 4) &&
    (a.bracketSize ?? 4) === (b.bracketSize ?? 4) &&
    (a.placementMatchesMaxRank ?? (a.bracketSize === 2 ? 2 : 4)) ===
      (b.placementMatchesMaxRank ?? (b.bracketSize === 2 ? 2 : 4)) &&
    Boolean(a.isFinalsDay) === Boolean(b.isFinalsDay)
  );
}

export function reconcileTournamentEdits(params: {
  original: TournamentInstance;
  draft: TournamentEditDraft;
  actor: LifecycleActor;
  users: Record<string, User>;
}): TournamentInstance {
  const { original, draft, actor, users } = params;
  const nowIso = new Date().toISOString();
  const originalMatches = original.matches || [];
  const originalStageMap = new Map<string, TournamentStageConfig>(
    (original.stages || []).map((s) => [s.id, s])
  );

  // 1. Normalize stages and enforce lock protection on stages with played matches
  const normalizedStages: TournamentStageConfig[] = draft.stages.map((draftStage, idx) => {
    const origStage = originalStageMap.get(draftStage.id);
    const locked = origStage ? isStageStructurallyLocked(origStage.id, originalMatches) : false;

    const baseStage: TournamentStageConfig = locked && origStage
      ? {
          ...origStage,
          name: draftStage.name.trim() || origStage.name,
          advancingPerGroup:
            origStage.type === 'group'
              ? draftStage.advancingPerGroup ?? origStage.advancingPerGroup ?? 2
              : origStage.advancingPerGroup,
          order: idx,
        }
      : {
          ...draftStage,
          order: idx,
          name:
            draftStage.name.trim() ||
            (draftStage.type === 'group'
              ? 'Gruppenphase'
              : draftStage.type === 'finals_day'
              ? 'Finaltag / Event'
              : 'K.-o.-Runde'),
        };

    const isGroup = baseStage.type === 'group';
    const isFinals = baseStage.type === 'finals_day' || Boolean(baseStage.isFinalsDay);
    const mode: 'deadline' | 'date' = isGroup
      ? 'deadline'
      : draft.stageDeadlineTypes[baseStage.id] || (isFinals ? 'date' : 'deadline');
    const dl = draft.stageDeadlines[baseStage.id] || '';

    return {
      ...baseStage,
      deadlineType: mode,
      deadlineDate: mode === 'deadline' && dl ? dl : null,
      eventDate: mode === 'date' && dl ? dl : null,
    } as TournamentStageConfig;
  });

  // 2. Reconcile matches safely: keep locked stages untouched, regenerate only new/structurally changed unplayed stages
  const keptStageIds = new Set<string>();
  const stagesToRegenerate: TournamentStageConfig[] = [];

  for (const st of normalizedStages) {
    const origStage = originalStageMap.get(st.id);
    const hasMatches = originalMatches.some((m) => m.stageId === st.id);
    const locked = isStageStructurallyLocked(st.id, originalMatches);

    if (locked || (origStage && hasMatches && stagesStructurallyEqual(origStage, st))) {
      keptStageIds.add(st.id);
    } else {
      stagesToRegenerate.push(st);
    }
  }

  let reconciledMatches: Match[] = originalMatches
    .filter((m) => keptStageIds.has(m.stageId))
    .map((m) => {
      const stage = normalizedStages.find((s) => s.id === m.stageId);
      if (!stage) return m;
      const isFinished = m.status === 'completed' || m.status === 'walkover';
      if (isFinished) return m;

      const mode = stage.deadlineType || 'deadline';
      const dl = draft.stageDeadlines[stage.id] || '';
      return {
        ...m,
        deadlineDate: mode === 'deadline' ? dl || null : null,
        scheduledDate: mode === 'date' ? dl || m.scheduledDate || null : m.scheduledDate || null,
      };
    });

  // Regenerate unplayed group stages (only if new or structurally changed)
  for (const st of stagesToRegenerate) {
    const dl = draft.stageDeadlines[st.id] || '';
    const mode = st.deadlineType || 'deadline';

    if (st.type === 'group') {
      const stageGroups = (original.groups || []).filter((g) => g.stageId === st.id);
      const targetGroups = stageGroups.length > 0 ? stageGroups : original.groups || [];
      if (targetGroups.length > 0) {
        const genGroupMatches = generateGroupMatches(st.id, targetGroups).map((m) => ({
          ...m,
          deadlineDate: mode === 'deadline' ? dl || null : null,
          scheduledDate: mode === 'date' ? dl || null : null,
        }));
        reconciledMatches = [...reconciledMatches, ...genGroupMatches];
      }
    }
  }

  // Regenerate unplayed KO / finals_day stages
  const koRegenStages = stagesToRegenerate.filter(
    (s) => s.type === 'knockout' || s.type === 'finals_day' || s.isFinalsDay
  );
  if (koRegenStages.length > 0) {
    const allKoOrdered = normalizedStages
      .filter((s) => s.type === 'knockout' || s.type === 'finals_day' || s.isFinalsDay)
      .sort((a, b) => a.order - b.order);

    const regenIds = new Set(koRegenStages.map((s) => s.id));
    const genKoMatches = generateKnockoutMatches(allKoOrdered)
      .filter((m) => regenIds.has(m.stageId))
      .map((m) => {
        const st = normalizedStages.find((s) => s.id === m.stageId);
        const mode = st?.deadlineType || 'deadline';
        const dl = draft.stageDeadlines[m.stageId] || '';
        return {
          ...m,
          deadlineDate: mode === 'deadline' ? dl || null : null,
          scheduledDate: mode === 'date' ? dl || null : null,
        };
      });

    reconciledMatches = [...reconciledMatches, ...genKoMatches];
  }

  // 3. Apply participant withdrawals & withdrawalRule
  const withdrawalOutcome = applyPlayerWithdrawalsToMatches({
    matches: reconciledMatches,
    stages: normalizedStages,
    participants: draft.participants,
    withdrawalRule: draft.withdrawalRule,
    actor,
    users,
  });

  // 4. Clean stageDeadlines & stageDeadlineTypes to only active stage IDs
  const cleanDeadlines: Record<string, string> = {};
  const cleanDeadlineTypes: Record<string, 'deadline' | 'date'> = {};
  for (const st of normalizedStages) {
    if (draft.stageDeadlines[st.id]) {
      cleanDeadlines[st.id] = draft.stageDeadlines[st.id];
    }
    cleanDeadlineTypes[st.id] =
      st.type === 'group'
        ? 'deadline'
        : draft.stageDeadlineTypes[st.id] ||
          st.deadlineType ||
          (st.type === 'finals_day' || st.isFinalsDay ? 'date' : 'deadline');
  }

  return {
    ...original,
    title: draft.title.trim() || original.title,
    startDate: draft.startDate || '',
    endDate: draft.endDate || '',
    useRankings: Boolean(draft.useRankings),
    tieBreakRule: draft.tieBreakRule,
    withdrawalRule: draft.withdrawalRule,
    stages: normalizedStages,
    stageDeadlines: cleanDeadlines,
    stageDeadlineTypes: cleanDeadlineTypes,
    participants: draft.participants,
    matches: withdrawalOutcome.matches,
    auditLog: [...(original.auditLog || []), ...withdrawalOutcome.auditEntries],
    updatedAt: nowIso,
  };
}
