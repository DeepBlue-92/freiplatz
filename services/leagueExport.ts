import writeXlsxFile, { type Row, type Cell } from 'write-excel-file/browser';
import { db } from '../lib/firebase';
import { collection, getDocs } from 'firebase/firestore';
import {
  LEAGUE_MATCHES_COLLECTION,
  LEAGUE_PROFILES_COLLECTION,
  DYNAMIC_LEAGUES_COLLECTION,
  LEAGUES_COLLECTION,
  getLeagueConfigVersions,
} from './league';
import {
  getConfigForDate,
  applyDecay,
  calculatePoints,
} from './leagueEngine';
import { LeagueMatch, LeaguePlayer, LeagueConfigVersion } from '../types';
import { resolvePlayerDisplayName } from '../utils/playerHelper';
import { resolveClubName } from './clubHelper';

export interface LeagueExportOptions {
  leagueId: string;
  leagueName?: string;
  usersMap?: Record<string, any>;
  includeAllLeagues?: boolean;
}

function toTypedCell(val: string | number | null | undefined, bold = false): Cell {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return bold ? { value: val, type: Number, fontWeight: 'bold' } : { value: val, type: Number };
  }
  const str = val === null || val === undefined ? '' : String(val);
  return bold ? { value: str, type: String, fontWeight: 'bold' } : { value: str, type: String };
}

function formatDateTimeDe(isoStr?: string | null): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${day}.${month}.${year} ${hours}:${minutes}`;
  } catch {
    return isoStr || '-';
  }
}

function formatDateDe(isoStr?: string | null): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}.${month}.${year}`;
  } catch {
    return isoStr || '-';
  }
}

function describeConfigChanges(current: LeagueConfigVersion, previous?: LeagueConfigVersion): string {
  if (!previous) {
    return 'Initiales Basisregelwerk / Startkonfiguration';
  }

  const changes: string[] = [];

  const curWin = current.base_points_win ?? 5;
  const prevWin = previous.base_points_win ?? 5;
  if (curWin !== prevWin) {
    changes.push(`Basispunkte Sieg: ${prevWin} → ${curWin}`);
  }

  const curLoss = current.base_points_loss ?? 5;
  const prevLoss = previous.base_points_loss ?? 5;
  if (curLoss !== prevLoss) {
    changes.push(`Basispunkte Niederlage: ${prevLoss} → ${curLoss}`);
  }

  const curBonus = current.max_bonus ?? 45;
  const prevBonus = previous.max_bonus ?? 45;
  if (curBonus !== prevBonus) {
    changes.push(`Max. Bonus: ${prevBonus} → ${curBonus}`);
  }

  const curK = current.logistic_factor ?? 0.05;
  const prevK = previous.logistic_factor ?? 0.05;
  if (curK !== prevK) {
    changes.push(`k-Faktor (Steilheit): ${prevK} → ${curK}`);
  }

  const curDecay = current.inactivity_deduction_per_week ?? 5;
  const prevDecay = previous.inactivity_deduction_per_week ?? 5;
  if (curDecay !== prevDecay) {
    changes.push(`Inaktivitätsabzug/Woche: ${prevDecay} Pkt. → ${curDecay} Pkt.`);
  }

  return changes.length > 0 ? changes.join(' | ') : 'Keine Parameteränderungen (Stichtagsbestätigung)';
}

function buildSheetRowsFromHeaders(headers: string[], records: Record<string, string | number>[]): Row[] {
  const headerRow: Row = headers.map((h) => toTypedCell(h, true));
  const dataRows: Row[] = records.map((rec) =>
    headers.map((h) => toTypedCell(rec[h] ?? ''))
  );
  return [headerRow, ...dataRows];
}

export async function exportLeagueToExcel(options: LeagueExportOptions): Promise<void> {
  const { leagueId, leagueName: customLeagueName, usersMap } = options;

  const [
    matchesSnap,
    profilesSnap,
    configVersionsList,
    leaguesSnap,
    dynamicLeaguesSnap,
  ] = await Promise.all([
    getDocs(collection(db, LEAGUE_MATCHES_COLLECTION)),
    getDocs(collection(db, LEAGUE_PROFILES_COLLECTION)),
    getLeagueConfigVersions(),
    getDocs(collection(db, LEAGUES_COLLECTION)).catch(() => null),
    getDocs(collection(db, DYNAMIC_LEAGUES_COLLECTION)).catch(() => null),
  ]);

  let resolvedLeagueName = customLeagueName || leagueId;
  const findLeagueName = (id: string) => {
    let name = id;
    if (dynamicLeaguesSnap) {
      dynamicLeaguesSnap.forEach((d) => {
        if (d.id === id) name = d.data().name || name;
      });
    }
    if (leaguesSnap) {
      leaguesSnap.forEach((d) => {
        if (d.id === id) name = d.data().name || name;
      });
    }
    return name;
  };
  if (!customLeagueName) {
    resolvedLeagueName = findLeagueName(leagueId);
  }

  const allMatches: (LeagueMatch & { id: string })[] = [];
  matchesSnap.forEach((d) => {
    allMatches.push({ id: d.id, ...(d.data() as LeagueMatch) });
  });

  const isTargetLeague = (mLeagueId?: string) => {
    if (!mLeagueId || mLeagueId === 'open_mixed') {
      return leagueId === 'open_mixed' || leagueId === 'all';
    }
    return leagueId === 'all' || mLeagueId === leagueId;
  };

  const leagueMatches = allMatches.filter((m) => isTargetLeague(m.leagueId));

  const allProfiles: LeaguePlayer[] = [];
  profilesSnap.forEach((d) => {
    allProfiles.push(d.data() as LeaguePlayer);
  });

  const leagueProfiles = allProfiles.filter((p) => {
    if (leagueId === 'all') return true;
    const pLId = p.leagueId || 'open_mixed';
    return pLId === leagueId;
  });

  const resolveUserName = (userId?: string, fallbackName?: string) => {
    if (!userId) return fallbackName || 'Unbekannt';
    const u = usersMap ? usersMap[userId] : null;
    return resolvePlayerDisplayName(u, userId);
  };

  const resolveUserClub = (userId?: string) => {
    if (!userId) return '-';
    const u = usersMap ? usersMap[userId] : null;
    const prof = allProfiles.find((p) => p.userId === userId);
    const rawClub = (prof?.clubId || u?.vereinsId || '').toLowerCase().trim();
    return resolveClubName(rawClub, rawClub ? rawClub.toUpperCase() : '-');
  };

  const completedMatches = leagueMatches
    .filter((m) => m.status === 'completed' && (m.result || m.isManualAdjustment))
    .sort((a, b) => {
      const dateA = a.played_at || a.result?.played_at || a.scheduledDate || a.result?.reportedAt || a.createdAt || '';
      const dateB = b.played_at || b.result?.played_at || b.scheduledDate || b.result?.reportedAt || b.createdAt || '';
      return new Date(dateA).getTime() - new Date(dateB).getTime();
    });

  const runningPoints: Record<string, number> = {};
  const lastMatchDates: Record<string, string> = {};
  const matchesCountMap: Record<string, number> = {};
  const winsMap: Record<string, number> = {};
  const lossesMap: Record<string, number> = {};
  const setsWonMap: Record<string, number> = {};
  const setsLostMap: Record<string, number> = {};
  const gamesWonMap: Record<string, number> = {};
  const gamesLostMap: Record<string, number> = {};
  const totalEarnedPointsMap: Record<string, number> = {};

  for (const p of leagueProfiles) {
    runningPoints[p.userId] = 100;
    lastMatchDates[p.userId] = p.createdAt || '2026-01-01T00:00:00.000Z';
    matchesCountMap[p.userId] = 0;
    winsMap[p.userId] = 0;
    lossesMap[p.userId] = 0;
    setsWonMap[p.userId] = 0;
    setsLostMap[p.userId] = 0;
    gamesWonMap[p.userId] = 0;
    gamesLostMap[p.userId] = 0;
    totalEarnedPointsMap[p.userId] = 0;
  }

  const matchesSheetRows: Record<string, string | number>[] = [];

  let matchIndex = 1;
  for (const match of completedMatches) {
    const matchDateIso =
      match.played_at ||
      match.result?.played_at ||
      match.scheduledDate ||
      match.result?.reportedAt ||
      match.createdAt ||
      new Date().toISOString();
    const config = getConfigForDate(configVersionsList, matchDateIso, match.leagueId || leagueId);

    const p1Id = match.player1UserId;
    const p2Id = match.player2UserId;

    if (runningPoints[p1Id] === undefined) {
      runningPoints[p1Id] = 100;
      lastMatchDates[p1Id] = matchDateIso;
      matchesCountMap[p1Id] = 0;
      winsMap[p1Id] = 0;
      lossesMap[p1Id] = 0;
      setsWonMap[p1Id] = 0;
      setsLostMap[p1Id] = 0;
      gamesWonMap[p1Id] = 0;
      gamesLostMap[p1Id] = 0;
      totalEarnedPointsMap[p1Id] = 0;
    }
    if (runningPoints[p2Id] === undefined) {
      runningPoints[p2Id] = 100;
      lastMatchDates[p2Id] = matchDateIso;
      matchesCountMap[p2Id] = 0;
      winsMap[p2Id] = 0;
      lossesMap[p2Id] = 0;
      setsWonMap[p2Id] = 0;
      setsLostMap[p2Id] = 0;
      gamesWonMap[p2Id] = 0;
      gamesLostMap[p2Id] = 0;
      totalEarnedPointsMap[p2Id] = 0;
    }

    const p1PrePoints = applyDecay(runningPoints[p1Id], lastMatchDates[p1Id], config, matchesCountMap[p1Id], matchDateIso);
    const p2PrePoints = applyDecay(runningPoints[p2Id], lastMatchDates[p2Id], config, matchesCountMap[p2Id], matchDateIso);

    let p1PostPoints = p1PrePoints;
    let p2PostPoints = p2PrePoints;
    let p1Awarded = 0;
    let p2Awarded = 0;
    let winnerBonus = 0;
    let p1SetsWon = 0;
    let p1SetsLost = 0;
    let p1GamesWon = 0;
    let p1GamesLost = 0;

    let resultString = '-';
    let winnerName = '-';

    if (match.isManualAdjustment) {
      if (match.manualPointsValue !== undefined) {
        p1PostPoints = match.manualPointsValue;
      }
      p1Awarded = Number((p1PostPoints - p1PrePoints).toFixed(1));
      p2Awarded = 0;
      resultString = 'Manuelle Anpassung';
      winnerName = resolveUserName(p1Id);
    } else {
      const isP1Winner = match.result?.winnerId === p1Id;
      p1PostPoints = calculatePoints(p1PrePoints, p2PrePoints, isP1Winner, config);
      p2PostPoints = calculatePoints(p2PrePoints, p1PrePoints, !isP1Winner, config);

      p1Awarded = Number((p1PostPoints - p1PrePoints).toFixed(1));
      p2Awarded = Number((p2PostPoints - p2PrePoints).toFixed(1));

      const winnerPre = isP1Winner ? p1PrePoints : p2PrePoints;
      const loserPre = isP1Winner ? p2PrePoints : p1PrePoints;
      const diff = loserPre - winnerPre;
      winnerBonus = Number((config.maxBonusPoints / (1 + Math.exp(-config.logisticSteepnessK * diff))).toFixed(1));

      winnerName = isP1Winner ? resolveUserName(p1Id) : resolveUserName(p2Id);

      if (match.result?.sets && Array.isArray(match.result.sets)) {
        resultString = match.result.sets
          .map((s) => `${(s as any).gamesPlayer1 ?? s.p1 ?? 0}:${(s as any).gamesPlayer2 ?? s.p2 ?? 0}`)
          .join(', ');
        match.result.sets.forEach((s) => {
          const g1 = (s as any).gamesPlayer1 ?? s.p1 ?? 0;
          const g2 = (s as any).gamesPlayer2 ?? s.p2 ?? 0;
          p1GamesWon += g1;
          p1GamesLost += g2;
          if (g1 > g2) {
            p1SetsWon++;
          } else if (g2 > g1) {
            p1SetsLost++;
          }
        });
      }

      if (isP1Winner) {
        winsMap[p1Id] = (winsMap[p1Id] || 0) + 1;
        lossesMap[p2Id] = (lossesMap[p2Id] || 0) + 1;
      } else {
        lossesMap[p1Id] = (lossesMap[p1Id] || 0) + 1;
        winsMap[p2Id] = (winsMap[p2Id] || 0) + 1;
      }

      setsWonMap[p1Id] = (setsWonMap[p1Id] || 0) + p1SetsWon;
      setsLostMap[p1Id] = (setsLostMap[p1Id] || 0) + p1SetsLost;
      setsWonMap[p2Id] = (setsWonMap[p2Id] || 0) + p1SetsLost;
      setsLostMap[p2Id] = (setsLostMap[p2Id] || 0) + p1SetsWon;

      gamesWonMap[p1Id] = (gamesWonMap[p1Id] || 0) + p1GamesWon;
      gamesLostMap[p1Id] = (gamesLostMap[p1Id] || 0) + p1GamesLost;
      gamesWonMap[p2Id] = (gamesWonMap[p2Id] || 0) + p1GamesLost;
      gamesLostMap[p2Id] = (gamesLostMap[p2Id] || 0) + p1GamesWon;

      totalEarnedPointsMap[p1Id] = (totalEarnedPointsMap[p1Id] || 0) + p1Awarded;
      totalEarnedPointsMap[p2Id] = (totalEarnedPointsMap[p2Id] || 0) + p2Awarded;
    }

    const appliedVersion =
      configVersionsList.find((v) => {
        if (v.leagueId && v.leagueId !== (match.leagueId || leagueId)) return false;
        return (v.effective_date || '').split('T')[0] <= matchDateIso.split('T')[0];
      }) || configVersionsList.find((v) => v.is_base_rule || v.effective_date === '2000-01-01');

    matchesSheetRows.push({
      'Match-Nr.': matchIndex++,
      'Spieldatum': formatDateTimeDe(matchDateIso),
      'Spieler 1 (Heim)': resolveUserName(p1Id),
      'Verein Sp. 1': resolveUserClub(p1Id),
      'Punkte Sp. 1 (Vor Spiel)': Number(p1PrePoints.toFixed(1)),
      'Spieler 2 (Gast)': match.isManualAdjustment ? '(System)' : resolveUserName(p2Id),
      'Verein Sp. 2': match.isManualAdjustment ? '-' : resolveUserClub(p2Id),
      'Punkte Sp. 2 (Vor Spiel)': match.isManualAdjustment ? '-' : Number(p2PrePoints.toFixed(1)),
      'Ergebnis (Sätze)': resultString,
      'Sieger': winnerName,
      'Punktezuwachs Sp. 1': p1Awarded >= 0 ? `+${p1Awarded}` : `${p1Awarded}`,
      'Punktezuwachs Sp. 2': match.isManualAdjustment ? '-' : p2Awarded >= 0 ? `+${p2Awarded}` : `${p2Awarded}`,
      'Punkte Sp. 1 (Nach Spiel)': Number(p1PostPoints.toFixed(1)),
      'Punkte Sp. 2 (Nach Spiel)': match.isManualAdjustment ? '-' : Number(p2PostPoints.toFixed(1)),
      'Gültiges Regelwerk (Stichtag)': appliedVersion?.effective_date
        ? formatDateDe(appliedVersion.effective_date)
        : 'Basisregelwerk',
      'Angew. Basispunkte (Sieg/Nied.)': `${config.base_points_win ?? 5} / ${config.base_points_loss ?? 5}`,
      'Angew. Max-Bonus': config.maxBonusPoints,
      'Angew. k-Faktor': config.logisticSteepnessK,
      'Erzielter Siegerbonus': match.isManualAdjustment ? '-' : `+${winnerBonus} Pkt.`,
      'Bemerkung / Begründung': match.isManualAdjustment
        ? match.manualAdjustmentReason || 'Admin-Korrektur'
        : (match.result as any)?.notes || match.result?.abandonmentReason || 'Reguläres Spiel',
    });

    runningPoints[p1Id] = p1PostPoints;
    lastMatchDates[p1Id] = matchDateIso;
    if (!match.isManualAdjustment) {
      matchesCountMap[p1Id] = (matchesCountMap[p1Id] || 0) + 1;
      runningPoints[p2Id] = p2PostPoints;
      lastMatchDates[p2Id] = matchDateIso;
      matchesCountMap[p2Id] = (matchesCountMap[p2Id] || 0) + 1;
    }
  }

  const nowIso = new Date().toISOString();
  const standingsRows: Record<string, string | number>[] = [];

  const allActiveUserIds = Array.from(
    new Set([...leagueProfiles.map((p) => p.userId), ...Object.keys(runningPoints)])
  ).filter(Boolean);

  const calculatedPlayers = allActiveUserIds.map((userId) => {
    const rawBase = runningPoints[userId] !== undefined ? runningPoints[userId] : 100;
    const lastDate = lastMatchDates[userId] || nowIso;
    const mCount = matchesCountMap[userId] || 0;
    const currentConfig = getConfigForDate(configVersionsList, nowIso, leagueId);

    const finalPoints = applyDecay(rawBase, lastDate, currentConfig, mCount, nowIso);
    const decayLost = Number((rawBase - finalPoints).toFixed(1));

    let inactiveWeeks = 0;
    if (mCount > 0 && lastDate) {
      const diffMs = new Date(nowIso).getTime() - new Date(lastDate).getTime();
      if (diffMs > 0) {
        inactiveWeeks = Math.floor(diffMs / (1000 * 60 * 60 * 24 * 7));
      }
    }

    const wins = winsMap[userId] || 0;
    const losses = lossesMap[userId] || 0;
    const winRate = mCount > 0 ? Number(((wins / mCount) * 100).toFixed(1)) : 0;
    const setsWon = setsWonMap[userId] || 0;
    const setsLost = setsLostMap[userId] || 0;
    const gamesWon = gamesWonMap[userId] || 0;
    const gamesLost = gamesLostMap[userId] || 0;
    const earnedPts = totalEarnedPointsMap[userId] || 0;

    return {
      userId,
      name: resolveUserName(userId),
      club: resolveUserClub(userId),
      points: Number(finalPoints.toFixed(1)),
      startPoints: 100,
      earnedPoints: Number(earnedPts.toFixed(1)),
      decayPoints: decayLost > 0 ? -decayLost : 0,
      inactiveWeeks,
      matchesCount: mCount,
      wins,
      losses,
      winRate,
      setsWon,
      setsLost,
      setDiff: setsWon - setsLost,
      gamesWon,
      gamesLost,
      gameDiff: gamesWon - gamesLost,
      lastMatchDate: mCount > 0 ? formatDateDe(lastDate) : 'Kein Spiel',
    };
  });

  calculatedPlayers.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.setDiff !== a.setDiff) return b.setDiff - a.setDiff;
    return a.name.localeCompare(b.name, 'de');
  });

  let exportCurrentRank = 1;
  calculatedPlayers.forEach((p, idx) => {
    let assignedRank = 1;
    if (idx === 0) {
      assignedRank = 1;
      exportCurrentRank = 1;
    } else {
      const prev = calculatedPlayers[idx - 1];
      if (Math.abs(p.points - prev.points) < 0.01) {
        assignedRank = exportCurrentRank;
      } else {
        assignedRank = idx + 1;
        exportCurrentRank = assignedRank;
      }
    }

    standingsRows.push({
      'Rang': `#${assignedRank}`,
      'Spieler Name': p.name,
      'Verein': p.club,
      'Gesamtpunkte (Aktuell)': p.points,
      'Startguthaben': p.startPoints,
      'Erspielte Matchpunkte': p.earnedPoints >= 0 ? `+${p.earnedPoints}` : `${p.earnedPoints}`,
      'Inaktivitäts-Abzug': p.decayPoints !== 0 ? `${p.decayPoints} Pkt.` : '0 Pkt.',
      'Inaktive Wochen': p.inactiveWeeks,
      'Spiele Gesamt': p.matchesCount,
      'Siege': p.wins,
      'Niederlagen': p.losses,
      'Siegquote': `${p.winRate} %`,
      'Sätze': `${p.setsWon} : ${p.setsLost} (${p.setDiff >= 0 ? `+${p.setDiff}` : p.setDiff})`,
      'Games (Spiele)': `${p.gamesWon} : ${p.gamesLost} (${p.gameDiff >= 0 ? `+${p.gameDiff}` : p.gameDiff})`,
      'Letztes Match': p.lastMatchDate,
    });
  });

  const relevantVersions = configVersionsList
    .filter((v) => {
      if (leagueId === 'all') return true;
      return !v.leagueId || v.leagueId === leagueId || v.is_base_rule;
    })
    .sort((a, b) => {
      const aDate = (a.effective_date || '2000-01-01').split('T')[0];
      const bDate = (b.effective_date || '2000-01-01').split('T')[0];
      return aDate.localeCompare(bDate);
    });

  const rulesSheetRows: Record<string, string | number>[] = [];
  for (let i = 0; i < relevantVersions.length; i++) {
    const cur = relevantVersions[i];
    const prev = i > 0 ? relevantVersions[i - 1] : undefined;
    const effDate = cur.effective_date ? formatDateDe(cur.effective_date) : '01.01.2000';

    const nextVer = i < relevantVersions.length - 1 ? relevantVersions[i + 1] : null;
    const curEffRaw = (cur.effective_date || '2000-01-01').split('T')[0];
    const nextEffRaw = nextVer ? (nextVer.effective_date || '').split('T')[0] : '9999-12-31';

    const matchesUnderThisRule = completedMatches.filter((m) => {
      const mDate = (m.played_at || m.result?.played_at || m.createdAt || '').split('T')[0];
      return mDate >= curEffRaw && mDate < nextEffRaw;
    }).length;

    rulesSheetRows.push({
      'Version #': i + 1,
      'Gültig ab (Stichtag)': effDate,
      'Status / Typ': cur.is_base_rule ? 'System Basisregelwerk' : 'Stichtagsregelwerk',
      'Basispunkte Sieg': cur.base_points_win ?? 5,
      'Basispunkte Niederlage': cur.base_points_loss ?? 5,
      'Max. Matchbonus (B_max)': cur.max_bonus ?? 45,
      'Logistischer Faktor (k)': cur.logistic_factor ?? 0.05,
      'Inaktivitätsabzug pro Woche': `${cur.inactivity_deduction_per_week ?? 5} Pkt.`,
      'Austragene Matches unter dieser Regel': `${matchesUnderThisRule} Spiel(e)`,
      'Änderungen & Dokumentation': describeConfigChanges(cur, prev),
    });
  }

  const standingsHeaders = [
    'Rang',
    'Spieler Name',
    'Verein',
    'Gesamtpunkte (Aktuell)',
    'Startguthaben',
    'Erspielte Matchpunkte',
    'Inaktivitäts-Abzug',
    'Inaktive Wochen',
    'Spiele Gesamt',
    'Siege',
    'Niederlagen',
    'Siegquote',
    'Sätze',
    'Games (Spiele)',
    'Letztes Match',
  ];

  const matchesHeaders = [
    'Match-Nr.',
    'Spieldatum',
    'Spieler 1 (Heim)',
    'Verein Sp. 1',
    'Punkte Sp. 1 (Vor Spiel)',
    'Spieler 2 (Gast)',
    'Verein Sp. 2',
    'Punkte Sp. 2 (Vor Spiel)',
    'Ergebnis (Sätze)',
    'Sieger',
    'Punktezuwachs Sp. 1',
    'Punktezuwachs Sp. 2',
    'Punkte Sp. 1 (Nach Spiel)',
    'Punkte Sp. 2 (Nach Spiel)',
    'Gültiges Regelwerk (Stichtag)',
    'Angew. Basispunkte (Sieg/Nied.)',
    'Angew. Max-Bonus',
    'Angew. k-Faktor',
    'Erzielter Siegerbonus',
    'Bemerkung / Begründung',
  ];

  const rulesHeaders = [
    'Version #',
    'Gültig ab (Stichtag)',
    'Status / Typ',
    'Basispunkte Sieg',
    'Basispunkte Niederlage',
    'Max. Matchbonus (B_max)',
    'Logistischer Faktor (k)',
    'Inaktivitätsabzug pro Woche',
    'Austragene Matches unter dieser Regel',
    'Änderungen & Dokumentation',
  ];

  const guideData: Row[] = [
    [toTypedCell('Hobbyliga Punkte- & Auswertungssystem - Mathematische Dokumentation', true)],
    [toTypedCell('')],
    [toTypedCell('1. GRUNDPRINZIP DER PUNKTEBERECHNUNG:', true)],
    [toTypedCell('Jeder Spieler startet mit 100 Initialpunkten.')],
    [toTypedCell('Bei jedem ausgetragenen Spiel erhalten beide Spieler eine garantierte Basispunktzahl für ihren Einsatz (Teilnahmepunkte).')],
    [toTypedCell('Der Sieger erhält zusätzlich einen leistungsabhängigen Bonus, der mit einer logistischen Funktion (Elo-Prinzip) berechnet wird.')],
    [toTypedCell('')],
    [toTypedCell('2. DIE FORMELN IM DETAIL:', true)],
    [toTypedCell('A) Punkte bei Sieg:', true)],
    [toTypedCell('   Neue_Punkte = Eigene_Punkte + Basispunkte_Sieg + Bonus')],
    [toTypedCell('   wobei: Bonus = B_max / (1 + exp(-k * (Punkte_Gegner - Eigene_Punkte)))')],
    [toTypedCell('   - B_max: Maximal möglicher Bonus (Standard: 45 Punkte)')],
    [toTypedCell('   - k: Logistische Steilheit (Standard: 0.05)')],
    [toTypedCell('   - Ist der Gegner stärker, steigt der Bonus in Richtung B_max.')],
    [toTypedCell('   - Ist der Gegner schwächer, fällt der Bonus in Richtung 0.')],
    [toTypedCell('')],
    [toTypedCell('B) Punkte bei Niederlage:', true)],
    [toTypedCell('   Neue_Punkte = Eigene_Punkte + Basispunkte_Niederlage (Standard: +5 Punkte, kein Punktabzug bei Niederlagen)')],
    [toTypedCell('')],
    [toTypedCell('C) Inaktivitäts-Abzug (Decay):', true)],
    [toTypedCell('   Wird über mehr als 1 Woche kein Spiel ausgetragen, werden pro voller inaktiver Woche Punkte abgezogen:')],
    [toTypedCell('   Abzug = Ganze_Wochen_Inaktiv * Inaktivitätsabzug_pro_Woche')],
    [toTypedCell('   (Der Punktestand kann durch Inaktivität nicht unter 0 fallen.)')],
    [toTypedCell('')],
    [toTypedCell('3. STICHTAGS-REGELWERKE & HISTORISCHE NACHVOLLZIEHBARKEIT:', true)],
    [toTypedCell('Wann immer ein Administrator Parameter (z.B. Basispunkte oder k-Faktor) anpasst, wird ein neuer Stichtag festgelegt.')],
    [toTypedCell('Alle Spiele, die vor diesem Stichtag stattfanden, behalten exakt ihre damalige historische Bewertung.')],
    [toTypedCell('Alle Spiele ab einschließlich dem Stichtag werden mit den neuen Parametern berechnet.')],
    [toTypedCell("Die Reiter 'Spiele & Punkte' und 'Regelwerk & Historie' dokumentieren jeden dieser Schritte lückenlos.")],
    [toTypedCell('')],
    [toTypedCell('Exportiert am:', true), toTypedCell(formatDateTimeDe(nowIso))],
    [toTypedCell('Liga:', true), toTypedCell(resolvedLeagueName)],
    [toTypedCell('Liga-ID:', true), toTypedCell(leagueId)],
  ];

  const safeLeagueName = resolvedLeagueName.replace(/[^a-zA-Z0-9äöüÄÖÜß_-]/g, '_');
  const dateStamp = new Date().toISOString().split('T')[0];
  const filename = `Hobbyliga_${safeLeagueName}_${dateStamp}.xlsx`;

  await writeXlsxFile([
    {
      sheet: 'Abschlusstabelle',
      data: buildSheetRowsFromHeaders(standingsHeaders, standingsRows),
      columns: [8, 26, 22, 22, 14, 22, 20, 16, 14, 10, 14, 12, 18, 22, 16].map((width) => ({ width })),
    },
    {
      sheet: 'Spiele & Punkte',
      data: buildSheetRowsFromHeaders(matchesHeaders, matchesSheetRows),
      columns: [10, 18, 24, 18, 22, 24, 18, 22, 16, 22, 20, 20, 24, 24, 28, 28, 18, 16, 22, 35].map((width) => ({ width })),
    },
    {
      sheet: 'Regelwerk & Historie',
      data: buildSheetRowsFromHeaders(rulesHeaders, rulesSheetRows),
      columns: [10, 20, 24, 18, 24, 24, 22, 26, 34, 65].map((width) => ({ width })),
    },
    {
      sheet: 'Berechnungsanleitung',
      data: guideData,
      columns: [{ width: 85 }, { width: 30 }],
    },
  ]).toFile(filename);
}
