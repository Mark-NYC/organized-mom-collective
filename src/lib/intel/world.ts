/**
 * A household as the intelligence engine knows it (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md → The household world).
 *
 * The SAME V21 state the real Today and Family Meeting render (`state`: events, agreements, decisions, requests,
 * meeting), plus what the engine has accumulated about how this family operates: preparation history, what each child
 * can own (from the family's development decisions), the Stage B memory, feedback and preferences. Production builds
 * it from the household's data; the Lab and the evaluation build synthetic ones (src/lib/intel/eval/worlds.ts).
 *
 * facts() turns accumulated history into short, evidence-counted facts. The more the engine has seen, the more (and
 * the more specific) facts there are: that is how recommendations improve over time without anyone writing rules for
 * this particular family.
 */
import type { Household } from '../club/profile';
import { classify } from '../v18/playbooks';
import type { V16State } from '../v16/model';
import type { MemoryRecord } from './memory';
import { daysBetween } from './cadence';

/** One time the family prepared (or didn't) for something. */
export interface PrepRecord {
  /** The event (series) this was for: its link, so recurring events group together. */
  event: string;
  title: string;
  /** The day of the event, and when the preparation was done (null = missed). */
  eventDate: string;
  doneDate: string | null;
  need: string;
  by: string | null;
  outcome: 'early' | 'on-time' | 'late' | 'missed';
}

/** A week-by-week series for open-ended pattern discovery (1 = it happened that week, oldest first). */
export interface ObservationRow { key: string; what: 'part-late' | 'part-done' | 'event' | 'request' | 'report' | 'missed'; about: string; label: string; weeks: number[] }

export interface World {
  id: string;
  label: string;
  household: Household;
  state: V16State;
  today: string;
  monday: string;
  history: PrepRecord[];
  /** member id → needs the family has decided this child can own (Model–Assist–Watch–Launch decisions). */
  capabilities: Record<string, string[]>;
  memory: MemoryRecord[];
  observations: ObservationRow[];
  /** Adults' own calendar events that make them unavailable (work, shifts): event links. */
  busyLinks?: string[];
  /**
   * Each adult's own choices (individual consent): whether the engine may learn from their personal calendars, and
   * whether their busy/free time may be used for the FAMILY's coordination. Busy time from someone's personal calendar
   * enters household reasoning only with both; what's learned only for them stays visible only to them.
   */
  consent?: { personalCalendars: string[]; shareAvailability: string[] };
  feedback?: { pattern: string; kind: 'never' | 'not-relevant' | 'later' }[];
  assistance?: 'fewer' | 'standard' | 'more';
  meetingLength?: 'short' | 'full';
  /** How much the engine has seen (weeks), for longitudinal views. */
  weeksKnown?: number;
}

export type FactKind = 'usually-owner' | 'usually-not-needed' | 'often-late' | 'forgot-before' | 'done-early' | 'prefers-option' | 'adult-unavailable' | 'child-can-own' | 'decided-each-time' | 'cadence' | 'carries-most' | 'owner-differs';

export interface Fact {
  key: string;
  fact: FactKind;
  /** What it's about: an event link (series), 'kind:<event kind>', 'weekday:<0-6>' or an agreement id. */
  about: string;
  need?: string;
  member?: string;
  /** 0–1: how strongly the evidence supports it. */
  strength: number;
  /** How many observations it rests on. */
  times: number;
  source: 'confirmed' | 'observed';
}

/** What the accumulated history says, as facts. Deterministic, evidence-counted, recent-first (last 8 per subject). */
export function facts(w: World): Fact[] {
  const out: Fact[] = [];
  const recent = (xs: PrepRecord[]) => [...xs].sort((a, b) => b.eventDate.localeCompare(a.eventDate)).slice(0, 8);
  const groups = new Map<string, PrepRecord[]>();
  for (const h of w.history) if (h.eventDate < w.today) (groups.get(`${h.event}|${h.need}`) ?? groups.set(`${h.event}|${h.need}`, []).get(`${h.event}|${h.need}`)!).push(h);
  // Also by event kind, so a new series of a familiar kind inherits what the family usually does.
  const byKind = new Map<string, PrepRecord[]>();
  for (const h of w.history) if (h.eventDate < w.today) { const k = `kind:${classify(h.title).kind}|${h.need}`; (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(h); }
  for (const [g, all] of [...groups, ...byKind]) {
    const xs = recent(all);
    const [about, need] = g.split('|');
    const done = xs.filter((x) => x.outcome !== 'missed' && x.by);
    const counts = new Map<string, number>();
    for (const x of done) counts.set(x.by!, (counts.get(x.by!) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    // Who does it NOW: frequency and recency together (currentOwner). A family that changed how it operates (Luis has
    // driven since he stopped working Saturdays) is recognized even when the older routine has more occurrences; a
    // habit contradicted by the latest occurrences loses confidence instead of being asserted.
    const now = currentOwner(all);
    if (top && top[1] >= 3 && top[1] / xs.length >= 0.75 && (!now || now.member === top[0])) out.push({ key: `owner|${g}`, fact: 'usually-owner', about, need, member: top[0], strength: round(Math.min(top[1] / xs.length, now?.share ?? 1)), times: xs.length, source: 'observed' });
    else if (now && now.changed && now.share >= CHANGE.minShare && now.run >= CHANGE.minRun) out.push({ key: `owner|${g}`, fact: 'usually-owner', about, need, member: now.member, strength: round(now.share), times: now.run, source: 'observed' });
    const missed = xs.filter((x) => x.outcome === 'missed');
    if (missed.length) out.push({ key: `forgot|${g}`, fact: 'forgot-before', about, need, member: missed[0].by ?? undefined, strength: round(missed.length / xs.length), times: missed.length, source: 'observed' });
    const late = xs.filter((x) => x.outcome === 'late');
    if (late.length >= 2) out.push({ key: `late|${g}`, fact: 'often-late', about, need, strength: round(late.length / xs.length), times: late.length, source: 'observed' });
    const early = xs.filter((x) => x.outcome === 'early');
    if (early.length >= 3 && early.length / xs.length >= 0.6) {
      const lead = Math.round(early.reduce((a, x) => a + daysBetween(x.doneDate!, x.eventDate), 0) / early.length);
      out.push({ key: `early|${g}|${lead}`, fact: 'done-early', about, need, strength: round(early.length / xs.length), times: early.length, source: 'observed' });
    }
  }
  for (const [member, needs] of Object.entries(w.capabilities)) for (const need of needs) out.push({ key: `can|${member}|${need}`, fact: 'child-can-own', about: `member:${member}`, need, member, strength: 1, times: 1, source: 'confirmed' });
  const intel = w.state.intel as { decisions?: Record<string, { kind: string; eventLink?: string; titleKey?: string; choice?: string; need?: string; ownerId?: string | null }> } | undefined;
  for (const d of Object.values(intel?.decisions ?? {})) {
    const about = d.eventLink ?? `title:${d.titleKey ?? ''}`;
    if (d.kind === 'preference') out.push({ key: `pref|${about}`, fact: d.choice === 'nothing' ? 'usually-not-needed' : 'prefers-option', about, need: d.choice, member: d.ownerId ?? undefined, strength: 1, times: 1, source: 'confirmed' });
    else out.push({ key: `each|${about}|${d.need}`, fact: 'decided-each-time', about, need: d.need, strength: 1, times: 1, source: 'confirmed' });
  }
  // Recurring adult commitments (work, shifts) make that adult unavailable on those days.
  // A recurring commitment is a weekday fact; a one-off is only about that date (never generalized). Only for adults
  // who consented to share their availability with the family (sharedBusy).
  for (const e of w.state.extraEvents.filter((x) => (w.busyLinks ?? []).includes(x.id) && sharedBusy(w, x.member_ids[0]))) {
    const abouts = e.recurrence?.by_day?.map((day) => `weekday:${day}`) ?? [`date:${e.starts_on}`];
    for (const about of abouts) for (const m of e.member_ids) out.push({ key: `busy|${m}|${about}`, fact: 'adult-unavailable', about, member: m, strength: 1, times: e.recurrence ? 4 : 1, source: 'observed' });
  }
  for (const m of w.memory) {
    if (m.status !== 'observed' && m.status !== 'confirmed') continue;
    if (m.visible_to) continue; // private (one adult's own) memory never enters household context
    const src = m.status === 'confirmed' ? 'confirmed' : 'observed';
    if (m.subject_key === 'load:adults') out.push({ key: 'load', fact: 'carries-most', about: 'household', member: String(m.content.carries_most), strength: Number(m.content.share ?? m.confidence), times: m.support, source: src });
    else if (m.subject_key.startsWith('owner:') && m.content.differs_from_agreement) out.push({ key: `differs|${m.subject_key}`, fact: 'owner-differs', about: m.subject_key.slice(6), member: String(m.content.observed_owner), strength: Number(m.content.share ?? m.confidence), times: m.support, source: src });
    else if (m.cadence && m.cadence !== 'irregular' && m.content.anchor != null) out.push({ key: `cad|${m.subject_key}`, fact: 'cadence', about: m.subject_key.split(':').pop()!, need: `${m.cadence}:${m.content.anchor}`, strength: m.confidence, times: m.support, source: src });
  }
  return out;
}

const round = (x: number) => Math.round(x * 100) / 100;

/**
 * How a changed routine is recognized (owner decision 2026-11-29: weigh recency, frequency, contradictions and
 * confidence; no fixed occurrence count). Each past occurrence counts with a weight that halves every `halfLife`
 * occurrences back, so recent behavior dominates without erasing a long history. A new owner is "the usual" only when
 * their recent run carries most of that weight (minShare) and is more than a one-off (minRun ≥ 2). Agreements always
 * win over habits (they cover the need outright).
 */
export const CHANGE = { halfLife: 3, minShare: 0.65, minRun: 2 } as const;
export function currentOwner(records: PrepRecord[]): { member: string; share: number; run: number; changed: boolean } | null {
  const done = [...records].filter((x) => x.by && x.outcome !== 'missed').sort((a, b) => b.eventDate.localeCompare(a.eventDate));
  if (!done.length) return null;
  const weight = new Map<string, number>(), plain = new Map<string, number>();
  let total = 0;
  done.forEach((x, i) => { const wt = 0.5 ** (i / CHANGE.halfLife); weight.set(x.by!, (weight.get(x.by!) ?? 0) + wt); plain.set(x.by!, (plain.get(x.by!) ?? 0) + 1); total += wt; });
  const member = done[0].by!;
  let run = 0; while (run < done.length && done[run].by === member) run++;
  const mostOften = [...plain].sort((a, b) => b[1] - a[1])[0][0];
  return { member, share: (weight.get(member) ?? 0) / total, run, changed: mostOften !== member };
}

/** May this adult's personal-calendar busy time be used for household coordination? Both of their own consents. */
export const sharedBusy = (w: World, member: string | undefined) =>
  !!member && !!w.consent && w.consent.personalCalendars.includes(member) && w.consent.shareAvailability.includes(member);
