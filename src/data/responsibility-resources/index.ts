/**
 * Every responsibility resource, and the checks one must pass before it can be offered
 * (docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md §6 → repeatable checklist). Tested in
 * tests/responsibility-resources.test.ts. A monthly Club kit, a Family Meeting recommendation, the on-demand library
 * and a one-time copy all read resources from here: there is one implementation per resource, never one per delivery.
 */
import { skillById } from '../../lib/family-development/skills';
import { GROWTH_ITEMS } from '../club/family-profile';
import type { Band, ResponsibilityResource } from '../../lib/responsibility-resources/types';
import { DECK } from '../../lib/responsibility-resources/cards';
import { jobById } from '../../lib/club/engines/family-rhythm';
import { readyForTomorrow } from './ready-for-tomorrow';
import { roomReset } from './room-reset';

export const responsibilityResources: readonly ResponsibilityResource[] = [readyForTomorrow, roomReset];

export const resourceById = (id: string | null | undefined) => responsibilityResources.find((r) => r.id === id) ?? null;

/** The resources that teach a skill (the engine chose the skill; this finds the paper for it). */
export const resourcesForSkill = (skillId: string) => responsibilityResources.filter((r) => r.skills.includes(skillId));

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TOKENS = new Set(['name', 'names', 'cue', 'activity', 'activityLower', 'days']);
/** Words the brand never prints on a responsibility resource (BRAND_VOICE, the framework's no-rewards rule). */
const NEVER = [/\bmom\b/i, /\bdad\b/i, /\bparents?\b/i, /\breward/i, /\bpoints\b/i, /\bstreak/i, /\bsticker/i, /\ballowance/i, /\bscreen time\b/i, /\bhe\b/i, /\bshe\b/i, /\bhis\b/i, /\bher\b/i, /\bhim\b/i];
/** The skill library's template sentences must never reach paper (owner, 2026-11-29). */
const TEMPLATE = [/^Show how to /, /^Do .+ together, then let the child/, /^Observe the child's initiation/, /^The family decides when the child can initiate/];

const allText = (r: ResponsibilityResource): string[] => [
  r.title, r.summary, r.outcome, r.childTitle, r.placement, r.motto, r.footCaps, r.doorCard.text,
  r.supports.habitCard.title, ...Object.values(r.supports.habitCard.action).filter((t): t is string => Boolean(t)),
  r.supports.checkpoint.activityQuestion, r.supports.checkpoint.activityAction, r.supports.checkpoint.stepQuestion, ...r.supports.placeCues.map((c) => c.text),
  ...Object.values(r.subtitle), ...Object.values(r.finished), ...r.different,
  ...r.steps.flatMap((s) => [s.chip, ...Object.values(s.text).filter((t): t is string => Boolean(t))]),
  ...Object.values(r.focus).flatMap((f) => [f.support, f.thisWeek]),
  r.guide.title, r.guide.why, r.guide.notSure, r.guide.handOverWhen, ...Object.values(r.guide.ladder),
  ...r.guide.say, ...r.guide.skip, ...r.guide.setup, ...r.guide.notWorking, ...r.guide.nextMeeting,
  r.meeting.focus.title, r.meeting.focus.text, ...Object.values(r.meeting.whyByPriority), ...r.meeting.talk,
  r.meeting.talkActivity, r.meeting.partChild, r.meeting.partGrownUps, r.meeting.partOthers, r.meeting.practice, r.meeting.agree,
];

const STOP = new Set(['my', 'the', 'a', 'an', 'is', 'in', 'to', 'and', 'i', 'it', 'of', 'on', 'for', 'by', 'what', 'nobody', 'checks']);
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
/** Share of the smaller text's content words that the other repeats. */
function overlap(a: string, b: string) {
  const x = words(a), y = words(b);
  const small = x.size <= y.size ? x : y, big = small === x ? y : x;
  return small.size ? [...small].filter((w) => big.has(w)).length / small.size : 0;
}

export function resourceProblems(r: ResponsibilityResource, iconExists: (path: string) => boolean = () => true): string[] {
  const out: string[] = [];
  const at = (m: string) => out.push(`${r.id}: ${m}`);
  if (!ID.test(r.id)) at('id must be lowercase-with-dashes');
  if (!Number.isInteger(r.version) || r.version < 1) at('version must be a positive integer');
  if (!r.skills.length) at('needs at least one skill');
  for (const s of r.skills) if (!skillById(s)) at(`unknown skill ${s}`);
  for (const g of r.growthItems) if (!GROWTH_ITEMS.some((x) => x.id === g)) at(`unknown growth item ${g}`);
  if (!r.cues.length) at('needs at least one cue');
  const ids = new Set<string>();
  for (const s of r.steps) {
    if (!ID.test(s.id) || ids.has(s.id)) at(`step ${s.id}: bad or duplicate id`);
    ids.add(s.id);
    if (!iconExists(`/images/club/responsibility-icons/${s.icon}.png`)) at(`step ${s.id}: icon ${s.icon} is not prepared`);
    if (s.defaultOff && !s.offReason) at(`step ${s.id}: a step that starts off says why`);
    for (const [band, t] of Object.entries(s.text)) if (t && t.length > 90) at(`step ${s.id} (${band}): over 90 characters`);
  }
  for (const band of ['early', 'middle', 'teen'] as Band[]) {
    const n = r.steps.filter((s) => s.text[band] && !s.defaultOff && !s.perActivity).length;
    if (n < 2) at(`${band}: fewer than two steps`);
    if (n > 5) at(`${band}: more than five default steps (leave room for activities)`);
    if (!r.finished[band]?.trim()) at(`${band}: no finish line`);
  }
  if (!r.steps.some((s) => s.essential)) at('mark the essential steps ("Make it smaller")');
  // The intelligence layer: complete enough for the engine to select, adapt and retire.
  const i = r.intel;
  if (!i.problem.trim()) at('intel: the problem in a parent’s words');
  if (!Object.keys(i.gaps).length) at('intel: how each gap is met');
  if (!i.evidence.working.length || !i.evidence.adjust.length) at('intel: evidence that it works and that it needs adjusting');
  if (!i.retire.length || !i.reduce.length) at('intel: when to reduce and when to retire');
  if (i.question.answers.length < 2 || i.question.answers.length > 3) at('intel: the question has two or three answers');
  if (!/\{name\}/.test(i.question.text)) at('intel: the question names the child');
  for (const c of i.compatible) {
    const [kind, ref] = c.split(':');
    if (kind === 'card' && !DECK.some((d) => String(d.deckId) === ref)) at(`intel: unknown card ${ref}`);
    if (kind === 'month' && !(Number(ref) >= 1 && Number(ref) <= 12)) at(`intel: unknown month ${ref}`);
    if (kind === 'rhythm' && !jobById(ref)) at(`intel: unknown Family Rhythm job ${ref}`);
  }
  // The card's action and its "Done when" complement each other: they must not say the same thing.
  for (const band of ['early', 'middle', 'teen'] as Band[]) {
    const a = r.supports.habitCard.action[band];
    if (a && overlap(a, r.finished[band]) > 0.5) at(`habit card (${band}): the action and “Done when” repeat each other`);
  }
  for (const c of r.supports.placeCues) if (!iconExists(`/images/club/responsibility-icons/${c.icon}.png`)) at(`place cue: icon ${c.icon} is not prepared`);
  for (const [band, t] of Object.entries(r.supports.habitCard.action)) if (t && t.length > 70) at(`habit card action (${band}): over 70 characters (quarter sheet)`);
  for (const t of allText(r)) {
    for (const m of t.matchAll(/\{(\w+)\}/g)) if (!TOKENS.has(m[1])) at(`unknown token {${m[1]}} in “${t}”`);
    for (const w of NEVER) if (w.test(t)) at(`never printed: ${w} in “${t}”`);
    for (const w of TEMPLATE) if (w.test(t)) at(`skill-library template text in “${t}”`);
  }
  if (r.coachingGuide) for (const st of ['model', 'assist', 'watch', 'launch'] as const) if (!r.guide.ladder[st]?.trim() || !r.focus[st]?.thisWeek.trim()) at(`coaching for ${st} missing`);
  return out;
}
