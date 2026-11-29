/**
 * Responsibility resources: the definition, the shared preparer, recommendations and follow-through
 * (docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md). Covers the AGENTS.md cases: minimal intake, age/ability
 * variation, prolonged Watch, rejection and family override, plus "never invent" and the no-rewards/no-template rules.
 */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resourceById, resourceProblems, responsibilityResources } from '../src/data/responsibility-resources';
import { readyForTomorrow as R } from '../src/data/responsibility-resources/ready-for-tomorrow';
import { sampleHouseholds } from '../src/data/club/samples';
import { buildDevelopmentPlan } from '../src/lib/family-development/engine';
import type { DevelopmentRecord } from '../src/lib/family-development/records';
import { familyContext, familySnapshot } from '../src/lib/club/personalize/family';
import { dayList, fill, fingerprint, freshState, isResourceState, nightsBefore, prepareGuide, prepareMeeting, prepareResource, printedSteps, type ResourceState } from '../src/lib/responsibility-resources/prepare';
import { resourceForStep } from '../src/lib/responsibility-resources/recommend';
import { followState, sheetAdvice } from '../src/lib/responsibility-resources/follow-up';
import type { FamilyProfile } from '../src/lib/club/family-profile';
import type { Household } from '../src/lib/club/profile';

const rivera = sampleHouseholds.find((s) => s.id === 'rivera')!;
const SOFIA = 'sample-rivera-sofia', MATEO = 'sample-rivera-mateo', ELENA = 'sample-rivera-elena';
const MONTH = '2026-12';

const record = (over: Partial<DevelopmentRecord>): DevelopmentRecord => ({
  id: 'r1', memberId: SOFIA, skillId: 'school-bag', title: 'Pack my backpack', stage: 'assist', status: 'active', variationsPracticed: 0,
  category: 'school-prep', agreementLive: true, libraryVersion: 1, revision: 1, history: [], ...over,
});

const prep = (state: ResourceState, opts: { household?: Household; profile?: FamilyProfile | null; records?: DevelopmentRecord[] | null } = {}) =>
  prepareResource({ resource: R, household: opts.household ?? rivera.household, profile: opts.profile === undefined ? rivera.profile : opts.profile, month: MONTH, records: opts.records === undefined ? [] : opts.records, state });

const textOf = (plan: ReturnType<typeof prep>) => JSON.stringify(plan.children.map((c) => [c.cue, c.support, printedSteps(c).map((s) => s.text + (s.when ?? '')), c.finished, c.different, c.doorCard]));

describe('the definition', () => {
  it('passes every authoring check, with icons that exist on disk', () => {
    for (const r of responsibilityResources) expect(resourceProblems(r, (p) => existsSync(`public${p}`))).toEqual([]);
    expect(resourceById('ready-for-tomorrow')).toBe(R);
  });
  it('catches template coaching, pronouns, rewards and unknown tokens', () => {
    const bad = { ...R, guide: { ...R.guide, ladder: { ...R.guide.ladder, model: 'Show how to pack my backpack and point out the finish line.' } }, motto: 'Earn a reward when {pet} helps her' };
    const problems = resourceProblems(bad).join('\n');
    expect(problems).toMatch(/template/);
    expect(problems).toMatch(/reward/);
    expect(problems).toMatch(/\\bher\\b/);
    expect(problems).toMatch(/\{pet\}/);
  });
});

describe('preparing for the Rivera family', () => {
  const both = { ...freshState(R, [SOFIA, MATEO]), focus: { [SOFIA]: 'watch' as const, [MATEO]: 'assist' as const } };
  const plan = prep(both);
  const [sofia, mateo] = plan.children;

  it('adapts content, not just the name: wording, steps, pictures and coaching differ by readiness', () => {
    expect([sofia.age, sofia.band, mateo.age, mateo.band]).toEqual([10, 'middle', 7, 'early']);
    const s = printedSteps(sofia).map((x) => x.id), m = printedSteps(mateo).map((x) => x.id);
    expect(s).toContain('check-tomorrow');
    expect(m).not.toContain('check-tomorrow');
    expect(s.length).toBeGreaterThan(m.length);
    expect(sofia.finished).not.toBe(mateo.finished);
    expect(sofia.support).toMatch(/on my own/);
    expect(mateo.support).toMatch(/together/);
    expect(sofia.different).toBeTruthy(); // Let them lead: a different kind of night
    expect(mateo.different).toBeNull();
    expect(mateo.doorCard).toMatch(/by the door/); // the cut-out card for younger children
    expect(sofia.doorCard).toBeNull();
    expect(sofia.color.hex).not.toBe(mateo.color.hex);
  });

  it('uses her family page for activities, and the nights before their days', () => {
    const soccer = printedSteps(sofia).find((x) => x.id.startsWith('activity'))!;
    expect(soccer.text).toMatch(/Soccer/);
    expect(soccer.when).toBe('Night before: Mon & Wed'); // soccer Tue & Thu
    expect(printedSteps(mateo).some((x) => x.id.startsWith('activity'))).toBe(false); // Mateo has no activity
  });

  it('never invents: lunch starts off, no sport without an activity, no school step outside school', () => {
    expect(sofia.steps.find((x) => x.id === 'lunch')!.on).toBe(false);
    const noProfile = prep(freshState(R, [SOFIA, MATEO]), { profile: null });
    expect(noProfile.children.every((c) => !c.steps.some((x) => x.id.startsWith('activity')))).toBe(true);
    const home: Household = { ...rivera.household, preferences: { ...rivera.household.preferences, school: 'homeschool' } as never };
    const hs = prep(freshState(R, [SOFIA, MATEO]), { household: home, profile: null });
    expect(hs.children).toEqual([]);
    expect(hs.notOffered.map((n) => n.reason).join(' ')).toMatch(/in school/);
  });

  it('is not offered to Elena (4, not in school), and says why', () => {
    expect(plan.notOffered.find((n) => n.memberId === ELENA)?.reason).toBeTruthy();
    expect(prep(freshState(R, [ELENA])).children).toEqual([]);
  });

  it('with no stage recorded or chosen, prints no stage line and the guide shows the whole ladder', () => {
    const p = prep(freshState(R, [SOFIA]));
    expect(p.children[0].focus).toBeNull();
    expect(p.children[0].support).toBeNull();
    expect(prepareGuide(p).notSure).toBeTruthy();
  });

  it('a recorded stage, cue and finish line (the family’s words) win over age and page choices', () => {
    const rec = record({ stage: 'model', cue: 'After bath', finishLine: 'Bag on the blue hook.' });
    const p = prep({ ...freshState(R, [SOFIA]), focus: { [SOFIA]: 'launch' } }, { records: [rec] });
    expect(p.children[0].focus).toBe('model');
    expect(p.children[0].focusSource).toBe('family-record');
    expect(p.children[0].cue).toBe('After bath');
    expect(p.children[0].finished).toBe('Bag on the blue hook.');
  });

  it('her edits survive and restore puts back the prepared plan', () => {
    const edited: ResourceState = { ...both, edits: { [SOFIA]: { cue: 'After homework', steps: { 'water-bottle': { on: false }, homework: { text: 'Planner and folder in my bag.' } }, custom: [{ id: 'c1', text: 'Library book on Fridays.' }], finished: 'Bag by the stairs.' } } };
    const p = prep(edited).children[0];
    expect(p.cue).toBe('After homework');
    expect(printedSteps(p).map((x) => x.text)).toContain('Planner and folder in my bag.');
    expect(printedSteps(p).map((x) => x.text)).toContain('Library book on Fridays.');
    expect(printedSteps(p).some((x) => x.id === 'water-bottle')).toBe(false);
    expect(p.finished).toBe('Bag by the stairs.');
    expect(fingerprint(prep({ ...edited, edits: {} }))).toBe(fingerprint(plan));
  });

  it('"Make it smaller" keeps only the essential steps', () => {
    const p = prep({ ...both, edits: { [MATEO]: { smaller: true } } }).children[1];
    expect(printedSteps(p).map((x) => x.id)).toEqual(['homework', 'by-the-door']);
  });

  it('approval follows only what prints', () => {
    const a = fingerprint(plan);
    expect(fingerprint(prep({ ...both, edits: { [SOFIA]: { steps: { lunch: { on: false } } } } }))).toBe(a); // already off
    expect(fingerprint(prep({ ...both, edits: { [SOFIA]: { cue: 'After homework' } } }))).not.toBe(a);
  });

  it('saved means settled: a saved snapshot is used instead of newer answers', () => {
    const snap = familySnapshot({ ...rivera.profile!, activities: [] })!;
    const p = prep({ ...both, snapshot: snap });
    expect(p.children[0].steps.some((x) => x.id.startsWith('activity'))).toBe(false);
    expect(isResourceState(both)).toBe(true);
  });

  it('two children: one guide, one meeting, everyone named with their part; no guessed pronouns', () => {
    const g = prepareGuide(plan);
    expect(g.thisWeek.map((t) => [t.name, t.label])).toEqual([['Sofia', 'Let them lead'], ['Mateo', 'Do it together']]);
    expect(g.ladder.find((l) => l.stage === 'watch')!.who.map((w) => w.name)).toEqual(['Sofia']);
    const m = prepareMeeting(plan);
    expect(m.focus.why).toMatch(/evenings/); // her priority
    expect(m.talk.join(' ')).toMatch(/Sofia has soccer on Tue & Thu/);
    expect(m.parts.map((x) => x.name)).toEqual(['Sofia', 'Mateo', null, 'Elena']);
    const all = JSON.stringify([g, m, textOf(plan)]);
    expect(all).not.toMatch(/\b(he|she|his|her|him|Mom|Dad)\b/);
    expect(all).not.toMatch(/\{\w+\}/);
  });

  it('a child with no birth year gets the simpler wording, never more', () => {
    const h: Household = { ...rivera.household, members: rivera.household.members.map((m) => (m.id === SOFIA ? { ...m, birthYear: undefined, birthMonth: undefined } : m)) };
    expect(prep(freshState(R, [SOFIA]), { household: h }).children[0].band).toBe('early');
  });
});

describe('helpers', () => {
  it('fills only what it has', () => {
    expect(fill('{name} packs', { name: 'Ana' })).toBe('Ana packs');
    expect(fill('{activity} tomorrow', {})).toBeNull();
    expect(dayList([2, 4])).toBe('Tue & Thu');
    expect(dayList(nightsBefore([1, 3, 5]))).toBe('Tue, Thu & Sun'); // Monday-first, the house order
  });
});

describe('recommendations ride on the engine, never ahead of it', () => {
  const ctx = familyContext(rivera.household.members, rivera.household.preferences as never, MONTH, familySnapshot(rivera.profile));
  const plan = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: [], today: '2026-12-01' });
  const step = (id: string) => plan.people.find((p) => p.memberId === id)!.step;

  it('attaches Ready for Tomorrow to the engine’s step for Sofia, with the engine’s reason first', () => {
    const offer = resourceForStep(step(SOFIA), SOFIA, ctx)!;
    expect(offer.resource.id).toBe('ready-for-tomorrow');
    expect(offer.why[0]).toMatch(/You said you’d like Sofia/);
  });
  it('offers nothing where the engine chose another skill (Mateo) or nothing at all (Elena)', () => {
    expect(resourceForStep(step(MATEO), MATEO, ctx)).toBeNull();
    expect(resourceForStep(step(ELENA), ELENA, ctx)).toBeNull();
  });
  it('dismissed and launched skills: the engine never suggests them, and a launched check-in gets no resource', () => {
    const dismissed = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: [record({ status: 'dismissed', stage: null })], today: '2026-12-01' });
    expect(resourceForStep(dismissed.people.find((p) => p.memberId === SOFIA)!.step, SOFIA, ctx)?.resource.id).not.toBe('ready-for-tomorrow');
    const launched = record({ stage: 'launch', status: 'launched', lastCheckInOn: '2026-10-01' });
    const p = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: [launched], today: '2026-12-01' });
    expect(resourceForStep(p.people.find((x) => x.memberId === SOFIA)!.step, SOFIA, ctx)).toBeNull();
  });
  it('never offers it after the family handed over or set aside any of its skills (even if the engine suggests the foundation)', () => {
    const launchedSuccessor = record({ skillId: 'school-day-prep', stage: 'launch', status: 'launched', lastCheckInOn: '2026-11-20' });
    const p = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: [launchedSuccessor], today: '2026-12-01' });
    const s = p.people.find((x) => x.memberId === SOFIA)!.step;
    expect(resourceForStep(s, SOFIA, ctx, [launchedSuccessor])).toBeNull();
    const paused = record({ status: 'paused' });
    expect(resourceForStep(step(SOFIA), SOFIA, ctx, [paused])).toBeNull();
  });
  it('after "not yet", offers the smaller sheet', () => {
    const hard = record({ stage: 'watch', lastSignal: 'consistency', lastValue: 'not-yet', lastCheckInOn: '2026-11-20' });
    const p = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: [hard], today: '2026-12-01' });
    expect(resourceForStep(p.people.find((x) => x.memberId === SOFIA)!.step, SOFIA, ctx, [hard])?.open).toBe('smaller');
  });
  it('fails safe when records can’t be read', () => {
    const p = buildDevelopmentPlan({ household: rivera.household, profile: rivera.profile, records: null, today: '2026-12-01' });
    expect(p.people.every((x) => resourceForStep(x.step, x.memberId, ctx, null) === null)).toBe(true);
  });
});

describe('follow-through reads the development record (no new vocabulary)', () => {
  it('maps the five states', () => {
    expect(followState(null)).toBe('suggested');
    expect(followState(record({}))).toBe('agreed');
    expect(followState(record({ lastCheckInOn: '2026-11-20', lastValue: 'strong' }))).toBe('practicing');
    expect(followState(record({ lastCheckInOn: '2026-11-20', lastValue: 'partial' }))).toBe('needs-support');
    expect(followState(record({ status: 'launched', stage: 'launch' }))).toBe('owned');
    expect(followState(record({ status: 'dismissed', stage: null }))).toBe('set-aside');
  });
  it('prolonged Watch is fine; advice never changes a stage', () => {
    const watch = record({ stage: 'watch', lastCheckInOn: '2026-11-20', lastValue: 'strong' });
    expect(sheetAdvice(watch).kind).toBe('different-night');
    expect(sheetAdvice(record({ status: 'launched', stage: 'launch' })).kind).toBe('retire');
    const twice = record({ stage: 'assist', lastValue: 'not-yet', lastCheckInOn: '2026-11-27', history: [
      { decision: 'check-in', fromStage: 'assist', toStage: 'assist', fromStatus: 'active', toStatus: 'active', value: 'partial', variationPracticed: false, decidedAt: '2026-11-20' },
      { decision: 'check-in', fromStage: 'assist', toStage: 'assist', fromStatus: 'active', toStatus: 'active', value: 'not-yet', variationPracticed: false, decidedAt: '2026-11-27' },
    ] });
    expect(sheetAdvice(twice).text).toMatch(/Two hard weeks/);
  });
});

// ------------------------------------------------------------------ right-sized supports (blueprint §16–17)
import { chooseSupport, gapFor, NEEDS } from '../src/lib/responsibility-resources/support';
import { cardForSkill, deckAgreesWithSkills, DECK } from '../src/lib/responsibility-resources/cards';

describe('choosing the support from the need', () => {
  const both = { ...freshState(R, [SOFIA, MATEO]) };
  const plan = prep(both);
  const [sofia, mateo] = plan.children;
  const choose = (child = sofia, over: Partial<Parameters<typeof chooseSupport>[0]> = {}) => chooseSupport({ resource: R, child, record: null, ...over });

  it('knows nothing → no printable, asks the one question', () => {
    const c = choose();
    expect(c.gap).toBe('unknown');
    expect(c.supports).toEqual(['coaching']);
    expect(c.ask).toBe(true);
  });
  it('learning how → the existing Responsibility Card; a younger child with several steps also gets the Routine Chart', () => {
    const older = choose(sofia, { need: 'learning-how' });
    expect(older.supports).toEqual(['responsibility-card']);
    expect(older.card?.deckId).toBe(25);
    const younger = choose(mateo, { need: 'learning-how' });
    expect(younger.supports).toEqual(['responsibility-card', 'routine-chart']);
    expect(younger.purpose).toBe('teaching');
  });
  it('forgets to start → one quarter-sheet Habit Card, placed where it happens', () => {
    const c = choose(sofia, { need: 'forgets-to-start' });
    expect(c.supports).toEqual(['habit-card']);
    expect(c.outcome).toBe('habit');
    expect(c.placement).toBeTruthy();
  });
  it('stops short → the definition of done goes on the card, not a second card; an existing card is updated', () => {
    expect(choose(sofia, { need: 'stops-short' }).supports).toEqual(['habit-card']);
    expect(choose(sofia, { need: 'stops-short', existing: ['habit-card'] }).supports).toEqual(['keep-existing']);
  });
  it('one thing forgotten → a Checkpoint Reminder for exactly that (Sofia’s soccer things)', () => {
    const c = choose(sofia, { need: 'one-thing' });
    expect(c.supports).toEqual(['checkpoint']);
    expect(c.step).toMatch(/^activity/);
    expect(c.why.join(' ')).toMatch(/soccer/i);
  });
  it('owned → nothing new, and a reminder that still helps can stay', () => {
    const owned = record({ stage: 'launch', status: 'launched' });
    expect(choose(sofia, { record: owned }).supports).toEqual(['nothing-new']);
    expect(choose(sofia, { record: owned, existing: ['habit-card'] }).supports).toEqual(['keep-existing']);
  });
  it('talk is enough → no printable; coordinating → the Family Rhythm, not a new chart', () => {
    expect(choose(sofia, { need: 'talk-is-enough' }).supports).toEqual(['coaching']);
    expect(choose(sofia, { need: 'coordinating' }).supports).toEqual(['family-rhythm']);
  });
  it('reads the gap from the family’s records only, never from age', () => {
    expect(gapFor(record({ stage: 'watch', lastSignal: 'consistency', lastValue: 'partial', lastCheckInOn: '2026-11-20' })).gap).toBe('habit');
    expect(gapFor(record({ stage: 'watch', lastSignal: 'performance', lastValue: 'not-yet', lastCheckInOn: '2026-11-20' })).gap).toBe('skill');
    expect(gapFor(record({ stage: 'watch', lastSignal: 'ownership', lastValue: 'partial', lastCheckInOn: '2026-11-20' })).gap).toBe('finish');
    expect(gapFor(record({ stage: 'assist' })).gap).toBe('skill');
    expect(gapFor(record({ stage: 'watch' })).gap).toBe('unknown');
    expect(gapFor(null, 'forgets-to-start').basis).toBe('family-answer');
  });
  it('never recommends more than two physical items, and always says why', () => {
    for (const n of NEEDS) for (const child of [sofia, mateo]) {
      const c = choose(child, { need: n.id });
      expect(c.supports.length).toBeLessThanOrEqual(2);
      expect(c.why.length).toBeGreaterThan(1);
      expect(c.review).toBeTruthy();
    }
  });
});

describe('Responsibility Card crosswalk', () => {
  it('agrees with the engine’s reviewed card-illustration crosswalk', () => {
    expect(deckAgreesWithSkills()).toBe(true);
    expect(DECK).toHaveLength(21);
    expect(cardForSkill('school-bag')?.deckId).toBe(25);
    expect(cardForSkill('evening-rhythm')).toBeNull();
  });
});
