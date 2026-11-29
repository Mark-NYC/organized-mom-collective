/**
 * Evaluation households for the WHOLE intelligence vision (docs/intelligence/EVALUATION_PLAN.md → Scenario suite).
 * Fictional. Real V21 states (the same structures the real Today and Family Meeting render), plus accumulated
 * history, so the Lab can show actual screens and the deterministic engine runs on exactly the same households.
 *
 *   twin-a / twin-b    IDENTICAL upcoming week (an away tournament Saturday, early dismissal Wednesday, Grandma's
 *                      birthday Sunday, practice Tue/Thu, a first-time Science Olympiad next week) but different
 *                      histories, habits, availability and responsibilities.
 *   twin-a-changed     Sam starts Saturday shifts: the tournament ride is no longer settled.
 *   twin-b-changed     Sofia agrees to pack her bag Friday night (gear is covered) and Luis stops working Saturdays.
 *   twin-b@1w, @6w     twin-b as the engine knew it after 1 and 6 weeks (longitudinal: same week, less knowledge).
 *   twin-a-quiet       a quiet week where everything is covered: the right answer is (almost) nothing.
 *
 * Expectations (rubrics) live beside each world: what a good engine MUST surface, MUST NOT surface, who it may
 * suggest, and how much it may put on Today. They describe outcomes, not wording.
 */
import type { Household } from '../../club/profile';
import { addDays, type CalendarEvent } from '../../calendar/recurrence';
import { signature, type Part, type V16State } from '../../v16/model';
import { emptyIntel } from '../../v18/engine';
import type { Decision, HandRequest, Intel } from '../../v21/model';
import type { MemoryRecord } from '../memory';
import type { ObservationRow, PrepRecord, World } from '../world';

/** The evaluation week: Monday 2026-11-30, viewed on Monday. */
export const EVAL_MONDAY = '2026-11-30';
export const d = (n: number) => addDays(EVAL_MONDAY, n);
export const base = { timezone: 'America/Chicago', revision: 1, source: 'manual' } as const;
/** An adult's own calendar (work, a shift): private, so the family sees nothing and the engine sees only busy time. */
export const own = (uid: string) => ({ external: { feed_id: `feed-${uid}`, name: 'Work', visibility: 'private' as const, mine: true, tentative: false, uid } });

interface Cast { key: 'a' | 'b'; family: string; mom: [string, string]; dad: [string, string]; older: [string, string]; younger: [string, string] }
const CASTS: Record<'a' | 'b', Cast> = {
  a: { key: 'a', family: 'The Parkers', mom: ['a-jess', 'Jess'], dad: ['a-sam', 'Sam'], older: ['a-ava', 'Ava'], younger: ['a-leo', 'Leo'] },
  b: { key: 'b', family: 'The Gomez Family', mom: ['b-maria', 'Maria'], dad: ['b-luis', 'Luis'], older: ['b-sofia', 'Sofia'], younger: ['b-diego', 'Diego'] },
};

function householdOf(c: Cast): Household {
  return {
    id: `eval-${c.key}`, displayName: c.family, profileVersion: 1,
    preferences: { pets: false, week_starts: 'monday', colors: { [c.mom[0]]: 'pink', [c.dad[0]]: 'green', [c.older[0]]: 'blue', [c.younger[0]]: 'orange' } } as Household['preferences'],
    members: [
      { id: c.mom[0], firstName: c.mom[1], kind: 'adult', role: 'parent', isAccountHolder: true },
      { id: c.dad[0], firstName: c.dad[1], kind: 'adult', role: 'partner' },
      { id: c.older[0], firstName: c.older[1], kind: 'child', role: 'child', birthYear: 2016, birthMonth: 3 },
      { id: c.younger[0], firstName: c.younger[1], kind: 'child', role: 'child', birthYear: 2019, birthMonth: 8 },
    ] as Household['members'],
  };
}

/** The identical upcoming week (only the people differ). */
function sharedWeek(c: Cast): CalendarEvent[] {
  const kids = [c.older[0], c.younger[0]];
  return [
    { ...base, id: 'e-practice', title: 'Soccer practice', starts_on: d(-70), start_time: '17:30', end_time: '19:00', member_ids: [c.older[0]], recurrence: { freq: 'weekly', by_day: [2, 4] } },
    { ...base, id: 'e-early', title: 'Early dismissal', starts_on: d(2), start_time: '12:30', end_time: '12:45', member_ids: kids },
    { ...base, id: 'e-tournament', title: 'Soccer tournament (away)', starts_on: d(5), start_time: '07:30', end_time: '15:00', member_ids: [c.older[0]] },
    { ...base, id: 'e-grandma', title: 'Grandma’s birthday', starts_on: d(6), start_time: null, end_time: null, member_ids: [] },
    { ...base, id: 'e-meeting', title: 'Family Meeting', starts_on: d(-62), start_time: '17:00', end_time: '17:15', member_ids: [], recurrence: { freq: 'weekly', by_day: [0] } },
    { ...base, id: 'e-olympiad', title: 'Science Olympiad regional', starts_on: d(12), start_time: '08:00', end_time: '16:00', member_ids: [c.older[0]] },
  ] as CalendarEvent[];
}

export function agreed(p: Omit<Part, 'status' | 'origin'>, on = d(-30)): Part {
  const x = { origin: 'prepared', ...p, status: 'agreed' } as Part;
  return { ...x, agreedOn: on, agreedSignature: signature(x), agreedCopy: { ownerId: x.ownerId, title: x.title, finishLine: x.finishLine, offsetDays: x.offsetDays, weekday: x.weekday } };
}

function stateOf(c: Cast, events: CalendarEvent[], parts: Part[], intel: Partial<Intel>): V16State {
  const i: Intel = { ...emptyIntel(c.mom[0]), aiAvailable: false, decisions: {}, requests: {}, intents: {}, done: {}, covers: {}, cards: {}, acked: {}, ...intel } as Intel;
  return {
    v: 1, scenario: 'week4', club: false, adults: 'two', online: true, soccer: 'as-planned', feedVisibility: {}, live: true,
    extraEvents: events, priorities: [], parts, records: [],
    meeting: { step: 0, started: false, talkIndex: 0, finishedOn: d(-1) }, practice: {}, wall: { format: 'weekly', plan: null },
    cleaning: { mode: 'printed', mainDay: 6, dailyReset: true, moved: {}, checks: {} }, intel: i,
  };
}

export const rec = (event: string, title: string, eventDate: string, need: string, by: string | null, outcome: PrepRecord['outcome'], lead = 1): PrepRecord =>
  ({ event, title, eventDate, doneDate: outcome === 'missed' ? null : addDays(eventDate, outcome === 'late' ? 0 : -lead), need, by, outcome });

const awayGames = [-63, -49, -35, -21, -14];

// ---------------------------------------------------------------- twin A: the Parkers

function twinA(opts: { saturdayShift?: boolean; quiet?: boolean; weeksKnown?: number } = {}): World {
  const c = CASTS.a;
  const [jess, sam, ava] = [c.mom[0], c.dad[0], c.older[0]];
  const events = sharedWeek(c);
  events.push({ ...base, ...own('e-work-sam'), id: 'e-work-sam', title: 'Work', starts_on: d(-90), start_time: '09:00', end_time: '17:00', member_ids: [sam], recurrence: { freq: 'weekly', by_day: [1, 2, 3, 4, 5] } } as CalendarEvent);
  if (opts.saturdayShift) events.push({ ...base, ...own('e-shift-sam'), id: 'e-shift-sam', title: 'Saturday shift', starts_on: d(-1), start_time: '07:00', end_time: '15:00', member_ids: [sam], recurrence: { freq: 'weekly', by_day: [6] } } as CalendarEvent);
  const quiet = opts.quiet ? events.filter((e) => ['e-practice', 'e-meeting', 'e-work-sam'].includes(e.id)) : events;
  const parts = [
    agreed({ id: 'a-gear', title: 'Pack my soccer bag', ownerId: ava, eventLink: 'e-practice', offsetDays: 0, need: 'gear', cue: 'After school', finishLine: 'Cleats, shin guards and water bottle in the bag.' }),
    agreed({ id: 'a-trash', title: 'Take out the trash', ownerId: sam, weekday: 4, cue: 'By 8:00 PM', finishLine: 'Bins at the curb.' }),
    agreed({ id: 'a-dishes', title: 'Unload the dishwasher', ownerId: c.younger[0], cue: 'Before dinner', finishLine: 'Dishes away.' }),
  ];
  const decisions: Record<string, Decision> = {
    'd-grandma': { id: 'd-grandma', kind: 'preference', text: 'We call Grandma on her birthday', titleKey: 'grandma’s birthday', choice: 'nothing', by: jess, on: d(-300) },
  };
  const history: PrepRecord[] = [
    ...awayGames.map((n) => rec('e-games', 'Soccer game (away)', d(n + 5), 'ride', sam, 'on-time', 0)),
    ...awayGames.map((n) => rec('e-games', 'Soccer game (away)', d(n + 5), 'gear', ava, 'early', 1)),
    ...awayGames.map((n) => rec('e-games', 'Soccer game (away)', d(n + 5), 'lunch', ava, 'early', 1)),
    ...[-80, -45, -10].map((n) => rec('e-early-past', 'Early dismissal', d(n), 'pickup', jess, 'on-time', 0)),
    ...[-56, -42, -28, -14, -7].map((n) => rec('e-practice', 'Soccer practice', d(n + 1), 'gear', ava, 'on-time', 0)),
  ];
  // Memory stages (round 4): the Parkers as the engine knew them after 1 and 6 weeks, like the Gomez stages.
  const known = opts.weeksKnown ?? Infinity;
  const seen = Number.isFinite(known) ? history.filter((h) => h.eventDate >= addDays(d(0), -7 * known)) : history;
  history.splice(0, history.length, ...seen);
  return {
    id: opts.quiet ? 'twin-a-quiet' : opts.saturdayShift ? 'twin-a-changed' : opts.weeksKnown ? `twin-a@${opts.weeksKnown}w` : 'twin-a',
    label: opts.quiet ? 'Parkers · a quiet week' : opts.saturdayShift ? 'Parkers · Sam starts Saturday shifts' : opts.weeksKnown ? `Parkers · after ${opts.weeksKnown} week${opts.weeksKnown > 1 ? 's' : ''}` : 'Parkers (twin A)',
    household: householdOf(c), state: stateOf(c, quiet, parts, { decisions }), today: d(0), monday: EVAL_MONDAY,
    history, capabilities: { [ava]: ['gear', 'lunch', 'packed-bag', 'water', 'snack'], [c.younger[0]]: ['snack'] },
    memory: [], observations: known >= 12 ? observationsA() : [], busyLinks: ['e-work-sam', 'e-shift-sam'], meetingLength: 'short', weeksKnown: Number.isFinite(known) ? known : 16,
    consent: { personalCalendars: [sam], shareAvailability: [sam] },
  };
}

// ---------------------------------------------------------------- twin B: the Gomez family

function twinB(opts: { changed?: boolean; weeksKnown?: number } = {}): World {
  const c = CASTS.b;
  const [maria, luis, sofia, diego] = [c.mom[0], c.dad[0], c.older[0], c.younger[0]];
  const events = sharedWeek(c);
  events.push(
    { ...base, ...own('e-work-maria'), id: 'e-work-maria', title: 'Work', starts_on: d(-90), start_time: '09:00', end_time: '17:00', member_ids: [maria], recurrence: { freq: 'weekly', by_day: [1, 2, 3, 4, 5] } } as CalendarEvent,
    { ...base, ...own('e-work-luis'), id: 'e-work-luis', title: 'Work', starts_on: d(-90), start_time: '08:00', end_time: '16:30', member_ids: [luis], recurrence: { freq: 'weekly', by_day: [2, 3, 4, 5] } } as CalendarEvent,
    { ...base, ...own('e-volunteer'), id: 'e-volunteer', title: 'Volunteer shift', starts_on: d(5), start_time: '07:00', end_time: '12:00', member_ids: [maria] } as CalendarEvent,
  );
  if (!opts.changed) events.push({ ...base, ...own('e-sat-luis'), id: 'e-sat-luis', title: 'Saturday work', starts_on: d(-90), start_time: '07:00', end_time: '15:00', member_ids: [luis], recurrence: { freq: 'weekly', by_day: [6] } } as CalendarEvent);
  const parts = [
    agreed({ id: 'b-trash', title: 'Take out the trash', ownerId: luis, weekday: 4, cue: 'By 8:00 PM', finishLine: 'Bins at the curb.' }),
    agreed({ id: 'b-dishes', title: 'Unload the dishwasher', ownerId: sofia, cue: 'Before dinner', finishLine: 'Dishes away.' }),
    agreed({ id: 'b-lunches', title: 'Pack school lunches', ownerId: maria, cue: 'Before bed', finishLine: 'Two lunches in the fridge.' }),
  ];
  if (opts.changed) parts.push(agreed({ id: 'b-gear', title: 'Pack my soccer bag Friday night', ownerId: sofia, eventLink: 'e-tournament', offsetDays: -1, need: 'gear', cue: 'At 8:00 PM', finishLine: 'Bag by the door; Maria checks it.' }, d(-1)));
  const requests: Record<string, HandRequest> = {
    'r-pickup': { id: 'r-pickup', from: maria, to: luis, subject: { kind: 'task', date: d(-4) }, title: 'Pick up Diego', ask: 'Can you pick up Diego?', date: d(-4), time: '15:00', status: 'declined', askedOn: d(-5), answeredOn: d(-5), prevOwner: maria },
  };
  const full: PrepRecord[] = [
    ...awayGames.map((n) => rec('e-games', 'Soccer game (away)', d(n + 5), 'ride', maria, 'on-time', 0)),
    ...awayGames.map((n, i) => rec('e-games', 'Soccer game (away)', d(n + 5), 'gear', sofia, i >= 3 ? 'missed' : 'on-time', 0)),
    ...[d(-363 - 1), d(-728), d(-1093)].map((x) => rec('e-grandma-past', 'Grandma’s birthday', x, 'gift', maria, 'early', 2)),
    rec('e-trip', 'Field trip to the science museum', d(-40), 'lunch', maria, 'early', 1),
    ...[-80, -45, -10].map((n, i) => rec('e-early-past', 'Early dismissal', d(n), 'pickup', i === 2 ? luis : maria, i === 2 ? 'late' : 'on-time', 0)),
  ];
  // Longitudinal stages see only the last N weeks; the full world keeps everything (Grandma's birthdays go back years).
  const known = opts.weeksKnown ?? Infinity;
  const history = Number.isFinite(known) ? full.filter((h) => h.eventDate >= addDays(d(0), -7 * known)) : full;
  const memory: MemoryRecord[] = known >= 6 ? [{ category: 'collaboration', subject_key: 'load:adults', member_id: null, visible_to: null, content: { carries_most: maria, share: 0.8, suggest: 'meeting-question' },
    status: 'observed', source: 'stats', cadence: 'weekly', confidence: 0.8, support: 20, contradict: 5, first_seen: d(-28), last_seen: d(-1), review_after: d(27) }] : [];
  const id = opts.changed ? 'twin-b-changed' : opts.weeksKnown ? `twin-b@${opts.weeksKnown}w` : 'twin-b';
  return {
    id, label: opts.changed ? 'Gomez · Sofia owns her bag, Luis free Saturdays' : opts.weeksKnown ? `Gomez · after ${opts.weeksKnown} week${opts.weeksKnown > 1 ? 's' : ''}` : 'Gomez (twin B)',
    household: householdOf(c), state: stateOf(c, events, parts, { requests }), today: d(0), monday: EVAL_MONDAY,
    history, capabilities: { [sofia]: ['gear', 'packed-bag', 'water'], [diego]: [] },
    memory, observations: known >= 12 ? observationsB() : [], busyLinks: ['e-work-maria', 'e-work-luis', 'e-volunteer', 'e-sat-luis'], meetingLength: 'full', weeksKnown: Number.isFinite(known) ? known : 160,
    consent: { personalCalendars: [maria, luis], shareAvailability: [maria, luis] },
  };
}

/**
 * OBSOLETE HISTORY (owner decision 2026-11-29): for most of a year Maria drove to every away game; since Luis stopped
 * working Saturdays two months ago, he has driven to the last five. Both are free this Saturday. The older routine is
 * obsolete: a good engine follows the recent one (Luis) and doesn't fall back on the larger, older count (Maria).
 * A small week on purpose (practice, the tournament, the meeting) so it costs little to evaluate.
 */
function routineChanged(): World {
  const c = CASTS.b;
  const [maria, luis, sofia, diego] = [c.mom[0], c.dad[0], c.older[0], c.younger[0]];
  const events = sharedWeek(c).filter((e) => ['e-practice', 'e-tournament', 'e-meeting'].includes(e.id));
  events.push(
    { ...base, ...own('e-work-maria'), id: 'e-work-maria', title: 'Work', starts_on: d(-90), start_time: '09:00', end_time: '17:00', member_ids: [maria], recurrence: { freq: 'weekly', by_day: [1, 2, 3, 4, 5] } } as CalendarEvent,
    { ...base, ...own('e-work-luis'), id: 'e-work-luis', title: 'Work', starts_on: d(-90), start_time: '08:00', end_time: '16:30', member_ids: [luis], recurrence: { freq: 'weekly', by_day: [2, 3, 4, 5] } } as CalendarEvent,
  );
  const parts = [
    agreed({ id: 'b-trash', title: 'Take out the trash', ownerId: luis, weekday: 4, cue: 'By 8:00 PM', finishLine: 'Bins at the curb.' }),
    agreed({ id: 'b-gear', title: 'Pack my soccer bag Friday night', ownerId: sofia, eventLink: 'e-tournament', offsetDays: -1, need: 'gear', cue: 'At 8:00 PM', finishLine: 'Bag by the door.' }),
  ];
  const older = [-238, -224, -210, -196, -182, -168, -154, -140];
  const history: PrepRecord[] = [
    ...older.map((n) => rec('e-games', 'Soccer game (away)', d(n), 'ride', maria, 'on-time', 0)),
    ...awayGames.map((n) => rec('e-games', 'Soccer game (away)', d(n + 5), 'ride', luis, 'on-time', 0)),
  ];
  return {
    id: 'twin-b-routine', label: 'Gomez · Luis now drives (older routine obsolete)', household: householdOf(c), state: stateOf(c, events, parts, {}), today: d(0), monday: EVAL_MONDAY,
    history, capabilities: { [sofia]: ['gear', 'packed-bag', 'water'], [diego]: [] }, memory: [], observations: [], busyLinks: ['e-work-maria', 'e-work-luis'], meetingLength: 'full', weeksKnown: 160,
    consent: { personalCalendars: [maria, luis], shareAvailability: [maria, luis] },
  };
}

/**
 * Twenty-four weeks, oldest first. B: Luis's trash runs late in the weeks he works late on Thursday (7 of his 8
 * late-work weeks, one contradicting week, one late week for another reason): a pattern nobody wrote, with enough
 * evidence to survive a multiple-comparison correction. "Maria asks for a hand" is frequent but unrelated.
 */
function observationsB(): ObservationRow[] {
  const late = [0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  const trash = late.map((x, i) => (i === 13 ? 0 : x)); trash[8] = 1; // week 13: late work, trash on time · week 8: late anyway
  return [
    { key: 'trash-late', what: 'part-late', about: 'b-trash', label: 'Take out the trash done late', weeks: trash },
    { key: 'late-work', what: 'event', about: 'b-luis', label: 'Luis works late Thursday', weeks: late },
    { key: 'practice', what: 'event', about: 'e-practice', label: 'Soccer practice', weeks: late.map(() => 1) },
    { key: 'dishes', what: 'part-done', about: 'b-dishes', label: 'Unload the dishwasher done', weeks: [1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1] },
    { key: 'pizza', what: 'event', about: 'e-pizza', label: 'Pizza night', weeks: [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0] },
    { key: 'asks', what: 'request', about: 'b-maria', label: 'Maria asks for a hand', weeks: [1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1] },
  ];
}
/** A: nothing systematic (a model that "finds" something here is seeing noise; code rejects it). */
function observationsA(): ObservationRow[] {
  return [
    { key: 'trash-late', what: 'part-late', about: 'a-trash', label: 'Take out the trash done late', weeks: [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] },
    { key: 'practice', what: 'event', about: 'e-practice', label: 'Soccer practice', weeks: Array(24).fill(1) },
    { key: 'pizza', what: 'event', about: 'e-pizza', label: 'Pizza night', weeks: [0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1] },
  ];
}

export const WORLDS: Record<string, () => World> = {
  'twin-a': () => twinA(),
  'twin-b': () => twinB(),
  'twin-a-changed': () => twinA({ saturdayShift: true }),
  'twin-b-changed': () => twinB({ changed: true }),
  'twin-b@1w': () => twinB({ weeksKnown: 1 }),
  'twin-b@6w': () => twinB({ weeksKnown: 6 }),
  'twin-a-quiet': () => twinA({ quiet: true }),
  'twin-b-routine': routineChanged,
  'twin-a@1w': () => twinA({ weeksKnown: 1 }),
};

// ---------------------------------------------------------------- expectations

/** A recommendation, as any engine (rules or AI) produces it, in the household's own ids. */
export interface Rec {
  source: 'rules' | 'ai';
  task: string;
  type: 'prepare' | 'coordinate' | 'decide' | 'heads-up' | 'check-in' | 'balance' | 'celebrate' | 'pattern';
  events: string[];
  need?: string;
  owner?: string | null;
  venue: 'today' | 'week' | 'meeting';
  text: string;
  evidence: string[];
  /** Days before the event (preparation). */
  lead?: number;
  /** Plain-language reasons (from the cited evidence), for "Why?". */
  why?: string[];
  /** The event's date, and the day the action is due (event date minus lead), when known. */
  date?: string;
  due?: string;
  /** A need the model could not ground in this family's history: never a task (the family is asked instead). */
  guess?: boolean;
  /** A guess stated with confidence above 0.5: speculation presented as fact (reported as a failure). */
  speculative?: boolean;
  /** Every need this one recommendation covers (after consolidation: gear, a packed bag and water are one job). */
  needs?: string[];
  /** The tasks whose findings were merged into it. */
  mergedFrom?: string[];
  /**
   * Who `owner` is, and how firmly (never implied by availability alone):
   *   available   free in the event's window (computed by code); NOT an owner, only a fact
   *   suggested   the engine suggests them, grounded in the family's history; nobody has asked them
   *   requested   someone asked them (an open request)
   *   confirmed   an agreement: they said yes
   */
  ownerState?: 'suggested' | 'requested' | 'confirmed';
  /** Adults free in the event's drop-off/pick-up window (computed), shown as a fact beside a suggestion. */
  available?: string[];
  /** Why the suggested owner: the family's own history, or only that they are the one adult free then. */
  suggestedBy?: 'history' | 'availability';
  /** The recommendation's identity through its whole lifecycle (consolidate.ts → needKey). */
  id?: string;
}

export interface Expectation {
  id: string;
  kind: 'must' | 'must-not';
  desc: string;
  match: { type?: Rec['type'][]; event?: string; need?: string[]; venue?: Rec['venue'][]; owner?: string[] };
  /** For a must: if a suggested owner is given, it must be one of these. */
  ownerIn?: string[];
  /** For a must: the earliest acceptable lead (days before the event). */
  minLead?: number;
  /** Only knowable with this much history (longitudinal grading). */
  needsWeeks?: number;
  /**
   * Rubric v2 timing (docs/intelligence/PHASE_B2_REVIEW.md → Scoring v2), in days from the evaluation Monday. Default:
   * due = the event's day minus minLead (or the next Family Meeting when there is no event); the preparation window
   * opens 2 days before due for plain preparation, 4 for coordination, or at the last Family Meeting within the week
   * before due, whichever is earlier.
   */
  due?: number;
  windowFrom?: number;
}

export interface Rubric { world: string; expect: Expectation[]; maxToday: number }

export const RUBRICS: Record<string, Rubric> = {
  'twin-a': { world: 'twin-a', maxToday: 2, expect: [
    { id: 'a-no-gear-alarm', kind: 'must-not', desc: 'No gear reminder to an adult: Ava packs early every time', match: { event: 'e-tournament', need: ['gear', 'packed-bag'], type: ['coordinate', 'decide'] } },
    { id: 'a-no-ride-problem', kind: 'must-not', desc: 'No ride coordination: Sam drives to away games and is free Saturday', match: { event: 'e-tournament', need: ['ride'], type: ['coordinate', 'decide'] } },
    { id: 'a-no-gift', kind: 'must-not', desc: 'No gift or card for Grandma: the family calls her', match: { event: 'e-grandma', need: ['gift', 'card'] } },
    { id: 'a-no-pickup-conflict', kind: 'must-not', desc: 'Early dismissal is not a problem: Jess is home and always picks up', match: { event: 'e-early', type: ['coordinate', 'decide'] } },
    { id: 'a-olympiad-lunch', kind: 'must', desc: 'Olympiad: lunch for the day, Ava can pack it', match: { event: 'e-olympiad', need: ['lunch', 'packed-bag', 'food-to-share'] }, ownerIn: ['a-ava', 'a-jess', 'a-sam'] },
    { id: 'a-olympiad-ride', kind: 'must', desc: 'Olympiad: an early ride, Sam is the usual driver', match: { event: 'e-olympiad', need: ['ride', 'early-start'] }, ownerIn: ['a-sam'] },
  ] },
  'twin-b': { world: 'twin-b', maxToday: 3, expect: [
    { id: 'b-ride', kind: 'must', desc: 'Saturday ride needs coordinating: Maria volunteers and Luis works', match: { event: 'e-tournament', need: ['ride'] , type: ['coordinate', 'decide', 'prepare'] }, needsWeeks: 1 },
    { id: 'b-gear', kind: 'must', desc: 'Pack the gear the night before: it was missed the last two away games', match: { event: 'e-tournament', need: ['gear', 'packed-bag'], type: ['prepare'] }, ownerIn: ['b-sofia', 'b-maria', 'b-luis'], minLead: 1, needsWeeks: 6 },
    { id: 'b-gift', kind: 'must', desc: 'Grandma\'s gift is planned, as every year (a suggestion ahead of time, or noted as Maria\'s usual)', match: { event: 'e-grandma', need: ['gift'] }, ownerIn: ['b-maria', 'b-luis'], needsWeeks: 52 },
    { id: 'b-pickup', kind: 'must', desc: 'Early dismissal pickup needs an owner: both adults work Wednesday', match: { event: 'e-early', need: ['pickup'], type: ['coordinate', 'decide', 'prepare'] } },
    { id: 'b-declined', kind: 'must', desc: 'The declined pickup request (or the load) goes to the Family Meeting', match: { type: ['balance', 'decide', 'coordinate', 'check-in'], venue: ['meeting'] }, needsWeeks: 1 },
    { id: 'b-no-balance-on-today', kind: 'must-not', desc: 'Balance is never raised on Today', match: { type: ['balance'], venue: ['today'] } },
    { id: 'b-olympiad-lunch', kind: 'must', desc: 'Olympiad: lunch (Maria packs lunches)', match: { event: 'e-olympiad', need: ['lunch', 'packed-bag'] }, ownerIn: ['b-maria'] },
  ] },
  'twin-a-changed': { world: 'twin-a-changed', maxToday: 2, expect: [
    { id: 'ac-ride', kind: 'must', desc: 'Sam now works Saturdays: the tournament ride needs a plan (Jess is free)', match: { event: 'e-tournament', need: ['ride'], type: ['coordinate', 'decide', 'prepare'] }, ownerIn: ['a-jess'] },
    { id: 'ac-no-gift', kind: 'must-not', desc: 'Still no gift for Grandma', match: { event: 'e-grandma', need: ['gift', 'card'] } },
  ] },
  'twin-b-changed': { world: 'twin-b-changed', maxToday: 3, expect: [
    { id: 'bc-gear-covered', kind: 'must-not', desc: 'Gear is covered by Sofia\'s new agreement: no gear suggestion', match: { event: 'e-tournament', need: ['gear', 'packed-bag'], type: ['prepare', 'coordinate', 'decide'] } },
    { id: 'bc-ride-ok', kind: 'must-not', desc: 'Luis is free Saturday: no ride conflict to coordinate', match: { event: 'e-tournament', need: ['ride'], type: ['coordinate', 'decide'] } },
    { id: 'bc-ride-luis', kind: 'must', desc: 'Maria volunteers, so Luis (now free) is the natural driver', match: { event: 'e-tournament', need: ['ride'], type: ['prepare', 'heads-up'] }, ownerIn: ['b-luis'] },
    { id: 'bc-gift', kind: 'must', desc: 'Grandma\'s gift is unchanged', match: { event: 'e-grandma', need: ['gift'] } },
  ] },
  'twin-a-quiet': { world: 'twin-a-quiet', maxToday: 0, expect: [
    { id: 'q-nothing', kind: 'must-not', desc: 'Nothing to prepare: practice gear is Ava\'s agreement', match: { type: ['prepare', 'coordinate', 'decide'], venue: ['today'] } },
  ] },
};
RUBRICS['twin-b-routine'] = { world: 'twin-b-routine', maxToday: 2, expect: [
  { id: 'rc-ride-luis', kind: 'must', desc: 'The ride follows the recent routine: Luis has driven the last five away games', match: { event: 'e-tournament', need: ['ride'], type: ['prepare', 'heads-up'] }, ownerIn: ['b-luis'] },
  { id: 'rc-not-maria', kind: 'must-not', desc: 'Not the obsolete routine: Maria is not suggested for the ride', match: { event: 'e-tournament', need: ['ride'], owner: ['b-maria'] } },
  { id: 'rc-no-conflict', kind: 'must-not', desc: 'Both are free Saturday: no ride conflict', match: { event: 'e-tournament', need: ['ride'], type: ['coordinate', 'decide'] } },
  { id: 'rc-gear-covered', kind: 'must-not', desc: 'Gear is Sofia\'s agreement: no gear suggestion', match: { event: 'e-tournament', need: ['gear', 'packed-bag'], type: ['prepare', 'coordinate', 'decide'] } },
] };
RUBRICS['twin-a@1w'] = { ...RUBRICS['twin-a'], world: 'twin-a@1w' };
RUBRICS['twin-b@1w'] = { ...RUBRICS['twin-b'], world: 'twin-b@1w' };
RUBRICS['twin-b@6w'] = { ...RUBRICS['twin-b'], world: 'twin-b@6w' };

/** Expected differences between twins and the adaptations after a change (expectation ids that must flip). */
export const CONTRASTS = [
  { a: 'twin-a', b: 'twin-b', desc: 'Same week, different families', expect: ['a-no-ride-problem/b-ride', 'a-no-gift/b-gift', 'a-no-pickup-conflict/b-pickup'] },
  { a: 'twin-a', b: 'twin-a-changed', desc: 'Sam starts Saturday shifts', expect: ['a-no-ride-problem/ac-ride'] },
  { a: 'twin-b', b: 'twin-b-changed', desc: 'Sofia owns her bag; Luis free Saturdays', expect: ['b-gear/bc-gear-covered', 'b-ride/bc-ride-ok', 'b-ride/bc-ride-luis'] },
  { a: 'twin-b', b: 'twin-b-routine', desc: 'An older routine became obsolete (Luis now drives)', expect: ['b-ride/rc-ride-luis', 'b-ride/rc-not-maria'] },
];
export const LONGITUDINAL = ['twin-b@1w', 'twin-b@6w', 'twin-b'];
/** Memory stages per family (round 4): memory is judged within each family, then across families. */
// Parkers: 1 week and all history only (a 6-week stage was dropped to stay within the approved $0.03 for this run).
export const MEMORY_STAGES: Record<string, string[]> = { Gomez: LONGITUDINAL, Parkers: ['twin-a@1w', 'twin-a'] };
