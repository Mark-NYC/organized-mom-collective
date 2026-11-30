/**
 * Eight weeks of one family, replayed (blueprint §34). Pure: a scenario's starting point plus the family's answers and
 * events each week → what the Family Meeting shows, what Today shows, what gets printed, what stays up and what comes
 * down. Every decision is the real `decide` (./adapt.ts) on development records shaped exactly like
 * `household_development` rows, prepared by the real preparer. Nothing is scripted to succeed: the family's answers
 * are the scenario's starting guesses, and the page lets you change every one of them.
 */
import type { MawlStage } from '../family-development/framework';
import type { CheckSignal, CheckValue, DevelopmentEvent, DevelopmentRecord } from '../family-development/records';
import type { FamilyProfile } from '../club/family-profile';
import type { Household } from '../club/profile';
import { resourceById } from '../../data/responsibility-resources';
import { decide, type Decision, type InPlace } from './adapt';
import { freshState, prepareResource } from './prepare';
import { chooseSupport, SUPPORT_LABEL, type Need, type SupportKind } from './support';
import { followState, FOLLOW_LABEL, type FollowState } from './follow-up';

export type Answer = CheckValue | 'none';
export type FamilyEvent = 'none' | 'pause' | 'resume' | 'schedule-change' | 'hand-over' | 'step-back' | 'decline' | 'disagree' | 'request';
export interface WeekInput { answer: Answer; event: FamilyEvent; need?: Need | null }

export interface ChildStart {
  /** The scenario's key for this row (defaults to memberId; set it when one child has two responsibilities). */
  key?: string;
  memberId: string;
  resourceId: string;
  /** null: nothing agreed. */
  stage: MawlStage | null;
  launched?: boolean;
  need: Need | null;
  step?: string;
  /** 'auto': what the family put up when they agreed (chooseSupport). */
  inPlace: SupportKind[] | 'auto';
  otherFocus?: number;
}

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  /** What makes it hard to read: ambiguity, setbacks, conflicting evidence. */
  honest: string;
  family: { household: Household; profile: FamilyProfile | null };
  start: string;
  children: ChildStart[];
  /** Eight weeks; per week, per child. */
  weeks: Record<string, WeekInput>[];
}

export interface ChildWeek {
  key: string;
  memberId: string; name: string; resourceTitle: string; input: WeekInput; decision: Decision;
  printed: SupportKind[]; retired: SupportKind[]; inPlace: InPlace[]; stage: MawlStage | null; follow: FollowState; followLabel: string;
}
export interface WeekResult {
  week: number; date: string; paused: boolean; children: ChildWeek[];
  meeting: string[]; today: string[]; printed: string[]; retired: string[]; stays: string[]; quiet: boolean;
}

const addDays = (d: string, n: number) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const SIGNAL: Record<MawlStage, CheckSignal> = { model: 'performance', assist: 'performance', watch: 'consistency', launch: 'ownership' };
const PREV: Record<MawlStage, MawlStage> = { model: 'model', assist: 'model', watch: 'assist', launch: 'watch' };
const printable = (k: SupportKind) => !['keep-existing', 'nothing-new', 'coaching'].includes(k);
const short = (k: SupportKind) => SUPPORT_LABEL[k].split(' (')[0];

function startRecord(c: ChildStart, title: string, start: string): DevelopmentRecord | null {
  if (!c.stage && !c.launched) return null;
  const stage: MawlStage = c.launched ? 'launch' : c.stage!;
  const before = addDays(start, -21);
  const history: DevelopmentEvent[] = [{ decision: 'start', fromStage: null, toStage: c.launched ? 'watch' : stage, fromStatus: null, toStatus: 'active', variationPracticed: false, decidedAt: before }];
  if (c.launched) history.push({ decision: 'advance', fromStage: 'watch', toStage: 'launch', fromStatus: 'active', toStatus: 'launched', variationPracticed: false, decidedAt: addDays(start, -14) });
  return {
    id: `sim-${c.memberId}-${c.resourceId}`, memberId: c.memberId, skillId: resourceById(c.resourceId)!.skills[0], title, stage,
    status: c.launched ? 'launched' : 'active', cue: undefined, variationsPracticed: 0, category: 'other', agreementLive: true,
    libraryVersion: 1, revision: 1, history,
  };
}

export function runScenario(sc: Scenario, overrides: Record<string, Partial<WeekInput>>[] = []): WeekResult[] {
  const family = { paused: false, changedOn: null as string | null };
  const kids = sc.children.map((c) => {
    const resource = resourceById(c.resourceId)!;
    const title = c.resourceId === 'room-reset' ? 'Room Reset' : resource.title;
    const record = startRecord(c, title, sc.start);
    const prep = () => prepareResource({ resource, household: sc.family.household, profile: sc.family.profile, month: sc.start.slice(0, 7), records: record ? [record] : [], state: freshState(resource, [c.memberId]) }).children[0];
    let inPlace: InPlace[] = [];
    if (c.inPlace === 'auto') {
      const child = prep();
      const ch = child ? chooseSupport({ resource, child, record, need: c.need, forgottenStep: c.step }) : null;
      inPlace = (ch?.supports ?? []).filter(printable).map((kind) => ({ kind, since: addDays(sc.start, -14), purpose: ch!.purpose, ...(c.step ? { step: c.step } : {}) }));
    } else inPlace = c.inPlace.map((kind) => ({ kind, since: addDays(sc.start, -14), purpose: null }));
    return { c, resource, record, prep, inPlace, need: c.need };
  });

  const out: WeekResult[] = [];
  for (let w = 0; w < sc.weeks.length; w++) {
    const date = addDays(sc.start, 7 * w);
    const children: ChildWeek[] = [];
    const keyOf = (c: ChildStart) => c.key ?? c.memberId;
    const inputs = kids.map((k) => ({ ...sc.weeks[w][keyOf(k.c)] ?? { answer: 'none', event: 'none' }, ...(overrides[w]?.[keyOf(k.c)] ?? {}) } as WeekInput));
    // Family-wide events first: a pause or a schedule change is the household's, whoever it was recorded on.
    if (inputs.some((i) => i.event === 'pause')) family.paused = true;
    if (inputs.some((i) => i.event === 'resume')) family.paused = false;
    if (inputs.some((i) => i.event === 'schedule-change')) family.changedOn = date;

    kids.forEach((k, idx) => {
      const input = inputs[idx];
      const r = k.record;
      if (input.need !== undefined && input.need !== null) k.need = input.need;
      if (r && input.answer !== 'none' && input.event !== 'disagree' && !family.paused) {
        const signal = SIGNAL[r.stage ?? 'model'];
        r.history.push({ decision: 'check-in', fromStage: r.stage, toStage: r.stage, fromStatus: r.status, toStatus: r.status, signal, value: input.answer, variationPracticed: false, decidedAt: date });
        r.lastSignal = signal; r.lastValue = input.answer; r.lastCheckInOn = date; r.revision++;
      }
      if (r && input.event === 'hand-over' && r.status === 'active') {
        r.history.push({ decision: 'advance', fromStage: r.stage, toStage: 'launch', fromStatus: 'active', toStatus: 'launched', variationPracticed: false, decidedAt: date });
        r.stage = 'launch'; r.status = 'launched';
      }
      if (r && input.event === 'step-back' && r.stage) {
        const to = PREV[r.stage];
        r.history.push({ decision: 'step-back', fromStage: r.stage, toStage: to, fromStatus: r.status, toStatus: 'active', variationPracticed: false, decidedAt: date });
        r.stage = to; r.status = 'active';
      }
      const child = k.prep();
      const decision = decide({
        resource: k.resource, child, record: r, need: k.need, inPlace: k.inPlace, otherFocus: k.c.otherFocus ?? 0,
        family, conflicting: input.event === 'disagree', requested: input.event === 'request', today: date,
      });
      let printed: SupportKind[] = [], retired: SupportKind[] = [];
      if ((decision.print.length || decision.replaces.length) && input.event !== 'decline') {
        printed = decision.print;
        retired = decision.replaces.filter((x) => k.inPlace.some((p) => p.kind === x));
        k.inPlace = [...k.inPlace.filter((p) => !retired.includes(p.kind)), ...printed.filter((x) => !k.inPlace.some((p) => p.kind === x)).map((kind) => ({ kind, since: date, purpose: decision.choice?.purpose ?? null, ...(decision.choice?.step ? { step: decision.choice.step } : {}) }))];
      }
      const follow = followState(r);
      children.push({ key: keyOf(k.c), memberId: k.c.memberId, name: child?.name ?? k.c.memberId, resourceTitle: k.resource.title, input, decision, printed, retired, inPlace: [...k.inPlace], stage: r?.stage ?? null, follow, followLabel: FOLLOW_LABEL[follow] });
    });

    const meeting = children.map((c) => c.decision.meeting).filter((x): x is string => Boolean(x));
    const today = children.map((c) => c.decision.today).filter((x): x is string => Boolean(x));
    const printedNames = children.flatMap((c) => c.printed.map((k) => `${c.name}: ${short(k)}`));
    out.push({
      week: w + 1, date, paused: family.paused, children, meeting, today,
      printed: printedNames,
      retired: children.flatMap((c) => c.retired.map((k) => `${c.name}: ${short(k)}`)),
      stays: children.flatMap((c) => c.inPlace.filter((p) => !c.printed.includes(p.kind)).map((p) => `${c.name}: ${short(p.kind)}`)),
      quiet: !meeting.length && !printedNames.length,
    });
  }
  return out;
}

/**
 * Developmental outcomes of a run (blueprint §44): is the family becoming more capable while the app does less?
 * Everything is counted from what the family would actually see and hold, not from engine internals.
 */
export interface Outcomes {
  /** Things a parent sees each week: Family Meeting lines plus Today lines. */
  involvement: number[];
  /** Average involvement in the last three weeks minus the first three (negative = the app is stepping back). */
  involvementChange: number;
  independence: { name: string; resource: string; from: string; to: string }[];
  printed: number;
  retired: number;
  /** Most supports any one child held at once. */
  peakPerChild: number;
  /** Supports that were working (last two answers "usually") and were taken down anyway: must be 0. */
  workingRemoved: number;
  quietWeeks: number;
  /** Weeks the family was paused in which anything appeared or printed: must be 0. */
  pauseViolations: number;
  /** New supports printed for a child who already had another focus, without the family asking: must be 0. */
  capacityViolations: number;
}

export function outcomes(sc: Scenario, weeks: readonly WeekResult[]): Outcomes {
  const involvement = weeks.map((w) => w.meeting.length + w.today.length);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const last = weeks.at(-1)?.children ?? [];
  const startOf = (key: string) => {
    const c = sc.children.find((x) => (x.key ?? x.memberId) === key)!;
    return c.launched ? 'Independently owned' : c.stage ? 'Agreed to practice' : 'Suggested';
  };
  let workingRemoved = 0, capacityViolations = 0;
  for (let i = 0; i < weeks.length; i++) for (const c of weeks[i].children) {
    const answers = weeks.slice(Math.max(0, i - 1), i + 1).map((w) => w.children.find((x) => x.key === c.key)?.input.answer);
    if (c.retired.length && answers.length === 2 && answers.every((a) => a === 'strong') && c.decision.action !== 'reduce') workingRemoved += c.retired.length;
    const start = sc.children.find((x) => (x.key ?? x.memberId) === c.key)!;
    if ((start.otherFocus ?? 0) > 0 && c.printed.length && c.input.event !== 'request' && !weeks.slice(0, i).some((w) => w.children.find((x) => x.key === c.key)?.input.event === 'request')) capacityViolations++;
  }
  return {
    involvement,
    involvementChange: Math.round((avg(involvement.slice(-3)) - avg(involvement.slice(0, 3))) * 100) / 100,
    independence: last.map((c) => ({ name: c.name, resource: c.resourceTitle, from: startOf(c.key), to: c.followLabel })),
    printed: weeks.reduce((n, w) => n + w.printed.length, 0),
    retired: weeks.reduce((n, w) => n + w.retired.length, 0),
    // Printables only: a Responsibility Card is the family's own product, not paper clutter.
    peakPerChild: Math.max(0, ...weeks.flatMap((w) => w.children.map((c) => c.inPlace.filter((p) => p.kind !== 'responsibility-card').length))),
    workingRemoved,
    quietWeeks: weeks.filter((w) => w.quiet).length,
    pauseViolations: weeks.filter((w) => w.paused && (w.meeting.length || w.today.length || w.printed.length)).length,
    capacityViolations,
  };
}
