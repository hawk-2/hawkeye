/** Pause and guess: where to stop a clip before a death, and what the player went on to do. */
import { killTime, otherPlayer } from '@roost/match/duel';
import { sampleTrack } from '@roost/match/track';
import type { DuelClip, DeathDetail, Match, Place, Report, Track } from '@roost/match/types';
import { deathsOf } from './deaths';
import type { RoundTimeline, TimelineEvent } from '@roost/match/round-timeline';

/** What a player can do with a fight that is about to start. */
export type Choice = 'hold' | 'peek' | 'back';
export const CHOICES: Choice[] = ['hold', 'peek', 'back'];

/** Proposals, not reviewed: see docs/math-review.md. Stop this long before the duel's first hit, */
export const STOP_BEFORE_HIT_MS = 1000;
/** and this long before anyone in it fires or comes into view, so the picture gives nothing away. */
export const STOP_BEFORE_SIGHT_MS = 100;
/** The least to watch before the stop. A clip that can't give this much is left out. */
export const MIN_LEAD_MS = 400;
export const MAX_LEAD_MS = 2500;
/** Ending up within this of where they stood counts as holding. */
export const HELD_CM = 150;
/** Falling back: at least half of the move went straight away from the enemy. */
export const BACK_SHARE = 0.5;
/** Faster than anyone moves (20 m/s): a teleport. */
const JUMP_CM_PER_MS = 2;

export interface GuessDeath { round: number; event: TimelineEvent; timeline: RoundTimeline; duel: Match['duels'][number]; detail: DeathDetail | null }

/** The player's deaths that have a clip, in match order. The report only adds the tags. */
export function guessDeaths(match: Pick<Match, 'duels'>, timelines: readonly RoundTimeline[], report: Pick<Report, 'rounds'> | null, playerId: string): GuessDeath[] {
  const details = report ? deathsOf(report, playerId) : [];
  return timelines.flatMap(timeline => timeline.events.flatMap((event): GuessDeath[] => {
    if (event.kind !== 'kill' || event.victim_id !== playerId || !event.duel_id) return [];
    const duel = match.duels.find(d => d.duel_id === event.duel_id);
    if (!duel) return [];
    const detail = details.find(d => d.round === timeline.round && d.event.t_ms === event.t_ms)?.detail ?? null;
    return [{ round: timeline.round, event, timeline, duel, detail }];
  }));
}

export interface GuessTimes { from: number; stop: number; death: number; end: number }

/**
 * When to start, stop and end a clip. Null when the fight was already on at the start of the clip,
 * or the clip doesn't show this player's death.
 */
export function guessTimes(clip: DuelClip, playerId: string): GuessTimes | null {
  const mine = clip.tracks[playerId];
  const theirs = clip.tracks[otherPlayer(clip, playerId)];
  const death = killTime(clip);
  if (!mine?.t_ms.length || !theirs?.t_ms.length || death === null) return null;
  if (!clip.hits.some(hit => hit.killed && hit.t_ms === death && hit.victim_id === playerId)) return null;
  const seen = [clip.first_sight_ms, ...Object.values(clip.aim ?? {}).map(aim => aim.engagement?.first_sight_ms), ...clip.shots.map(shot => shot.t_ms)]
    .filter((t): t is number => typeof t === 'number');
  const stop = Math.min(clip.key_ms - STOP_BEFORE_HIT_MS, death - STOP_BEFORE_HIT_MS, ...seen.map(t => t - STOP_BEFORE_SIGHT_MS));
  // Without movement there's no lead-in to show, whatever the clip says its start is.
  const start = Math.max(clip.start_ms, mine.t_ms[0]);
  if (stop - start < MIN_LEAD_MS) return null;
  return { from: Math.max(start, stop - MAX_LEAD_MS), stop, death, end: Math.min(clip.end_ms, death + 600) };
}

/** The clip up to the stop, from the player's eyes and with nothing in it about the enemy. */
export function blindClip(clip: DuelClip, playerId: string, stop: number): DuelClip {
  const enemy = otherPlayer(clip, playerId);
  // The scene always draws an opponent, so this one stands far under the map.
  const mine = clip.players.find(p => p.player_id === playerId)?.team;
  const nowhere: Track = { t_ms: [clip.start_ms], x: [0], y: [0], z: [-1e6], yaw: [0], pitch: [0] };
  return {
    ...clip, subject_id: playerId, opponent_id: enemy, end_ms: stop,
    tracks: { [playerId]: clip.tracks[playerId], [enemy]: nowhere },
    others: clip.others?.filter(({ player }) => player.team === mine && mine !== 'unknown'), other_shots: [],
    shots: [], hits: [], aim: null, first_sight_ms: null, outcome: { winner_id: null, killed: false },
  };
}

/**
 * What the player did between the stop and their death, from where they ended up on the ground:
 * hold (moved under 1.5 m), back (at least half of the move was straight away from where the enemy
 * stood at the stop), else peek, which includes stepping out sideways. Null after a teleport.
 */
export function whatTheyDid(clip: DuelClip, playerId: string, stop: number, death: number): Choice | null {
  const mine = clip.tracks[playerId];
  const theirs = clip.tracks[otherPlayer(clip, playerId)];
  const from = mine && sampleTrack(mine, stop)?.position;
  const enemy = theirs && sampleTrack(theirs, stop)?.position;
  if (!from || !enemy) return null;
  let last = { t: stop, x: from.x, y: from.y };
  for (let i = 0; i < mine.t_ms.length; i++) {
    const at = { t: mine.t_ms[i], x: mine.x[i], y: mine.y[i] };
    if (at.t <= stop) continue;
    if (at.t >= death) break;
    if (Math.hypot(at.x - last.x, at.y - last.y) > 50 + JUMP_CM_PER_MS * (at.t - last.t)) return null;
    last = at;
  }
  return moveChoice(from, last, enemy);
}

/** Names a move by where it ended up, given where the enemy stood when it started. */
export function moveChoice(from: Place, to: Place, enemy: Place): Choice {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const moved = Math.hypot(dx, dy);
  if (moved < HELD_CM) return 'hold';
  const [ex, ey] = [enemy.x - from.x, enemy.y - from.y];
  const towards = (dx * ex + dy * ey) / (Math.hypot(ex, ey) || 1);
  return towards <= -BACK_SHARE * moved ? 'back' : 'peek';
}

/** Is the spike down and still live at this moment? */
export function spikeDown(timeline: Pick<RoundTimeline, 'events'>, t: number): boolean {
  let down = false;
  for (const event of timeline.events) {
    if (event.t_ms > t) break;
    if (event.kind === 'plant') down = true;
    else if (event.kind === 'defuse' || event.kind === 'explode') down = false;
  }
  return down;
}
