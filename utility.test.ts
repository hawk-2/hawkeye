import { describe, expect, it } from 'vitest';
import type { Cast, InsightKill, Player } from '@roost/match/types';
import { abilityRows, castKey, castsByRound, castsOf, describeEffects, effectLabel, effectTotals, filterCasts, fightKills, inFight, playerImpact, timeIntoRound, usedAbilities } from './utility';

const players: Player[] = [
  { player_id: 'a', character_guids: [], team: 'Red', agent: 'Skye' },
  { player_id: 'b', character_guids: [], team: 'Red', agent: 'Sage' },
  { player_id: 'c', character_guids: [], team: 'Blue', agent: 'Jett' },
];
const effect = (stat: string, value: number, targets: { player_id: string; value: number }[] = []) => ({ stat, value, targets });
const cast = (t_ms: number, player_id: string, slot: Cast['slot'], effects: Cast['effects'] = [], round = 1): Cast =>
  ({ t_ms, round, player_id, slot, buy_phase: false, at: null, effects });
const kill = (t_ms: number, attacker_id: string | null, victim_id: string | null, round = 1): InsightKill =>
  ({ t_ms, round, attacker_id, victim_id, weapon: 'Vandal', headshot: null, distance_m: null, attacker_at: null, victim_at: null });

describe('utility', () => {
  it('names only the stats it knows', () => {
    expect(effectLabel('EnemiesBlinded')).toBe('enemies blinded');
    expect(effectLabel('SomethingNew')).toBeNull();
    expect(describeEffects([effect('EnemiesBlinded', 2), effect('HealingDone', 80.4), effect('Mystery', 1)])).toBe('2 enemies blinded, 80 healing done');
    expect(describeEffects([])).toBe('No effect recorded');
  });

  it('adds the same stat up and skips unknown ones', () => {
    expect([...effectTotals([effect('EnemiesBlinded', 2), effect('EnemiesBlinded', 1), effect('Nope', 5)])]).toEqual([['EnemiesBlinded', 3]]);
  });

  it('adds up what each player did, set-ups included', () => {
    const casts = [
      cast(1000, 'a', 'Q', [effect('EnemiesBlinded', 2, [{ player_id: 'c', value: 1 }]), effect('AlliesBlinded', 1)]), cast(1500, 'a', 'X', [effect('EnemiesSlowed', 1), effect('EnemiesDazed', 2)]),
      cast(1600, 'b', 'C', [effect('HealingDone', 50)]),
    ];
    const economy = [{ round: 1, players: [{ player_id: 'a' }] }, { round: 2, players: [{ player_id: 'a' }] }];
    const [skye, sage, jett] = playerImpact(players, casts, fightKills(casts, [kill(3000, 'b', 'c')], players), economy);
    expect(skye).toEqual({ playerId: 'a', casts: 2, perRound: 1, ultimates: 1, blinded: 2, alliesBlinded: 1, hindered: 3, healing: 0, setUps: 1, slots: { Q: 1, X: 1 } });
    expect(sage).toMatchObject({ casts: 1, perRound: null, healing: 50, setUps: 0 });
    expect(jett).toMatchObject({ casts: 0, slots: {} });
  });

  it('lists abilities by agent and slot', () => {
    const casts = [cast(1, 'a', 'X'), cast(2, 'a', 'Q'), cast(3, 'b', 'C'), cast(4, 'c', 'E')];
    expect(usedAbilities(casts, players)).toEqual([{ agent: 'Jett', slot: 'E' }, { agent: 'Sage', slot: 'C' }, { agent: 'Skye', slot: 'Q' }, { agent: 'Skye', slot: 'X' }]);
    expect(usedAbilities([cast(1, 'nobody', 'C')], players)).toEqual([{ agent: null, slot: 'C' }]);
  });

  it('filters by ability, side, effect and round', () => {
    const casts = [cast(1, 'a', 'Q', [effect('EnemiesBlinded', 1)]), cast(2, 'a', 'E', [], 2), cast(3, 'c', 'Q', [], 1)];
    const defenseInRound1 = (round: number, team?: string) => (round === 1 && team === 'Blue' ? 'defense' : null);
    expect(filterCasts(casts, players, { abilities: new Set([castKey(casts[0])]), side: '', effect: false, round: null }, defenseInRound1).length).toBe(1);
    expect(filterCasts(casts, players, { abilities: new Set<string>(), side: 'defense', effect: false, round: null }, defenseInRound1).map(c => c.t_ms)).toEqual([3]);
    expect(filterCasts(casts, players, { abilities: new Set<string>(), side: '', effect: true, round: null }, defenseInRound1).map(c => c.t_ms)).toEqual([1]);
    expect(filterCasts(casts, players, { abilities: new Set<string>(), side: '', effect: false, round: 2 }, defenseInRound1).map(c => c.t_ms)).toEqual([2]);
  });

  it('gives one row per player and ability, with casts per round played', () => {
    const casts = [cast(1, 'a', 'Q', [effect('EnemiesBlinded', 2)]), cast(2, 'a', 'Q', [effect('EnemiesBlinded', 1)]), cast(3, 'a', 'X'), cast(4, 'c', 'C'), cast(5, 'gone', 'C')];
    const insights = { economy: [{ round: 1, players: [{ player_id: 'a' }] }, { round: 2, players: [{ player_id: 'a' }] }] };
    const rows = abilityRows(players, casts, insights, null);
    expect(rows.map(r => [r.name, r.slot])).toEqual([['Jett', 'C'], ['Skye', 'Q'], ['Skye', 'X'], ['gone', 'C']]);
    const skye = rows[1];
    expect(skye).toMatchObject({ casts: 2, roundsPlayed: 2, castsPerRound: 1, effects: [['enemies blinded', 3]] });
    expect(rows[3]).toMatchObject({ roundsPlayed: null, castsPerRound: null });
    expect(abilityRows(players, casts, insights, 'c').map(r => r.playerId)).toEqual(['c']);
    expect(abilityRows(players, casts, insights, 'b')).toEqual([]);
  });

  it('finds kills within 5 seconds after a teammate disabled the victim', () => {
    const casts = [
      cast(1000, 'a', 'Q', [effect('EnemiesBlinded', 1, [{ player_id: 'c', value: 2 }])]),
      cast(2000, 'a', 'E', [effect('EnemiesSlowed', 1, [{ player_id: 'c', value: 0.5 }])]),
      cast(4000, 'c', 'C', [effect('EnemiesBlinded', 1, [{ player_id: 'b', value: 1 }])]),
      cast(7000, 'a', 'Q', [effect('EnemiesDazed', 1, [{ player_id: 'c', value: 1 }])]),
      cast(9500, 'a', 'C', [effect('HealingDone', 30, [{ player_id: 'a', value: 30 }])]),
    ];
    const kills = [kill(5999, 'b', 'c'), kill(3000, 'a', 'a'), kill(4100, 'c', 'b'), kill(8000, 'b', 'c'), kill(7000, null, 'c'), kill(7000, 'gone', 'c')];
    const found = fightKills(casts, kills, players);
    // Picking the teammate who set the kill up has to keep it, not only the killer and the victim.
    expect(found.every(f => [f.kill.attacker_id!, f.kill.victim_id!, f.sources[0]!.cast.player_id].every(id => inFight(f, id)))).toBe(true);
    expect(found.some(f => inFight(f, 'nobody'))).toBe(false);
    // The first kill has two disabling casts behind it, and the slow is over 5 seconds old by the second.
    // Jett's kill after their own flash doesn't count: the cast has to be a teammate's.
    expect(found.map(f => [f.kill.t_ms, f.sources.map(s => s.label)])).toEqual([
      [5999, ['enemies blinded', 'enemies slowed']],
      [8000, ['enemies dazed']],
    ]);
    expect(fightKills([], kills, players)).toEqual([]);
  });

  it('splits each round into teams in time order, including quiet rounds', () => {
    const match = { rounds: [{ number: 1, start_ms: 0, end_ms: 9, winner_team: 'attack' as const, winner_team_name: 'Red', end_reason: 'elimination' }, { number: 2, start_ms: 100, end_ms: 200, winner_team: 'defense' as const }] };
    const rounds = castsByRound(match, [cast(50, 'c', 'C', [], 1), cast(20, 'a', 'Q', [], 1)], players);
    expect(rounds.map(r => [r.number, r.winner, r.endReason])).toEqual([[1, 'Red', 'elimination'], [2, 'defense', null]]);
    expect(rounds[0].teams.map(t => [t.team, t.casts.map(c => c.t_ms)])).toEqual([['Blue', [50]], ['Red', [20]]]);
    expect(rounds[1].teams.every(t => !t.casts.length)).toBe(true);
  });

  it('measures time from the start of the buy phase', () => {
    const rounds = [{ number: 1, start_ms: 60 }];
    expect(timeIntoRound(rounds, { round: 1, t_ms: 1060 })).toBe(1000);
    expect(timeIntoRound(rounds, { round: 1, t_ms: 0 })).toBe(0);
    expect(timeIntoRound(rounds, { round: 5, t_ms: 0 })).toBeNull();
  });
});
