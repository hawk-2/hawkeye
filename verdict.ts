/**
 * Whether a number was good or bad in this match, by comparing it with the other players in it. One match
 * is too few duels to rate a player, so this says how the match went and nothing more. The cut-offs are
 * open in docs/math-review.md.
 */
import type { Tone } from '@roost/match/types';
import { median } from '@roost/match/format';

/** In the bottom or top quarter: three of ten players each way. */
const EDGE = 0.25;
/** And at least this far from the lobby's middle, so a near tie isn't called bad. */
export const GAP = 0.1;
/** With fewer players than this there's no lobby to compare with. */
const MIN_PLAYERS = 4;

/** Where a value sits among `values`, 0 (worst) to 1 (best). Ties share a place. Null when everyone is level. */
export function standingIn(values: readonly number[], value: number, lowerIsBetter = false): number | null {
  if (values.length < 2) return null;
  const below = values.filter(v => v < value).length;
  const above = values.filter(v => v > value).length;
  if (!below && !above) return null;
  const place = (below + (values.length - below - above - 1) / 2) / (values.length - 1);
  return lowerIsBetter ? 1 - place : place;
}

export interface VerdictRule {
  lowerIsBetter?: boolean;
  /** The smallest gap from the middle that counts, in the stat's own unit. Without it, a tenth of the middle. */
  atLeast?: number;
  /** For things that aren't every player's job, such as first kills: having few isn't bad. */
  onlyGood?: boolean;
}

/** `values` holds every player's number, this one included. */
export function verdict(value: number | null, values: readonly number[], rule: VerdictRule = {}): Tone | null {
  if (value === null || values.length < MIN_PLAYERS) return null;
  const place = standingIn(values, value, rule.lowerIsBetter);
  const middle = median([...values])!;
  if (place === null || value === middle || Math.abs(value - middle) < (rule.atLeast ?? Math.abs(middle) * GAP)) return null;
  // Ties can put a value at the edge while it's on the wrong side of the middle.
  const better = value > middle !== !!rule.lowerIsBetter;
  if (place >= 1 - EDGE && better) return 'good';
  return place <= EDGE && !better && !rule.onlyGood ? 'bad' : null;
}

/** One number against one other, such as a player's average and everyone else's. */
export function against(value: number | null, other: number | null, rule: VerdictRule = {}): Tone | null {
  if (value === null || other === null || value === other) return null;
  if (Math.abs(value - other) < (rule.atLeast ?? Math.abs(other) * GAP)) return null;
  if (value > other !== !!rule.lowerIsBetter) return 'good';
  return rule.onlyGood ? null : 'bad';
}

/** Accuracy with one gun against everyone else's, by the rule behind the report's weapon tips (coach.rs). */
export function gunVerdict(mine: { hit: number; shots: number }, others: { hit: number; shots: number } | null): Tone | null {
  if (!others || mine.shots < 40 || others.shots < 80) return null;
  const gap = mine.hit / mine.shots - others.hit / others.shots;
  const severity = Math.min(1, Math.abs(gap) / 0.15) * Math.min(1, mine.shots / 80);
  return severity < 0.25 ? null : gap > 0 ? 'good' : 'bad';
}
