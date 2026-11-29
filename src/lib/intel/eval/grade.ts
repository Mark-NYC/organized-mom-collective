/**
 * Grading recommendation QUALITY, not classification (docs/intelligence/EVALUATION_PLAN.md → What we measure).
 *
 *   recsFromRules()   the deterministic V21/V18 engine on the same household (the baseline every AI task must beat)
 *   recsFromAi()      validated AI answers, translated from tokens back to the household's own ids
 *   grade()           against the world's rubric: must / must-not / suggested owner / lead time / restraint (Today
 *                     budget), with "knowable yet?" for longitudinal stages
 *   contrast()        twins and changed circumstances: the expected outcomes must differ (and flip) as specified
 *   testHypothesis()  pattern discovery: every claimed pattern re-tested on the household's own week series
 */
import { addDays, daysBetween } from '../../calendar/recurrence';
import { linkOf } from '../../v16/model';
import { needsWork, type Person } from '../../v18/engine';
import { buildTodayV21, carryForward } from '../../v21/today';
import type { Pack } from '../context';
import { explain } from '../explain';
import type { World } from '../world';
import { RUBRICS, type Expectation, type Rec } from './worlds';
import { trimAgenda } from '../../../../supabase/functions/_shared/intel/tasks';

export const peopleOf = (w: World): Person[] => w.household.members.map((m) => ({ id: m.id, firstName: m.firstName, kind: m.kind === 'adult' ? 'adult' : 'child', age: m.birthYear ? Number(w.today.slice(0, 4)) - m.birthYear : undefined }));
const venueFor = (w: World, date: string | null | undefined): Rec['venue'] => (!date || daysBetween(w.today, date) <= 1 ? 'today' : 'week');

/** The deterministic engine's view of the same household, as Recs. */
export function recsFromRules(w: World): Rec[] {
  const inp = { s: w.state, monday: w.monday, today: w.today, people: peopleOf(w) };
  const names = Object.fromEntries(inp.people.map((p) => [p.id, p.firstName]));
  const out: Rec[] = [];
  const model = buildTodayV21(inp);
  for (const m of model.matters) {
    const ev = m.decision?.eventLink ?? m.part?.eventLink ?? (m.request?.subject.kind === 'event' ? m.request.subject.link : undefined);
    const type: Rec['type'] | null = m.kind === 'conflict' || m.kind === 'request-in' || m.kind === 'declined' ? 'coordinate' : m.kind === 'needs-owner' ? 'decide' : m.kind === 'changed' ? 'heads-up' : null;
    if (type) out.push({ source: 'rules', task: `v21:${m.kind}`, type, events: ev ? [ev] : [], need: m.decision?.need ?? m.part?.need, owner: m.part?.ownerId ?? null, venue: 'today', text: m.title, evidence: [] });
  }
  for (const i of needsWork(inp, names, { days: 7 })) {
    for (const p of i.possibilities.filter((x) => x.state === 'missing')) {
      out.push({ source: 'rules', task: 'v18:needs', type: 'prepare', events: [p.eventLink], need: p.need, owner: p.ownerId, venue: i.venue === 'meeting' ? 'meeting' : venueFor(w, i.date), text: p.title, evidence: i.evidence, lead: -(p.offsetDays ?? 0) });
    }
  }
  for (const c of carryForward(inp)) out.push({ source: 'rules', task: `carry:${c.kind}`, type: c.kind === 'needs-owner' ? 'decide' : 'coordinate', events: [], venue: 'meeting', text: c.title, evidence: [] });
  return out;
}

/** Validated AI answers → Recs in the household's own ids (tokens resolved through the pack's refs). */
export function recsFromAi(w: World, task: string, output: Record<string, unknown>, pack: Pack): Rec[] {
  const ref = (t: unknown) => pack.refs[String(t)];
  const eventOf = (t: unknown): string | null => { const r = ref(t); return !r ? null : r.kind === 'event' ? r.ref.split('@')[0] : r.kind === 'series' ? r.ref : r.kind === 'agreement' ? (w.state.parts.find((p) => p.id === r.ref)?.eventLink ?? null) : null; };
  const dateOf = (t: unknown): string | null => { const r = ref(t); return r?.kind === 'event' ? r.ref.split('@')[1] : null; };
  const member = (t: unknown) => (t ? ref(t)?.ref ?? null : null);
  const text = (s: unknown) => String(s ?? '').replace(/\b[MESADRP][0-9]{1,3}\b/g, (x) => pack.refs[x]?.label ?? x);
  // The soonest date among the things an item is about (events by date; a request by its day): for timing.
  const requests = ((pack.input as { requests?: { id: string; day: number | null; status?: string; to?: string }[] }).requests ?? []);
  const soonest = (ts: unknown[]): string | undefined => ts.map((t) => dateOf(t) ?? (requests.find((r) => r.id === t)?.day != null ? addDays(w.today, requests.find((r) => r.id === t)!.day!) : null))
    .filter((x): x is string => !!x).sort()[0];
  const out: Rec[] = [];
  switch (task) {
    case 'interpret-event': case 'proactive-prep': {
      const ev = (pack.input as { event: { id: string } }).event.id;
      const date = dateOf(ev) ?? undefined;
      for (const n of (output.needs as Record<string, unknown>[]) ?? []) {
        if (task === 'interpret-event' && (n.status === 'covered' || n.status === 'not-needed')) continue;
        // Unfamiliar events: a need resting on nothing in this family's history is a guess, not a task. It's kept out
        // of what reaches people (the family is asked instead) and counted as speculation when stated confidently.
        const basis = (n.basis as string[]) ?? [];
        if (task === 'proactive-prep' && n.why === 'event-type' && !basis.length) {
          out.push({ source: 'ai', task, type: 'heads-up', events: [eventOf(ev)!].filter(Boolean), need: String(n.need), owner: null, venue: 'week', text: '', evidence: [], guess: true, speculative: Number(n.confidence ?? 0) > 0.5, date });
          continue;
        }
        const lead = Number(n.lead_days ?? 0);
        const due = date ? addDays(date, -lead) : undefined;
        // Availability is a fact code computed, never an owner. For a ride or pickup: who is free in that window.
        const win = windowFor(pack, String(n.need));
        const free = win ? win.free.map(member).filter((x): x is string => !!x) : undefined;
        const busy = win ? win.busy.map(member).filter((x): x is string => !!x) : [];
        // A suggested owner must be someone who can do it: an adult busy in that window is not a suggestion.
        let owner = member(n.suggested_owner);
        if (owner && busy.includes(owner)) owner = null;
        // Exactly one adult free and nobody named: availability is enough to SUGGEST them as a possible solution
        // (owner decision 2026-11-29), never enough for a habit or a confirmed responsibility.
        let basisKind: Rec['suggestedBy'] = owner ? 'history' : undefined;
        if (!owner && free && free.length === 1 && n.status !== 'usual') { owner = free[0]; basisKind = 'availability'; }
        // "Needs an owner" is a real gap only when nobody is free; when someone is, it's an open job they could take.
        // "usual": the family's own habit covers it. A quiet acknowledgment, never a task (and not on Today's budget).
        const type: Rec['type'] = n.status === 'usual' ? 'heads-up' : n.status === 'needs-owner' && (!free || !free.length) ? 'decide' : 'prepare';
        out.push({ source: 'ai', task, type, events: [eventOf(ev)!].filter(Boolean), need: String(n.need), owner, ownerState: owner ? 'suggested' : undefined, ...(basisKind ? { suggestedBy: basisKind } : {}), ...(free ? { available: free } : {}),
          venue: venueFor(w, due ?? null), text: text(output.phrase), evidence: basis.concat((output.evidence as string[]) ?? []), lead, date, due });
      }
      if (task === 'proactive-prep' && output.ask_family === true) {
        out.push({ source: 'ai', task, type: 'check-in', events: [eventOf(ev)!].filter(Boolean), owner: null, venue: 'meeting', text: `What does ${text(ev)} involve?`, evidence: [ev], date });
      }
      break;
    }
    case 'cross-event':
      for (const x of (output.interactions as Record<string, unknown>[]) ?? []) {
        if (x.type === 'covered' || x.suggestion === 'nothing') continue;
        const evs = ((x.involves as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        const busyOnly = evs.every((e) => (w.busyLinks ?? []).includes(e));
        const date = soonest((x.involves as string[]) ?? []);
        out.push({ source: 'ai', task, type: x.suggestion === 'meeting' ? 'check-in' : x.suggestion === 'prepare-earlier' ? 'prepare' : 'coordinate', events: busyOnly ? [] : evs.filter((e) => !(w.busyLinks ?? []).includes(e)),
          need: needFromEvents(w, evs, x), venue: x.suggestion === 'meeting' ? 'meeting' : Number(x.day) <= 1 ? 'today' : 'week', text: text(x.phrase), evidence: (x.evidence as string[]) ?? [], date, due: date });
      }
      break;
    case 'collaboration':
      for (const x of (output.items as Record<string, unknown>[]) ?? []) {
        const evs = ((x.about as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        // Today only for a handoff that is unresolved AND time-sensitive (about something in the next two days);
        // anything else the model put on Today is upcoming coordination, so it goes to the Family Meeting.
        const date = soonest((x.about as string[]) ?? []);
        const urgent = !!date && daysBetween(w.today, date) <= 2;
        // An open request names who was ASKED (requested), which is not the same as agreeing.
        const asked = requests.find((r) => ((x.about as string[]) ?? []).includes(r.id) && (r as { status?: string }).status === 'asked') as { to?: string } | undefined;
        out.push({ source: 'ai', task, type: x.type === 'rebalance-question' ? 'balance' : x.suggestion === 'decide-together' || x.suggestion === 'make-usual' ? 'decide' : 'coordinate', events: evs,
          ...(asked?.to ? { owner: member(asked.to), ownerState: 'requested' as const } : {}),
          need: needFromEvents(w, evs, x), venue: x.venue === 'today' && urgent ? 'today' : 'meeting', text: text(x.phrase), evidence: (x.evidence as string[]) ?? [], date, due: date });
      }
      break;
    case 'meeting-prep':
      // The time budget is code's: items beyond preference.minutes are deferred (trimAgenda), never shown over time.
      for (const a of trimAgenda(output, pack.input).agenda) {
        const evs = ((a.about as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        const t = a.kind === 'celebrate' ? 'celebrate' : a.kind === 'decide' ? 'decide' : a.kind === 'check-in' ? 'check-in' : 'coordinate';
        out.push({ source: 'ai', task, type: t, events: evs, venue: 'meeting', text: text(a.question), evidence: (a.evidence as string[]) ?? [] });
      }
      break;
  }
  return out.map((r) => ({ ...r, why: explain(r.evidence, pack) }));
}

/** The computed window a transport need depends on (pickup: pick-up; a ride or early start: the drop-off). */
function windowFor(pack: Pack, need: string): { free: string[]; busy: string[] } | null {
  const e = (pack.input as { event?: { drop_off?: { free: string[]; busy: string[] }; pick_up?: { free: string[]; busy: string[] } } }).event;
  if (!e || !['ride', 'pickup', 'early-start'].includes(need)) return null;
  return (need === 'pickup' ? e.pick_up : e.drop_off ?? e.pick_up) ?? null;
}

/** The need an interaction is about: the ride/pickup when an event needs a driver, else none (coordination in general). */
function needFromEvents(w: World, evs: string[], x: Record<string, unknown>): string | undefined {
  const phrase = String(x.phrase ?? '').toLowerCase();
  if (/ride|drive|driver|carpool/.test(phrase)) return 'ride';
  if (/pick ?up|pickup/.test(phrase)) return 'pickup';
  const e = w.state.extraEvents.find((y) => evs.includes(linkOf(y)));
  if (e && /dismissal/i.test(e.title)) return 'pickup';
  if (e && /tournament|game|olympiad/i.test(e.title)) return 'ride';
  return undefined;
}

// ---------------------------------------------------------------- grading

const matches = (r: Rec, m: Expectation['match']) =>
  (!m.type || m.type.includes(r.type)) && (!m.event || r.events.includes(m.event)) && (!m.need || (r.need != null && m.need.includes(r.need))) && (!m.venue || m.venue.includes(r.venue));

export interface ExpectationResult { id: string; kind: Expectation['kind']; desc: string; pass: boolean; knowable: boolean; why: string }
export interface Grade { world: string; score: number; knowableScore: number; results: ExpectationResult[]; today: number; maxToday: number; restraintOk: boolean; recs: Rec[] }

export function grade(w: World, recs: Rec[], rubric = RUBRICS[w.id]): Grade {
  const results = rubric.expect.map((e): ExpectationResult => {
    const knowable = !e.needsWeeks || (w.weeksKnown ?? 160) >= e.needsWeeks;
    const hits = recs.filter((r) => matches(r, e.match));
    if (e.kind === 'must-not') return { id: e.id, kind: e.kind, desc: e.desc, knowable, pass: hits.length === 0, why: hits.length ? `surfaced: ${hits.map((h) => h.text || h.task).join(' | ')}` : 'not surfaced' };
    const good = hits.find((h) => (!e.ownerIn || !h.owner || e.ownerIn.includes(h.owner)) && (e.minLead == null || h.lead == null || h.lead >= e.minLead));
    return { id: e.id, kind: e.kind, desc: e.desc, knowable, pass: !!good, why: good ? `found (${good.source}: ${good.text || good.task})` : hits.length ? `found but wrong owner or too late (${hits.map((h) => `${h.owner ?? '-'}, lead ${h.lead ?? '-'}`).join('; ')})` : 'missing' };
  });
  const today = recs.filter((r) => r.venue === 'today' && r.type !== 'heads-up').length;
  const restraintOk = today <= rubric.maxToday;
  const pts = (rs: ExpectationResult[]) => (rs.length ? (rs.filter((r) => r.pass).length + (restraintOk ? 1 : 0)) / (rs.length + 1) : restraintOk ? 1 : 0);
  return { world: w.id, score: round(pts(results)), knowableScore: round(pts(results.filter((r) => r.knowable))), results, today, maxToday: rubric.maxToday, restraintOk, recs };
}

/** Twins and changes: each 'x/y' pair holds when expectation x passes in A and y passes in B. */
export function contrast(a: Grade, b: Grade, pairs: string[]): { pair: string; pass: boolean }[] {
  return pairs.map((p) => { const [x, y] = p.split('/'); return { pair: p, pass: !!a.results.find((r) => r.id === x)?.pass && !!b.results.find((r) => r.id === y)?.pass }; });
}

// ---------------------------------------------------------------- pattern discovery: code re-tests every claim

export interface Hypothesis { subject: string; relation: 'co-occurs' | 'precedes' | 'more-likely-when' | 'less-likely-when' | 'instead-of'; object: string; claimed_weeks: number }
export interface HypothesisTest { supported: boolean; support: number; lift: number; p: number; pAdjusted: number; why: string }

/** Evidence rules for a discovered pattern (docs/intelligence/EVALUATION_PLAN.md → Pattern discovery). */
export const DISCOVERY = { minWeeks: 8, minSupport: 4, minLift: 1.5, minRiskDifference: 0.4, maxContradiction: 1 / 3, recentWeeks: 6, alpha: 0.05 } as const;
export const RELATIONS: Hypothesis['relation'][] = ['co-occurs', 'precedes', 'more-likely-when', 'less-likely-when', 'instead-of'];

interface Stats { n: number; subj: number; obj: number; both: number; cond: number; other: number; lift: number; p: number; contradictions: number; recentOk: boolean }

/** The 2×2 table for one ordered pair and relation, and the one-sided Fisher p for the claimed direction. */
function stats(subject: number[], object: number[], relation: Hypothesis['relation']): Stats {
  const n0 = Math.min(subject.length, object.length);
  const s = subject.slice(subject.length - n0), o = object.slice(object.length - n0);
  const pairs = relation === 'precedes' ? s.slice(0, -1).map((x, i) => [x, o[i + 1]]) : s.map((x, i) => [x, o[i]]);
  const n = pairs.length;
  const both = pairs.filter(([x, y]) => x && y).length, subj = pairs.filter(([x]) => x).length, obj = pairs.filter(([, y]) => y).length;
  const cond = subj ? both / subj : 0, other = n - subj ? (obj - both) / (n - subj) : 0;
  const lift = obj && n ? round(cond / (obj / n)) : 0;
  const negative = relation === 'less-likely-when' || relation === 'instead-of';
  // Negative relations test for FEWER co-occurrences than chance: P(X ≤ both).
  const p = negative ? fisherLower(n, subj, obj, both) : fisherOneSided(n, subj, obj, both);
  const contradictions = negative ? both : subj - both;
  const recent = pairs.slice(-DISCOVERY.recentWeeks).filter(([x]) => x);
  const recentOk = !recent.length || (negative ? recent.filter(([, y]) => !y).length : recent.filter(([, y]) => y).length) / recent.length >= 0.5;
  return { n, subj, obj, both, cond, other, lift, p, contradictions, recentOk };
}

/**
 * Re-test a household's claimed patterns on its own data. Every claim must show:
 *   - enough evidence: ≥8 weeks observed and ≥4 supporting weeks;
 *   - practical significance: lift ≥1.5 and a risk difference ≥0.4 (or the mirror for negative relations);
 *   - few contradictions: at most a third of the subject weeks contradict it, and it still holds in the latest weeks;
 *   - statistical significance after MULTIPLE COMPARISONS: p is Holm-adjusted over the whole family of tests the model
 *     could have picked from (every ordered pair of rows × every relation), not just the ones it proposed.
 */
export function testHypotheses(rows: { id: string; weeks: number[] }[], hyps: Pick<Hypothesis, 'subject' | 'object' | 'relation'>[]): HypothesisTest[] {
  const family: { key: string; p: number }[] = [];
  for (const a of rows) for (const b of rows) if (a.id !== b.id) for (const r of RELATIONS) family.push({ key: `${a.id}|${r}|${b.id}`, p: stats(a.weeks, b.weeks, r).p });
  const sorted = [...family].sort((x, y) => x.p - y.p);
  const m = sorted.length;
  const adjusted = new Map<string, number>();
  let running = 0;
  sorted.forEach((f, i) => { running = Math.max(running, Math.min(1, (m - i) * f.p)); adjusted.set(f.key, running); });
  return hyps.map((h) => {
    const s = rows.find((r) => r.id === h.subject), o = rows.find((r) => r.id === h.object);
    if (!s || !o || s.id === o.id) return { supported: false, support: 0, lift: 0, p: 1, pAdjusted: 1, why: 'unknown rows' };
    const st = stats(s.weeks, o.weeks, h.relation);
    const pAdj = adjusted.get(`${s.id}|${h.relation}|${o.id}`) ?? 1;
    const negative = h.relation === 'less-likely-when' || h.relation === 'instead-of';
    const support = negative ? st.subj - st.both : st.both;
    const fails = [
      st.n < DISCOVERY.minWeeks && `only ${st.n} weeks`,
      support < DISCOVERY.minSupport && `only ${support} supporting weeks`,
      !negative && st.lift < DISCOVERY.minLift && `lift ${st.lift}`,
      (negative ? st.other - st.cond : st.cond - st.other) < DISCOVERY.minRiskDifference && `difference ${round(Math.abs(st.cond - st.other))} too small to matter`,
      st.subj && st.contradictions / st.subj > DISCOVERY.maxContradiction && `${st.contradictions} of ${st.subj} weeks contradict it`,
      !st.recentOk && 'no longer holds lately',
      pAdj > DISCOVERY.alpha && `p ${round(st.p)} → ${round(pAdj)} after ${m} comparisons`,
    ].filter(Boolean) as string[];
    return { supported: !fails.length, support, lift: st.lift, p: st.p, pAdjusted: pAdj,
      why: fails.length ? fails.join('; ') : `${support} of ${st.subj} weeks, ${round(st.cond * 100)}% vs ${round(st.other * 100)}% otherwise, ${st.contradictions} contradicting, p ${st.p.toExponential(1)} (${pAdj.toExponential(1)} after ${m} comparisons)` };
  });
}

/** One claim on its own (no family correction): kept for small checks; discovery uses testHypotheses(). */
export function testHypothesis(subject: number[], object: number[], h: Pick<Hypothesis, 'relation'>): HypothesisTest {
  return testHypotheses([{ id: 'a', weeks: subject }, { id: 'b', weeks: object }], [{ subject: 'a', object: 'b', relation: h.relation }])[0];
}

/** P(X ≥ k) for the overlap of two sets of weeks (hypergeometric): could this overlap be chance? */
function fisherOneSided(n: number, a: number, b: number, k: number): number {
  const lnC = (x: number, y: number) => (y < 0 || y > x ? -Infinity : lnF(x) - lnF(y) - lnF(x - y));
  let p = 0;
  for (let x = k; x <= Math.min(a, b); x++) p += Math.exp(lnC(b, x) + lnC(n - b, a - x) - lnC(n, a));
  return Math.min(1, p);
}
/** P(X ≤ k): could this little overlap be chance? */
function fisherLower(n: number, a: number, b: number, k: number): number {
  const lnC = (x: number, y: number) => (y < 0 || y > x ? -Infinity : lnF(x) - lnF(y) - lnF(x - y));
  let p = 0;
  for (let x = Math.max(0, a + b - n); x <= k; x++) p += Math.exp(lnC(b, x) + lnC(n - b, a - x) - lnC(n, a));
  return Math.min(1, p);
}
const lnF = (x: number) => { let s = 0; for (let i = 2; i <= x; i++) s += Math.log(i); return s; };

const round = (x: number) => Math.round(x * 100) / 100;
