/** The scoreboard, from report.json when there is one and from match.json's basic stats when there isn't. */
import type { Match, Report, ReportRound } from '@roost/match/types';

export type SideChoice = 'all' | 'attack' | 'defense';
export type StatKey = 'acs' | 'kills' | 'deaths' | 'assists' | 'plusMinus' | 'kast' | 'adr' | 'headshots' | 'firstKills' | 'firstDeaths' | 'multikills' | 'clutches';

export interface ScoreRow extends Record<StatKey, number | null> { playerId: string; team: string; rounds: number | null }

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** One row per player, best combat score first (or most kills when there is no score). */
export function scoreRows(match: Pick<Match, 'players' | 'stats'>, report: Report | null, side: SideChoice = 'all'): ScoreRow[] {
  const rows = match.players.map((player): ScoreRow => {
    const base = { playerId: player.player_id, team: player.team };
    const found = report?.players.find(p => p.player_id === player.player_id);
    if (!found) {
      const stats = side === 'all' ? match.stats[player.player_id] ?? {} : {};
      const kills = finite(stats.kills);
      const deaths = finite(stats.deaths);
      return {
        ...base, rounds: finite(stats.rounds_played), acs: null, kills, deaths, assists: null,
        plusMinus: kills !== null && deaths !== null ? kills - deaths : null, kast: null, adr: finite(stats.adr),
        headshots: finite(stats.headshot_rate), firstKills: null, firstDeaths: null, multikills: null, clutches: null,
      };
    }
    if (side !== 'all') {
      const part = found.sides[side] ?? {};
      const kills = finite(part.kills);
      const deaths = finite(part.deaths);
      return {
        ...base, rounds: finite(part.rounds), acs: null, kills, deaths, assists: finite(part.assists),
        plusMinus: kills !== null && deaths !== null ? kills - deaths : null, kast: finite(part.kast), adr: finite(part.adr),
        headshots: null, firstKills: finite(part.first_kills), firstDeaths: finite(part.first_deaths), multikills: null, clutches: null,
      };
    }
    return {
      ...base, rounds: found.rounds, acs: finite(found.acs), kills: found.kills, deaths: found.deaths, assists: finite(found.assists),
      plusMinus: found.plus_minus, kast: finite(found.kast), adr: finite(found.adr), headshots: finite(found.headshot_rate),
      firstKills: found.first_kills, firstDeaths: found.first_deaths,
      multikills: Object.entries(found.multikills).reduce((sum, [kills, rounds]) => sum + (Number(kills) >= 3 ? rounds : 0), 0),
      clutches: found.clutches.won,
    };
  });
  const order = (row: ScoreRow) => row.acs ?? row.adr ?? row.kills ?? -1;
  return rows.sort((a, b) => order(b) - order(a) || a.playerId.localeCompare(b.playerId));
}

export interface Moment { kind: 'ace' | 'clutch' | 'multikill'; playerId: string; round: number; size: number; t_ms: number | null }

/** The match's standout plays, biggest first: clutches won against two or more, and rounds with four or more kills. One per player and round. */
export function moments(rounds: readonly ReportRound[]): Moment[] {
  const found: (Moment & { weight: number })[] = [];
  for (const round of rounds) {
    for (const clutch of round.clutches) {
      if (clutch.won && clutch.enemies >= 2) found.push({ kind: 'clutch', playerId: clutch.player_id, round: round.round, size: clutch.enemies, t_ms: clutch.t_ms, weight: clutch.enemies * 2 });
    }
    for (const multi of round.multikills) {
      if (multi.kills < 4 || found.some(m => m.round === round.round && m.playerId === multi.player_id)) continue;
      const first = round.events.find(e => e.kind === 'kill' && e.player_id === multi.player_id);
      found.push({ kind: multi.kills >= 5 ? 'ace' : 'multikill', playerId: multi.player_id, round: round.round, size: multi.kills, t_ms: first?.t_ms ?? null, weight: multi.kills + 0.5 });
    }
  }
  return found.sort((a, b) => b.weight - a.weight || a.round - b.round).map(({ weight: _weight, ...moment }) => moment);
}
