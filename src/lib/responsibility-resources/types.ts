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

export type ResourceFormat = 'visual-routine' | 'habit-card' | 'skill-guide' | 'ownership-chart';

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
  | 'book-stack' | 'evening-reset' | 'plan-the-week' | 'shoes-and-coat-away';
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
  format: ResourceFormat;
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
    habitCard: { title: Authored; action: Partial<Record<Band, Authored>>; keepIt: string };
    /** Eighth sheet, for the one thing that gets forgotten: an activity's gear, or one step. */
    checkpoint: { activityQuestion: Authored; activityAction: Authored; stepQuestion: Authored };
    /** Small labels where the action happens (8 per sheet). */
    placeCues: readonly { icon: IconId; text: Authored }[];
  };
  safety?: { supervision: string; note: string };
  eligibility: {
    /** Signals that make it worth suggesting (the engine already chose the skill; this decides whether to attach). */
    suggestWhen: readonly ('wished-for' | 'agreed-skill' | 'needs-support' | 'engine-step')[];
    suppressWhen: readonly ('launched' | 'dismissed' | 'paused' | 'already-owned' | 'not-in-school')[];
  };
}
