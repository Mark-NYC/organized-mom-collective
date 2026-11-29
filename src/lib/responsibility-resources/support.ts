/**
 * Choose the support from the need (blueprint §17): the smallest effective help for the actual gap, explained.
 *
 * Three developmental outcomes, one framework (MAWL stays the progression; these name what's missing):
 *   - skill      knowing HOW (Model/Assist mechanics)            → teach it; a Responsibility Card where one exists
 *   - habit      remembering and STARTING at the cue             → a Habit Card or a cue where it happens
 *   - ownership  noticing, preparing, doing AND checking         → a definition of done, a checkpoint
 * A sequence problem (several related steps) is a Routine Chart; several people coordinating is a Family Rhythm Chart.
 *
 * Where the gap comes from, in this order, never invented:
 *   1. the family's own answer to "What's getting in the way?" (one optional question, asked only for this job);
 *   2. the development record: Launch → nothing new; the last check-in's signal (performance → skill,
 *      consistency → habit, ownership → finish) when it was "partly" or "not yet"; Model/Assist → still learning;
 *   3. otherwise unknown: no printable is assumed. Coaching and the meeting conversation, and the question.
 * Pure; reads nothing else. The family can always choose a different support (the page offers every format).
 */
import type { DevelopmentRecord } from '../family-development/records';
import { cardForSkill, type DeckCard } from './cards';
import { printedSteps, type PreparedChild } from './prepare';
import type { ResponsibilityResource } from './types';

export type Need = 'learning-how' | 'forgets-to-start' | 'stops-short' | 'many-steps' | 'one-thing' | 'coordinating' | 'talk-is-enough';
export type Gap = 'skill' | 'habit' | 'finish' | 'sequence' | 'one-thing' | 'coordination' | 'none' | 'owned' | 'unknown';
export type SupportKind = 'coaching' | 'responsibility-card' | 'routine-chart' | 'habit-card' | 'checkpoint' | 'place-cues' | 'family-rhythm' | 'keep-existing' | 'nothing-new';
export type Purpose = 'teaching' | 'ongoing' | 'family-system';

export const NEED_QUESTION = 'What’s getting in the way?';
export const NEEDS: readonly { id: Need; label: string; gap: Gap }[] = [
  { id: 'learning-how', label: 'They’re still learning how to do it', gap: 'skill' },
  { id: 'forgets-to-start', label: 'They know how, but forget to start', gap: 'habit' },
  { id: 'stops-short', label: 'They start, but it isn’t really finished', gap: 'finish' },
  { id: 'many-steps', label: 'Several steps get mixed up or skipped', gap: 'sequence' },
  { id: 'one-thing', label: 'One thing keeps getting forgotten', gap: 'one-thing' },
  { id: 'coordinating', label: 'Several of us need to work together on it', gap: 'coordination' },
  { id: 'talk-is-enough', label: 'Talking it over is enough for now', gap: 'none' },
];

export const SUPPORT_LABEL: Record<SupportKind, string> = {
  coaching: 'Coaching and practice, no printable',
  'responsibility-card': 'Responsibility Card',
  'routine-chart': 'Routine Chart (full sheet)',
  'habit-card': 'Habit Card (quarter sheet)',
  checkpoint: 'Checkpoint Reminder (eighth sheet)',
  'place-cues': 'Cues where it happens (8 per sheet)',
  'family-rhythm': 'Family Rhythm Chart',
  'keep-existing': 'Keep what you have',
  'nothing-new': 'Nothing new',
};

export interface SupportInput {
  resource: ResponsibilityResource;
  child: PreparedChild;
  record: DevelopmentRecord | null;
  /** The family's answer, if they gave one. */
  need?: Need | null;
  /** For "one thing": the step id it is (an activity step or any step). */
  forgottenStep?: string | null;
  /** Supports already printed and in use for this child and responsibility (the family's approved prints). */
  existing?: readonly SupportKind[];
}

export interface SupportChoice {
  gap: Gap;
  /** Which of the three outcomes the support works on. */
  outcome: 'skill' | 'habit' | 'ownership' | null;
  /** Primary first; often one. Never more than two physical items. */
  supports: SupportKind[];
  card: DeckCard | null;
  /** For a checkpoint: which step. */
  step?: string;
  why: string[];
  purpose: Purpose | null;
  placement: string | null;
  review: string;
  /** Where the gap came from, for honesty in the UI. */
  basis: 'family-answer' | 'check-in' | 'family-stage' | 'owned' | 'unknown';
  /** Ask the family, because nothing says what the gap is. */
  ask: boolean;
}

/** Where the gap comes from (see the header). */
export function gapFor(record: DevelopmentRecord | null, need?: Need | null): { gap: Gap; basis: SupportChoice['basis']; why: string } {
  if (need) {
    const n = NEEDS.find((x) => x.id === need)!;
    return { gap: n.gap, basis: 'family-answer', why: `You said: “${n.label}.”` };
  }
  if (record?.status === 'launched') return { gap: 'owned', basis: 'owned', why: 'Your family handed this over. It’s theirs.' };
  if (record?.status === 'active' && (record.lastValue === 'partial' || record.lastValue === 'not-yet')) {
    const word = record.lastValue === 'partial' ? 'partly' : 'not yet';
    if (record.lastSignal === 'performance') return { gap: 'skill', basis: 'check-in', why: `Last check-in: doing the steps, ${word}.` };
    if (record.lastSignal === 'consistency') return { gap: 'habit', basis: 'check-in', why: `Last check-in: happening at the usual moment without a reminder, ${word}.` };
    if (record.lastSignal === 'ownership') return { gap: 'finish', basis: 'check-in', why: `Last check-in: still theirs from start to finish, ${word}.` };
  }
  if (record?.status === 'active' && (record.stage === 'model' || record.stage === 'assist')) {
    return { gap: 'skill', basis: 'family-stage', why: 'Your family chose to start by showing it and doing it together.' };
  }
  return { gap: 'unknown', basis: 'unknown', why: 'We don’t know yet what, if anything, gets in the way.' };
}

export function chooseSupport(input: SupportInput): SupportChoice {
  const { child, record, resource } = input;
  const { gap, basis, why: reason } = gapFor(record, input.need);
  const has = (k: SupportKind) => (input.existing ?? []).includes(k);
  const skill = record?.skillId ?? resource.skills[0];
  const card = cardForSkill(skill);
  const steps = printedSteps(child);
  const name = child.name;
  const base = { card: null as DeckCard | null, basis, ask: false };
  const keep = (kind: SupportKind, text: string): SupportChoice | null =>
    has(kind) ? { ...base, gap, outcome: outcomeOf(gap), supports: ['keep-existing'], why: [reason, text], purpose: null, placement: null, review: 'Talk about it at the next Family Meeting; update the one you have if the wording no longer fits.' } : null;

  switch (gap) {
    case 'owned':
      return { ...base, gap, outcome: null, supports: has('habit-card') || has('routine-chart') || has('checkpoint') ? ['keep-existing'] : ['nothing-new'], why: [reason, 'Nothing new is needed. If a reminder still helps, it can stay up: owning it means not needing to be told, not doing without the reminder.'], purpose: null, placement: null, review: 'Ask about it every few weeks in the meeting. Simplify or retire a support only if it’s no longer used.' };
    case 'none':
      return { ...base, gap, outcome: null, supports: ['coaching'], why: [reason, 'A clear agreement and some practice are often enough. No printable.'], purpose: null, placement: null, review: 'Check in at the next Family Meeting. If it slips, choose a support then.' };
    case 'unknown':
      return { ...base, gap, outcome: null, supports: ['coaching'], ask: true, why: [reason, 'Until you know what gets in the way, start with the conversation and practice. Nothing to print yet.'], purpose: null, placement: null, review: `Ask at the next meeting: “${NEED_QUESTION}”` };
    case 'skill': {
      const supports: SupportKind[] = card ? ['responsibility-card'] : ['coaching'];
      const why = [reason, card ? `Your Responsibility Card “${card.title}” teaches the steps. Show it, then do it together.` : 'Show it, then do it together, a few times. No card covers this yet.'];
      if (steps.length >= 3 && (child.band === 'early' || child.band === 'preschool')) {
        supports.push('routine-chart');
        why.push(`${name} is learning ${steps.length} related steps. A picture Routine Chart keeps them in order until they stick.`);
      }
      return { ...base, gap, outcome: 'skill', card, supports, why, purpose: 'teaching', placement: supports.includes('routine-chart') ? resource.placement : null, review: 'A teaching support: review at the next Family Meeting, and retire it once the steps happen without it.' };
    }
    case 'habit':
      return keep('habit-card', 'The Habit Card you have already does this job. Keep it where the action happens.') ?? {
        ...base, gap, outcome: 'habit', supports: ['habit-card'],
        why: [reason, `${name} knows how. What’s missing is starting at the cue without a reminder: one quarter-sheet card, ${child.cue.toLowerCase()}, placed where it happens.`],
        purpose: 'ongoing', placement: resource.supports.habitCard.keepIt, review: 'Ask in two weeks: does it happen at the cue without a reminder? Keep the card as long as it helps.',
      };
    case 'finish':
      return keep('habit-card', 'Add a clearer “Done when” to the card you already have, rather than printing a second one.') ?? {
        ...base, gap, outcome: 'ownership', supports: ['habit-card'],
        why: [reason, `${name} starts but stops short. The card puts what finished looks like right under the action, so ${name} can check it alone: one card, not two.`],
        purpose: 'ongoing', placement: resource.supports.habitCard.keepIt, review: 'Ask in two weeks: is it finished when it’s “done”? Update the “Done when” words if needed.',
      };
    case 'sequence':
      return keep('routine-chart', 'Update the Routine Chart you have instead of adding a new one.') ?? {
        ...base, gap, outcome: 'skill', supports: ['routine-chart'],
        why: [reason, `${steps.length} related steps in one moment: a Routine Chart shows them in order with pictures, so ${name} can follow it without asking.`],
        purpose: 'teaching', placement: resource.placement, review: 'Review at the next Family Meeting; once the order sticks, a Habit Card can replace the chart.',
      };
    case 'one-thing': {
      const step = steps.find((s) => s.id === input.forgottenStep) ?? steps.find((s) => s.id.startsWith('activity')) ?? null;
      return {
        ...base, gap, outcome: 'ownership', supports: ['checkpoint'], step: step?.id,
        why: [reason, step ? `Everything else happens. A small Checkpoint Reminder for just this: “${step.text}”${step.when ? ` (${step.when.replace("Night before:", "the night before")})` : ''}.` : 'A small Checkpoint Reminder for the one thing that gets missed.'],
        purpose: 'ongoing', placement: 'On the door or right where the bag waits, at the moment it’s needed', review: 'A temporary support: retire it once the thing stops being forgotten.',
      };
    }
    case 'coordination':
      return { ...base, gap, outcome: 'ownership', supports: ['family-rhythm'], why: [reason, 'This needs several people at the same moment. Your Family Rhythm (one sheet for everyone) is the place for it: add this job there instead of making a separate chart.'], purpose: 'family-system', placement: 'Where the family already looks: by the calendar or in the kitchen', review: 'Revisit the whole rhythm in a Family Meeting each season.' };
  }
}

const outcomeOf = (g: Gap): SupportChoice['outcome'] => (g === 'skill' || g === 'sequence' ? 'skill' : g === 'habit' ? 'habit' : g === 'finish' || g === 'one-thing' || g === 'coordination' ? 'ownership' : null);
