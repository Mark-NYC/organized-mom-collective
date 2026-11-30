/**
 * Responsibility resources: the shape every resource is authored in (docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md §5).
 *
 * A resource is CONTENT about one responsibility transfer, independent of how it reaches a family (a scheduled monthly
 * Club resource, a Family Meeting recommendation, an on-demand pick, a one-time copy). It points at canonical skills
 * (src/lib/family-development/skills.ts) and is prepared for a family by one shared preparer (./prepare.ts) from the
 * existing personalization foundation and the family's development records. It never stores progress of its own: the
 * development record (household_development) is the only record of where a child is.
 *
 * Internal vocabulary stays MAWL (model · assist · watch · launch). Families read the four approved names
 * (FOCUS_LABEL): Show it · Do it together · Let them lead · Hand it over.
 */
import type { MawlStage } from '../family-development/framework';
import type { ActivityCategory } from '../../data/club/family-profile';

/** What part of the job the paper takes off the parent (annotation for authoring and QA, never a score). */
export type Transfer = 'remember' | 'initiate' | 'know-how' | 'complete' | 'recognize-finished';

/**
 * The six physical formats, locked (owner decision 2026-11-30). Each answers one need in the child's or family's
 * words. They are not stages: a child can skip one, go back to one, or keep a useful cue indefinitely. A new format
 * is added only when an important need can't be met by these six.
 */
export type Format = 'responsibility-card' | 'routine-chart' | 'habit-card' | 'small-reminder' | 'family-rhythm' | 'habit-builder';
export const FORMATS: Record<Format, { name: string; promise: string; size: string; perSheet: number | null }> = {
  'responsibility-card': { name: 'Responsibility Card', promise: 'Teach me how.', size: 'Physical card, 4 × 6 in', perSheet: null },
  'routine-chart': { name: 'Routine Chart', promise: 'Help me remember the sequence.', size: 'Full sheet', perSheet: 1 },
  'habit-card': { name: 'Habit Card', promise: 'Help me do it independently.', size: 'Quarter sheet', perSheet: 4 },
  'small-reminder': { name: 'Checkpoint or Environmental Cue', promise: 'Help me remember one thing.', size: 'Eighth sheet', perSheet: 8 },
  'family-rhythm': { name: 'Family Rhythm Chart', promise: 'Help us work together.', size: 'Full sheet, or a half-sheet view of one moment', perSheet: 1 },
  'habit-builder': { name: 'Family Habit Builder', promise: 'Help us establish or repair a habit.', size: 'Full sheet', perSheet: 1 },
};
/** Kept for the round-2 field name. */
export type ResourceFormat = Format;

/**
 * Why a child isn't doing it yet. These are different problems, not degrees of motivation or compliance:
 *   skill        doesn't know how                 sequence     several related steps get mixed up
 *   habit        knows how, doesn't start         one-thing    one particular item is forgotten
 *   finish       starts, doesn't finish well      environment  no easy place or setup for it
 *   coordination several people's parts have to fit together
 */
export type GapKind = 'skill' | 'sequence' | 'habit' | 'finish' | 'one-thing' | 'environment' | 'coordination';

/**
 * The resource intelligence layer: machine-readable facts the engine uses to select, personalize, adapt and retire a
 * resource (blueprint §27). Authored with the resource, reviewed like copy, versioned with it. Child-facing words,
 * parent teaching and the definition of done live in the resource's own fields; `intel` says how and when to use them.
 */
export interface ResourceIntel {
  /** The recurring problem, in a parent's words. */
  problem: string;
  /** Growth items, profile categories and Family Rhythm jobs this resource answers (crosswalk ids). */
  responsibilities: readonly string[];
  /** How each gap is met: the format (null = coaching, no printable) and what it does about the gap. */
  gaps: Partial<Record<GapKind, { format: Format | null; with?: Format; how: string }>>;
  /** What the child needs to be able to do first (observable; informational, never a gate). */
  prerequisites: readonly string[];
  /** What to keep in mind across ages and abilities. Age informs, never decides. */
  development: readonly string[];
  /** Natural triggers: existing events the job can follow (the preparer filters them per child). */
  triggers: readonly string[];
  /** Environmental setups that make it easier ("a hamper they can reach"). */
  environment: readonly string[];
  /** Where each support goes. Parent-facing: shown in the app and the guide, never printed on the child's card. */
  placement: Partial<Record<Format, string>>;
  /** What tells the family a support is working, or needs adjusting, from what they already see. */
  evidence: { working: readonly string[]; adjust: readonly string[] };
  /** When less help is enough, and when a support can go (only ever offered, never required). */
  reduce: readonly string[];
  retire: readonly string[];
  /** Resources this works with: `resource:<id>`, `card:<deck#>`, `month:<n>`, `rhythm:<job id>`. */
  compatible: readonly string[];
  /** Overlaps to avoid: what it would duplicate, and what to update instead. */
  conflicts: readonly string[];
  /**
   * The one natural question asked when the engine needs to know the gap and nothing says it (progressive disclosure).
   * Two or three answers, each a gap; always skippable. "{name}" is the child.
   */
  question: { text: Authored; answers: readonly { label: string; gap: GapKind }[] };
}

/** Age bands a resource writes for (src/lib/club/meeting-guide/stages.ts). 'child' = age not given. */
export type Band = 'preschool' | 'early' | 'middle' | 'teen';

/** The approved external names for the four MAWL stages (owner decision 2026-11-29). */
export const FOCUS_LABEL: Record<MawlStage, string> = {
  model: 'Show it',
  assist: 'Do it together',
  watch: 'Let them lead',
  launch: 'Hand it over',
};

/** One illustration from the approved collection, prepared for print by scripts/prepare-responsibility-icons.py. */
export type IconId =
  | 'backpack' | 'water-bottle' | 'lunch-box' | 'doing-homework' | 'putting-on-shoes' | 'sneakers'
  | 'book-stack' | 'evening-reset' | 'plan-the-week' | 'shoes-and-coat-away'
  | 'clothes-in-hamper' | 'made-bed' | 'toys-in-toy-basket' | 'clear-floor' | 'stack-of-clothes'
  | 'table-after-meal' | 'washing-dishes' | 'spray-bottle-and-cloth' | 'dishes-in-sink';
export const iconUrl = (id: IconId) => `/images/club/responsibility-icons/${id}.png`;

/**
 * Text that may carry tokens, filled only from the family's own data: {name}, {names}, {cue}, {activity},
 * {activityLower}, {days}. A token with no data never prints: the preparer drops what it can't fill.
 */
export type Authored = string;

export interface StepDef {
  /** Stable forever: a family's edits point at it. */
  id: string;
  icon: IconId;
  /** Wording by band; null = not a step at this band. */
  text: Partial<Record<Band, Authored | null>>;
  /** Short chip for the finish box ("Folder"). */
  chip: string;
  /** On by default unless `defaultOff`; a step that assumes something we can't know starts off. */
  defaultOff?: true;
  /** Why it starts off, in the editor ("We don't know if they take lunch."). */
  offReason?: string;
  /** One of these per activity the child has, in these categories (the child's own activities only). */
  perActivity?: readonly ActivityCategory[];
  /** Only for a child the family profile places in school (inSchool). */
  school?: true;
  /** Kept when the family makes it smaller ("Make it smaller" after a hard week). */
  essential?: true;
}

export interface FocusCopy {
  /** The line under the cue on the child's sheet ("We pack it together for now."). */
  support: Authored;
  /** The child's own week on the parent guide ("This week for {name}: …"). */
  thisWeek: Authored;
}

export interface ResponsibilityResource {
  id: string;
  /** Bump when printed wording changes; saved plans keep the version they were prepared from. */
  version: number;
  title: string;
  /** One line for libraries and recommendations. */
  summary: string;
  /** Canonical skill ids (skills.ts). The first is the foundation; later ones build on it. */
  skills: readonly string[];
  transfers: readonly Transfer[];
  outcome: string;
  /** The format it reaches for when a child is learning the steps (other gaps: `intel.gaps`). */
  format: Format;
  /** October's approach: a child-facing front per child plus one parent-facing coaching guide. */
  coachingGuide: true | false;
  /** Readiness is guidance (framework: age suggests, never limits). */
  readiness: {
    typicalAge: { from: number; to?: number };
    /** Observable signs, printed on the parent guide. */
    signsReady: readonly string[];
    /** Skills that usually come first (informational; the family can always start). */
    prerequisites: readonly string[];
  };
  /** Habit-library items this resource serves (src/data/club/habit-library.ts). */
  relatedHabits: readonly string[];
  /** Growth items from onboarding that ask for this (GROWTH_ITEMS ids). */
  growthItems: readonly string[];
  /** Cues in preference order; each passes personalize/cues.ts → cueFor for the child. */
  cues: readonly string[];
  /** The kicker and subtitle on the child's sheet, by band. */
  childTitle: string;
  subtitle: Record<Band, Authored>;
  steps: readonly StepDef[];
  /** "How do I know I'm finished?" by band. */
  finished: Record<Band, Authored>;
  /** Changed circumstances for Let them lead and Hand it over ("If tomorrow is different"). */
  different: readonly Authored[];
  /** Where the sheet and the thing live. */
  placement: string;
  motto: string;
  footCaps: string;
  /** The cut-out door card (September's habit-card language): for which bands by default. */
  doorCard: { bands: readonly Band[]; text: Authored };
  focus: Record<MawlStage, FocusCopy>;
  /** The parent coaching guide: skill-specific, written for this responsibility (never the library's template text). */
  guide: {
    title: string;
    why: Authored;
    ladder: Record<MawlStage, string>;
    /** When no stage is recorded or chosen. */
    notSure: string;
    say: readonly string[];
    skip: readonly string[];
    setup: readonly string[];
    notWorking: readonly string[];
    handOverWhen: string;
    nextMeeting: readonly string[];
  };
  /** The companion ten-minute Family Meeting, in the established four parts. */
  meeting: {
    focus: { title: string; text: Authored };
    /** By the family's first priority (PRIORITIES id): why it matters to them. Missing → focus.text only. */
    whyByPriority: Readonly<Record<string, string>>;
    talk: readonly Authored[];
    /** Asked only for a child with an activity on known days. */
    talkActivity: Authored;
    partChild: Authored;
    partGrownUps: string;
    /** Children not on a sheet (not in school, or not chosen): an optional, small way in. */
    partOthers: Authored;
    practice: string;
    agree: string;
  };
  /**
   * The right-sized supports this one resource can produce (blueprint §16), all from the same steps, cue and finish
   * line: the full Routine Chart is `childSheet`; these are the smaller ones.
   */
  supports: {
    /** Quarter sheet: one cue, one action, its definition of done. */
    /** `action` says what to do; the card's "Done when" is the resource's `finished`, so the two must not repeat. */
    habitCard: { title: Authored; action: Partial<Record<Band, Authored>>; icon: IconId };
    /** Eighth sheet, for the one thing that gets forgotten: an activity's gear, or one step. */
    checkpoint: { activityQuestion: Authored; activityAction: Authored; stepQuestion: Authored };
    /** Small labels where the action happens (8 per sheet). */
    placeCues: readonly { icon: IconId; text: Authored }[];
  };
  intel: ResourceIntel;
  safety?: { supervision: string; note: string };
  eligibility: {
    /** Signals that make it worth suggesting (the engine already chose the skill; this decides whether to attach). */
    suggestWhen: readonly ('wished-for' | 'agreed-skill' | 'needs-support' | 'engine-step')[];
    suppressWhen: readonly ('launched' | 'dismissed' | 'paused' | 'already-owned' | 'not-in-school')[];
  };
}
