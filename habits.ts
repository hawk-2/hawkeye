/** Where players go: which part of a round a moment is in, and one player's paths through every round. */
import type { Match, Overview, Place } from '@roost/match/types';
import { samplePlayer } from '@roost/match/tracks';
import { sideOf } from '@roost/match/players';
import type { RoundTimeline } from '@roost/match/round-timeline';

/** The opening lasts this long after the barriers drop. A round is in the middle from there to the plant. */
export const OPENING_MS = 20_000;
/** Rounds that end up within this of each other count as the same spot. */
export const SAME_SPOT_CM = 1000;
/** How often time on the map is sampled. */
export const PRESENCE_STEP_MS = 1000;

export type Part = 'opening' | 'middle' | 'planted';
type Timed = Pick<RoundTimeline, 'live_ms' | 'end_ms' | 'events' | 'absent'>;

const plantOf = (timeline: Timed) => timeline.events.find(e => e.kind === 'plant')?.t_ms ?? null;

/** The part of the round a moment is in. Null when nobody knows when the barriers dropped, or before they did. */
export function partAt(timeline: Timed, t: number): Part | null {
  if (timeline.live_ms === null || t < timeline.live_ms) return null;
  const plant = plantOf(timeline);
  if (plant !== null && t >= plant) return 'planted';
  return t < timeline.live_ms + OPENING_MS ? 'opening' : 'middle';
}

/** When this player was alive between the barriers dropping and the round being decided. A revive starts a new stretch. Nothing for a player who had left. */
export function aliveSpans(timeline: Timed, playerId: string): [from: number, to: number][] {
  if (timeline.live_ms === null || timeline.absent.has(playerId)) return [];
  const spans: [number, number][] = [];
  let from: number | null = timeline.live_ms;
  for (const event of timeline.events) {
    if (event.t_ms >= timeline.end_ms) break;
    if ((event.kind === 'kill' || event.kind === 'death') && event.victim_id === playerId && from !== null) {
      if (event.t_ms > from) spans.push([from, event.t_ms]);
      from = null;
    } else if (event.kind === 'revive' && (event.victim_id ?? event.player_id) === playerId && from === null) from = event.t_ms;
  }
  if (from !== null && timeline.end_ms > from) spans.push([from, timeline.end_ms]);
  return spans;
}

/** Where a player stood, once a second, while alive in this round. */
export function presence(timeline: Timed, overview: Overview, playerId: string, part: Part | '' = ''): Place[] {
  const places: Place[] = [];
  for (const [from, to] of aliveSpans(timeline, playerId)) {
    for (let t = from; t < to; t += PRESENCE_STEP_MS) {
      if (part && partAt(timeline, t) !== part) continue;
      const at = samplePlayer(overview.tracks[playerId], overview, t);
      if (at) places.push({ x: at.x, y: at.y });
    }
  }
  return places;
}

export interface Path {
  round: number;
  live_ms: number;
  won: boolean | null;
  /** One place per overview sample, from the barriers dropping. Null where the replay has no position. */
  places: (Place | null)[];
  /** The path stops at a death. False when it reaches the end of the round or of the window. */
  died: boolean;
}

/** A player's path through each round on one side, cut at `windowMs`, their death or the end of the round. */
export function paths(match: Pick<Match, 'rounds' | 'players'>, timelines: readonly RoundTimeline[], overview: Overview, playerId: string, side: 'attack' | 'defense', windowMs: number): Path[] {
  const team = match.players.find(p => p.player_id === playerId)?.team;
  return timelines.flatMap((timeline): Path[] => {
    const first = aliveSpans(timeline, playerId)[0];
    if (timeline.live_ms === null || !first || sideOf(match, timeline.round, team) !== side) return [];
    const until = Math.min(first[1], timeline.live_ms + windowMs);
    const places: (Place | null)[] = [];
    for (let t = timeline.live_ms; t <= until; t += overview.sample_ms) {
      const at = samplePlayer(overview.tracks[playerId], overview, t);
      places.push(at && { x: at.x, y: at.y });
    }
    if (!places.some(Boolean)) return [];
    return [{
      round: timeline.round, live_ms: timeline.live_ms, won: timeline.winner === null ? null : timeline.winner === team, places,
      died: first[1] < timeline.end_ms && first[1] <= timeline.live_ms + windowMs,
    }];
  });
}

/** Where a path is `index` samples in, or null once it has stopped. */
export function placeAt(path: Path, index: number): Place | null {
  return path.places[index] ?? null;
}

export interface Spot { at: Place; rounds: Path[] }

/**
 * The spots a player was at, `index` samples into their rounds, most used first. The place with the most
 * rounds within SAME_SPOT_CM is taken first, then the same again with the rounds left over.
 */
export function spots(list: readonly Path[], index: number): Spot[] {
  let left = list.flatMap(path => { const at = placeAt(path, index); return at ? [{ path, at }] : []; });
  const found: Spot[] = [];
  while (left.length) {
    const near = (at: Place) => left.filter(p => Math.hypot(p.at.x - at.x, p.at.y - at.y) <= SAME_SPOT_CM);
    const best = left.map(p => ({ at: p.at, members: near(p.at) })).reduce((a, b) => (b.members.length > a.members.length ? b : a));
    found.push({ at: best.at, rounds: best.members.map(m => m.path) });
    left = left.filter(p => !best.members.includes(p));
  }
  return found;
}
