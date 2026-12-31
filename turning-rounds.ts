/** The few rounds that swung the match, each said in the words players use. The rules are proposals: see docs/math-review.md. */
import type { Report, ReportRound } from '@roost/match/types';
import { thrownRounds } from './deaths';

export interface TurningRound {
  round: number;
  /** For the team being followed. Null when nobody is. */
  tone: 'good' | 'bad' | null;
  title: string;
  /** A second reason the round stood out, if there was one. */
  also: string | null;
}

interface Reason { title: string; weight: number }

const MOST = 3;

/** What `playerId` did to win a round for their team. */
function ownPlay(round: ReportRound, playerId: string): Reason[] {
  const reasons: Reason[] = [];
  const clutch = round.clutches.find(c => c.won && c.player_id === playerId);
  if (clutch) reasons.push({ title: `You clutched a 1v${clutch.enemies}`, weight: 1 + clutch.enemies });
  const kills = round.multikills.find(m => m.player_id === playerId)?.kills ?? 0;
  if (kills >= 3) reasons.push({ title: kills >= 5 ? 'You got an ace' : `You got a ${kills}K`, weight: kills - 0.5 });
  return reasons;
}

/** "4v2": the players left on each side when the losing team was furthest ahead, theirs first. */
function lead(round: ReportRound, flip: boolean): string | null {
  const lost = round.lost_from;
  const alive = lost && round.events.filter(e => e.t_ms <= lost.t_ms).at(-1)?.alive;
  if (!lost || !alive) return null;
  const ahead = alive[lost.team];
  const behind = Object.entries(alive).find(([team]) => team !== lost.team)?.[1];
  if (ahead === undefined || behind === undefined || ahead - behind !== lost.lead) return null;
  return flip ? `${behind}v${ahead}` : `${ahead}v${behind}`;
}

/**
 * Up to three rounds, in the order they were played. With a player to follow there's one that went their
 * way and one that didn't, when the match has both.
 */
export function turningRounds(report: Pick<Report, 'rounds'>, follow: { playerId: string; team: string } | null): TurningRound[] {
  const thrown = thrownRounds(report);
  const found = report.rounds.flatMap(round => {
    if (!round.winner) return [];
    const won = follow ? round.winner === follow.team : null;
    const reasons = follow && won ? ownPlay(round, follow.playerId) : [];
    const lost = round.lost_from;
    const score = thrown.has(round.round) ? lead(round, won === true) : null;
    if (score && lost) reasons.push({ title: won === null ? `${lost.team} lost a ${score}` : won ? `Your team won a ${score}` : `Your team lost a ${score}`, weight: lost.chance });
    if (round.highlights.includes('thrifty')) {
      const eco = round.buys.find(b => b.team === round.winner)?.buy === 'eco';
      const what = eco ? 'an eco' : 'a thrifty';
      reasons.push({ title: won === null ? `${round.winner} won ${what}` : won ? `Your team won ${what}` : `Your team lost to ${what}`, weight: 0.8 });
    }
    if (!reasons.length) return [];
    reasons.sort((a, b) => b.weight - a.weight);
    const tone: TurningRound['tone'] = won === null ? null : won ? 'good' : 'bad';
    return [{ weight: reasons[0].weight, row: { round: round.round, tone, title: reasons[0].title, also: reasons[1]?.title ?? null } }];
  }).sort((a, b) => b.weight - a.weight || a.row.round - b.row.round);
  const first = follow ? (['bad', 'good'] as const).flatMap(tone => found.find(f => f.row.tone === tone) ?? []) : [];
  return [...first, ...found.filter(f => !first.includes(f))].slice(0, MOST).map(f => f.row).sort((a, b) => a.round - b.round);
}
