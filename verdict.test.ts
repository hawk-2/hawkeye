import { describe, expect, it } from 'vitest';
import type { Match, Report, ReportPlayer } from '@roost/match/types';
import { board, judge, lobby } from './stats';
import { against, gunVerdict, standingIn, verdict } from './verdict';

const TEN = [10, 11, 12, 20, 21, 22, 23, 30, 31, 32];

describe('verdict', () => {
  it('calls the bottom and top three of ten bad and good', () => {
    expect(TEN.map(v => verdict(v, TEN))).toEqual(['bad', 'bad', 'bad', null, null, null, null, 'good', 'good', 'good']);
    expect(verdict(10, TEN, { lowerIsBetter: true })).toBe('good');
  });

  it('needs a real gap, a lobby and a value', () => {
    expect(verdict(98, [98, 99, 100, 101, 102])).toBeNull();
    expect(verdict(1, [1, 5, 9])).toBeNull();
    expect(verdict(null, TEN)).toBeNull();
    expect(verdict(5, [5, 5, 5, 5])).toBeNull();
  });

  it('never calls a low count bad when it is not everyone’s job', () => {
    expect(verdict(0, [0, 1, 2, 3, 4], { onlyGood: true })).toBeNull();
    expect(verdict(4, [0, 1, 2, 3, 4], { onlyGood: true })).toBe('good');
  });

  it('shares a place between ties', () => {
    expect(standingIn([1, 1, 2], 1)).toBe(0.25);
    expect(standingIn([1, 1, 2], 1, true)).toBe(0.75);
    expect(standingIn([3, 3], 3)).toBeNull();
  });

  it('compares two numbers, and guns by the report’s rule', () => {
    expect(against(20, 30)).toBe('bad');
    expect(against(20, 30, { lowerIsBetter: true })).toBe('good');
    expect(against(29, 30)).toBeNull();
    expect(gunVerdict({ hit: 9, shots: 59 }, { hit: 200, shots: 930 })).toBe('bad');
    expect(gunVerdict({ hit: 1, shots: 20 }, { hit: 200, shots: 930 })).toBeNull();
  });
});

const split = (shots: number, hits: number) => ({ shots, hits, accuracy: shots ? hits / shots : null });
const player = (id: string, adr: number, movingHits: number): ReportPlayer => ({
  player_id: id, rounds: 10, score: null, acs: null, kills: 5, deaths: 5, assists: 0, plus_minus: 0, kd: 1, kast: 0.7, adr,
  damage_delta: null, headshot_rate: 0.2, hits: { head: 2, body: 3, legs: 0 }, first_kills: 0, first_deaths: 0, multikills: {},
  clutches: { played: 0, won: 0, by_size: [] },
  trades: { kills: 0, deaths_traded: 1, deaths_untraded: 1, chances: 0, tried: 0, succeeded: 0, deaths_near: 0, deaths_tried: 0, deaths_near_traded: 0 },
  plants: 0, defuses: 0, econ_rating: null, sides: {}, by_round: [],
  movement: {
    shots: 40, moving_rate: null, crouched_rate: null, moving: split(0, 0), still: split(0, 0), crouched: split(0, 0), standing: split(0, 0),
    opening: { moving: split(id === 'a' ? 15 : 4, movingHits), still: split(id === 'a' ? 5 : 16, id === 'a' ? 2 : 6) },
  },
});
const make = (movingHits: number) => {
  const players = [player('a', 60, movingHits), player('b', 100, 1), player('c', 110, 1), player('d', 120, 1), player('e', 150, 1)];
  const match = { players: players.map(p => ({ player_id: p.player_id, agent: null, team: 'Blue' })), stats: {} } as unknown as Match;
  return { match, report: { players } as unknown as Report };
};

describe('stats', () => {
  it('puts bad stats first and good ones last', () => {
    const { match, report } = make(1);
    const all = lobby(match, report);
    expect(judge(all, 'adr', 'a')).toMatchObject({ tone: 'bad', rank: 5, players: 5, middle: 110, place: 0 });
    expect(board(all, 'a', report).slice(0, 2).map(j => j.tone)).toEqual(['bad', 'bad']);
    expect(board(all, 'e', report).at(-1)).toMatchObject({ id: 'adr', tone: 'good' });
  });

  it('gives no verdict on few cases, and leaves out missing stats', () => {
    const { match, report } = make(1);
    const all = lobby(match, report);
    expect(judge(all, 'headshots', 'a')).toMatchObject({ few: true, tone: null });
    expect(judge(all, 'acs', 'a')).toBeNull();
    expect(judge(all, 'tradesTaken', 'a')).toBeNull();
  });

  it('compares counts as if everyone had played every round', () => {
    const { match, report } = make(1);
    // Five kills in half the rounds is ahead of five in all of them.
    report.players[4].rounds = 5;
    const all = lobby(match, report);
    expect(judge(all, 'kills', 'e')).toMatchObject({ value: 5, even: 10, tone: 'good', rank: 1 });
    expect(judge(all, 'deaths', 'e')).toMatchObject({ tone: 'bad' });
  });

  it('only blames shooting on the move when it costs accuracy', () => {
    for (const [hits, tone] of [[1, 'bad'], [6, null]] as const) {
      const { match, report } = make(hits);
      expect(judge(lobby(match, report), 'moving', 'a', report)!.tone).toBe(tone);
    }
  });
});
