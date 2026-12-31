/** Each of a player's deaths, with what the report says went wrong. */
import type { DeathDetail, DeathTag, Report, ReportEvent } from '@roost/match/types';

export interface Death { round: number; event: ReportEvent; tags: DeathTag[]; detail: DeathDetail | null }

export function deathsOf(report: Pick<Report, 'rounds'>, playerId: string): Death[] {
  return report.rounds.flatMap(round => round.events
    .filter(event => event.victim_id === playerId && (event.kind === 'kill' || event.kind === 'death'))
    .map(event => ({ round: round.round, event, tags: event.death?.tags ?? [], detail: event.death ?? null })));
}

/** Rounds the losing team led by two players or more, with the size of that lead. */
export function thrownRounds(report: Pick<Report, 'rounds'> | null): Map<number, { team: string; lead: number }> {
  return new Map((report?.rounds ?? []).flatMap(({ round, lost_from: lost }) => (lost && lost.lead >= 2 ? [[round, lost] as const] : [])));
}
