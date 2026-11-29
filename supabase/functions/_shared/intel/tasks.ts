/**
 * The Household Intelligence Engine's AI tasks (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md). A closed registry: the
 * inference gateway runs ONLY these, each with a versioned prompt, a strict JSON schema, an input-size ceiling, an
 * output-token ceiling, a cache policy and a validator.
 *
 *   classify-event       what kind of event a title is (minimal context; cached across households when token-free)
 *   interpret-event      what ONE event means for THIS household (its memories, prep history, agreements, decisions)
 *   cross-event          interactions across the coming week (events × routines × agreements × availability)
 *   proactive-prep       needs for an event the household has never had, by analogy with its own history
 *   collaboration        unresolved coordination, disrupted arrangements, shared decisions, rebalancing questions
 *   meeting-prep         a short, personalized Family Meeting agenda from code-validated candidates
 *   pattern-discovery    open-ended hypotheses about the household's behavior, each re-tested by code on the data
 *   prioritize           what to surface where and when, within an attention budget, or to say nothing
 *
 * Context is minimized, not removed. Inputs are context packs built by code (src/lib/intel/context.ts): people are
 * tokens (M1 adult, M2 child…), every event, agreement, decision, fact, request and history row has an id, and only
 * the rows relevant to the task are included. Never: names, ages, descriptions, notes, places, contact details.
 *
 * Grounding: every output claim cites ids that were in its input (`evidence`, `basis`, `about`), and owners are
 * members from the input. Free text (`phrase`) is short, refers to people and events only by tokens, and is checked
 * for blame and assignment language. Semantic checks (a "conflict" must really overlap, a covered need can't be
 * re-suggested, a child can only be suggested for what they can own, feedback is respected) are code, in check().
 *
 * Plain TypeScript (no Deno APIs): shared by the gateway, the evaluation runner, the Lab and the tests.
 */

export const EVENT_KINDS = ['field-trip', 'birthday-party', 'party', 'sports-game', 'sports-practice', 'performance', 'appointment', 'routine', 'other',
  'birthday-reminder', 'tournament', 'school-event'] as const;
/** The playbooks' needs (src/lib/v18/playbooks.ts): the ones the app can turn into a plan today. */
export const NEED_IDS = ['lunch', 'pickup', 'rsvp', 'gift', 'ride', 'gear', 'outfit', 'card'] as const;
/** Preparation the engine may name beyond the playbooks (shown as a suggestion; the family writes the plan). */
export const NEED_VOCAB = [...NEED_IDS, 'snack', 'water', 'forms', 'money', 'early-start', 'packed-bag', 'costume', 'instrument', 'childcare', 'food-to-share', 'none'] as const;
export const FACT_KINDS = ['usually-owner', 'usually-not-needed', 'often-late', 'forgot-before', 'done-early', 'prefers-option', 'adult-unavailable', 'child-can-own', 'decided-each-time', 'cadence'] as const;
export const TIMINGS = ['now', 'today', 'tonight', 'tomorrow', 'before-event', 'this-week', 'at-meeting'] as const;
export const PATTERN_RELATIONS = ['co-occurs', 'precedes', 'more-likely-when', 'less-likely-when', 'instead-of'] as const;

export type TaskName = 'validate' | 'classify-event' | 'interpret-event' | 'cross-event' | 'proactive-prep' | 'collaboration' | 'meeting-prep' | 'pattern-discovery' | 'prioritize';
export const TASK_NAMES: TaskName[] = ['validate', 'classify-event', 'interpret-event', 'cross-event', 'proactive-prep', 'collaboration', 'meeting-prep', 'pattern-discovery', 'prioritize'];

export interface CachePolicy {
  /** generic: one answer for every household (only token-free, minimal inputs); household: never shared. */
  scope: 'generic' | 'household';
  /** How long an answer stays usable. The key already changes with any change in the context pack. */
  ttlDays: number;
}

export interface TaskSpec {
  name: TaskName;
  promptVersion: string;
  system: string;
  /**
   * Strict JSON schema for THIS request: every field that names something is an enum of the ids actually in the
   * input (Phase A showed a free string invites sentences and titles where an id belongs), with a short description.
   */
  schema: (input: unknown) => Record<string, unknown>;
  /** Hard ceiling on output tokens, INCLUDING reasoning (sent as max_output_tokens; the provider enforces it). */
  maxOutputTokens: (input: unknown) => number;
  maxInputChars: number;
  /** Reasoning effort sent explicitly (the model's default is medium): none for lookups, low for reasoning tasks. */
  reasoning: 'none' | 'low';
  cache: (input: unknown) => CachePolicy;
  validInput(input: unknown): string | null;
  /** Shape, closed vocabularies and grounding. null = valid. */
  validOutput(output: unknown, input: unknown): string | null;
}

// ---------------------------------------------------------------- helpers

type O = Record<string, unknown>;
const isObj = (x: unknown): x is O => !!x && typeof x === 'object' && !Array.isArray(x);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const obj = (properties: O, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const str = { type: 'string' };
const num = { type: 'number' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const strs = { type: 'array', items: { type: 'string' } };
const en = (xs: readonly string[]) => ({ type: 'string', enum: [...xs] });
const list = (item: O) => ({ type: 'array', items: item });

/** Tokens: M members, E events, S series, A agreements, D decisions, F facts, H history, R requests, X reports,
 *  C candidates, O observation rows, P other people named in titles. */
export const REF = /^[MESADFHRXCOP][0-9]{1,3}$/;
const TOKEN_IN_TEXT = /\b[MESADFHRXCOP][0-9]{1,3}\b/g;
const LEAK = /https?:\/\/|www\.|@[a-z0-9-]+\.|\b\d{3}[\s.-]?\d{3}[\s.-]?\d{4}\b|\b\d{1,5}\s+[A-Z][a-z]+\s+(St|Ave|Rd|Blvd|Dr|Ln)\b/;
/** Restraint in words: the engine never blames, scolds or assigns. */
const BLAME = /\b(forgot|forgets|forgetting|lazy|failed|fails|neglect\w*|irresponsible|should have|must|always late|never does|assign(ed|ing)?|nag\w*)\b/i;
const shortText = (s: unknown, max: number) => typeof s === 'string' && s.length >= 1 && s.length <= max && !LEAK.test(s);

/** Every id in an input (any `id` field, and member ids). */
export function idsIn(input: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(input)) input.forEach((x) => idsIn(x, out));
  else if (isObj(input)) for (const [k, v] of Object.entries(input)) { if (k === 'id' && typeof v === 'string' && REF.test(v)) out.add(v); else idsIn(v, out); }
  return out;
}
const membersOf = (input: unknown) => new Map(arr((input as O)?.members).filter(isObj).map((m) => [String(m.id), m]));
const refsOk = (xs: unknown, ids: Set<string>, min = 0) => Array.isArray(xs) && xs.length >= min && xs.every((x) => typeof x === 'string' && ids.has(x));
/** A short phrase that names people and events only by tokens that were in the input, without blame or assignment. */
export function phraseOk(p: unknown, ids: Set<string>, max = 140): boolean {
  if (p === '') return true;
  if (!shortText(p, max) || BLAME.test(String(p))) return false;
  return [...String(p).matchAll(TOKEN_IN_TEXT)].every((m) => ids.has(m[0]));
}
const ownerOk = (o: unknown, members: Map<string, O>) => o === '' || (typeof o === 'string' && members.has(o));
/** A child may be suggested only for what the family's development records say they can own. */
const childMayOwn = (o: unknown, need: unknown, members: Map<string, O>) => {
  const m = members.get(String(o));
  return !m || m.role !== 'child' || arr(m.can_own).includes(need);
};

const memberSchema = obj({ id: str, role: en(['adult', 'child']), can_own: strs });
const membersInput = (i: O) => Array.isArray(i.members) && i.members.length >= 1 && i.members.length <= 8 && i.members.every((m) => isObj(m) && REF.test(String(m.id)) && String(m.id).startsWith('M') && ['adult', 'child'].includes(String(m.role)));
/** Context packs carry only these keys anywhere (structure, not free text: titles are the one minimized string). */
const ALLOWED_KEYS = new Set(['as_of', 'members', 'id', 'role', 'can_own', 'event', 'events', 'title', 'day', 'time', 'end', 'attendees', 'series', 'kind_hint', 'first_time', 'repeats', 'day_part',
  'agreements', 'owner', 'covers', 'need', 'rhythm', 'weekday', 'decisions', 'kind', 'about', 'choice', 'facts', 'fact', 'member', 'strength', 'times', 'source', 'history', 'by', 'on_time', 'late',
  'missed', 'last', 'analogies', 'needs_done', 'lead_days', 'outcome', 'requests', 'from', 'to', 'status', 'age_days', 'reports', 'load', 'share', 'agreed', 'observed', 'meeting_day', 'week',
  'candidates', 'task', 'summary', 'evidence', 'urgency', 'importance', 'confidence', 'days_until', 'shown_days', 'feedback', 'for_viewer', 'viewer', 'assistance', 'budget', 'today', 'meeting',
  'length', 'minutes', 'window_weeks', 'rows', 'what', 'weeks', 'items', 'word', 'adults_needed', 'busy', 'from_time', 'to_time', 'late_count', 'last_owner', 'preference', 'open', 'made', 'buffer_minutes', 'drop_off', 'pick_up', 'free']);
function keysOk(x: unknown): boolean {
  if (Array.isArray(x)) return x.every(keysOk);
  if (isObj(x)) return Object.entries(x).every(([k, v]) => ALLOWED_KEYS.has(k) && keysOk(v));
  return typeof x !== 'string' || !LEAK.test(x);
}
const ttl = (scope: CachePolicy['scope'], ttlDays: number) => () => ({ scope, ttlDays });

// ---------------------------------------------------------------- shared output pieces

// ---------------------------------------------------------------- per-request id enums (grounding by construction)

const described = <T extends O>(x: T, description: string) => ({ ...x, description });
/** The ids in an input, optionally only those with given prefixes ('M', 'E'…), sorted; never empty for the schema. */
const idList = (i: unknown, prefixes = 'MESADFHRXCOP', extra: string[] = []) => {
  const xs = [...idsIn(i)].filter((x) => prefixes.includes(x[0])).sort();
  return [...new Set([...xs, ...extra])].length ? [...new Set([...xs, ...extra])] : [''];
};
/** One id from the input. */
const idOf = (i: unknown, d: string, prefixes?: string, extra: string[] = []) => described({ type: 'string', enum: idList(i, prefixes, extra) }, d);
/** Several ids from the input. */
const idsOf = (i: unknown, d: string, prefixes?: string) => described({ type: 'array', items: { type: 'string', enum: idList(i, prefixes) } }, d);
/** A household member, or '' for none. */
const memberOf = (i: unknown, d: string) => idOf(i, d, 'M', ['']);
const EVIDENCE = 'ids from the input this rests on (facts F…, history H…, agreements A…, events E…, members M…, decisions D…, requests R…); ids only, no sentences';
const PHRASE = described(str, 'one short, kind sentence; refer to people and events only by their ids (M1, E2…); no blame');

const needItem = (i: unknown) => obj({
  need: en(NEED_VOCAB), status: en(['covered', 'usual', 'needs-owner', 'suggest', 'not-needed']),
  covered_by: idOf(i, 'the agreement id that covers this need, or \'\'', 'A', ['']), suggested_owner: memberOf(i, 'who could take it (a member id), or \'\''),
  basis: idsOf(i, EVIDENCE), lead_days: described(int, 'days before the event it should be done (0-14)'), confidence: described(num, '0 to 1'),
});
function needsOk(needs: unknown, input: O, ids: Set<string>, members: Map<string, O>): string | null {
  const agreements = new Map(arr(input.agreements).filter(isObj).map((a) => [String(a.id), a]));
  const evId = String((input.event as O)?.id ?? '');
  const evSeries = String((input.event as O)?.series ?? '');
  for (const n of arr(needs)) {
    if (!isObj(n) || !(NEED_VOCAB as readonly string[]).includes(String(n.need))) return 'need';
    if (!refsOk(n.basis, ids, n.status === 'not-needed' || n.status === 'covered' ? 0 : 1)) return 'basis';
    // "Usual": the family's own habit covers it. Only with a usually-owner fact (and that person) as its basis.
    if (n.status === 'usual') {
      const fact = arr(input.facts).filter(isObj).find((f) => (n.basis as string[]).includes(String(f.id)) && f.fact === 'usually-owner' && f.need === n.need);
      if (!fact || (n.suggested_owner && n.suggested_owner !== fact.member)) return 'usual-without-habit';
    }
    if (!ownerOk(n.suggested_owner, members) || !childMayOwn(n.suggested_owner, n.need, members)) return 'owner';
    if (typeof n.lead_days !== 'number' || n.lead_days < 0 || n.lead_days > 14 || typeof n.confidence !== 'number' || n.confidence < 0 || n.confidence > 1) return 'fields';
    // A need an agreement already covers is never re-suggested; "covered" must name that agreement.
    const covering = [...agreements.values()].find((a) => isObj(a.covers) && a.covers.need === n.need && (a.covers.event === evId || (evSeries && a.covers.event === evSeries)));
    if (n.status === 'covered' && (!covering || n.covered_by !== covering.id)) return 'covered-without-agreement';
    if (covering && n.status !== 'covered' && n.status !== 'not-needed' && n.status !== 'usual') return 'resuggests-covered';
  }
  return null;
}

// ---------------------------------------------------------------- shared prompt pieces

/** Availability is computed by code (src/lib/intel/context.ts → availabilityFor); the model reasons about coordination. */
const AVAILABILITY = 'For events that need an adult, drop_off and pick_up give the exact windows (travel time included) and which adults are free (no known conflict) or busy, computed by code. Use them as given; never infer availability from weekdays or job titles. A ride or pickup needs coordinating only when its window has no free adult, or the usual person is busy and someone else is free.';
/** Where things belong (owner decision, 2026-11-29). */
const VENUES = 'Where things belong: Today is for timely actions, meaningful changes, preparation due now or tomorrow, and handoffs that are unresolved AND time-sensitive. The Family Meeting is for upcoming coordination, workload, flexible responsibilities and decisions that benefit from agreeing together. Neither (leave it out) for anything routine, already resolved or covered, irrelevant, or speculative.';

// ---------------------------------------------------------------- the tasks

export const TASKS: Record<TaskName, TaskSpec> = {
  // Setup check: key, model id, structured output, usage accounting. A few tokens.
  validate: {
    name: 'validate', promptVersion: 'v-1',
    system: 'Reply with JSON only. Set ok to true and echo the word you were given.',
    schema: () => obj({ ok: bool, echo: str }),
    maxOutputTokens: () => 64, maxInputChars: 60, reasoning: 'none', cache: ttl('generic', 365),
    validInput: (i) => (isObj(i) && shortText(i.word, 20) && Object.keys(i).length === 1 ? null : 'input'),
    validOutput: (o, i) => (isObj(o) && o.ok === true && typeof o.echo === 'string' && isObj(i) && o.echo.toLowerCase().includes(String(i.word).toLowerCase()) ? null : 'output'),
  },

  // 1. Event classification: inexpensive, minimal, aggressively cached (across households when titles are token-free).
  'classify-event': {
    name: 'classify-event', promptVersion: 'ce-2',
    system: [
      'Classify family calendar event titles. Titles use codes instead of names (P1 is a person, S1 a series).',
      'For each item choose the single best kind and the needs a parent typically handles beforehand, only from the allowed lists.',
      'birthday-reminder = someone\'s birthday to remember (a text, a card), not a party. Use honest confidence; prefer "other" over guessing. JSON only.',
    ].join(' '),
    schema: (i) => obj({ items: list(obj({ id: described({ type: 'string', enum: arr((i as O)?.items).map((x) => String((x as O).id)) }, 'the item\'s id'), kind: en(EVENT_KINDS), needs: list(en(NEED_IDS)), is_exception: bool, confidence: described(num, '0 to 1') })) }),
    maxOutputTokens: (i) => 60 + 48 * arr((i as O)?.items).length, maxInputChars: 3000, reasoning: 'none',
    cache: (i) => ({ scope: arr((i as O)?.items).every((it) => isObj(it) && !/\b[MPS][0-9]+\b/.test(String(it.title))) ? 'generic' : 'household', ttlDays: 365 }),
    validInput(i) {
      if (!isObj(i) || !Array.isArray(i.items) || i.items.length < 1 || i.items.length > 20) return 'items';
      for (const it of i.items) {
        if (!isObj(it) || !/^e[0-9]{1,3}$/.test(String(it.id)) || !shortText(it.title, 80)) return 'item';
        if (it.repeats != null && typeof it.repeats !== 'boolean') return 'item';
        if (it.day_part != null && !['morning', 'afternoon', 'evening', 'all-day'].includes(String(it.day_part))) return 'item';
        if (Object.keys(it).some((k) => !['id', 'title', 'repeats', 'day_part'].includes(k))) return 'fields';
      }
      return null;
    },
    validOutput(o, i) {
      if (!isObj(o) || !Array.isArray(o.items) || !isObj(i)) return 'shape';
      const ids = new Set(arr(i.items).map((x) => String((x as O).id)));
      const seen = new Set<string>();
      for (const it of o.items) {
        if (!isObj(it) || !ids.has(String(it.id)) || seen.has(String(it.id))) return 'id';
        seen.add(String(it.id));
        if (!(EVENT_KINDS as readonly string[]).includes(String(it.kind))) return 'kind';
        if (!Array.isArray(it.needs) || it.needs.some((n) => !(NEED_IDS as readonly string[]).includes(String(n)))) return 'needs';
        if (typeof it.is_exception !== 'boolean' || typeof it.confidence !== 'number' || it.confidence < 0 || it.confidence > 1) return 'fields';
      }
      return seen.size === ids.size ? null : 'missing';
    },
  },

  // 2. Contextual interpretation: what this event means for THIS household.
  'interpret-event': {
    name: 'interpret-event', promptVersion: 'ie-4',
    system: [
      'You help one specific family get ready for one upcoming event. People are codes (M1…); every agreement, decision, fact and history row has an id.',
      'Using ONLY this family\'s agreements, decisions, facts and preparation history, decide for each relevant need whether it is covered by an agreement, covered by the family\'s usual habit (usual: cite the usually-owner fact), needs an owner, should be suggested, or is not needed for this family.',
      'Ground every judgment: cite the ids it rests on in basis. Suggest an owner only when the family\'s own history or agreements support it; a child only for needs they can own. Never re-suggest what an agreement covers.',
      AVAILABILITY,
      'If nothing is needed for this family, say so (nothing_needed true). The phrase is one short, kind sentence using codes, no blame. JSON only.',
    ].join(' '),
    schema: (i) => obj({ event: idOf(i, 'the event\'s id (event.id)', 'E'), reading: obj({ kind: en(EVENT_KINDS), is_exception: bool, unusual_for_household: bool }), needs: list(needItem(i)), nothing_needed: bool, evidence: idsOf(i, EVIDENCE), phrase: PHRASE }),
    maxOutputTokens: () => 2000, maxInputChars: 7000, reasoning: 'low', cache: ttl('household', 7),
    validInput: (i) => (isObj(i) && membersInput(i) && isObj(i.event) && REF.test(String(i.event.id)) && shortText(i.event.title, 80) && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !isObj(o.reading) || !Array.isArray(o.needs) || typeof o.nothing_needed !== 'boolean') return 'shape';
      const ids = idsIn(i), members = membersOf(i);
      if (o.event !== (i.event as O).id) return 'event';
      if (!(EVENT_KINDS as readonly string[]).includes(String(o.reading.kind))) return 'kind';
      if (o.needs.length > 8) return 'too-many';
      const bad = needsOk(o.needs, i, ids, members);
      if (bad) return bad;
      if (o.nothing_needed && o.needs.some((n) => isObj(n) && (n.status === 'suggest' || n.status === 'needs-owner'))) return 'contradiction';
      if (!refsOk(o.evidence, ids, 1)) return 'evidence';
      return phraseOk(o.phrase, ids) ? null : 'phrase';
    },
  },

  // 3. Cross-event reasoning: how the coming days interact.
  'cross-event': {
    name: 'cross-event', promptVersion: 'xe-3',
    system: [
      'You look across one family\'s coming week. Events, standing agreements (with their day and time), adults\' busy times and reported circumstances each have an id; people are codes.',
      'Find the few interactions that matter: real overlaps, transitions too tight for the people involved, preparation that stacks up on one evening, agreements put at risk, routines disrupted. Also note when an apparent problem is already covered.',
      AVAILABILITY,
      'Every interaction involves at least two ids from the input and cites evidence. A conflict must be a real overlap: someone has to be in two places, or a drop-off or pick-up window has no free adult. Prefer fewer, important findings; an empty list is fine. Phrase: one short sentence with codes, no blame. JSON only.',
    ].join(' '),
    schema: (i) => obj({ interactions: list(obj({ id: described(str, 'your own short label, e.g. x1'), type: en(['conflict', 'tight-transition', 'stacked-prep', 'agreement-at-risk', 'routine-disrupted', 'covered']),
      involves: idsOf(i, 'at least two ids of the events, agreements or busy times involved', 'EAMF'), day: described(int, 'days from today'), severity: described(num, '0 to 1'),
      suggestion: en(['ask', 'swap', 'prepare-earlier', 'simplify', 'meeting', 'nothing']), evidence: idsOf(i, EVIDENCE), phrase: PHRASE })) }),
    maxOutputTokens: () => 2500, maxInputChars: 9000, reasoning: 'low', cache: ttl('household', 1),
    validInput: (i) => (isObj(i) && membersInput(i) && Array.isArray(i.events) && i.events.length <= 30 && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.interactions)) return 'shape';
      if (o.interactions.length > 8) return 'too-many';
      const ids = idsIn(i);
      for (const x of o.interactions) {
        if (!isObj(x) || !refsOk(x.involves, ids, 2) || !refsOk(x.evidence, ids, 1)) return 'grounding';
        if (typeof x.severity !== 'number' || x.severity < 0 || x.severity > 1 || typeof x.day !== 'number') return 'fields';
        if (x.type === 'conflict' && !overlaps(i, x.involves as string[])) return 'conflict-not-real';
        if (!phraseOk(x.phrase, ids)) return 'phrase';
      }
      return null;
    },
  },

  // 4. Proactive preparation: an event the household has never had, reasoned from its own analogous history.
  'proactive-prep': {
    name: 'proactive-prep', promptVersion: 'pp-3',
    system: [
      'A family has an event they have never had before. You get the event, how this family prepared for similar events (analogies, with outcomes), relevant facts and agreements. People are codes.',
      'Anticipate the specific preparation this family will likely need, grounded in their own history (cite analogy, fact or agreement ids in basis) or in what this kind of event plainly requires.',
      'Suggest a lead time and, only when their history supports it, an owner (a child only for needs they can own).',
      'Do not invent requirements: use why "event-type" only for what this kind of event plainly requires; anything you merely suspect stays out of needs (or has confidence 0.5 or less) and you set ask_family so the family can say what the event involves.',
      AVAILABILITY,
      'Phrase: one short sentence with codes. JSON only.',
    ].join(' '),
    schema: (i) => obj({ event: idOf(i, 'the event\'s id (event.id)', 'E'), needs: list(obj({ need: en(NEED_VOCAB), why: en(['analogous-event', 'event-type', 'household-fact', 'attendee']), basis: idsOf(i, EVIDENCE),
      suggested_owner: memberOf(i, 'who could take it (a member id), or \'\''), lead_days: described(int, 'days before the event (0-14)'), confidence: described(num, '0 to 1') })),
      ask_family: bool, evidence: idsOf(i, EVIDENCE), phrase: PHRASE }),
    maxOutputTokens: () => 2000, maxInputChars: 6000, reasoning: 'low', cache: ttl('household', 3),
    validInput: (i) => (isObj(i) && membersInput(i) && isObj(i.event) && Array.isArray(i.analogies) && i.analogies.length <= 8 && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.needs) || typeof o.ask_family !== 'boolean') return 'shape';
      const ids = idsIn(i), members = membersOf(i);
      if (o.event !== (i.event as O).id || o.needs.length > 8) return 'event';
      for (const n of o.needs) {
        if (!isObj(n) || !(NEED_VOCAB as readonly string[]).includes(String(n.need))) return 'need';
        if (!refsOk(n.basis, ids, n.why === 'event-type' ? 0 : 1)) return 'basis';
        if (!ownerOk(n.suggested_owner, members) || !childMayOwn(n.suggested_owner, n.need, members)) return 'owner';
        if (typeof n.lead_days !== 'number' || n.lead_days < 0 || n.lead_days > 14) return 'lead';
        if (typeof n.confidence !== 'number' || n.confidence < 0 || n.confidence > 1) return 'fields';
      }
      if (!refsOk(o.evidence, ids, 1)) return 'evidence';
      return phraseOk(o.phrase, ids) ? null : 'phrase';
    },
  },

  // 5. Collaboration reasoning: coordination between the adults.
  'collaboration': {
    name: 'collaboration', promptVersion: 'co-3',
    system: [
      'You help two (or more) adults in one family coordinate. You get open and declined requests, decisions they make each time (and how often they were made late), agreements where who actually does it differs from who agreed, load share, and reported circumstances. People are codes.',
      'Identify unresolved coordination, disrupted arrangements, decisions worth making once together, and gentle questions about balance. Balance questions belong at the Family Meeting, never on Today.',
      AVAILABILITY,
      VENUES,
      'Never assign or blame; suggest asking, deciding together, making something usual, or checking in. Cite evidence ids. Fewer is better; an empty list is fine. Phrase: one short sentence with codes. JSON only.',
    ].join(' '),
    schema: (i) => obj({ items: list(obj({ id: described(str, 'your own short label, e.g. c1'), type: en(['unresolved', 'disrupted', 'shared-decision', 'rebalance-question', 'make-it-usual']),
      about: idsOf(i, 'ids of the requests, decisions, events or members this is about'), venue: en(['today', 'meeting']),
      suggestion: en(['ask', 'decide-together', 'make-usual', 'check-in']), evidence: idsOf(i, EVIDENCE), phrase: PHRASE })) }),
    maxOutputTokens: () => 2000, maxInputChars: 6000, reasoning: 'low', cache: ttl('household', 1),
    validInput: (i) => (isObj(i) && membersInput(i) && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.items)) return 'shape';
      if (o.items.length > 6) return 'too-many';
      const ids = idsIn(i);
      for (const x of o.items) {
        if (!isObj(x) || !refsOk(x.about, ids, 1) || !refsOk(x.evidence, ids, 1)) return 'grounding';
        if (x.type === 'rebalance-question' && x.venue !== 'meeting') return 'balance-on-today';
        if (!phraseOk(x.phrase, ids)) return 'phrase';
      }
      return null;
    },
  },

  // 6. Family Meeting preparation: a concise, personalized agenda.
  'meeting-prep': {
    name: 'meeting-prep', promptVersion: 'mp-4',
    system: [
      'You prepare one family\'s weekly Family Meeting. You get the coming week and candidate topics already checked by code (each with an id, its source and evidence), plus the family\'s preferred meeting length. People are codes.',
      'Choose at most five topics that matter most for this family this week, most important first, phrase each as one short question everyone can answer, and estimate minutes. The minutes of all agenda items together must not exceed preference.minutes; if they would, code keeps your items in order until the time runs out and defers the rest. Celebrate what went well when the evidence supports it.',
      VENUES,
      'Every agenda item comes from a candidate or cites evidence ids. No blame. Skip what can wait. JSON only.',
    ].join(' '),
    schema: (i) => obj({ agenda: list(obj({ id: described(str, 'your own short label, e.g. a1'), candidate: idOf(i, 'the candidate id (C…) this comes from, or \'\'', 'C', ['']),
      kind: en(['decide', 'check-in', 'celebrate', 'plan-ahead', 'coordinate']), about: idsOf(i, 'ids of who or what it is about'),
      question: described(str, 'one short question everyone can answer; people and events by id; no blame'), minutes: described(int, '1 to 5; all items together at most preference.minutes'), evidence: idsOf(i, EVIDENCE) })),
      skip: idsOf(i, 'candidate ids (C…) left for later', 'C') }),
    maxOutputTokens: () => 2500, maxInputChars: 9000, reasoning: 'low', cache: ttl('household', 7),
    validInput: (i) => (isObj(i) && membersInput(i) && Array.isArray(i.candidates) && i.candidates.length <= 15 && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.agenda) || !Array.isArray(o.skip)) return 'shape';
      if (o.agenda.length > 5) return 'too-many';
      const ids = idsIn(i);
      const cands = new Set(arr(i.candidates).map((c) => String((c as O).id)));
      for (const a of o.agenda) {
        if (!isObj(a) || (a.candidate !== '' && !cands.has(String(a.candidate)))) return 'candidate';
        if (!refsOk(a.about, ids, 1) || !refsOk(a.evidence, ids, a.candidate ? 0 : 1)) return 'grounding';
        if (typeof a.minutes !== 'number' || a.minutes < 1 || a.minutes > 5) return 'minutes';
        if (!phraseOk(a.question, ids, 120)) return 'question';
      }
      // Over the time budget is not invalid: trimAgenda() keeps items in order until the minutes run out.
      return refsOk(o.skip, cands) ? null : 'skip';
    },
  },

  // 7. Open-ended pattern discovery: hypotheses, every one re-tested by code on the household's data.
  'pattern-discovery': {
    name: 'pattern-discovery', promptVersion: 'pd-2',
    system: [
      'You look for patterns in one family\'s last weeks that nobody programmed: what tends to go together, come before, or make something more or less likely. Each row has an id and a week-by-week series (1 = it happened that week, oldest first).',
      'Propose at most five hypotheses between two rows, each with a relation and the number of weeks you believe support it. Prefer patterns that would help the family plan. Code will re-test every claim on the data; unsupported ones are discarded.',
      'Phrase: one short neutral sentence with codes, no blame. JSON only.',
    ].join(' '),
    schema: (i) => obj({ hypotheses: list(obj({ id: described(str, 'your own short label, e.g. h1'), subject: idOf(i, 'a row id (O…)', 'O'), relation: en(PATTERN_RELATIONS),
      object: idOf(i, 'another row id (O…)', 'O'), claimed_weeks: described(int, 'how many weeks you believe support it'), phrase: PHRASE })) }),
    maxOutputTokens: () => 2000, maxInputChars: 9000, reasoning: 'low', cache: ttl('household', 30),
    validInput: (i) => (isObj(i) && Array.isArray(i.rows) && i.rows.length >= 2 && i.rows.length <= 40 && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.hypotheses)) return 'shape';
      if (o.hypotheses.length > 5) return 'too-many';
      const ids = idsIn(i);
      for (const h of o.hypotheses) {
        if (!isObj(h) || !ids.has(String(h.subject)) || !ids.has(String(h.object)) || h.subject === h.object) return 'grounding';
        if (typeof h.claimed_weeks !== 'number' || h.claimed_weeks < 1) return 'fields';
        if (!phraseOk(h.phrase, ids)) return 'phrase';
      }
      return null;
    },
  },

  // 8. Prioritization and restraint: what matters, where, when, or nothing.
  'prioritize': {
    name: 'prioritize', promptVersion: 'pr-4',
    system: [
      'You decide what one adult sees. You get candidate items (from rules and other analyses) with urgency, importance, confidence, days until they matter, how long they have been shown, the family\'s feedback, and whether it is this adult\'s concern; plus the family\'s assistance setting and an attention budget.',
      'Decide each candidate: today, tomorrow, meeting, hold (later), or drop. days_until is how many days until the action is due (0 = today). Respect feedback (never/not-relevant means drop). Stay within the budget; quiet is a good outcome when little matters.',
      VENUES,
      'Give a reason from the list. JSON only.',
    ].join(' '),
    schema: (i) => obj({ decisions: list(obj({ id: idOf(i, 'the candidate id (C…)', 'C'), surface: en(['today', 'tomorrow', 'meeting', 'hold', 'drop']), rank: int,
      reason: en(['urgent', 'needs-decision', 'grounded-pattern', 'low-value', 'already-handled', 'respect-feedback', 'not-for-viewer', 'too-early', 'for-meeting']) })) }),
    maxOutputTokens: (i) => 100 + 40 * arr((i as O)?.candidates).length, maxInputChars: 6000, reasoning: 'none', cache: ttl('household', 1),
    validInput: (i) => (isObj(i) && Array.isArray(i.candidates) && i.candidates.length >= 1 && i.candidates.length <= 20 && isObj(i.budget) && keysOk(i) ? null : 'input'),
    validOutput(o, i) {
      if (!isObj(o) || !isObj(i) || !Array.isArray(o.decisions)) return 'shape';
      const cands = new Map(arr(i.candidates).filter(isObj).map((c) => [String(c.id), c]));
      const seen = new Set<string>();
      let today = 0, meeting = 0;
      for (const d of o.decisions) {
        if (!isObj(d) || !cands.has(String(d.id)) || seen.has(String(d.id))) return 'id';
        seen.add(String(d.id));
        const c = cands.get(String(d.id))!;
        if ((c.feedback === 'never' || c.feedback === 'not-relevant') && d.surface !== 'drop') return 'ignores-feedback';
        if (d.surface === 'today') today++;
        if (d.surface === 'meeting') meeting++;
      }
      const budget = i.budget as O;
      if (today > Number(budget.today ?? 3) || meeting > Number(budget.meeting ?? 5)) return 'over-budget';
      return seen.size === cands.size ? null : 'missing';
    },
  },
};

/** Code's check that a claimed conflict is real: two involved items share a person and overlap in time on one day. */
function overlaps(input: O, involved: string[]): boolean {
  type Slot = { day: number; from: number; to: number; who: string[] };
  const mins = (t: unknown) => { const m = String(t ?? '').match(/^(\d{2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const slots = new Map<string, Slot>();
  for (const e of arr(input.events).filter(isObj)) {
    const from = mins(e.time); if (from == null) continue;
    slots.set(String(e.id), { day: Number(e.day), from, to: mins(e.end) ?? from + 60, who: arr(e.attendees).map(String).concat(arr(e.adults_needed).map(String)) });
  }
  for (const a of arr(input.agreements).filter(isObj)) {
    const from = mins(a.time); if (from == null || a.day == null) continue;
    slots.set(String(a.id), { day: Number(a.day), from, to: from + 30, who: [String(a.owner)] });
  }
  for (const b of arr(input.busy).filter(isObj)) {
    const from = mins(b.from_time), to = mins(b.to_time); if (from == null || to == null) continue;
    slots.set(String(b.id), { day: Number(b.day), from, to, who: [String(b.member)] });
  }
  const xs = involved.map((id) => slots.get(id)).filter((x): x is Slot => !!x);
  for (let a = 0; a < xs.length; a++) for (let b = a + 1; b < xs.length; b++) {
    const p = xs[a], q = xs[b];
    if (p.day === q.day && p.from < q.to && q.from < p.to && p.who.some((w) => q.who.includes(w))) return true;
  }
  // An event that needs an adult, while every adult is busy (the busy rows prove each one).
  const adults = arr(input.members).filter(isObj).filter((m) => m.role === 'adult').map((m) => String(m.id));
  for (const id of involved) {
    const e = arr(input.events).filter(isObj).find((x) => x.id === id && x.adults_needed === true);
    const slot = e && slots.get(id);
    if (!slot || !adults.length) continue;
    const busy = (m: string) => [...slots.entries()].some(([k, x]) => k !== id && involved.includes(k) && x.who.includes(m) && x.day === slot.day && x.from < slot.to && slot.from < x.to);
    if (adults.every(busy)) return true;
  }
  return false;
}

/** The list in each task's answer whose items are separate recommendations (validated one by one by repairOutput). */
const ITEM_LISTS: Partial<Record<TaskName, string>> = { 'interpret-event': 'needs', 'proactive-prep': 'needs', 'cross-event': 'interactions', collaboration: 'items', 'meeting-prep': 'agenda', 'pattern-discovery': 'hypotheses' };

/**
 * Validate recommendations ONE BY ONE (owner decision 2026-11-29): an invalid recommendation is rejected without
 * discarding the unrelated valid ones in the same answer. Each item is checked with the task's own validator, alone;
 * the answer is then re-checked as a whole (shared fields such as evidence and the phrase must still be valid, or
 * nothing is kept). Returns null when nothing valid remains.
 */
export function repairOutput(task: TaskName, output: unknown, input: unknown): { output: O; dropped: { item: unknown; reason: string }[] } | null {
  const spec = TASKS[task];
  if (!spec.validOutput(output, input)) return { output: output as O, dropped: [] };
  const key = ITEM_LISTS[task];
  if (!key || !isObj(output) || !Array.isArray(output[key])) return null;
  const kept: unknown[] = [], dropped: { item: unknown; reason: string }[] = [];
  for (const item of output[key] as unknown[]) {
    const reason = spec.validOutput({ ...output, [key]: [item] }, input);
    if (reason) dropped.push({ item, reason }); else kept.push(item);
  }
  const repaired = { ...output, [key]: kept };
  return spec.validOutput(repaired, input) ? null : { output: repaired, dropped };
}

/**
 * The Family Meeting's time budget, enforced by code (owner decision 2026-11-29): the agenda keeps the model's items in
 * order (most important first) while they fit preference.minutes; the rest are deferred, never shown as an invalid
 * agenda. Returns the kept agenda and the deferred items.
 */
export function trimAgenda(output: unknown, input: unknown): { agenda: O[]; deferred: O[]; minutes: number; limit: number } {
  const pref = (isObj(input) ? input.preference : null) as O | null;
  const limit = Number(pref?.minutes ?? (pref?.length === 'short' ? 10 : 15));
  const agenda: O[] = [], deferred: O[] = [];
  let minutes = 0;
  for (const a of arr(isObj(output) ? output.agenda : null).filter(isObj)) {
    const m = Number(a.minutes);
    if (minutes + m <= limit) { agenda.push(a); minutes += m; } else deferred.push(a);
  }
  return { agenda, deferred, minutes, limit };
}

/** Canonical JSON (sorted keys), so the same request always has the same fingerprint. */
export function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((x as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

/**
 * The cache key: task, prompt version, exact model, exact context pack, and (for household-scoped tasks) the
 * household. Any change in the household's memories, agreements, events, preferences or feedback changes the pack,
 * so a stale personalized answer is never found; prompt and model upgrades change the key too.
 */
export async function fingerprint(task: TaskName, model: string, input: unknown, household: string | null = null): Promise<string> {
  const scope = TASKS[task].cache(input).scope;
  const data = new TextEncoder().encode(canonical({ task, v: TASKS[task].promptVersion, r: TASKS[task].reasoning, model, input, household: scope === 'household' ? household : null }));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return `f${[...h.slice(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
