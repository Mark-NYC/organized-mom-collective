/**
 * "Why am I seeing this?" in plain words (docs/intelligence/INTELLIGENCE_ARCHITECTURE.md → Explanations).
 *
 * An answer cites ids from its context pack (F3, H2, A1…). This turns those citations back into the family's own facts,
 * with names, on our side only: "Maria has driven to the last 5 away games", "Gear was missed at 2 of the last 5".
 * Nothing is invented: every line is a row the code put in the pack.
 */
import type { Pack } from './context';

type Row = Record<string, unknown>;
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const NEED: Record<string, string> = { ride: 'the ride', pickup: 'pickup', gear: 'gear', lunch: 'lunch', gift: 'the gift', card: 'a card', rsvp: 'the RSVP', outfit: 'the outfit', 'packed-bag': 'the bag', water: 'water', snack: 'a snack', 'early-start': 'the early start' };
const KIND: Record<string, string> = { 'sports-game': 'away games', tournament: 'tournaments', 'field-trip': 'field trips', 'birthday-party': 'birthdays', 'birthday-reminder': 'birthdays', 'school-event': 'school events', other: 'events like this' };

export function explain(ids: string[], pack: Pack): string[] {
  const input = pack.input as Row;
  const name = (t: unknown) => (t ? pack.refs[String(t)]?.label ?? '' : '');
  const about = (a: unknown) => {
    const s = String(a ?? '');
    if (s.startsWith('kind:')) return KIND[s.slice(5)] ?? 'events like this';
    if (s.startsWith('weekday:')) return WEEKDAYS[Number(s.slice(8))];
    if (s.startsWith('day:')) return 'that day';
    return name(s) || 'this';
  };
  const need = (n: unknown) => NEED[String(n)] ?? String(n ?? '');
  const rows = new Map<string, Row>();
  for (const key of ['facts', 'history', 'analogies', 'agreements', 'decisions', 'requests', 'busy', 'items']) for (const r of (input[key] as Row[] | undefined) ?? []) rows.set(String(r.id), { ...r, _k: key });
  // Events carry the availability code computed (drop-off / pick-up windows): "Maria and Luis are busy for the drop-off (6:45–7:30)".
  for (const r of [...((input.events as Row[] | undefined) ?? []), ...((input.week as Row[] | undefined) ?? []), ...(input.event ? [input.event as Row] : [])]) if (!rows.has(String(r.id))) rows.set(String(r.id), { ...r, _k: 'event' });
  const out: string[] = [];
  for (const id of [...new Set(ids)]) {
    const r = rows.get(id);
    if (!r) continue;
    const who = name(r.member) || name(r.by) || name(r.owner);
    let line = '';
    switch (r._k) {
      case 'facts':
        switch (r.fact) {
          case 'usually-owner': line = `${who} usually takes care of ${need(r.need)} for ${about(r.about)} (${r.times} times)`; break;
          case 'forgot-before': line = `${cap(need(r.need))} was missed ${r.times === 1 ? 'once' : `${r.times} times`} recently for ${about(r.about)}`; break;
          case 'often-late': line = `${cap(need(r.need))} often runs late for ${about(r.about)}`; break;
          case 'done-early': line = `${cap(need(r.need))} is usually done a few days ahead for ${about(r.about)}`; break;
          case 'adult-unavailable': line = String(r.about).startsWith('weekday:') ? `${who} works ${about(r.about)}` : `${who} is busy that day`; break;
          case 'child-can-own': line = `${who} can own ${need(r.need)}`; break;
          case 'prefers-option': case 'usually-not-needed': line = `You told us how you handle ${about(r.about)}`; break;
          case 'decided-each-time': line = `You decide ${need(r.need)} each time`; break;
          case 'carries-most': line = `${who} has carried most of the recorded jobs lately`; break;
          case 'owner-differs': line = `${who} has been doing a job agreed to someone else`; break;
        }
        break;
      case 'history': line = `${who || 'Someone'} and ${need(r.need)} for ${about(r.about)}: ${r.on_time} on time${r.late ? `, ${r.late} late` : ''}${r.missed ? `, ${r.missed} missed` : ''}`; break;
      case 'analogies': {
        const nd = (r.needs_done as Row[] | undefined) ?? [];
        line = `Like ${String(r.title).replace(/\b[MP][0-9]+\b/g, (t) => name(t) || t)}: ${nd.map((n) => `${need(n.need)}${name(n.by) ? ` by ${name(n.by)}` : ''}${n.missed ? ` (missed ${n.missed})` : ''}`).join(', ')}`;
        break;
      }
      case 'agreements': line = `Agreed: ${name(r.id) || r.title}${who ? ` (${who})` : ''}`; break;
      case 'decisions': line = `You decided: ${name(r.id)}`; break;
      case 'requests': line = `${name(r.id)} was ${r.status === 'declined' ? 'declined' : 'asked'}`; break;
      case 'busy': line = `${who} is busy then`; break;
      case 'event': {
        const parts = (['drop_off', 'pick_up'] as const).map((k) => [k, r[k] as Row | undefined] as const).filter(([, x]) => x && ((x.busy as string[]) ?? []).length);
        line = parts.map(([k, x]) => `${list(((x!.busy as string[]) ?? []).map(name))} ${(x!.busy as string[]).length > 1 ? 'are' : 'is'} busy for the ${k === 'drop_off' ? 'drop-off' : 'pickup'} (${clock(x!.from_time)}–${clock(x!.to_time)})`).join('; ');
        break;
      }
      case 'items': line = String(r.title).replace(/\b[MP][0-9]+\b/g, (t) => name(t) || t).replace(/ · day (-?\d+)$/, (_m, d) => (Number(d) === 0 ? ' · today' : Number(d) === 1 ? ' · tomorrow' : ` · in ${d} days`)); break;
    }
    if (line) out.push(line);
  }
  return out.slice(0, 4);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const clock = (t: unknown) => { const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
