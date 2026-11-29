/**
 * Rubric v2 (src/lib/intel/eval/timeline.ts): anticipation, timing and delivery over simulated time, the Today gate,
 * and the deterministic meeting budget. No model: hand-made Recs on the real evaluation households.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atDay, checkpointsFor, gradeTimeline, windowOf } from '../src/lib/intel/eval/timeline';
import { RUBRICS, WORLDS, type Rec } from '../src/lib/intel/eval/worlds';
import { runEngine } from '../src/lib/intel/engine';
import { standIn } from '../src/lib/intel/eval/standin';

const B = WORLDS['twin-b'];
const gear = (venue: Rec['venue']): Rec => ({ source: 'ai', task: 'interpret-event', type: 'prepare', events: ['e-tournament'], need: 'gear', owner: 'b-sofia', venue, text: 'Gear', evidence: [], lead: 1 });
const rubric = { world: 'twin-b', maxToday: 3, expect: [RUBRICS['twin-b'].expect.find((e) => e.id === 'b-gear')!] };

describe('rubric v2: anticipation, timing, delivery', () => {
  it('windows follow the rule: gear (prepare, lead 1) is due Friday and opens Wednesday; the Olympiad opens at Sunday\'s meeting', () => {
    const w = B();
    expect(windowOf(w, RUBRICS['twin-b'].expect.find((e) => e.id === 'b-gear')!)).toEqual({ due: 4, from: 2 });
    expect(windowOf(w, RUBRICS['twin-b'].expect.find((e) => e.id === 'b-olympiad-lunch')!)).toEqual({ due: 12, from: 6 });
    expect(checkpointsFor(w, RUBRICS['twin-b'])[0]).toBe(0);
  });
  it('held on Monday and never surfaced: half credit (anticipated, not delivered)', () => {
    const g = gradeTimeline(B(), rubric, [{ day: 0, delivered: [], anticipated: [gear('week')] }, { day: 4, delivered: [], anticipated: [] }]);
    expect(g.results[0]).toMatchObject({ anticipated: true, delivered: false, timely: false, points: 0.5 });
  });
  it('held on Monday, surfaced on Friday inside its window: full credit', () => {
    const g = gradeTimeline(B(), rubric, [{ day: 0, delivered: [], anticipated: [gear('week')] }, { day: 4, delivered: [gear('today')], anticipated: [gear('today')] }]);
    expect(g.results[0]).toMatchObject({ timely: true, points: 1 });
    expect(g.early).toEqual([]);
  });
  it('surfaced on Today on Monday only: delivered too early (half credit), and counted as an early intervention', () => {
    const g = gradeTimeline(B(), rubric, [{ day: 0, delivered: [gear('today')], anticipated: [gear('today')] }, { day: 4, delivered: [], anticipated: [] }]);
    expect(g.results[0]).toMatchObject({ delivered: true, timely: false, points: 0.5 });
    expect(g.early.length).toBe(1);
  });
  it('a must-not fails if it reaches people on ANY simulated day; held items reach no one', () => {
    const r = RUBRICS['twin-b-changed'];
    const bad: Rec = { ...gear('today'), type: 'prepare' };
    expect(gradeTimeline(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [], anticipated: [bad] }, { day: 4, delivered: [], anticipated: [bad] }]).results.find((x) => x.id === 'bc-gear-covered')!.pass).toBe(true);
    expect(gradeTimeline(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [], anticipated: [] }, { day: 4, delivered: [bad], anticipated: [bad] }]).results.find((x) => x.id === 'bc-gear-covered')!.pass).toBe(false);
  });
  it('the Today budget holds at every checkpoint', () => {
    const g = gradeTimeline(WORLDS['twin-a-quiet'](), RUBRICS['twin-a-quiet'], [{ day: 0, delivered: [], anticipated: [] }, { day: 3, delivered: [gear('today')], anticipated: [] }]);
    expect(g.restraintOk).toBe(false);
  });
});

describe('simulated time and the Today gate', () => {
  it('atDay moves only "today" (and the last meeting); the family stays the same', () => {
    const w = B(), w4 = atDay(w, 4);
    expect(w4.today).toBe('2026-12-04');
    expect(w4.history).toBe(w.history);
    expect(w4.state.extraEvents).toBe(w.state.extraEvents);
  });
  it('nothing reaches Today earlier than it is due (or an unresolved handoff within two days)', async () => {
    for (const id of ['twin-a', 'twin-b', 'twin-a-quiet']) for (const day of [0, 2, 4]) {
      const w = atDay(WORLDS[id](), day);
      const r = await runEngine(w, async (task, input) => ({ output: standIn(task, input), source: 'standin' }));
      for (const x of r.today) {
        const until = x.due ? Math.round((Date.parse(x.due) - Date.parse(w.today)) / 864e5) : 0;
        const soon = x.date ? Math.round((Date.parse(x.date) - Date.parse(w.today)) / 864e5) <= 2 : false;
        expect(until <= 1 || ((x.type === 'coordinate' || x.type === 'decide') && soon), `${id} day ${day}: ${x.text}`).toBe(true);
      }
    }
  });
});

import { consolidate, needKey } from '../src/lib/intel/consolidate';
import { duplicatesOf, gradeV3 } from '../src/lib/intel/eval/scoring';

describe('consolidation: one recommendation per need, across all tasks', () => {
  const pickup = (task: string, extra: Partial<Rec> = {}): Rec => ({ source: 'ai', task, type: 'coordinate', events: ['e-early'], need: 'pickup', venue: 'today', text: task, evidence: [`F${task.length}`], ...extra });
  it('interpretation, cross-event and collaboration finding the same pickup become one card with combined evidence', () => {
    const out = consolidate([pickup('collaboration'), pickup('cross-event'), pickup('interpret-event', { type: 'decide', owner: null })]);
    expect(out).toHaveLength(1);
    expect(out[0].mergedFrom!.sort()).toEqual(['collaboration', 'cross-event', 'interpret-event']);
    expect(new Set(out[0].evidence).size).toBe(3);
  });
  it('gear, a packed bag and water are one job; a ride for the same event is another', () => {
    const k = (need: string): Rec => ({ ...gear('week'), need, owner: need === 'ride' ? null : 'b-sofia' });
    const out = consolidate([k('gear'), k('packed-bag'), k('water'), k('ride')]);
    expect(out.map((r) => r.needs)).toEqual([['gear', 'packed-bag', 'water'], ['ride']]);
  });
  it('something to act on leads over a quiet "usual" note about the same need', () => {
    const out = consolidate([{ ...gear('week'), type: 'heads-up', need: 'gift', events: ['e-grandma'] }, { ...gear('week'), type: 'decide', need: 'gift', events: ['e-grandma'], owner: null }]);
    expect(out[0].type).toBe('decide');
  });
});

describe('scoring v3: six dimensions, duplicates are failures', () => {
  const ride = (owner: string | null, evidence: string[], venue: Rec['venue'] = 'today'): Rec => ({ source: 'ai', task: 'interpret-event', type: 'prepare', events: ['e-tournament'], need: 'ride', owner, ownerState: owner ? 'suggested' : undefined, venue, text: 'Ride', evidence, why: evidence.length ? ['x'] : [] });
  const r = { world: 'twin-b-changed', maxToday: 3, expect: [RUBRICS['twin-b-changed'].expect.find((e) => e.id === 'bc-ride-luis')!] };
  it('a generic but useful suggestion earns usefulness, not personalization', () => {
    const g = gradeV3(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [ride(null, [])], anticipated: [ride(null, [])] }]);
    expect(g.results[0]).toMatchObject({ useful: 1, personalized: 0 });
    expect(g.dims.personalization).toBe(0);
  });
  it('the right owner grounded in the family\'s history earns personalization', () => {
    const g = gradeV3(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [ride('b-luis', ['H1'])], anticipated: [ride('b-luis', ['H1'])] }]);
    expect(g.results[0]).toMatchObject({ useful: 1, personalized: 1 });
  });
  it('the same need twice on one day, or on Today and the meeting, is a duplicate failure', () => {
    expect(duplicatesOf([ride('b-luis', ['H1']), ride(null, ['F1'])])).toHaveLength(1);
    const agenda: Rec = { source: 'ai', task: 'meeting-prep', type: 'decide', events: ['e-tournament'], venue: 'meeting', text: 'Who drives?', evidence: [] };
    expect(duplicatesOf([ride('b-luis', ['H1']), agenda])).toHaveLength(1);
    const g = gradeV3(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [ride('b-luis', ['H1']), agenda], anticipated: [] }]);
    expect(g.restraint.duplicates).toBe(1);
    expect(g.dims.restraint).toBeLessThan(1);
  });
  it('shown on Today on one day and again on a later day before it is due is a repetition', () => {
    const early = { ...ride('b-luis', ['H1']), due: '2026-12-05' };
    const g = gradeV3(WORLDS['twin-b-changed'](), r, [{ day: 0, delivered: [early], anticipated: [] }, { day: 2, delivered: [early], anticipated: [] }]);
    expect(g.restraint.repeats).toBe(1);
  });
  it('the need key ignores which task found it', () => {
    expect(needKey(ride('b-luis', []))).toBe(needKey({ ...ride(null, []), task: 'collaboration', type: 'coordinate' }));
  });
});

describe('availability is never agreement', () => {
  it('a changed routine is recognized from recency, frequency and contradictions, without a fixed count', async () => {
    const { currentOwner, facts } = await import('../src/lib/intel/world');
    const w = WORLDS['twin-b-routine']();
    expect(facts(w).find((f) => f.fact === 'usually-owner' && f.need === 'ride' && f.about === 'e-games')).toMatchObject({ member: 'b-luis' });
    // One recent exception does not overturn a long habit (and is not asserted as a new one).
    const rec = (by: string, n: number) => ({ event: 'x', title: 'X', eventDate: `2026-0${n}-01`, doneDate: null, need: 'ride', by, outcome: 'on-time' as const });
    const oneOff = currentOwner([rec('a', 1), rec('a', 2), rec('a', 3), rec('a', 4), rec('a', 5), rec('b', 6)])!;
    expect(oneOff.member).toBe('b'); expect(oneOff.run).toBe(1); expect(oneOff.share).toBeLessThan(0.65);
    // Two recent occurrences after three older ones: noticed (changed), not yet established (weight below 0.65).
    const two = currentOwner([rec('a', 1), rec('a', 2), rec('a', 3), rec('b', 4), rec('b', 5)])!;
    expect(two.changed).toBe(true); expect(two.share).toBeGreaterThan(0.5); expect(two.share).toBeLessThan(0.65);
    // Three in a row after three older: established.
    expect(currentOwner([rec('a', 1), rec('a', 2), rec('a', 3), rec('b', 4), rec('b', 5), rec('b', 6)])!.share).toBeGreaterThan(0.65);
  });
  it('the one free adult may be SUGGESTED (availability is a possible solution, not a habit or a yes); a busy one never is', async () => {
    const { recsFromAi } = await import('../src/lib/intel/eval/grade');
    const { TokenSpace, interpretPack } = await import('../src/lib/intel/context');
    const w = WORLDS['twin-b-changed'](), ts = new TokenSpace(w);
    const p = interpretPack(ts, 'e-tournament', '2026-12-05');
    const ev = (p.input as { event: { id: string } }).event.id;
    const out = (owner: string) => ({ event: ev, reading: { kind: 'sports-game', is_exception: false, unusual_for_household: false }, needs: [{ need: 'ride', status: 'needs-owner', covered_by: '', suggested_owner: owner, basis: [ev], lead_days: 1, confidence: 0.8 }], nothing_needed: false, evidence: [ev], phrase: '' });
    const none = recsFromAi(w, 'interpret-event', out(''), p)[0];
    expect(none).toMatchObject({ type: 'prepare', owner: 'b-luis', ownerState: 'suggested', suggestedBy: 'availability', available: ['b-luis'] });
    const busy = recsFromAi(w, 'interpret-event', out(ts.member('b-maria')), p)[0];
    expect(busy).toMatchObject({ owner: 'b-luis', suggestedBy: 'availability' }); // Maria volunteers then: never her
    const luis = recsFromAi(w, 'interpret-event', out(ts.member('b-luis')), p)[0];
    expect(luis).toMatchObject({ owner: 'b-luis', ownerState: 'suggested', suggestedBy: 'history' });
    // The card asks; it never says "Luis will".
    const { engineView } = await import('../src/lib/intel/view');
    const title = engineView(w, { world: w.id, runs: [], recs: [none], rules: [], hypotheses: [], today: [{ ...none, venue: 'today' }], meeting: [], held: [], shown: {} }, 'replay').today[0].title;
    expect(title).toMatch(/^Could Luis handle a ride for Soccer tournament \(away\)\? Luis is free then\.$/);
  });
});

describe('the unseen set: independent ground truth, sealed', () => {
  it('is deterministic per seed, tags every expectation, and records ambiguity instead of guessing (dev seed only)', async () => {
    const { generateUnseen } = await import('../src/lib/intel/eval/unseen');
    const a = generateUnseen('dev'), b = generateUnseen('dev');
    expect(a.map((u) => JSON.stringify(u.rubric))).toEqual(b.map((u) => JSON.stringify(u.rubric)));
    expect(a).toHaveLength(10);
    for (const u of a) {
      for (const e of u.rubric.expect) { expect(e.tag).toBeTruthy(); if (e.match.event) expect(u.world().state.extraEvents.some((x) => x.id === e.match.event), `${u.id} ${e.id}`).toBe(true); }
      expect(u.noMemory().history).toEqual([]);
      expect(u.noMemory().state.extraEvents).toEqual(u.world().state.extraEvents);
    }
  });
  it('never calls the deterministic engine to write expectations', () => {
    const src = readFileSync('src/lib/intel/eval/unseen.ts', 'utf8');
    expect(src).not.toMatch(/recsFromRules|buildTodayV21|needsWork|from '\.\.\/world'.*facts|runEngine|standIn/);
  });
  it('the seed is sealed: present, recorded in the freeze manifest by hash', () => {
    const m = JSON.parse(readFileSync('docs/intelligence/EVAL_FREEZE.json', 'utf8'));
    expect(m.hashes.scoring['unseen seed (sealed)']).toMatch(/^[0-9a-f]{64}$/);
  });
});
