/** Sprays as docs/metrics.md section 5 proposes them: runs of shots, and how far off the head the later ones were. */
import type { DuelShot } from '@roost/match/types';
import { headRadii, inBand, type DistanceBand } from './aim';
import { median } from '@roost/match/format';

/** Shots further apart than this belong to different bursts. */
export const BURST_GAP_MS = 200;
/** Bursts this long have a spray error. Shorter ones say little about control. */
export const SPRAY_FROM = 3;

export interface Burst {
  player_id: string; weapon: string; round: number | null; duel_id: string; shots: DuelShot[];
  /** Median error of shots 2 and on, in head radii. Null for bursts under SPRAY_FROM shots. */
  error: number | null;
}

/** Every burst in the duels, in time order for each player. Only shots fired in a duel are known. */
export function bursts(shots: readonly DuelShot[]): Burst[] {
  const runs: DuelShot[][] = [];
  const open = new Map<string, DuelShot[]>();
  for (const shot of [...shots].sort((a, b) => a.t_ms - b.t_ms)) {
    const run = open.get(shot.player_id);
    const last = run?.at(-1);
    if (run && last && shot.weapon === last.weapon && shot.t_ms - last.t_ms <= BURST_GAP_MS) run.push(shot);
    else {
      const next = [shot];
      open.set(shot.player_id, next);
      runs.push(next);
    }
  }
  return runs.map(run => ({
    player_id: run[0].player_id, weapon: run[0].weapon, round: run[0].round, duel_id: run[0].duel_id, shots: run,
    error: run.length < SPRAY_FROM ? null : median(run.slice(1).map(headRadii).filter((v): v is number => v !== null && Number.isFinite(v))),
  }));
}

/** Filters whole bursts, by the distance of the first shot, so a filter never cuts one in two. */
export function filterBursts(list: readonly Burst[], filter: { weapon: string; band: DistanceBand }): Burst[] {
  return list.filter(burst => (!filter.weapon || burst.weapon === filter.weapon) && inBand(burst.shots[0].distance_m, filter.band));
}

export interface LengthRow { label: string; from: number; bursts: number; shots: number; hits: number }

const LENGTHS: [label: string, from: number, to: number][] = [['1', 1, 1], ['2–3', 2, 3], ['4–6', 4, 6], ['7+', 7, Infinity]];

/** How many shots hit, by how long the trigger was held. */
export function byLength(list: readonly Burst[]): LengthRow[] {
  return LENGTHS.map(([label, from, to]) => {
    const mine = list.filter(burst => burst.shots.length >= from && burst.shots.length <= to);
    const shots = mine.flatMap(burst => burst.shots);
    return { label, from, bursts: mine.length, shots: shots.length, hits: shots.filter(shot => shot.hit).length };
  });
}
