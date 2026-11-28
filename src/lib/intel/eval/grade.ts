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
  const out: Rec[] = [];
  switch (task) {
    case 'interpret-event': case 'proactive-prep': {
      const ev = (pack.input as { event: { id: string } }).event.id;
      for (const n of (output.needs as Record<string, unknown>[]) ?? []) {
        if (task === 'interpret-event' && (n.status === 'covered' || n.status === 'not-needed')) continue;
        // "usual": the family's own habit covers it. A quiet acknowledgment, never a task (and not on Today's budget).
        out.push({ source: 'ai', task, type: n.status === 'needs-owner' ? 'decide' : n.status === 'usual' ? 'heads-up' : 'prepare', events: [eventOf(ev)!].filter(Boolean), need: String(n.need), owner: member(n.suggested_owner),
          venue: venueFor(w, dateOf(ev) ? addDays(dateOf(ev)!, -Number(n.lead_days ?? 0)) : null), text: text(output.phrase), evidence: ((n.basis as string[]) ?? []).concat((output.evidence as string[]) ?? []), lead: Number(n.lead_days ?? 0) });
      }
      break;
    }
    case 'cross-event':
      for (const x of (output.interactions as Record<string, unknown>[]) ?? []) {
        if (x.type === 'covered' || x.suggestion === 'nothing') continue;
        const evs = ((x.involves as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        const busyOnly = evs.every((e) => (w.busyLinks ?? []).includes(e));
        out.push({ source: 'ai', task, type: x.suggestion === 'meeting' ? 'check-in' : x.suggestion === 'prepare-earlier' ? 'prepare' : 'coordinate', events: busyOnly ? [] : evs.filter((e) => !(w.busyLinks ?? []).includes(e)),
          need: needFromEvents(w, evs, x), venue: x.suggestion === 'meeting' ? 'meeting' : Number(x.day) <= 1 ? 'today' : 'week', text: text(x.phrase), evidence: (x.evidence as string[]) ?? [] });
      }
      break;
    case 'collaboration':
      for (const x of (output.items as Record<string, unknown>[]) ?? []) {
        const evs = ((x.about as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        out.push({ source: 'ai', task, type: x.type === 'rebalance-question' ? 'balance' : x.suggestion === 'decide-together' || x.suggestion === 'make-usual' ? 'decide' : 'coordinate', events: evs,
          need: needFromEvents(w, evs, x), venue: x.venue === 'meeting' ? 'meeting' : 'today', text: text(x.phrase), evidence: (x.evidence as string[]) ?? [] });
      }
      break;
    case 'meeting-prep':
      for (const a of (output.agenda as Record<string, unknown>[]) ?? []) {
        const evs = ((a.about as string[]) ?? []).map(eventOf).filter((e): e is string => !!e);
        const t = a.kind === 'celebrate' ? 'celebrate' : a.kind === 'decide' ? 'decide' : a.kind === 'check-in' ? 'check-in' : 'coordinate';
        out.push({ source: 'ai', task, type: t, events: evs, venue: 'meeting', text: text(a.question), evidence: (a.evidence as string[]) ?? [] });
      }
      break;
  }
  return out.map((r) => ({ ...r, why: explain(r.evidence, pack) }));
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
export interface HypothesisTest { supported: boolean; support: number; lift: number; why: string }

/** Is the claimed relation between two week series really there? Needs ≥3 supporting weeks and a lift ≥1.5 (or ≤0.67). */
export function testHypothesis(subject: number[], object: number[], h: Pick<Hypothesis, 'relation'>): HypothesisTest {
  const n = Math.min(subject.length, object.length);
  if (n < 6) return { supported: false, support: 0, lift: 0, why: 'too few weeks' };
  const s = subject.slice(0, n), o = object.slice(0, n);
  const pairs = h.relation === 'precedes' ? s.slice(0, -1).map((x, i) => [x, o[i + 1]]) : s.map((x, i) => [x, o[i]]);
  const both = pairs.filter(([x, y]) => x && y).length;
  const subj = pairs.filter(([x]) => x).length, obj = pairs.filter(([, y]) => y).length;
  const base = obj / pairs.length, cond = subj ? both / subj : 0;
  const lift = base ? round(cond / base) : 0;
  if (h.relation === 'less-likely-when') return { supported: subj >= 3 && lift <= 0.67, support: subj - both, lift, why: `${subj - both} of ${subj} weeks without it` };
  if (h.relation === 'instead-of') { const neither = pairs.filter(([x, y]) => !x && !y).length; const ok = both === 0 && subj >= 3 && obj >= 3 && neither / pairs.length <= 0.2; return { supported: ok, support: subj + obj, lift, why: ok ? 'one or the other, almost every week' : 'they overlap, or too often neither' }; }
  const p = fisherOneSided(pairs.length, subj, obj, both);
  return { supported: both >= 3 && lift >= 1.5 && p <= 0.05, support: both, lift, why: `${both} of ${subj} weeks together, lift ${lift}, p ${round(p)}` };
}

/** P(X ≥ k) for the overlap of two sets of weeks (hypergeometric): could this overlap be chance? */
function fisherOneSided(n: number, a: number, b: number, k: number): number {
  const lnC = (x: number, y: number) => (y < 0 || y > x ? -Infinity : lnF(x) - lnF(y) - lnF(x - y));
  let p = 0;
  for (let x = k; x <= Math.min(a, b); x++) p += Math.exp(lnC(b, x) + lnC(n - b, a - x) - lnC(n, a));
  return Math.min(1, p);
}
const lnF = (x: number) => { let s = 0; for (let i = 2; i <= x; i++) s += Math.log(i); return s; };

const round = (x: number) => Math.round(x * 100) / 100;
