/**
 * The moments of one player's match that the main replay zooms in on: their fights, the trades they
 * missed, and anything a finding points at. Which ones it stops at is a proposal: see docs/math-review.md.
 */
import { openingTime } from '@roost/match/duel';
import type { Finding } from '@roost/match/types';
import type { Fight, NoteKind, PlayerMoment, PlayerRound } from './player-rounds';

export interface KeyMoment {
  id: string;
  round: number;
  /** When the zoom should have arrived. */
  t_ms: number;
  tone: 'good' | 'bad' | null;
  /** The replay stops here by itself. The others open with a click. */
  key: boolean;
  /** What happened, when it wasn't only a finding. */
  moment: PlayerMoment | null;
  fight: Fight | null;
  /** The duel that opens. Without one the replay pauses on the map. */
  duelId: string | null;
  /** Who else to keep in view. */
  otherId: string | null;
  /** Worst first, then what went well. */
  findings: Finding[];
}

/** A finding this long before a fight still belongs to it: it's how they walked into it. */
export const LEAD_UP_MS = 4000;
/** Findings with no fight this close together share a stop. */
export const SAME_STOP_MS = 3000;
/** Most fights have some small aim mistake. One this serious stops the replay by itself. */
export const STOP_SEVERITY = 0.5;
/** Kills worth stopping at. Every death is. */
const TELLING_KILLS: NoteKind[] = ['first_kill', 'traded_for'];

const worthStopping = (f: Finding) => f.tone === 'fix' && (f.topic !== 'aim' || f.severity >= STOP_SEVERITY);

const TONES: Record<Finding['tone'], number> = { fix: 0, info: 1, good: 2 };
export const byWeight = (a: Finding, b: Finding) => TONES[a.tone] - TONES[b.tone] || b.severity - a.severity || a.t_ms - b.t_ms;

export function keyMoments(rounds: readonly PlayerRound[], findings: readonly Finding[], playerId: string): KeyMoment[] {
  const mine = findings.filter(f => f.player_id === playerId);
  const placed = new Set<Finding>();
  const out: KeyMoment[] = [];
  for (const round of rounds) {
    const clutch = round.moments.find(m => m.kind === 'clutch')?.t_ms ?? Infinity;
    const here: KeyMoment[] = [];
    for (const moment of round.moments) {
      if (moment.kind === 'fight') {
        // Trading shots with someone and walking away isn't a moment, unless a finding says so below.
        const telling = round.notes.some(note => TELLING_KILLS.includes(note.kind) && note.t_ms === moment.t_ms);
        here.push({
          id: moment.duel?.duel_id ?? `r${round.round}-${moment.t_ms}`, round: round.round, t_ms: opening(moment, playerId),
          tone: moment.result === 'won' ? 'good' : moment.result === 'lost' ? 'bad' : null,
          key: moment.result === 'lost' || (moment.result === 'won' && (telling || moment.t_ms >= clutch)),
          moment, fight: moment, duelId: moment.duel?.duel_id ?? null, otherId: moment.opponentId, findings: [],
        });
      } else if (moment.kind === 'trade' && !moment.tried) {
        here.push({ id: `trade-${round.round}-${moment.t_ms}`, round: round.round, t_ms: moment.t_ms, tone: 'bad', key: true, moment, fight: null, duelId: null, otherId: moment.teammateId, findings: [] });
      }
    }
    const loose: Finding[] = [];
    for (const finding of mine) {
      if (placed.has(finding)) continue;
      const home = here.find(m => finding.duel_id !== null && m.duelId === finding.duel_id);
      if (!home && finding.round !== round.round) continue;
      placed.add(finding);
      const host = home ?? here.find(m => (m.fight ? leadsTo(finding, m.fight, m.t_ms) : m.moment?.kind === 'trade' && Math.abs(finding.t_ms - m.t_ms) <= SAME_STOP_MS));
      if (host) host.findings.push(finding);
      else loose.push(finding);
    }
    for (const finding of loose.sort((a, b) => a.t_ms - b.t_ms)) {
      const last = here.filter(m => !m.moment).at(-1);
      if (last && finding.t_ms - last.t_ms <= SAME_STOP_MS) last.findings.push(finding);
      else here.push({ id: `finding-${finding.id}`, round: round.round, t_ms: finding.t_ms, tone: null, key: false, moment: null, fight: null, duelId: null, otherId: finding.opponent_id, findings: [finding] });
    }
    for (const moment of here) {
      moment.findings.sort(byWeight);
      const worst = moment.findings[0];
      if (moment.findings.some(worthStopping)) moment.key = true;
      if (!moment.moment && worst) moment.tone = worst.tone === 'fix' ? 'bad' : worst.tone === 'good' ? 'good' : null;
    }
    out.push(...here.filter(m => m.fight?.result !== 'none' || m.findings.length));
  }
  return out.sort((a, b) => a.t_ms - b.t_ms);
}

/** Where the duel view opens, so the match doesn't jump back when it does. */
const opening = ({ duel, t_ms }: Fight, playerId: string) => (duel ? openingTime(duel, playerId) : t_ms);

/** Before the fight, on the way in or during it, and about the same enemy when both name one. */
function leadsTo(finding: Finding, fight: Fight, opens: number): boolean {
  if (finding.opponent_id && fight.opponentId && finding.opponent_id !== fight.opponentId) return false;
  const end = Math.max(fight.event?.t_ms ?? 0, fight.t_ms);
  return (finding.until_ms ?? finding.t_ms) >= Math.min(opens, fight.t_ms - LEAD_UP_MS) && finding.t_ms <= end;
}

/** The finding whose marks a map shows first: all of them at once can't be read. */
export const firstMarked = (findings: readonly Finding[]) => findings.find(f => f.marks.length) ?? null;

/** The next or previous stop from a time, among the ones the replay stops at. */
export function stopAfter(moments: readonly KeyMoment[], t: number, direction: 1 | -1): KeyMoment | null {
  const stops = moments.filter(m => m.key);
  return (direction === 1 ? stops.find(m => m.t_ms > t) : stops.filter(m => m.t_ms < t).at(-1)) ?? null;
}
