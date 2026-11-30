/**
 * The four consolidated seasonal kits (blueprint §43): March, September, October and November as contributions to the
 * family's existing state instead of four separate "who does what" sheets. Each keeps its own developmental purpose and
 * season; what changes is where its work lands. Live monthly pages are unchanged; this drives the prototype only.
 *
 * March and October are Family Rhythm moments (the March/Welcome engine's own job library, so its age, adult, pet and
 * duplicate rules apply). September uses the shared Habit Card. November reuses its own engine (`generateOwnership`)
 * for whole jobs, shown as a half-sheet view; its whole jobs are agreements (club_responsibilities), not a new model.
 */
import type { TeamResource } from './kitchen-team';

const common = {
  prerequisites: [] as string[],
  environment: [] as string[],
  compatible: [] as string[],
};

export interface SeasonalKit {
  month: 3 | 9 | 10 | 11;
  title: string;
  /** The distinct developmental purpose, kept. */
  purpose: string;
  /** Where the kit's work lands. */
  lands: 'rhythm-moment' | 'habit-cards' | 'whole-jobs';
  /** What it no longer prints separately. */
  replaces: string;
  team?: TeamResource;
}

/** March: a morning moment for spring, everyone with a part. */
export const marchMoment: TeamResource = {
  id: 'march-spring-moment', version: 1, title: 'Our spring morning', anchor: 'breakfast',
  jobs: [{ job: 'b-dishes', skill: 'dishes' }, { job: 'b-bed', skill: 'bed', card: 28 }, { job: 'b-table', skill: 'counters', card: 36 }, { job: 'b-food', skill: null }, { job: 'b-pets', skill: 'pet', card: 41 }, { job: 'b-dishwasher', skill: 'dishwasher' }],
  sheet: { kicker: 'Our morning team', title: 'After Breakfast', motto: 'Everyone’s part. Then the day.', finishLabel: 'Morning ready when' },
  intel: {
    ...common,
    problem: 'Mornings start with one person clearing up after everyone.',
    responsibilities: ['category:meals', 'rhythm:b-dishes', 'rhythm:b-bed', 'rhythm:b-table'],
    gaps: { coordination: { format: 'family-rhythm', how: 'One moment on the Family Rhythm with everyone’s part.' } },
    development: ['Younger children: their own dishes and bed; older ones a household job.'],
    triggers: ['Breakfast finishes'],
    placement: { 'family-rhythm': 'On the Family Rhythm; a half sheet by the table if useful.' },
    evidence: { working: ['The table is clear before everyone leaves.'], adjust: ['One person still clears most mornings.'] },
    reduce: ['Once it runs without the sheet, the moment stays on the rhythm and the half sheet can go.'],
    retire: ['The half sheet goes when nobody looks at it.'],
    conflicts: ['Updates the living Family Rhythm; never a second chart.'],
    question: { text: 'Is the morning hard because nobody knows their part, or because {name} still needs to learn it?', answers: [{ label: 'Nobody knows their part', gap: 'coordination' }, { label: 'Still learning', gap: 'skill' }] },
  },
  meeting: { focus: 'Spring mornings: everyone has a part after breakfast.', talk: ['What happens after breakfast now, and who does it?'], practice: 'After tomorrow’s breakfast, everyone does their part once.' },
};

/** October: the Daily Reset as a bedtime wind-down moment (its parent back stays as the coaching guide). */
export const octoberMoment: TeamResource = {
  id: 'october-reset-moment', version: 1, title: 'Our daily reset', anchor: 'teeth',
  jobs: [{ job: 't-toys', skill: 'toys', card: 29 }, { job: 't-clothes', skill: 'hamper' }, { job: 't-bathroom', skill: null }, { job: 't-shared-toys', skill: 'toys' }],
  sheet: { kicker: 'Our daily reset', title: 'After Brushing Teeth', motto: 'Notice the moment. Reset. Then rest.', finishLabel: 'Reset when' },
  intel: {
    ...common,
    problem: 'Every evening the same mess gets picked up by the same person.',
    responsibilities: ['category:cleaning', 'rhythm:t-toys', 'rhythm:t-clothes'],
    gaps: { coordination: { format: 'family-rhythm', how: 'A moment on the Family Rhythm: each child resets their own things.' } },
    development: ['Each child resets their own things; nothing that makes one child everyone’s reminder.', 'Adults take the shared things, together with whoever is free.'],
    triggers: ['Teeth are brushed'],
    placement: { 'family-rhythm': 'On the Family Rhythm; a half sheet by the bathroom or bedroom door if useful.' },
    evidence: { working: ['Floors are clear at bedtime without asking.'], adjust: ['The reset turns into an argument at bedtime.'] },
    reduce: ['When it runs on its own, the half sheet can go; the moment stays.'],
    retire: ['The half sheet goes when nobody looks at it.'],
    conflicts: ['Room Reset (bedroom) and October’s Daily Reset (shared spaces) are one moment on the rhythm, not two sheets.'],
    question: { text: 'Is the evening reset hard because nobody knows their part, or because {name} still needs to learn it?', answers: [{ label: 'Nobody knows their part', gap: 'coordination' }, { label: 'Still learning', gap: 'skill' }] },
  },
  meeting: { focus: 'Every evening, each of us resets our own things.', talk: ['What gets left out every evening?'], practice: 'Tonight after brushing teeth, everyone resets once, together.' },
};

export const SEASONAL_KITS: readonly SeasonalKit[] = [
  { month: 3, title: 'Our Family Rhythm', purpose: 'Shared moments: everyone owns a part of family life.', lands: 'rhythm-moment', replaces: 'A second, separate March rhythm sheet', team: marchMoment },
  { month: 9, title: 'Our Family Habit Cards', purpose: 'Habit formation: one cue, one action, a clear finish.', lands: 'habit-cards', replaces: 'September’s four fixed default cards' },
  { month: 10, title: 'Less asking. More doing.', purpose: 'Caring for shared spaces every day.', lands: 'rhythm-moment', replaces: 'A separate Daily Reset front sheet', team: octoberMoment },
  { month: 11, title: 'Our Family Ownership Plan', purpose: 'Whole-job ownership, adults included.', lands: 'whole-jobs', replaces: 'A separate landscape ownership chart' },
];
