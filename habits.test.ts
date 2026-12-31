import { describe, expect, it } from 'vitest';
import type { Overview, Player } from '@roost/match/types';
import { aliveSpans, partAt, paths, placeAt, presence, spots, type Path } from './habits';
import type { RoundTimeline, TimelineEvent } from '@roost/match/round-timeline';

const event = (t_ms: number, kind: TimelineEvent['kind'], victim_id: string | null = null) => ({ t_ms, kind, victim_id, player_id: 'x' }) as TimelineEvent;
const timeline = (round: number, over: Partial<RoundTimeline> = {}) => ({ round, start_ms: 0, live_ms: 10_000, end_ms: 60_000, until_ms: 70_000, winner: 'Red', events: [], absent: new Set(), ...over }) as RoundTimeline;
const player = (player_id: string, team: string): Player => ({ player_id, team, agent: null, character_guids: [] });
const steps = Array.from({ length: 80 }, (_, i) => i * 100);
const overview = { sample_ms: 1000, start_ms: 0, end_ms: 80_000, tracks: { a: { x: steps, y: steps.map(() => 5), yaw: steps } } } as unknown as Overview;

describe('parts of a round', () => {
  const line = timeline(1, { events: [event(45_000, 'plant')] });
  it('goes from the opening to the middle to the plant', () => {
    expect([9_999, 10_000, 29_999, 30_000, 44_999, 45_000].map(t => partAt(line, t))).toEqual([null, 'opening', 'opening', 'middle', 'middle', 'planted']);
  });
  it('lets an early plant end the opening', () => {
    expect(partAt(timeline(1, { events: [event(20_000, 'plant')] }), 21_000)).toBe('planted');
  });
  it('knows nothing without the time the barriers dropped', () => {
    expect(partAt(timeline(1, { live_ms: null }), 20_000)).toBeNull();
  });
});

describe('time alive', () => {
  it('stops at a death, starts again at a revive and ends with the round', () => {
    const line = timeline(1, { events: [event(20_000, 'kill', 'a'), event(25_000, 'revive', 'a'), event(61_000, 'kill', 'a')] });
    expect(aliveSpans(line, 'a')).toEqual([[10_000, 20_000], [25_000, 60_000]]);
    expect(aliveSpans(line, 'b')).toEqual([[10_000, 60_000]]);
  });
  it('samples places once a second, in one part of the round when asked', () => {
    const line = timeline(1, { events: [event(35_000, 'kill', 'a')] });
    expect(presence(line, overview, 'a')).toHaveLength(25);
    expect(presence(line, overview, 'a', 'middle').map(p => p.x)).toEqual([3000, 3100, 3200, 3300, 3400]);
    expect(presence(line, overview, 'missing')).toEqual([]);
  });
  it('is nothing for a player who had left the match', () => {
    expect(aliveSpans(timeline(1, { absent: new Set(['a']) }), 'a')).toEqual([]);
  });
});

describe('paths', () => {
  const sides = (Red: 'attack' | 'defense') => ({ Red, Blue: Red === 'attack' ? 'defense' as const : 'attack' as const });
  const round = (number: number, side: 'attack' | 'defense') => ({ number, start_ms: 0, end_ms: 60_000, winner_team: side, sides: sides(side) });
  const match = { players: [player('a', 'Red')], rounds: [round(1, 'attack'), round(2, 'attack'), round(3, 'defense')] };
  const lines = [timeline(1, { events: [event(13_500, 'kill', 'a')] }), timeline(2, { winner: 'Blue' }), timeline(3)];

  it('keeps one side and cuts at the window or the death', () => {
    const list = paths(match, lines, overview, 'a', 'attack', 5000);
    expect(list.map(p => [p.round, p.places.length, p.died, p.won])).toEqual([[1, 4, true, true], [2, 6, false, false]]);
    expect(placeAt(list[0], 3)).toEqual({ x: 1300, y: 5 });
    expect(placeAt(list[0], 4)).toBeNull();
  });
  it('leaves out rounds the player has no position in', () => {
    expect(paths(match, lines, { ...overview, tracks: {} }, 'a', 'attack', 5000)).toEqual([]);
  });
});

describe('spots', () => {
  const at = (round: number, x: number): Path => ({ round, live_ms: 0, won: true, died: false, places: [{ x, y: 0 }] });
  it('puts rounds within 10 m of the busiest place together', () => {
    const found = spots([at(1, 0), at(2, 5000), at(3, 900), at(4, 1800), at(5, 1950)], 0);
    expect(found.map(s => s.rounds.map(r => r.round))).toEqual([[1, 3, 4], [2], [5]]);
  });
  it('skips rounds that are over', () => {
    expect(spots([at(1, 0)], 1)).toEqual([]);
  });
});
