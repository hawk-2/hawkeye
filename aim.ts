/** How far off the head each player's crosshair was. Medians, never means: a few wild shots would drag a mean around. */
import { headRadiusAngleDeg } from '@roost/match/duel';
import { teams } from '@roost/match/match-facts';
import { median } from '@roost/match/format';
import { playerName } from '@roost/match/players';
import type { DuelShot, Engagement, Player } from '@roost/match/types';

/** Shot numbers with fewer shots than this have no point on the spray chart. */
export const MIN_SPRAY_SHOTS = 5;
export const SPRAY_SHOTS = 10;

export type DistanceBand = '' | 'near' | 'mid' | 'far';
export const DISTANCE_BANDS: [DistanceBand, string][] = [['', 'Any'], ['near', '< 10 m'], ['mid', '10–20 m'], ['far', '> 20 m']];

export interface Rate { n: number; of: number }

/** The shot's error in head radii. Below 1 the crosshair was on the head. */
export function headRadii(shot: Pick<DuelShot, 'error_deg' | 'distance_m'>): number | null {
  const angle = headRadiusAngleDeg(shot.distance_m);
  return angle === null ? null : shot.error_deg / angle;
}

/** Each player's first shot in each duel. */
export function firstShots(shots: readonly DuelShot[]): DuelShot[] {
  return shots.filter(shot => shot.n === 1 && Number.isFinite(shot.error_deg));
}

export function inBand(distanceM: number | null, band: DistanceBand): boolean {
  if (!band) return true;
  if (distanceM === null) return false;
  if (band === 'near') return distanceM < 10;
  if (band === 'mid') return distanceM >= 10 && distanceM <= 20;
  return distanceM > 20;
}

export interface ShotFilter { weapon: string; band: DistanceBand }

/** Works on shots and engagements alike. */
export function filterShots<T extends { weapon: string | null; distance_m: number | null }>(shots: readonly T[], filter: ShotFilter): T[] {
  return shots.filter(shot => (!filter.weapon || shot.weapon === filter.weapon) && inBand(shot.distance_m, filter.band));
}

/** Every gun that was fired, most used first. */
export function weaponOptions(shots: readonly Pick<DuelShot, 'weapon'>[]): string[] {
  const count = new Map<string, number>();
  for (const shot of shots) count.set(shot.weapon, (count.get(shot.weapon) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([weapon]) => weapon);
}

export interface AimStats {
  /** Duels with at least one first shot. Two players in one duel make one duel and two first shots. */
  duels: number;
  firstShots: number;
  medianErrorDeg: number | null;
  medianHeadRadii: number | null;
  /** The crosshair was below the head: pitch error above 0. */
  belowHead: Rate;
  hit: Rate;
  /** Positive: the head was to the right of the crosshair. */
  medianYawDeg: number | null;
}

export function aimStats(first: readonly DuelShot[]): AimStats {
  // Shots past the first would skew every median, so they're dropped here too.
  const only = first.filter(shot => shot.n === 1);
  const finite = first.filter(shot => Number.isFinite(shot.distance_m));
  return {
    duels: new Set(only.map(shot => shot.duel_id)).size,
    firstShots: only.length,
    medianErrorDeg: median(only.map(shot => shot.error_deg)),
    medianHeadRadii: median(finite.map(shot => headRadii(shot)).filter((r): r is number => r !== null)),
    belowHead: { n: only.filter(shot => shot.error_pitch_deg > 0).length, of: only.length },
    hit: { n: only.filter(shot => shot.hit).length, of: only.length },
    medianYawDeg: median(only.map(shot => shot.error_yaw_deg)),
  };
}

export interface AimRow extends AimStats { playerId: string; team: string | null; name: string }

/** One row per player, in team order then by name. Players who never got a first shot have empty stats. */
export function aimRows(players: readonly Player[], first: readonly DuelShot[]): AimRow[] {
  // A shooter can be missing from match.players when they left; they still get a row at the end.
  const strangers = [...new Set(first.map(shot => shot.player_id))].filter(id => !players.some(p => p.player_id === id));
  const order = teams(players);
  return [...players.map(p => p.player_id), ...strangers]
    .map(playerId => {
      const team = players.find(p => p.player_id === playerId)?.team;
      return {
        playerId, team: team && team !== 'unknown' ? team : null, name: playerName(players, playerId),
        ...aimStats(first.filter(shot => shot.player_id === playerId)),
      };
    })
    .sort((a, b) => Number(a.team === null) - Number(b.team === null)
      || order.indexOf(a.team ?? '') - order.indexOf(b.team ?? '')
      || a.name.localeCompare(b.name));
}

export interface SprayPoint { n: number; shots: number; medianHeadRadii: number }

/** Median error for shot number 1 to 10, leaving out numbers with too few shots to mean anything. */
export function spray(shots: readonly Pick<DuelShot, 'n' | 'error_deg' | 'distance_m'>[]): SprayPoint[] {
  const points: SprayPoint[] = [];
  for (let n = 1; n <= SPRAY_SHOTS; n++) {
    const errors = shots.filter(shot => shot.n === n).map(headRadii).filter(isNumber);
    if (errors.length >= MIN_SPRAY_SHOTS) points.push({ n, shots: errors.length, medianHeadRadii: median(errors)! });
  }
  return points;
}

export interface TargetPoint { x: number; y: number }

/**
 * Where the crosshair was around the head as the shooter saw it, in head radii: right and up are positive.
 * Head radii and not degrees, so shots from any distance fit on one body. Null when there's no distance.
 */
export function targetPoint(shot: Pick<DuelShot, 'error_yaw_deg' | 'error_pitch_deg' | 'distance_m'>): TargetPoint | null {
  const head = headRadiusAngleDeg(shot.distance_m);
  // The errors say where the head was from the crosshair, so both flip.
  return head === null ? null : { x: -shot.error_yaw_deg / head, y: -shot.error_pitch_deg / head };
}

/** The middle of a group of points, each way on its own. */
export function medianPoint(points: readonly TargetPoint[]): TargetPoint | null {
  const x = median(points.map(p => p.x));
  const y = median(points.map(p => p.y));
  return x === null || y === null ? null : { x, y };
}

export type MetricId = 'firstShot' | 'hit' | 'placement' | 'reaction' | 'overshoot' | 'settle' | 'early' | 'spray';
/** A number and how many duels (or flicks) it was worked out from. */
export interface Measure { value: number | null; n: number }
export type Measures = Record<MetricId, Measure>;

const isNumber = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);

function middle(values: (number | null | undefined)[]): Measure {
  const numbers = values.filter(isNumber);
  return { value: median(numbers), n: numbers.length };
}

function share(values: boolean[]): Measure {
  return { value: values.length ? values.filter(Boolean).length / values.length : null, n: values.length };
}

/** One player's aim numbers. `first`, `engagements` and `sprayErrors` (one per burst) are that player's own. */
export function measures(first: readonly DuelShot[], engagements: readonly Engagement[], sprayErrors: readonly (number | null)[] = []): Measures {
  const flicks = engagements.flatMap(e => e.flick ?? []);
  return {
    firstShot: middle(first.map(headRadii)),
    hit: share(first.map(shot => shot.hit)),
    placement: middle(engagements.map(e => e.placement_heads)),
    reaction: middle(engagements.map(e => (e.reaction === 'measured' ? e.reaction_ms : null))),
    overshoot: middle(flicks.map(f => f.overshoot_heads)),
    settle: middle(flicks.map(f => f.settle_ms)),
    early: share(flicks.map(f => f.fired_early)),
    spray: middle([...sprayErrors]),
  };
}

/** The lobby's middle player for one number: the median of the players' own values. */
export function lobbyMedian(players: readonly Measures[], metric: MetricId): number | null {
  return median(players.map(p => p[metric].value).filter(isNumber));
}

/**
 * Where a value goes on a strip from 0 (worst) to 1 (best), so better is always to the right.
 * `values` sets the ends. When they're all the same everyone sits in the middle.
 */
export function stripPlace(value: number, values: readonly number[], lowerIsBetter: boolean): number {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (high === low) return 0.5;
  const at = (value - low) / (high - low);
  return lowerIsBetter ? 1 - at : at;
}
