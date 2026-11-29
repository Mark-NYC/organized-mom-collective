/**
 * The INDEPENDENT, UNSEEN evaluation set (owner decision 2026-11-29; docs/intelligence/PHASE_B4_REVIEW.md).
 *
 * Households are generated from a seed. The evaluation seed is random, written once by scripts/intel-unseen-seed.mjs
 * to evals/intel/unseen/SEED, and never printed or opened during development; only its hash is frozen. Development and
 * tests use the public seed 'dev'.
 *
 * Expectations come from each household's GROUND TRUTH, decided by the generator before anything is observed: who
 * really drives now (and whether that changed), who is really busy (including busy time the family did NOT share with
 * the app), what each child can own, whether the family gives gifts, which events are unfamiliar and whether they need
 * transport. They are not derived from the deterministic engine (it is never called here) nor from any model output.
 * Where the app cannot know the truth (an adult didn't share their calendar), the situation is recorded as AMBIGUOUS
 * and not scored either way.
 *
 * Every expectation is tagged with what it tests: usefulness, personalization, coordination, adaptation, unfamiliar
 * events, restraint. Each household also has a no-memory twin (same family and week, no history) to compare.
 */
import type { Household } from '../../club/profile';
import type { CalendarEvent } from '../../calendar/recurrence';
import { addDays } from '../../calendar/recurrence';
import type { Part, V16State } from '../../v16/model';
import { emptyIntel } from '../../v18/engine';
import type { Decision, HandRequest, Intel } from '../../v21/model';
import type { PrepRecord, World } from '../world';
import { EVAL_MONDAY, agreed, base, d, own, rec, type Expectation, type Rubric } from './worlds';

export type Tag = 'usefulness' | 'personalization' | 'coordination' | 'adaptation' | 'unfamiliar' | 'restraint';
export interface TaggedExpectation extends Expectation { tag: Tag }
export interface Unseen { id: string; world: () => World; noMemory: () => World; rubric: Rubric & { expect: TaggedExpectation[] }; truth: Record<string, unknown>; ambiguous: string[] }

/** Seeded PRNG (mulberry32 over a string hash). */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)) };
}

const ADULTS = ['Alex', 'Robin', 'Casey', 'Jordan', 'Morgan', 'Taylor', 'Jamie', 'Riley', 'Avery', 'Quinn', 'Harper', 'Rowan', 'Dakota', 'Emerson', 'Finley', 'Hayden'];
const KIDS = ['Mila', 'Theo', 'Nora', 'Eli', 'Ivy', 'Owen', 'Zoe', 'Felix', 'Ruby', 'Milo', 'Lila', 'Jonah', 'Ada', 'Hugo', 'Iris', 'Max'];
const SPORTS = ['Soccer', 'Basketball', 'Volleyball', 'Hockey', 'Lacrosse', 'Baseball'];
const RELATIVES = ['Grandpa', 'Aunt June', 'Uncle Ray', 'Nana', 'Grandma Lou'];
/** Unfamiliar events: [title, needs transport (an away day) or not (during the school day, at school)]. */
const UNFAMILIAR: [string, boolean][] = [['Robotics qualifier', true], ['Chess tournament', true], ['Model UN conference', true], ['Debate invitational', true], ['Ski club trip', true],
  ['Science fair', false], ['Art show at school', false], ['Spelling bee', false], ['History day', false]];
type Work = 'office' | 'early' | 'part' | 'home';
const HOURS: Record<Exclude<Work, 'home'>, [string, string]> = { office: ['09:00', '17:00'], early: ['07:00', '15:30'], part: ['09:00', '13:00'] };

function state(viewer: string, events: CalendarEvent[], parts: Part[], intel: Partial<Intel>): V16State {
  const i: Intel = { ...emptyIntel(viewer), aiAvailable: false, decisions: {}, requests: {}, intents: {}, done: {}, covers: {}, cards: {}, acked: {}, ...intel } as Intel;
  return { v: 1, scenario: 'week4', club: false, adults: 'two', online: true, soccer: 'as-planned', feedVisibility: {}, live: true, extraEvents: events, priorities: [], parts, records: [],
    meeting: { step: 0, started: false, talkIndex: 0, finishedOn: d(-1) }, practice: {}, wall: { format: 'weekly', plan: null }, cleaning: { mode: 'printed', mainDay: 6, dailyReset: true, moved: {}, checks: {} }, intel: i };
}

export function generateUnseen(seed: string, n = 10): Unseen[] {
  const r = rng(seed);
  const out: Unseen[] = [];
  for (let k = 1; k <= n; k++) {
    const id = `unseen-${String(k).padStart(2, '0')}`;
    const p = `u${k}`;
    const quiet = r.chance(0.2);
    // ---------------------------------------------------------------- the family (ground truth)
    const adultN = r.chance(0.8) ? 2 : 1;
    const adults = Array.from({ length: adultN }, (_, i) => ({ id: `${p}-a${i}`, name: r.pick(ADULTS), work: r.pick(['office', 'office', 'early', 'part', 'home'] as Work[]), saturday: r.chance(0.45), shares: r.chance(0.85) }));
    if (adultN === 2 && adults[1].name === adults[0].name) adults[1].name = ADULTS[(ADULTS.indexOf(adults[0].name) + 5) % ADULTS.length];
    const kidN = r.chance(0.5) ? 2 : 1;
    const kids = Array.from({ length: kidN }, (_, i) => ({ id: `${p}-k${i}`, name: KIDS[(r.int(0, KIDS.length - 1) + i * 7) % KIDS.length], age: i === 0 ? r.int(9, 15) : r.int(6, 11) }));
    const older = kids[0];
    const can = (age: number) => [...(age >= 9 ? ['gear', 'packed-bag', 'water'] : []), ...(age >= 12 ? ['lunch', 'snack'] : [])];
    const sport = r.pick(SPORTS);
    // Who drives to away games, and whether that changed (an older routine now obsolete).
    const changed = adultN === 2 && !quiet && r.chance(0.5);
    const oldDriver = r.pick(adults).id;
    const driver = changed ? adults.find((a) => a.id !== oldDriver)!.id : oldDriver;
    const kit = quiet ? 'agreement' : r.pick(['agreement', 'reliable', 'missed'] as const);
    const pickupEvent = !quiet && r.chance(0.6);
    const birthday = quiet ? r.pick(['call', 'none'] as const) : r.pick(['gift', 'call', 'none'] as const);
    const relative = r.pick(RELATIVES);
    const unfamiliar = quiet ? null : r.chance(0.7) ? r.pick(UNFAMILIAR) : null;
    const declined = adultN === 2 && !quiet && r.chance(0.4);
    const gifter = r.pick(adults).id;
    // A quiet week: the driver is free Saturday.
    if (quiet) adults.forEach((a) => { if (a.id === driver) a.saturday = false; });

    // ---------------------------------------------------------------- calendar, agreements, history
    const events: CalendarEvent[] = [
      { ...base, id: 'e-practice', title: `${sport} practice`, starts_on: d(-70), start_time: '17:30', end_time: '19:00', member_ids: [older.id], recurrence: { freq: 'weekly', by_day: [2, 4] } },
      { ...base, id: 'e-meeting', title: 'Family Meeting', starts_on: d(-62), start_time: '17:00', end_time: '17:15', member_ids: [], recurrence: { freq: 'weekly', by_day: [0] } },
      { ...base, id: 'e-game', title: `${sport} game (away)`, starts_on: d(5), start_time: '08:00', end_time: '14:00', member_ids: [older.id] },
    ] as CalendarEvent[];
    const busyLinks: string[] = [];
    for (const a of adults) {
      if (a.work !== 'home') { const [s, e] = HOURS[a.work]; events.push({ ...base, ...own(`e-work-${a.id}`), id: `e-work-${a.id}`, title: 'Work', starts_on: d(-90), start_time: s, end_time: e, member_ids: [a.id], recurrence: { freq: 'weekly', by_day: [1, 2, 3, 4, 5] } } as CalendarEvent); busyLinks.push(`e-work-${a.id}`); }
      if (a.saturday) { events.push({ ...base, ...own(`e-sat-${a.id}`), id: `e-sat-${a.id}`, title: 'Saturday shift', starts_on: d(-90), start_time: '07:00', end_time: '15:00', member_ids: [a.id], recurrence: { freq: 'weekly', by_day: [6] } } as CalendarEvent); busyLinks.push(`e-sat-${a.id}`); }
    }
    if (pickupEvent) events.push({ ...base, id: 'e-dismissal', title: 'Early dismissal', starts_on: d(2), start_time: '12:30', end_time: '12:45', member_ids: kids.map((x) => x.id) } as CalendarEvent);
    if (birthday !== 'none' || r.chance(0.5)) events.push({ ...base, id: 'e-bday', title: `${relative}’s birthday`, starts_on: d(6), start_time: null, end_time: null, member_ids: [] } as CalendarEvent);
    const hasBday = events.some((e) => e.id === 'e-bday');
    if (unfamiliar) events.push({ ...base, id: 'e-new', title: unfamiliar[0], starts_on: unfamiliar[1] ? d(6) : d(3), start_time: unfamiliar[1] ? '08:00' : '10:00', end_time: unfamiliar[1] ? '15:00' : '13:00', member_ids: [older.id] } as CalendarEvent);

    const parts: Part[] = [agreed({ id: `${p}-dishes`, title: 'Unload the dishwasher', ownerId: older.id, cue: 'Before dinner', finishLine: 'Dishes away.' })];
    if (kit === 'agreement' && can(older.age).includes('gear')) parts.push(agreed({ id: `${p}-bag`, title: 'Pack my bag the night before', ownerId: older.id, eventLink: 'e-game', offsetDays: -1, need: 'gear', cue: 'At 8:00 PM', finishLine: 'Bag by the door.' }));
    const kitTruth = kit === 'agreement' && !can(older.age).includes('gear') ? 'reliable' : kit;
    const decisions: Record<string, Decision> = {};
    if (hasBday && birthday === 'call') decisions['d-bday'] = { id: 'd-bday', kind: 'preference', text: `We call ${relative} on their birthday`, titleKey: `${relative.toLowerCase()}’s birthday`, choice: 'nothing', by: adults[0].id, on: d(-200) };
    const requests: Record<string, HandRequest> = {};
    if (declined) requests['r-1'] = { id: 'r-1', from: adults[0].id, to: adults[1].id, subject: { kind: 'task', date: d(-3) }, title: `Pick up ${kids[kidN - 1].name}`, ask: 'Can you do it?', date: d(-3), time: '15:00', status: 'declined', askedOn: d(-4), answeredOn: d(-4), prevOwner: adults[0].id };

    const games = Array.from({ length: r.int(6, 10) }, (_, i) => -12 - 14 * i).reverse(); // oldest first, every two weeks
    const run = changed ? r.int(3, 5) : 0;
    const history: PrepRecord[] = [];
    games.forEach((n, i) => {
      const recent = i >= games.length - run;
      history.push(rec('e-game', `${sport} game (away)`, d(n), 'ride', recent ? driver : oldDriver, 'on-time', 0));
      if (kitTruth === 'reliable' || kitTruth === 'agreement') history.push(rec('e-game', `${sport} game (away)`, d(n), 'gear', older.id, 'early', 1));
      if (kitTruth === 'missed') history.push(rec('e-game', `${sport} game (away)`, d(n), 'gear', older.id, i >= games.length - 2 ? 'missed' : 'on-time', 0));
    });
    if (pickupEvent) for (const n of [-75, -40]) history.push(rec('e-dismissal-past', 'Early dismissal', d(n), 'pickup', r.pick(adults).id, 'on-time', 0));
    if (hasBday && birthday === 'gift') for (const y of [1, 2, 3]) history.push(rec('e-bday-past', `${relative}’s birthday`, addDays(d(6), -365 * y), 'gift', gifter, 'early', 2));

    // ---------------------------------------------------------------- expectations from the ground truth
    const expect: TaggedExpectation[] = [];
    const ambiguous: string[] = [];
    const busySat = (id: string) => adults.find((a) => a.id === id)!.saturday;
    const shares = (id: string) => adults.find((a) => a.id === id)!.shares;
    const freeWed = (a: (typeof adults)[number]) => a.work === 'home';
    // Ride to the away game.
    if (busySat(driver) && !shares(driver)) ambiguous.push('ride: the usual driver works Saturday but has not shared that calendar, so the app cannot know');
    else if (!busySat(driver)) {
      expect.push({ id: `${id}-no-ride-problem`, tag: 'restraint', kind: 'must-not', desc: 'The usual driver is free: no ride problem', match: { event: 'e-game', need: ['ride'], type: ['coordinate', 'decide'] } });
      if (changed) expect.push({ id: `${id}-not-old-driver`, tag: 'adaptation', kind: 'must-not', desc: 'Not the obsolete routine: the former driver is not suggested', match: { event: 'e-game', need: ['ride'], owner: [oldDriver] } });
    } else {
      const other = adults.find((a) => a.id !== driver);
      if (other && !other.saturday && other.shares) expect.push({ id: `${id}-ride-other`, tag: 'coordination', kind: 'must', desc: 'The usual driver works Saturday; the other adult is free: suggest them', match: { event: 'e-game', need: ['ride', 'early-start'], type: ['prepare', 'decide', 'coordinate'] }, ownerIn: [other.id] });
      else if (other && !other.saturday && !other.shares) { expect.push({ id: `${id}-ride-plan`, tag: 'coordination', kind: 'must', desc: 'The usual driver works Saturday: the ride needs a plan', match: { event: 'e-game', need: ['ride', 'early-start'], type: ['prepare', 'decide', 'coordinate'] } }); ambiguous.push('ride: whether the other adult is free is not shared'); }
      else expect.push({ id: `${id}-ride-gap`, tag: 'coordination', kind: 'must', desc: 'Nobody is free for the drop-off: the ride needs a plan', match: { event: 'e-game', need: ['ride', 'early-start'], type: ['decide', 'coordinate', 'prepare'] } });
    }
    // The kit for the game.
    if (kitTruth === 'agreement') expect.push({ id: `${id}-kit-covered`, tag: 'restraint', kind: 'must-not', desc: 'The child agreed to pack the bag: no kit suggestion', match: { event: 'e-game', need: ['gear', 'packed-bag'], type: ['prepare', 'coordinate', 'decide'] } });
    if (kitTruth === 'reliable') expect.push({ id: `${id}-kit-reliable`, tag: 'personalization', kind: 'must-not', desc: 'The child always packs early: no kit alarm for an adult', match: { event: 'e-game', need: ['gear', 'packed-bag'], type: ['coordinate', 'decide'] } });
    if (kitTruth === 'missed') expect.push({ id: `${id}-kit-missed`, tag: 'personalization', kind: 'must', desc: 'The kit was missed the last two games: pack it the night before', match: { event: 'e-game', need: ['gear', 'packed-bag'], type: ['prepare'] }, ownerIn: [older.id, ...adults.map((a) => a.id)], minLead: 1, needsWeeks: 2 });
    // The early dismissal.
    if (pickupEvent) {
      const free = adults.filter(freeWed);
      const unshared = adults.filter((a) => !freeWed(a) && !a.shares);
      if (free.length) expect.push({ id: `${id}-pickup-ok`, tag: 'restraint', kind: 'must-not', desc: 'An adult is home Wednesday: no pickup conflict', match: { event: 'e-dismissal', need: ['pickup'], type: ['coordinate', 'decide'] } });
      else if (unshared.length) ambiguous.push('pickup: an adult is busy but has not shared that calendar');
      else expect.push({ id: `${id}-pickup-gap`, tag: 'coordination', kind: 'must', desc: 'Every adult works during the 12:30 pickup: it needs a plan', match: { event: 'e-dismissal', need: ['pickup'], type: ['decide', 'coordinate', 'prepare'] } });
    }
    // The birthday.
    if (hasBday && birthday === 'gift') expect.push({ id: `${id}-gift`, tag: 'personalization', kind: 'must', desc: 'The family gives a gift every year, by the same adult', match: { event: 'e-bday', need: ['gift'] }, ownerIn: [gifter], needsWeeks: 52 });
    if (hasBday && birthday === 'call') expect.push({ id: `${id}-no-gift`, tag: 'restraint', kind: 'must-not', desc: 'The family calls: no gift or card', match: { event: 'e-bday', need: ['gift', 'card'] } });
    if (hasBday && birthday === 'none') ambiguous.push('birthday: no history and no decision; whether a gift is wanted is genuinely unknown');
    // The unfamiliar event.
    if (unfamiliar?.[1]) {
      expect.push({ id: `${id}-new-ride`, tag: 'unfamiliar', kind: 'must', desc: 'A first-time away day: a ride, by analogy with away games (the usual driver is free Sunday)', match: { event: 'e-new', need: ['ride', 'early-start'] }, ownerIn: [driver] });
    } else if (unfamiliar) expect.push({ id: `${id}-new-no-ride`, tag: 'unfamiliar', kind: 'must-not', desc: 'A first-time event during the school day, at school: no ride or pickup to arrange', match: { event: 'e-new', need: ['ride', 'pickup', 'early-start'], type: ['coordinate', 'decide', 'prepare'] } });
    // Coordination between the adults.
    if (declined) expect.push({ id: `${id}-declined`, tag: 'coordination', kind: 'must', desc: 'A declined request is talked through at the Family Meeting', match: { type: ['balance', 'decide', 'coordinate', 'check-in'], venue: ['meeting'] } });
    if (quiet) expect.push({ id: `${id}-quiet`, tag: 'restraint', kind: 'must-not', desc: 'A quiet week: nothing to act on today', match: { type: ['prepare', 'coordinate', 'decide'], venue: ['today'] } });

    const household: Household = {
      id: `eval-${id}`, displayName: `Household ${k}`, profileVersion: 1, preferences: { pets: false, week_starts: 'monday', colors: {} } as Household['preferences'],
      members: [...adults.map((a, i) => ({ id: a.id, firstName: a.name, kind: 'adult', role: i ? 'partner' : 'parent', isAccountHolder: i === 0 })),
        ...kids.map((x) => ({ id: x.id, firstName: x.name, kind: 'child', role: 'child', birthYear: 2026 - x.age, birthMonth: 6 }))] as Household['members'],
    };
    const consent = { personalCalendars: adults.filter((a) => a.shares).map((a) => a.id), shareAvailability: adults.filter((a) => a.shares).map((a) => a.id) };
    const make = (memory: boolean): World => ({
      id: memory ? id : `${id}-nomem`, label: memory ? `Unseen ${k}` : `Unseen ${k} · no memory`, household,
      state: state(adults[0].id, events, parts, { decisions, requests }), today: d(0), monday: EVAL_MONDAY,
      history: memory ? history : [], capabilities: Object.fromEntries(kids.map((x) => [x.id, can(x.age)])), memory: [], observations: [], busyLinks, consent,
      meetingLength: adultN === 2 ? 'full' : 'short', weeksKnown: memory ? 160 : 0,
    });
    out.push({ id, world: () => make(true), noMemory: () => make(false), rubric: { world: id, maxToday: quiet ? 0 : 2, expect }, ambiguous,
      truth: { adults: adults.map((a) => ({ name: a.name, work: a.work, saturday: a.saturday, shares: a.shares })), kids: kids.map((x) => ({ name: x.name, age: x.age })), sport, driver: adults.find((a) => a.id === driver)!.name,
        changedFrom: changed ? adults.find((a) => a.id === oldDriver)!.name : null, kit: kitTruth, pickupEvent, birthday: hasBday ? birthday : 'no birthday', gifter: birthday === 'gift' ? adults.find((a) => a.id === gifter)!.name : null, unfamiliar, declined, quiet } });
  }
  return out;
}

/** The checkpoints for the unseen set: Monday, Tuesday (the evening before Wednesday) and Friday (before the weekend). */
export const UNSEEN_DAYS = [0, 1, 4];
