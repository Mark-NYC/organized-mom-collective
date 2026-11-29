/**
 * Just-in-time resources: the paper that goes with a step the development engine already chose
 * (src/lib/family-development/engine.ts). This never picks a skill, never ranks, and never adds a step: the engine
 * decides WHAT is worth working on (one step per child, at most two new per meeting, dismissed/paused/launched
 * skills never come back); this only answers "is there a ready-made resource for that step, and why now?".
 *
 * Rules (tests/responsibility-resources.test.ts):
 *   - only for a step the engine produced, for a skill a resource teaches;
 *   - a new suggestion: offered beside it ("Ready-made for Sofia"), never in place of the family's decision;
 *   - a check-in: only when it needs attention (last answer "partly" or "not yet") — a smaller sheet can help — or
 *     when the family just agreed and hasn't printed one; a launched skill never gets its introductory resource;
 *   - not for a child the resource can't serve (not in school, too young), however the engine ranked it;
 *   - never when the family already launched, paused or set aside ANY skill this resource teaches for that child
 *     (the engine can suggest a foundation skill after its successor was handed over: reported 2026-11-29);
 *   - the reason is always stated, in the engine's words first.
 */
import type { DevelopmentStep } from '../family-development/engine';
import type { DevelopmentRecord } from '../family-development/records';
import { resourcesForSkill } from '../../data/responsibility-resources';
import type { FamilyContext } from '../club/personalize/family';
import { eligibleChildren } from './prepare';
import type { ResponsibilityResource } from './types';

export interface ResourceOffer {
  resource: ResponsibilityResource;
  memberId: string;
  /** Why it is offered now, shown with it. */
  why: string[];
  /** 'smaller': open it with only the essential steps (after "partly"/"not yet"). */
  open: 'prepared' | 'smaller';
}

export function resourceForStep(step: DevelopmentStep | null, memberId: string, ctx: FamilyContext, records: readonly DevelopmentRecord[] | null = []): ResourceOffer | null {
  if (!step || records === null) return null;
  const skillId = step.kind === 'suggest' ? step.skill.id : step.record.skillId;
  for (const resource of resourcesForSkill(skillId)) {
    if (!eligibleChildren(resource, ctx).ok.includes(memberId)) continue;
    const settled = records.some((r) => r.memberId === memberId && resource.skills.includes(r.skillId) && r.id !== (step.kind === 'check-in' ? step.record.id : '') && (r.status === 'launched' || r.status === 'paused' || r.status === 'dismissed'));
    if (settled) continue;
    if (step.kind === 'suggest') {
      return { resource, memberId, open: 'prepared', why: [...step.why, `${resource.title} is ready-made for this: a picture sheet for the child and a short guide for you.`] };
    }
    const r = step.record;
    if (r.status === 'launched' || r.stage === 'launch') return null; // theirs: no introductory resource
    if (r.status !== 'active') return null;
    if (r.lastValue === 'not-yet' || r.lastValue === 'partial') {
      return { resource, memberId, open: 'smaller', why: [`Last check-in: ${r.lastValue === 'not-yet' ? 'not yet' : 'partly'}.`, 'A smaller sheet (just the essential steps) at the same moment can help.'] };
    }
    if (!r.lastCheckInOn) return { resource, memberId, open: 'prepared', why: ['Your family agreed to start this.', `${resource.title} gives them a sheet to follow, so nobody has to remind.`] };
    return null;
  }
  return null;
}
