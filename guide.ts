/**
 * What the Rounds page stops at in each round of one player's match, and what it says there. At most three
 * stops a round, so a round takes a minute. The limits are proposals: see docs/math-review.md.
 */
import type { Finding, FindingMark, Steps } from '@roost/match/types';
import { firstMarked, type KeyMoment } from './key-moments';

export const MOST_STOPS = 3;

/** What a mistake is about, in the words players use. */
export type Topic = 'corners' | 'aim' | 'trading' | 'fights' | 'utility' | 'lurking';
/** By the coach's mistakes, and a missed trade. Any other is about which fight to take. */
const CAUSES: Record<string, Topic> = {
  common: 'corners', sound: 'corners', minimap: 'corners', movement: 'aim', alone: 'trading', wait: 'trading', trade: 'trading', dry_peek: 'utility',
};
const TOPICS: Record<Finding['topic'], Topic> = { angle: 'corners', aim: 'aim', choice: 'fights' };
const topicOf = (cause: string): Topic => (Object.hasOwn(CAUSES, cause) ? CAUSES[cause] : 'fights');

export interface GuideStop {
  moment: KeyMoment;
  tone: 'good' | 'bad' | null;
  /** One sentence each. Null when nothing is known. */
  wrong: string | null;
  instead: string | null;
  /** For a stop with nothing to fix. */
  good: string | null;
  marks: FindingMark[];
  /** Only when there's something to fix. */
  topic: Topic | null;
}

/** How much a stop has to teach. Deaths first, then a missed trade, then mistakes in fights that were won. */
function weight({ fight, moment, findings }: KeyMoment): number {
  const worst = Math.max(0, ...findings.filter(f => f.tone === 'fix').map(f => f.severity));
  return (fight?.result === 'lost' ? 3 : moment?.kind === 'trade' ? 2 : worst ? 1 : 0) + worst;
}

/** The stop for a moment. `steps` explain deaths by the time of the death. */
export function guideStop(moment: KeyMoment, steps: Steps): GuideStop {
  const at = moment.fight ? (moment.fight.result === 'lost' ? moment.fight.event?.t_ms : undefined) : moment.moment?.kind === 'trade' ? moment.moment.event.t_ms : undefined;
  const step = at === undefined ? undefined : steps.get(at);
  // The coach judged this death and there's nothing to fix, whatever a single finding says.
  if (step?.cause === null) return { moment, tone: null, wrong: null, instead: null, good: step.good, marks: [], topic: null };
  if (step) return { moment, tone: 'bad', wrong: step.wrong, instead: step.instead, good: null, marks: step.marks, topic: topicOf(step.cause) };
  const pick = (tone: Finding['tone']) => moment.findings.find(f => f.tone === tone);
  const fix = pick('fix');
  // A fight that was won stays a good one, with something to do better.
  const tone = moment.tone ?? (fix ? 'bad' : null);
  if (fix) return { moment, tone, wrong: fix.detail || fix.title, instead: fix.better, good: null, marks: fix.marks, topic: /^lurk/.test(fix.kind) ? 'lurking' : TOPICS[fix.topic] };
  const other = pick('good') ?? pick('info');
  return { moment, tone, wrong: null, instead: null, good: other ? other.detail || other.title : null, marks: firstMarked(moment.findings)?.marks ?? [], topic: null };
}

/** The stops of every round, in order, by round. Only moments with something to fix: a round without any isn't in it. */
export function guideStops(moments: readonly KeyMoment[], steps: Steps): Map<number, GuideStop[]> {
  const rounds = new Map<number, GuideStop[]>();
  for (const moment of moments) {
    const stop = moment.key ? guideStop(moment, steps) : null;
    if (stop?.topic) rounds.set(moment.round, [...(rounds.get(moment.round) ?? []), stop]);
  }
  return new Map([...rounds].map(([round, list]) => [round, [...list].sort((a, b) => weight(b.moment) - weight(a.moment) || a.moment.t_ms - b.moment.t_ms).slice(0, MOST_STOPS)
    .sort((a, b) => a.moment.t_ms - b.moment.t_ms)]));
}
