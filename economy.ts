import type { Insights, Match, Loadout } from '@roost/match/types';
import { teams } from '@roost/match/match-facts';

export type Buy = 'Pistol' | 'Eco' | 'Half buy' | 'Full buy';
export const buys: Buy[] = ['Full buy', 'Half buy', 'Eco', 'Pistol'];

export interface TeamLoadout {
  team: string;
  players: Loadout[];
  value: number;
  buy: Buy | null;
}

export interface EconomyRound {
  round: number;
  matchRound: Match['rounds'][number] | undefined;
  teams: TeamLoadout[];
}

export interface BuyMatchup {
  first: Buy;
  second: Buy;
  rounds: number[];
  firstWon: number;
  secondWon: number;
}

export function buyType(round: number, average: number): Buy {
  if (round === 1 || round === 13) return 'Pistol';
  if (average < 2000) return 'Eco';
  if (average < 3300) return 'Half buy';
  return 'Full buy';
}

export function spent(row: Loadout): number | null {
  if (row.credits_start == null || row.credits_left == null || row.credits_start < row.credits_left) return null;
  return row.credits_start - row.credits_left;
}

export function economyAnalysis(match: Match, economy: Insights['economy']) {
  const names = teams(match.players);
  const rounds: EconomyRound[] = economy.map(row => {
    const teamRows = names.map(team => {
      const players = row.players.filter(player => match.players.find(item => item.player_id === player.player_id)?.team === team);
      const value = players.reduce((sum, player) => sum + player.loadout_value, 0);
      return { team, players, value, buy: players.length ? buyType(row.round, value / players.length) : null };
    });
    return { round: row.round, matchRound: match.rounds.find(item => item.number === row.round), teams: teamRows };
  }).sort((a, b) => a.round - b.round);
  const stats = names.map(team => ({
    team,
    categories: buys.map(buy => {
      // A missing winner cannot contribute to either wins or the denominator.
      const eligible = rounds.filter(round => round.teams.some(row => row.team === team && row.buy === buy) &&
        names.includes(round.matchRound?.winner_team_name ?? ''));
      return { label: buy, total: eligible.length, won: eligible.filter(round => round.matchRound?.winner_team_name === team).length };
    }),
  }));
  const matchups: BuyMatchup[] = [];
  for (const round of rounds) {
    const first = round.teams[0]?.buy;
    const second = round.teams[1]?.buy;
    if (!first || !second) continue;
    let row = matchups.find(item => item.first === first && item.second === second);
    if (!row) {
      row = { first, second, rounds: [], firstWon: 0, secondWon: 0 };
      matchups.push(row);
    }
    row.rounds.push(round.round);
    if (round.matchRound?.winner_team_name === names[0]) row.firstWon++;
    if (round.matchRound?.winner_team_name === names[1]) row.secondWon++;
  }
  return { names, rounds, stats, matchups };
}

/** Credits per player a team was worth, so a round with four players compares fairly with one with five. */
export function perPlayer(team: TeamLoadout): number {
  return team.players.length ? team.value / team.players.length : 0;
}

/** About a heavy shield each. */
export const UPSET_GAP = 1000;

export interface Upset { round: number; winner: string; gap: number; buy: Buy | null; against: Buy | null }

/** Rounds a team won while worth at least UPSET_GAP less per player, biggest gap first. */
export function upsets(rounds: readonly EconomyRound[]): Upset[] {
  return rounds.flatMap(round => {
    const name = round.matchRound?.winner_team_name;
    const winner = round.teams.find(team => team.team === name);
    const loser = round.teams.find(team => team.team !== name);
    if (!winner?.players.length || !loser?.players.length) return [];
    const gap = Math.round(perPlayer(loser) - perPlayer(winner));
    return gap >= UPSET_GAP ? [{ round: round.round, winner: winner.team, gap, buy: winner.buy, against: loser.buy }] : [];
  }).sort((a, b) => b.gap - a.gap || a.round - b.round);
}

/** The rounds in which a team made this buy and somebody is known to have won. */
export function buyRounds(rounds: readonly EconomyRound[], team: string, buy: Buy): number[] {
  return rounds.filter(round => round.matchRound?.winner_team_name && round.teams.some(row => row.team === team && row.buy === buy)).map(round => round.round);
}

export interface Spending { rounds: number; loadout: number | null; spent: number | null; left: number | null }

/** Averages per round over some players' loadouts. Each average skips the rows that lack its number. */
export function spending(economy: Insights['economy'], include: (playerId: string) => boolean): Spending {
  const rows = economy.flatMap(round => round.players.filter(row => include(row.player_id)));
  const mean = (values: (number | null)[]) => {
    const known = values.filter((value): value is number => value != null);
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  };
  return { rounds: rows.length, loadout: mean(rows.map(row => row.loadout_value)), spent: mean(rows.map(spent)), left: mean(rows.map(row => row.credits_left)) };
}
