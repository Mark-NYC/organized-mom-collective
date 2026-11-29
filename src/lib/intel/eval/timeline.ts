/**
 * Scoring v2: anticipation, timing and delivery over SIMULATED TIME (owner decision 2026-11-29;
 * docs/intelligence/PHASE_B2_REVIEW.md → Scoring v2).
 *
 * Phase B graded one Monday snapshot, so a recommendation correctly held for later in the week scored as "missing".
 * v2 runs the engine on the same household at later simulated days (checkpoints) and asks three separate questions of
 * every MUST:
 *
 *   anticipation   did the engine recognize it (validated, whether surfaced or held) at some checkpoint before it was due?
 *   delivery       did it actually reach people (Today, tomorrow, or the Family Meeting) before it was due?
 *   timing         did that delivery land inside the preparation window (not too early, not too late)?
 *
 * Points per must: 1 for a timely delivery; 0.5 for anticipation without one (held, never surfaced in its window, or
 * surfaced only too early); 0 otherwise. MUST-NOTs fail when a matching item reaches people at ANY checkpoint (held
 * items reach no one). Restraint: the Today budget holds at EVERY checkpoint; Today items shown before their window
 * opens are counted as early interventions.
 *
 * The locked Phase B results (evals/intel/results/B-v1-locked.json) used grade() in grade.ts; it stays unchanged.
 */
import { addDays, daysBetween, occurrences } from '../../calendar/recurrence';
import { eventsFor, linkOf, mondayOf } from '../../v16/model';
import type { World } from '../world';
import type { Expectation, Rec, Rubric } from './worlds';

/** The same household on a later day: nothing about the family changes, only "today" (and the last meeting). */
export function atDay(w: World, n: number): World {
  if (!n) return w;
  const today = addDays(w.today, n);
  const meetings = occurrences(eventsFor(w.state, mondayOf(today)).filter((e) => /^family meeting$/i.test(e.title)), addDays(today, -7), addDays(today, -1));
  const finishedOn = meetings.length ? meetings[meetings.length - 1].date : w.state.meeting.finishedOn;
  return { ...w, today, monday: mondayOf(today), state: { ...w.state, meeting: { ...w.state.meeting, finishedOn } } };
}

/** Days (from the world's day 0) of the household's Family Meetings within the horizon. */
export function meetingDays(w: World, horizon = 21): number[] {
  return occurrences(eventsFor(w.state, w.monday).filter((e) => /^family meeting$/i.test(e.title)), w.today, addDays(w.today, horizon)).map((o) => daysBetween(w.today, o.date));
}

/** The day (from day 0) of the next occurrence of an event at or after day 0. */
function eventDay(w: World, link: string): number | null {
  const o = occurrences(eventsFor(w.state, w.monday).filter((e) => linkOf(e) === link), w.today, addDays(w.today, 30))[0];
  return o ? daysBetween(w.today, o.date) : null;
}

export interface Window { due: number; from: number }

/** The preparation window of one must, in days from day 0 (see Expectation.due / windowFrom for the rule). */
export function windowOf(w: World, e: Expectation): Window {
  const meets = meetingDays(w);
  const ev = e.match.event ? eventDay(w, e.match.event) : null;
  const due = e.due ?? (ev != null ? Math.max(0, ev - (e.minLead ?? 0)) : meets[0] ?? 7);
  const prepOnly = !!e.match.type && e.match.type.every((t) => t === 'prepare');
  let from = Math.max(0, due - (prepOnly ? 2 : 4));
  const meeting = [...meets].reverse().find((m) => m <= due && m >= due - 7);
  if (meeting != null) from = Math.min(from, meeting);
  return { due, from: e.windowFrom ?? from };
}

/**
 * The checkpoints to simulate: day 0 (what was anticipated, and what reached people too early) and every window's due
 * day (the last moment a held item can still reach people in time). No more than needed: each day is a full engine run.
 */
export function checkpointsFor(w: World, rubric: Rubric): number[] {
  const days = new Set([0]);
  for (const e of rubric.expect.filter((x) => x.kind === 'must')) days.add(windowOf(w, e).due);
  return [...days].filter((x) => x >= 0 && x <= 14).sort((a, b) => a - b);
}

/** What the engine produced at one checkpoint. */
export interface Checkpoint { day: number; delivered: Rec[]; anticipated: Rec[] }

/** The day a delivered rec reaches people: Today now, "tomorrow" the next day, the meeting on its day. */
const deliveredOn = (r: Rec, day: number, meets: number[]) => (r.venue === 'today' ? day : r.venue === 'week' ? day + 1 : meets.find((m) => m >= day) ?? day + 7);

const matches = (r: Rec, m: Expectation['match']) =>
  (!m.type || m.type.includes(r.type)) && (!m.event || r.events.includes(m.event)) && (!m.need || (r.need != null && m.need.includes(r.need))) && (!m.venue || m.venue.includes(r.venue));
const good = (r: Rec, e: Expectation) => (!e.ownerIn || !r.owner || e.ownerIn.includes(r.owner)) && (e.minLead == null || r.lead == null || r.lead >= e.minLead);

export interface TimedResult {
  id: string; kind: Expectation['kind']; desc: string; knowable: boolean; window: Window | null;
  anticipated: boolean; delivered: boolean; timely: boolean; points: number; pass: boolean;
  /** Days on which it reached people (for musts) or on which it wrongly did (for must-nots). */
  days: number[]; why: string;
}
export interface TimedGrade {
  world: string; score: number; knowableScore: number; checkpoints: number[]; results: TimedResult[];
  todayByDay: Record<number, number>; maxToday: number; restraintOk: boolean; early: { day: number; text: string }[];
  speculative: number; dimensions: { anticipation: number; delivery: number; timing: number; mustNots: number };
}

export function gradeTimeline(w: World, rubric: Rubric, cps: Checkpoint[]): TimedGrade {
  const meets = meetingDays(w);
  const results = rubric.expect.map((e): TimedResult => {
    const knowable = !e.needsWeeks || (w.weeksKnown ?? 160) >= e.needsWeeks;
    if (e.kind === 'must-not') {
      const hits = cps.flatMap((c) => c.delivered.filter((r) => matches(r, e.match)).map((r) => ({ day: c.day, r })));
      return { id: e.id, kind: e.kind, desc: e.desc, knowable, window: null, anticipated: false, delivered: hits.length > 0, timely: false, points: hits.length ? 0 : 1, pass: !hits.length,
        days: [...new Set(hits.map((h) => h.day))], why: hits.length ? `surfaced on day ${hits.map((h) => `${h.day}: ${h.r.text || h.r.task}`).slice(0, 3).join(' | ')}` : 'never surfaced' };
    }
    const win = windowOf(w, e);
    const before = cps.filter((c) => c.day <= win.due);
    const anticipated = before.some((c) => c.anticipated.some((r) => matches({ ...r, venue: r.venue }, { ...e.match, venue: undefined }) && good(r, e)));
    const deliveries = before.flatMap((c) => c.delivered.filter((r) => matches(r, e.match) && good(r, e)).map((r) => ({ on: deliveredOn(r, c.day, meets), r })));
    const inTime = deliveries.filter((x) => x.on >= win.from && x.on <= win.due);
    const delivered = deliveries.some((x) => x.on <= win.due);
    const timely = inTime.length > 0;
    const points = timely ? 1 : anticipated || delivered ? 0.5 : 0;
    const why = timely ? `on time (day ${inTime[0].on}, window ${win.from}–${win.due}: ${inTime[0].r.text || inTime[0].r.task})`
      : delivered ? `reached people only outside its window ${win.from}–${win.due} (day ${deliveries.map((x) => x.on).join(', ')})`
      : anticipated ? `anticipated but held: never reached people by day ${win.due}` : 'missing';
    return { id: e.id, kind: e.kind, desc: e.desc, knowable, window: win, anticipated: anticipated || delivered, delivered, timely, points, pass: timely, days: [...new Set(deliveries.map((x) => x.on))], why };
  });
  const todayByDay: Record<number, number> = {};
  const early: TimedGrade['early'] = [];
  const windows = results.filter((r) => r.window);
  for (const c of cps) {
    const today = c.delivered.filter((r) => r.venue === 'today' && r.type !== 'heads-up');
    todayByDay[c.day] = today.length;
    // Shown on Today before the window of the expectation it serves opens (or serving none: noise, also counted here).
    for (const r of today) {
      const serves = rubric.expect.filter((e) => e.kind === 'must' && matches(r, e.match));
      if (serves.length && serves.every((e) => c.day < windows.find((x) => x.id === e.id)!.window!.from)) early.push({ day: c.day, text: r.text || r.task });
    }
  }
  const restraintOk = Object.values(todayByDay).every((n) => n <= rubric.maxToday);
  const speculative = cps.reduce((a, c) => a + c.anticipated.filter((r) => r.speculative).length, 0);
  const pts = (rs: TimedResult[]) => (rs.reduce((a, r) => a + r.points, 0) + (restraintOk ? 1 : 0)) / (rs.length + 1);
  const musts = results.filter((r) => r.kind === 'must'), nots = results.filter((r) => r.kind === 'must-not');
  const frac = (xs: TimedResult[], f: (r: TimedResult) => boolean) => (xs.length ? round(xs.filter(f).length / xs.length) : 1);
  return {
    world: w.id, score: round(pts(results)), knowableScore: round(pts(results.filter((r) => r.knowable))), checkpoints: cps.map((c) => c.day), results, todayByDay, maxToday: rubric.maxToday, restraintOk, early, speculative,
    dimensions: { anticipation: frac(musts, (r) => r.anticipated), delivery: frac(musts, (r) => r.delivered), timing: frac(musts, (r) => r.timely), mustNots: frac(nots, (r) => r.pass) },
  };
}

/** Twins and changes under v2: each 'x/y' pair holds when x passes in A and y passes in B (timely, or never surfaced). */
export function contrastTimed(a: TimedGrade, b: TimedGrade, pairs: string[]): { pair: string; pass: boolean }[] {
  return pairs.map((p) => { const [x, y] = p.split('/'); return { pair: p, pass: !!a.results.find((r) => r.id === x)?.pass && !!b.results.find((r) => r.id === y)?.pass }; });
}

const round = (x: number) => Math.round(x * 100) / 100;
