/**
 * Engine results → what the real V21 screens read (src/lib/v21/model.ts → EngineView): Today's suggestions and the
 * Family Meeting's agenda, in plain words, with "Why?" from the cited evidence. Used by the Household Intelligence Lab
 * (and, once approved, production). Without an engine view, V21 renders exactly as it always has.
 */
import { dayName, type V16State } from '../v16/model';
import type { EngineView, Intel } from '../v21/model';
import type { EngineResult } from './engine';
import type { Rec } from './eval/worlds';
import { needKey } from './consolidate';
import type { World } from './world';

const NEED: Record<string, string> = { ride: 'A ride', pickup: 'Pickup', gear: 'Gear', lunch: 'Lunch', gift: 'A gift', card: 'A card', rsvp: 'The RSVP', outfit: 'An outfit', 'packed-bag': 'A packed bag', water: 'Water', snack: 'A snack', 'early-start': 'An early start', forms: 'Forms', costume: 'A costume', childcare: 'Childcare' };

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * The card title, from the recommendation's STATE, not the model's sentence, so it never claims more than is true:
 * available (free then) is a fact, suggested is "could", requested is "asked", and only an agreement is "is doing it".
 */
function titleOf(w: World, r: Rec): string {
  const ev = w.state.extraEvents.find((e) => r.events.includes(e.id));
  const name = (id: string | null | undefined) => (id ? w.household.members.find((m) => m.id === id)?.firstName ?? null : null);
  const owner = name(r.owner);
  const needs = (r.needs?.length ? r.needs : r.need ? [r.need] : []).map((n) => NEED[n] ?? n);
  const need = needs.length ? list([needs[0], ...needs.slice(1).map((x) => x.toLowerCase())]) : null;
  if (r.type === 'decide' && need && ev) return `${need} for ${ev.title} needs a plan`;
  if (r.type === 'prepare' && need && ev) {
    if (owner && r.ownerState === 'requested') return `${need} for ${ev.title}: ${owner} was asked`;
    // A suggestion is a question, never an assignment: "Could Jess handle the ride?"; "Jess will…" needs her yes.
    if (owner) return `Could ${owner} handle ${need.toLowerCase()} for ${ev.title}?${r.suggestedBy === 'availability' ? ` ${owner} is free then.` : ''}`;
    const free = (r.available ?? []).map(name).filter((x): x is string => !!x);
    return free.length ? `${need} for ${ev.title}: ${list(free)} ${free.length > 1 ? 'are' : 'is'} free then` : `${need} for ${ev.title}`;
  }
  if (r.type === 'coordinate' && ev) return r.text || `${ev.title} needs coordinating`;
  return r.text || (ev ? ev.title : 'Something to look at');
}

function metaOf(w: World, r: Rec): string {
  const ev = w.state.extraEvents.find((e) => r.events.includes(e.id));
  const when = ev && ev.starts_on >= w.today ? dayName(ev.starts_on) : null;
  const lead = r.lead && ev && (!r.due || r.due >= w.today) ? `${r.lead === 1 ? 'the day before' : `${r.lead} days before`}` : null;
  return [when, lead].filter(Boolean).join(' · ');
}

export function engineView(w: World, r: EngineResult, source: 'ai' | 'replay' | 'standin'): EngineView {
  const seen = new Set<string>();
  const key = (x: Rec) => needKey(x);
  const today = r.today.filter((x) => x.type !== 'heads-up' && !seen.has(key(x)) && seen.add(key(x))).map((x, i) => ({
    key: `engine:${i}:${key(x)}`, title: titleOf(w, x), meta: metaOf(w, x), icon: `${x.need ?? ''} ${titleOf(w, x)}`, why: x.why ?? [], source,
  }));
  const agendaRecs = r.meeting.some((x) => x.task === 'meeting-prep') ? r.meeting.filter((x) => x.task === 'meeting-prep') : r.meeting;
  const agenda = agendaRecs.slice(0, 5).map((x, i) => ({ key: `engine-agenda:${i}:${key(x)}`, title: x.text || titleOf(w, x),
    detail: x.type === 'balance' ? 'A question for everyone, not a to-do.' : x.type === 'decide' ? 'Decide together.' : x.type === 'celebrate' ? 'Worth celebrating.' : 'Talk it through.', why: x.why ?? [], source }));
  return { today, agenda, generatedOn: w.today };
}

/** The household's V21 state with the engine's view attached (what the Lab hands to the real screens). */
export function withEngine(s: V16State, view: EngineView | null): V16State {
  const intel = { ...(s.intel as Intel) };
  if (view) intel.engine = view; else delete intel.engine;
  return { ...s, intel };
}
