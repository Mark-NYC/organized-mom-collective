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

// ------------------------------------------------------------------ round 4: intelligence, adaptation, simulation, teams
import { decide, type AdaptInput } from '../src/lib/responsibility-resources/adapt';
import { runScenario } from '../src/lib/responsibility-resources/simulate';
import { SCENARIOS } from '../src/data/responsibility-resources/scenarios';
import { roomReset } from '../src/data/responsibility-resources/room-reset';
import { kitchenTeam } from '../src/data/responsibility-resources/kitchen-team';
import { parker, ANDREW } from '../src/data/responsibility-resources/lab-families';
import { proposeTeam, teamMoment } from '../src/lib/responsibility-resources/team';
import { questionFor } from '../src/lib/responsibility-resources/support';
import { FORMATS } from '../src/lib/responsibility-resources/types';
import { rhythmView } from '../src/lib/club/engines/family-rhythm';

const andrewPlan = (records: DevelopmentRecord[] = [], edits = {}) => prepareResource({ resource: roomReset, household: parker.household, profile: parker.profile, month: '2027-01', records, state: { ...freshState(roomReset, [ANDREW]), edits } });
const ev = (value: 'strong' | 'partial' | 'not-yet', on: string, stage: 'watch' | 'assist' | 'launch' = 'watch') => ({ decision: 'check-in' as const, fromStage: stage, toStage: stage, fromStatus: (stage === 'launch' ? 'launched' : 'active') as 'active', toStatus: (stage === 'launch' ? 'launched' : 'active') as 'active', signal: 'consistency' as const, value, variationPracticed: false, decidedAt: on });

describe('the six locked formats', () => {
  it('are exactly six, each with its promise', () => {
    expect(Object.keys(FORMATS)).toEqual(['responsibility-card', 'routine-chart', 'habit-card', 'small-reminder', 'family-rhythm', 'habit-builder']);
    expect(Object.values(FORMATS).map((f) => f.promise)).toEqual(['Teach me how.', 'Help me remember the sequence.', 'Help me do it independently.', 'Help me remember one thing.', 'Help us work together.', 'Help us establish or repair a habit.']);
  });
});

describe('Room Reset for Andrew, 8: one responsibility, five problems, five supports', () => {
  const andrew = andrewPlan().children[0];
  const pick = (need: Parameters<typeof chooseSupport>[0]['need'], over = {}) => chooseSupport({ resource: roomReset, child: andrew, record: null, need, ...over });
  it('prepares from the family page: 8, younger wording, after breakfast, a concrete finish', () => {
    expect([andrew.age, andrew.band, andrew.cue]).toEqual([8, 'early', 'After breakfast']);
    expect(andrew.finished).toBe('I can walk to my bed without stepping on anything.');
    expect(andrew.notes.join(' ')).toMatch(/You said you’d like Andrew/);
  });
  it('doesn’t know how → the cards that cover it (by title only) and a Routine Chart', () => {
    const c = pick('learning-how');
    expect(c.supports).toEqual(['responsibility-card', 'routine-chart']);
    expect([28, 29, 30]).toContain(c.card?.deckId);
  });
  it('forgets to start → one Habit Card; starts but doesn’t finish → the same card, done-focused', () => {
    expect(pick('forgets-to-start').supports).toEqual(['habit-card']);
    expect(pick('stops-short').supports).toEqual(['habit-card']);
    expect(pick('stops-short', { existing: ['habit-card'] }).supports).toEqual(['keep-existing']);
  });
  it('forgets one thing → a Checkpoint for exactly that step', () => {
    const c = pick('one-thing', { forgottenStep: 'hamper' });
    expect(c.supports).toEqual(['checkpoint']);
    expect(c.step).toBe('hamper');
  });
  it('no place for things → set it up first, then cues where things live (not a motivation problem)', () => {
    const c = pick('no-place');
    expect(c.supports).toEqual(['place-cues']);
    expect(c.setup?.length).toBeGreaterThan(0);
  });
  it('does it independently → nothing new; a card that helps can stay', () => {
    const owned = record({ memberId: ANDREW, skillId: 'floor', stage: 'launch', status: 'launched' });
    expect(pick(null, { record: owned }).supports).toEqual(['nothing-new']);
    expect(pick(null, { record: owned, existing: ['habit-card'] }).supports).toEqual(['keep-existing']);
  });
  it('asks one natural, skippable question with two or three answers', () => {
    const q = questionFor(roomReset, 'Andrew');
    expect(q.text).toBe('Is Andrew forgetting to tidy the room, or still learning what a tidy room looks like?');
    expect(q.answers.length).toBeGreaterThanOrEqual(2);
  });
});

describe('adaptive rules: the engine knows when to step back', () => {
  const andrew = andrewPlan().children[0];
  const base = (over: Partial<AdaptInput> = {}): AdaptInput => ({ resource: roomReset, child: andrew, record: record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', cue: 'After breakfast' }), need: 'forgets-to-start', inPlace: [{ kind: 'habit-card', since: '2026-12-01', purpose: 'ongoing' }], otherFocus: 0, family: { paused: false, changedOn: null }, today: '2027-01-12', ...over });
  it('silence is not evidence: no answer → nothing changes, nothing in the meeting', () => {
    const d = decide(base());
    expect(d.action).toBe('keep');
    expect(d.meeting).toBeNull();
    expect(d.print).toEqual([]);
  });
  it('never replaces a working support; one hard week isn’t a pattern', () => {
    const r = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('strong', '2027-01-05'), ev('partial', '2027-01-12')] });
    expect(decide(base({ record: r })).action).toBe('keep');
    const good = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('strong', '2027-01-05'), ev('strong', '2027-01-12')] });
    expect(decide(base({ record: good })).print).toEqual([]);
  });
  it('adjusts only after two consecutive hard weeks with a support up two weeks, smallest change first', () => {
    const r = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('partial', '2027-01-05'), ev('not-yet', '2027-01-12')] });
    const d = decide(base({ record: r }));
    expect(d.action).toBe('adjust');
    expect(d.why.join(' ')).toMatch(/different moment|fewer steps/);
    const fresh = decide(base({ record: r, inPlace: [{ kind: 'habit-card', since: '2027-01-08', purpose: 'ongoing' }] }));
    expect(fresh.action).not.toBe('adjust');
  });
  it('a pause between hard weeks breaks the pattern', () => {
    const r = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('partial', '2026-12-15'), ev('partial', '2027-01-12')] });
    expect(decide(base({ record: r })).action).toBe('keep');
  });
  it('paused family: nothing new, no questions, supports stay', () => {
    const d = decide(base({ family: { paused: true, changedOn: null } }));
    expect([d.action, d.meeting, d.today, d.print.length, d.stays.length]).toEqual(['paused', null, null, 0, 1]);
  });
  it('owned: nothing and nothing on Today, until meaningful new evidence (offered, never reset)', () => {
    const owned = record({ memberId: ANDREW, skillId: 'floor', stage: 'launch', status: 'launched', history: [{ decision: 'advance', fromStage: 'watch', toStage: 'launch', fromStatus: 'active', toStatus: 'launched', variationPracticed: false, decidedAt: '2026-12-01' }] });
    const quiet = decide(base({ record: owned, need: null }));
    expect([quiet.action, quiet.meeting, quiet.today]).toEqual(['nothing', null, null]);
    const harder = { ...owned, history: [...owned.history, ev('partial', '2027-01-12', 'launch')] };
    const d = decide(base({ record: harder, need: null, family: { paused: false, changedOn: '2027-01-05' } }));
    expect(d.action).toBe('revisit');
    expect(d.meeting).toMatch(/schedule changed/);
    expect(harder.status).toBe('launched');
  });
  it('one focus per child by default, with a family override', () => {
    const r = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('partial', '2027-01-12')] });
    expect(decide(base({ record: r, inPlace: [], otherFocus: 1 })).action).toBe('wait-focus');
    expect(decide(base({ record: r, inPlace: [], otherFocus: 1, requested: true })).action).toBe('start');
  });
  it('asks the gap only when a decision depends on it, and conflicting views hold', () => {
    const r = record({ memberId: ANDREW, skillId: 'floor', stage: 'watch', history: [ev('partial', '2027-01-12')] });
    expect(decide(base({ record: r, inPlace: [], need: null })).action).toBe('ask');
    expect(decide(base({ record: r, conflicting: true })).action).toBe('hold');
  });
});

describe('eight weeks: silence, setbacks and stepping back', () => {
  const run = (id: string) => runScenario(SCENARIOS.find((s) => s.id === id)!);
  it('never prints because time passed: all-silent weeks print nothing and say nothing', () => {
    const sc = { ...SCENARIOS.find((s) => s.id === 'gradual')!, weeks: Array.from({ length: 8 }, () => ({ [ANDREW]: { answer: 'none' as const, event: 'none' as const } })) };
    const weeks = runScenario(sc);
    expect(weeks.every((w) => w.quiet && !w.printed.length)).toBe(true);
  });
  it('gradual independence: handed over by the family, then quiet, the card stays', () => {
    const weeks = run('gradual');
    expect(weeks[5].children[0].followLabel).toBe('Independently owned');
    expect(weeks.slice(5).every((w) => w.quiet && !w.today.length)).toBe(true);
    expect(weeks[7].stays).toContain('Andrew: Habit Card');
  });
  it('struggling: adjusts after a pattern, prints only after the family names a setup problem, holds on disagreement', () => {
    const weeks = run('struggling');
    expect(weeks.some((w) => w.children[0].decision.action === 'adjust')).toBe(true);
    expect(weeks[5].printed).toContain('Andrew: Environmental Cues');
    expect(weeks[7].children[0].decision.action).toBe('hold');
  });
  it('a permanent cue is never retired', () => {
    expect(run('cue').every((w) => !w.retired.length && w.children[0].inPlace.some((p) => p.kind === 'checkpoint'))).toBe(true);
  });
  it('two children, two supports; Mateo’s chart is swapped only as an offer', () => {
    const weeks = run('two');
    expect(weeks[0].children.map((c) => c.inPlace.map((p) => p.kind))).toEqual([['habit-card'], ['responsibility-card', 'routine-chart']]);
    expect(weeks[2].retired).toEqual(['Mateo: Routine Chart']);
    const declined = runScenario(SCENARIOS.find((s) => s.id === 'two')!, [{}, {}, { 'sample-rivera-mateo': { event: 'decline' } }]);
    expect(declined[2].retired).toEqual([]);
  });
  it('a pause is respected, and the hard weeks around it aren’t read as a pattern', () => {
    const weeks = run('pause');
    expect(weeks.slice(2, 5).every((w) => w.paused && w.quiet && !w.today.length)).toBe(true);
    expect(weeks[5].children[0].decision.action).toBe('keep');
  });
  it('a schedule change brings an owned job back only as an offer, after the family says it’s harder', () => {
    const weeks = run('change');
    expect(weeks.slice(0, 3).every((w) => w.quiet)).toBe(true);
    expect(weeks[3].children[0].decision.action).toBe('revisit');
    expect(weeks[4].printed).toEqual(['Sofia: Checkpoint']);
    expect(weeks.every((w) => w.children[0].followLabel === 'Independently owned')).toBe(true);
  });
  it('quiet weeks: no new intervention for the whole stretch', () => {
    expect(run('quiet').every((w) => !w.printed.length)).toBe(true);
  });
});

describe('After-Dinner Kitchen Team updates the existing Family Rhythm', () => {
  const members = rivera.household.members as never;
  const prefs = rivera.household.preferences as never;
  const state = { v: 3 as const, profile: familySnapshot(rivera.profile)!, month: '2027-01' };
  it('keeps every part already there and gives everyone without one a part that fits them', () => {
    const before = teamMoment(state, members, prefs, kitchenTeam)!;
    const { state: next, changes } = proposeTeam(state, members, prefs, kitchenTeam);
    const after = teamMoment(next, members, prefs, kitchenTeam)!;
    expect(changes.filter((c) => c.kind === 'kept').length).toBe(before.parts.reduce((n, p) => n + p.owners.length, 0));
    const owners = new Set(after.parts.flatMap((p) => p.owners.map((o) => o.name)));
    expect(owners.size).toBeGreaterThan(new Set(before.parts.flatMap((p) => p.owners.map((o) => o.name))).size);
    expect(after.finish).toMatch(/\.$/);
    for (const c of changes.filter((x) => x.kind === 'added')) expect(c.done).toBeTruthy();
  });
  it('is the same data model: one rhythm, one After Dinner moment, no second chart', () => {
    const { state: next } = proposeTeam(state, members, prefs, kitchenTeam);
    const v = rhythmView(next, members, prefs);
    expect(v.moments.filter((m) => m.anchor === 'dinner')).toHaveLength(1);
    expect(proposeTeam(next, members, prefs, kitchenTeam).changes.filter((c) => c.kind === 'added')).toHaveLength(0);
  });
  it('never gives a child an adult job or one below its age', () => {
    const { state: next } = proposeTeam(state, members, prefs, kitchenTeam);
    const v = rhythmView(next, members, prefs);
    const dinner = v.moments.find((m) => m.anchor === 'dinner')!;
    for (const p of dinner.parts) for (const o of p.owners) {
      const person = v.people.find((x) => x.id === o.id)!;
      if (!person.adult && p.job) expect((person.age ?? 0)).toBeGreaterThanOrEqual(jobMin(p.job));
    }
  });
});
import { jobById } from '../src/lib/club/engines/family-rhythm';
const jobMin = (id: string) => jobById(id)?.minAge ?? 0;

// ------------------------------------------------------------------ round 5: developmental outcomes
import { outcomes } from '../src/lib/responsibility-resources/simulate';

describe('developmental outcomes across every scenario', () => {
  const all = SCENARIOS.map((sc) => ({ sc, o: outcomes(sc, runScenario(sc)) }));
  it('never removes a working support, never acts during a pause, never exceeds capacity, never piles up paper', () => {
    for (const { sc, o } of all) {
      expect(o.workingRemoved, sc.id).toBe(0);
      expect(o.pauseViolations, sc.id).toBe(0);
      expect(o.capacityViolations, sc.id).toBe(0);
      expect(o.peakPerChild, sc.id).toBeLessThanOrEqual(2);
      expect(o.printed, sc.id).toBeLessThanOrEqual(3);
    }
  });
  it('the app steps back where the child succeeds', () => {
    for (const id of ['gradual', 'cue', 'two', 'retire']) expect(all.find((x) => x.sc.id === id)!.o.involvementChange, id).toBeLessThan(0);
    for (const id of ['gradual', 'cue', 'retire']) expect(all.find((x) => x.sc.id === id)!.o.independence[0].to, id).toBe('Independently owned');
  });
  it('stays involved where the child is struggling, and quiet where nothing is needed', () => {
    expect(all.find((x) => x.sc.id === 'struggling')!.o.involvementChange).toBeGreaterThanOrEqual(0);
    expect(all.find((x) => x.sc.id === 'quiet')!.o.printed).toBe(0);
    expect(all.find((x) => x.sc.id === 'quiet')!.o.quietWeeks).toBe(8);
  });
  it('a working Habit Card keeps Today clear: the card is the reminder', () => {
    const quiet = runScenario(SCENARIOS.find((s) => s.id === 'quiet')!);
    expect(quiet.filter((w) => w.today.length).length).toBeLessThanOrEqual(1);
  });
  it('retires a teaching support once the child owns it (offered once), and keeps it while it’s working', () => {
    const r = runScenario(SCENARIOS.find((s) => s.id === 'retire')!);
    expect(r[2].retired).toEqual([]); // declined: the working chart stays
    expect(r[5].retired).toEqual(['Lily: Routine Chart']);
    expect(r.slice(6).every((w) => w.quiet)).toBe(true);
  });
  it('one focus by default: the second job waits until the family asks', () => {
    const c = runScenario(SCENARIOS.find((s) => s.id === 'capacity')!);
    expect(c.slice(0, 3).every((w) => w.children.find((x) => x.key === 'andrew-bag')!.decision.action === 'wait-focus')).toBe(true);
    expect(c[3].children.find((x) => x.key === 'andrew-bag')!.printed.length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------ round 5: the development intelligence interface
import { developmentCandidates, needKeyFor, type DevelopmentSnapshot } from '../src/lib/responsibility-resources/interface';

describe('development intelligence interface', () => {
  const snap = (over: Partial<DevelopmentSnapshot> = {}): DevelopmentSnapshot => ({ household: rivera.household, profile: rivera.profile ?? null, records: [], supports: [], answers: {}, context: { paused: false, changedOn: null }, today: '2026-12-01', ...over });
  const watchWithCard = record({ id: 'rs', memberId: SOFIA, skillId: 'school-bag', stage: 'watch', cue: 'After dinner', agreementId: 'a1', history: [ev('strong', '2026-11-24'), ev('strong', '2026-12-01')] });

  it('fails safe: records it can’t read → no candidates at all', () => {
    expect(developmentCandidates(snap({ records: null }))).toEqual([]);
  });
  it('an opportunity: evidence from the family’s own wish, nothing printed before agreement, a stable needKey', () => {
    const c = developmentCandidates(snap()).find((x) => x.memberId === SOFIA)!;
    expect(c.kind).toBe('opportunity');
    expect(c.needKey).toBe(needKeyFor(SOFIA, 'school-bag'));
    expect(c.evidence.some((e) => e.source === 'family-wish')).toBe(true);
    expect(c.intervention?.action).toBe('agree-first');
    expect(c.intervention?.print).toEqual([]);
    expect(c.resourceId).toBe('ready-for-tomorrow');
    expect(c.surfaceHint).toBe('family-meeting');
  });
  it('a working support: no intervention preferred, independence and evidence reported, nothing surfaced', () => {
    const cs = developmentCandidates(snap({ records: [watchWithCard], supports: [{ id: 's1', memberId: SOFIA, resourceId: 'ready-for-tomorrow', kind: 'habit-card', since: '2026-11-10', purpose: 'ongoing' }] }));
    const c = cs.find((x) => x.needKey === needKeyFor(SOFIA, 'school-bag'))!;
    expect(c.independence.stageLabel).toBe('Let them lead');
    expect(c.existing.map((x) => x.kind)).toEqual(['habit-card']);
    expect(c.evidence.filter((e) => e.source === 'check-in')).toHaveLength(2);
    expect(c.reduce.length).toBeGreaterThan(0);
    expect(c.retire.length).toBeGreaterThan(0);
  });
  it('what’s in the way and the smallest intervention, from the family’s answer', () => {
    const hard = record({ id: 'rh', memberId: SOFIA, skillId: 'school-bag', stage: 'watch', history: [ev('partial', '2026-12-01')] });
    const c = developmentCandidates(snap({ records: [hard], answers: { rh: 'one-thing' } })).find((x) => x.needKey === needKeyFor(SOFIA, 'school-bag'))!;
    expect(c.gap.kind).toBe('one-thing');
    expect(c.gap.basis).toBe('family-answer');
    expect(c.intervention?.print).toEqual(['checkpoint']);
    expect(c.review.when).toBe('in-two-weeks');
  });
  it('owned: suppressed, no intervention, reviewed only if something changes; covers its foundations', () => {
    const owned = record({ id: 'ro', memberId: SOFIA, skillId: 'school-day-prep', stage: 'launch', status: 'launched', history: [{ decision: 'advance', fromStage: 'watch', toStage: 'launch', fromStatus: 'active', toStatus: 'launched', variationPracticed: false, decidedAt: '2026-11-01' }] });
    const cs = developmentCandidates(snap({ records: [owned] }));
    const c = cs.find((x) => x.skillId === 'school-day-prep')!;
    expect([c.kind, c.suppressed, c.noInterventionPreferred, c.review.when]).toEqual(['none', 'owned', true, 'only-if-something-changes']);
    expect(c.covers).toContain('skill:school-bag');
    expect(c.covers).toContain('growth:pack-school-bag');
    expect(cs.some((x) => x.kind === 'opportunity' && x.skillId === 'school-bag')).toBe(false);
  });
  it('a family pause: no opportunities, everything suppressed', () => {
    const cs = developmentCandidates(snap({ records: [watchWithCard], context: { paused: true, changedOn: null } }));
    expect(cs.some((x) => x.kind === 'opportunity')).toBe(false);
    expect(cs.every((x) => x.suppressed === 'family-paused' || x.kind === 'none')).toBe(true);
  });
  it('makes no attention decisions: no notification, timing or ranking fields', () => {
    for (const c of developmentCandidates(snap())) {
      expect(Object.keys(c).filter((k) => /notif|push|send|priority|rank|score|today/i.test(k))).toEqual([]);
      expect(['family-meeting', 'none']).toContain(c.surfaceHint);
    }
  });
  it('is deterministic', () => {
    expect(JSON.stringify(developmentCandidates(snap()))).toBe(JSON.stringify(developmentCandidates(snap())));
  });
});

import { walkYear, livePiecesBy } from '../src/lib/responsibility-resources/seasonal';
import { SEASONAL_KITS } from '../src/data/responsibility-resources/seasonal-kits';

describe('Seasonal kits consolidate into the family’s existing state', () => {
  const start = { v: 3 as const, profile: familySnapshot(rivera.profile)!, month: '2027-01' };
  const year = () => walkYear({ household: rivera.household, profile: rivera.profile ?? null, start, year: 2027 });
  it('keeps each kit’s purpose and lands it where it belongs', () => {
    const steps = year();
    expect(steps.map((s) => s.kit.month)).toEqual([3, 9, 10, 11]);
    expect(steps.map((s) => s.kit.lands)).toEqual(['rhythm-moment', 'habit-cards', 'rhythm-moment', 'whole-jobs']);
    for (const s of steps) expect(s.kit.purpose.length).toBeGreaterThan(10);
  });
  it('March and October update the one rhythm: the rhythm sheet replaces itself', () => {
    const [march, , october] = year();
    for (const s of [march, october]) {
      expect(s.changes.some((c) => c.kind === 'added' || c.kind === 'moment-on')).toBe(true);
      expect(s.replaced.map((r) => r.slot)).toContain('rhythm');
      expect(s.home.filter((h) => h.slot === 'rhythm')).toHaveLength(1);
    }
  });
  it('September prints Habit Cards only for children with a habit on the rhythm, from the shared component', () => {
    const sept = year()[1];
    expect(sept.habitCards!.length).toBeGreaterThan(0);
    for (const c of sept.habitCards!) {
      expect(rivera.household.members.find((m) => m.id === c.memberId)?.kind).toBe('child');
      expect(c.plan.resource.format).toBe('habit-card');
      expect(c.plan.children).toHaveLength(1);
    }
  });
  it('November shows whole jobs from its own engine, adults included, with an owner each', () => {
    const nov = year()[3];
    expect(nov.wholeJobs!.length).toBeGreaterThan(0);
    expect(nov.wholeJobs!.every((j) => j.ownerId)).toBe(true);
    const adults = new Set(rivera.household.members.filter((m) => m.kind === 'adult').map((m) => m.id));
    expect(nov.wholeJobs!.some((j) => adults.has(j.ownerId!))).toBe(true);
  });
  it('the home never holds more than the live curriculum, and stays small', () => {
    for (const s of year()) {
      expect(s.home.length).toBeLessThanOrEqual(livePiecesBy(s.kit.month));
      expect(new Set(s.home.map((h) => h.slot)).size).toBe(s.home.length);
    }
    expect(year().at(-1)!.home.length).toBeLessThan(livePiecesBy(11));
  });
  it('a declined kit changes and prints nothing', () => {
    const steps = walkYear({ household: rivera.household, profile: rivera.profile ?? null, start, year: 2027, accept: { 3: false } });
    expect(steps[0].print).toEqual([]);
    expect(steps[0].changes).toEqual([]);
    expect(steps[0].rhythm).toBe(start);
  });
  it('every seasonal team only offers jobs from its own rhythm moment', () => {
    for (const k of SEASONAL_KITS) if (k.team) for (const j of k.team.jobs) expect(jobById(j.job)?.anchor).toBe(k.team.anchor);
  });
});
