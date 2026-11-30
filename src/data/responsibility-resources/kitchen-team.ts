/**
 * After-Dinner Kitchen Team: everyone contributes to one shared moment of the family's existing rhythm
 * (blueprint §32). Not another chart and not another data model: it proposes rows for the After Dinner moment of the
 * family's living Family Rhythm (`RhythmState`, src/lib/club/engines/family-rhythm.ts, the March and Welcome engine),
 * applies them only when the family accepts, and prints a half-sheet view of that one moment for the kitchen.
 *
 * Jobs are the rhythm engine's own library (`JOBS`, anchor 'dinner'), so ages, safety (adult jobs), pets and duplicate
 * rules are the engine's. Skills and the Responsibility Cards that cover a job are listed by the titles the repository
 * holds; card contents are never quoted.
 */
import type { ResourceIntel } from '../../lib/responsibility-resources/types';
import type { AnchorId } from '../../lib/club/engines/family-rhythm';

export interface TeamResource {
  id: string;
  version: number;
  title: string;
  /** The Family Rhythm anchor this team view belongs to. */
  anchor: AnchorId;
  /** Rhythm jobs offered, in the order a part is offered to someone who has none. */
  jobs: readonly { job: string; skill: string | null; card?: number }[];
  sheet: { kicker: string; title: string; motto: string; finishLabel: string };
  intel: ResourceIntel;
  meeting: { focus: string; talk: readonly string[]; practice: string };
}

export const kitchenTeam: TeamResource = {
  id: 'kitchen-team',
  version: 1,
  title: 'After-Dinner Kitchen Team',
  anchor: 'dinner',
  jobs: [
    { job: 'd-clear', skill: 'dishes', card: 34 },
    { job: 'd-wipe', skill: 'counters', card: 36 },
    { job: 'd-sweep', skill: 'sweep', card: 32 },
    { job: 'd-load', skill: 'kitchen' },
    { job: 'd-leftovers', skill: null },
    { job: 'd-trash', skill: 'trash', card: 37 },
    { job: 'd-plate', skill: 'dishes' },
  ],
  sheet: { kicker: 'Our kitchen team', title: 'After Dinner', motto: 'Everyone’s part. Five minutes.', finishLabel: 'Kitchen ready when' },
  intel: {
    problem: 'After dinner, one person ends up clearing, wiping and loading while everyone else drifts away.',
    responsibilities: ['growth:help-with-meals', 'category:meals', 'category:cleaning', 'rhythm:d-clear', 'rhythm:d-wipe', 'rhythm:d-sweep', 'rhythm:d-load', 'rhythm:d-trash', 'rhythm:d-plate'],
    gaps: {
      coordination: { format: 'family-rhythm', how: 'One moment on the Family Rhythm, everyone with one part; a half-sheet view hangs in the kitchen.' },
      skill: { format: 'responsibility-card', how: 'Cards #34, #36, #32 and #37 cover clearing, wiping, sweeping and the trash.' },
      finish: { format: 'family-rhythm', how: 'Each part says what done looks like; the moment’s finish line is everyone’s together.' },
      habit: { format: 'family-rhythm', how: 'The shared cue is dinner finishing: nobody needs a separate reminder.' },
    },
    prerequisites: ['Can carry a plate safely.', 'Knows where things go in the kitchen.'],
    development: [
      'Younger children: clearing their own plate or the table; an adult nearby for glass and knives.',
      'Older children: wiping, sweeping, loading; one whole part, not “helping”.',
      'Adults have a part too: the point is the team, not delegating.',
      'The engine’s own age and safety rules apply: adult jobs stay with adults and teens.',
    ],
    triggers: ['Dinner finishes'],
    environment: ['Cloth and spray where a child can reach them.', 'A step stool for the sink if needed.', 'A known spot for leftovers containers.'],
    placement: { 'family-rhythm': 'Half sheet in the kitchen, at eye level, by the sink or on the fridge.' },
    evidence: {
      working: ['The kitchen is ready within a few minutes of dinner without anyone directing.', 'Each person starts their own part.'],
      adjust: ['One person still ends up doing most of it.', 'A part keeps getting skipped.', 'Arguments about whose turn it is.'],
    },
    reduce: ['Once everyone starts without the sheet, it can come down: the rhythm stays.'],
    retire: ['The half sheet goes when nobody looks at it. The rhythm itself is the family system and stays.'],
    compatible: ['card:34', 'card:36', 'card:32', 'card:37', 'month:3', 'month:4', 'month:10', 'month:11'],
    conflicts: ['month:3 and the Welcome Family Rhythm: this updates their After Dinner moment, never a second chart.', 'month:4 Dinner Team is about making the meal; this is after it.'],
    question: {
      text: 'Is the kitchen hard because nobody knows their part, or because {name} still needs to learn the job?',
      answers: [{ label: 'Nobody knows their part', gap: 'coordination' }, { label: 'Still learning the job', gap: 'skill' }],
    },
  },
  meeting: {
    focus: 'After dinner, everyone has a part, and the kitchen is ready in five minutes.',
    talk: ['Who does what after dinner right now?', 'What does a ready kitchen look like?', 'Which part would you like to own?'],
    practice: 'After tonight’s dinner, everyone does their part once, together, and checks the finish line on the sheet.',
  },
};
