/**
 * Ready for Tomorrow: getting school things ready the night before. The reference implementation for every
 * responsibility resource (docs/product/RESPONSIBILITY_RESOURCES_BLUEPRINT.md §8).
 *
 * Skills: `school-bag` (foundation) → `school-day-prep` (src/lib/family-development/skills.ts; the engine's PROGRESSIONS).
 * Habit item: `pack-school-bag` (src/data/club/habit-library.ts). Growth item: `pack-school-bag`.
 *
 * Writing rules (tests/responsibility-resources.test.ts): child-facing text is first person and short; the parent
 * guide is written for this job, never the skill library's template coaching; a child is {name} or "they", never a
 * guessed pronoun; no "Mom", "Dad" or "parents"; no rewards, points, streaks, charts or consequences; tokens come only
 * from the family's own data ({activity}, {nights}); nothing assumes lunch, a calendar, a hook or a sport the family
 * didn't tell us about.
 */
import type { ResponsibilityResource } from '../../lib/responsibility-resources/types';

export const readyForTomorrow: ResponsibilityResource = {
  id: 'ready-for-tomorrow',
  version: 1,
  title: 'Ready for Tomorrow',
  summary: 'School things packed the night before, by the child, with a clear finish line.',
  skills: ['school-bag', 'school-day-prep'],
  transfers: ['remember', 'initiate', 'know-how', 'complete', 'recognize-finished'],
  outcome: 'School mornings without hunting for a folder or reminding anyone to pack.',
  format: 'visual-routine',
  coachingGuide: true,
  readiness: {
    typicalAge: { from: 5 },
    signsReady: [
      'They can find their own folder and water bottle without help.',
      'They notice when something for school is missing, even if they don’t fix it yet.',
      'An evening moment already happens at about the same time each school night.',
    ],
    prerequisites: [],
  },
  relatedHabits: ['pack-school-bag'],
  growthItems: ['pack-school-bag'],
  cues: ['After dinner', 'After homework', 'Before bath time', 'Before screens at night'],

  childTitle: 'Ready for Tomorrow',
  subtitle: {
    preschool: 'My school things, ready the night before.',
    early: 'My school things, ready the night before.',
    middle: 'Tomorrow’s school things, packed tonight.',
    teen: 'Tomorrow, sorted tonight.',
  },
  steps: [
    {
      id: 'check-tomorrow', icon: 'plan-the-week', chip: 'Checked tomorrow',
      text: { early: null, middle: 'Find out what tomorrow needs: check our plan or ask.', teen: 'Check tomorrow: anything due, anything different?' },
    },
    {
      id: 'homework', icon: 'doing-homework', chip: 'Folder', school: true, essential: true,
      text: { preschool: 'My folder goes in my bag.', early: 'My homework folder goes in my bag.', middle: 'Finished homework and my folder go in my bag.', teen: 'Everything due tomorrow is in my bag.' },
    },
    {
      id: 'water-bottle', icon: 'water-bottle', chip: 'Water bottle',
      text: { preschool: 'My water bottle goes in.', early: 'My water bottle goes in.', middle: 'Water bottle washed, filled and packed.', teen: 'Water bottle packed.' },
    },
    {
      id: 'lunch', icon: 'lunch-box', chip: 'Lunchbox', defaultOff: true,
      offReason: 'Off until you turn it on: we don’t know whether they take a lunch.',
      text: { early: 'My empty lunchbox goes to the kitchen.', middle: 'Yesterday’s lunchbox emptied in the kitchen.', teen: 'Lunch sorted for tomorrow.' },
    },
    {
      id: 'activity', icon: 'sneakers', chip: '{activity} things', perActivity: ['sports', 'lessons', 'clubs'],
      text: { early: '{activity} tomorrow? My {activityLower} things go by my bag.', middle: '{activity} tomorrow? Pack my {activityLower} things too.', teen: 'Gear for tomorrow’s {activityLower}.' },
    },
    {
      id: 'by-the-door', icon: 'shoes-and-coat-away', chip: 'By the door', essential: true,
      text: { preschool: 'My bag goes by the door.', early: 'Zip it. My bag goes by the door.', middle: 'Bag zipped and by the door.', teen: 'Bag by the door.' },
    },
  ],
  finished: {
    preschool: 'My bag is by the door.',
    early: 'My bag is zipped and waiting by the door.',
    middle: 'Everything tomorrow needs is in my bag, and my bag is by the door.',
    teen: 'Tomorrow’s bag is packed and by the door. Nobody needs to check it.',
  },
  different: [
    'Early start or a field trip? Pack right after school instead.',
    'Something new needed tomorrow? Put it on top of my bag tonight.',
    'Sleeping somewhere else? Pack my school things before I go.',
  ],
  placement: 'Where the bag gets packed, at their eye level. The bag’s spot is by the door.',
  motto: 'Tonight’s me helps tomorrow’s me.',
  footCaps: 'Notice the moment · Pack my bag · By the door',
  doorCard: { bands: ['early'], text: '{cue} → my bag by the door' },

  focus: {
    model: {
      support: 'A grown-up packs it with me while I watch.',
      thisWeek: 'Pack {name}’s bag together at the same moment each night, with {name} watching and naming each step. End by pointing at the bag by the door: that’s what finished looks like.',
    },
    assist: {
      support: 'We pack it together. I do the steps.',
      thisWeek: '{name} does each step; you stay close, hand over anything missing and keep your hands off the zip. If {name} stalls, point to the next picture instead of saying it.',
    },
    watch: {
      support: 'I start on my own. A grown-up is nearby.',
      thisWeek: 'At the cue, wait a few minutes before saying anything, then ask “What does your sheet say?” Look at the bag only once it’s by the door, and let {name} fix what’s missing.',
    },
    launch: {
      support: 'This is my job.',
      thisWeek: 'Stop checking the bag. Notice it out loud now and then (“Your bag was ready again”), and if it slips for a while, go back to letting {name} lead for a week.',
    },
  },

  guide: {
    title: 'Handing over the school bag',
    why: 'Most rushed school mornings come down to small things: the folder still on the table, the water bottle in the sink, the gear nobody remembered. Packing the night before moves that remembering out of your head and into {names}’s routine, at a calm moment instead of at the door.',
    ladder: {
      model: 'Pack the bag yourself while they watch, once or twice. Say each step out loud (“Folder first, then the water bottle, then by the door”) and finish by pointing at the bag in its spot.',
      assist: 'Same moment every night. They do each step and you hand over what’s missing. If they get stuck, point to the next picture rather than telling them.',
      watch: 'At the cue, wait. Ask “What does your sheet say?” instead of reminding. Check only at the end, and let them fix anything missing themselves. Try it on a different kind of night too.',
      launch: 'When it happens without a reminder on ordinary nights and unusual ones, stop checking. It’s their job now. If it slips, step back to letting them lead for a week.',
    },
    notSure: 'Not sure where to start? Begin with Show it for two or three nights. It goes faster than it sounds, and it’s how “finished” gets clear.',
    say: ['“What does your sheet say?”', '“What does tomorrow need?”', '“Tell me when it’s by the door.”'],
    skip: [
      'Packing it for them “just this once” on a busy night: pack it together instead.',
      'Adding a chart, a prize or a consequence. A ready bag in the morning is the payoff.',
      'Checking every night once they’re leading. Check at the end, or not at all.',
    ],
    setup: [
      'One spot by the door where the bag always goes, low enough for them to reach.',
      'Homework goes straight into the folder when it’s done.',
      'The sheet goes where the packing happens, at their eye level.',
    ],
    notWorking: [
      'Too many steps? Cover all but two with a sticky note for now.',
      'The moment doesn’t stick? Move the cue: after homework, or before screens.',
      'A hard night? Pack it together. Tomorrow is another try, not a setback.',
    ],
    handOverWhen: 'You’ve seen it happen without a reminder for a couple of weeks, including at least one night that wasn’t ordinary. That’s your call, not the calendar’s.',
    nextMeeting: ['How did the bags go this week?', 'Did any night need a reminder? What got in the way?', 'Was there a different kind of night, and how did it go?'],
  },

  meeting: {
    focus: { title: 'Ready for tomorrow', text: 'School mornings start the night before. This week we’re trying one small thing: school bags packed and by the door before bed.' },
    whyByPriority: {
      mornings: 'You said the morning rush matters most right now. This takes the hunting and reminding out of it.',
      evenings: 'You said evenings matter most right now. This gives one small job a calm evening moment, so the morning doesn’t pay for it.',
      'school-stuff': 'You said school papers, bags and homework are what you’d most like to stop managing. This is the first piece.',
      reminding: 'You said reminding everyone is what you’d most like to stop. The sheet does the reminding here.',
      activities: 'You said keeping track of activities matters most right now. Packing for tomorrow’s activity the night before is part of that.',
    },
    talk: ['What do we forget most often on school mornings?', 'Where should school bags live at night?', 'What’s a good moment for packing, one that already happens every school night?'],
    talkActivity: '{name} has {activityLower} on {days}. What needs to be packed the night before?',
    partChild: '{name}: packs the bag {cue}, following the sheet.',
    partGrownUps: 'Grown-ups: set up the bag spot by the door, and swap reminders for “What does your sheet say?”',
    partOthers: '{name} can help line the bags up by the door, if they like.',
    practice: 'Pack the bags together right now, even if tonight’s real packing comes later. Walk through the sheet step by step, then put each bag in its spot. That’s what finished looks like.',
    agree: 'Nothing here is decided until your family says so. If you want to try it, agree on it out loud and add it to your plan in the Family Meeting.',
  },

  supports: {
    habitCard: {
      title: '{name}’s school bag',
      action: {
        preschool: 'My bag goes by the door.',
        early: 'Folder and water bottle in my bag. My bag goes by the door.',
        middle: 'I pack what tomorrow needs and put my bag by the door.',
        teen: 'Tomorrow’s bag, packed and by the door.',
      },
      keepIt: 'Where the bag gets packed',
    },
    checkpoint: {
      activityQuestion: '{activity} tomorrow?',
      activityAction: 'My {activityLower} things go by my bag.',
      stepQuestion: 'Before bed:',
    },
    placeCues: [
      { icon: 'backpack', text: '{name}’s bag lives here' },
      { icon: 'doing-homework', text: 'Finished homework goes in my folder' },
      { icon: 'water-bottle', text: 'Water bottles wait here' },
      { icon: 'shoes-and-coat-away', text: 'Ready for tomorrow' },
    ],
  },

  eligibility: {
    suggestWhen: ['engine-step', 'wished-for', 'agreed-skill', 'needs-support'],
    suppressWhen: ['launched', 'dismissed', 'paused', 'already-owned', 'not-in-school'],
  },
};
