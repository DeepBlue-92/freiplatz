import writeXlsxFile, { type Row, type Cell } from 'write-excel-file/browser';
import { TournamentInstance, Match } from '../types/championship';
import { User } from '../types';
import { calculateGroupStandings } from './championshipCalculator';
import { formatParticipantById } from './championshipNameResolver';

function toTypedCell(val: string | number | null | undefined, bold = false): Cell {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return bold ? { value: val, type: Number, fontWeight: 'bold' } : { value: val, type: Number };
  }
  const str = val === null || val === undefined ? '' : String(val);
  return bold ? { value: str, type: String, fontWeight: 'bold' } : { value: str, type: String };
}

function toRow(values: (string | number | null | undefined)[], bold = false): Row {
  return values.map((v) => toTypedCell(v, bold));
}

export function formatScoreString(match?: Match | null): string {
  if (!match || !match.result) return 'Ausstehend';
  if (match.result.isWalkover) {
    const reason = match.result.walkoverReason || 'Aufgabe';
    return `w/o (${reason})`;
  }
  if (!match.result.sets || match.result.sets.length === 0) {
    return 'Beendet';
  }
  return match.result.sets
    .map((s) => {
      let score = `${s.player1Games}:${s.player2Games}`;
      if (
        s.player1TiebreakPoints !== null &&
        s.player1TiebreakPoints !== undefined &&
        s.player2TiebreakPoints !== null &&
        s.player2TiebreakPoints !== undefined
      ) {
        score += ` (${s.player1TiebreakPoints}:${s.player2TiebreakPoints})`;
      }
      return score;
    })
    .join(', ');
}

export function exportChampionshipToExcel(
  tournament: TournamentInstance,
  users: Record<string, User> = {},
  clubName = 'Tennis-Club'
): void {
  if (!tournament) return;

  const year = tournament.startDate
    ? new Date(tournament.startDate).getFullYear()
    : tournament.createdAt
    ? new Date(tournament.createdAt).getFullYear()
    : new Date().getFullYear();

  const safeTitle = (tournament.title || 'Meisterschaft')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  const filename = `${safeTitle}_Ergebnisse_${year}.xlsx`;

  const sheet1Rows: Row[] = [];
  sheet1Rows.push(toRow([`${tournament.title} - Endstand & Gruppenübersicht`], true));
  sheet1Rows.push(
    toRow([
      'Verein:',
      clubName,
      'Disziplin:',
      tournament.discipline === 'doubles' ? 'Doppel' : 'Einzel',
      'Erstellt am:',
      new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    ])
  );
  sheet1Rows.push([]);

  const koMatches = (tournament.matches || []).filter((m) => {
    const stage = tournament.stages?.find((s) => s.id === m.stageId);
    return !m.groupId && (stage?.type === 'knockout' || stage?.type === 'finals_day' || stage?.isFinalsDay);
  });

  if (koMatches.length > 0) {
    sheet1Rows.push(toRow(['K.-O.-ENDRUNDE / FINALSPIELE'], true));
    sheet1Rows.push(toRow(['Runde', 'Spieler 1', 'Spieler 2', 'Ergebnis', 'Gewinner', 'Status'], true));

    for (const match of koMatches) {
      const p1 = formatParticipantById(match.participant1Id, tournament.participants, users);
      const p2 = formatParticipantById(match.participant2Id, tournament.participants, users);
      const score = formatScoreString(match);
      const winner = match.result?.winnerParticipantId
        ? formatParticipantById(match.result.winnerParticipantId, tournament.participants, users)
        : '-';
      const status =
        match.status === 'completed' ? 'Beendet' : match.status === 'walkover' ? 'w/o' : 'Ausstehend';

      sheet1Rows.push(toRow([match.roundLabel || 'K.-o.-Match', p1, p2, score, winner, status]));
    }
    sheet1Rows.push([]);
  }

  const groups = tournament.groups || [];
  if (groups.length > 0) {
    sheet1Rows.push(toRow(['GRUPPENPHASE - TABELLEN'], true));

    for (const group of groups) {
      sheet1Rows.push([]);
      sheet1Rows.push(toRow([`Gruppe: ${group.name}`], true));
      sheet1Rows.push(
        toRow(
          [
            'Rang',
            'Spieler / Paarung',
            'Spiele',
            'Siege',
            'Niederlagen',
            'Satzverhältnis',
            'Satzdiff.',
            'Spielverhältnis',
            'Spieldiff.',
            'Punkte',
            'Status',
          ],
          true
        )
      );

      const advancingCount = tournament.stages?.find((s) => s.type === 'group')?.advancingPerGroup || 2;
      const standings = calculateGroupStandings(
        group,
        tournament.matches || [],
        tournament.participants || [],
        tournament.tieBreakRule,
        advancingCount,
        tournament.withdrawalRule || 'keep_played_walkover_open'
      );

      for (const row of standings) {
        const playerName = formatParticipantById(row.participantId, tournament.participants, users);
        const setRatio = `${row.setsWon}:${row.setsLost}`;
        const setDiff = row.setDiff > 0 ? `+${row.setDiff}` : String(row.setDiff);
        const gameRatio = `${row.gamesWon}:${row.gamesLost}`;
        const gameDiff = row.gameDiff > 0 ? `+${row.gameDiff}` : String(row.gameDiff);
        const statusText = row.isAdvancing
          ? 'Qualifiziert für K.-o.'
          : row.rank <= advancingCount
          ? 'Aufsteiger'
          : 'Gruppenphase';

        sheet1Rows.push(
          toRow([
            row.rank,
            playerName,
            row.matchesPlayed,
            row.wins,
            row.losses,
            setRatio,
            setDiff,
            gameRatio,
            gameDiff,
            row.points,
            statusText,
          ])
        );
      }
    }
  }

  const sheet2Rows: Row[] = [];
  sheet2Rows.push(toRow([`${tournament.title} - Alle Begegnungen`], true));
  sheet2Rows.push(
    toRow([
      'Verein:',
      clubName,
      'Gesamtspiele:',
      (tournament.matches || []).length,
      'Erstellt am:',
      new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    ])
  );
  sheet2Rows.push([]);

  sheet2Rows.push(
    toRow(
      [
        'Nr.',
        'Phase / Gruppe',
        'Runde',
        'Spieler 1',
        'Spieler 2',
        'Satzergebnis',
        'Gewinner',
        'Status',
        'Frist / Termin',
        'Platz',
      ],
      true
    )
  );

  const allMatches = tournament.matches || [];
  allMatches.forEach((match, index) => {
    let phaseName = 'K.-o.-Runde';
    if (match.groupId) {
      const g = tournament.groups?.find((grp) => grp.id === match.groupId);
      phaseName = g ? g.name : 'Gruppe';
    } else {
      const s = tournament.stages?.find((stg) => stg.id === match.stageId);
      if (s) phaseName = s.name;
    }

    const p1 = formatParticipantById(match.participant1Id, tournament.participants, users);
    const p2 = formatParticipantById(match.participant2Id, tournament.participants, users);
    const score = formatScoreString(match);
    const winner = match.result?.winnerParticipantId
      ? formatParticipantById(match.result.winnerParticipantId, tournament.participants, users)
      : '-';
    const status =
      match.status === 'completed'
        ? 'Beendet'
        : match.status === 'walkover'
        ? 'Wertung (w/o)'
        : 'Ausstehend';
    const deadline = match.scheduledDate || match.deadlineDate || '-';
    const court = match.courtName || match.courtId || '-';

    sheet2Rows.push(
      toRow([
        index + 1,
        phaseName,
        match.roundLabel || `Runde ${match.roundIndex + 1}`,
        p1,
        p2,
        score,
        winner,
        status,
        deadline,
        court,
      ])
    );
  });

  void writeXlsxFile([
    {
      sheet: 'Endstand & Gruppen',
      data: sheet1Rows,
      columns: [8, 28, 9, 8, 13, 15, 11, 16, 12, 9, 24].map((width) => ({ width })),
    },
    {
      sheet: 'Begegnungen',
      data: sheet2Rows,
      columns: [6, 18, 18, 25, 25, 18, 25, 14, 16, 14].map((width) => ({ width })),
    },
  ]).toFile(filename);
}
