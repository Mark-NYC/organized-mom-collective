/**
 * Adaptive support rules (blueprint §29): what, if anything, the app should do this week for one child and one
 * responsibility. The engine's job is to work itself out of a job, so "nothing" and "keep what you have" are
 * successful answers, not failures to recommend.
 *
 * Before recommending anything it considers: what the family agreed (the development record), what the child
 * already owns (Launch), the supports already in place and whether the family's answers say they're working, a pause,
 * a recent change in the family's schedule, the child's other focus (capacity), and whether doing nothing is better.
 *
 * Rules, each tested (tests/responsibility-resources.test.ts → adaptive rules):
 *   - Paused family: nothing new, no questions; supports stay where they are.
 *   - Owned: nothing, and nothing on Today. Only meaningful new evidence (a family answer of "partly"/"not yet" after
 *     the handover, or after a schedule change the family told us about) brings it back, as an offer, never a reset.
 *   - Silence is not evidence: no answer → nothing changes. Never "a week has passed, so something new".
 *   - A working support is never replaced. One hard week isn't a pattern. Mixed or conflicting answers → hold.
 *   - Adjust only after two weeks of "partly"/"not yet" with a support in place for at least two weeks, and offer the
 *     smallest change first (moment, place, smaller sheet) before anything new.
 *   - One active focus per child by default: a second new support waits unless the family asks for it (override).
 *   - The gap is asked about (one natural question) only when a decision depends on it and nothing says it.
 * Pure: no storage, no clock (the caller passes `today`).
 */
import type { CheckValue, DevelopmentRecord } from '../family-development/records';
import { FOCUS_LABEL, type ResponsibilityResource } from './types';
import type { PreparedChild } from './prepare';
import { chooseSupport, gapFor, questionFor, SUPPORT_LABEL, type Need, type Purpose, type SupportChoice, type SupportKind } from './support';

export interface InPlace {
  kind: SupportKind;
  /** 'YYYY-MM-DD' it went up. */
  since: string;
  purpose: Purpose | null;
  step?: string;
}

export interface AdaptInput {
  resource: ResponsibilityResource;
  child: PreparedChild;
  record: DevelopmentRecord | null;
  /** The family's last answer to the resource's question, if they gave one. */
  need: Need | null;
  inPlace: readonly InPlace[];
  /** Other active development records for this child (capacity). */
  otherFocus: number;
  family: { paused: boolean; changedOn: string | null };
  /** Two adults answered differently this week. */
  conflicting?: boolean;
  /** The family asked for help with this now (overrides the one-focus default). */
  requested?: boolean;
  today: string;
}

export type Action = 'nothing' | 'keep' | 'ask' | 'start' | 'adjust' | 'reduce' | 'hold' | 'paused' | 'revisit' | 'wait-focus';

export interface Decision {
  action: Action;
  headline: string;
  why: string[];
  choice?: SupportChoice;
  ask?: ReturnType<typeof questionFor>;
  /** The line in this week's Family Meeting, or null: nothing to talk about. */
  meeting: string | null;
  /** The line on Today at the cue, or null. */
  today: string | null;
  /** New things to print, if the family accepts. */
  print: SupportKind[];
  /** Supports a reduce/adjust would take down if the family accepts (never automatic). */
  replaces: SupportKind[];
  /** Supports that stay in place this week. */
  stays: InPlace[];
}

const DAY = 86400e3;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);
const checks = (r: DevelopmentRecord | null) => (r?.history ?? []).filter((e) => e.decision === 'check-in' && e.value).map((e) => ({ value: e.value as CheckValue, on: e.decidedAt.slice(0, 10) }));
const good = (v: CheckValue) => v === 'strong';

export function decide(input: AdaptInput): Decision {
  const { child, record, resource, inPlace, today } = input;
  const name = child.name;
  const title = record?.title ?? resource.title;
  const stays = [...inPlace];
  const base = { print: [] as SupportKind[], replaces: [] as SupportKind[], stays };
  // Today shows the cue only while a grown-up is part of it (showing it, doing it together), or while the child leads
  // without a working support. Once a card is up and working, the card is the reminder: the parent's Today stays clear.
  const cueLine = record && record.status === 'active' && !input.family.paused ? `${name} · ${title} · ${(record.cue ?? child.cue).toLowerCase()}` : null;
  const history = checks(record);
  const last = history.at(-1) ?? null;
  const answeredThisWeek = last !== null && days(last.on, today) < 7;
  const kinds = inPlace.map((p) => p.kind);
  const printedSupports = kinds.filter((k) => k !== 'responsibility-card');
  const working = last !== null && good(last.value);
  const todayLine = cueLine && (record!.stage === 'model' || record!.stage === 'assist' || !printedSupports.length || !working) ? cueLine : null;

  if (input.family.paused) {
    return { ...base, action: 'paused', headline: 'Paused', why: ['Your family paused development work for now.', 'Nothing new and no questions until you resume. Anything already up stays where it is.'], meeting: null, today: null };
  }

  if (!record || record.status === 'dismissed' || record.status === 'paused') {
    return { ...base, action: 'nothing', headline: 'Nothing to do', why: [record ? 'Set aside by your family.' : 'Nothing agreed for this yet. The weekly suggestion comes from the meeting, not from here.'], meeting: null, today: null };
  }

  if (record.status === 'launched') {
    // The handover itself, not a later check-in on a launched record.
    const launchedOn = [...record.history].reverse().find((e) => e.toStatus === 'launched' && e.fromStatus !== 'launched')?.decidedAt.slice(0, 10) ?? '0000-01-01';
    const changed = input.family.changedOn && input.family.changedOn >= launchedOn ? input.family.changedOn : null;
    const after = history.filter((h) => h.on >= launchedOn);
    const latest = after.at(-1);
    if (latest && !good(latest.value) && days(latest.on, today) < 7) {
      const g = gapFor(null, input.need);
      const choice = input.need ? chooseSupport({ resource, child, record: null, need: input.need, existing: kinds }) : undefined;
      return {
        ...base, action: 'revisit', headline: changed ? 'Harder since the schedule changed' : 'Harder lately',
        why: [changed ? `You told us the schedule changed on ${changed}, and since then the answer was “${latest.value === 'partial' ? 'partly' : 'not yet'}”.` : `This week’s answer was “${latest.value === 'partial' ? 'partly' : 'not yet'}”, after ${name} had taken it over.`, 'It stays theirs. You can add a small support, change the moment, or step back for a while: your choice.', ...(choice ? [choice.why.at(-1)!] : [])],
        ...(choice ? { choice, print: choice.supports.filter((k) => !['keep-existing', 'nothing-new', 'coaching'].includes(k)) } : { ask: questionFor(resource, name) }),
        meeting: changed ? `${name}’s ${title.toLowerCase()} has been harder since the schedule changed. Add a small reminder, or leave it?` : `${name}’s ${title.toLowerCase()} was harder this week. Anything to change?`,
        today: null,
        ...(g.gap === 'unknown' && !input.need ? { ask: questionFor(resource, name) } : {}),
      };
    }
    // A teaching support has done its job once the child owns it: offered for retirement once, in the week of the
    // handover. Habit Cards, checkpoints and cues are never pushed out: a reminder that still helps can stay.
    if (kinds.includes('routine-chart') && days(launchedOn, today) < 7) {
      return { ...base, action: 'reduce', headline: 'The chart can come down', why: [`${name} owns this now. The Routine Chart was there to teach the steps.`, 'Take it down, or keep it if it’s still used: your call.'], replaces: ['routine-chart'], meeting: `${name} owns this now. Take the Routine Chart down, or keep it?`, today: null };
    }
    return { ...base, action: 'nothing', headline: 'Theirs', why: [`${name} owns this. Nothing to suggest, nothing on Today.`, ...(stays.length ? [`${stays.map((s) => SUPPORT_LABEL[s.kind].split(' (')[0]).join(' and ')} can stay as long as ${name} finds it useful.`] : [])], meeting: null, today: null };
  }

  // Active: the family agreed and is practicing.
  if (input.conflicting) {
    return { ...base, action: 'hold', headline: 'Mixed views this week', why: ['The two of you saw it differently this week.', 'Nothing changes. Worth a minute in the meeting: what did each of you see?'], meeting: `You saw ${name}’s ${title.toLowerCase()} differently this week. What did each of you notice?`, today: todayLine };
  }
  if (!answeredThisWeek) {
    return { ...base, action: 'keep', headline: 'Keep going', why: ['No answer this week. That isn’t a sign of trouble.', 'Nothing changes.'], meeting: null, today: todayLine };
  }

  // Only consecutive weeks count as a pattern: a pause or a gap of silence breaks it.
  const recent = history.filter((h) => days(h.on, today) <= 13).slice(-2);
  const twoBad = recent.length === 2 && recent.every((h) => !good(h.value));
  const twoGood = recent.length === 2 && recent.every((h) => good(h.value));
  const mixed = recent.length === 2 && !twoBad && !twoGood && !good(last!.value);
  const settled = inPlace.length > 0 && inPlace.every((p) => days(p.since, today) >= 14);

  if (inPlace.length === 0) {
    const g = gapFor(good(last!.value) ? null : record, input.need);
    if (good(last!.value) && !input.need) return { ...base, action: 'keep', headline: 'Going well', why: ['It’s happening without a printable. Nothing to add.'], meeting: null, today: todayLine };
    if (g.gap === 'unknown') {
      return { ...base, action: 'ask', headline: 'One question', ask: questionFor(resource, name), why: ['It’s been harder, and nothing says why yet.', 'One question helps choose the smallest support. You can skip it.'], meeting: questionFor(resource, name).text, today: todayLine };
    }
    if (input.otherFocus > 0 && !input.requested) {
      return { ...base, action: 'wait-focus', headline: 'One thing at a time', why: [`${name} is already working on something else.`, 'Adding a second support now can wait. Add it anyway if it would genuinely help.'], meeting: null, today: todayLine };
    }
    const choice = chooseSupport({ resource, child, record, need: input.need, existing: kinds });
    const print = choice.supports.filter((k) => !['keep-existing', 'nothing-new', 'coaching'].includes(k));
    return { ...base, action: print.length ? 'start' : 'keep', headline: print.length ? SUPPORT_LABEL[print[0]].split(' (')[0] : 'Coaching only', choice, print, why: choice.why, meeting: print.length ? `${name}: ${choice.why.at(-1)}` : null, today: todayLine };
  }

  if (twoBad && settled) {
    const choice = chooseSupport({ resource, child, record, need: input.need, existing: [] });
    const fresh = choice.supports.filter((k) => !['keep-existing', 'nothing-new', 'coaching'].includes(k) && !kinds.includes(k));
    const step = record.stage && record.stage !== 'model' ? FOCUS_LABEL[record.stage === 'watch' ? 'assist' : 'model'] : null;
    return {
      ...base, action: 'adjust', headline: 'Time to adjust',
      why: ['Two weeks of “partly” or “not yet”, with a support up for at least two weeks.', 'Try the smallest change first: a different moment, a different place, or fewer steps.', ...(step ? [`Or step back to “${step}” for a week. That isn’t going backwards.`] : []), ...(fresh.length ? [`If the gap is different from what the support addresses: ${choice.why.at(-1)}`] : [])],
      choice, print: fresh,
      // A new teaching or habit support takes the place of the one that isn't working; cues and checkpoints are additive.
      replaces: fresh.some((k) => k === 'habit-card' || k === 'routine-chart') ? kinds.filter((k) => k === 'habit-card' || k === 'routine-chart') : [],
      ...(input.need ? {} : { ask: questionFor(resource, name) }),
      meeting: `${name}’s ${title.toLowerCase()} has been hard two weeks running. Change the moment, make it smaller, or step back?`, today: todayLine,
    };
  }
  if (mixed || (!good(last!.value) && !twoBad)) {
    return { ...base, action: 'keep', headline: 'One hard week', why: ['One hard week isn’t a pattern.', 'Keep what’s up. Ask again next week.'], meeting: null, today: todayLine };
  }
  if (twoGood && kinds.includes('routine-chart')) {
    return { ...base, action: 'reduce', headline: 'Less may be enough', why: ['Two good weeks with the Routine Chart: the order has stuck.', 'The chart can come down, and a Habit Card can take its place if it helps. Or keep the chart: your call.'], print: ['habit-card'], replaces: ['routine-chart'], meeting: `${name} has the order down. Swap the chart for a small card, or keep it?`, today: todayLine };
  }
  // Mention handing over once per good streak (the check before the streak wasn't good), never every week.
  const before = history.at(-3);
  const handOver = twoGood && record.stage === 'watch' && (!before || !good(before.value) || days(before.on, recent[0].on) > 13);
  return { ...base, action: 'keep', headline: handOver ? 'Going well' : 'Keep going', why: [handOver ? `Two good weeks while ${name} leads. Handing it over is your call, whenever you’re ready.` : 'It’s working. Nothing changes.'], meeting: handOver ? `${name} has been leading this well. Ready to hand it over, or keep practicing?` : null, today: todayLine };
}
