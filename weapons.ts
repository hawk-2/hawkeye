import type { InsightKill, WeaponRow, Player } from '@roost/match/types';
import { median } from '@roost/match/format';

export interface WeaponSummary {
  name: string | null;
  kills: number;
  damage: number;
  shots: number;
  hit: number;
  head: number;
  body: number;
  leg: number;
  distance: number | null;
  byTeam: Map<string, number>;
}

export interface PlayerWeapons {
  id: string;
  rows: WeaponRow[];
}

export function weaponAnalysis(rows: WeaponRow[], kills: InsightKill[], players: Player[], player: string | null) {
  const selected = rows.filter(row => !player || row.player_id === player);
  // A player who dies to their own damage is in the list as their own killer.
  const events = kills.filter(kill => kill.attacker_id !== null && kill.attacker_id !== kill.victim_id && (!player || kill.attacker_id === player));
  const names = [...new Set([...selected.map(row => row.weapon), ...events.map(kill => kill.weapon)])];
  const weapons: WeaponSummary[] = names.map(name => {
    const matchingRows = selected.filter(row => row.weapon === name);
    const matchingKills = events.filter(kill => kill.weapon === name);
    const sum = (key: 'damage' | 'shots' | 'shots_hit' | 'head_hits' | 'body_hits' | 'leg_hits') =>
      matchingRows.reduce((total, row) => total + row[key], 0);
    const distances = matchingKills.flatMap(kill => kill.distance_m !== null && kill.distance_m >= 0 ? [kill.distance_m] : []);
    const byTeam = new Map<string, number>();
    for (const kill of matchingKills) {
      const team = players.find(item => item.player_id === kill.attacker_id)?.team;
      const name = team && team !== 'unknown' ? team : 'Unknown';
      byTeam.set(name, (byTeam.get(name) ?? 0) + 1);
    }
    return {
      name, kills: matchingKills.length, damage: sum('damage'), shots: sum('shots'), hit: sum('shots_hit'),
      head: sum('head_hits'), body: sum('body_hits'), leg: sum('leg_hits'), distance: median(distances), byTeam,
    };
  });
  weapons.sort((a, b) => b.kills - a.kills || (a.name ?? 'Unknown').localeCompare(b.name ?? 'Unknown'));
  const total = (key: 'shots' | 'hit' | 'head' | 'body' | 'leg') =>
    weapons.reduce((sum, row) => sum + row[key], 0);
  return {
    weapons, events, shots: total('shots'), hit: total('hit'), head: total('head'),
    regions: total('head') + total('body') + total('leg'), knownKills: events.filter(kill => kill.weapon !== null).length,
  };
}

export function histogram(events: InsightKill[], weapon: string) {
  const values = events.filter(kill => weapon === '*' || (kill.weapon ?? '') === weapon)
    .flatMap(kill => kill.distance_m !== null && kill.distance_m >= 0 ? [kill.distance_m] : []);
  const length = values.length ? Math.floor(Math.max(...values) / 5) + 1 : 0;
  const bins = Array.from({ length }, (_, index) => ({
    start: index * 5, count: values.filter(value => value >= index * 5 && value < (index + 1) * 5).length,
  }));
  return { bins, count: values.length, median: median(values) };
}

/** Each player's three guns with the most kills. */
export function playerWeapons(rows: WeaponRow[], players: Player[]): PlayerWeapons[] {
  const ids = [...new Set(rows.map(row => row.player_id))];
  ids.sort((a, b) => {
    const first = players.find(item => item.player_id === a);
    const second = players.find(item => item.player_id === b);
    return (first?.team ?? 'unknown').localeCompare(second?.team ?? 'unknown') ||
      (first?.agent ?? a).localeCompare(second?.agent ?? b);
  });
  return ids.map(id => {
    const guns = rows.filter(row => row.player_id === id).sort((a, b) => b.kills - a.kills || b.damage - a.damage);
    return { id, rows: guns.slice(0, 3) };
  });
}

export interface GunUser { id: string; kills: number; shots: number; hit: number; head: number; regions: number }

/** Everyone who fired or killed with this gun, or with any gun for "*", most kills first. */
export function gunUsers(rows: WeaponRow[], weapon: string): GunUser[] {
  const users = new Map<string, GunUser>();
  for (const row of rows) {
    if (weapon !== '*' && row.weapon !== weapon) continue;
    const user = users.get(row.player_id) ?? { id: row.player_id, kills: 0, shots: 0, hit: 0, head: 0, regions: 0 };
    user.kills += row.kills;
    user.shots += row.shots;
    user.hit += row.shots_hit;
    user.head += row.head_hits;
    user.regions += row.head_hits + row.body_hits + row.leg_hits;
    users.set(row.player_id, user);
  }
  return [...users.values()].sort((a, b) => b.kills - a.kills || b.shots - a.shots);
}

/** With fewer shots than this, the others' accuracy says too little to compare with. */
export const MIN_LOBBY_SHOTS = 30;

/** The other nine players' numbers with a gun, or null when they hardly used it. */
export function lobbyWith(rows: WeaponRow[], weapon: string, player: string): Omit<GunUser, 'id' | 'kills'> | null {
  const total = { shots: 0, hit: 0, head: 0, regions: 0 };
  for (const user of gunUsers(rows, weapon)) {
    if (user.id === player) continue;
    total.shots += user.shots;
    total.hit += user.hit;
    total.head += user.head;
    total.regions += user.regions;
  }
  return total.shots >= MIN_LOBBY_SHOTS ? total : null;
}

/** The selected gun's kills in each round. */
export function killsByRound(events: InsightKill[], weapon: string, rounds: readonly number[]): { round: number; kills: number }[] {
  return rounds.map(round => ({ round, kills: events.filter(kill => kill.round === round && (weapon === '*' || kill.weapon === weapon)).length }));
}
