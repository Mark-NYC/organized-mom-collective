/**
 * Room Reset: a child resets their own room at a familiar moment, to a finish they can see for themselves.
 * Working example: Andrew, 8 (blueprint §31). The brief's card: "Andrew's Room Reset · After breakfast · hamper,
 * things home, bed, floor · placed in Andrew's room".
 *
 * Skills: `hamper`, `toys`, `bed-help`/`bed`, `floor` → `room` (src/lib/family-development/skills.ts; PROGRESSIONS
 * toys → floor → room). Growth item `tidy-room`. Responsibility Cards that cover parts of it, by the titles the repository
 * holds (their steps aren't in the repository and are never quoted): #28 Make my bed, #29 Put my toys away,
 * #30 Put my clothes away. #32 Sweep my floor is a different job (sweeping), not tidying.
 *
 * Writing rules as Ready for Tomorrow (validator): first person and short on the child's side; the action and the
 * definition of done complement each other, never repeat; no Mom/Dad/parents, rewards or guessed pronouns.
 */
import type { ResponsibilityResource } from '../../lib/responsibility-resources/types';

export const roomReset: ResponsibilityResource = {
  id: 'room-reset',
  version: 1,
  title: 'Room Reset',
  summary: 'A child resets their own room at a familiar moment, to a finish they can see.',
  skills: ['floor', 'toys', 'hamper', 'bed-help', 'bed', 'room'],
  transfers: ['remember', 'initiate', 'know-how', 'complete', 'recognize-finished'],
  outcome: 'A room that gets reset without anyone asking, to a standard everyone agrees on.',
  format: 'routine-chart',
  coachingGuide: true,
  readiness: {
    typicalAge: { from: 4 },
    signsReady: [
      'They know where their clothes, toys and books go.',
      'They can pull their covers up without help.',
      'There’s a moment each day when they’re in their room anyway.',
    ],
    prerequisites: ['toys'],
  },
  relatedHabits: [],
  growthItems: ['tidy-room'],
  cues: ['After breakfast', 'After I get dressed', 'Before bed'],

  childTitle: 'Room Reset',
  subtitle: {
    preschool: 'My room, ready again.',
    early: 'My room, ready again.',
    middle: 'My room, reset in five minutes.',
    teen: 'My room, reset.',
  },
  steps: [
    { id: 'hamper', icon: 'clothes-in-hamper', chip: 'Hamper', essential: true,
      text: { preschool: 'Clothes in the hamper.', early: 'Dirty clothes in the hamper.', middle: 'Dirty clothes in the hamper.', teen: 'Clothes away or in the hamper.' } },
    { id: 'things-home', icon: 'toys-in-toy-basket', chip: 'Things home',
      text: { preschool: 'Toys back in their homes.', early: 'Toys and books back in their homes.', middle: 'Everything back where it lives.', teen: 'Everything back where it lives.' } },
    { id: 'bed', icon: 'made-bed', chip: 'Bed',
      text: { preschool: 'Pull up my covers.', early: 'Pull up my covers.', middle: 'Make my bed.', teen: 'Bed made.' } },
    { id: 'floor', icon: 'clear-floor', chip: 'Floor clear', essential: true,
      text: { preschool: 'Nothing on the floor.', early: 'Pick up the floor.', middle: 'Clear the floor.', teen: 'Floor clear.' } },
    { id: 'clean-clothes', icon: 'stack-of-clothes', chip: 'Clean clothes away', defaultOff: true,
      offReason: 'Off until you turn it on: only if clean clothes tend to pile up in the room.',
      text: { early: 'Clean clothes in my drawers.', middle: 'Clean clothes put away.', teen: 'Clean clothes put away.' } },
  ],
  finished: {
    preschool: 'I can walk to my bed without stepping on anything.',
    early: 'I can walk to my bed without stepping on anything.',
    middle: 'Someone could walk in and vacuum right now.',
    teen: 'Ready for someone to walk in. Nobody checks.',
  },
  different: [
    'Running late? Do the hamper and the floor. The rest can wait.',
    'A friend is coming over? Reset before they arrive.',
    'Big project on the floor? Move it to one spot. It can stay there.',
  ],
  placement: 'Inside the child’s room, at their eye level, by the door or the bed.',
  motto: 'A room that’s ready for me.',
  footCaps: 'Notice the moment · Reset my room · Walk right in',
  doorCard: { bands: [], text: '{cue} → my room reset' },

  focus: {
    model: {
      support: 'A grown-up resets it with me while I watch.',
      thisWeek: 'Reset the room side by side, with {name} watching and naming each step. Finish by walking from the door to the bed together: that’s the check.',
    },
    assist: {
      support: 'We reset it together. I do the steps.',
      thisWeek: '{name} does each step; you stay in the room and point to the next picture if they stall. Leave the checking to the walk to the bed.',
    },
    watch: {
      support: 'I start on my own. A grown-up is nearby.',
      thisWeek: 'At the moment, wait. If nothing happens, ask “What does your card say?” Check by walking in, not by inspecting every corner.',
    },
    launch: {
      support: 'This is my job.',
      thisWeek: 'Stop checking. Notice it now and then (“Your room was ready again”). If it slips for a while, go back to letting {name} lead for a week.',
    },
  },

  guide: {
    title: 'Handing over the room reset',
    why: 'A messy room becomes a grown-up’s job the moment someone else notices it first. A short reset at a moment that already happens, to a finish {names} can see, moves the noticing to them.',
    ladder: {
      model: 'Reset the room yourself while they watch, once or twice. Say each step (“Clothes, toys, bed, floor”) and end with the walk to the bed.',
      assist: 'Same moment each day. They do each step; you stay close and hand them what’s missing. If they stall, point to the next picture rather than telling them.',
      watch: 'At the moment, wait. Ask “What does your card say?” instead of reminding. Check by walking in, and let them fix what’s left.',
      launch: 'When it happens without a reminder on ordinary days and busy ones, stop checking. If it slips, step back to letting them lead for a week.',
    },
    notSure: 'Not sure where to start? Do it together for a few days. It shows what “finished” means faster than explaining it.',
    say: ['“What does your card say?”', '“Can you walk to your bed?”', '“Tell me when it’s ready.”'],
    skip: [
      'Fixing the bed after they’ve made it. Their finish is the finish.',
      'Adding a chart, a prize or a consequence. A room they can use is the payoff.',
      'Inspecting every corner once they’re leading. Walk in, or don’t check at all.',
    ],
    setup: ['A hamper they can reach, in their room.', 'Fewer toys out at once: one bin or shelf for each kind.', 'Books on a shelf they can reach.'],
    notWorking: [
      'Too much? Start with the hamper and the floor only.',
      'The moment doesn’t stick? Try right after getting dressed, or before screens.',
      'Things have no home? Give them one first. That’s an environment problem, not a motivation problem.',
    ],
    handOverWhen: 'It’s happened without a reminder for a couple of weeks, including a day that wasn’t ordinary. That’s your call, not the calendar’s.',
    nextMeeting: ['How did the room reset go this week?', 'Did it need a reminder? What got in the way?', 'Is anything in the room missing a home?'],
  },

  meeting: {
    focus: { title: 'A room that’s ready', text: 'Everyone’s room, reset at one moment each day, to a finish we can all see.' },
    whyByPriority: {
      tidying: 'You said keeping the house picked up matters most right now. Rooms are the place to start: each person resets their own.',
      reminding: 'You said reminding everyone is what you’d most like to stop. The card does the reminding here.',
      mornings: 'You said mornings matter most. A reset right after breakfast takes thirty seconds once it’s a habit.',
    },
    talk: ['When are you in your room anyway, every day?', 'What does “ready” look like? Can you walk to your bed?', 'Is there anything without a home?'],
    talkActivity: '{name} has {activityLower} on {days}. On those days, is the morning still a good moment?',
    partChild: '{name}: resets their room {cue}, following the card.',
    partGrownUps: 'Grown-ups: make sure everything has a home, and swap reminders for “What does your card say?”',
    partOthers: '{name} can reset one shelf or bin, if they like.',
    practice: 'Walk into each room together right now and try the finish: can you walk to the bed without stepping on anything? Fix what’s in the way.',
    agree: 'Nothing here is decided until your family says so. If you want to try it, agree on it out loud and add it to your plan in the Family Meeting.',
  },

  supports: {
    habitCard: {
      title: '{name}’s Room Reset',
      action: { preschool: 'Clothes, toys, covers, floor.', early: 'Hamper. Toys home. Covers up. Floor.', middle: 'Hamper. Things home. Bed. Floor.', teen: 'Clothes, things, bed, floor.' },
      icon: 'made-bed',
    },
    checkpoint: { activityQuestion: '{activity} today?', activityAction: 'My {activityLower} things go back too.', stepQuestion: 'Before I leave my room:' },
    placeCues: [
      { icon: 'clothes-in-hamper', text: 'Dirty clothes go here' },
      { icon: 'toys-in-toy-basket', text: 'Toys live here' },
      { icon: 'book-stack', text: 'Books live here' },
      { icon: 'stack-of-clothes', text: 'Clean clothes live here' },
    ],
  },

  intel: {
    problem: 'Their room is a mess again, and I’m the one who notices and asks.',
    responsibilities: ['growth:tidy-room', 'category:cleaning', 'rhythm:b-bed', 'rhythm:t-clothes', 'rhythm:t-toys'],
    gaps: {
      skill: { format: 'responsibility-card', with: 'routine-chart', how: 'Cards #28, #29 and #30 cover making the bed, toys and clothes; a picture Routine Chart keeps the four steps in order.' },
      sequence: { format: 'routine-chart', how: 'Four pictures in order, inside the room.' },
      habit: { format: 'habit-card', how: 'One quarter-sheet card in the room: the moment, the four words, the finish.' },
      finish: { format: 'habit-card', how: 'The finish is a test they can do alone: can I walk to my bed without stepping on anything?' },
      'one-thing': { format: 'small-reminder', how: 'A checkpoint for the one thing that gets skipped, usually the hamper.' },
      environment: { format: 'small-reminder', how: 'Give things a home first, then label where they live.' },
      coordination: { format: 'family-rhythm', how: 'A shared playroom or siblings’ room: one moment on the Family Rhythm.' },
    },
    prerequisites: ['Knows where clothes, toys and books go.', 'Can reach the hamper and the shelves.'],
    development: [
      'Younger children: four pictures and a grown-up in the room at first; “covers up” is a made bed.',
      'Older children: “everything back where it lives” replaces the list; they decide the moment.',
      'Teens: their room, their standard, agreed once; nobody inspects.',
      'An 8-year-old can be anywhere on this: age suggests wording, never the support.',
      'A room with no homes for things is a setup problem first.',
    ],
    triggers: ['After breakfast', 'After I get dressed', 'Before bed'],
    environment: ['A hamper they can reach, in their room.', 'One bin or shelf per kind of thing.', 'Fewer things out at once.'],
    placement: {
      'routine-chart': 'Inside the room at the child’s eye level, by the door.',
      'habit-card': 'Inside the room, by the door or the bed.',
      'small-reminder': 'On the hamper, the bin or the shelf it’s about.',
    },
    evidence: {
      working: ['The room is reset at the moment without anyone asking.', 'They check by walking to the bed.', 'Things go back to the same homes.'],
      adjust: ['A grown-up still starts it most days.', 'It’s “done” but the floor isn’t clear.', 'The same thing is skipped every day.', 'Things keep ending up with no home.'],
    },
    reduce: ['Two good weeks: the Routine Chart can become a Habit Card.', 'The finish is automatic: the card can be the only reminder.'],
    retire: ['Handed over and nobody looks at the card any more.', 'A checkpoint whose item hasn’t been skipped for several weeks.', 'Cues on shelves can stay as long as the shelves do.'],
    compatible: ['card:28', 'card:29', 'card:30', 'month:10', 'rhythm:t-clothes', 'rhythm:t-toys', 'rhythm:b-bed'],
    conflicts: ['month:10 Daily Reset covers shared spaces: the bedroom version is this card, not a second reset sheet.', 'rhythm:t-clothes and rhythm:t-toys on the Family Rhythm: if they’re already rows, reword those rows instead of adding this.'],
    question: {
      text: 'Is {name} forgetting to tidy the room, or still learning what a tidy room looks like?',
      answers: [{ label: 'Forgetting to start', gap: 'habit' }, { label: 'Still learning what tidy looks like', gap: 'finish' }, { label: 'Still learning how', gap: 'skill' }],
    },
  },

  eligibility: {
    suggestWhen: ['engine-step', 'wished-for', 'agreed-skill', 'needs-support'],
    suppressWhen: ['launched', 'dismissed', 'paused', 'already-owned'],
  },
};
