/**
 * Context packs: the minimal RELEVANT context each AI task needs (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md).
 *
 * Minimization removes identity, not meaning. A pack keeps what reasoning needs (who attends, what this family agreed,
 * how they prepared before, who usually does what, who is busy when, what they told us) and drops what it doesn't:
 * names (tokens instead), ages (what a child can own instead), descriptions, notes, places, contact details, dates
 * (days from today instead), household ids.
 *
 * One token space per household world, so every task and the meeting agenda refer to the same things the same way:
 *   M members (adults first) · E event occurrences · S recurring series · A agreements · D decisions · R requests ·
 *   P other people named in titles · and per pack F facts, H history rows, C candidates, O observation rows, X reports.
 * The token map stays on our side (back) to turn answers into names for display. It is never sent.
 *
 * Relevance: each pack selects by subject (this event, its series, its kind, its attendees, that weekday) and caps
 * every list, so packs stay small (measured in tests/intel-context.test.ts) without starving the reasoning.
 */
import { addDays, daysBetween, occurrences } from '../calendar/recurrence';
import { agreedParts, eventsFor, linkOf, mondayOf, type Part } from '../v16/model';
import { classify } from '../v18/playbooks';
import { cueTime } from '../v19/engine';
import { ahead } from '../v21/today';
import type { Intel } from '../v21/model';
import { personKey } from './pseudonyms';
import { facts, sharedBusy, type Fact, type World } from './world';

export interface Ref { token: string; kind: 'member' | 'event' | 'series' | 'agreement' | 'decision' | 'request' | 'person' | 'fact' | 'history' | 'candidate' | 'observation' | 'report'; ref: string; label: string; date?: string }
export interface Pack<T = Record<string, unknown>> { input: T; refs: Record<string, Ref> }

const DOW = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** Adults' busy time from their own (private) calendars: when, never what. Only the household's busy links. */
export function busyAhead(w: World, days: number) {
  const links = new Set(w.busyLinks ?? []);
  // Only adults who consented to share their availability with the family (both of their own consents).
  return occurrences(eventsFor(w.state, mondayOf(w.today)).filter((e) => links.has(linkOf(e)) && sharedBusy(w, e.member_ids[0])), w.today, addDays(w.today, days));
}

/** Stable tokens for one household world (the same in every pack built from it). */
export class TokenSpace {
  readonly refs = new Map<string, Ref>();
  private byRef = new Map<string, string>();
  private n = new Map<string, number>();
  constructor(readonly w: World, horizonDays = 21) {
    const people = w.household.members.filter((m) => !m.archived);
    for (const m of [...people.filter((x) => x.kind === 'adult'), ...people.filter((x) => x.kind !== 'adult')]) this.tok('M', 'member', m.id, m.firstName);
    for (const o of ahead(w.state, w.today, horizonDays)) {
      const link = linkOf(o.event);
      if (o.event.recurrence) this.tok('S', 'series', link, o.event.title);
      this.tok('E', 'event', `${link}@${o.date}`, o.event.title, o.date);
    }
    for (const o of busyAhead(w, horizonDays)) this.tok('E', 'event', `${linkOf(o.event)}@${o.date}`, 'Busy', o.date);
    for (const p of agreedParts(w.state)) this.tok('A', 'agreement', p.id, p.title);
    for (const d of Object.values((w.state.intel as Intel)?.decisions ?? {})) this.tok('D', 'decision', d.id, d.text);
    for (const r of Object.values((w.state.intel as Intel)?.requests ?? {})) this.tok('R', 'request', r.id, r.title);
  }
  tok(prefix: string, kind: Ref['kind'], ref: string, label: string, date?: string): string {
    const k = `${kind}:${ref}`;
    const have = this.byRef.get(k);
    if (have) return have;
    const n = (this.n.get(prefix) ?? 0) + 1;
    this.n.set(prefix, n);
    const token = `${prefix}${n}`;
    this.refs.set(token, { token, kind, ref, label, ...(date ? { date } : {}) });
    this.byRef.set(k, token);
    return token;
  }
  of(kind: Ref['kind'], ref: string): string | null { return this.byRef.get(`${kind}:${ref}`) ?? null; }
  member(id: string | null | undefined): string { return (id && this.of('member', id)) || ''; }
  /** A title with people replaced by tokens: household members by M, anyone else named possessively by P. */
  title(t: string): string {
    let out = t;
    for (const [token, r] of this.refs) if (r.kind === 'member') out = out.replace(new RegExp(`\\b${r.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\b|’|')`, 'g'), token);
    const pk = personKey(out);
    if (pk && !/^[MP][0-9]+$/i.test(pk)) {
      const name = out.match(/^\s*([^'’]+)['’]/)?.[1]?.trim();
      if (name) out = out.replace(name, this.tok('P', 'person', pk, name));
    }
    return out.slice(0, 80);
  }
  /** Back from tokens to labels (names, titles) for display on the household's own device. Never for a provider. */
  label(text: string): string { return text.replace(/\b[MESADRP][0-9]{1,3}\b/g, (t) => this.refs.get(t)?.label ?? t); }
  /** The tokens' refs for a pack (every token that appears in the input). */
  refsFor(input: unknown, extra: Ref[] = []): Record<string, Ref> {
    const out: Record<string, Ref> = {};
    const s = JSON.stringify(input);
    for (const m of s.matchAll(/\b[MESADRP][0-9]{1,3}\b/g)) { const r = this.refs.get(m[0]); if (r) out[m[0]] = r; }
    for (const r of extra) out[r.token] = r;
    return out;
  }
}

// ---------------------------------------------------------------- shared pieces

function membersPack(ts: TokenSpace) {
  const w = ts.w;
  return [...ts.refs.values()].filter((r) => r.kind === 'member').map((r) => {
    const m = w.household.members.find((x) => x.id === r.ref)!;
    return { id: r.token, role: m.kind === 'adult' ? 'adult' : 'child', can_own: m.kind === 'adult' ? [] : (w.capabilities[m.id] ?? []) };
  });
}

/** Minutes an adult needs on either side of an event: getting there (away days are farther), or a school pickup. */
export const TRAVEL = { away: 45, local: 20, pickup: 15 } as const;
const AWAY_DAY = /away|regional|tournament|trip|meet\b|competition|olympiad|game|match/i;
/** Kinds of event children are taken to and from (by kind, so it generalizes beyond the titles we have seen). */
const TRANSPORT_KINDS = new Set(['sports-game', 'sports-practice', 'tournament', 'party', 'birthday-party', 'performance', 'appointment']);
const PICKUP_ONLY = /dismissal|pick ?up/i;
const mins = (t: string | null | undefined) => { const m = String(t ?? '').match(/^(\d{2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const hhmm = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;

/**
 * Which adults can do the drop-off and the pick-up for one event: computed by code, not left to the model
 * (Phase B: "Sam is unavailable on weekdays" without hours produced a false "who covers practice?").
 *
 * Each window includes the travel buffer (TRAVEL). An adult is busy in a window only when a consented busy time
 * (sharedBusy: their own two consents) overlaps it; "free" means no known conflict. Works for any event that needs an
 * adult, whatever its kind. A school pickup (early dismissal) has only the pick-up window, at its start.
 */
export function availabilityFor(w: World, o: { event: import('../calendar/recurrence').CalendarEvent; date: string }) {
  const start = mins(o.event.start_time), end = mins(o.event.end_time) ?? (start != null ? start + 60 : null);
  if (start == null || end == null) return null;
  const pickupOnly = PICKUP_ONLY.test(o.event.title);
  const buffer = pickupOnly ? TRAVEL.pickup : AWAY_DAY.test(o.event.title) ? TRAVEL.away : TRAVEL.local;
  const links = new Set(w.busyLinks ?? []);
  const busy = occurrences(eventsFor(w.state, mondayOf(o.date)).filter((e) => links.has(linkOf(e)) && sharedBusy(w, e.member_ids[0])), o.date, o.date)
    .map((x) => ({ who: x.event.member_ids[0], from: mins(x.event.start_time) ?? 0, to: mins(x.event.end_time) ?? 24 * 60 }));
  const adults = w.household.members.filter((m) => m.kind === 'adult' && !m.archived).map((m) => m.id);
  const window = (from: number, to: number) => {
    const taken = adults.filter((a) => busy.some((b) => b.who === a && b.from < to && from < b.to));
    return { from_time: hhmm(Math.max(0, from)), to_time: hhmm(Math.min(24 * 60 - 1, to)), free: adults.filter((a) => !taken.includes(a)), busy: taken };
  };
  return { buffer, drop_off: pickupOnly ? null : window(start - buffer, start), pick_up: pickupOnly ? window(start - buffer, start + 15) : window(end, end + buffer) };
}

function eventRow(ts: TokenSpace, o: { event: import('../calendar/recurrence').CalendarEvent; date: string }) {
  const link = linkOf(o.event);
  // Children going somewhere (or let out early) need an adult to get them there or back.
  const adultsNeeded = o.event.member_ids.length > 0 && o.event.member_ids.every((m) => ts.w.household.members.find((x) => x.id === m)?.kind !== 'adult')
    && (TRANSPORT_KINDS.has(classify(o.event.title).kind) || /dismissal|game|tournament|away|trip|olympiad|regional|meet\b|party|practice/i.test(o.event.title));
  const av = adultsNeeded ? availabilityFor(ts.w, o) : null;
  const tok = (x: { from_time: string; to_time: string; free: string[]; busy: string[] } | null) => x && { from_time: x.from_time, to_time: x.to_time, free: x.free.map((m) => ts.member(m)).filter(Boolean), busy: x.busy.map((m) => ts.member(m)).filter(Boolean) };
  return {
    id: ts.of('event', `${link}@${o.date}`)!, title: ts.title(o.event.title), day: daysBetween(ts.w.today, o.date), weekday: DOW(o.date), time: o.event.start_time ?? null, end: o.event.end_time ?? null,
    attendees: o.event.member_ids.map((m) => ts.member(m)).filter(Boolean), series: o.event.recurrence ? ts.of('series', link) : null,
    adults_needed: adultsNeeded,
    // Computed availability with travel buffers ("free" = no known conflict). The model reasons about coordination, not overlaps.
    ...(av ? { buffer_minutes: av.buffer, ...(av.drop_off ? { drop_off: tok(av.drop_off) } : {}), pick_up: tok(av.pick_up) } : {}),
  };
}

function aboutToken(ts: TokenSpace, about: string): string {
  if (about.startsWith('kind:') || about.startsWith('weekday:') || about === 'household') return about;
  if (about.startsWith('date:')) return `day:${daysBetween(ts.w.today, about.slice(5))}`;
  if (about.startsWith('member:')) return ts.member(about.slice(7)) || about;
  if (about.startsWith('title:')) {
    const e = ts.w.state.extraEvents.find((x) => x.title.toLowerCase() === about.slice(6));
    return (e && (ts.of('series', linkOf(e)) ?? [...ts.refs.values()].find((r) => r.kind === 'event' && r.ref.startsWith(`${linkOf(e)}@`))?.token)) || `title:${ts.title(about.slice(6))}`;
  }
  const ev = [...ts.refs.values()].find((r) => r.kind === 'event' && r.ref.startsWith(`${about}@`))?.token;
  return ts.of('series', about) ?? ts.of('agreement', about) ?? ts.of('decision', about) ?? ev ?? `kind:${classify(ts.w.state.extraEvents.find((e) => linkOf(e) === about)?.title ?? ts.w.history.find((h) => h.event === about)?.title ?? '').kind}`;
}

function factRows(ts: TokenSpace, fs: Fact[], cap: number) {
  return fs.slice(0, cap).map((f, i) => ({ id: `F${i + 1}`, fact: f.fact, about: aboutToken(ts, f.about), need: f.need ?? '', member: ts.member(f.member), strength: f.strength, times: f.times, source: f.source }));
}

/** History aggregated per (series or kind, need, who): counts, not a log. */
function historyRows(ts: TokenSpace, keep: (h: World['history'][number]) => boolean, cap: number) {
  const g = new Map<string, { about: string; need: string; by: string; on_time: number; late: number; missed: number; last: number }>();
  for (const h of ts.w.history.filter((x) => x.eventDate < ts.w.today && keep(x))) {
    const about = ts.of('series', h.event) ?? `kind:${classify(h.title).kind}`;
    const k = `${about}|${h.need}|${h.by ?? ''}`;
    const r = g.get(k) ?? { about, need: h.need, by: ts.member(h.by), on_time: 0, late: 0, missed: 0, last: -999 };
    if (h.outcome === 'missed') r.missed++; else if (h.outcome === 'late') r.late++; else r.on_time++;
    r.last = Math.max(r.last, -daysBetween(h.eventDate, ts.w.today));
    g.set(k, r);
  }
  return [...g.values()].sort((a, b) => b.last - a.last).slice(0, cap).map((r, i) => ({ id: `H${i + 1}`, ...r }));
}

function agreementRow(ts: TokenSpace, p: Part, date?: string) {
  const link = p.eventLink;
  const covers = link ? { event: ts.of('series', link) ?? (date ? ts.of('event', `${link}@${date}`) : null) ?? '', need: p.need ?? '' } : null;
  return { id: ts.of('agreement', p.id)!, title: ts.title(p.title), owner: ts.member(p.ownerId) || (p.ownerId === 'together' ? 'together' : ''), covers, rhythm: p.eventLink ? 'event' : p.onDate ? 'one-time' : p.weekday != null ? 'weekly' : 'routine', ...(p.weekday != null ? { weekday: p.weekday } : {}) };
}

// ---------------------------------------------------------------- 2. contextual interpretation (one event)

export function interpretPack(ts: TokenSpace, link: string, date: string): Pack {
  const w = ts.w;
  const o = ahead(w.state, w.today, 21).find((x) => linkOf(x.event) === link && x.date === date);
  if (!o) throw new Error(`no occurrence ${link}@${date}`);
  const kind = classify(o.event.title).kind;
  const attendees = new Set(o.event.member_ids);
  // A first-time event keeps the family's analogous history (and who usually does what there) as it approaches.
  const firstTime = !o.event.recurrence && !w.history.some((h) => h.title.toLowerCase() === o.event.title.toLowerCase());
  const analog = new Set(firstTime ? analogousSeries(w, o.event.title, kind).map((x) => x.hs[0].event) : []);
  // "other" is no kind (it means unknown): an unfamiliar event borrows from its analogies, not from other unknowns.
  const byKind = !(analog.size && kind === 'other');
  const fs = facts(w).filter((f) => f.about === link || (byKind && f.about === `kind:${kind}`) || (f.fact === 'child-can-own' && f.member && attendees.has(f.member))
    || ((f.fact === 'prefers-option' || f.fact === 'usually-not-needed' || f.fact === 'decided-each-time') && (f.about === link || f.about === `title:${o.event.title.toLowerCase()}`))
    || ((f.fact === 'usually-owner' || f.fact === 'done-early' || f.fact === 'forgot-before') && (analog.has(f.about) || w.history.some((h) => h.event === f.about && h.title.toLowerCase() === o.event.title.toLowerCase()))));
  const parts = agreedParts(w.state).filter((p) => p.eventLink === link || (p.ownerId && attendees.has(p.ownerId) && p.weekday === DOW(date))).slice(0, 6);
  const decisions = Object.values((w.state.intel as Intel)?.decisions ?? {}).filter((d) => d.eventLink === link || d.titleKey === o.event.title.toLowerCase()).slice(0, 3);
  const seen = w.history.some((h) => h.event === link && h.eventDate < w.today);
  const input = {
    as_of: 0, members: membersPack(ts),
    event: { ...eventRow(ts, o), kind_hint: kind, first_time: !seen && !o.event.recurrence },
    agreements: parts.map((p) => agreementRow(ts, p, date)),
    decisions: decisions.map((d) => ({ id: ts.of('decision', d.id)!, kind: d.kind, about: ts.of('series', link) ?? ts.of('event', `${link}@${date}`)!, need: d.need ?? '', choice: d.choice ?? '', owner: ts.member(d.ownerId ?? null) })),
    facts: factRows(ts, fs, 12),
    history: historyRows(ts, (h) => h.event === link || analog.has(h.event) || (!analog.size && classify(h.title).kind === kind), 8),
  };
  return { input, refs: ts.refsFor(input) };
}

// ---------------------------------------------------------------- 3. cross-event (the coming days)

export function crossPack(ts: TokenSpace, days = 7): Pack {
  const w = ts.w;
  const occ = ahead(w.state, w.today, days).filter((o) => !/^family meeting$/i.test(o.event.title) && !(w.busyLinks ?? []).includes(linkOf(o.event)));
  const busy = busyAhead(w, days);
  const events = occ.slice(0, 25).map((o) => eventRow(ts, o));
  const parts = agreedParts(w.state);
  const agreements: Record<string, unknown>[] = [];
  for (let d = 0; d <= days; d++) {
    const date = addDays(w.today, d);
    for (const p of parts) {
      const due = p.onDate ? p.onDate === date : p.weekday != null ? p.weekday === DOW(date) : false;
      const time = cueTime(p.cue);
      if (due && time) agreements.push({ ...agreementRow(ts, p), day: d, time });
    }
    for (const p of parts.filter((x) => x.eventLink)) {
      const o = occ.find((x) => linkOf(x.event) === p.eventLink && addDays(x.date, p.offsetDays ?? 0) === date);
      if (o) agreements.push({ ...agreementRow(ts, p, o.date), day: d, time: cueTime(p.cue) ?? o.event.start_time ?? null });
    }
  }
  const input = {
    as_of: 0, members: membersPack(ts), events,
    agreements: agreements.slice(0, 20),
    busy: busy.map((o) => ({ id: ts.of('event', `${linkOf(o.event)}@${o.date}`)!, member: ts.member(o.event.member_ids[0]), day: daysBetween(w.today, o.date), from_time: o.event.start_time, to_time: o.event.end_time })).slice(0, 14),
    facts: factRows(ts, facts(w).filter((f) => f.fact === 'often-late' || f.fact === 'forgot-before'), 10),
  };
  return { input, refs: ts.refsFor(input) };
}

/**
 * Earlier series of this family that are like a first-time event (by kind, shared words, or the same broad cluster, e.g.
 * an away day), best first, one per series. Used by proactive preparation AND, once the event is within the week, by
 * interpretation, so the analogies stay with the event for its whole preparation lifecycle.
 */
export function analogousSeries(w: World, title: string, kind: string): { hs: World['history'] }[] {
  const o = { event: { title } };
  const words = new Set(o.event.title.toLowerCase().split(/\W+/).filter((x) => x.length > 3));
  // Broad families of events that call for similar preparation. 'other' is no family: it means "unknown".
  const AWAY = /away|regional|tournament|trip|meet\b|competition|olympiad|game|match/i;
  const cluster = (title: string, k: string) => (AWAY.test(title) || ['sports-game', 'tournament', 'field-trip'].includes(k) ? 'away' : k === 'performance' ? 'show' : k === 'school-event' ? 'school' : null);
  const mine = cluster(o.event.title, kind);
  // Analogies: earlier events of this family, by kind, shared words, or the same broad cluster (an away day).
  // One analogy per earlier series (five away games are one analogy with counts, not five).
  const past = new Map<string, World['history']>();
  for (const h of w.history.filter((x) => x.eventDate < w.today)) (past.get(h.event) ?? past.set(h.event, []).get(h.event)!).push(h);
  const scored = [...past.values()].map((hs) => {
    const k = classify(hs[0].title).kind;
    const shared = hs[0].title.toLowerCase().split(/\W+/).filter((x) => words.has(x)).length;
    const c = cluster(hs[0].title, k);
    return { hs, score: (k === kind && kind !== 'other' ? 2 : 0) + shared + (mine && c === mine ? 2 : 0) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.hs[0].eventDate.localeCompare(a.hs[0].eventDate)).slice(0, 6);
  return scored;
}

// ---------------------------------------------------------------- 4. proactive preparation (a first-time event)

export function prepPack(ts: TokenSpace, link: string, date: string): Pack {
  const w = ts.w;
  const o = ahead(w.state, w.today, 21).find((x) => linkOf(x.event) === link && x.date === date)!;
  const kind = classify(o.event.title).kind;
  const scored = analogousSeries(w, o.event.title, kind);
  const analogies = scored.map(({ hs }, i) => {
    const byNeed = new Map<string, World['history']>();
    for (const h of hs) (byNeed.get(h.need) ?? byNeed.set(h.need, []).get(h.need)!).push(h);
    const dates = new Set(hs.map((h) => h.eventDate));
    return {
      id: `H${i + 1}`, title: ts.title(hs[0].title), kind: classify(hs[0].title).kind, times: dates.size,
      needs_done: [...byNeed].map(([need, xs]) => {
        const counts = new Map<string, number>(); for (const x of xs) if (x.by && x.outcome !== 'missed') counts.set(x.by, (counts.get(x.by) ?? 0) + 1);
        return { need, by: ts.member([...counts].sort((p, q) => q[1] - p[1])[0]?.[0]), on_time: xs.filter((x) => x.outcome === 'on-time' || x.outcome === 'early').length, late: xs.filter((x) => x.outcome === 'late').length, missed: xs.filter((x) => x.outcome === 'missed').length };
      }),
      lead_days: Math.max(0, ...hs.filter((h) => h.doneDate).map((h) => daysBetween(h.doneDate!, h.eventDate))),
      last: -Math.min(...[...dates].map((x) => daysBetween(x, w.today))),
    };
  });
  const attendees = new Set(o.event.member_ids);
  const input = {
    as_of: 0, members: membersPack(ts),
    event: { ...eventRow(ts, o), kind_hint: kind, first_time: true },
    analogies,
    facts: factRows(ts, facts(w).filter((f) => f.fact !== 'adult-unavailable' && ((f.member && attendees.has(f.member)) || f.fact === 'forgot-before'
      || (f.fact === 'usually-owner' && scored.some(({ hs }) => f.about === hs[0].event || f.about === `kind:${classify(hs[0].title).kind}`)))), 12),
    agreements: agreedParts(w.state).filter((p) => p.ownerId && attendees.has(p.ownerId)).slice(0, 4).map((p) => agreementRow(ts, p)),
  };
  return { input, refs: ts.refsFor(input) };
}

// ---------------------------------------------------------------- 5. collaboration

export function collabPack(ts: TokenSpace): Pack {
  const w = ts.w;
  const intel = w.state.intel as Intel;
  const requests = Object.values(intel?.requests ?? {}).filter((r) => r.status === 'asked' || r.status === 'declined').slice(0, 8).map((r) => ({
    id: ts.of('request', r.id)!, from: ts.member(r.from), to: ts.member(r.to), about: r.subject.kind === 'event' ? (ts.of('event', `${r.subject.link}@${r.subject.date}`) ?? ts.of('series', r.subject.link) ?? '') : '',
    status: r.status, day: r.date ? daysBetween(w.today, r.date) : null, age_days: daysBetween(r.askedOn, w.today),
  }));
  const decisions = Object.values(intel?.decisions ?? {}).filter((d) => d.kind === 'each-time').map((d) => {
    const hist = w.history.filter((h) => h.event === d.eventLink && h.need === d.need && h.eventDate < w.today);
    return { id: ts.of('decision', d.id)!, kind: d.kind, about: (d.eventLink && ts.of('series', d.eventLink)) || '', need: d.need ?? '', late_count: hist.filter((h) => h.outcome === 'late' || h.outcome === 'missed').length,
      times: hist.length, last_owner: ts.member([...hist].sort((a, b) => b.eventDate.localeCompare(a.eventDate))[0]?.by) };
  });
  const fs = facts(w).filter((f) => f.fact === 'carries-most' || f.fact === 'owner-differs');
  const input = { as_of: 0, members: membersPack(ts).filter((m) => m.role === 'adult'), requests, decisions, facts: factRows(ts, fs, 8),
    events: ahead(w.state, w.today, 7).filter((o) => o.event.member_ids.some((m) => w.household.members.find((x) => x.id === m)?.kind !== 'adult')).slice(0, 10).map((o) => eventRow(ts, o)) };
  // Children attend events but aren't parties to adult coordination: keep them as attendees only.
  const kids = membersPack(ts).filter((m) => m.role === 'child');
  input.members.push(...kids);
  return { input, refs: ts.refsFor(input) };
}

// ---------------------------------------------------------------- 6. meeting preparation

export interface Candidate { id: string; task: string; about: string[]; summary: string; evidence: string[]; urgency?: number; importance?: number; confidence?: number; days_until?: number }

export function meetingPack(ts: TokenSpace, candidates: Candidate[]): Pack {
  const w = ts.w;
  const next = ahead(w.state, w.today, 8).find((o) => /^family meeting$/i.test(o.event.title));
  const input = {
    as_of: 0, meeting_day: next ? daysBetween(w.today, next.date) : 7, members: membersPack(ts),
    week: ahead(w.state, w.today, 8).filter((o) => !/^family meeting$/i.test(o.event.title) && !(w.busyLinks ?? []).includes(linkOf(o.event))).slice(0, 20).map((o) => eventRow(ts, o)),
    candidates: candidates.slice(0, 15).map((c) => ({ id: c.id, task: c.task, about: c.about, summary: c.summary, evidence: c.evidence })),
    // The time budget in minutes, explicitly (Phase A: "full" alone left the model to guess the limit).
    preference: { length: w.meetingLength ?? 'full', minutes: w.meetingLength === 'short' ? 10 : 15 },
    // Everything the candidates refer to that isn't listed above (a request, a later event), by id and title only.
    items: [] as { id: string; kind: string; title: string }[],
  };
  const listed = new Set([...input.members.map((m) => m.id), ...input.week.map((e) => e.id)]);
  for (const t of new Set(candidates.slice(0, 15).flatMap((c) => [...c.about, ...c.evidence]))) {
    const r = ts.refs.get(t);
    if (!r || listed.has(t)) continue;
    // An event is named with who it's for ("Work (M1)"), so "why" can say whose work it is.
    const ev = r.kind === 'event' ? w.state.extraEvents.find((e) => r.ref.startsWith(`${linkOf(e)}@`)) : null;
    const who = ev?.member_ids.map((m) => ts.member(m)).filter(Boolean).join(', ');
    input.items.push({ id: t, kind: r.kind, title: `${ts.title(r.label)}${who ? ` (${who})` : ''}${r.date ? ` · day ${daysBetween(w.today, r.date)}` : ''}` });
    listed.add(t);
  }
  return { input, refs: ts.refsFor(input) };
}

// ---------------------------------------------------------------- 7. pattern discovery

export function patternPack(ts: TokenSpace): Pack {
  const rows = ts.w.observations.slice(0, 40).map((r, i) => {
    const about = ts.of('agreement', r.about) ?? ts.of('series', r.about) ?? ts.member(r.about) ?? '';
    return { id: `O${i + 1}`, what: r.what, about, title: ts.title(r.label), weeks: r.weeks };
  });
  const input = { window_weeks: Math.max(0, ...ts.w.observations.map((r) => r.weeks.length)), rows };
  return { input, refs: ts.refsFor(input, rows.map((r, i) => ({ token: r.id, kind: 'observation' as const, ref: ts.w.observations[i].key, label: ts.w.observations[i].label }))) };
}

// ---------------------------------------------------------------- 8. prioritization

export function prioritizePack(ts: TokenSpace, viewer: string, candidates: (Candidate & { feedback?: string; for_viewer?: boolean; shown_days?: number })[]): Pack {
  const input = {
    as_of: 0, viewer: ts.member(viewer), assistance: ts.w.assistance ?? 'standard',
    budget: { today: ts.w.assistance === 'fewer' ? 1 : ts.w.assistance === 'more' ? 4 : 3, meeting: 5 },
    candidates: candidates.slice(0, 20).map((c) => ({ id: c.id, task: c.task, about: c.about, summary: c.summary, urgency: c.urgency ?? 0.5, importance: c.importance ?? 0.5, confidence: c.confidence ?? 0.7,
      days_until: c.days_until ?? 1, shown_days: c.shown_days ?? 0, feedback: c.feedback ?? '', for_viewer: c.for_viewer ?? true })),
  };
  return { input, refs: ts.refsFor(input) };
}

/** The week's occurrences the engine considers (for building per-event packs). */
export function upcomingEvents(w: World, days = 7) {
  return ahead(w.state, w.today, days).filter((o) => !/^family meeting$/i.test(o.event.title) && !(w.busyLinks ?? []).includes(linkOf(o.event))).map((o) => ({ link: linkOf(o.event), date: o.date, title: o.event.title, recurring: !!o.event.recurrence }));
}

