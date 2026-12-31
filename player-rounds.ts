/**
 * One player's match, round by round: what they bought, where they went, what they used, every fight
 * they took and what came of it. It says what they did and what happened next, not what was right.
 * Thresholds are proposals: see docs/math-review.md.
 */
import { samplePlayer } from '@roost/match/tracks';
import { sideOf } from '@roost/match/players';
import type { Cast, DeathDetail, DeathTag, Insights, Loadout, Match, Overview, Place, Report, ReportRound, ReportRoundRow } from '@roost/match/types';
import { deathsOf } from './deaths';
import { moveChoice, type Choice } from './guess';
import { aliveSpans } from './habits';
import type { Duel } from '@roost/match/match-facts';
import { deadAt, type RoundTimeline, type TimelineEvent } from '@roost/match/round-timeline';
import { DISABLE_STATS, fightKills, type FightKill } from './utility';

/** Within this of the middle of a site's plants counts as being there. */
export const SITE_CM = 1600;
/** Passing through for less than this isn't going there. */
export const SITE_STAY_MS = 3000;
/** The last stretch before a fight's first shot, for whether they held, peeked or fell back. */
export const APPROACH_MS = 1000;
/** Casts of one ability this close together are one use of it. */
export const SAME_USE_MS = 5000;
/** The report's windows for a trade and for being alone (docs/match-report.md). */
const TRADE_MS = 5000;
export const ALONE_M = 15;
/** Off the map, such as Iso's arena. */
const OFF_MAP_M = 200;
const STEP_MS = 1000;
/** A kill and the duel it ended are a few ms apart. */
const KILL_MATCH_MS = 1000;
const SAME_KILL_MS = 50;

export type FightResult = 'won' | 'lost' | 'none';

export interface FightSide {
  weapon: string | null;
  shots: number;
  hits: number;
  /** In head widths at that distance. */
  firstShotOff: number | null;
}

export interface Fight {
  kind: 'fight';
  /** The first shot, or the kill when nobody's shots are known. */
  t_ms: number;
  /** The kill or death it ended in. */
  event: TimelineEvent | null;
  duel: Duel | null;
  /** Null for a fall, the spike or a death nobody is credited with. */
  opponentId: string | null;
  result: FightResult;
  move: Choice | null;
  mine: FightSide;
  theirs: FightSide;
  /** Who pulled the trigger first. Null when only one side's shots are known, or neither. */
  shotFirst: 'me' | 'them' | null;
  firedEarly: boolean;
  reactionMs: number | null;
  distanceM: number | null;
  /** Players alive when it started. */
  alive: { us: number; them: number } | null;
  teammateM: number | null;
  tags: DeathTag[];
  /** The teammate this kill avenged. */
  avenged: string | null;
}
export interface Use {
  kind: 'use'; t_ms: number; slot: Cast['slot']; casts: Cast[]; at: Place | null;
  /** Kills teammates got soon after it hindered the victim. */
  setUps: number;
  tone: 'good' | 'bad' | null;
}
/** An enemy's or a teammate's ability that hindered them. */
export interface Hindered { kind: 'hindered'; t_ms: number; casterId: string; slot: Cast['slot']; stat: string }
/** A teammate died close enough for this player to answer. */
export interface TradeChance { kind: 'trade'; t_ms: number; event: TimelineEvent; teammateId: string; tried: boolean }
export interface SpikePlay { kind: 'plant' | 'defuse' | 'revive'; t_ms: number; site: string | null }
export interface LastAlive { kind: 'clutch'; t_ms: number; enemies: number; won: boolean }

export type PlayerMoment = Fight | Use | Hindered | TradeChance | SpikePlay | LastAlive;

export type NoteKind =
  | 'clutch' | 'multikill' | 'first_kill' | 'traded_for' | 'plant' | 'defuse' | 'set_up'
  | 'threw_lead' | 'first_death' | 'missed_trade' | 'alone' | 'untraded' | 'team_flash' | 'fired_early' | 'lost_clutch';

/** Something that went well or badly. `size` is kills or enemies, for the ones that count something. */
export interface Note { kind: NoteKind; tone: 'good' | 'bad'; t_ms: number; size?: number; about?: string | null }

export type BuyBand = 'pistol' | 'eco' | 'half' | 'full';
export interface Buy {
  loadout: Loadout;
  band: BuyBand;
  /** The team's band, and whether this player bought well above or below it. */
  team: BuyBand | null;
  against: 'more' | 'less' | null;
  spent: number | null;
}

export interface PlayerRound {
  round: number;
  side: 'attack' | 'defense' | null;
  won: boolean | null;
  /** They had left, or not joined yet. */
  absent: boolean;
  row: ReportRoundRow | null;
  survived: boolean;
  buy: Buy | null;
  /** Sites they spent time on, in order. */
  sites: string[];
  /** Middle distance to the nearest living teammate, and the share of time further than 15 m from everyone. */
  teammateM: number | null;
  aloneShare: number | null;
  /** Abilities used before the barriers dropped. */
  prepared: Use[];
  moments: PlayerMoment[];
  /** Worst and best first within each tone. */
  notes: Note[];
  path: PathPoint[];
}
export interface PathPoint extends Place { t_ms: number }
export interface SitePlace { site: string; x: number; y: number }

export interface RoundSource {
  match: Pick<Match, 'rounds' | 'players' | 'duels'>;
  timelines: readonly RoundTimeline[];
  overview: Overview | null;
  insights: Insights | null;
  report: Report | null;
  sites: readonly SitePlace[];
}

export function playerRounds(source: RoundSource, playerId: string): PlayerRound[] {
  const { match, timelines, report, insights } = source;
  const team = match.players.find(p => p.player_id === playerId)?.team;
  const rows = report?.players.find(p => p.player_id === playerId)?.by_round ?? [];
  const setUps = insights ? fightKills(insights.casts, insights.kills, match.players) : [];
  const details = report ? deathsOf(report, playerId) : [];
  return timelines.map((timeline): PlayerRound => {
    const { round } = timeline;
    const row = rows.find(r => r.round === round) ?? null;
    const absent = timeline.absent.has(playerId);
    const fights = absent ? [] : fightsOf(source, timeline, playerId, details.filter(d => d.round === round).map(d => ({ t_ms: d.event.t_ms, detail: d.detail })));
    const uses = usesOf(insights?.casts ?? [], setUps, round, playerId);
    const moments: PlayerMoment[] = [
      ...fights,
      ...uses.filter(use => !use.casts[0].buy_phase),
      ...hinderedBy(insights?.casts ?? [], round, playerId),
      ...tradeChances(timeline, report?.rounds.find(r => r.round === round), playerId),
      ...spikePlays(timeline, playerId),
      ...timeline.clutches.filter(c => c.player_id === playerId).map((c): LastAlive => ({ kind: 'clutch', t_ms: c.t_ms, enemies: c.enemies, won: c.won })),
    ].sort((a, b) => a.t_ms - b.t_ms || Number(b.kind === 'fight') - Number(a.kind === 'fight'));
    const path = absent ? [] : pathOf(timeline, source.overview, playerId);
    const spacing = absent ? null : spacingOf(source, timeline, playerId);
    return {
      round, side: sideOf(match, round, team), won: timeline.winner === null || !team ? null : timeline.winner === team, absent, row,
      survived: row ? row.survived : !deadAt(timeline, Infinity).has(playerId),
      buy: buyOf(source, timeline, playerId), sites: siteVisits(path, source.sites),
      teammateM: spacing?.middle ?? null, aloneShare: spacing?.alone ?? null,
      prepared: uses.filter(use => use.casts[0].buy_phase), moments, notes: notesOf(moments, row), path,
    };
  });
}

// ---------- fights ----------

const isDeath = (event: TimelineEvent) => event.kind === 'kill' || event.kind === 'death';

function fightsOf(source: RoundSource, timeline: RoundTimeline, playerId: string, details: { t_ms: number; detail: DeathDetail | null }[]): Fight[] {
  const events = timeline.events.filter(e => isDeath(e) && (e.victim_id === playerId || (e.kind === 'kill' && e.player_id === playerId)));
  const duels = source.match.duels.filter(d => d.round === timeline.round && (d.subject_id === playerId || d.opponent_id === playerId));
  const used = new Set<string>();
  const fight = (event: TimelineEvent | null, duel: Duel | null): Fight => {
    const opponentId = duel ? (duel.subject_id === playerId ? duel.opponent_id : duel.subject_id) : event!.victim_id === playerId ? event!.player_id : event!.victim_id;
    // The fight is over at the death, as in the duel's replay.
    const over = event ? event.t_ms + SAME_KILL_MS : Infinity;
    const shots = duel ? (source.insights?.shots ?? []).filter(s => s.duel_id === duel.duel_id && s.t_ms <= over).sort((a, b) => a.t_ms - b.t_ms) : [];
    const mine = shots.filter(s => s.player_id === playerId);
    const theirs = shots.filter(s => s.player_id === opponentId);
    const aim = (id: string | null) => (duel && id ? source.insights?.engagements?.find(e => e.duel_id === duel.duel_id && e.player_id === id) ?? null : null);
    const died = event?.victim_id === playerId;
    const killGun = event?.weapon ?? null;
    const side = (list: typeof shots, id: string | null, gun: string | null): FightSide => {
      const first = aim(id);
      return { weapon: list.at(-1)?.weapon ?? gun, shots: list.length, hits: list.filter(s => s.hit).length, firstShotOff: first ? first.first_shot_error_heads / 2 : null };
    };
    const starts = [shots[0]?.t_ms, duel?.key_ms, event?.t_ms].filter((t): t is number => typeof t === 'number');
    const t_ms = Math.min(...starts);
    const detail = died ? details.find(d => d.t_ms === event!.t_ms)?.detail ?? null : null;
    const engagement = aim(playerId);
    const avengedIndex = !died && event ? event.trades : null;
    return {
      kind: 'fight', t_ms, event, duel, opponentId, result: !event ? 'none' : died ? 'lost' : 'won',
      move: opponentId ? approach(source.overview, playerId, opponentId, t_ms) : null,
      mine: side(mine, playerId, died ? null : killGun), theirs: side(theirs, opponentId, died ? killGun : null),
      shotFirst: mine.length && theirs.length && mine[0].t_ms !== theirs[0].t_ms ? (mine[0].t_ms < theirs[0].t_ms ? 'me' : 'them') : null,
      firedEarly: engagement?.flick?.fired_early === true, reactionMs: engagement?.reaction_ms ?? null,
      distanceM: distance(source.overview, playerId, opponentId, t_ms),
      alive: aliveAt(source, timeline, playerId, t_ms),
      teammateM: nearestTeammate(source, timeline, playerId, t_ms),
      tags: detail?.tags ?? [], avenged: avengedIndex === null ? null : timeline.events[avengedIndex]?.victim_id ?? null,
    };
  };
  const out = events.map(event => {
    const other = event.victim_id === playerId ? event.player_id : event.victim_id;
    // The report names the duel. Without a report, or for a second kill in one duel, look for it.
    const duel = duels.find(d => d.duel_id === event.duel_id)
      ?? duels.find(d => other !== null && (d.subject_id === other || d.opponent_id === other) && d.winner_id === event.player_id && event.t_ms >= d.start_ms && event.t_ms <= d.end_ms + KILL_MATCH_MS) ?? null;
    if (duel) used.add(duel.duel_id);
    return fight(event, duel);
  });
  for (const duel of duels) if (!used.has(duel.duel_id)) out.push(fight(null, duel));
  return out;
}

function at(overview: Overview | null, playerId: string | null, t: number) {
  return overview && playerId ? samplePlayer(overview.tracks[playerId], overview, t) : null;
}

function metres(a: Place | null, b: Place | null): number | null {
  if (!a || !b) return null;
  const apart = Math.hypot(a.x - b.x, a.y - b.y) / 100;
  return apart < OFF_MAP_M ? apart : null;
}

const distance = (overview: Overview | null, a: string, b: string | null, t: number) => metres(at(overview, a, t), at(overview, b, t));

/** Held, peeked or fell back over the last second before the first shot. */
function approach(overview: Overview | null, playerId: string, opponentId: string, t: number): Choice | null {
  const [from, to, enemy] = [at(overview, playerId, t - APPROACH_MS), at(overview, playerId, t), at(overview, opponentId, t - APPROACH_MS)];
  // Nobody covers more than 20 m in a second: that's a teleport or a trip to Iso's arena.
  if (!from || !to || !enemy || Math.hypot(to.x - from.x, to.y - from.y) > 2 * APPROACH_MS) return null;
  return moveChoice(from, to, enemy);
}

function teammates(source: RoundSource, timeline: RoundTimeline, playerId: string): string[] {
  const team = source.match.players.find(p => p.player_id === playerId)?.team;
  return source.match.players.filter(p => p.team === team && p.player_id !== playerId && !timeline.absent.has(p.player_id)).map(p => p.player_id);
}

/** Metres to the closest living teammate. */
export function nearestTeammate(source: RoundSource, timeline: RoundTimeline, playerId: string, t: number): number | null {
  // A teammate who fell at this very moment was still there.
  const dead = deadAt(timeline, t - 1);
  const gaps = teammates(source, timeline, playerId).filter(id => !dead.has(id)).map(id => distance(source.overview, playerId, id, t)).filter((m): m is number => m !== null);
  return gaps.length ? Math.min(...gaps) : null;
}

function aliveAt(source: RoundSource, timeline: RoundTimeline, playerId: string, t: number): Fight['alive'] {
  const team = source.match.players.find(p => p.player_id === playerId)?.team;
  const other = Object.keys(timeline.squad).find(name => name !== team);
  if (!team || !other) return null;
  const before = timeline.events.filter(e => e.t_ms < t).at(-1)?.alive ?? timeline.squad;
  return { us: before[team] ?? 0, them: before[other] ?? 0 };
}

function spacingOf(source: RoundSource, timeline: RoundTimeline, playerId: string): { middle: number; alone: number } | null {
  const gaps: number[] = [];
  for (const [from, to] of aliveSpans(timeline, playerId)) {
    for (let t = from; t < to; t += STEP_MS) {
      const gap = nearestTeammate(source, timeline, playerId, t);
      if (gap !== null) gaps.push(gap);
    }
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return { middle: gaps[Math.floor(gaps.length / 2)], alone: gaps.filter(gap => gap > ALONE_M).length / gaps.length };
}

// ---------- everything else they did ----------

function usesOf(casts: readonly Cast[], kills: readonly FightKill[], round: number, playerId: string): Use[] {
  const uses: Use[] = [];
  for (const cast of casts.filter(c => c.round === round && c.player_id === playerId).sort((a, b) => a.t_ms - b.t_ms)) {
    const last = uses.filter(use => use.slot === cast.slot).at(-1);
    if (last && last.casts[0].buy_phase === cast.buy_phase && cast.t_ms - last.casts.at(-1)!.t_ms <= SAME_USE_MS) last.casts.push(cast);
    else uses.push({ kind: 'use', t_ms: cast.t_ms, slot: cast.slot, casts: [cast], at: cast.at, setUps: 0, tone: null });
  }
  for (const use of uses) {
    use.setUps = kills.filter(({ sources }) => sources.some(source => use.casts.includes(source.cast))).length;
    const total = (match: RegExp) => use.casts.flatMap(c => c.effects).filter(e => match.test(e.stat)).reduce((sum, e) => sum + e.value, 0);
    const [enemies, blinded] = [total(/^(Enemies|Kills$)/), total(/^AlliesBlinded$/)];
    use.tone = blinded > enemies ? 'bad' : enemies || use.setUps ? 'good' : null;
  }
  return uses;
}

function hinderedBy(casts: readonly Cast[], round: number, playerId: string): Hindered[] {
  return casts.filter(c => c.round === round && c.player_id !== playerId && !c.buy_phase).flatMap((cast): Hindered[] => {
    const effect = cast.effects.find(e => (DISABLE_STATS.includes(e.stat) || e.stat === 'AlliesBlinded') && e.targets.some(t => t.player_id === playerId));
    return effect ? [{ kind: 'hindered', t_ms: cast.t_ms, casterId: cast.player_id, slot: cast.slot, stat: effect.stat }] : [];
  });
}

/** Teammates who died near this player, leaving out the ones this player answered (that's a fight) or couldn't. */
function tradeChances(timeline: RoundTimeline, detail: ReportRound | undefined, playerId: string): TradeChance[] {
  return (detail?.events ?? []).flatMap((event, index): TradeChance[] => {
    if (!event.death?.near_ids.includes(playerId) || !event.victim_id || !event.player_id) return [];
    const until = event.t_ms + TRADE_MS;
    const answered = detail!.events.some(e => e.kind === 'kill' && e.player_id === playerId && e.victim_id === event.player_id && e.t_ms >= event.t_ms && e.t_ms <= until);
    if (answered) return [];
    const tried = event.death.tried_ids.includes(playerId);
    if (!tried) {
      // Someone else got the trade, they died too, or the round ended before they could.
      const fell = detail!.events.some(e => e.victim_id === playerId && (e.kind === 'kill' || e.kind === 'death') && e.t_ms >= event.t_ms && e.t_ms <= until);
      if (event.death.traded || fell || detail!.end_ms < until) return [];
    }
    return [{ kind: 'trade', t_ms: event.t_ms, event: timeline.events[index], teammateId: event.victim_id, tried }];
  });
}

function spikePlays(timeline: RoundTimeline, playerId: string): SpikePlay[] {
  return timeline.events.flatMap((event): SpikePlay[] => {
    if (event.kind === 'revive') return (event.victim_id ?? event.player_id) === playerId ? [{ kind: 'revive', t_ms: event.t_ms, site: null }] : [];
    if ((event.kind !== 'plant' && event.kind !== 'defuse') || event.player_id !== playerId) return [];
    return [{ kind: event.kind, t_ms: event.t_ms, site: event.site }];
  });
}

const BANDS: BuyBand[] = ['eco', 'half', 'full'];
/** The report's bands (docs/match-report.md). */
export function buyBand(value: number, pistol: boolean): BuyBand {
  return pistol ? 'pistol' : value < 2000 ? 'eco' : value < 3300 ? 'half' : 'full';
}

function buyOf({ match, insights }: RoundSource, timeline: RoundTimeline, playerId: string): Buy | null {
  const rows = insights?.economy.find(e => e.round === timeline.round)?.players ?? [];
  const loadout = rows.find(p => p.player_id === playerId);
  if (!loadout) return null;
  const team = match.players.find(p => p.player_id === playerId)?.team;
  const mates = rows.filter(p => p.player_id !== playerId && match.players.find(q => q.player_id === p.player_id)?.team === team);
  const pistol = timeline.buys.some(b => b.buy === 'pistol');
  const band = buyBand(loadout.loadout_value, pistol);
  // Their teammates, without them, so one rich player doesn't set the bar for themselves.
  const theirs = mates.length ? buyBand(mates.reduce((sum, p) => sum + p.loadout_value, 0) / mates.length, pistol) : null;
  const gap = theirs === null || pistol ? 0 : BANDS.indexOf(band) - BANDS.indexOf(theirs);
  return {
    loadout, band, team: theirs, against: gap > 0 ? 'more' : gap < 0 ? 'less' : null,
    spent: loadout.credits_start === null || loadout.credits_left === null ? null : loadout.credits_start - loadout.credits_left,
  };
}

function pathOf(timeline: RoundTimeline, overview: Overview | null, playerId: string): PathPoint[] {
  if (!overview) return [];
  const points: PathPoint[] = [];
  for (const [from, to] of aliveSpans(timeline, playerId)) {
    for (let t = from; t <= to; t += overview.sample_ms) {
      const place = at(overview, playerId, t);
      if (place) points.push({ x: place.x, y: place.y, t_ms: t });
    }
  }
  return points;
}

/** The sites a path stops at, in order, with repeats in a row counted once. */
export function siteVisits(path: readonly PathPoint[], sites: readonly SitePlace[]): string[] {
  const visits: string[] = [];
  let current: string | null = null;
  let since = 0;
  for (const point of path) {
    let site: string | null = null;
    let reach = SITE_CM;
    for (const place of sites) {
      const gap = Math.hypot(place.x - point.x, place.y - point.y);
      if (gap <= reach) { site = place.site; reach = gap; }
    }
    if (site !== current) { current = site; since = point.t_ms; }
    if (site && point.t_ms - since >= SITE_STAY_MS && visits.at(-1) !== site) visits.push(site);
  }
  return visits;
}

// ---------- what mattered ----------

/** Most telling first. */
const ORDER: NoteKind[] = [
  'clutch', 'multikill', 'defuse', 'first_kill', 'traded_for', 'set_up', 'plant',
  'threw_lead', 'missed_trade', 'first_death', 'alone', 'fired_early', 'untraded', 'team_flash', 'lost_clutch',
];

function notesOf(moments: readonly PlayerMoment[], row: ReportRoundRow | null): Note[] {
  const notes: Note[] = [];
  const add = (kind: NoteKind, tone: Note['tone'], t_ms: number, extra: Pick<Note, 'size' | 'about'> = {}) => {
    if (!notes.some(note => note.kind === kind)) notes.push({ kind, tone, t_ms, ...extra });
  };
  const kills = moments.filter((m): m is Fight => m.kind === 'fight' && m.result === 'won');
  const total = row?.kills ?? kills.length;
  if (total >= 2 && kills.length) add('multikill', 'good', kills[0].t_ms, { size: total });
  for (const m of moments) {
    if (m.kind === 'clutch') m.won ? add('clutch', 'good', m.t_ms, { size: m.enemies }) : add('lost_clutch', 'bad', m.t_ms, { size: m.enemies });
    else if (m.kind === 'plant' || m.kind === 'defuse') add(m.kind, 'good', m.t_ms);
    else if (m.kind === 'trade' && !m.tried) add('missed_trade', 'bad', m.t_ms, { about: m.teammateId });
    else if (m.kind === 'use') {
      if (m.setUps) add('set_up', 'good', m.t_ms, { size: m.setUps });
      if (m.tone === 'bad') add('team_flash', 'bad', m.t_ms);
    } else if (m.kind === 'fight' && m.result === 'won') {
      if (m.event?.first) add('first_kill', 'good', m.t_ms, { about: m.opponentId });
      if (m.avenged) add('traded_for', 'good', m.t_ms, { about: m.avenged });
    } else if (m.kind === 'fight' && m.result === 'lost') {
      if (m.tags.includes('threw_lead')) add('threw_lead', 'bad', m.t_ms);
      if (m.tags.includes('first')) add('first_death', 'bad', m.t_ms);
      if (m.tags.includes('isolated')) add('alone', 'bad', m.t_ms);
      if (m.tags.includes('untraded')) add('untraded', 'bad', m.t_ms);
      if (m.firedEarly) add('fired_early', 'bad', m.t_ms);
    }
  }
  return notes.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** How many rounds each note came up in, most common first. */
export function patterns(rounds: readonly PlayerRound[]): { kind: NoteKind; tone: Note['tone']; rounds: number[] }[] {
  const found = new Map<NoteKind, { kind: NoteKind; tone: Note['tone']; rounds: number[] }>();
  for (const { round, notes } of rounds) {
    for (const { kind, tone } of notes) {
      const entry = found.get(kind) ?? { kind, tone, rounds: [] };
      entry.rounds.push(round);
      found.set(kind, entry);
    }
  }
  return [...found.values()].sort((a, b) => b.rounds.length - a.rounds.length || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** The fight behind a duel in this round. */
export function fightOf(round: PlayerRound, duelId: string | null): Fight | null {
  return round.moments.find((m): m is Fight => m.kind === 'fight' && m.duel !== null && m.duel.duel_id === duelId) ?? null;
}
