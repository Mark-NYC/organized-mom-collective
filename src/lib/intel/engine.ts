/**
 * The Household Intelligence Engine, end to end for one household (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md).
 *
 *   1. per event this week (and first-time events within three weeks): contextual interpretation / proactive prep
 *   2. cross-event reasoning over the coming week
 *   3. collaboration reasoning between the adults
 *   4. open-ended pattern discovery (each hypothesis re-tested by code; only supported ones are kept)
 *   5. Family Meeting preparation from code-validated candidates (2–4 and the deterministic carry-forward)
 *   6. prioritization and restraint across everything: what reaches Today, the meeting, or nobody
 *
 * `answer` is where answers come from: the inference gateway (live), saved answers (replay: free), or the scripted
 * stand-in (rehearsal, not AI). Every answer is re-validated here (closed vocabularies, grounding, semantic checks), and
 * an invalid or missing answer simply contributes nothing: the deterministic V21 engine keeps working underneath.
 * Pure apart from `answer`; deterministic given the same answers.
 */
import { TASKS, repairOutput, type TaskName } from '../../../supabase/functions/_shared/intel/tasks';
import { TokenSpace, collabPack, crossPack, interpretPack, meetingPack, patternPack, prepPack, prioritizePack, upcomingEvents, type Candidate, type Pack } from './context';
import { addDays, daysBetween } from './cadence';
import { consolidate, needKey } from './consolidate';
import { recsFromAi, recsFromRules, testHypotheses } from './eval/grade';
import type { Rec } from './eval/worlds';
import { ahead } from '../v21/today';
import { linkOf } from '../v16/model';
import type { World } from './world';

export type Answer = (task: TaskName, input: Record<string, unknown>, household: string) => Promise<{ output: unknown; source: 'live' | 'cache' | 'replay' | 'standin' } | null>;

export interface TaskRun { task: TaskName; label: string; pack: Pack; output: unknown; source: string | null; valid: boolean; reason: string | null; recs: Rec[]; dropped?: string[] }
export interface Hypothesis { subject: string; object: string; relation: string; phrase: string; supported: boolean; why: string }
export interface EngineResult { world: string; runs: TaskRun[]; recs: Rec[]; rules: Rec[]; hypotheses: Hypothesis[]; today: Rec[]; meeting: Rec[]; held: Rec[]; shown: Record<string, string> }

/** Days until the next Family Meeting (7 when the household has none scheduled). */
const meetingIn = (w: World) => { const m = ahead(w.state, w.today, 8).find((o) => /^family meeting$/i.test(o.event.title)); return m ? daysBetween(w.today, m.date) : 7; };

/**
 * opts.hypotheses: patterns already discovered this week (pattern discovery runs weekly, on week-long series, so later
 * days of the same week reuse it instead of asking again).
 * opts.shown: what already reached Today, by need (consolidate.ts → needKey) and the day it was shown. Something
 * already shown is not repeated on Today unless it is due today. The result's `shown` carries it forward.
 */
export async function runEngine(w: World, answer: Answer, opts: { prioritize?: boolean; hypotheses?: Hypothesis[]; shown?: Record<string, string> } = {}): Promise<EngineResult> {
  const ts = new TokenSpace(w);
  const runs: TaskRun[] = [];
  const household = `syn-${w.id.replace(/[^a-z0-9-]/g, '-')}`;
  const ask = async (task: TaskName, label: string, pack: Pack) => {
    const a = await answer(task, pack.input as Record<string, unknown>, household);
    // Each recommendation is validated on its own: an invalid one is dropped (and recorded), the rest are kept.
    const fixed = a ? repairOutput(task, a.output, pack.input) : null;
    const reason = !a ? 'no-answer' : fixed ? null : TASKS[task].validOutput(a.output, pack.input);
    const run: TaskRun = { task, label, pack, output: fixed?.output ?? a?.output ?? null, source: a?.source ?? null, valid: !reason, reason, recs: [],
      dropped: (fixed?.dropped ?? []).map((d) => d.reason) };
    if (fixed) run.recs = recsFromAi(w, task, fixed.output as Record<string, unknown>, pack);
    runs.push(run);
    return run;
  };

  // 1. each event this week; first-time events further out (up to three weeks) get proactive preparation. As a
  // first-time event comes within the week it moves to interpretation, which now keeps its analogies (context.ts →
  // analogousSeries): Phase B v2 lost "Sam drove all 5 away games" at exactly that point.
  const firstTimes = ahead(w.state, w.today, 21).filter((o) => !o.event.recurrence && !/^family meeting$/i.test(o.event.title) && !(w.busyLinks ?? []).includes(linkOf(o.event))
    && daysBetween(w.today, o.date) > 7 && !w.history.some((h) => h.title.toLowerCase() === o.event.title.toLowerCase()));
  for (const e of upcomingEvents(w, 7).filter((x) => !x.recurring)) await ask('interpret-event', e.title, interpretPack(ts, e.link, e.date));
  for (const o of firstTimes) await ask('proactive-prep', o.event.title, prepPack(ts, linkOf(o.event), o.date));
  // 2–3
  const cross = await ask('cross-event', 'The coming week', crossPack(ts));
  const collab = await ask('collaboration', 'Coordination', collabPack(ts));
  // 4. pattern discovery: keep only what the data supports
  const hypotheses: Hypothesis[] = [...(opts.hypotheses ?? [])];
  if (!opts.hypotheses && w.observations.length >= 2) {
    const pp = patternPack(ts);
    const run = await ask('pattern-discovery', 'Patterns', pp);
    if (run.valid) {
      const hyps = (run.output as { hypotheses: { subject: string; object: string; relation: string; phrase: string }[] }).hypotheses;
      const rows = (pp.input as { rows: { id: string; weeks: number[] }[] }).rows;
      const tests = testHypotheses(rows, hyps.map((h) => ({ ...h, relation: h.relation as never })));
      hyps.forEach((h, i) => hypotheses.push({ ...h, phrase: h.phrase.replace(/\bO[0-9]+\b/g, (x) => pp.refs[x]?.label ?? x), supported: tests[i].supported, why: tests[i].why }));
    }
  }
  // 5. the meeting: candidates are only what code validated (plus the deterministic carry-forward)
  const rules = recsFromRules(w);
  const candidates: Candidate[] = [];
  const tokenOf = (ev: string) => [...ts.refs.values()].find((r) => (r.kind === 'event' && r.ref.startsWith(`${ev}@`)) || (r.kind === 'series' && r.ref === ev))?.token;
  // Upcoming coordination only: nothing that will already have happened by the meeting; one candidate per need.
  const meetingDate = addDays(w.today, meetingIn(w));
  for (const r of consolidate([...cross.recs, ...collab.recs, ...rules.filter((x) => x.venue === 'meeting')]).filter((x) => !x.date || x.date >= meetingDate)) {
    const about = r.events.map(tokenOf).filter((x): x is string => !!x);
    const ev = r.evidence.filter((x) => /^[MESADR][0-9]+$/.test(x));
    candidates.push({ id: `C${candidates.length + 1}`, task: r.task.startsWith('carry') ? 'carry' : r.task, about: about.length ? about : ev.slice(0, 2), summary: r.type, evidence: ev.length ? ev : about });
  }
  for (const h of hypotheses.filter((x) => x.supported)) candidates.push({ id: `C${candidates.length + 1}`, task: 'pattern-discovery', about: [], summary: 'pattern', evidence: [] });
  const usable = candidates.filter((c) => c.about.length && c.evidence.length);
  if (usable.length) await ask('meeting-prep', 'Family Meeting', meetingPack(ts, usable));

  // Guesses about unfamiliar events never reach anyone as tasks (the family is asked instead, at the meeting).
  // One recommendation per need across all eight tasks, the meeting agenda included (consolidate.ts).
  const ai = consolidate(runs.flatMap((r) => r.recs).filter((r) => !r.guess));
  let recs = [...ai];
  // days_until: when the action is actually due (the event's date minus its lead), computed by code.
  const until = (r: Rec) => (r.due ? Math.max(0, daysBetween(w.today, r.due)) : r.venue === 'today' ? 0 : r.venue === 'meeting' ? meetingIn(w) : 3);
  // Today is for what is due now or tomorrow, or an unresolved handoff in the next two days (owner decision
  // 2026-11-29). Code holds anything placed on Today earlier than that; it surfaces again when its window opens.
  const timely = (r: Rec) => until(r) <= 1 || ((r.type === 'coordinate' || r.type === 'decide') && !!r.date && daysBetween(w.today, r.date) <= 2);
  // Already shown on Today: not again unless it is due today (no repeating the same thing day after day).
  // One identity per recommendation for its whole lifecycle (needKey): what was already shown (Today, tomorrow, or on
  // an upcoming meeting's agenda) is not shown again on Today unless it is due today.
  const prev = (r: Rec) => opts.shown?.[needKey(r)];
  const repeat = (r: Rec) => { const p = prev(r); return !!p && p.slice(0, 10) < w.today && until(r) > 0; };
  let today = recs.filter((r) => r.venue === 'today' && timely(r) && !repeat(r)), meeting = recs.filter((r) => r.venue === 'meeting'), held: Rec[] = recs.filter((r) => r.venue === 'today' && (!timely(r) || repeat(r)));
  recs = recs.filter((r) => !held.includes(r));
  // 6. prioritization and restraint over everything that would reach someone this week
  if (opts.prioritize !== false && ai.length) {
    const pool = ai.filter((r) => r.venue !== 'meeting' || r.task !== 'meeting-prep');
    const viewer = w.household.members.find((m) => m.isAccountHolder)?.id ?? w.household.members[0].id;
    const cands = pool.map((r, k) => ({ id: `C${k + 1}`, task: r.task, about: r.events.map(tokenOf).filter((x): x is string => !!x), summary: r.type, evidence: [],
      urgency: until(r) <= 1 ? 0.9 : until(r) <= 3 ? 0.6 : 0.3, importance: r.type === 'decide' || r.type === 'coordinate' ? 0.8 : 0.6, days_until: until(r),
      feedback: (w.feedback ?? []).find((f) => r.need && f.pattern.endsWith(`:${r.need}`))?.kind ?? '' }));
    const pr = await ask('prioritize', 'What to surface', prioritizePack(ts, viewer, cands));
    if (pr.valid) {
      const surf = new Map((pr.output as { decisions: { id: string; surface: string }[] }).decisions.map((d) => [d.id, d.surface]));
      const placed = pool.map((r, k) => { const s = surf.get(`C${k + 1}`) ?? 'hold'; return { r, s: (s === 'today' && (!timely(r) || repeat(r))) || (s === 'tomorrow' && repeat(r)) ? 'hold' : s }; });
      today = placed.filter((x) => x.s === 'today').map((x) => ({ ...x.r, venue: 'today' as const }));
      held = placed.filter((x) => x.s === 'hold' || x.s === 'drop').map((x) => x.r);
      const tomorrow = placed.filter((x) => x.s === 'tomorrow').map((x) => ({ ...x.r, venue: 'week' as const }));
      meeting = [...placed.filter((x) => x.s === 'meeting').map((x) => ({ ...x.r, venue: 'meeting' as const })), ...ai.filter((r) => r.task === 'meeting-prep')];
      recs = [...today, ...tomorrow, ...meeting];
    }
  }
  // Today and the Family Meeting never carry the same need: what is on Today now leaves the agenda (an agenda question
  // about an event that is on Today, with no need named, is the same thing).
  // Today and "tomorrow" are the same daily surface: nothing on it is also on the agenda.
  const daily = recs.filter((r) => r.venue === 'today' || r.venue === 'week');
  const onToday = new Set(daily.map(needKey)), todayEvents = new Set(daily.flatMap((r) => r.events));
  const dropFromMeeting = (r: Rec) => onToday.has(needKey(r)) || (!r.need && r.events.length > 0 && r.events.some((e) => todayEvents.has(e)));
  held = [...held, ...meeting.filter(dropFromMeeting)];
  meeting = meeting.filter((r) => !dropFromMeeting(r));
  recs = recs.filter((r) => r.venue !== 'meeting' || !dropFromMeeting(r));
  const shown = { ...(opts.shown ?? {}) };
  for (const r of recs) shown[needKey(r)] ??= `${w.today}:${r.venue}`;
  recs = recs.map((r) => ({ ...r, id: needKey(r) }));
  today = today.map((r) => ({ ...r, id: needKey(r) })); meeting = meeting.map((r) => ({ ...r, id: needKey(r) }));
  return { world: w.id, runs, recs, rules, hypotheses, today, meeting, held, shown };
}
