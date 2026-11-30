/**
 * Choose the support from the need (blueprint §17, §28): the smallest effective help for the actual gap, explained.
 *
 * Different problems, not degrees of motivation or compliance (`GapKind`, types.ts):
 *   skill / sequence  doesn't know how, or several steps get mixed up   → teach; a Responsibility Card; a Routine Chart
 *   habit             knows how, doesn't start                          → a Habit Card where it happens
 *   finish            starts, doesn't finish well                       → the Habit Card's "Done when" (one card, not two)
 *   one-thing         one particular item is forgotten                  → a Checkpoint
 *   environment       no easy place or setup for it                     → set it up, and a cue where things live
 *   coordination      several people's parts have to fit                → the Family Rhythm, not a new chart
 *
 * Where the gap comes from, in this order, never invented:
 *   1. the family's own answer (one natural question, asked only when it matters; `questionFor`);
 *   2. the development record: Launch → owned; the last check-in's signal when "partly" or "not yet"
 *      (performance → skill, consistency → habit, ownership → finish); Model/Assist chosen by the family → learning;
 *   3. otherwise unknown: no printable. Coaching, the agreement, and the question when it's useful.
 * Age never decides the gap; it only adapts wording and how much a sheet shows. Which format meets each gap, and
 * where it goes, comes from the resource's own `intel`. Pure. Over time decisions: ./adapt.ts.
 */
import type { DevelopmentRecord } from '../family-development/records';
import { cardForSkill, type DeckCard } from './cards';
import { printedSteps, type PreparedChild } from './prepare';
import { FORMATS, type Format, type GapKind, type ResponsibilityResource } from './types';

export type Need = 'learning-how' | 'forgets-to-start' | 'stops-short' | 'many-steps' | 'one-thing' | 'no-place' | 'coordinating' | 'talk-is-enough';
export type Gap = GapKind | 'none' | 'owned' | 'unknown';
export type SupportKind = 'coaching' | 'responsibility-card' | 'routine-chart' | 'habit-card' | 'checkpoint' | 'place-cues' | 'family-rhythm' | 'keep-existing' | 'nothing-new';
export type Purpose = 'teaching' | 'ongoing' | 'family-system';

/** The internal categories. Parents see one natural question instead (`questionFor`); the full list is for the free builder. */
export const NEED_QUESTION = 'What’s getting in the way?';
export const NEEDS: readonly { id: Need; label: string; gap: Gap }[] = [
  { id: 'learning-how', label: 'They’re still learning how to do it', gap: 'skill' },
  { id: 'forgets-to-start', label: 'They know how, but forget to start', gap: 'habit' },
  { id: 'stops-short', label: 'They start, but it isn’t really finished', gap: 'finish' },
  { id: 'many-steps', label: 'Several steps get mixed up or skipped', gap: 'sequence' },
  { id: 'one-thing', label: 'One thing keeps getting forgotten', gap: 'one-thing' },
  { id: 'no-place', label: 'There’s no easy place or setup for it', gap: 'environment' },
  { id: 'coordinating', label: 'Several of us need to work together on it', gap: 'coordination' },
  { id: 'talk-is-enough', label: 'Talking it over is enough for now', gap: 'none' },
];
export const needForGap = (gap: GapKind): Need => NEEDS.find((n) => n.gap === gap)!.id;

/** Each support is one of the six locked formats (or no printable). */
export const FORMAT_OF: Record<SupportKind, Format | null> = {
  coaching: null, 'responsibility-card': 'responsibility-card', 'routine-chart': 'routine-chart', 'habit-card': 'habit-card',
  checkpoint: 'small-reminder', 'place-cues': 'small-reminder', 'family-rhythm': 'family-rhythm', 'keep-existing': null, 'nothing-new': null,
};
export const SUPPORT_LABEL: Record<SupportKind, string> = {
  coaching: 'Coaching and practice, no printable',
  'responsibility-card': 'Responsibility Card',
  'routine-chart': 'Routine Chart (full sheet)',
  'habit-card': 'Habit Card (quarter sheet)',
  checkpoint: 'Checkpoint (eighth sheet)',
  'place-cues': 'Environmental Cues (eighth sheet)',
  'family-rhythm': 'Family Rhythm Chart',
  'keep-existing': 'Keep what you have',
  'nothing-new': 'Nothing new',
};
export const promiseOf = (k: SupportKind) => (FORMAT_OF[k] ? FORMATS[FORMAT_OF[k]!].promise : null);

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
  /** Parent-facing: shown in the app and the optional guide, never printed on the child's card. */
  placement: string | null;
  /** Environmental setup to try first or alongside (from the resource's intel). */
  setup?: readonly string[];
  review: string;
  basis: 'family-answer' | 'check-in' | 'family-stage' | 'owned' | 'unknown';
  /** Ask the family the resource's one natural question (skippable), because nothing says what the gap is. */
  ask: boolean;
}

/** The one natural question for this child and resource, with its answers (skippable). */
export function questionFor(resource: ResponsibilityResource, name: string) {
  return { text: resource.intel.question.text.replace(/\{name\}/g, name), answers: resource.intel.question.answers };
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
  const intel = resource.intel;
  const { gap, basis, why: reason } = gapFor(record, input.need);
  const has = (k: SupportKind) => (input.existing ?? []).includes(k);
  const card = (record && cardForSkill(record.skillId)) || resource.skills.map(cardForSkill).find(Boolean) || null;
  const steps = printedSteps(child);
  const name = child.name;
  const base = { card: null as DeckCard | null, basis, ask: false };
  const how = (g: GapKind) => intel.gaps[g]?.how;
  const place = (f: Format) => intel.placement[f] ?? null;
  const keep = (kind: SupportKind, text: string): SupportChoice | null =>
    has(kind) ? { ...base, gap, outcome: outcomeOf(gap), supports: ['keep-existing'], why: [reason, text], purpose: null, placement: null, review: 'Talk about it at the next Family Meeting; update the one you have if the wording no longer fits.' } : null;

  switch (gap) {
    case 'owned':
      return { ...base, gap, outcome: null, supports: has('habit-card') || has('routine-chart') || has('checkpoint') || has('place-cues') ? ['keep-existing'] : ['nothing-new'], why: [reason, 'Nothing new is needed. A reminder that still helps can stay: owning it means not needing to be told, not doing without the reminder.'], purpose: null, placement: null, review: 'Only if something changes. Nothing is scheduled.' };
    case 'none':
      return { ...base, gap, outcome: null, supports: ['coaching'], why: [reason, 'A clear agreement and some practice are often enough. No printable.'], purpose: null, placement: null, review: 'At the next Family Meeting, only if it comes up.' };
    case 'unknown':
      return { ...base, gap, outcome: null, supports: ['coaching'], ask: true, why: [reason, 'Until you know what gets in the way, start with the conversation and practice. Nothing to print yet.'], purpose: null, placement: null, review: `If it helps, at the next meeting: “${questionFor(resource, name).text}”` };
    case 'skill': {
      const supports: SupportKind[] = card ? ['responsibility-card'] : ['coaching'];
      const why = [reason, card ? `A Responsibility Card covers this: “${card.title}”. Show it, then do it together.` : 'Show it, then do it together, a few times. No card covers this one.'];
      if (steps.length >= 3 && (child.band === 'early' || child.band === 'preschool') && !has('routine-chart')) {
        supports.push('routine-chart');
        why.push(`${name} is learning ${steps.length} related steps. ${how('sequence') ?? 'A picture Routine Chart keeps them in order until they stick.'}`);
      }
      return { ...base, gap, outcome: 'skill', card, supports, why, purpose: 'teaching', placement: supports.includes('routine-chart') ? place('routine-chart') : null, review: 'A teaching support: review at the next Family Meeting, and let it go once the steps happen without it.' };
    }
    case 'habit':
      return keep('habit-card', 'The Habit Card you have already does this job. Keep it where it is.') ?? {
        ...base, gap, outcome: 'habit', supports: ['habit-card'],
        why: [reason, `${name} knows how. What’s missing is starting at the cue without a reminder. ${how('habit') ?? ''}`.trim()],
        purpose: 'ongoing', placement: place('habit-card'), review: 'In two weeks: does it happen at the cue without a reminder? Keep the card as long as it helps.',
      };
    case 'finish':
      return keep('habit-card', 'Make the “Done when” on the card you already have clearer, rather than printing a second one.') ?? {
        ...base, gap, outcome: 'ownership', supports: ['habit-card'],
        why: [reason, `${name} starts but stops short. The card puts what finished looks like under the action, so ${name} can check it alone: one card, not two.`],
        purpose: 'ongoing', placement: place('habit-card'), review: 'In two weeks: is it finished when it’s “done”? Change the “Done when” words if they aren’t clear.',
      };
    case 'sequence':
      return keep('routine-chart', 'Update the Routine Chart you have instead of adding a new one.') ?? {
        ...base, gap, outcome: 'skill', supports: ['routine-chart'],
        why: [reason, `${steps.length} related steps in one moment. ${how('sequence') ?? ''}`.trim()],
        purpose: 'teaching', placement: place('routine-chart'), review: 'At the next meeting; once the order sticks, a Habit Card can replace the chart.',
      };
    case 'one-thing': {
      const step = steps.find((s) => s.id === input.forgottenStep) ?? steps.find((s) => s.id.startsWith('activity')) ?? null;
      return {
        ...base, gap, outcome: 'ownership', supports: ['checkpoint'], step: step?.id,
        why: [reason, step ? `Everything else happens. A small Checkpoint for just this: “${step.text}”${step.when ? ` (${step.when.replace('Night before:', 'the night before')})` : ''}.` : 'A small Checkpoint for the one thing that gets missed.'],
        purpose: 'ongoing', placement: place('small-reminder'), review: 'Let it go once the thing stops being forgotten, or keep it if it’s simply useful.',
      };
    }
    case 'environment':
      return {
        ...base, gap, outcome: 'habit', supports: ['place-cues'], setup: intel.environment,
        why: [reason, `It’s hard to do without a place for it. Set it up first: ${intel.environment[0]?.replace(/\.$/, '').toLowerCase() ?? 'a spot that’s easy to reach'}. Small cues mark where things live.`],
        purpose: 'ongoing', placement: place('small-reminder'), review: 'At the next meeting: is the new spot used? Cues can stay as long as the spot does.',
      };
    case 'coordination':
      return { ...base, gap, outcome: 'ownership', supports: ['family-rhythm'], why: [reason, 'This needs several people at the same moment. It belongs on your Family Rhythm: add or change that moment there instead of making a separate chart.'], purpose: 'family-system', placement: 'Where the family already looks: the kitchen or by the calendar.', review: 'Revisit the whole rhythm in a Family Meeting each season.' };
  }
}

const outcomeOf = (g: Gap): SupportChoice['outcome'] => (g === 'skill' || g === 'sequence' ? 'skill' : g === 'habit' || g === 'environment' ? 'habit' : g === 'finish' || g === 'one-thing' || g === 'coordination' ? 'ownership' : null);
