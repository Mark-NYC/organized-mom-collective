/**
 * Follow-through for responsibility resources, read entirely from the family's existing development record
 * (household_development, migration 20261207, live in production). No new statuses, no daily tracking: these are
 * the five plain-language states parents see, mapped onto what the record already holds
 * (docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md §5e).
 *
 *   Suggested            → nothing stored (an engine suggestion); "Not now"/"Not for us" store paused/dismissed
 *   Agreed to practice   → active, no check-in yet
 *   Practicing           → active, checked in, last answer "yes" (or none of the below)
 *   Needs more support   → active, last answer "partly" or "not yet"
 *   Independently owned  → launched (only through "Hand it over")
 *
 * And what the sheet should do next, as a suggestion the family can take or leave: keep it, make it smaller, add a
 * different-kind-of-night line, or stop suggesting it (owned). Nothing here changes a stage.
 */
import type { DevelopmentRecord } from '../family-development/records';
import { FOCUS_LABEL } from './types';

export type FollowState = 'suggested' | 'agreed' | 'practicing' | 'needs-support' | 'owned' | 'paused' | 'set-aside';

export const FOLLOW_LABEL: Record<FollowState, string> = {
  suggested: 'Suggested',
  agreed: 'Agreed to practice',
  practicing: 'Practicing',
  'needs-support': 'Needs more support',
  owned: 'Independently owned',
  paused: 'Paused',
  'set-aside': 'Not for us',
};

export function followState(record: DevelopmentRecord | null): FollowState {
  if (!record) return 'suggested';
  if (record.status === 'launched') return 'owned';
  if (record.status === 'paused') return 'paused';
  if (record.status === 'dismissed') return 'set-aside';
  if (record.lastValue === 'not-yet' || record.lastValue === 'partial') return 'needs-support';
  return record.lastCheckInOn ? 'practicing' : 'agreed';
}

export interface SheetAdvice {
  kind: 'keep' | 'smaller' | 'different-night' | 'retire' | 'none';
  text: string;
}

/** What the printed sheet could do after the family's latest answer. */
export function sheetAdvice(record: DevelopmentRecord | null): SheetAdvice {
  const state = followState(record);
  if (!record || state === 'suggested') return { kind: 'none', text: 'Nothing is agreed yet. The sheet is ready if your family decides to try it.' };
  if (state === 'owned') return { kind: 'retire', text: 'It’s theirs. We won’t suggest this resource again. You can still print a copy without the grown-up lines.' };
  if (state === 'paused' || state === 'set-aside') return { kind: 'none', text: 'Set aside by your family. It won’t be suggested unless you reopen it.' };
  if (state === 'needs-support') {
    const twice = record.history.slice(-2).filter((e) => e.value === 'not-yet' || e.value === 'partial').length >= 2;
    return { kind: 'smaller', text: twice
      ? 'Two hard weeks in a row. Try a smaller sheet (just the essential steps), or a different moment. That isn’t going backwards.'
      : 'A smaller sheet with just the essential steps can help, at the same moment.' };
  }
  if (record.stage === 'watch' && record.lastValue === 'strong') return { kind: 'different-night', text: `Holding at the usual moment. The next sheet can add “If tomorrow is different” so ${FOCUS_LABEL.watch.toLowerCase()} includes an unusual night.` };
  return { kind: 'keep', text: 'Keep the same sheet. Nothing needs to change.' };
}
