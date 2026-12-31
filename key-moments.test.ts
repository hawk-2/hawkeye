import { describe, expect, it } from 'vitest';
import type { Finding } from '@roost/match/types';
import { keyMoments, stopAfter } from './key-moments';
import type { Fight, PlayerRound } from './player-rounds';

const fight = (t_ms: number, result: Fight['result'], duel_id: string | null, opponentId = 'foe') => ({
  kind: 'fight', t_ms, result, opponentId, event: result === 'none' ? null : { t_ms: t_ms + 500 },
  duel: duel_id ? { duel_id, start_ms: t_ms - 3000, key_ms: t_ms, first_sight_ms: null } : null,
}) as unknown as Fight;
const round = (number: number, moments: PlayerRound['moments'], notes: PlayerRound['notes'] = []) => ({ round: number, moments, notes }) as unknown as PlayerRound;
const finding = (id: string, t_ms: number, extra: Partial<Finding> = {}): Finding => ({
  id, kind: 'x', topic: 'angle', tone: 'fix', player_id: 'me', opponent_id: null, round: 1, duel_id: null, t_ms, until_ms: null,
  severity: 0.5, title: '', detail: '', better: null, numbers: {}, marks: [], ...extra,
});
const rounds = [round(1, [fight(10_000, 'none', 'd1'), fight(20_000, 'won', 'd2'), fight(40_000, 'lost', 'd3')])];

describe('keyMoments', () => {
  it('stops at deaths and telling kills, and leaves out fights nobody won', () => {
    const plain = keyMoments(rounds, [], 'me');
    expect(plain.map(m => [m.id, m.key, m.tone])).toEqual([['d2', false, 'good'], ['d3', true, 'bad']]);
    const first = keyMoments([round(1, rounds[0].moments, [{ kind: 'first_kill', tone: 'good', t_ms: 20_000 }])], [], 'me');
    expect(first[0].key).toBe(true);
  });

  it('opens a duel a second before the first hit when nobody was seen earlier', () => {
    expect(keyMoments(rounds, [], 'me')[1].t_ms).toBe(39_000);
  });

  it('opens a duel on the way in, with what was found there', () => {
    const duel = fight(20_000, 'won', 'd2');
    duel.duel!.start_ms = 14_000;
    duel.duel!.approach_ms = { me: 14_500, foe: 14_000 };
    const all = keyMoments([round(1, [duel])], [finding('a', 15_000)], 'me');
    expect(all.map(m => [m.t_ms, m.findings.length])).toEqual([[14_500, 1]]);
  });

  it('puts a finding with its duel, or with the fight it led to, worst first', () => {
    const all = keyMoments(rounds, [
      finding('a', 9000, { duel_id: 'd1', severity: 0.2 }), finding('b', 37_000, { severity: 0.3 }), finding('c', 39_900, { duel_id: 'd3', severity: 0.9 }),
      finding('d', 38_000, { opponent_id: 'someone else' }), finding('e', 5000, { player_id: 'foe' }),
    ], 'me');
    expect(all.map(m => [m.id, m.findings.map(f => f.id)])).toEqual([['d1', ['a']], ['d2', []], ['finding-d', ['d']], ['d3', ['c', 'b']]]);
    expect(all[0].key).toBe(true);
  });

  it('gives nearby findings without a fight one stop', () => {
    const all = keyMoments([round(1, [])], [finding('a', 1000), finding('b', 3000, { tone: 'good' }), finding('c', 9000, { tone: 'good' })], 'me');
    expect(all.map(m => [m.findings.length, m.key, m.tone])).toEqual([[2, true, 'bad'], [1, false, 'good']]);
  });

  it('stops at a won fight for a serious aim mistake, not a small one or a note', () => {
    const stops = (extra: Partial<Finding>) => keyMoments(rounds, [finding('a', 20_000, { duel_id: 'd2', ...extra })], 'me')[0].key;
    expect([stops({ topic: 'aim', severity: 0.4 }), stops({ topic: 'aim', severity: 0.6 }), stops({ severity: 0.4 }), stops({ tone: 'info', severity: 0.9 })]).toEqual([false, true, true, false]);
  });

  it('puts a missed trade that was found in two ways in one stop', () => {
    const trade = { kind: 'trade', t_ms: 30_000, tried: false, teammateId: 'pal' } as unknown as PlayerRound['moments'][number];
    const all = keyMoments([round(1, [trade])], [finding('a', 30_000, { kind: 'missed_trade' })], 'me');
    expect(all.map(m => [m.id, m.findings.length])).toEqual([['trade-1-30000', 1]]);
  });

  it('steps between the stops only', () => {
    const all = keyMoments(rounds, [], 'me');
    expect(stopAfter(all, 0, 1)?.id).toBe('d3');
    expect(stopAfter(all, 39_000, 1)).toBeNull();
    expect(stopAfter(all, 50_000, -1)?.id).toBe('d3');
  });
});
