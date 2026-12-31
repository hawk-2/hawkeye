/** When and where abilities were used, and what the game says they did. */
import { teams } from '@roost/match/match-facts';
import { playerName } from '@roost/match/players';
import type { AbilitySlot, Cast, CastEffect, InsightKill, Match, Player } from '@roost/match/types';

/** Only whose loadout it was matters here, so tests can pass small rows. */
export type Economy = { round: number; players: { player_id: string }[] }[];

/** The game's stat names in plain words. Ones not listed here are left out. */
const EFFECT_LABELS: Record<string, string> = {
  HealingDone: 'healing done',
  AlliesHealed: 'allies healed',
  EnemiesBlinded: 'enemies blinded',
  AlliesBlinded: 'allies blinded',
  DamageReceived: 'damage absorbed',
  DamageDealt: 'damage dealt',
  EnemiesBlocked: 'enemies blocked',
  EnemiesDazed: 'enemies dazed',
  EnemiesNearsighted: 'enemies nearsighted',
  AlliesStimmed: 'allies stimulated',
  EnemiesDisplaced: 'enemies displaced',
  EnemiesSlowed: 'enemies slowed',
  EnemiesSeized: 'enemies seized',
  EnemiesSuppressed: 'enemies suppressed',
  EnemiesVulnerabled: 'enemies made vulnerable',
  Kills: 'killed',
};

export function effectLabel(stat: string): string | null {
  return Object.hasOwn(EFFECT_LABELS, stat) ? EFFECT_LABELS[stat] : null;
}

/** Totals per stat, so one cast that reports two of the same stat adds up. */
export function effectTotals(effects: readonly CastEffect[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const effect of effects) {
    const label = effectLabel(effect.stat);
    // Enemies and Allies stats count players, so they stay whole numbers.
    if (label && effect.value && Number.isFinite(effect.value)) totals.set(effect.stat, (totals.get(effect.stat) ?? 0) + effect.value);
  }
  return totals;
}

const amount = (stat: string, value: number): string => (/^(Enemies|Allies)/.test(stat) ? String(value) : String(Math.round(value)));

/** "2 enemies blinded, 80 healing done", or "No effect recorded". */
export function describeEffects(effects: readonly CastEffect[]): string {
  const parts = [...effectTotals(effects)].map(([stat, value]) => `${amount(stat, value)} ${effectLabel(stat)}`.replace(/^1 enemies/, '1 enemy').replace(/^1 allies/, '1 ally'));
  return parts.length ? parts.join(', ') : 'No effect recorded';
}

export interface AbilityKey { agent: string | null; slot: AbilitySlot }

/** Casters with the same agent share abilities, so an ability is an agent and a slot. */
export function abilityKey(cast: Pick<Cast, 'slot'>, agent: string | null | undefined): AbilityKey {
  return { agent: agent ?? null, slot: cast.slot };
}

export const keyString = (key: AbilityKey): string => `${key.agent ?? ''}|${key.slot}`;

/** Every ability anyone used, grouped by agent in name order, then slot C, Q, E, X. */
export function usedAbilities(casts: readonly Cast[], players: readonly Player[]): AbilityKey[] {
  const keys = new Map<string, AbilityKey>();
  for (const cast of casts) {
    const key = abilityKey(cast, players.find(p => p.player_id === cast.player_id)?.agent);
    keys.set(`${key.agent ?? ''}|${key.slot}`, key);
  }
  const slots: Record<AbilitySlot, number> = { C: 0, Q: 1, E: 2, X: 3 };
  return [...keys.values()].sort((a, b) => (a.agent ?? '').localeCompare(b.agent ?? '') || slots[a.slot] - slots[b.slot]);
}

export function castsOf(casts: readonly Cast[], playerId: string | null): Cast[] {
  return playerId ? casts.filter(cast => cast.player_id === playerId) : [...casts];
}

export function isUltimate(cast: Pick<Cast, 'slot'>): boolean {
  return cast.slot === 'X';
}

/** Rounds a player was in, from who had a loadout when the barriers dropped. Players who had left are missing. */
export function roundsPlayed(economy: Economy, playerId: string, rounds: readonly number[] | null): number {
  return economy.filter(row => (rounds === null || rounds.includes(row.round)) && row.players.some(p => p.player_id === playerId)).length;
}

export interface AbilityRow {
  playerId: string; team: string | null; name: string; agent: string | null;
  slot: AbilitySlot;
  casts: number;
  /** Null when the player had no loadout rows to count. */
  roundsPlayed: number | null;
  castsPerRound: number | null;
  /** Totals per stat label, e.g. "enemies blinded" -> 7. */
  effects: [label: string, value: number][];
}

/** One row per player and ability, in team order then name. Abilities nobody used are left out. */
export function abilityRows(players: readonly Player[], casts: readonly Cast[], insights: { economy: Economy }, playerId: string | null): AbilityRow[] {
  const roster = playerId ? players.filter(p => p.player_id === playerId) : players;
  const mine = castsOf(casts, playerId);
  const known = new Set(roster.map(p => p.player_id));
  const rows: AbilityRow[] = [];
  const push = (p: Pick<Player, 'player_id' | 'agent'> & { team: string | null }, used: Cast[]) => {
    const played = roundsPlayed(insights.economy, p.player_id, null);
    // No loadout rows means no rate to show, so it stays null rather than dividing by zero.
    const rounds = played || null;
    const byAbility = new Map<string, Cast[]>();
    for (const cast of used) {
      const key = keyString(abilityKey(cast, p.agent));
      byAbility.set(key, [...(byAbility.get(key) ?? []), cast]);
    }
    for (const same of byAbility.values()) {
      rows.push({
        playerId: p.player_id, team: p.team, name: playerName(players, p.player_id), agent: p.agent, slot: same[0]!.slot,
        casts: same.length, roundsPlayed: rounds, castsPerRound: rounds ? same.length / rounds : null,
        effects: [...effectTotals(same.flatMap(c => c.effects))].map(([stat, value]) => [effectLabel(stat)!, value]),
      });
    }
  };
  for (const p of roster) push({ ...p, team: p.team && p.team !== 'unknown' ? p.team : null }, mine.filter(cast => cast.player_id === p.player_id));
  // A caster missing from match.players still gets rows, at the end.
  for (const id of [...new Set(mine.map(cast => cast.player_id))]) {
    if (!known.has(id)) push({ player_id: id, team: null, agent: null }, mine.filter(cast => cast.player_id === id));
  }
  const order = teams(roster);
  const slots: Record<AbilitySlot, number> = { C: 0, Q: 1, E: 2, X: 3 };
  return rows.sort((a, b) => Number(a.team === null) - Number(b.team === null)
    || order.indexOf(a.team ?? '') - order.indexOf(b.team ?? '')
    || a.name.localeCompare(b.name)
    || slots[a.slot] - slots[b.slot]);
}

/** One player's ability. Both teams can have the same agent, so the agent alone isn't enough. */
export const castKey = (cast: Pick<Cast, 'player_id' | 'slot'>): string => `${cast.player_id}|${cast.slot}`;

/** `abilities` holds castKey() values; an empty set means all of them. */
export interface SideFilter { abilities: ReadonlySet<string>; side: 'attack' | 'defense' | ''; effect: boolean; round: number | null }

/** The casts left after the map's filters. `sides` is the team-to-side lookup for each round. */
export function filterCasts(casts: readonly Cast[], players: readonly Player[], filter: SideFilter, sides: (round: number, team: string | undefined) => 'attack' | 'defense' | null): Cast[] {
  return casts.filter(cast => {
    const player = players.find(p => p.player_id === cast.player_id);
    if (filter.abilities.size && !filter.abilities.has(castKey(cast))) return false;
    if (filter.side && sides(cast.round, player?.team) !== filter.side) return false;
    if (filter.effect && !cast.effects.some(e => effectLabel(e.stat))) return false;
    return filter.round === null || cast.round === filter.round;
  });
}

export const DISABLE_STATS = ['EnemiesBlinded', 'EnemiesDazed', 'EnemiesNearsighted', 'EnemiesSuppressed', 'EnemiesSlowed'];

/** Kills within this long after a teammate's ability disabled the victim. */
export const FOLLOW_UP_MS = 5000;

export interface FightKill {
  kill: InsightKill;
  /** The teammate's casts that had the victim disabled when the kill landed. */
  sources: { cast: Cast; label: string }[];
}

/**
 * Kills that landed within 5 seconds after a teammate blinded, dazed, nearsighted, suppressed or slowed the victim.
 * It shows timing, not cause: the game doesn't say whether the disable helped.
 */
export function fightKills(casts: readonly Cast[], kills: readonly InsightKill[], players: readonly Player[]): FightKill[] {
  const teamOf = (id: string | null) => players.find(p => p.player_id === id)?.team ?? null;
  const found: FightKill[] = [];
  for (const kill of kills) {
    if (!kill.attacker_id || !kill.victim_id || kill.attacker_id === kill.victim_id) continue;
    const attackerTeam = teamOf(kill.attacker_id);
    if (!attackerTeam || attackerTeam === teamOf(kill.victim_id)) continue;
    const sources: FightKill['sources'] = [];
    for (const cast of casts) {
      if (cast.t_ms > kill.t_ms || kill.t_ms - cast.t_ms > FOLLOW_UP_MS) continue;
      // Only a teammate's cast counts, not the killer's own.
      if (cast.player_id === kill.attacker_id || teamOf(cast.player_id) !== attackerTeam) continue;
      for (const effect of cast.effects) {
        if (DISABLE_STATS.includes(effect.stat) && effect.targets.some(t => t.player_id === kill.victim_id)) {
          sources.push({ cast, label: effectLabel(effect.stat)! });
          break;
        }
      }
    }
    if (sources.length) found.push({ kill, sources });
  }
  return found.sort((a, b) => a.kill.t_ms - b.kill.t_ms);
}

/** Ways to hinder an enemy other than blinding them. */
const HINDER_STATS = ['EnemiesDazed', 'EnemiesSlowed', 'EnemiesNearsighted', 'EnemiesSuppressed', 'EnemiesSeized', 'EnemiesDisplaced'];

export interface PlayerImpact {
  playerId: string;
  casts: number;
  /** Null when the player had no loadout rows to count rounds from. */
  perRound: number | null;
  ultimates: number;
  blinded: number;
  alliesBlinded: number;
  hindered: number;
  healing: number;
  /** Kills by teammates soon after this player disabled the victim. */
  setUps: number;
  /** Casts per slot. */
  slots: Partial<Record<AbilitySlot, number>>;
}

/** What each player's abilities did over the match, players with no casts included. */
export function playerImpact(players: readonly Player[], casts: readonly Cast[], fights: readonly FightKill[], economy: Economy): PlayerImpact[] {
  return players.map(({ player_id }) => {
    const mine = castsOf(casts, player_id);
    const totals = effectTotals(mine.flatMap(cast => cast.effects));
    const played = roundsPlayed(economy, player_id, null);
    const slots: PlayerImpact['slots'] = {};
    for (const cast of mine) slots[cast.slot] = (slots[cast.slot] ?? 0) + 1;
    return {
      playerId: player_id, casts: mine.length, perRound: played ? mine.length / played : null, ultimates: slots.X ?? 0,
      blinded: totals.get('EnemiesBlinded') ?? 0, alliesBlinded: totals.get('AlliesBlinded') ?? 0,
      hindered: HINDER_STATS.reduce((sum, stat) => sum + (totals.get(stat) ?? 0), 0), healing: totals.get('HealingDone') ?? 0,
      setUps: fights.filter(fight => fight.sources.some(source => source.cast.player_id === player_id)).length, slots,
    };
  });
}

/** Whether the player got the kill, died to it, or disabled the victim. */
export function inFight({ kill, sources }: FightKill, playerId: string): boolean {
  return kill.attacker_id === playerId || kill.victim_id === playerId || sources.some(source => source.cast.player_id === playerId);
}

export interface RoundCasts {
  number: number;
  winner: string | null;
  /** How the round ended, in the replay's words: "elimination", "defuse"... */
  endReason: string | null;
  teams: { team: string; casts: Cast[] }[];
}

/** Each round's casts in time order, split by the caster's team. Rounds without casts are still listed. */
export function castsByRound(match: Pick<Match, 'rounds'>, casts: readonly Cast[], players: readonly Player[]): RoundCasts[] {
  const teamOf = (id: string) => players.find(p => p.player_id === id)?.team || 'unknown';
  const names = [...new Set([...teams(players), ...casts.map(cast => teamOf(cast.player_id))])];
  return match.rounds.map(round => ({
    number: round.number,
    winner: round.winner_team_name ?? round.winner_team,
    endReason: round.end_reason ?? null,
    teams: names.map(team => ({ team, casts: casts.filter(cast => cast.round === round.number && teamOf(cast.player_id) === team).sort((a, b) => a.t_ms - b.t_ms) })),
  }));
}

/** Time into the round from the start of the buy phase. Negative or missing times count as 0. */
export function timeIntoRound(rounds: readonly Pick<Match['rounds'][number], 'number' | 'start_ms'>[], cast: Pick<Cast, 'round' | 't_ms'>): number | null {
  const start = rounds.find(r => r.number === cast.round)?.start_ms;
  return start === undefined ? null : Math.max(0, cast.t_ms - start);
}

/** The box around a list of places, for the map's plain grid when there's no minimap. */
export function castBounds(places: readonly { x: number; y: number }[]): { min_x: number; max_x: number; min_y: number; max_y: number } {
  let min_x = 0, max_x = 0, min_y = 0, max_y = 0;
  places.forEach(({ x, y }, i) => {
    if (i === 0) { min_x = max_x = x; min_y = max_y = y; return; }
    min_x = Math.min(min_x, x); max_x = Math.max(max_x, x); min_y = Math.min(min_y, y); max_y = Math.max(max_y, y);
  });
  return { min_x, max_x, min_y, max_y };
}
