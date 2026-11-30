/**
 * The development intelligence interface (blueprint §42): how the household intelligence engine (the parallel
 * `claude/dreamy-mendel-vhttkn` work) reads the family development system, without duplicating it and without this
 * system deciding anything about attention.
 *
 * One pure function, `developmentCandidates(snapshot)`. It answers, per child and responsibility:
 *   what developmental opportunity exists · what evidence supports it · the child's current independence ·
 *   what is getting in the way · the smallest appropriate intervention · what support already exists ·
 *   when the family should review it · when support can be reduced or retired · whether doing nothing is better.
 *
 * What it never does: send, schedule or rank notifications; choose Today vs the Family Meeting; compete with family
 * coordination priorities; write anything. `surfaceHint` is only a hint ("this belongs in a conversation"); the shared
 * attention layer decides surfaces, timing, budgets and repetition, using `needKey` as the shared identity.
 *
 * Built only from the existing pieces: the development engine (`buildDevelopmentPlan`), the resource layer
 * (`resourceForStep`, `chooseSupport`, `decide`) and the family's own records. Deterministic: same snapshot, same answer.
 */
import type { MawlStage } from '../family-development/framework';
import { buildDevelopmentPlan, PROGRESSIONS, successorsOf } from '../family-development/engine';
import { familyContext, familySnapshot } from '../club/personalize/family';
import type { DevelopmentRecord } from '../family-development/records';
import type { Household } from '../club/profile';
import type { FamilyProfile } from '../club/family-profile';
import { resourcesForSkill } from '../../data/responsibility-resources';
import { decide, type Action, type InPlace } from './adapt';
import { freshState, prepareResource } from './prepare';
import { resourceForStep } from './recommend';
import { chooseSupport, gapFor, NEEDS, type Gap, type Need, type SupportKind } from './support';
import { FOLLOW_LABEL, followState, type FollowState } from './follow-up';
import { FOCUS_LABEL } from './types';

export const DEVELOPMENT_INTERFACE_VERSION = 1 as const;

/** A physical support the family has up (household_supports in the draft schema; tab state in the prototype). */
export interface SupportInPlace extends InPlace { id: string; memberId: string; resourceId: string }

/** Everything the interface reads. The caller (the engine) loads it; this module never fetches. */
export interface DevelopmentSnapshot {
  household: Household;
  profile: FamilyProfile | null;
  /** household_development with history. null = couldn't be read: nothing is suggested (fail safe). */
  records: readonly DevelopmentRecord[] | null;
  supports: readonly SupportInPlace[];
  /** The family's answer to a resource's question, by development record id (household_development.gap, draft). */
  answers: Readonly<Record<string, Need>>;
  /** Household context: a development pause, a schedule change the family reported (draft: household context). */
  context: { paused: boolean; changedOn: string | null };
  /** 'YYYY-MM-DD'. */
  today: string;
}

export type CandidateKind = 'opportunity' | 'check-in' | 'support' | 'revisit' | 'retire' | 'none';
export type EvidenceSource = 'family-wish' | 'profile' | 'agreement' | 'check-in' | 'family-answer' | 'support' | 'context' | 'engine';

export interface Evidence { source: EvidenceSource; ref: string | null; text: string; at?: string }

export interface DevelopmentCandidate {
  /** Shared identity with the attention layer: one per child × skill for its whole life. */
  needKey: string;
  kind: CandidateKind;
  memberId: string;
  childName: string;
  skillId: string;
  resourceId: string | null;
  /** The opportunity in one plain sentence. */
  opportunity: string;
  evidence: Evidence[];
  independence: { stage: MawlStage | null; stageLabel: string | null; follow: FollowState; label: string };
  gap: { kind: Gap; basis: ReturnType<typeof gapFor>['basis'] };
  /** The smallest appropriate intervention; null when nothing should be done. */
  intervention: {
    action: Action | 'agree-first';
    supports: SupportKind[];
    /** Printed only if the family accepts. Never before an agreement. */
    print: SupportKind[];
    replaces: SupportKind[];
    placement: string | null;
    setup?: readonly string[];
    question: string | null;
    why: string[];
  } | null;
  existing: SupportInPlace[];
  review: { when: 'next-meeting' | 'in-two-weeks' | 'only-if-something-changes'; question: string | null };
  reduce: readonly string[];
  retire: readonly string[];
  /** True when the best outcome is to do nothing (and say nothing). */
  noInterventionPreferred: boolean;
  /** A hint, not a decision: the attention layer chooses surface and timing. */
  surfaceHint: 'family-meeting' | 'none';
  suppressed?: 'records-unavailable' | 'family-paused' | 'owned' | 'dismissed' | 'paused-skill' | 'capacity';
  /**
   * Need families this responsibility covers (crosswalk ids from the resource, plus the skill's foundations), so the
   * coordination engine doesn't suggest the same thing under another name (its "need-family coverage" defect).
   */
  covers: string[];
}

export const needKeyFor = (memberId: string, skillId: string) => `development:${memberId}:${skillId}`;

export function developmentCandidates(s: DevelopmentSnapshot): DevelopmentCandidate[] {
  if (s.records === null) return [];
  const records = s.records;
  const month = s.today.slice(0, 7);
  const plan = buildDevelopmentPlan({ household: s.household, profile: s.profile, records, today: s.today });
  const names = new Map(s.household.members.map((m) => [m.id, m.firstName]));
  const out: DevelopmentCandidate[] = [];
  const activeCount = (memberId: string) => records.filter((r) => r.memberId === memberId && r.status === 'active').length;

  // 1. Every responsibility the family has a record for: where it stands, and what (if anything) to do.
  for (const r of records) {
    const resource = resourcesForSkill(r.skillId)[0] ?? null;
    const name = names.get(r.memberId) ?? 'your child';
    const existing = s.supports.filter((x) => x.memberId === r.memberId && (!resource || x.resourceId === resource.id));
    const follow = followState(r);
    const independence = { stage: r.stage, stageLabel: r.stage ? FOCUS_LABEL[r.stage] : null, follow, label: FOLLOW_LABEL[follow] };
    const evidence = recordEvidence(r, existing, s, name);
    const base = {
      needKey: needKeyFor(r.memberId, r.skillId), memberId: r.memberId, childName: name, skillId: r.skillId, resourceId: resource?.id ?? null,
      independence, existing, evidence, covers: coversOf(r.skillId, resource?.intel.responsibilities ?? []),
      reduce: resource?.intel.reduce ?? [], retire: resource?.intel.retire ?? [],
    };
    if (r.status === 'dismissed' || r.status === 'paused') {
      out.push({ ...base, kind: 'none', opportunity: `${r.title}: set aside by your family.`, gap: { kind: 'none', basis: 'unknown' }, intervention: null, review: { when: 'only-if-something-changes', question: null }, noInterventionPreferred: true, surfaceHint: 'none', suppressed: r.status === 'dismissed' ? 'dismissed' : 'paused-skill' });
      continue;
    }
    if (!resource) {
      // A skill without an authored resource: the engine's own check-in is the whole story.
      const step = plan.people.find((p) => p.memberId === r.memberId)?.step;
      const due = step?.kind === 'check-in' && step.record.id === r.id;
      out.push({ ...base, kind: due ? 'check-in' : 'none', opportunity: `${name}: ${r.title}.`, gap: gapOf(r, s.answers[r.id]),
        intervention: due ? { action: 'keep', supports: ['coaching'], print: [], replaces: [], placement: null, question: step!.question.text, why: step!.why } : null,
        review: { when: r.status === 'launched' ? 'only-if-something-changes' : 'next-meeting', question: due ? step!.question.text : null },
        noInterventionPreferred: !due, surfaceHint: due ? 'family-meeting' : 'none', ...(r.status === 'launched' ? { suppressed: 'owned' as const } : {}) });
      continue;
    }
    const prepared = prepareResource({ resource, household: s.household, profile: s.profile, month, records, state: freshState(resource, [r.memberId]) });
    const child = prepared.children[0];
    if (!child) continue;
    const d = decide({ resource, child, record: r, need: s.answers[r.id] ?? null, inPlace: existing, otherFocus: Math.max(0, activeCount(r.memberId) - 1), family: s.context, today: s.today });
    const kind: CandidateKind = d.action === 'start' || d.action === 'adjust' ? 'support'
      : d.action === 'reduce' ? (d.print.length ? 'support' : 'retire')
        : d.action === 'revisit' ? 'revisit' : d.action === 'ask' ? 'check-in' : 'none';
    const quiet = kind === 'none';
    out.push({
      ...base, kind, opportunity: `${name}: ${resource.title}. ${d.headline}.`,
      gap: gapOf(r, s.answers[r.id]),
      intervention: quiet && !d.meeting ? null : {
        action: d.action, supports: d.choice?.supports ?? [], print: d.print, replaces: d.replaces,
        placement: d.choice?.placement ?? null, ...(d.choice?.setup ? { setup: d.choice.setup } : {}),
        question: d.ask?.text ?? null, why: d.why,
      },
      review: { when: r.status === 'launched' ? 'only-if-something-changes' : d.print.length ? 'in-two-weeks' : 'next-meeting', question: d.ask?.text ?? resource.guide.nextMeeting[0] ?? null },
      noInterventionPreferred: quiet && !d.meeting, surfaceHint: d.meeting ? 'family-meeting' : 'none',
      ...(s.context.paused ? { suppressed: 'family-paused' as const } : r.status === 'launched' && quiet ? { suppressed: 'owned' as const } : d.action === 'wait-focus' ? { suppressed: 'capacity' as const } : {}),
    });
  }

  // 2. New opportunities: only the engine's own suggestions (one per child, two per meeting), never while paused.
  if (!s.context.paused) {
    const ctx = familyContext(s.household.members, s.household.preferences as never, month, familySnapshot(s.profile));
    for (const p of plan.people) {
      if (p.step?.kind !== 'suggest') continue;
      const step = p.step;
      const offer = resourceForStep(step, p.memberId, ctx, records);
      const resource = offer?.resource ?? null;
      const prepared = resource ? prepareResource({ resource, household: s.household, profile: s.profile, month, records, state: freshState(resource, [p.memberId]) }).children[0] : undefined;
      const choice = resource && prepared ? chooseSupport({ resource, child: prepared, record: null, need: null }) : null;
      out.push({
        needKey: needKeyFor(p.memberId, step.skill.id), kind: 'opportunity', memberId: p.memberId, childName: p.firstName,
        skillId: step.skill.id, resourceId: resource?.id ?? null,
        opportunity: `${p.firstName} could start “${step.skill.title}”.`,
        evidence: step.why.map((w) => ({ source: /You said/.test(w) ? 'family-wish' as const : 'engine' as const, ref: null, text: w })),
        independence: { stage: null, stageLabel: null, follow: 'suggested', label: FOLLOW_LABEL.suggested },
        gap: { kind: 'unknown', basis: 'unknown' },
        // An opportunity is a conversation first: nothing prints until the family agrees.
        intervention: { action: 'agree-first', supports: choice?.supports ?? ['coaching'], print: [], replaces: [], placement: null, question: resource ? resource.intel.question.text.replace(/\{name\}/g, p.firstName) : null, why: [...step.why, ...(offer ? [offer.why.at(-1)!] : [])] },
        existing: [], review: { when: 'next-meeting', question: null },
        reduce: resource?.intel.reduce ?? [], retire: resource?.intel.retire ?? [],
        noInterventionPreferred: false, surfaceHint: 'family-meeting',
        covers: coversOf(step.skill.id, resource?.intel.responsibilities ?? []),
      });
    }
  }
  return out;
}

function recordEvidence(r: DevelopmentRecord, existing: readonly SupportInPlace[], s: DevelopmentSnapshot, name: string): Evidence[] {
  const ev: Evidence[] = [];
  if (r.agreementId) ev.push({ source: 'agreement', ref: r.agreementId, text: r.agreementLive ? `Your family agreed: ${r.title}.` : `The agreement for “${r.title}” was removed elsewhere.` });
  for (const e of r.history.filter((x) => x.decision === 'check-in' && x.value).slice(-3)) {
    ev.push({ source: 'check-in', ref: r.id, text: `Check-in: ${e.value === 'strong' ? 'usually' : e.value === 'partial' ? 'sometimes' : 'rarely'}.`, at: e.decidedAt.slice(0, 10) });
  }
  const launched = [...r.history].reverse().find((e) => e.toStatus === 'launched' && e.fromStatus !== 'launched');
  if (launched) ev.push({ source: 'agreement', ref: r.id, text: `Handed over to ${name}.`, at: launched.decidedAt.slice(0, 10) });
  const answer = s.answers[r.id];
  if (answer) ev.push({ source: 'family-answer', ref: r.id, text: `You said: “${NEEDS.find((n) => n.id === answer)?.label}.”` });
  for (const x of existing) ev.push({ source: 'support', ref: x.id, text: `${x.kind.replace('-', ' ')} up since ${x.since}.`, at: x.since });
  if (s.context.changedOn) ev.push({ source: 'context', ref: null, text: `Schedule changed on ${s.context.changedOn}.`, at: s.context.changedOn });
  return ev;
}

/** The need families a responsibility covers: its resource's crosswalk and every earlier skill it implies. */
function coversOf(skillId: string, crosswalk: readonly string[]): string[] {
  const foundations = Object.entries(PROGRESSIONS).filter(([, to]) => to === skillId || successorsOf(to).includes(skillId)).map(([from]) => `skill:${from}`);
  return [...new Set([`skill:${skillId}`, ...foundations, ...crosswalk])];
}
const gapOf = (r: DevelopmentRecord, need?: Need): DevelopmentCandidate['gap'] => { const g = gapFor(r, need); return { kind: g.gap, basis: g.basis }; };
