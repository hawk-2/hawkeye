import { describe, expect, it } from 'vitest';
import { headRadiusAngleDeg } from '@roost/match/duel';
import type { DuelShot, Engagement, Player } from '@roost/match/types';
import { median, ratio } from '@roost/match/format';
import { aimRows, aimStats, filterShots, headRadii, lobbyMedian, measures, medianPoint, spray, stripPlace, targetPoint, weaponOptions } from './aim';

const shot = (duel_id: string, player_id: string, n: number, error: number, extra: Partial<DuelShot> = {}): DuelShot =>
  ({ duel_id, player_id, t_ms: 0, round: 1, n, weapon: 'Vandal', hit: false, distance_m: 10, error_deg: error, error_yaw_deg: 0.5, error_pitch_deg: 1, ...extra });

describe('aim', () => {
  it('measures the head in radii', () => {
    expect(headRadiusAngleDeg(10)).toBeCloseTo(0.573, 2);
    expect(headRadiusAngleDeg(0)).toBeNull();
    expect(headRadiusAngleDeg(Number.NaN)).toBeNull();
    // 10 m away the head's radius covers about 0.57 degrees, so 2.9 degrees is about 5 head radii.
    expect(headRadii(shot('d', 'a', 1, 2.9))).toBeCloseTo(5.06, 1);
    expect(headRadii(shot('d', 'a', 1, 2, { distance_m: 0 }))).toBeNull();
  });

  it('takes medians, never means', () => {
    expect(median([])).toBeNull();
    expect(median([3])).toBe(3);
    expect(median([1, 100, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('shows the count behind each rate', () => {
    expect(ratio(2, 8)).toBe('25% (2 of 8)');
    expect(ratio(0, 0)).toBe('-');
  });

  it('keeps only first shots with an error', () => {
    const stats = aimStats([shot('d1', 'a', 1, 4, { hit: true }), shot('d1', 'a', 2, 50), shot('d1', 'b', 1, 2, { error_pitch_deg: -1 }), shot('d2', 'a', 1, 9)]);
    expect(stats.duels).toBe(2);
    expect(stats.firstShots).toBe(3);
    expect(stats.medianErrorDeg).toBe(4);
    expect(aimStats([shot('d1', 'a', 1, 4), shot('d1', 'b', 1, 2), shot('d1', 'c', 1, 9)]).medianErrorDeg).toBe(4);
    expect(stats.belowHead).toEqual({ n: 2, of: 3 });
    expect(stats.hit).toEqual({ n: 1, of: 3 });
    expect(aimStats([])).toMatchObject({ duels: 0, medianErrorDeg: null, belowHead: { n: 0, of: 0 } });
  });

  it('filters by gun and distance band, with 20 m in the middle band', () => {
    const shots = [shot('d', 'a', 1, 1, { weapon: 'Vandal', distance_m: 5 }), shot('d', 'a', 1, 1, { weapon: 'Ghost', distance_m: 20 }), shot('d', 'a', 1, 1, { distance_m: 21 })];
    expect(filterShots(shots, { weapon: 'Ghost', band: '' }).length).toBe(1);
    expect(filterShots(shots, { weapon: '', band: 'near' }).length).toBe(1);
    expect(filterShots(shots, { weapon: '', band: 'mid' }).length).toBe(1);
    expect(filterShots(shots, { weapon: '', band: 'far' }).length).toBe(1);
    expect(weaponOptions(shots)).toEqual(['Vandal', 'Ghost']);
  });

  it('gives every player a row in team then name order, with or without shots', () => {
    const players: Player[] = [
      { player_id: 'z', character_guids: [], team: 'Red', agent: 'Jett' },
      { player_id: 'y', character_guids: [], team: 'Blue', agent: 'Sage' },
      { player_id: 'x', character_guids: [], team: 'Blue', agent: null },
    ];
    const rows = aimRows(players, [shot('d1', 'z', 1, 3), shot('d1', 'ghost', 1, 5)]);
    expect(rows.map(r => r.playerId)).toEqual(['y', 'x', 'z', 'ghost']);
    expect(rows[1]).toMatchObject({ duels: 0, medianErrorDeg: null, hit: { n: 0, of: 0 } });
    expect(rows[2].duels).toBe(1);
  });

  it('leaves spray points with under 5 shots out', () => {
    const shots = [1, 2, 3].flatMap(n => ['a', 'b', 'c', 'd'].map(p => shot('d', p, n, n)));
    expect(spray(shots)).toEqual([]);
    shots.push(shot('d', 'e', 1, 10), shot('d', 'e', 2, 2));
    expect(spray(shots).map(p => p.n)).toEqual([1, 2]);
    expect(spray(shots)[0]).toMatchObject({ n: 1, shots: 5 });
    expect(spray(shots)[0].medianHeadRadii).toBeCloseTo(1.75, 2); // 1 degree at 10 m
  });

  it('places the crosshair around the head as the shooter saw it, in head radii', () => {
    // The head was to the right of the crosshair and above it, so the crosshair was left and low.
    const head = headRadiusAngleDeg(10)!;
    const point = targetPoint(shot('d', 'a', 1, 1, { error_yaw_deg: 2 * head, error_pitch_deg: 3 * head }))!;
    expect(point.x).toBeCloseTo(-2);
    expect(point.y).toBeCloseTo(-3);
    expect(targetPoint(shot('d', 'a', 1, 1, { distance_m: 0 }))).toBeNull();
    expect(medianPoint([{ x: 1, y: 5 }, { x: 2, y: 1 }, { x: 9, y: 2 }])).toEqual({ x: 2, y: 2 });
    expect(medianPoint([])).toBeNull();
  });

  const engagement = (extra: Partial<Engagement> = {}): Engagement => ({
    duel_id: 'd', player_id: 'a', opponent_id: 'b', round: 1, weapon: 'Vandal', first_shot_ms: 0, hit: false, distance_m: 10,
    first_shot_error_deg: 1, first_shot_error_heads: 2, first_sight_ms: null, placement_deg: null, placement_heads: null,
    reaction: 'no_sight', reaction_ms: null, flick: null, ...extra,
  });
  const flick = { onset_ms: 0, turned_deg: 9, target_moved_deg: 1, overshoot_deg: 1, overshoot_heads: 2, overshoot_side: null, settle_ms: null, fired_early: true };

  it('counts only the duels each number could be measured in', () => {
    const m = measures([shot('d1', 'a', 1, 1, { hit: true }), shot('d2', 'a', 1, 1)], [
      engagement({ reaction: 'measured', reaction_ms: 200, placement_heads: 4, flick }),
      engagement({ reaction: 'pre_aimed', placement_heads: 2, flick: { ...flick, settle_ms: 300, fired_early: false } }),
      engagement(),
    ]);
    expect(m.hit).toEqual({ value: 0.5, n: 2 });
    expect(m.reaction).toEqual({ value: 200, n: 1 });
    expect(m.placement).toEqual({ value: 3, n: 2 });
    expect(m.settle).toEqual({ value: 300, n: 1 });
    expect(m.early).toEqual({ value: 0.5, n: 2 });
    expect(measures([], []).overshoot).toEqual({ value: null, n: 0 });
  });

  it('takes the lobby median over players who have a value', () => {
    const with_ = (value: number | null) => ({ ...measures([], []), reaction: { value, n: 1 } });
    expect(lobbyMedian([with_(100), with_(null), with_(300)], 'reaction')).toBe(200);
    expect(lobbyMedian([with_(null)], 'reaction')).toBeNull();
  });

  it('puts better on the right whichever way the number runs', () => {
    expect(stripPlace(1, [1, 3, 5], true)).toBe(1);
    expect(stripPlace(1, [1, 3, 5], false)).toBe(0);
    expect(stripPlace(4, [4, 4], true)).toBe(0.5);
  });
});
