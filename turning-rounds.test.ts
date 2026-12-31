import { describe, expect, it } from 'vitest';
import type { ReportRound } from '@roost/match/types';
import { turningRounds } from './turning-rounds';

function round(number: number, winner: string, more: Partial<ReportRound> = {}): ReportRound {
  return { round: number, live_ms: 0, end_ms: 100, winner, end_reason: 'elimination', buys: [], events: [], clutches: [], multikills: [], highlights: [], ...more };
}
/** A round `team` lost from ahead. */
function thrown(number: number, team: string, ahead: number, behind: number, chance = 0.9): ReportRound {
  const other = team === 'Red' ? 'Blue' : 'Red';
  return round(number, other, {
    lost_from: { team, lead: ahead - behind, chance, t_ms: 50 },
    events: [
      { t_ms: 50, alive: { [team]: ahead, [other]: behind } },
      { t_ms: 60, alive: { [team]: 0, [other]: behind } },
    ] as unknown as ReportRound['events'],
  });
}
const me = { playerId: 'p-1', team: 'Red' };

describe('turningRounds', () => {
  it('says a lost lead from the side of the team it follows', () => {
    const rounds = [thrown(1, 'Red', 4, 2), thrown(2, 'Blue', 5, 3)];
    expect(turningRounds({ rounds }, me)).toEqual([
      { round: 1, tone: 'bad', title: 'Your team lost a 4v2', also: null },
      { round: 2, tone: 'good', title: 'Your team won a 3v5', also: null },
    ]);
    expect(turningRounds({ rounds }, null).map(r => [r.title, r.tone])).toEqual([['Red lost a 4v2', null], ['Blue lost a 5v3', null]]);
  });

  it('leaves out ordinary rounds and leads of one', () => {
    expect(turningRounds({ rounds: [round(1, 'Red'), thrown(2, 'Red', 3, 2)] }, me)).toEqual([]);
  });

  it('puts the player’s own play first and keeps the other reason', () => {
    const rounds = [{ ...thrown(3, 'Blue', 5, 3), multikills: [{ player_id: 'p-1', kills: 4 }] }];
    expect(turningRounds({ rounds }, me)).toEqual([{ round: 3, tone: 'good', title: 'You got a 4K', also: 'Your team won a 3v5' }]);
  });

  it('doesn’t credit a multikill in a lost round, or someone else’s', () => {
    const rounds = [round(1, 'Blue', { multikills: [{ player_id: 'p-1', kills: 4 }] }), round(2, 'Red', { multikills: [{ player_id: 'p-2', kills: 5 }] })];
    expect(turningRounds({ rounds }, me)).toEqual([]);
  });

  it('keeps one that went wrong and one that went well, in match order', () => {
    const clutch = (n: number) => round(n, 'Red', { clutches: [{ player_id: 'p-1', enemies: 3, won: true, t_ms: 1 }] });
    const rows = turningRounds({ rounds: [clutch(1), clutch(2), clutch(3), thrown(4, 'Red', 4, 2)] }, me);
    expect(rows.map(r => r.round)).toEqual([1, 2, 4]);
    expect(rows[0].title).toBe('You clutched a 1v3');
  });

  it('names an eco only when the winners were on one', () => {
    const buys = (buy: 'eco' | 'half') => [{ team: 'Blue', loadout_avg: 500, buy }];
    const rounds = [round(1, 'Blue', { highlights: ['thrifty'], buys: buys('eco') }), round(2, 'Blue', { highlights: ['thrifty'], buys: buys('half') })];
    expect(turningRounds({ rounds }, me).map(r => r.title)).toEqual(['Your team lost to an eco', 'Your team lost to a thrifty']);
  });
});
