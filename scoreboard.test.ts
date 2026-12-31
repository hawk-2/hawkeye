import { describe, expect, it } from 'vitest';
import type { Match, Report, ReportPlayer, ReportRound } from '@roost/match/types';
import { moments, scoreRows } from './scoreboard';

const player = (player_id: string, team: string) => ({ player_id, team, agent: 'Jett', character_guids: [] });
const match = {
  players: [player('a', 'Blue'), player('b', 'Red')],
  stats: { a: { kills: 10, deaths: 12, adr: 120, headshot_rate: 0.2 }, b: { kills: 14, deaths: 9, adr: 150 } },
} as unknown as Match;
const report = {
  players: [{
    player_id: 'a', rounds: 20, acs: 300, kills: 11, deaths: 12, assists: 4, plus_minus: -1, kast: 0.7, adr: 121, headshot_rate: 0.2,
    first_kills: 3, first_deaths: 1, multikills: { 2: 5, 3: 2, 4: 1, 5: 0 }, clutches: { played: 3, won: 1, by_size: [] },
    sides: { attack: { rounds: 12, kills: 6, deaths: 7, adr: 100 } },
  } as unknown as ReportPlayer],
} as unknown as Report;
const round = (number: number, extra: Partial<ReportRound>) => ({ round: number, events: [], clutches: [], multikills: [], highlights: [], ...extra }) as unknown as ReportRound;

describe('scoreboard', () => {
  it('uses match.json when there is no report, and leaves unknown stats empty', () => {
    const rows = scoreRows(match, null);
    expect(rows.map(r => r.playerId)).toEqual(['b', 'a']);
    expect(rows[1]).toMatchObject({ kills: 10, plusMinus: -2, acs: null, kast: null });
    expect(scoreRows(match, null, 'attack')[0].kills).toBeNull();
  });

  it('counts 3 or more kills as a multikill and splits by side', () => {
    expect(scoreRows(match, report).find(r => r.playerId === 'a')).toMatchObject({ acs: 300, multikills: 3, clutches: 1 });
    expect(scoreRows(match, report, 'attack').find(r => r.playerId === 'a')).toMatchObject({ kills: 6, plusMinus: -1, adr: 100, acs: null });
  });

  it('lists a clutch once even when it was also a multikill', () => {
    const found = moments([
      round(1, { multikills: [{ player_id: 'b', kills: 3 }], clutches: [{ player_id: 'b', enemies: 1, won: true, t_ms: 5 }] }),
      round(2, { multikills: [{ player_id: 'a', kills: 4 }], clutches: [{ player_id: 'a', enemies: 4, won: true, t_ms: 9 }] }),
      round(3, { multikills: [{ player_id: 'b', kills: 5 }], clutches: [{ player_id: 'a', enemies: 3, won: false, t_ms: 9 }] }),
    ]);
    expect(found.map(m => [m.kind, m.round, m.size])).toEqual([['clutch', 2, 4], ['ace', 3, 5]]);
  });
});
