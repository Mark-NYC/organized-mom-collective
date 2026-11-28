/**
 * Engine results → what the real V21 screens read (src/lib/v21/model.ts → EngineView): Today's suggestions and the
 * Family Meeting's agenda, in plain words, with "Why?" from the cited evidence. Used by the Household Intelligence Lab
 * (and, once approved, production). Without an engine view, V21 renders exactly as it always has.
 */
import { dayName, type V16State } from '../v16/model';
import type { EngineView, Intel } from '../v21/model';
import type { EngineResult } from './engine';
import type { Rec } from './eval/worlds';
import type { World } from './world';

const NEED: Record<string, string> = { ride: 'A ride', pickup: 'Pickup', gear: 'Gear', lunch: 'Lunch', gift: 'A gift', card: 'A card', rsvp: 'The RSVP', outfit: 'An outfit', 'packed-bag': 'A packed bag', water: 'Water', snack: 'A snack', 'early-start': 'An early start', forms: 'Forms', costume: 'A costume', childcare: 'Childcare' };

function titleOf(w: World, r: Rec): string {
  const ev = w.state.extraEvents.find((e) => r.events.includes(e.id));
  const owner = r.owner ? w.household.members.find((m) => m.id === r.owner)?.firstName : null;
  const need = r.need ? NEED[r.need] ?? r.need : null;
  if (r.type === 'decide' && need && ev) return `${need} for ${ev.title} needs a plan`;
  if (r.type === 'prepare' && need && ev) return owner ? `${owner} could handle ${need.toLowerCase()} for ${ev.title}` : `${need} for ${ev.title}`;
  if (r.type === 'coordinate' && ev) return r.text || `${ev.title} needs coordinating`;
  return r.text || (ev ? ev.title : 'Something to look at');
}

function metaOf(w: World, r: Rec): string {
  const ev = w.state.extraEvents.find((e) => r.events.includes(e.id));
  const when = ev && ev.starts_on >= w.today ? dayName(ev.starts_on) : null;
  const lead = r.lead && ev ? `${r.lead === 1 ? 'the day before' : `${r.lead} days before`}` : null;
  return [when, lead].filter(Boolean).join(' · ');
}

export function engineView(w: World, r: EngineResult, source: 'ai' | 'replay' | 'standin'): EngineView {
  const seen = new Set<string>();
  const key = (x: Rec) => `${x.type}|${x.events.join(',')}|${x.need ?? ''}`;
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
