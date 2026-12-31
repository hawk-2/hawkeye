/** What each cast achieved, grouped for the Utility page. */
import type { AbilitySlot, Cast, CastDid, CastImpact, CastVerdict } from '@roost/match/types';

export type JudgedCast = Cast & { impact: CastImpact };

export interface AbilityOutcomes {
  playerId: string;
  slot: AbilitySlot;
  /** In time order. */
  casts: JudgedCast[];
  /** Casts that did something for the team. */
  worked: number;
  /** How often the same use would have met an enemy in other rounds, over all casts. Null when none can be compared. */
  elsewhere: { met: number; rounds: number } | null;
}

const isJudged = (cast: Cast): cast is JudgedCast => !!cast.impact;
export const helped = (verdict: CastVerdict): boolean => verdict === 'strong' || verdict === 'some';

const SLOTS: Record<AbilitySlot, number> = { C: 0, Q: 1, E: 2, X: 3 };

/** One row per player and ability with a judged cast, the players in the order given. */
export function abilityOutcomes(casts: readonly Cast[], players: readonly { player_id: string }[], playerId: string | null): AbilityOutcomes[] {
  const rows = new Map<string, AbilityOutcomes>();
  for (const cast of casts) {
    if (!isJudged(cast) || (playerId && cast.player_id !== playerId)) continue;
    const key = `${cast.player_id}|${cast.slot}`;
    const row = rows.get(key) ?? { playerId: cast.player_id, slot: cast.slot, casts: [], worked: 0, elsewhere: null };
    row.casts.push(cast);
    if (helped(cast.impact.verdict)) row.worked++;
    const { elsewhere } = cast.impact;
    if (elsewhere?.rounds.length) {
      row.elsewhere = { met: (row.elsewhere?.met ?? 0) + elsewhere.met.length, rounds: (row.elsewhere?.rounds ?? 0) + elsewhere.rounds.length };
    }
    rows.set(key, row);
  }
  const order = new Map(players.map((p, i) => [p.player_id, i]));
  const at = (row: AbilityOutcomes) => order.get(row.playerId) ?? players.length;
  return [...rows.values()].sort((a, b) => at(a) - at(b) || SLOTS[a.slot] - SLOTS[b.slot]);
}

const RANK: Record<CastVerdict, number> = { strong: 0, hurt: 1, some: 2, maybe: 3, none: 4 };

/** The cast most worth opening first. */
export function mostTelling(casts: readonly JudgedCast[]): JudgedCast | undefined {
  return [...casts].sort((a, b) => RANK[a.impact.verdict] - RANK[b.impact.verdict] || a.t_ms - b.t_ms)[0];
}

const seconds = (value: number) => `${value.toFixed(1)} s`;
const health = (value: number) => String(Math.round(value));

/** Each kind in two or three words. Ones not listed here are left out. */
const WORDS: Record<string, [label: string, unit?: (value: number) => string]> = {
  killed: ['Killed'],
  set_up_kill: ['Set up a kill'],
  blinded: ['Blinded', seconds],
  nearsighted: ['Nearsighted', seconds],
  dazed: ['Dazed', seconds],
  slowed: ['Slowed'],
  suppressed: ['Suppressed'],
  seized: ['Held in place'],
  vulnerable: ['Made vulnerable'],
  displaced: ['Knocked away'],
  damaged: ['Damage', health],
  healed: ['Healed', health],
  boosted: ['Boosted'],
  soaked: ['Damage soaked', health],
  spotted: ['Spotted'],
  hid: ['Cut off their view', seconds],
  held_up: ['Stopped short of it', seconds],
  set_off: ['Went off, hit nobody'],
  blinded_allies: ['Blinded teammates', seconds],
  ally_died: ['Teammate died blind'],
};

export function describeDid(did: CastDid): { label: string; amount: string | null } | null {
  if (!Object.hasOwn(WORDS, did.kind)) return null;
  const [label, unit] = WORDS[did.kind];
  return { label, amount: unit && did.value ? unit(did.value) : null };
}

export const VERDICTS: Record<CastVerdict, { label: string; mark: string }> = {
  strong: { label: 'Led to a kill', mark: '★' },
  some: { label: 'Did something', mark: '▲' },
  maybe: { label: 'Maybe', mark: '?' },
  none: { label: 'No effect seen', mark: '' },
  hurt: { label: 'Hurt your own team', mark: '▼' },
};
