/**
 * Team resources update the family's ONE living Family Rhythm (blueprint §32–33). Nothing here has its own data:
 * a proposal is a set of `saveRow` / `setMomentOn` / `setAnchor` changes on a copy of the family's `RhythmState`,
 * shown as a diff, and applied only when the family accepts. The half sheet is a view of one moment of that state,
 * so when the rhythm changes, a reprint replaces the old half sheet instead of adding a chart.
 * Pure (no DOM): rendering is in ./render.ts → teamSheet.
 */
import {
  ANCHORS, anchorById, jobById, rhythmView, saveRow, setAnchor, setMomentOn,
  type MomentView, type RhythmMember, type RhythmState,
} from '../club/engines/family-rhythm';
import type { ContextPrefs } from '../club/personalize/family';
import type { TeamResource } from '../../data/responsibility-resources/kitchen-team';

export interface RhythmChange { kind: 'moment-on' | 'added' | 'kept'; who: string; title: string; done?: string }

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** The team's moment in the family's rhythm, as printed, or null if it isn't on. */
export function teamMoment(state: RhythmState, members: readonly RhythmMember[], prefs: ContextPrefs | undefined, team: TeamResource): MomentView | null {
  return rhythmView(state, members, prefs).moments.find((m) => m.anchor === team.anchor && m.enabled) ?? null;
}

/**
 * What the team would change: turn the moment on if needed, keep every part already there, and give each person
 * without a part one job from the team's list that fits them (the engine's own age, adult and pet rules; duplicates
 * and full moments are refused by `saveRow`, so nothing is forced). Returns the updated copy and the diff.
 */
export function proposeTeam(state: RhythmState, members: readonly RhythmMember[], prefs: ContextPrefs | undefined, team: TeamResource) {
  const next = clone(state);
  const changes: RhythmChange[] = [];
  let view = rhythmView(next, members, prefs);
  let moment = view.moments.find((m) => m.anchor === team.anchor);
  if (!moment) {
    // No such moment yet: use the plan's spare (turned-off) slot for it.
    const spare = view.moments.find((m) => !m.enabled);
    if (!spare) return { state: next, changes, full: true };
    setAnchor(next, spare.id, team.anchor, members, prefs);
    view = rhythmView(next, members, prefs);
    moment = view.moments.find((m) => m.anchor === team.anchor)!;
  }
  if (!moment.enabled) {
    setMomentOn(next, moment.id, true, members, prefs);
    changes.push({ kind: 'moment-on', who: '', title: `${anchorById(team.anchor).title} is now one of your family’s moments` });
    view = rhythmView(next, members, prefs);
    moment = view.moments.find((m) => m.id === moment!.id)!;
  }
  for (const r of moment.parts) for (const o of r.owners) changes.push({ kind: 'kept', who: o.name, title: r.title, done: doneOf(r.job, r.title) });

  const ctx = view.ctx;
  const has = new Set(moment.parts.flatMap((r) => r.owners.map((o) => o.id)));
  // Children first, then adults; the account holder last (the rhythm engine's own lean).
  const people = [...ctx.children, ...ctx.adults.filter((a) => !a.holder), ...ctx.adults.filter((a) => a.holder)].filter((p) => !has.has(p.id) && (p.kind === 'adult' || (p.age ?? 0) >= 3));
  for (const p of people) {
    const adultOrTeen = p.kind === 'adult' || (p.age ?? 0) >= 13;
    for (const { job: id } of team.jobs) {
      const job = jobById(id);
      if (!job || job.anchor !== team.anchor || (job.pets && !ctx.pets)) continue;
      if (job.own && p.kind === 'adult') continue;
      if (job.adult && !adultOrTeen) continue;
      if (p.kind === 'child' && (p.age === null ? job.minAge > 6 : p.age < job.minAge)) continue;
      const res = saveRow(next, undefined, { title: job.title, job: job.id, owners: [p.id], moment: moment.id, habit: false }, members, prefs);
      if (res.ok) { changes.push({ kind: 'added', who: p.name, title: job.title, done: job.finish }); break; }
      if (/full|room/i.test(res.text)) break;
    }
  }
  return { state: next, changes, full: false };
}

/** "Done when the table is clear." for a part, from the job's own finish words. */
export function doneOf(jobId: string | undefined, title: string): string {
  const j = jobId ? jobById(jobId) : undefined;
  return j ? j.finish : title.toLowerCase();
}

/** How many separate "who does what" sheets a family would hold, before and after consolidation (blueprint §33). */
export const anchorTitles = ANCHORS.map((a) => a.title);
