import { describe, expect, it } from 'vitest';
import { gunUsers, histogram, killsByRound, lobbyWith, playerWeapons, weaponAnalysis } from './weapons';
import { median, ratio } from '@roost/match/format';
import type { InsightKill, WeaponRow } from '@roost/match/types';
const row: WeaponRow = { player_id: 'a', weapon: 'Vandal', kills: 2, damage: 100, shots: 10, shots_hit: 3, head_hits: 1, body_hits: 2, leg_hits: 0 };
const kill = (distance_m: number | null, weapon: string | null = 'Vandal'): InsightKill => ({ t_ms: 0, round: 1, attacker_id: 'a', victim_id: null, weapon, headshot: null, distance_m, attacker_at: null, victim_at: null });
describe('weapons', () => {
  it('uses kill events for counts and rows for shots', () => {
    const result = weaponAnalysis([row], [kill(2), kill(5), kill(null, null)], [], null);
    expect(result.knownKills).toBe(2); expect(result.shots).toBe(10); expect(result.weapons.find(w => w.name === null)?.kills).toBe(1);
    expect(weaponAnalysis([row], [kill(2)], [], 'other').weapons).toEqual([]);
    expect(weaponAnalysis([], [{ ...kill(0, null), victim_id: 'a' }], [], null).events).toEqual([]);
    expect(playerWeapons([row], [])[0].rows).toHaveLength(1);
  });
  it('handles zero denominators, medians and bin boundaries', () => {
    expect(ratio(0, 0)).toBe('-'); expect(median([9, 1])).toBe(5);
    expect(histogram([kill(0), kill(5), kill(10), kill(null)], '*').bins.map(b => b.count)).toEqual([1, 1, 1]);
  });
  it('lists who used a gun and compares with everyone else', () => {
    const rows = [row, { ...row, weapon: 'Ghost', kills: 1 }, { ...row, player_id: 'b', kills: 5, shots: 30, shots_hit: 6, head_hits: 3, body_hits: 3 }];
    expect(gunUsers(rows, 'Vandal').map(user => [user.id, user.kills])).toEqual([['b', 5], ['a', 2]]);
    expect(gunUsers(rows, '*')[1]).toEqual({ id: 'a', kills: 3, shots: 20, hit: 6, head: 2, regions: 6 });
    expect(lobbyWith(rows, 'Vandal', 'a')).toEqual({ shots: 30, hit: 6, head: 3, regions: 6 });
    expect(lobbyWith(rows, 'Vandal', 'b')).toBeNull(); // 10 shots are too few
  });
  it('counts kills per round, quiet rounds included', () => {
    expect(killsByRound([kill(2), kill(3, 'Ghost')], 'Vandal', [1, 2])).toEqual([{ round: 1, kills: 1 }, { round: 2, kills: 0 }]);
    expect(killsByRound([kill(2), kill(3, 'Ghost')], '*', [1])).toEqual([{ round: 1, kills: 2 }]);
  });
});
