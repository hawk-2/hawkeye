import { expect, it } from 'vitest';
import type { DuelShot } from '@roost/match/types';
import { bursts, byLength, filterBursts } from './bursts';

const shot = (t_ms: number, over: Partial<DuelShot> = {}): DuelShot => ({
  duel_id: 'd1', player_id: 'a', t_ms, round: 1, n: 1, weapon: 'Vandal', hit: false, distance_m: 0.1, error_deg: 45, error_yaw_deg: 0, error_pitch_deg: 0, ...over,
});
const sizes = (shots: DuelShot[]) => bursts(shots).map(b => b.shots.length);

it('splits on a gap over 200 ms, another gun or another player', () => {
  expect(sizes([shot(0), shot(200), shot(401)])).toEqual([2, 1]);
  expect(sizes([shot(0), shot(100, { weapon: 'Ghost' })])).toEqual([1, 1]);
  expect(sizes([shot(0), shot(50, { player_id: 'b' }), shot(100), shot(150, { player_id: 'b' })])).toEqual([2, 2]);
});

it('takes the median of the shots after the first, in head radii', () => {
  // At 10 cm away a head radius covers 45 degrees.
  const [burst] = bursts([shot(0, { error_deg: 450 }), shot(100, { error_deg: 45 }), shot(200, { error_deg: 135 })]);
  expect(burst.error).toBeCloseTo(2);
  expect(bursts([shot(0), shot(100)])[0].error).toBeNull();
});

it('keeps a burst whole when its distance changes band', () => {
  const list = bursts([shot(0, { distance_m: 9 }), shot(100, { distance_m: 11 })]);
  expect(filterBursts(list, { weapon: '', band: 'near' })[0].shots).toHaveLength(2);
  expect(filterBursts(list, { weapon: '', band: 'mid' })).toEqual([]);
});

it('counts hits by length', () => {
  const rows = byLength(bursts([shot(0, { hit: true }), shot(1000), shot(1100, { hit: true }), shot(1200)]));
  expect(rows.map(r => [r.label, r.bursts, r.shots, r.hits])).toEqual([['1', 1, 1, 1], ['2–3', 1, 3, 1], ['4–6', 0, 0, 0], ['7+', 0, 0, 0]]);
});
