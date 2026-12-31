import { describe, expect, it } from 'vitest';
import type { Cast, CastImpact } from '@roost/match/types';
import { abilityOutcomes, describeDid, mostTelling, type JudgedCast } from './utility-impact';

const cast = (t: number, player: string, verdict: CastImpact['verdict'] | null, met: number[] = [], rounds: number[] = []): Cast => ({
  t_ms: t, round: 1, player_id: player, slot: 'E', buy_phase: false, at: null, effects: [],
  ...(verdict ? { impact: { verdict, did: [], elsewhere: rounds.length ? { rounds, met } : null } } : {}),
});

describe('abilityOutcomes', () => {
  const players = [{ player_id: 'p-2' }, { player_id: 'p-1' }];
  const casts = [cast(1, 'p-1', 'strong', [2], [2, 3]), cast(2, 'p-1', 'none', [], [2]), cast(3, 'p-1', 'maybe'), cast(4, 'p-1', null), cast(5, 'p-2', 'hurt')];
  it('counts what worked and adds up the other rounds', () => {
    const rows = abilityOutcomes(casts, players, null);
    expect(rows.map(r => [r.playerId, r.casts.length, r.worked])).toEqual([['p-2', 1, 0], ['p-1', 3, 1]]);
    expect(rows[0].elsewhere).toBeNull();
    expect(rows[1].elsewhere).toEqual({ met: 1, rounds: 3 });
  });
  it('keeps to one player, and ignores casts nobody judged', () => {
    expect(abilityOutcomes(casts, players, 'p-1').map(r => r.casts.length)).toEqual([3]);
    expect(abilityOutcomes([cast(4, 'p-1', null)], players, null)).toEqual([]);
  });
});

it('opens on the most telling cast', () => {
  const casts = [cast(1, 'p-1', 'none'), cast(2, 'p-1', 'some'), cast(3, 'p-1', 'hurt')] as JudgedCast[];
  expect(mostTelling(casts)?.t_ms).toBe(3);
});

it('says what a cast did, and leaves out what it does not know', () => {
  expect(describeDid({ kind: 'blinded', player_ids: ['p-1'], value: 1.5, inferred: false })).toEqual({ label: 'Blinded', amount: '1.5 s' });
  expect(describeDid({ kind: 'set_up_kill', player_ids: ['p-1'], value: null, inferred: true })).toEqual({ label: 'Set up a kill', amount: null });
  expect(describeDid({ kind: 'toString', player_ids: [], value: 1, inferred: false })).toBeNull();
});
