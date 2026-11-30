/**
 * The one preparer for every responsibility resource: definition × family × development records → a prepared plan,
 * then the family's edits on top. Pure and deterministic (no DOM, no storage, no clock): the same inputs always give
 * the same sheets, so a printable, the phone screen, the meeting and the tests read one plan.
 *
 * What it reads (never more):
 *   - the household's people, ages in the resource's month, member colors: personalize/family.ts → familyContext
 *   - her profile answers through the same foundation: activities with days, what someone already does, what she wished
 *   - the family's development records (household_development): MAWL stage, their cue and finish words, status
 * What it never does: invent a detail (no lunch, sport, calendar or hook the family didn't give), infer a stage from
 * age, or write anything. Age chooses wording and how much is on the sheet (guidance); the family's recorded stage or
 * an explicit choice on this page chooses the coaching. Docs: docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md.
 */
import type { MawlStage } from '../family-development/framework';
import type { DevelopmentRecord } from '../family-development/records';
import { skillById } from '../family-development/skills';
import { familyContext, familySnapshot, inSchool, activitiesOf, existingFor, wishedFor, personOf, nameList, type FamilyContext, type FamilySnapshot } from '../club/personalize/family';
import { cueFor } from '../club/personalize/cues';
import { colorFor, type MemberColor } from '../club/personalize/colors';
import type { Household } from '../club/profile';
import type { FamilyProfile } from '../club/family-profile';
import { ACTIVITY_CATEGORIES, WEEK_DAYS } from '../../data/club/family-profile';
import { FOCUS_LABEL, iconUrl, type Band, type IconId, type ResponsibilityResource, type StepDef } from './types';

export const PLAN_VERSION = 1 as const;
export const MAX_STEPS = 6;
export const LIMITS = { cue: 40, step: 90, finished: 120, different: 110 } as const;

// ------------------------------------------------------------------ state (what a page saves)

export interface ChildEdits {
  cue?: string;
  /** Per authored step id (or a custom id): on/off and her words. */
  steps?: Record<string, { on?: boolean; text?: string }>;
  /** Step ids in her order. */
  order?: string[];
  custom?: { id: string; text: string }[];
  finished?: string;
  different?: string;
  doorCard?: boolean;
  /** "Make it smaller": only the essential steps. */
  smaller?: boolean;
}

export interface ResourceState {
  v: typeof PLAN_VERSION;
  resourceId: string;
  /** The definition version this plan was prepared from. */
  resourceVersion: number;
  memberIds: string[];
  /**
   * Where each child starts on this sheet when the family has NO record yet (an explicit choice on this page; it is
   * not saved as a stage anywhere and creates no agreement). A recorded stage always wins.
   */
  focus: Record<string, MawlStage | null>;
  edits: Record<string, ChildEdits>;
  /** Saved means settled: the profile answers this plan was prepared from (personalize/family.ts). */
  snapshot?: FamilySnapshot;
}

export const freshState = (resource: ResponsibilityResource, memberIds: string[], snapshot?: FamilySnapshot): ResourceState => ({
  v: PLAN_VERSION, resourceId: resource.id, resourceVersion: resource.version, memberIds: [...memberIds], focus: {}, edits: {}, ...(snapshot ? { snapshot } : {}),
});

export function isResourceState(x: unknown): x is ResourceState {
  const s = x as ResourceState;
  return Boolean(s) && s.v === PLAN_VERSION && typeof s.resourceId === 'string' && Array.isArray(s.memberIds)
    && s.memberIds.every((m) => typeof m === 'string') && typeof s.focus === 'object' && s.focus !== null && typeof s.edits === 'object' && s.edits !== null;
}

// ------------------------------------------------------------------ prepared output

export type Provenance = 'family-record' | 'family-profile' | 'your-edit' | 'suggested' | 'age-guidance';

export interface PreparedStep {
  id: string;
  text: string;
  icon: string;
  chip: string;
  on: boolean;
  /** A second line ("NIGHTS BEFORE: MON & WED"), from her activity days only. */
  when?: string;
  custom?: boolean;
  essential?: boolean;
  /** Why it is (or isn't) there, for the editor; never printed. */
  note?: string;
  source: Provenance;
}

export interface PreparedChild {
  memberId: string;
  name: string;
  age: number | null;
  band: Band;
  /** "Younger child (6–8)": how the wording was chosen. Editor only. */
  bandNote: string;
  color: MemberColor;
  /** The coaching focus: the family's recorded stage, else the choice made on this page, else null (show the ladder). */
  focus: MawlStage | null;
  focusSource: 'family-record' | 'chosen-here' | null;
  record: DevelopmentRecord | null;
  cue: string;
  cueSource: Provenance;
  cueOptions: string[];
  support: string | null;
  /** Every step, on or off, in order. The sheet prints the ones that are on. */
  steps: PreparedStep[];
  finished: string;
  finishedSource: Provenance;
  different: string | null;
  doorCard: string | null;
  inSchool: boolean;
  /** Already theirs (an existing responsibility or a launched record): the sheet still prints on request. */
  alreadyOwned: boolean;
  /** Plain-language notes for the editor ("Soccer on Tue & Thu, from your family page"). */
  notes: string[];
}

export interface PreparedResource {
  resource: ResponsibilityResource;
  ctx: FamilyContext;
  month: string;
  children: PreparedChild[];
  /** Children who could have a sheet (in school, age 5+ or age unknown) but aren't on it. */
  others: { memberId: string; name: string; reason: string }[];
  /** Children for whom it isn't offered (not in school, too young), with the reason. */
  notOffered: { memberId: string; name: string; reason: string }[];
}

export interface PrepareInput {
  resource: ResponsibilityResource;
  household: Pick<Household, 'members' | 'preferences'>;
  profile?: FamilyProfile | null;
  /** 'YYYY-MM': ages are taken on the first day of it. */
  month: string;
  /** null = couldn't be read (nothing is inferred from them then). */
  records: readonly DevelopmentRecord[] | null;
  state: ResourceState;
}

// ------------------------------------------------------------------ helpers

const BAND_NOTE: Record<Band, string> = {
  preschool: 'Wording for ages 3–5. Age is a guide, not a rule: change anything that doesn’t fit.',
  early: 'Wording for ages 6–8: pictures first, fewer steps. Age is a guide, not a rule.',
  middle: 'Wording for ages 9–12: a few more steps, including checking what tomorrow needs. Age is a guide, not a rule.',
  teen: 'Wording for 13 and up: short, and theirs to run. Age is a guide, not a rule.',
};

export function bandFor(stage: string): Band | null {
  if (stage === 'preschool' || stage === 'early' || stage === 'middle' || stage === 'teen') return stage;
  if (stage === 'child') return 'early'; // age not given: the simpler wording, never more
  return null;
}

/** Fill {tokens}. Returns null when a token has no value, so nothing half-filled ever prints. */
export function fill(text: string, vars: Readonly<Record<string, string | undefined>>): string | null {
  let missing = false;
  const out = text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    if (v === undefined || v === '') { missing = true; return ''; }
    return v;
  });
  return missing ? null : out;
}

const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
const short = (label: string) => label.slice(0, 3);
/** [2, 4] → "Tue & Thu"; the nights before → "Mon & Wed". */
export function dayList(days: readonly number[]): string {
  const names = WEEK_DAYS.filter((d) => days.includes(d.day)).map((d) => short(d.label));
  return names.length <= 2 ? names.join(' & ') : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}
export const nightsBefore = (days: readonly number[]) => [...new Set(days.map((d) => (d + 6) % 7))];

const activityLabel = (a: { category: string; name?: string }) =>
  a.name?.trim() || ACTIVITY_CATEGORIES.find((c) => c.id === a.category)?.label.split(' ')[0] || 'Activity';

/** The record for this child and this resource: the most advanced live one first. */
export function recordFor(resource: ResponsibilityResource, records: readonly DevelopmentRecord[] | null, memberId: string): DevelopmentRecord | null {
  if (!records) return null;
  const mine = records.filter((r) => r.memberId === memberId && resource.skills.includes(r.skillId));
  const rank = (r: DevelopmentRecord) => (r.status === 'launched' ? 0 : r.status === 'active' ? 1 : r.status === 'paused' ? 2 : 3);
  return mine.sort((a, b) => rank(a) - rank(b) || resource.skills.indexOf(b.skillId) - resource.skills.indexOf(a.skillId))[0] ?? null;
}

function stepFor(def: StepDef, band: Band): string | null {
  if (band in def.text) return def.text[band] ?? null;
  if (band === 'preschool') return def.text.early ?? null;
  return null;
}

// ------------------------------------------------------------------ prepare

/** Which children a resource can be prepared for, and why the others can't. */
export function eligibleChildren(resource: ResponsibilityResource, ctx: FamilyContext) {
  const ok: string[] = [];
  const not: { memberId: string; name: string; reason: string }[] = [];
  for (const c of ctx.children) {
    const band = bandFor(c.stage);
    const needsSchool = resource.eligibility.suppressWhen.includes('not-in-school');
    if (!band) not.push({ memberId: c.id, name: c.name, reason: `${c.name} is under 3.` });
    else if (c.age !== null && c.age < resource.readiness.typicalAge.from - 1) not.push({ memberId: c.id, name: c.name, reason: `Usually a starting point from about age ${resource.readiness.typicalAge.from}.` });
    else if (needsSchool && !inSchool(ctx, c.id)) not.push({ memberId: c.id, name: c.name, reason: `Your family page doesn’t show ${c.name} in school.` });
    else ok.push(c.id);
  }
  return { ok, not };
}

export function prepareResource(input: PrepareInput): PreparedResource {
  const { resource, household, month, records, state } = input;
  // Saved means settled: a saved plan is rebuilt from its own snapshot, never from newer answers.
  const snapshot = state.snapshot ?? familySnapshot(input.profile ?? null);
  const ctx = familyContext(household.members, household.preferences as never, month, snapshot);
  const { ok, not } = eligibleChildren(resource, ctx);
  const chosen = state.memberIds.filter((id) => ok.includes(id));
  const children = chosen.map((id) => prepareChild(resource, ctx, records, state, id));
  const others = ok.filter((id) => !chosen.includes(id)).map((id) => ({ memberId: id, name: personOf(ctx, id)!.name, reason: 'Not on this plan. Add them if they’d use a sheet too.' }));
  return { resource, ctx, month, children, others, notOffered: not };
}

function prepareChild(resource: ResponsibilityResource, ctx: FamilyContext, records: readonly DevelopmentRecord[] | null, state: ResourceState, id: string): PreparedChild {
  const p = personOf(ctx, id)!;
  const band = bandFor(p.stage) ?? 'early';
  const edits = state.edits[id] ?? {};
  const record = recordFor(resource, records, id);
  const liveRecord = record && (record.status === 'active' || record.status === 'launched') ? record : null;
  const focus: MawlStage | null = liveRecord?.stage ?? state.focus[id] ?? null;
  const focusSource = liveRecord?.stage ? 'family-record' : state.focus[id] ? 'chosen-here' : null;
  const school = inSchool(ctx, id);
  const notes: string[] = [BAND_NOTE[band]];

  // The cue: her edit → the family's own words on the record → the first authored cue that fits this child.
  const fits = resource.cues.filter((c) => cueFor(ctx, c, id) === c);
  let cue = fits[0] ?? resource.cues[0];
  let cueSource: Provenance = 'suggested';
  if (liveRecord?.cue) { cue = liveRecord.cue; cueSource = 'family-record'; notes.push(`“${liveRecord.cue}” is the moment your family chose.`); }
  else notes.push(`“${cue}” is a starting idea. Change it to a moment that already happens every school night.`);
  if (edits.cue?.trim()) { cue = clip(edits.cue, LIMITS.cue); cueSource = 'your-edit'; }

  // Steps: authored for the band, then her family's activities, then her edits.
  const vars = { name: p.name };
  const steps: PreparedStep[] = [];
  for (const def of resource.steps) {
    const text = stepFor(def, band);
    if (!text) continue;
    if (def.school && !school) continue;
    if (def.perActivity) {
      const acts = activitiesOf(ctx, id).filter((a) => (def.perActivity as readonly string[]).includes(a.category));
      acts.forEach((a, i) => {
        const label = activityLabel(a);
        const filled = fill(text, { ...vars, activity: label, activityLower: label.toLowerCase() });
        if (!filled) return;
        const nights = a.days.length ? dayList(nightsBefore(a.days)) : '';
        steps.push({
          id: `${def.id}-${i}`, text: filled, icon: iconUrl(def.icon), chip: fill(def.chip, { activity: label }) ?? label, on: true,
          ...(nights ? { when: `Night before: ${nights}` } : {}), source: 'family-profile',
          note: a.days.length ? `${label} on ${dayList(a.days)}, from your family page.` : `${label}, from your family page (no days given, so no nights are printed).`,
        });
        notes.push(steps.at(-1)!.note!);
      });
      continue;
    }
    const filled = fill(text, vars);
    if (!filled) continue;
    steps.push({ id: def.id, text: filled, icon: iconUrl(def.icon), chip: def.chip, on: !def.defaultOff, ...(def.essential ? { essential: true } : {}), source: 'age-guidance', ...(def.offReason ? { note: def.offReason } : {}) });
  }
  for (const c of edits.custom ?? []) steps.push({ id: c.id, text: clip(c.text, LIMITS.step), icon: iconUrl('backpack'), chip: clip(c.text, 18), on: true, custom: true, source: 'your-edit' });
  for (const s of steps) {
    const e = edits.steps?.[s.id];
    if (e?.text?.trim()) { s.text = clip(e.text, LIMITS.step); s.source = 'your-edit'; }
    if (e?.on !== undefined) s.on = e.on;
    if (edits.smaller && !s.essential && !s.custom) s.on = false;
  }
  if (edits.order?.length) {
    const pos = new Map(edits.order.map((sid, i) => [sid, i]));
    steps.sort((a, b) => (pos.get(a.id) ?? 99) - (pos.get(b.id) ?? 99));
  }

  // Finish line, "if tomorrow is different" (Let them lead and Hand it over only), the door card.
  let finished = resource.finished[band];
  let finishedSource: Provenance = 'age-guidance';
  if (liveRecord?.finishLine && liveRecord.finishLine !== skillById(liveRecord.skillId)?.finishLine) { finished = liveRecord.finishLine; finishedSource = 'family-record'; }
  if (edits.finished?.trim()) { finished = clip(edits.finished, LIMITS.finished); finishedSource = 'your-edit'; }
  const leads = focus === 'watch' || focus === 'launch';
  const variation = resource.different[(liveRecord?.variationsPracticed ?? 0) % resource.different.length];
  const different = edits.different !== undefined ? (edits.different.trim() ? clip(edits.different, LIMITS.different) : null) : leads ? variation : null;
  const wantsCard = edits.doorCard ?? (resource.doorCard.bands.includes(band) && focus !== 'launch');
  const doorCard = wantsCard ? fill(resource.doorCard.text, { cue }) : null;

  // Already theirs: the family page names them as the one who takes care of the area (the resource's own categories).
  const categories = resource.intel.responsibilities.filter((x) => x.startsWith('category:')).map((x) => x.slice(9));
  const ownsArea = categories.some((c) => existingFor(ctx, c).owners.includes(id));
  const owns = ownsArea || record?.status === 'launched';
  if (owns) notes.push(record?.status === 'launched' ? `Your family handed this over to ${p.name}. It won’t be suggested again.` : `Your family page says ${p.name} already takes care of this.`);
  if (wishedFor(ctx, resource.growthItems).ids.includes(id)) notes.push(`You said you’d like ${p.name} to take this on.`);

  return {
    memberId: id, name: p.name, age: p.age, band, bandNote: BAND_NOTE[band], color: colorFor(ctx.colors, id),
    focus, focusSource, record, cue, cueSource, cueOptions: [...new Set([cue, ...fits])],
    support: focus ? fill(resource.focus[focus].support, vars) : null,
    steps, finished, finishedSource, different, doorCard, inSchool: school, alreadyOwned: owns, notes,
  };
}

export const printedSteps = (c: PreparedChild) => c.steps.filter((s) => s.on).slice(0, MAX_STEPS);

// ------------------------------------------------------------------ the parent guide and the meeting, filled

export interface PreparedGuide {
  title: string;
  why: string;
  names: string;
  ladder: { stage: MawlStage; label: string; text: string; who: { name: string; color: MemberColor }[] }[];
  thisWeek: { name: string; color: MemberColor; label: string; text: string }[];
  notSure: string | null;
  say: readonly string[];
  skip: readonly string[];
  setup: readonly string[];
  notWorking: readonly string[];
  handOverWhen: string;
  nextMeeting: readonly string[];
  safety?: string;
}

export function prepareGuide(plan: PreparedResource): PreparedGuide {
  const r = plan.resource;
  const names = nameList(plan.children.map((c) => c.name)) || 'your child';
  const stages: MawlStage[] = ['model', 'assist', 'watch', 'launch'];
  return {
    title: r.guide.title,
    why: fill(r.guide.why, { names }) ?? r.guide.why,
    names,
    ladder: stages.map((stage) => ({ stage, label: FOCUS_LABEL[stage], text: r.guide.ladder[stage], who: plan.children.filter((c) => c.focus === stage).map((c) => ({ name: c.name, color: c.color })) })),
    thisWeek: plan.children.filter((c) => c.focus).map((c) => ({ name: c.name, color: c.color, label: FOCUS_LABEL[c.focus!], text: fill(r.focus[c.focus!].thisWeek, { name: c.name }) ?? '' })),
    notSure: plan.children.some((c) => !c.focus) ? r.guide.notSure : null,
    say: r.guide.say, skip: r.guide.skip, setup: r.guide.setup, notWorking: r.guide.notWorking,
    handOverWhen: r.guide.handOverWhen, nextMeeting: r.guide.nextMeeting,
    ...(r.safety ? { safety: r.safety.note } : {}),
  };
}

export interface PreparedMeeting {
  focus: { title: string; text: string; why: string | null };
  talk: string[];
  parts: { name: string | null; color?: MemberColor; text: string }[];
  practice: string;
  agree: string;
}

export function prepareMeeting(plan: PreparedResource): PreparedMeeting {
  const r = plan.resource.meeting;
  const priority = plan.ctx.snapshot?.priority;
  const talk = [...r.talk];
  for (const c of plan.children) {
    for (const a of activitiesOf(plan.ctx, c.memberId).filter((x) => ['sports', 'lessons', 'clubs'].includes(x.category) && x.days.length)) {
      const label = activityLabel(a);
      const q = fill(r.talkActivity, { name: c.name, activityLower: label.toLowerCase(), days: dayList(a.days) });
      if (q) talk.push(q);
    }
  }
  const onSheet = new Set(plan.children.map((c) => c.memberId));
  const parts: PreparedMeeting['parts'] = plan.children.map((c) => ({ name: c.name, color: c.color, text: fill(r.partChild, { name: c.name, cue: c.cue.charAt(0).toLowerCase() + c.cue.slice(1) })! }));
  parts.push({ name: null, text: r.partGrownUps });
  for (const k of plan.ctx.children.filter((c) => !onSheet.has(c.id) && (c.age ?? 3) >= 3)) {
    parts.push({ name: k.name, color: colorFor(plan.ctx.colors, k.id), text: fill(r.partOthers, { name: k.name })! });
  }
  return { focus: { title: r.focus.title, text: r.focus.text, why: priority ? r.whyByPriority[priority] ?? null : null }, talk: talk.slice(0, 4), parts, practice: r.practice, agree: r.agree };
}

// ------------------------------------------------------------------ approval

/** What prints, and nothing else: approval is checked against it. */
export function fingerprint(plan: PreparedResource): string {
  return JSON.stringify([plan.resource.id, plan.resource.version, plan.children.map((c) => [c.memberId, c.color.hex, c.cue, c.support, printedSteps(c).map((s) => [s.text, s.icon, s.when ?? '']), c.finished, c.different, c.doorCard, c.focus])]);
}

/** The icons a resource uses, for preloading before print. */
export const iconsOf = (plan: PreparedResource) => [...new Set(plan.children.flatMap((c) => printedSteps(c).map((s) => s.icon)))];
export type { IconId };
