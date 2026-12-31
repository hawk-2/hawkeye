import { describe, expect, it } from 'vitest';
import type { DuelClip, Track } from '@roost/match/types';
import { blindClip, guessDeaths, guessTimes, spikeDown, whatTheyDid } from './guess';
import type { RoundTimeline } from '@roost/match/round-timeline';

const track = (at: (t: number) => [number, number]): Track => {
  const t_ms = Array.from({ length: 41 }, (_, i) => i * 100);
  return { t_ms, x: t_ms.map(t => at(t)[0]), y: t_ms.map(t => at(t)[1]), z: t_ms.map(() => 0), yaw: t_ms.map(() => 0), pitch: t_ms.map(() => 0) };
};
/** The enemy stands 10 m along +x. The first hit is at 3 s and the kill at 3.4 s. */
const clip = (mine: Track, patch: Partial<DuelClip> = {}): DuelClip => ({
  schema: 'vra.duel-clip', version: 1, duel_id: 'd1', map: { id: 'm', geometry: null }, round: 1,
  start_ms: 0, end_ms: 4000, key_ms: 3000, subject_id: 'them', opponent_id: 'me', players: [],
  tracks: { me: mine, them: track(() => [1000, 0]) },
  shots: [{ t_ms: 2900, player_id: 'them', eye: { x: 0, y: 0, z: 0 }, directions: [], weapon: 'Vandal' }],
  hits: [{ t_ms: 3000, attacker_id: 'them', victim_id: 'me', damage: 40, killed: false }, { t_ms: 3400, attacker_id: 'them', victim_id: 'me', damage: 110, killed: true }],
  outcome: { winner_id: 'them', killed: true }, ...patch,
});
const still = track(() => [0, 0]);
/** Walks from 2 s on, `x` and `y` cm every second. */
const walk = (x: number, y: number) => track(t => { const s = Math.max(0, t - 2000) / 1000; return [x * s, y * s]; });

describe('guessTimes', () => {
  it('stops a second before the first hit', () => {
    expect(guessTimes(clip(still), 'me')).toEqual({ from: 0, stop: 2000, death: 3400, end: 4000 });
  });
  it('stops earlier when the enemy came into view or fired earlier', () => {
    expect(guessTimes(clip(still, { first_sight_ms: 1500 }), 'me')?.stop).toBe(1400);
  });
  it('leaves out clips where the fight is already on, and duels the player survived', () => {
    expect(guessTimes(clip(still, { first_sight_ms: 300 }), 'me')).toBeNull();
    expect(guessTimes(clip(still, { start_ms: 1800 }), 'me')).toBeNull();
    expect(guessTimes(clip(still), 'them')).toBeNull();
    expect(guessTimes(clip(still, { hits: [] }), 'me')).toBeNull();
  });
});

describe('whatTheyDid', () => {
  const did = (mine: Track) => whatTheyDid(clip(mine), 'me', 2000, 3400);
  it('tells holding, peeking and falling back apart', () => {
    expect(did(still)).toBe('hold');
    expect(did(walk(100, 0))).toBe('hold');
    expect(did(walk(300, 0))).toBe('peek');
    expect(did(walk(0, 300))).toBe('peek');
    expect(did(walk(-300, 100))).toBe('back');
  });
  it('gives up on a teleport', () => {
    expect(did(track(t => (t > 2500 ? [5000, 0] : [0, 0])))).toBeNull();
  });
  it('ignores where the body goes after death', () => {
    expect(did(track(t => (t >= 3400 ? [90000, 0] : [0, 0])))).toBe('hold');
  });
});

it('hides everything about the enemy until the answer', () => {
  const blind = blindClip(clip(still), 'me', 2000);
  expect(blind).toMatchObject({ subject_id: 'me', end_ms: 2000, shots: [], hits: [], outcome: { winner_id: null, killed: false } });
  expect(blind.tracks.them.x).toEqual([0]);
});

const event = { kind: 'kill', t_ms: 3400, victim_id: 'me', player_id: 'them', duel_id: 'd1' };
const timeline = (events: object[]) => ({ round: 1, events }) as unknown as RoundTimeline;

it('lists the deaths that have a clip, with or without a report', () => {
  const match = { duels: [{ duel_id: 'd1' }] } as Parameters<typeof guessDeaths>[0];
  const lines = [timeline([event, { ...event, duel_id: null }, { ...event, duel_id: 'gone' }, { ...event, victim_id: 'them' }])];
  expect(guessDeaths(match, lines, null, 'me').map(d => [d.duel.duel_id, d.detail])).toEqual([['d1', null]]);
  const detail = { tags: ['first'] };
  const report = { rounds: [{ round: 1, events: [{ ...event, death: detail }] }] } as unknown as Parameters<typeof guessDeaths>[2];
  expect(guessDeaths(match, lines, report, 'me')[0].detail).toBe(detail);
});

it('knows when the spike is down', () => {
  const line = timeline([{ kind: 'plant', t_ms: 100 }, { kind: 'defuse', t_ms: 300 }]);
  expect([50, 200, 400].map(t => spikeDown(line, t))).toEqual([false, true, false]);
});
