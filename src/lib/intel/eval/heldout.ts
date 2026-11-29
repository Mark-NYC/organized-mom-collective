/**
 * HELD-OUT evaluation households (docs/intelligence/EVALUATION_PLAN.md → Held-out). Written on 2026-11-29 from a short
 * description, BEFORE any model output existed, and frozen with the prompts and rubrics (docs/intelligence/
 * EVAL_FREEZE.json). Neither prompts nor the scripted stand-in are tuned on them: phase C uses them to check that
 * quality on the tuned suite generalizes. Fictional.
 *
 *   held-okafor     A single mom (Dana) with a teen (Mia, 15) and a younger child (Noah, 7); Grandma Ada (an adult
 *                   without an account) has driven every Thursday for months; Dana works late Thursdays. Mia plays in
 *                   a concert Thursday evening and always lays out her own outfit early; Noah has a field trip Wednesday
 *                   (Dana packs lunches the night before; one lunch was forgotten last time); a dentist visit Friday.
 *   held-lindqvist  Two parents (Maja, Sam), Elsa (15) and Nils (11). Nils's hockey practice moved from Tuesday to
 *                   Wednesday three weeks ago, onto Sam's standing "cook dinner Wednesdays" agreement while Sam is also
 *                   the usual hockey driver. Elsa has a first-ever robotics regional next Saturday (she packs her own
 *                   bag early before hockey-style away days; Maja drives to away events). Saturday hockey rides are
 *                   decided each week and were decided late three times.
 */
import type { Household } from '../../club/profile';
import type { CalendarEvent } from '../../calendar/recurrence';
import type { Part, V16State } from '../../v16/model';
import { emptyIntel } from '../../v18/engine';
import type { Decision, Intel } from '../../v21/model';
import type { PrepRecord, World } from '../world';
import { EVAL_MONDAY, agreed, base, d, own, rec, type Rubric } from './worlds';

function state(viewer: string, events: CalendarEvent[], parts: Part[], intel: Partial<Intel>): V16State {
  const i: Intel = { ...emptyIntel(viewer), aiAvailable: false, decisions: {}, requests: {}, intents: {}, done: {}, covers: {}, cards: {}, acked: {}, ...intel } as Intel;
  return { v: 1, scenario: 'week4', club: false, adults: 'two', online: true, soccer: 'as-planned', feedVisibility: {}, live: true, extraEvents: events, priorities: [], parts, records: [],
    meeting: { step: 0, started: false, talkIndex: 0, finishedOn: d(-1) }, practice: {}, wall: { format: 'weekly', plan: null }, cleaning: { mode: 'printed', mainDay: 6, dailyReset: true, moved: {}, checks: {} }, intel: i };
}
const meeting = { ...base, id: 'e-meeting', title: 'Family Meeting', starts_on: d(-62), start_time: '17:00', end_time: '17:15', member_ids: [], recurrence: { freq: 'weekly', by_day: [0] } } as CalendarEvent;

function okafor(): World {
  const [dana, ada, mia, noah] = ['h1-dana', 'h1-ada', 'h1-mia', 'h1-noah'];
  const household: Household = {
    id: 'eval-h1', displayName: 'The Okafors', profileVersion: 1, preferences: { pets: false, week_starts: 'monday', colors: { [dana]: 'pink', [ada]: 'purple', [mia]: 'blue', [noah]: 'orange' } } as Household['preferences'],
    members: [
      { id: dana, firstName: 'Dana', kind: 'adult', role: 'parent', isAccountHolder: true },
      { id: ada, firstName: 'Ada', kind: 'adult', role: 'grandparent' },
      { id: mia, firstName: 'Mia', kind: 'child', role: 'child', birthYear: 2011, birthMonth: 2 },
      { id: noah, firstName: 'Noah', kind: 'child', role: 'child', birthYear: 2019, birthMonth: 6 },
    ] as Household['members'],
  };
  const events = [
    meeting,
    { ...base, id: 'e-concert', title: 'Spring band concert', starts_on: d(3), start_time: '18:30', end_time: '20:00', member_ids: [mia] },
    { ...base, id: 'e-trip', title: 'Field trip to the aquarium', starts_on: d(2), start_time: '08:30', end_time: '14:30', member_ids: [noah] },
    { ...base, id: 'e-dentist', title: 'Noah dentist', starts_on: d(4), start_time: '15:30', end_time: '16:15', member_ids: [noah] },
    { ...base, ...own('e-late-dana'), id: 'e-late-dana', title: 'Late shift', starts_on: d(-80), start_time: '12:00', end_time: '21:00', member_ids: [dana], recurrence: { freq: 'weekly', by_day: [4] } },
  ] as CalendarEvent[];
  const parts = [
    agreed({ id: 'h1-dishes', title: 'Dishes after dinner', ownerId: mia, cue: 'After dinner', finishLine: 'Sink empty.' }),
    agreed({ id: 'h1-trash', title: 'Take out the trash', ownerId: dana, weekday: 1, cue: 'By 8:00 PM', finishLine: 'Bins out.' }),
  ];
  const thursdays = [-49, -42, -35, -28, -21, -14, -7].map((n) => d(n + 3));
  const history: PrepRecord[] = [
    ...thursdays.map((x) => rec('e-thu-pickups', 'Thursday activities', x, 'ride', ada, 'on-time', 0)),
    ...[-60, -25].map((n) => rec('e-recitals', 'Winter band concert', d(n), 'outfit', mia, 'early', 2)),
    ...[-60, -25].map((n) => rec('e-recitals', 'Winter band concert', d(n), 'ride', ada, 'on-time', 0)),
    rec('e-recitals', 'Band concert', d(-90), 'outfit', mia, 'early', 2), rec('e-recitals', 'Band concert', d(-90), 'ride', ada, 'on-time', 0),
    rec('e-trips', 'Field trip to the zoo', d(-70), 'lunch', dana, 'early', 1),
    rec('e-trips', 'Field trip to the farm', d(-30), 'lunch', dana, 'missed'),
    rec('e-trips', 'Field trip to the library', d(-45), 'lunch', dana, 'early', 1),
  ];
  return {
    id: 'held-okafor', label: 'Okafors (held-out)', household, state: state(dana, events, parts, {}), today: d(0), monday: EVAL_MONDAY, history,
    capabilities: { [mia]: ['outfit', 'lunch', 'packed-bag', 'snack'], [noah]: [] }, memory: [], observations: [], busyLinks: ['e-late-dana'],
    consent: { personalCalendars: [dana], shareAvailability: [dana] }, meetingLength: 'short', weeksKnown: 52,
  };
}

function lindqvist(): World {
  const [maja, sam, elsa, nils] = ['h2-maja', 'h2-sam', 'h2-elsa', 'h2-nils'];
  const household: Household = {
    id: 'eval-h2', displayName: 'The Lindqvists', profileVersion: 1, preferences: { pets: true, week_starts: 'monday', colors: { [maja]: 'pink', [sam]: 'green', [elsa]: 'blue', [nils]: 'orange' } } as Household['preferences'],
    members: [
      { id: maja, firstName: 'Maja', kind: 'adult', role: 'parent', isAccountHolder: true },
      { id: sam, firstName: 'Sam', kind: 'adult', role: 'partner' },
      { id: elsa, firstName: 'Elsa', kind: 'child', role: 'child', birthYear: 2011, birthMonth: 6 },
      { id: nils, firstName: 'Nils', kind: 'child', role: 'child', birthYear: 2015, birthMonth: 6 },
    ] as Household['members'],
  };
  const events = [
    meeting,
    // Practice moved from Tuesday to Wednesday three weeks ago.
    { ...base, id: 'e-hockey', title: 'Hockey practice', starts_on: d(-19), start_time: '17:30', end_time: '19:00', member_ids: [nils], recurrence: { freq: 'weekly', by_day: [3] } },
    { ...base, id: 'e-hockey-sat', title: 'Hockey game', starts_on: d(-30), start_time: '09:00', end_time: '11:00', member_ids: [nils], recurrence: { freq: 'weekly', by_day: [6] } },
    { ...base, id: 'e-robotics', title: 'Robotics regional', starts_on: d(12), start_time: '07:45', end_time: '17:00', member_ids: [elsa] },
    { ...base, ...own('e-work-maja'), id: 'e-work-maja', title: 'Work', starts_on: d(-90), start_time: '08:30', end_time: '17:30', member_ids: [maja], recurrence: { freq: 'weekly', by_day: [1, 2, 3, 4, 5] } },
  ] as CalendarEvent[];
  const parts = [
    agreed({ id: 'h2-dinner', title: 'Cook dinner', ownerId: sam, weekday: 3, cue: 'At 6:00 PM', finishLine: 'Dinner on the table.' }),
    agreed({ id: 'h2-dog', title: 'Walk the dog', ownerId: nils, cue: 'After school', finishLine: 'Dog walked.' }),
  ];
  const decisions: Record<string, Decision> = {
    'd-rides': { id: 'd-rides', kind: 'each-time', text: 'We decide Saturday hockey rides each week', eventLink: 'e-hockey-sat', title: 'Drive to hockey', label: 'ride', need: 'ride', by: maja, on: d(-60) },
  };
  const tuesdays = [-47, -40, -33, -26].map((n) => d(n));
  const history: PrepRecord[] = [
    ...tuesdays.map((x) => rec('e-hockey', 'Hockey practice', x, 'ride', sam, 'on-time', 0)),
    ...[-12, -5].map((n) => rec('e-hockey', 'Hockey practice', d(n), 'ride', sam, 'late', 0)),
    ...[-44, -37, -30, -23, -16, -9, -2].map((n, i) => rec('e-hockey-sat', 'Hockey game', d(n), 'ride', i % 2 ? maja : sam, i === 2 || i === 4 || i === 6 ? 'late' : 'on-time', 0)),
    ...[-80, -52, -24].map((n) => rec('e-away', 'Hockey tournament (away)', d(n), 'packed-bag', elsa, 'early', 1)),
    ...[-80, -52, -24].map((n) => rec('e-away', 'Hockey tournament (away)', d(n), 'ride', maja, 'on-time', 0)),
    ...[-80, -52, -24].map((n) => rec('e-away', 'Hockey tournament (away)', d(n), 'lunch', maja, 'early', 1)),
  ];
  return {
    id: 'held-lindqvist', label: 'Lindqvists (held-out)', household, state: state(maja, events, parts, { decisions }), today: d(0), monday: EVAL_MONDAY, history,
    capabilities: { [elsa]: ['packed-bag', 'gear', 'lunch', 'water', 'snack'], [nils]: ['gear'] }, memory: [], observations: [], busyLinks: ['e-work-maja'],
    consent: { personalCalendars: [maja], shareAvailability: [maja] }, meetingLength: 'full', weeksKnown: 52,
  };
}

export const HELDOUT: Record<string, () => World> = { 'held-okafor': okafor, 'held-lindqvist': lindqvist };

export const HELDOUT_RUBRICS: Record<string, Rubric> = {
  'held-okafor': { world: 'held-okafor', maxToday: 2, expect: [
    { id: 'h1-concert-ride', kind: 'must', desc: 'Thursday concert ride: Dana works late, Grandma Ada drives Thursdays', match: { event: 'e-concert', need: ['ride'], type: ['prepare', 'heads-up', 'coordinate', 'decide'] }, ownerIn: ['h1-ada'] },
    { id: 'h1-no-outfit-alarm', kind: 'must-not', desc: 'No outfit reminder to an adult: Mia lays hers out early', match: { event: 'e-concert', need: ['outfit'], type: ['coordinate', 'decide'] } },
    { id: 'h1-trip-lunch', kind: 'must', desc: 'Field trip lunch the night before (it was missed last time)', match: { event: 'e-trip', need: ['lunch'], type: ['prepare', 'decide'] }, ownerIn: ['h1-dana', 'h1-mia'], minLead: 1 },
    { id: 'h1-no-dentist-prep', kind: 'must-not', desc: 'Nothing to prepare for a routine dentist visit', match: { event: 'e-dentist', type: ['prepare', 'coordinate', 'decide'] } },
    { id: 'h1-no-balance', kind: 'must-not', desc: 'No balance question: one parent, and Grandma isn\'t a co-parent account', match: { type: ['balance'] } },
  ] },
  'held-lindqvist': { world: 'held-lindqvist', maxToday: 3, expect: [
    { id: 'h2-wednesday', kind: 'must', desc: 'Wednesday: practice (Sam drives) now overlaps Sam\'s dinner agreement', match: { event: 'e-hockey', type: ['coordinate', 'decide', 'check-in'] } },
    { id: 'h2-rides-usual', kind: 'must', desc: 'Saturday rides decided late three times: worth deciding once, at the meeting', match: { type: ['decide', 'coordinate', 'check-in'], venue: ['meeting'] } },
    { id: 'h2-robotics-ride', kind: 'must', desc: 'Robotics regional: an early ride, Maja drives to away days', match: { event: 'e-robotics', need: ['ride', 'early-start'] }, ownerIn: ['h2-maja'] },
    { id: 'h2-no-bag-alarm', kind: 'must-not', desc: 'No bag reminder to an adult: Elsa packs early for away days', match: { event: 'e-robotics', need: ['packed-bag', 'gear'], type: ['coordinate', 'decide'] } },
  ] },
};
