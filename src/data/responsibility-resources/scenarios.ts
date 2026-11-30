/**
 * The eight-week scenarios for the lab (blueprint §34). Each starts from an honest guess at a family's answers,
 * including silence, setbacks and conflicting views; the page lets you change every week. Families: the Rivera sample
 * (src/data/club/samples.ts) and the prototype Parker family (./lab-families.ts). Dates are Tuesdays from Jan 12, 2027.
 */
import type { Scenario, WeekInput } from '../../lib/responsibility-resources/simulate';
import { sampleHouseholds } from '../club/samples';
import { ANDREW, LILY, parker } from './lab-families';

const rivera = sampleHouseholds.find((s) => s.id === 'rivera')!;
const SOFIA = 'sample-rivera-sofia', MATEO = 'sample-rivera-mateo';
const R = { household: rivera.household, profile: rivera.profile ?? null };
const P = { household: parker.household, profile: parker.profile ?? null };
const START = '2027-01-12';
const w = (answer: WeekInput['answer'], event: WeekInput['event'] = 'none', need?: WeekInput['need']): WeekInput => ({ answer, event, ...(need ? { need } : {}) });

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'gradual', title: 'Andrew gradually takes over his Room Reset',
    summary: 'Andrew knows how; he forgets to start. One Habit Card in his room, after breakfast.',
    honest: 'A slow first week, a week with no answer at all, and the family decides when to hand it over: the engine never does.',
    family: P, start: START,
    children: [{ memberId: ANDREW, resourceId: 'room-reset', stage: 'watch', need: 'forgets-to-start', inPlace: 'auto' }],
    weeks: [
      { [ANDREW]: w('partial') }, { [ANDREW]: w('strong') }, { [ANDREW]: w('none') }, { [ANDREW]: w('strong') },
      { [ANDREW]: w('strong') }, { [ANDREW]: w('strong', 'hand-over') }, { [ANDREW]: w('none') }, { [ANDREW]: w('none') },
    ],
  },
  {
    id: 'struggling', title: 'Andrew keeps struggling with a Routine Chart',
    summary: 'Andrew is learning the steps: Responsibility Cards #28–#30 and a picture Routine Chart.',
    honest: 'A good week in the middle that doesn’t last, a question the family answers late (it turns out things have no home), and the two adults seeing it differently.',
    family: P, start: START,
    children: [{ memberId: ANDREW, resourceId: 'room-reset', stage: 'assist', need: null, inPlace: 'auto' }],
    weeks: [
      { [ANDREW]: w('not-yet') }, { [ANDREW]: w('partial') }, { [ANDREW]: w('strong') }, { [ANDREW]: w('not-yet') },
      { [ANDREW]: w('not-yet') }, { [ANDREW]: w('partial', 'none', 'no-place') }, { [ANDREW]: w('strong') }, { [ANDREW]: w('none', 'disagree') },
    ],
  },
  {
    id: 'cue', title: 'Mateo keeps one cue for good',
    summary: 'Mateo forgot one thing: his homework folder. One small Checkpoint by the door.',
    honest: 'After the handover the family stops answering. That’s fine: the checkpoint stays as long as Mateo uses it, and the engine never asks to take it down.',
    family: R, start: START,
    children: [{ memberId: MATEO, resourceId: 'ready-for-tomorrow', stage: 'watch', need: 'one-thing', step: 'homework', inPlace: 'auto' }],
    weeks: [
      { [MATEO]: w('strong') }, { [MATEO]: w('strong') }, { [MATEO]: w('none') }, { [MATEO]: w('strong', 'hand-over') },
      { [MATEO]: w('none') }, { [MATEO]: w('none') }, { [MATEO]: w('none') }, { [MATEO]: w('none') },
    ],
  },
  {
    id: 'two', title: 'Sofia and Mateo: same job, different supports',
    summary: 'Sofia (10) knows the routine and forgets to start: a Habit Card. Mateo (7) is learning it: card #25 and a Routine Chart.',
    honest: 'Mateo’s chart comes down only when the family agrees; Sofia has an off week after it seemed settled.',
    family: R, start: START,
    children: [
      { memberId: SOFIA, resourceId: 'ready-for-tomorrow', stage: 'watch', need: 'forgets-to-start', inPlace: 'auto' },
      { memberId: MATEO, resourceId: 'ready-for-tomorrow', stage: 'assist', need: null, inPlace: 'auto' },
    ],
    weeks: [
      { [SOFIA]: w('strong'), [MATEO]: w('partial') }, { [SOFIA]: w('strong'), [MATEO]: w('strong') },
      { [SOFIA]: w('none'), [MATEO]: w('strong') }, { [SOFIA]: w('partial'), [MATEO]: w('strong') },
      { [SOFIA]: w('strong'), [MATEO]: w('none') }, { [SOFIA]: w('strong'), [MATEO]: w('partial') },
      { [SOFIA]: w('strong'), [MATEO]: w('strong') }, { [SOFIA]: w('strong', 'hand-over'), [MATEO]: w('strong') },
    ],
  },
  {
    id: 'pause', title: 'A busy stretch: the Riveras pause',
    summary: 'Sofia is practicing with a Habit Card when the family pauses developmental work for three weeks.',
    honest: 'A hard week right before the pause, and a hard week right after it. Neither is read as failure.',
    family: R, start: START,
    children: [{ memberId: SOFIA, resourceId: 'ready-for-tomorrow', stage: 'watch', need: 'forgets-to-start', inPlace: 'auto' }],
    weeks: [
      { [SOFIA]: w('strong') }, { [SOFIA]: w('partial') }, { [SOFIA]: w('none', 'pause') }, { [SOFIA]: w('none') },
      { [SOFIA]: w('none') }, { [SOFIA]: w('partial', 'resume') }, { [SOFIA]: w('strong') }, { [SOFIA]: w('strong') },
    ],
  },
  {
    id: 'change', title: 'Sofia’s bag after the schedule changes',
    summary: 'Sofia owns packing her bag. In week 3 soccer moves to new days.',
    honest: 'Owned responsibilities are left alone until the family says something changed. The first hard week only gets a question; nothing restarts.',
    family: R, start: START,
    children: [{ memberId: SOFIA, resourceId: 'ready-for-tomorrow', stage: null, launched: true, need: null, inPlace: [] }],
    weeks: [
      { [SOFIA]: w('none') }, { [SOFIA]: w('none') }, { [SOFIA]: w('none', 'schedule-change') }, { [SOFIA]: w('partial') },
      { [SOFIA]: w('partial', 'none', 'one-thing') }, { [SOFIA]: w('strong') }, { [SOFIA]: w('strong') }, { [SOFIA]: w('none') },
    ],
  },
  {
    id: 'quiet', title: 'Weeks with nothing new',
    summary: 'Sofia practices with her Habit Card; Mateo already owns his room reset. Nothing new is needed.',
    honest: 'One off week for Sofia and several weeks without answers. The engine stays quiet: that is the system working.',
    family: R, start: START,
    children: [
      { memberId: SOFIA, resourceId: 'ready-for-tomorrow', stage: 'watch', need: 'forgets-to-start', inPlace: 'auto' },
      { memberId: MATEO, resourceId: 'room-reset', stage: null, launched: true, need: null, inPlace: ['habit-card'] },
    ],
    weeks: [
      { [SOFIA]: w('strong'), [MATEO]: w('none') }, { [SOFIA]: w('none'), [MATEO]: w('none') },
      { [SOFIA]: w('partial'), [MATEO]: w('none') }, { [SOFIA]: w('strong'), [MATEO]: w('none') },
      { [SOFIA]: w('none'), [MATEO]: w('strong') }, { [SOFIA]: w('strong'), [MATEO]: w('none') },
      { [SOFIA]: w('none'), [MATEO]: w('none') }, { [SOFIA]: w('strong'), [MATEO]: w('none') },
    ],
  },
  {
    id: 'capacity', title: 'One focus at a time for Andrew',
    summary: 'Andrew is practicing his Room Reset. The family also agreed he’ll start packing his bag, and it’s been a hard start.',
    honest: 'Two hard weeks on the second job get no new printable while the first one is still settling, until the family asks for help with it.',
    family: P, start: START,
    children: [
      { key: 'andrew-room', memberId: ANDREW, resourceId: 'room-reset', stage: 'watch', need: 'forgets-to-start', inPlace: 'auto' },
      { key: 'andrew-bag', memberId: ANDREW, resourceId: 'ready-for-tomorrow', stage: 'assist', need: null, inPlace: [], otherFocus: 1 },
    ],
    weeks: [
      { 'andrew-room': w('strong'), 'andrew-bag': w('partial') }, { 'andrew-room': w('partial'), 'andrew-bag': w('not-yet') },
      { 'andrew-room': w('strong'), 'andrew-bag': w('partial') }, { 'andrew-room': w('strong'), 'andrew-bag': w('partial', 'request') },
      { 'andrew-room': w('none'), 'andrew-bag': w('strong') }, { 'andrew-room': w('strong'), 'andrew-bag': w('strong') },
      { 'andrew-room': w('strong', 'hand-over'), 'andrew-bag': w('none') }, { 'andrew-room': w('none'), 'andrew-bag': w('strong') },
    ],
  },
  {
    id: 'retire', title: 'Lily’s chart does its job',
    summary: 'Lily (5) is learning the room reset with card #29 and a picture Routine Chart.',
    honest: 'When the chart is offered for swapping early, the family keeps it: a working support stays. After the handover the chart is offered for retirement once, and comes down.',
    family: P, start: START,
    children: [{ memberId: LILY, resourceId: 'room-reset', stage: 'assist', need: null, inPlace: 'auto' }],
    weeks: [
      { [LILY]: w('partial') }, { [LILY]: w('strong') }, { [LILY]: w('strong', 'decline') }, { [LILY]: w('none') },
      { [LILY]: w('strong') }, { [LILY]: w('strong', 'hand-over') }, { [LILY]: w('none') }, { [LILY]: w('none') },
    ],
  },
];
