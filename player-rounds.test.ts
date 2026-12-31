import { describe, expect, it } from 'vitest';
import type { Cast, Insights, Match, Overview, Report } from '@roost/match/types';
import { buyBand, fightOf, patterns, playerRounds, siteVisits, type Fight, type RoundSource } from './player-rounds';
import { roundTimelines } from '@roost/match/round-timeline';

/**
 * One 30 s round. `me` and `mate` are Red, `foe` and `other` are Blue. The mate dies first with me 5 m away,
 * I kill the other enemy, then the first one kills me.
 */
const players = ['me', 'mate', 'foe', 'other'].map((player_id, i) => ({ player_id, character_guids: [], team: i < 2 ? 'Red' : 'Blue', agent: player_id }));
const LENGTH = 31;
/** One sample a second. */
const track = (x: (second: number) => number, y = 0) => ({
  x: Array.from({ length: LENGTH }, (_, i) => x(i)), y: Array.from({ length: LENGTH }, () => y), yaw: Array.from({ length: LENGTH }, () => 0),
});
const duel = (duel_id: string, opponent_id: string, key_ms: number, winner_id: string | null) =>
  ({ duel_id, round: 1, start_ms: key_ms - 1500, end_ms: key_ms + 1000, key_ms, subject_id: 'me', opponent_id, winner_id, importance: 1, clip: '' });
const match = {
  players, duels: [duel('d1', 'foe', 14_000, null), duel('d2', 'other', 17_900, 'me'), duel('d3', 'foe', 25_000, 'foe')],
  rounds: [{ number: 1, start_ms: 0, end_ms: 30_000, winner_team: 'defense', winner_team_name: 'Blue', end_reason: 'elimination', sides: { Red: 'attack', Blue: 'defense' } }],
} as unknown as Match;
const kill = (t_ms: number, player_id: string, victim_id: string, alive: Record<string, number>, extra: object) => ({
  t_ms, clock_ms: t_ms, kind: 'kill', player_id, victim_id, assist_ids: [], weapon: 'Vandal', headshot: false, first: false, trades_event: null, alive, duel_id: null, ...extra,
});
const report = {
  players: players.map(p => ({ player_id: p.player_id, by_round: [{ round: 1, kills: p.player_id === 'me' ? 1 : 0, deaths: 1, assists: 0, damage: 100, score: 200, kast: true, survived: p.player_id === 'foe' }] })),
  rounds: [{
    round: 1, live_ms: 0, end_ms: 30_000, winner: 'Blue', end_reason: 'elimination', highlights: [], multikills: [],
    buys: [{ team: 'Red', loadout_avg: 3000, buy: 'half' }], clutches: [{ player_id: 'me', enemies: 2, won: false, t_ms: 10_000 }],
    events: [
      kill(10_000, 'foe', 'mate', { Red: 1, Blue: 2 }, { first: true, death: { tags: ['first', 'untraded'], teammate_m: 5, traded: false, near_ids: ['me'], tried_ids: [] } }),
      kill(18_000, 'me', 'other', { Red: 1, Blue: 1 }, { duel_id: 'd2' }),
      kill(25_100, 'foe', 'me', { Red: 0, Blue: 1 }, { duel_id: 'd3', death: { tags: ['last_alive'], teammate_m: null, traded: false, near_ids: [], tried_ids: [] } }),
    ],
  }],
} as unknown as Report;
const cast = (t_ms: number, player_id: string, extra: Partial<Cast> = {}): Cast => ({ t_ms, round: 1, player_id, slot: 'Q', buy_phase: false, at: null, effects: [], ...extra });
const shot = (duel_id: string, player_id: string, t_ms: number, hit: boolean) => ({ duel_id, player_id, t_ms, hit, round: 1, n: 1, weapon: 'Vandal', distance_m: 10, error_deg: 1, error_yaw_deg: 1, error_pitch_deg: 0 });
const loadout = (player_id: string, loadout_value: number) => ({ player_id, credits_start: 5000, credits_left: 1000, loadout_value, primary: 'Vandal', sidearm: null, shield: null });
const insights = {
  kills: [], weapons: [], spikes: [],
  shots: [shot('d2', 'other', 17_500, false), shot('d2', 'me', 17_900, true), shot('d2', 'me', 18_400, false)],
  engagements: [{ duel_id: 'd2', player_id: 'me', first_shot_error_heads: 3, reaction_ms: 200, flick: null }],
  casts: [
    cast(2000, 'me'), cast(4000, 'me', { effects: [{ stat: 'AlliesBlinded', value: 1, targets: [{ player_id: 'mate', value: 1 }] }] }),
    cast(500, 'me', { slot: 'C', buy_phase: true }),
    cast(12_000, 'foe', { effects: [{ stat: 'EnemiesBlinded', value: 1, targets: [{ player_id: 'me', value: 1 }] }] }),
  ],
  economy: [{ round: 1, players: [loadout('me', 4000), loadout('mate', 1500), loadout('foe', 4000), loadout('other', 4000)] }],
} as unknown as Insights;
const overview = {
  sample_ms: 1000, start_ms: 0, end_ms: 30_000, bounds: { min_x: 0, max_x: 1, min_y: 0, max_y: 1 }, players, events: [],
  // I stand still until 16 s, then walk 2 m a second towards both enemies.
  tracks: { me: track(s => Math.max(0, s - 16) * 200), mate: track(() => 0, 500), foe: track(() => 5000), other: track(() => 4000) },
} as unknown as Overview;

const source = (extra: Partial<RoundSource> = {}): RoundSource => ({ match, overview, insights, report, sites: [], timelines: roundTimelines(match, overview, insights, report), ...extra });
const [mine] = playerRounds(source(), 'me');
const fights = mine.moments.filter((m): m is Fight => m.kind === 'fight');

describe('playerRounds', () => {
  it('puts everything the player did in order', () => {
    expect(mine.moments.map(m => m.kind)).toEqual(['use', 'trade', 'clutch', 'hindered', 'fight', 'fight', 'fight']);
    expect(mine).toMatchObject({ round: 1, side: 'attack', won: false, survived: false, absent: false });
  });

  it('describes each fight from this player’s side', () => {
    expect(fights.map(f => [f.opponentId, f.result])).toEqual([['foe', 'none'], ['other', 'won'], ['foe', 'lost']]);
    expect(fights.map(f => f.move)).toEqual(['hold', 'peek', 'peek']);
    expect(fights[1]).toMatchObject({ t_ms: 17_500, shotFirst: 'them', alive: { us: 1, them: 2 }, reactionMs: 200, teammateM: null });
    // The shot after the kill isn't part of the fight. Radii become head widths.
    expect(fights[1].mine).toEqual({ weapon: 'Vandal', shots: 1, hits: 1, firstShotOff: 1.5 });
    expect(fights[2].tags).toEqual(['last_alive']);
    expect(fightOf(mine, 'd3')).toBe(fights[2]);
    expect(fightOf(mine, 'd9')).toBeNull();
  });

  it('sees the same duel from the other side', () => {
    const [theirs] = playerRounds(source(), 'other');
    expect(theirs.moments.find(m => m.kind === 'fight')).toMatchObject({ opponentId: 'me', result: 'lost', shotFirst: 'me', move: 'hold' });
  });

  it('joins casts of one ability and keeps the buy phase apart', () => {
    expect(mine.prepared.map(u => u.slot)).toEqual(['C']);
    const use = mine.moments.find(m => m.kind === 'use')!;
    expect(use).toMatchObject({ slot: 'Q', tone: 'bad' });
    expect(use.kind === 'use' && use.casts).toHaveLength(2);
  });

  it('compares the buy with the teammates', () => {
    expect(mine.buy).toMatchObject({ band: 'full', team: 'eco', against: 'more', spent: 4000 });
    expect([1999, 2000, 3299, 3300].map(v => buyBand(v, false))).toEqual(['eco', 'half', 'half', 'full']);
    expect(buyBand(800, true)).toBe('pistol');
  });

  it('counts a missed trade only when there was time and nobody else got it', () => {
    expect(mine.notes.map(n => n.kind)).toEqual(['missed_trade', 'team_flash', 'lost_clutch']);
    const change = (patch: object) => {
      const copy = structuredClone(report);
      Object.assign(copy.rounds[0].events[0].death!, patch);
      return playerRounds(source({ report: copy }), 'me')[0].moments.filter(m => m.kind === 'trade');
    };
    expect(change({ traded: true })).toEqual([]);
    expect(change({ tried_ids: ['me'] })).toMatchObject([{ tried: true }]);
    expect(change({ near_ids: [] })).toEqual([]);
  });

  it('stops the path and the spacing at the death', () => {
    expect(mine.path.at(-1)!.t_ms).toBe(25_000);
    expect(mine.teammateM).toBe(5);
  });

  it('still works without the report, insights or movement', () => {
    const bare = { overview: null, insights: null, report: null };
    const [round] = playerRounds(source({ ...bare, timelines: roundTimelines(match, null, null, null) }), 'me');
    expect(round).toMatchObject({ buy: null, path: [], teammateM: null, row: null });
    expect(round.moments.map(m => m.kind)).toEqual(['fight', 'fight', 'fight']);
  });

  it('counts the rounds behind each note', () => {
    expect(patterns([mine, { ...mine, round: 2, notes: mine.notes.slice(0, 1) }])[0]).toEqual({ kind: 'missed_trade', tone: 'bad', rounds: [1, 2] });
  });
});

describe('siteVisits', () => {
  const sites = [{ site: 'A', x: 0, y: 0 }, { site: 'B', x: 5000, y: 0 }];
  const walk = (...xs: number[]) => xs.map((x, i) => ({ x, y: 0, t_ms: i * 1000 }));
  it('lists sites they stayed at, not ones they ran past', () => {
    expect(siteVisits(walk(0, 0, 0, 0, 2500, 5000, 5000, 2500, 0, 0, 0, 0), sites)).toEqual(['A']);
    expect(siteVisits(walk(0, 0, 0, 0, 2500, 5000, 5000, 5000, 5000), sites)).toEqual(['A', 'B']);
  });
});
