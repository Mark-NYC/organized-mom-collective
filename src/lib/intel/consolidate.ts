/**
 * One recommendation per underlying need (owner decision 2026-11-29; docs/intelligence/PHASE_B3_REVIEW.md).
 *
 * Several tasks often find the same thing: interpretation ("pickup needs an owner"), cross-event reasoning ("nobody is
 * free at 12:30") and collaboration ("decide together who picks up") are one need, not three cards. And one answer can
 * list gear, a packed bag and water: one thing for Sofia to do, not three.
 *
 *   needKey()        what a recommendation is ABOUT: its events and its need family (kit, food, transport, gift…)
 *   consolidate()    merges recommendations with the same key: the most specific one leads (it has a need and an
 *                    owner), evidence and reasons are combined, needs are listed together
 *
 * The same key is used by the grader to count duplicates as failures (src/lib/intel/eval/scoring.ts), and by the
 * engine to avoid repeating something on Today that was already shown (unless it is now due).
 */
import type { Rec } from './eval/worlds';

/** Needs that are one job for one person. */
const FAMILY: Record<string, string> = {
  gear: 'kit', 'packed-bag': 'kit', water: 'kit', instrument: 'kit', forms: 'kit', money: 'kit',
  lunch: 'food', snack: 'food', 'food-to-share': 'food',
  ride: 'transport', pickup: 'transport', 'early-start': 'transport',
  gift: 'gift', card: 'gift', outfit: 'outfit', costume: 'outfit', rsvp: 'rsvp', childcare: 'childcare',
};
export const familyOf = (need: string | undefined) => (need ? FAMILY[need] ?? need : undefined);

/** What a recommendation is about. Balance and pattern questions are about the household, not an event. */
export function needKey(r: Rec): string {
  if (r.type === 'balance') return 'household|balance';
  if (r.type === 'pattern' || r.type === 'celebrate') return `household|${r.type}`;
  const about = [...r.events].sort().join('+') || r.evidence.filter((e) => /^R[0-9]+$/.test(e)).sort().join('+') || 'household';
  return `${about}|${familyOf(r.need) ?? 'general'}`;
}

/** Which recommendation leads a merged group: something to act on over a quiet note, then the one that says the most. */
const RANK: Record<string, number> = { 'interpret-event': 0, 'proactive-prep': 0, 'cross-event': 1, collaboration: 2, 'meeting-prep': 3 };
const ACTION = (r: Rec) => (r.type === 'heads-up' ? 0 : 1);
const lead = (a: Rec, b: Rec) => (ACTION(b) - ACTION(a)) || (Number(!!b.need) - Number(!!a.need)) || (Number(!!b.owner) - Number(!!a.owner)) || ((RANK[a.task] ?? 9) - (RANK[b.task] ?? 9));

/** Merge recommendations about the same need. Order is kept (first appearance). */
export function consolidate(recs: Rec[]): Rec[] {
  const groups = new Map<string, Rec[]>();
  for (const r of recs) (groups.get(needKey(r)) ?? groups.set(needKey(r), []).get(needKey(r))!).push(r);
  return [...groups.values()].map((g) => {
    if (g.length === 1) return { ...g[0], needs: g[0].needs ?? (g[0].need ? [g[0].need] : []) };
    const [first, ...rest] = [...g].sort(lead);
    const needs = [...new Set(g.flatMap((x) => x.needs ?? (x.need ? [x.need] : [])))];
    const dues = g.map((x) => x.due).filter((x): x is string => !!x).sort();
    const venue = g.some((x) => x.venue === 'today') ? 'today' : g.some((x) => x.venue === 'meeting') ? 'meeting' : first.venue;
    return {
      ...first, venue, needs, due: dues[0] ?? first.due,
      evidence: [...new Set(g.flatMap((x) => x.evidence))],
      why: [...new Set(g.flatMap((x) => x.why ?? []))].slice(0, 4),
      mergedFrom: [...new Set([first.task, ...rest.map((x) => x.task)])],
    };
  });
}
