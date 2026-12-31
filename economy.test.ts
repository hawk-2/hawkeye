import { describe, expect, it } from 'vitest';
import { buyRounds, buyType, economyAnalysis, spending, spent, upsets } from './economy';
import type { Loadout, Match } from '@roost/match/types';

const loadout = (player_id: string, loadout_value: number): Loadout => ({
  player_id, loadout_value, credits_start: 1000, credits_left: 500, primary: null, sidearm: null, shield: null,
});
const players = ['a', 'b', 'c', 'd'].map(player_id => ({ player_id, team: 'Blue', agent: null, character_guids: [] }));
const match = {
  players: [...players, { player_id: 'e', team: 'Red', agent: null, character_guids: [] }],
  rounds: [{ number: 2, winner_team_name: 'Blue' }, { number: 3, winner_team_name: null }],
} as unknown as Match;

describe('economy', () => {
  it('uses average buy boundaries and pistol rounds', () => {
    expect([1999, 2000, 3299, 3300].map(value => buyType(2, value)))
      .toEqual(['Eco', 'Half buy', 'Half buy', 'Full buy']);
    expect(buyType(1, 3300)).toBe('Pistol');
    expect(buyType(13, 0)).toBe('Pistol');
  });
  it('uses four player averages and keeps pairings once with missing winners', () => {
    const rows = [...players.map(player => loadout(player.player_id, 3300)), loadout('e', 1999), loadout('missing', 99999)];
    const result = economyAnalysis(match, [{ round: 2, players: rows }, { round: 3, players: rows }]);
    expect(result.rounds[0].teams[0]).toMatchObject({ value: 13200, buy: 'Full buy' });
    expect(result.matchups).toEqual([{ first: 'Full buy', second: 'Eco', rounds: [2, 3], firstWon: 1, secondWon: 0 }]);
    expect(result.stats[0].categories[0]).toMatchObject({ won: 1, total: 1 });
  });
  it('shows no spending for refunds or missing credits', () => {
    expect(spent(loadout('a', 0))).toBe(500);
    expect(spent({ ...loadout('a', 0), credits_left: 1200 })).toBeNull();
    expect(spent({ ...loadout('a', 0), credits_start: null })).toBeNull();
  });
  it('finds rounds won while out-bought, per player', () => {
    // Four Blue players at 1,000 beat one Red player at 2,000: Red's total is lower, but not what each player had.
    const rows = (blue: number, red: number) => [...players.map(player => loadout(player.player_id, blue)), loadout('e', red)];
    const { rounds } = economyAnalysis(match, [{ round: 2, players: rows(1000, 2000) }, { round: 3, players: rows(1000, 5000) }]);
    expect(upsets(rounds)).toEqual([{ round: 2, winner: 'Blue', gap: 1000, buy: 'Eco', against: 'Half buy' }]);
    expect(upsets(economyAnalysis(match, [{ round: 2, players: rows(1001, 2000) }]).rounds)).toEqual([]);
    expect(buyRounds(rounds, 'Blue', 'Eco')).toEqual([2]); // round 3 has no known winner
  });
  it('averages spending over the rounds that have a number', () => {
    const rows = [{ round: 1, players: [loadout('a', 1000), loadout('b', 9000)] }, { round: 2, players: [{ ...loadout('a', 3000), credits_start: null, credits_left: null }] }];
    expect(spending(rows, id => id === 'a')).toEqual({ rounds: 2, loadout: 2000, spent: 500, left: 500 });
    expect(spending(rows, () => false)).toEqual({ rounds: 0, loadout: null, spent: null, left: null });
  });
});
