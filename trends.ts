/**
 * One visitor across the matches saved on their device. They say which player they were in each
 * match; nothing in a replay links the matches. Rates are pooled from counts, so a long match
 * weighs more than a short one.
 */
import { duelsInvolving, score } from '@roost/match/match-facts';
import { median } from '@roost/match/format';
import type { Insight, Match, Report, ReportPlayer } from '@roost/match/types';

export type TrendMatch = Pick<Match, 'players' | 'rounds' | 'duels' | 'map'>;
/** A saved match. `playerId` is who the visitor said they were, or null when they haven't. */
export interface Saved { id: string; addedAt: number; match: TrendMatch; report: Pick<Report, 'players' | 'insights'> | null; playerId: string | null }
export type Played = Saved & { playerId: string };

export type Result = 'won' | 'lost' | 'drawn';
export interface Outcome { mine: number; theirs: number; result: Result }

/** Charts join their points, and speak of a line, from this many matches. */
export const MIN_LINE = 3;
/** A finding keeps coming up once it was in this many matches. */
export const MIN_REPEATS = 2;

/** Matches where the visitor picked a player the match has, oldest saved first. */
export function played(saved: readonly Saved[]): Played[] {
  return saved
    .filter((s): s is Played => s.playerId !== null && s.match.players.some(p => p.player_id === s.playerId))
    .sort((a, b) => a.addedAt - b.addedAt);
}

export function agentOf(item: Played): string | null {
  return item.match.players.find(p => p.player_id === item.playerId)?.agent ?? null;
}

export function outcome({ match, playerId }: Played): Outcome {
  const team = match.players.find(p => p.player_id === playerId)?.team;
  const teams = score(match);
  const mine = teams.find(t => t.team === team)?.wins ?? 0;
  const theirs = teams.filter(t => t.team !== team).reduce((sum, t) => sum + t.wins, 0);
  return { mine, theirs, result: mine > theirs ? 'won' : mine < theirs ? 'lost' : 'drawn' };
}

export type StatId = 'adr' | 'kast' | 'headshots' | 'firsts' | 'traded' | 'moving' | 'acs';
/** `n` out of `of`. The value is n / of, except for a balance, where it is n and pools to a sum. */
interface Parts { n: number; of: number }
export interface Stat { id: StatId; balance?: boolean; parts(player: ReportPlayer): Parts | null }

const perRound = (average: number | null, rounds: number): Parts | null => (average === null || !rounds ? null : { n: average * rounds, of: rounds });

export const STATS: Stat[] = [
  { id: 'adr', parts: p => perRound(p.adr, p.rounds) },
  { id: 'kast', parts: p => perRound(p.kast, p.rounds) },
  { id: 'headshots', parts: p => ({ n: p.hits.head, of: p.hits.head + p.hits.body + p.hits.legs }) },
  { id: 'firsts', balance: true, parts: p => ({ n: p.first_kills - p.first_deaths, of: p.rounds }) },
  { id: 'traded', parts: p => ({ n: p.trades.deaths_traded, of: p.trades.deaths_traded + p.trades.deaths_untraded }) },
  { id: 'moving', parts: p => (p.movement ? { n: p.movement.moving.shots, of: p.movement.shots } : null) },
  { id: 'acs', parts: p => perRound(p.acs, p.rounds) },
];

function valueOf(stat: Stat, player: ReportPlayer | undefined): number | null {
  const parts = player ? stat.parts(player) : null;
  return parts?.of ? (stat.balance ? parts.n : parts.n / parts.of) : null;
}

/** One match on a chart. `lobby` is the middle of that match's ten players, the visitor included. */
export interface TrendPoint { id: string; value: number | null; lobby: number | null }
export interface Trend { points: TrendPoint[]; known: number; /** Every match together. */ pooled: number | null; /** The matches' lobby values, weighted like `pooled`. Not a sum, so it says nothing next to a balance. */ lobby: number | null }

export function trend(matches: readonly Played[], stat: Stat): Trend {
  let n = 0;
  let of = 0;
  // Weighted by the same rounds or counts as the visitor's own number, so the two can be compared.
  let lobbyN = 0;
  let lobbyOf = 0;
  const points = matches.map(({ id, playerId, report }): TrendPoint => {
    const me = report?.players.find(p => p.player_id === playerId);
    const value = valueOf(stat, me);
    if (value === null) return { id, value: null, lobby: null };
    const parts = stat.parts(me!)!;
    n += parts.n;
    of += parts.of;
    const lobby = median(report!.players.map(p => valueOf(stat, p)).filter((v): v is number => v !== null));
    if (lobby !== null) {
      lobbyN += lobby * parts.of;
      lobbyOf += parts.of;
    }
    return { id, value, lobby };
  });
  return {
    points, known: points.filter(p => p.value !== null).length,
    pooled: of ? (stat.balance ? n : n / of) : null,
    lobby: lobbyOf ? lobbyN / lobbyOf : null,
  };
}

export interface Recurring { kind: string; title: string; matches: Played[] }

/**
 * Findings that were in several matches, most frequent first. The title is part of what makes them
 * the same: missing with the Vandal and with the Phantom are two things. A "nemesis" is left out,
 * because the next match's Jett is someone else.
 */
export function recurring(matches: readonly Played[], tone: Insight['tone']): Recurring[] {
  const found = new Map<string, Recurring>();
  for (const item of matches) {
    const mine = item.report?.insights.filter(i => i.player_id === item.playerId && i.tone === tone && i.kind !== 'nemesis') ?? [];
    for (const { kind, title } of mine) {
      const key = `${kind} ${title}`;
      const row = found.get(key) ?? { kind, title, matches: [] };
      if (row.matches.at(-1) !== item) row.matches.push(item);
      found.set(key, row);
    }
  }
  return [...found.values()].filter(row => row.matches.length >= MIN_REPEATS)
    .sort((a, b) => b.matches.length - a.matches.length || a.title.localeCompare(b.title));
}

export interface Tally { matches: number; won: number; lost: number; drawn: number; roundsWon: number; rounds: number }

export function tally(matches: readonly Played[]): Tally {
  const total: Tally = { matches: matches.length, won: 0, lost: 0, drawn: 0, roundsWon: 0, rounds: 0 };
  for (const item of matches) {
    const { mine, theirs, result } = outcome(item);
    total[result]++;
    total.roundsWon += mine;
    total.rounds += mine + theirs;
  }
  return total;
}

/** Tallies by map or agent, most played first. */
export function tallyBy(matches: readonly Played[], name: (item: Played) => string | null): (Tally & { name: string })[] {
  const groups = new Map<string, Played[]>();
  for (const item of matches) {
    const key = name(item) ?? 'Unknown';
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, items]) => ({ name: key, ...tally(items) }))
    .sort((a, b) => b.matches - a.matches || a.name.localeCompare(b.name));
}

export interface Totals { kills: number; deaths: number; duels: number }

export function totals(matches: readonly Played[]): Totals {
  const sum: Totals = { kills: 0, deaths: 0, duels: 0 };
  for (const { match, report, playerId } of matches) {
    const me = report?.players.find(p => p.player_id === playerId);
    sum.kills += me?.kills ?? 0;
    sum.deaths += me?.deaths ?? 0;
    sum.duels += duelsInvolving(match.duels, playerId).length;
  }
  return sum;
}

export interface SideTotal { rounds: number; won: number; adr: number | null; kast: number | null; kills: number; deaths: number }

export function sideTotal(matches: readonly Played[], side: 'attack' | 'defense'): SideTotal {
  const total: SideTotal = { rounds: 0, won: 0, adr: null, kast: null, kills: 0, deaths: 0 };
  const pool = { adr: { n: 0, of: 0 }, kast: { n: 0, of: 0 } };
  for (const { report, playerId } of matches) {
    const part = report?.players.find(p => p.player_id === playerId)?.sides[side];
    if (!part?.rounds) continue;
    total.rounds += part.rounds;
    total.won += part.rounds_won ?? 0;
    total.kills += part.kills ?? 0;
    total.deaths += part.deaths ?? 0;
    for (const key of ['adr', 'kast'] as const) {
      const value = part[key];
      if (typeof value !== 'number') continue;
      pool[key].n += value * part.rounds;
      pool[key].of += part.rounds;
    }
  }
  if (pool.adr.of) total.adr = pool.adr.n / pool.adr.of;
  if (pool.kast.of) total.kast = pool.kast.n / pool.kast.of;
  return total;
}

/** Ends for a chart's axis and the step between its lines: round numbers with room for every value. `finest` is the smallest step the labels can show. */
export function axis(values: readonly number[], finest = 0): { low: number; high: number; step: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) || 1;
  const power = 10 ** Math.floor(Math.log10(span / 2));
  const step = Math.max(finest, [1, 2, 5, 10].map(m => m * power).find(s => span / s <= 3) ?? span);
  const tidy = (value: number) => Number(value.toPrecision(12));
  const low = Math.floor(min / step);
  const high = Math.ceil(max / step);
  // Every value the same and on a line: leave a step either side.
  const flat = low === high ? 1 : 0;
  return { low: tidy((low - flat) * step), high: tidy((high + flat) * step), step: tidy(step) };
}
