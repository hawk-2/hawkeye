/** Every stat the app compares players on: what it's called, which way is better, and its value for each player. */
import type { Match, Report, ReportPlayer, Tone } from '@roost/match/types';
import { median } from '@roost/match/format';
import { scoreRows, type ScoreRow, type SideChoice, type StatKey } from './scoreboard';
import { standingIn, verdict, type VerdictRule } from './verdict';

export type StatId = StatKey | 'traded' | 'tradesTaken' | 'diedAlone' | 'moving';

export interface StatDef extends VerdictRule {
  id: StatId; label: string;
  /** What it measures, in a few words. */
  what: string;
  format(value: number): string;
}

const whole = (value: number) => String(Math.round(value));
const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

export const STATS: Record<StatId, StatDef> = Object.fromEntries(([
  { id: 'acs', label: 'ACS', what: 'Combat score per round', format: whole },
  { id: 'adr', label: 'ADR', what: 'Damage per round', format: whole },
  { id: 'kast', label: 'KAST', what: 'Rounds with a kill, assist, survival or trade', format: percent },
  { id: 'headshots', label: 'Headshots', what: 'Share of hits that were headshots', format: percent },
  { id: 'kills', label: 'Kills', what: 'Enemies killed', format: whole },
  { id: 'deaths', label: 'Deaths', what: 'Times died', format: whole, lowerIsBetter: true },
  { id: 'assists', label: 'Assists', what: 'Kills helped with', format: whole, onlyGood: true },
  { id: 'plusMinus', label: '+/−', what: 'Kills minus deaths', format: signed, atLeast: 3 },
  { id: 'firstKills', label: 'First kills', what: 'Rounds opened with a kill', format: whole, onlyGood: true, atLeast: 1 },
  { id: 'firstDeaths', label: 'First deaths', what: 'Rounds you were first to die', format: whole, lowerIsBetter: true, atLeast: 1 },
  { id: 'multikills', label: 'Multikills', what: 'Rounds with 3+ kills', format: whole, onlyGood: true, atLeast: 1 },
  { id: 'clutches', label: 'Clutches', what: 'Rounds won as the last one alive', format: whole, onlyGood: true, atLeast: 1 },
  { id: 'traded', label: 'Deaths traded', what: 'Deaths a teammate traded', format: percent },
  { id: 'tradesTaken', label: 'Trades taken', what: 'Deaths near you that you traded', format: percent },
  { id: 'diedAlone', label: 'Died isolated', what: 'Deaths over 15 m from every teammate', format: percent, lowerIsBetter: true },
  { id: 'moving', label: 'Movement inaccuracy', what: 'First shots fired while moving', format: percent, lowerIsBetter: true },
] satisfies StatDef[]).map(def => [def.id, def])) as Record<StatId, StatDef>;

/** A player's own stats page, most telling first. */
export const BOARD: StatId[] = ['acs', 'adr', 'kast', 'headshots', 'firstKills', 'firstDeaths', 'traded', 'tradesTaken', 'diedAlone', 'moving'];

/** Rates over fewer cases than this get no verdict. */
export const FEW: Partial<Record<StatId, number>> = { headshots: 20, traded: 5, tradesTaken: 5, diedAlone: 5, moving: 10 };
/** Moving costs a player only when they hit this much less while doing it (MOVING_COSTS in coach.rs). */
const MOVING_COSTS = 0.8;

export interface Reading {
  playerId: string; value: number | null;
  /** Out of how many, for rates. */
  of: number | null;
  /** What to compare players on: the value, or for a count what it would be had they played every round. */
  even: number | null;
}

/** These add up over a match, so someone who joined late or left has fewer of them. */
const COUNTS = new Set<StatId>(['kills', 'deaths', 'assists', 'plusMinus', 'firstKills', 'firstDeaths', 'multikills', 'clutches']);

const rate = (part: number, of: number) => ({ value: of ? part / of : null, of });

function habit(id: StatId, player: ReportPlayer | undefined): { value: number | null; of: number | null } {
  if (!player) return { value: null, of: null };
  if (id === 'traded') return rate(player.trades.deaths_traded, player.trades.deaths_traded + player.trades.deaths_untraded);
  if (id === 'tradesTaken') return rate(player.trades.succeeded, player.trades.chances);
  if (id === 'diedAlone') return player.positioning ? rate(player.positioning.deaths_alone, player.positioning.deaths_with_teammates) : { value: null, of: null };
  const opening = player.movement?.opening;
  return opening ? rate(opening.moving.shots, opening.moving.shots + opening.still.shots) : { value: null, of: null };
}

export type Lobby = Record<StatId, Reading[]>;

/** Every player's value for every stat. */
export function lobby(match: Pick<Match, 'players' | 'stats'>, report: Report | null, side: SideChoice = 'all'): Lobby {
  const rows = scoreRows(match, report, side);
  const longest = Math.max(0, ...rows.map(row => row.rounds ?? 0));
  return Object.fromEntries((Object.keys(STATS) as StatId[]).map(id => [id, rows.map((row): Reading => {
    const player = report?.players.find(p => p.player_id === row.playerId);
    if (!(id in row)) {
      const found = side === 'all' ? habit(id, player) : { value: null, of: null };
      return { playerId: row.playerId, ...found, even: found.value };
    }
    const value = row[id as keyof ScoreRow] as number | null;
    const hits = player?.hits;
    return {
      playerId: row.playerId, value, of: id === 'headshots' && hits ? hits.head + hits.body + hits.legs : null,
      // The report leaves out guns nobody aims at the head, so a sniper isn't compared on those.
      even: value === null ? null : COUNTS.has(id) && row.rounds ? (value * longest) / row.rounds
        : id === 'headshots' ? report?.measures?.find(m => m.kind === 'headshots' && m.player_id === row.playerId)?.value ?? value : value,
    };
  })])) as Lobby;
}

export interface Judged extends Reading {
  id: StatId; tone: Tone | null; middle: number | null; low: number; high: number;
  /** 1 is best. Ties share the better place. */
  rank: number; players: number;
  /** Share of the lobby that did worse: 0 is worst, 1 best. */
  place: number | null;
  /** Too few cases to judge. */
  few: boolean;
}

export function judge(all: Lobby, id: StatId, playerId: string, report: Report | null = null): Judged | null {
  const mine = all[id].find(r => r.playerId === playerId);
  if (!mine || mine.value === null || mine.even === null) return null;
  const value = mine.even;
  const def = STATS[id];
  const values = all[id].flatMap(r => (r.even === null ? [] : [r.even]));
  const few = mine.of !== null && mine.of < (FEW[id] ?? 0);
  let tone = few ? null : verdict(value, values, def);
  if (id === 'moving' && tone === 'bad') {
    const opening = report?.players.find(p => p.player_id === playerId)?.movement?.opening;
    if (opening?.moving.accuracy != null && opening.still.accuracy != null && opening.moving.accuracy >= MOVING_COSTS * opening.still.accuracy) tone = null;
  }
  return {
    ...mine, id, tone, few, middle: median(values), low: Math.min(...values), high: Math.max(...values), players: values.length,
    rank: 1 + values.filter(v => (def.lowerIsBetter ? v < value : v > value)).length,
    place: standingIn(values, value, def.lowerIsBetter),
  };
}

/** The player's stats, bad ones first (worst place first), then the plain ones, then the good ones. */
export function board(all: Lobby, playerId: string, report: Report | null, ids: readonly StatId[] = BOARD): Judged[] {
  const order = (j: Judged) => (j.tone === 'bad' ? 0 : j.tone === null ? 1 : 2);
  return ids.map(id => judge(all, id, playerId, report)).filter((j): j is Judged => j !== null)
    .sort((a, b) => order(a) - order(b) || (a.tone ? (a.place ?? 0) - (b.place ?? 0) : 0));
}
