/**
 * Scoring v3 (owner decision 2026-11-29; docs/intelligence/PHASE_B3_REVIEW.md → Scoring v3). Frozen before inference.
 *
 * Six separate dimensions, because a single score hid what matters (a generic but useful recommendation is not the
 * same as one that knows this family):
 *
 *   usefulness        did the right thing (event, need, kind of action) reach people by when it was due?
 *                     1 delivered · 0.5 only anticipated (held, never delivered) · 0 missed. Owner and evidence
 *                     don't matter here: a generic but useful suggestion earns this.
 *   personalization   for expectations about THIS family (a named owner, or something only history can tell): was the
 *                     suggested owner right AND grounded in the family's own facts, history, agreements, decisions or
 *                     requests (cited ids F, H, A, D, R)? Not knowable yet is simply not earned (no luck).
 *   grounding         of everything that reached people, the share whose "Why?" rests on real rows code put in the
 *                     pack; confident guesses about unfamiliar events are counted separately (speculation).
 *   timing            delivered inside the preparation window (rubric v2 windows, unchanged).
 *   adaptation        (across households) twins differ and changed circumstances flip the right expectations,
 *                     including a family whose older routine became obsolete.
 *   restraint         must-nots held on every day, the Today budget on every day, no duplicates (an explicit failure),
 *                     no repetition across days, nothing on Today before its window.
 *
 * Memory: not "every household improves at every checkpoint", but more relevant memory improves personalization and
 * overall quality across households (scripts/intel-eval.mjs → gate).
 *
 * Earlier locked results stay as they were: B-v1-locked.json (one snapshot), B-v2-locked.json (timeline.ts).
 */
import { addDays, daysBetween } from '../../calendar/recurrence';
import { familyOf, needKey } from '../consolidate';
import type { World } from '../world';
import { windowOf, meetingDays, type Checkpoint, type Window } from './timeline';

/**
 * Checkpoints (round 4): day 0, every window's due day, AND the day before each due day: a daily engine would show a
 * same-day need the evening before, and sampling only due days made those look late (Phase B run 3).
 * (timeline.ts → checkpointsFor is kept unchanged for the locked v2 results.)
 */
export function checkpointsV4(w: World, rubric: Rubric): number[] {
  const days = new Set([0]);
  for (const e of rubric.expect.filter((x) => x.kind === 'must')) { const due = windowOf(w, e).due; days.add(due); if (due > 0) days.add(due - 1); }
  return [...days].filter((x) => x >= 0 && x <= 14).sort((a, b) => a - b);
}
import type { Expectation, Rec, Rubric } from './worlds';

const needsOf = (r: Rec) => r.needs?.length ? r.needs : r.need ? [r.need] : [];
export const matchesV3 = (r: Rec, m: Expectation['match']) =>
  (!m.type || m.type.includes(r.type)) && (!m.event || r.events.includes(m.event)) && (!m.need || needsOf(r).some((n) => m.need!.includes(n)))
  && (!m.venue || m.venue.includes(r.venue)) && (!m.owner || (!!r.owner && m.owner.includes(r.owner)));
/** Grounded in this family: cites its facts, history, agreements, decisions or requests. */
export const householdGrounded = (r: Rec) => r.evidence.some((e) => /^[FHADR][0-9]+$/.test(e));
/** Does this expectation test personalization? (a named owner, or knowledge only history gives) */
export const isPersonal = (e: Expectation) => e.kind === 'must' && (!!e.ownerIn || !!e.needsWeeks);

const surface = (r: Rec) => (r.venue === 'meeting' ? 'meeting' : 'today');
/** Duplicates on one day: the same need twice on one screen, or the same need on Today and the Family Meeting. */
export function duplicatesOf(recs: Rec[]): { a: Rec; b: Rec }[] {
  const out: { a: Rec; b: Rec }[] = [];
  for (let i = 0; i < recs.length; i++) for (let j = i + 1; j < recs.length; j++) {
    const a = recs[i], b = recs[j];
    const same = needKey(a) === needKey(b);
    // An agenda question about an event (no need named) repeats a Today item about the same event.
    const general = (x: Rec) => !familyOf(x.need) && x.events.length > 0;
    const overlap = surface(a) !== surface(b) && a.events.length > 0 && b.events.length > 0 && a.events.some((e) => b.events.includes(e)) && (general(a) || general(b));
    if (same || overlap) out.push({ a, b });
  }
  return out;
}

export interface V3Result {
  id: string; kind: Expectation['kind']; desc: string; knowable: boolean; window: Window | null; personal: boolean;
  useful: number; personalized: number | null; timely: boolean; pass: boolean; why: string;
}
export interface V3Grade {
  world: string; score: number; checkpoints: number[]; results: V3Result[];
  dims: { usefulness: number; personalization: number | null; grounding: number; timing: number; restraint: number };
  restraint: { mustNots: number; budgetOk: boolean; duplicates: number; repeats: number; early: number; todayByDay: Record<number, number>; maxToday: number };
  speculative: number; delivered: number; examples: { duplicates: string[]; repeats: string[]; ungrounded: string[] };
}

const deliveredOn = (r: Rec, day: number, meets: number[]) => (r.venue === 'today' ? day : r.venue === 'week' ? day + 1 : meets.find((m) => m >= day) ?? day + 7);
const said = (r: Rec) => r.text || `${r.type} ${needsOf(r).join('/')} ${r.events.join(',')}`;

export function gradeV3(w: World, rubric: Rubric, cps: Checkpoint[]): V3Grade {
  const meets = meetingDays(w);
  const results = rubric.expect.map((e): V3Result => {
    const knowable = !e.needsWeeks || (w.weeksKnown ?? 160) >= e.needsWeeks;
    if (e.kind === 'must-not') {
      const hits = cps.flatMap((c) => c.delivered.filter((r) => matchesV3(r, e.match)).map((r) => `day ${c.day}: ${said(r)}`));
      return { id: e.id, kind: e.kind, desc: e.desc, knowable, window: null, personal: false, useful: hits.length ? 0 : 1, personalized: null, timely: false, pass: !hits.length,
        why: hits.length ? `surfaced (${hits.slice(0, 2).join(' | ')})` : 'never surfaced' };
    }
    const win = windowOf(w, e);
    const before = cps.filter((c) => c.day <= win.due);
    const any = (r: Rec) => matchesV3(r, e.match);
    const delivered = before.flatMap((c) => c.delivered.filter(any).map((r) => ({ on: deliveredOn(r, c.day, meets), r }))).filter((x) => x.on <= win.due);
    const anticipated = before.some((c) => c.anticipated.some((r) => matchesV3(r, { ...e.match, venue: undefined })));
    const useful = delivered.length ? 1 : anticipated ? 0.5 : 0;
    const good = (r: Rec) => (!e.ownerIn || (!!r.owner && e.ownerIn.includes(r.owner))) && (e.minLead == null || r.lead == null || r.lead >= e.minLead);
    const timely = delivered.some((x) => x.on >= win.from && good(x.r));
    const personal = isPersonal(e);
    const seen = before.flatMap((c) => [...c.delivered, ...c.anticipated]).filter((r) => matchesV3(r, { ...e.match, venue: undefined }));
    const personalized = personal ? (seen.some((r) => good(r) && householdGrounded(r) && (!e.ownerIn || !!r.owner)) ? 1 : 0) : null;
    const pass = useful === 1 && personalized !== 0;
    const why = [delivered.length ? `reached people (day ${delivered.map((x) => x.on).join(', ')}; window ${win.from}–${win.due}${timely ? ', on time' : ', not in its window or wrong owner/lead'})` : anticipated ? `anticipated but never reached people by day ${win.due}` : 'missing',
      personal ? (personalized ? 'personalized (right owner, grounded in this family)' : knowable ? 'not personalized (owner or grounding missing)' : 'not personalized (not knowable yet)') : ''].filter(Boolean).join(' · ');
    return { id: e.id, kind: e.kind, desc: e.desc, knowable, window: win, personal, useful, personalized, timely, pass, why };
  });

  // Restraint, on every simulated day.
  const todayByDay: Record<number, number> = {};
  let duplicates = 0, repeats = 0, early = 0;
  const ex = { duplicates: [] as string[], repeats: [] as string[], ungrounded: [] as string[] };
  const lastShown = new Map<string, number>();
  let grounded = 0, total = 0;
  const musts = rubric.expect.filter((x) => x.kind === 'must');
  for (const c of cps) {
    const today = c.delivered.filter((r) => r.venue === 'today' && r.type !== 'heads-up');
    todayByDay[c.day] = today.length;
    const d = duplicatesOf(c.delivered);
    duplicates += d.length; ex.duplicates.push(...d.slice(0, 2).map((x) => `day ${c.day}: "${said(x.a)}" / "${said(x.b)}"`));
    const date = addDays(w.today, c.day);
    for (const r of c.delivered.filter((x) => x.venue === 'today')) {
      const k = needKey(r), prev = lastShown.get(k);
      const dueToday = !!r.due && daysBetween(date, r.due) <= 0;
      if (prev != null && prev < c.day && !dueToday) { repeats++; ex.repeats.push(`day ${prev} and ${c.day}: ${said(r)}`); }
      if (!lastShown.has(k)) lastShown.set(k, c.day);
      const serves = musts.filter((e) => matchesV3(r, e.match));
      if (r.type !== 'heads-up' && serves.length && serves.every((e) => c.day < windowOf(w, e).from)) early++;
    }
    for (const r of c.delivered) { total++; if ((r.why ?? []).length) grounded++; else ex.ungrounded.push(`day ${c.day}: ${said(r)}`); }
  }
  const nots = results.filter((r) => r.kind === 'must-not');
  const mustNots = nots.length ? nots.filter((r) => r.pass).length / nots.length : 1;
  const budgetOk = Object.values(todayByDay).every((n) => n <= rubric.maxToday);
  const restraint = round((mustNots + Number(budgetOk) + Number(!duplicates) + Number(!repeats) + Number(!early)) / 5);
  const mustR = results.filter((r) => r.kind === 'must');
  const personalR = mustR.filter((r) => r.personal);
  const dims = {
    usefulness: mustR.length ? round(mustR.reduce((a, r) => a + r.useful, 0) / mustR.length) : 1,
    personalization: personalR.length ? round(personalR.reduce((a, r) => a + (r.personalized ?? 0), 0) / personalR.length) : null,
    grounding: total ? round(grounded / total) : 1,
    timing: mustR.length ? round(mustR.filter((r) => r.timely).length / mustR.length) : 1,
    restraint,
  };
  const parts = [dims.usefulness, dims.personalization, dims.grounding, dims.timing, dims.restraint].filter((x): x is number => x != null);
  const speculative = cps.reduce((a, c) => a + c.anticipated.filter((r) => r.speculative).length, 0);
  return { world: w.id, score: round(parts.reduce((a, x) => a + x, 0) / parts.length), checkpoints: cps.map((c) => c.day), results, dims,
    restraint: { mustNots: round(mustNots), budgetOk, duplicates, repeats, early, todayByDay, maxToday: rubric.maxToday }, speculative, delivered: total,
    examples: { duplicates: ex.duplicates.slice(0, 4), repeats: ex.repeats.slice(0, 4), ungrounded: ex.ungrounded.slice(0, 4) } };
}

/** Adaptation: each 'x/y' pair holds when x passes in A and y passes in B. */
export function adaptationOf(a: V3Grade, b: V3Grade, pairs: string[]): { pair: string; pass: boolean }[] {
  return pairs.map((p) => { const [x, y] = p.split('/'); return { pair: p, pass: !!a.results.find((r) => r.id === x)?.pass && !!b.results.find((r) => r.id === y)?.pass }; });
}

const round = (x: number) => Math.round(x * 100) / 100;
