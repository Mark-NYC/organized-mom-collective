/**
 * A resource from a family's own words, for the free Family Habit Builder (blueprint §35): when a problem has no
 * authored resource, the family's action, finish and cue become a definition the shared preparer, support selection
 * and formats already understand. The coaching here is written once for any habit (never the skill library's template
 * sentences) and is deliberately general; an authored resource is always preferred when one exists.
 */
import type { IconId, ResponsibilityResource } from './types';

export interface GenericInput {
  id: string;
  /** "Putting things away" */
  title: string;
  /** "Put my things back where they belong." First person, short. */
  action: string;
  /** "Nothing of mine is left on the floor or the table." Observable. */
  done: string;
  /** "When we get home" */
  cue: string;
  icon?: IconId;
}

const firstPerson = (t: string) => t.trim().replace(/[.!]*$/, '.').replace(/^./, (c) => c.toUpperCase());

export function genericResource(g: GenericInput): ResponsibilityResource {
  const action = firstPerson(g.action);
  const done = firstPerson(g.done);
  const icon: IconId = g.icon ?? 'evening-reset';
  const bands = { preschool: action, early: action, middle: action, teen: action };
  return {
    id: g.id,
    version: 1,
    title: g.title,
    summary: `${g.title}, at a familiar moment, to a finish the child can see.`,
    skills: [],
    transfers: ['remember', 'initiate', 'complete', 'recognize-finished'],
    outcome: done,
    format: 'habit-card',
    coachingGuide: true,
    readiness: { typicalAge: { from: 3 }, signsReady: ['They can do it with a little help.'], prerequisites: [] },
    relatedHabits: [],
    growthItems: [],
    cues: [g.cue],
    childTitle: g.title,
    subtitle: { preschool: 'My job, at the same moment.', early: 'My job, at the same moment.', middle: 'My job, at the same moment.', teen: 'My job.' },
    steps: [
      { id: 'action', icon, chip: 'Done', essential: true, text: bands },
    ],
    finished: { preschool: done, early: done, middle: done, teen: done },
    different: ['A busy day? Do the smallest part. It still counts.'],
    placement: 'Where it happens, at the child’s eye level.',
    motto: 'Same moment. My part.',
    footCaps: 'Notice the moment · Do my part · Check it',
    doorCard: { bands: [], text: '{cue} → my job' },
    focus: {
      model: { support: 'A grown-up does it with me while I watch.', thisWeek: 'Do it together at the same moment each day, with {name} watching and naming each step. End by looking at the finish together.' },
      assist: { support: 'We do it together. I do the steps.', thisWeek: '{name} does the steps; you stay close and help only with what’s missing. Point to the card instead of saying it.' },
      watch: { support: 'I start on my own. A grown-up is nearby.', thisWeek: 'At the moment, wait. If nothing happens, ask “What does your card say?” Look at the finish, not every step.' },
      launch: { support: 'This is my job.', thisWeek: 'Stop checking. Notice it now and then. If it slips for a while, go back to letting {name} lead for a week.' },
    },
    guide: {
      title: `Handing over: ${g.title.toLowerCase()}`,
      why: 'A job becomes a grown-up’s the moment a grown-up is the one who notices it. A familiar moment and a finish {names} can see move the noticing to them.',
      ladder: {
        model: 'Do it yourself while they watch, once or twice, saying each step out loud. End at the finish: that’s what done means.',
        assist: 'Same moment each day. They do it; you stay close and hand over only what’s missing.',
        watch: 'At the moment, wait. Ask “What does your card say?” instead of reminding. Check the finish, not every step.',
        launch: 'When it happens without a reminder on ordinary days and busy ones, stop checking. If it slips, step back for a week.',
      },
      notSure: 'Not sure where to start? Do it together for a few days. It shows what “finished” means faster than explaining it.',
      say: ['“What does your card say?”', '“Is it finished?”', '“Tell me when it’s done.”'],
      skip: ['Doing it for them “just this once”: do it together instead.', 'Adding a chart, a prize or a consequence. The finished job is the payoff.', 'Checking every time once they’re leading.'],
      setup: ['Make the things it needs easy to reach.', 'Put the card where it happens.'],
      notWorking: ['Too much? Make it smaller: one part only.', 'The moment doesn’t stick? Try a moment that happens every day without fail.', 'Something has no place? Give it one first.'],
      handOverWhen: 'It’s happened without a reminder for a couple of weeks, including a day that wasn’t ordinary. Your call, not the calendar’s.',
      nextMeeting: ['How did it go this week?', 'Did it need a reminder? What got in the way?', 'Keep it, change it, or let the card go?'],
    },
    meeting: {
      focus: { title: g.title, text: `This week we’re trying one small thing: ${action.charAt(0).toLowerCase()}${action.slice(1)}` },
      whyByPriority: {},
      talk: ['When does this happen now, and who notices first?', 'What does finished look like?', 'What moment could it follow, every day?'],
      talkActivity: '{name} has {activityLower} on {days}. Does the moment still work on those days?',
      partChild: '{name}: {cue}, does their part with the card.',
      partGrownUps: 'Grown-ups: make it easy to do, and swap reminders for “What does your card say?”',
      partOthers: '{name} can help, if they like.',
      practice: 'Do it once together right now, to the finish.',
      agree: 'Nothing here is decided until your family says so.',
    },
    supports: {
      habitCard: { title: g.title, action: bands, icon },
      checkpoint: { activityQuestion: '{activity} today?', activityAction: 'My {activityLower} things too.', stepQuestion: `${g.cue}:` },
      placeCues: [{ icon, text: 'It lives here' }],
    },
    intel: {
      problem: g.title,
      responsibilities: [],
      gaps: {
        skill: { format: null, how: 'Show it, then do it together a few times.' },
        sequence: { format: 'routine-chart', how: 'The steps in order, with pictures.' },
        habit: { format: 'habit-card', how: 'One card where it happens: the moment, the job, the finish.' },
        finish: { format: 'habit-card', how: 'The card’s “Done when” is the check.' },
        'one-thing': { format: 'small-reminder', how: 'A small reminder for the one part that gets missed.' },
        environment: { format: 'small-reminder', how: 'Give it a place first, then mark where it lives.' },
        coordination: { format: 'family-rhythm', how: 'One shared moment where everyone has a part.' },
      },
      prerequisites: [],
      development: ['Age suggests the wording, never the support.'],
      triggers: [g.cue],
      environment: ['Make the things it needs easy to reach.'],
      placement: { 'habit-card': 'Where it happens.', 'small-reminder': 'On the thing it’s about.', 'routine-chart': 'Where it happens, at eye level.' },
      evidence: { working: ['It happens at the moment without a reminder.', 'It’s finished when it’s “done”.'], adjust: ['A grown-up still starts it most days.', 'The same part is skipped again and again.'] },
      reduce: ['Two good weeks: fewer words on the card, or no card.'],
      retire: ['Nobody looks at the card any more, and it still happens.'],
      compatible: [],
      conflicts: [],
      question: { text: 'Is {name} forgetting to start, or still learning how?', answers: [{ label: 'Forgetting to start', gap: 'habit' }, { label: 'Still learning how', gap: 'skill' }, { label: 'Doesn’t quite finish', gap: 'finish' }] },
    },
    eligibility: { suggestWhen: [], suppressWhen: [] },
  };
}
