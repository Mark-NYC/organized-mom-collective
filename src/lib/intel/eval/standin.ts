/**
 * The SCRIPTED STAND-IN: a deterministic responder for every AI task, used to rehearse the pipeline, the gateway, the
 * Lab and the graders before (and without) any live model call. It is NOT AI and is labeled so everywhere it appears.
 *
 * It reads only the context pack, like a model would, and answers in the task's schema with simple fixed logic over the
 * pack's facts (habit covers it; it was missed before; nobody is free; a declined request goes to the meeting…). That
 * also makes it a useful reference line: what is reachable from the context packs with no model at all.
 */
type O = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NEEDS_BY_KIND: Record<string, string[]> = {
  'sports-game': ['gear', 'ride'], tournament: ['gear', 'ride'], 'sports-practice': ['gear'], 'field-trip': ['lunch', 'pickup'],
  'birthday-party': ['rsvp', 'gift', 'ride'], 'birthday-reminder': ['card'], party: ['rsvp', 'ride'], performance: ['outfit', 'ride'], 'school-event': [], appointment: [], routine: [], other: [],
};

export function standIn(task: string, i: O): O {
  switch (task) {
    case 'validate': return { ok: true, echo: i.word };
    case 'classify-event': return { items: i.items.map((it: O) => ({ id: it.id, kind: /birthday|bday/i.test(it.title) && !/party/i.test(it.title) ? 'birthday-reminder' : /dismissal|picture|pajama|parade/i.test(it.title) ? 'school-event' : 'other', needs: [], is_exception: false, confidence: 0.6 })) };
    case 'interpret-event': return interpret(i);
    case 'cross-event': return cross(i);
    case 'proactive-prep': return prep(i);
    case 'collaboration': return collab(i);
    case 'meeting-prep': return meeting(i);
    case 'pattern-discovery': return patterns(i);
    case 'prioritize': return prioritize(i);
    default: throw new Error(task);
  }
}

const adults = (i: O) => (i.members as O[]).filter((m) => m.role === 'adult').map((m) => m.id as string);
const unavailable = (i: O, member: string, day: number, weekday: number) => (i.facts as O[]).some((f) => f.fact === 'adult-unavailable' && f.member === member && (f.about === `day:${day}` || f.about === `weekday:${weekday}`));

function interpret(i: O): O {
  const ev = i.event, day = ev.day;
  const isBirthday = /birthday|bday/i.test(ev.title) && !/party/i.test(ev.title);
  const kind = isBirthday ? 'birthday-reminder' : /dismissal/i.test(ev.title) ? 'school-event' : ev.kind_hint;
  let wanted = /dismissal/i.test(ev.title) ? ['pickup'] : NEEDS_BY_KIND[kind] ?? [];
  const facts = i.facts as O[];
  // What this family has done before for events like this adds to (never replaces) the generic needs.
  for (const f of facts) if ((f.fact === 'usually-owner' || f.fact === 'done-early') && f.need && !wanted.includes(f.need)) wanted = [...wanted, f.need];
  const needs: O[] = [];
  const evidence = new Set<string>([ev.id]);
  for (const need of wanted) {
    const cover = (i.agreements as O[]).find((a) => a.covers && a.covers.need === need && (a.covers.event === ev.id || (ev.series && a.covers.event === ev.series)));
    if (cover) { needs.push({ need, status: 'covered', covered_by: cover.id, suggested_owner: '', basis: [cover.id], lead_days: 0, confidence: 0.9 }); evidence.add(cover.id); continue; }
    const notNeeded = facts.find((f) => f.fact === 'usually-not-needed');
    if (notNeeded && (isBirthday || ['gift', 'card'].includes(need))) { needs.push({ need, status: 'not-needed', covered_by: '', suggested_owner: '', basis: [notNeeded.id], lead_days: 0, confidence: 0.9 }); evidence.add(notNeeded.id); continue; }
    const usual = facts.find((f) => f.fact === 'usually-owner' && f.need === need);
    const forgot = facts.find((f) => f.fact === 'forgot-before' && f.need === need);
    const early = facts.find((f) => f.fact === 'done-early' && f.need === need);
    const usualFree = usual && !(adults(i).includes(usual.member) && unavailable(i, usual.member, day, ev.weekday));
    if (usual && usualFree && !forgot) { needs.push({ need, status: 'usual', covered_by: '', suggested_owner: usual.member, basis: [usual.id], lead_days: 0, confidence: usual.strength }); evidence.add(usual.id); continue; }
    if (usual && !usualFree && ['ride', 'pickup'].includes(need)) {
      // The usual person is busy this time: offer the other adult if they're free, else it needs a decision.
      const basis = [usual.id, ...facts.filter((f) => f.fact === 'adult-unavailable' && f.member === usual.member).map((f) => f.id)];
      const free = adults(i).find((a) => a !== usual.member && !unavailable(i, a, day, ev.weekday));
      needs.push({ need, status: free ? 'suggest' : 'needs-owner', covered_by: '', suggested_owner: free ?? '', basis, lead_days: Math.min(2, day), confidence: 0.8 }); basis.forEach((b: string) => evidence.add(b)); continue;
    }
    if (['ride', 'pickup'].includes(need) && ev.adults_needed && adults(i).every((a) => unavailable(i, a, day, ev.weekday))) {
      const basis = facts.filter((f) => f.fact === 'adult-unavailable').map((f) => f.id);
      needs.push({ need, status: 'needs-owner', covered_by: '', suggested_owner: '', basis, lead_days: Math.min(2, day), confidence: 0.85 }); basis.forEach((b: string) => evidence.add(b)); continue;
    }
    if (forgot) {
      const child = (i.members as O[]).find((m) => m.role === 'child' && (m.can_own as string[]).includes(need) && ev.attendees.includes(m.id));
      needs.push({ need, status: 'suggest', covered_by: '', suggested_owner: child?.id ?? '', basis: [forgot.id], lead_days: 1, confidence: 0.7 }); evidence.add(forgot.id); continue;
    }
    if (early) { needs.push({ need, status: 'suggest', covered_by: '', suggested_owner: early.member ?? '', basis: [early.id], lead_days: 2, confidence: 0.75 }); evidence.add(early.id); continue; }
  }
  const active = needs.filter((n) => n.status === 'suggest' || n.status === 'needs-owner');
  return { event: ev.id, reading: { kind, is_exception: false, unusual_for_household: false }, needs, nothing_needed: !active.length, evidence: [...evidence],
    phrase: active.length ? `${ev.id}: ${active.map((n) => n.need).join(' and ')} to plan.` : `${ev.id} is handled.` };
}

function cross(i: O): O {
  const out: O[] = [];
  for (const e of i.events as O[]) {
    if (!e.adults_needed || !e.time) continue;
    const busy = (i.busy as O[]).filter((b) => b.day === e.day && b.from_time < (e.end ?? e.time) && e.time < b.to_time);
    if (adults(i).every((a) => busy.some((b) => b.member === a))) {
      out.push({ id: `x${out.length + 1}`, type: 'conflict', involves: [e.id, ...busy.map((b) => b.id)], day: e.day, severity: 0.8, suggestion: 'ask', evidence: [e.id, ...busy.map((b) => b.id)], phrase: `Nobody is free for ${e.id}.` });
    }
  }
  return { interactions: out.slice(0, 8) };
}

function prep(i: O): O {
  const ev = i.event, needs: O[] = [];
  const seen = new Set<string>();
  for (const a of i.analogies as O[]) for (const n of a.needs_done as O[]) {
    if (seen.has(n.need) || !n.on_time) continue;
    seen.add(n.need);
    const child = (i.members as O[]).find((m) => m.role === 'child' && (m.can_own as string[]).includes(n.need) && ev.attendees.includes(m.id));
    needs.push({ need: n.need, why: 'analogous-event', basis: [a.id], suggested_owner: child?.id ?? n.by ?? '', lead_days: n.need === 'lunch' || n.need === 'gear' ? 1 : 0, confidence: 0.7 });
  }
  return { event: ev.id, needs, ask_family: needs.length === 0, evidence: [ev.id, ...(i.analogies as O[]).slice(0, 2).map((a) => a.id)], phrase: needs.length ? `For ${ev.id}, plan like last time.` : `Ask what ${ev.id} involves.` };
}

function collab(i: O): O {
  const out: O[] = [];
  for (const r of (i.requests as O[]).filter((x) => x.status === 'declined')) out.push({ id: `c${out.length + 1}`, type: 'unresolved', about: [r.id], venue: 'meeting', suggestion: 'decide-together', evidence: [r.id], phrase: `${r.id} still needs a plan.` });
  for (const f of (i.facts as O[]).filter((x) => x.fact === 'carries-most')) out.push({ id: `c${out.length + 1}`, type: 'rebalance-question', about: [f.member], venue: 'meeting', suggestion: 'check-in', evidence: [f.id], phrase: `How is the week feeling for ${f.member}?` });
  for (const d of (i.decisions as O[]).filter((x) => x.late_count >= 2)) out.push({ id: `c${out.length + 1}`, type: 'make-it-usual', about: [d.id], venue: 'meeting', suggestion: 'make-usual', evidence: [d.id], phrase: `Make ${d.id} the usual?` });
  return { items: out.slice(0, 6) };
}

function meeting(i: O): O {
  const limit = i.preference?.length === 'short' ? 10 : 15;
  const agenda: O[] = [];
  let mins = 0;
  for (const c of i.candidates as O[]) {
    const m = c.task === 'collaboration' ? 3 : 2;
    if (agenda.length >= 5 || mins + m > limit) break;
    mins += m;
    agenda.push({ id: `a${agenda.length + 1}`, candidate: c.id, kind: c.task === 'collaboration' ? 'decide' : 'plan-ahead', about: c.about.length ? c.about : [c.id], question: `What do we want to do about ${c.about[0] ?? 'this'}?`, minutes: m, evidence: c.evidence });
  }
  return { agenda, skip: (i.candidates as O[]).filter((c) => !agenda.some((a) => a.candidate === c.id)).map((c) => c.id) };
}

function patterns(i: O): O {
  const rows = i.rows as O[];
  const out: O[] = [];
  for (const a of rows) for (const b of rows) {
    if (a.id === b.id || a.weeks.every((x: number) => x === 1) || b.weeks.every((x: number) => x === 1)) continue;
    const both = a.weeks.filter((x: number, k: number) => x && b.weeks[k]).length;
    const na = a.weeks.filter(Boolean).length, nb = b.weeks.filter(Boolean).length;
    const lift = na && nb ? (both / na) / (nb / a.weeks.length) : 0;
    if (both >= 3 && lift >= 1.5 && a.what !== 'part-late') out.push({ id: `h${out.length + 1}`, subject: a.id, relation: 'more-likely-when', object: b.id, claimed_weeks: both, phrase: `${b.id} tends to happen in weeks with ${a.id}.` });
  }
  return { hypotheses: out.slice(0, 5) };
}

function prioritize(i: O): O {
  const cands = [...(i.candidates as O[])].sort((a, b) => b.urgency * b.importance - a.urgency * a.importance);
  let today = 0, meetingN = 0;
  return { decisions: cands.map((c, k) => {
    if (c.feedback === 'never' || c.feedback === 'not-relevant') return { id: c.id, surface: 'drop', rank: k + 1, reason: 'respect-feedback' };
    if (c.task === 'collaboration' || c.task === 'meeting-prep') { if (meetingN < i.budget.meeting) { meetingN++; return { id: c.id, surface: 'meeting', rank: k + 1, reason: 'for-meeting' }; } return { id: c.id, surface: 'hold', rank: k + 1, reason: 'low-value' }; }
    if (c.days_until <= 2 && today < i.budget.today) { today++; return { id: c.id, surface: 'today', rank: k + 1, reason: 'urgent' }; }
    return { id: c.id, surface: c.days_until <= 7 ? 'tomorrow' : 'hold', rank: k + 1, reason: 'too-early' };
  }) };
}
