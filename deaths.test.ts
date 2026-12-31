import { describe, expect, it } from 'vitest';
import type { Report } from '@roost/match/types';
import { deathsOf, thrownRounds } from './deaths';

const report = { rounds: [
  { round: 3, lost_from: { team: 'Blue', lead: 2, chance: 0.8, t_ms: 900 }, events: [
    { kind: 'kill', player_id: 'x', victim_id: 'a', death: { tags: ['first', 'untraded'], teammate_m: 20, traded: false, near_ids: [], tried_ids: [] } },
    { kind: 'kill', player_id: 'x', victim_id: 'b', death: null },
    { kind: 'revive', player_id: 'b', victim_id: 'a' },
  ] },
  { round: 4, lost_from: { team: 'Red', lead: 1, chance: 0.6, t_ms: 900 }, events: [{ kind: 'death', player_id: null, victim_id: 'a' }] },
] } as unknown as Report;

describe('deathsOf', () => {
  it('keeps their deaths in order, and not a revive', () => {
    expect(deathsOf(report, 'a').map(d => [d.round, d.tags])).toEqual([[3, ['first', 'untraded']], [4, []]]);
  });
});

describe('thrownRounds', () => {
  it('needs a lead of two', () => {
    expect([...thrownRounds(report).keys()]).toEqual([3]);
    expect(thrownRounds(null).size).toBe(0);
  });
});
