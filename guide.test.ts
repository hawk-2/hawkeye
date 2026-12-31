import { describe, expect, it } from 'vitest';
import type { Finding, ExplainedStep } from '@roost/match/types';
import { guideStops, MOST_STOPS } from './guide';
import type { KeyMoment } from './key-moments';

const finding = (extra: Partial<Finding> = {}) => ({ id: 'f', kind: 'overshoot', topic: 'aim', tone: 'fix', severity: 0.6, title: 'Overshot', detail: 'Past the head.', better: 'Flick shorter.', marks: [], ...extra }) as Finding;
const step = (cause: string) => ({ cause, wrong: `wrong ${cause}`, instead: `instead ${cause}`, marks: [] }) as unknown as ExplainedStep;
const base = { key: true, moment: null, fight: null, duelId: null, otherId: null, findings: [] };
const death = (round: number, t_ms: number, findings: Finding[] = []) => ({ ...base, id: `d${t_ms}`, round, t_ms: t_ms - 1000, tone: 'bad', fight: { result: 'lost', event: { t_ms } }, findings }) as unknown as KeyMoment;
const kill = (round: number, t_ms: number, findings: Finding[] = []) => ({ ...base, id: `k${t_ms}`, round, t_ms: t_ms - 1000, tone: 'good', fight: { result: 'won', event: { t_ms } }, findings }) as unknown as KeyMoment;

describe('guide', () => {
  it('stops only where there is something to fix, and says what', () => {
    const stops = guideStops([kill(1, 5000), death(1, 9000), kill(2, 45_000), death(3, 90_000)], new Map([[9000, step('common')]]));
    expect([...stops.keys()]).toEqual([1]);
    expect(stops.get(1)).toMatchObject([{ topic: 'corners', wrong: 'wrong common', instead: 'instead common', tone: 'bad' }]);
  });

  it('uses a finding when no reason is known, and keeps a won fight a good one', () => {
    const [stop] = guideStops([kill(1, 5000, [finding()])], new Map()).get(1)!;
    expect(stop).toMatchObject({ tone: 'good', topic: 'aim', wrong: 'Past the head.', instead: 'Flick shorter.' });
    expect(guideStops([kill(1, 5000, [finding({ kind: 'lurk_late', topic: 'choice' })])], new Map()).get(1)![0].topic).toBe('lurking');
  });

  it('passes over a death the coach has nothing to say about, whatever a finding says', () => {
    expect(guideStops([death(1, 9000, [finding()])], new Map([[9000, { cause: null, good: 'Worth it.' }]])).size).toBe(0);
  });

  it('keeps the most telling moments of a busy round, in order', () => {
    const moments = [...[1000, 2000, 3000].map(t => kill(1, t, [finding({ severity: t / 5000 })])), death(1, 9000, [finding()])];
    const list = guideStops(moments, new Map()).get(1)!;
    expect(list).toHaveLength(MOST_STOPS);
    expect(list.map(s => s.moment.id)).toEqual(['k2000', 'k3000', 'd9000']);
  });
});
