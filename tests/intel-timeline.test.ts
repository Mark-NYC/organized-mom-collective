/**
 * Rubric v2 (src/lib/intel/eval/timeline.ts): anticipation, timing and delivery over simulated time, the Today gate,
 * and the deterministic meeting budget. No model: hand-made Recs on the real evaluation households.
 */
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
