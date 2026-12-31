import { describe, expect, it } from 'vitest';
import type { Insight, Player, ReportPlayer } from '@roost/match/types';
import { STATS, axis, outcome, played, recurring, sideTotal, tally, tallyBy, totals, trend, type Played, type Saved, type StatId } from './trends';

// Made-up matches: two players, round numbers.
const players = [{ player_id: 'me', team: 'Blue', agent: 'Jett' }, { player_id: 'them', team: 'Red', agent: 'Sova' }] as Player[];

function reportPlayer(id: string, values: Partial<ReportPlayer> = {}): ReportPlayer {
  return {
    player_id: id, rounds: 10, adr: 100, kast: 0.5, acs: 200, kills: 5, deaths: 5, hits: { head: 1, body: 9, legs: 0 },
    first_kills: 0, first_deaths: 0, trades: { deaths_traded: 1, deaths_untraded: 3 }, sides: {}, ...values,
  } as ReportPlayer;
}

function saved(id: string, addedAt: number, options: { wins?: [number, number]; map?: string; me?: Partial<ReportPlayer>; fixes?: [string, string][]; playerId?: string | null; report?: boolean } = {}): Saved {
  const { wins = [1, 0], map = 'Haven', me, fixes = [], playerId = 'me', report = true } = options;
  return {
    id, addedAt, playerId,
    match: {
      players, map: { id: map, geometry: null, name: map },
      rounds: ['Blue', 'Red'].flatMap((team, i) => Array.from({ length: wins[i] }, () => ({ winner_team_name: team }))),
      duels: [{ subject_id: 'me', opponent_id: 'them' }],
    } as unknown as Saved['match'],
    report: report ? {
      players: [reportPlayer('me', me), reportPlayer('them', { adr: 50 })],
      insights: fixes.map(([kind, title]) => ({ kind, title, player_id: 'me', tone: 'fix' }) as Insight),
    } : null,
  };
}
const stat = (id: StatId) => STATS.find(s => s.id === id)!;

describe('trends across saved matches', () => {
  it('keeps matches with a known player, oldest saved first', () => {
    const list = played([saved('b', 2), saved('a', 1), saved('c', 3, { playerId: null }), saved('d', 4, { playerId: 'gone' })]);
    expect(list.map(m => m.id)).toEqual(['a', 'b']);
  });

  it('scores a match from the player’s side', () => {
    const of = (wins: [number, number]) => outcome(saved('a', 1, { wins }) as Played).result;
    expect([of([13, 5]), of([5, 13]), of([12, 12])]).toEqual(['won', 'lost', 'drawn']);
    expect(tally(played([saved('a', 1, { wins: [13, 5] }), saved('b', 2, { wins: [4, 13] })]))).toEqual({ matches: 2, won: 1, lost: 1, drawn: 0, roundsWon: 17, rounds: 35 });
  });

  it('weighs matches by their rounds and hits, not equally', () => {
    const list = played([
      saved('a', 1, { me: { rounds: 30, adr: 100, hits: { head: 0, body: 90, legs: 0 } } }),
      saved('b', 2, { me: { rounds: 10, adr: 200, hits: { head: 10, body: 0, legs: 0 } } }),
    ]);
    expect(trend(list, stat('adr')).pooled).toBe(125);
    expect(trend(list, stat('headshots')).pooled).toBeCloseTo(0.1);
  });

  it('weighs the lobby by the same rounds as the player', () => {
    // Each lobby value is the middle of the two players: 75, then 125.
    const list = played([saved('a', 1, { me: { rounds: 30, adr: 100 } }), saved('b', 2, { me: { rounds: 10, adr: 200 } })]);
    expect(trend(list, stat('adr'))).toMatchObject({ pooled: 125, lobby: 87.5 });
    // A match the player has no number for doesn't move the lobby either.
    list.push(...played([saved('c', 3, { me: { rounds: 0, adr: null as unknown as number } })]));
    expect(trend(list, stat('adr')).lobby).toBe(87.5);
  });

  it('adds up the balance of first kills and first deaths', () => {
    const list = played([saved('a', 1, { me: { first_kills: 4, first_deaths: 1 } }), saved('b', 2, { me: { first_kills: 0, first_deaths: 5 } })]);
    const result = trend(list, stat('firsts'));
    expect(result.points.map(p => p.value)).toEqual([3, -5]);
    expect(result.pooled).toBe(-2);
  });

  it('leaves a gap for a match without a report or without that number', () => {
    const list = played([saved('a', 1, { report: false }), saved('b', 2)]);
    expect(trend(list, stat('adr'))).toMatchObject({ known: 1, pooled: 100, points: [{ value: null }, { value: 100, lobby: 75 }] });
    expect(trend(list, stat('moving'))).toMatchObject({ known: 0, pooled: null, lobby: null });
  });

  it('finds what came up more than once, but never a nemesis', () => {
    const list = played([
      saved('a', 1, { fixes: [['moving_shots', 'Movement inaccuracy'], ['nemesis', 'Losing to Yoru'], ['weapon_weak', 'Missing with Vandal']] }),
      saved('b', 2, { fixes: [['moving_shots', 'Movement inaccuracy'], ['nemesis', 'Losing to Yoru'], ['weapon_weak', 'Missing with Phantom']] }),
    ]);
    expect(recurring(list, 'fix').map(r => [r.title, r.matches.map(m => m.id)])).toEqual([['Movement inaccuracy', ['a', 'b']]]);
    expect(recurring(list, 'strength')).toEqual([]);
  });

  it('groups by map, most played first', () => {
    const list = played([saved('a', 1, { map: 'Bind' }), saved('b', 2), saved('c', 3, { wins: [0, 1] })]);
    expect(tallyBy(list, m => m.match.map.name ?? null).map(r => [r.name, r.won, r.lost])).toEqual([['Haven', 1, 1], ['Bind', 1, 0]]);
  });

  it('totals duels, kills and each side', () => {
    const attack = { rounds: 5, rounds_won: 2, kills: 3, deaths: 4, adr: 100, kast: 0.6 };
    const list = played([saved('a', 1, { me: { sides: { attack } } }), saved('b', 2, { me: { sides: { attack: { ...attack, rounds: 15, adr: 200 } } } }), saved('c', 3, { report: false })]);
    expect(totals(list)).toEqual({ kills: 10, deaths: 10, duels: 3 });
    expect(sideTotal(list, 'attack')).toMatchObject({ rounds: 20, won: 4, adr: 175, kills: 6 });
    expect(sideTotal(list, 'defense')).toMatchObject({ rounds: 0, adr: null });
  });

  it('puts round numbers on the axis around every value', () => {
    expect(axis([112, 178])).toEqual({ low: 100, high: 200, step: 50 });
    expect(axis([0.19, 0.2], 0.05)).toEqual({ low: 0.15, high: 0.2, step: 0.05 });
    expect(axis([1, 1], 1)).toEqual({ low: 0, high: 2, step: 1 });
    for (const values of [[0.12, 0.31], [-3, 4], [0, 0], [2, 2], [0.2], [-5, -5]]) {
      const { low, high } = axis(values);
      expect(low).toBeLessThanOrEqual(Math.min(...values));
      expect(high).toBeGreaterThanOrEqual(Math.max(...values));
      expect(high).toBeGreaterThan(low);
    }
  });
});
