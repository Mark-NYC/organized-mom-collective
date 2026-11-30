/**
 * The consolidated seasonal kits, walked through one year (blueprint §43). Pure: each kit is a proposal against the
 * family's existing state, and the "home" model shows what is up on the wall after it, by slot. A printable that fills
 * a slot replaces what was there, so the count of things at home stays flat as the year goes on.
 *
 *   March      → Family Rhythm moment (proposeTeam with marchMoment)          slot: rhythm, moment:breakfast
 *   September  → Habit Cards from the shared component for the rhythm's habits slot: habit:<memberId>
 *   October    → Family Rhythm moment (proposeTeam with octoberMoment)        slot: rhythm, moment:teeth
 *   November   → whole jobs from the November engine (generateOwnership)     slot: whole-jobs
 *
 * Nothing here saves. Live monthly pages are unchanged (prototype only).
 */
import { jobById, rhythmView, type RhythmMember, type RhythmState } from '../club/engines/family-rhythm';
import type { ContextPrefs } from '../club/personalize/family';
import type { Household } from '../club/profile';
import type { FamilyProfile } from '../club/family-profile';
import { generateOwnership, type Assignment } from '../club/engines/responsibilities';
import { ownershipJobs, wholeJobs } from '../../data/club/libraries/ownership-jobs';
import { SEASONAL_KITS, type SeasonalKit } from '../../data/responsibility-resources/seasonal-kits';
import { proposeTeam, type RhythmChange } from './team';
import { genericResource } from './generic';
import { freshState, prepareResource, type PreparedResource } from './prepare';
import type { IconId } from './types';

export interface HomeItem { slot: string; label: string; size: 'full' | 'half' | 'quarter'; since: number }
export interface SeasonStep {
  kit: SeasonalKit;
  /** The rhythm after the family accepts this kit's proposal. */
  rhythm: RhythmState;
  changes: RhythmChange[];
  /** Printed this month: each fills a slot. */
  print: HomeItem[];
  /** Taken down because something new fills its slot, or nothing needs it any more. */
  replaced: HomeItem[];
  /** Up at home after this month. */
  home: HomeItem[];
  /** September: one prepared habit card per child with a habit row on the rhythm. */
  habitCards?: { plan: PreparedResource; memberId: string }[];
  /** November: the whole jobs, with an owner, as the agreements the family keeps (club_responsibilities). */
  wholeJobs?: Assignment[];
  /** When the proposal couldn't apply (e.g. no spare moment): honest, and nothing is printed. */
  note?: string;
}

/** What a family holds by each month today, if every kit prints its own sheets (the live curriculum, for comparison). */
export const LIVE_ACCUMULATION: readonly { month: 0 | SeasonalKit['month']; label: string; pieces: number }[] = [
  { month: 0, label: 'Welcome: Our Family Rhythm', pieces: 1 },
  { month: 3, label: 'March: Our Family Rhythm (a second rhythm sheet)', pieces: 1 },
  { month: 9, label: 'September: four default Habit Cards', pieces: 4 },
  { month: 10, label: 'October: Daily Reset (front and back)', pieces: 1 },
  { month: 11, label: 'November: Ownership Plan (landscape chart)', pieces: 1 },
];
/** Pieces up at home by a month, live curriculum. */
export const livePiecesBy = (month: number) => LIVE_ACCUMULATION.filter((l) => l.month <= month).reduce((n, l) => n + l.pieces, 0);

const WHOLE = new Set(wholeJobs.map((j) => j.id));
const HABIT_ICON: Partial<Record<string, IconId>> = { 't-bag': 'backpack', 't-toys': 'toys-in-toy-basket', 't-clothes': 'clothes-in-hamper', 'b-bed': 'made-bed', 'b-dishes': 'table-after-meal', 'd-clear': 'table-after-meal' };
const sentence = (t: string) => t.trim().replace(/^./, (c) => c.toUpperCase()).replace(/[.!]*$/, '.');

export interface YearInput {
  household: Household;
  profile: FamilyProfile | null;
  /** The family's rhythm before March (Welcome). */
  start: RhythmState;
  /** The year the kits ship in, e.g. 2027. */
  year: number;
  /** Which kits the family accepts (default: all). A declined kit changes and prints nothing. */
  accept?: Partial<Record<SeasonalKit['month'], boolean>>;
}

export function walkYear(input: YearInput): SeasonStep[] {
  const { household, profile, year } = input;
  const members = household.members as unknown as RhythmMember[];
  const prefs = household.preferences as unknown as ContextPrefs | undefined;
  let rhythm = input.start;
  // The Welcome rhythm is already up.
  const home = new Map<string, HomeItem>([['rhythm', { slot: 'rhythm', label: 'Our Family Rhythm', size: 'full', since: 0 }]]);
  const steps: SeasonStep[] = [];

  for (const kit of SEASONAL_KITS) {
    const month = `${year}-${String(kit.month).padStart(2, '0')}`;
    const step: SeasonStep = { kit, rhythm, changes: [], print: [], replaced: [], home: [] };
    const fill = (item: HomeItem) => {
      const old = home.get(item.slot);
      if (old) step.replaced.push(old);
      home.set(item.slot, item);
      step.print.push(item);
    };

    if (input.accept?.[kit.month] === false) {
      step.note = 'Not this month: nothing changes and nothing prints.';
    } else if (kit.team) {
      const { state, changes, full } = proposeTeam(rhythm, members, prefs, kit.team);
      if (full) {
        step.note = 'Your rhythm already has its three moments. Choose one to swap at the Family Meeting; nothing is added on its own.';
      } else {
        rhythm = state; step.rhythm = state; step.changes = changes;
        if (changes.some((c) => c.kind !== 'kept')) {
          // The rhythm sheet reprints (replacing itself); the moment's half sheet is optional and lives where it happens.
          fill({ slot: 'rhythm', label: 'Our Family Rhythm (updated)', size: 'full', since: kit.month });
          fill({ slot: `moment:${kit.team.anchor}`, label: `${kit.team.sheet.title} half sheet`, size: 'half', since: kit.month });
        } else step.note = 'Everyone already has a part here: nothing to print.';
      }
    } else if (kit.lands === 'habit-cards') {
      const view = rhythmView(rhythm, members, prefs);
      const cards: { plan: PreparedResource; memberId: string }[] = [];
      for (const h of view.habits) {
        const j = h.job ? jobById(h.job) : undefined;
        for (const o of h.owners) {
          const m = household.members.find((x) => x.id === o.id);
          if (m?.kind !== 'child' || cards.some((c) => c.memberId === o.id)) continue;
          const resource = genericResource({ id: `september-${h.id}`, title: h.title, action: h.title, done: sentence(j?.finish ?? h.title), cue: h.moment, icon: (h.job && HABIT_ICON[h.job]) || undefined });
          cards.push({ memberId: o.id, plan: prepareResource({ resource, household, profile, month, records: [], state: freshState(resource, [o.id]) }) });
        }
      }
      step.habitCards = cards;
      for (const c of cards) fill({ slot: `habit:${c.memberId}`, label: `${c.plan.children[0]?.name ?? ''}’s Habit Card`, size: 'quarter', since: kit.month });
      if (!cards.length) step.note = 'No habit is marked on your rhythm yet: the meeting picks one first, then the card prints.';
    } else {
      const plan = generateOwnership(household, ownershipJobs(), month);
      step.wholeJobs = plan.rows.filter((r) => WHOLE.has(r.itemId) && r.ownerId);
      if (step.wholeJobs.length) fill({ slot: 'whole-jobs', label: 'Our whole jobs half sheet', size: 'half', since: kit.month });
    }
    step.home = [...home.values()];
    steps.push(step);
  }
  return steps;
}
