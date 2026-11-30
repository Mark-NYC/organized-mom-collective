/**
 * The printable formats every responsibility resource draws with (styles: src/styles/responsibility-print.css).
 * One renderer per format, reading only a PreparedResource, so any page that hosts a resource (a monthly Club page,
 * the on-demand page, a recommendation's preview, the fulfillment print view) draws the same sheets.
 *
 *   childSheet    VisualRoutine front, one per child: when do I start · what do I do · how do I know I'm finished
 *   guideSheet    the parent coaching guide (October's front-and-back approach), one per plan
 *   meetingSheet  the companion ten-minute Family Meeting, four parts
 *
 * Every sheet is a fixed 816 x 1056 element marked data-plan-sheet (the Club print contract,
 * docs/club/PLAN_ARCHITECTURE.md → Markers). `editable` adds screen-only hooks (data-edit) that never print.
 */
import { el } from '../club/plan/dom';
import { CLOCK_ICON } from '../club/personalize/marks';
import { FOCUS_LABEL } from './types';
import { marchIconArt } from '../../data/club/march-chore-icons';
import type { MomentView } from '../club/engines/family-rhythm';
import type { TeamResource } from '../../data/responsibility-resources/kitchen-team';
import { doneOf } from './team';
import { printedSteps, type PreparedChild, type PreparedGuide, type PreparedMeeting, type PreparedResource } from './prepare';

export interface RenderOptions { editable?: boolean }

const kicker = (plan: PreparedResource) => `Family Meeting Club · ${plan.resource.title}`;

/** A piece of printed text that opens an editor on screen. */
function editable<T extends HTMLElement>(node: T, key: string, label: string, opts: RenderOptions): T {
  if (!opts.editable) return node;
  node.classList.add('rr-editable');
  node.dataset.edit = key;
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', `Change ${label}`);
  return node;
}

function memberVars(node: HTMLElement, c: PreparedChild) {
  node.style.setProperty('--rr-member', c.color.hex);
  node.style.setProperty('--rr-member-ink', c.color.ink);
}

export function childSheet(plan: PreparedResource, c: PreparedChild, opts: RenderOptions = {}): HTMLElement {
  const r = plan.resource;
  const steps = printedSteps(c);
  const sheet = el('article', { class: 'rr-sheet', 'data-format': 'routine', 'data-band': c.band, 'data-plan-sheet': 'front', 'data-member': c.memberId, 'aria-label': `${r.childTitle} for ${c.name}` });
  memberVars(sheet, c);
  if (c.band === 'early') sheet.style.setProperty('--rr-cols', steps.length === 2 || steps.length === 4 ? '2' : '3');

  sheet.append(
    el('header', { class: 'rr-top' }, el('span', { class: 'rr-kicker' }, kicker(plan)), el('span', { class: 'rr-for' }, c.name)),
    el('div', { class: 'rr-head' }, el('h1', { class: 'rr-title' }, r.childTitle), el('p', { class: 'rr-sub' }, r.subtitle[c.band])),
  );

  const cue = editable(el('p', { class: 'rr-cue' }, el('img', { src: CLOCK_ICON, alt: '' }), el('span', {}, c.cue)), 'cue', 'when to start', opts);
  const when = el('section', { class: 'rr-when', 'aria-label': 'When do I start?' }, el('span', { class: 'rr-label' }, 'When do I start?'), cue);
  if (c.support) when.append(el('p', { class: 'rr-support' }, c.support));
  sheet.append(when);

  sheet.append(el('h2', { class: 'rr-steps-head' }, steps.length === 1 ? 'One thing to do.' : c.band === 'early' ? `${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][steps.length]} little jobs. Then I’m ready.` : 'What do I do?'));
  sheet.append(el('ol', { class: 'rr-steps' }, ...steps.map((s, i) => {
    const text = editable(el('span', { class: 'rr-step-text' }, s.text), `step:${s.id}`, `step ${i + 1}`, opts);
    if (s.when) text.append(el('span', { class: 'rr-step-when' }, s.when));
    return el('li', { class: 'rr-step' },
      el('span', { class: 'rr-step-n', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
      el('span', { class: 'rr-step-icon' }, el('img', { src: s.icon, alt: '' })),
      text);
  })));

  const done = el('section', { class: 'rr-done', 'aria-label': 'How do I know I’m finished?' },
    el('h2', { class: 'rr-done-title' }, 'How do I know I’m finished?'),
    editable(el('p', { class: 'rr-done-text' }, c.finished), 'finished', 'the finish line', opts),
    el('ul', { class: 'rr-chips', 'aria-hidden': 'true' }, ...steps.map((s) => el('li', {}, `✓ ${s.chip}`))));
  sheet.append(done);

  if (c.different) {
    sheet.append(el('section', { class: 'rr-different' }, el('span', { class: 'rr-label' }, 'If tomorrow is different'), editable(el('p', {}, c.different), 'different', 'the different-night line', opts)));
  }
  if (c.doorCard) {
    sheet.append(el('div', { class: 'rr-cut' }, editable(el('div', { class: 'rr-card' },
      el('img', { src: '/images/club/responsibility-icons/backpack.png', alt: '' }),
      el('div', {}, el('span', { class: 'rr-label' }, `${c.name}’s reminder · cut out for the door`), el('strong', {}, c.doorCard)),
      el('span', { class: 'rr-for', 'aria-hidden': 'true' })), 'door', 'the door card', opts)));
  }
  sheet.append(el('footer', { class: 'rr-foot' }, el('p', { class: 'rr-motto' }, r.motto), el('p', { class: 'rr-foot-caps' }, r.footCaps)));
  return sheet;
}

export function guideSheet(plan: PreparedResource, g: PreparedGuide): HTMLElement {
  const sheet = el('article', { class: 'rr-sheet', 'data-format': 'coaching', 'data-plan-sheet': 'back', 'aria-label': `${g.title}: guide for grown-ups` });
  const list = (items: readonly string[], cls = '') => el('ul', { class: cls }, ...items.map((t) => el('li', {}, t)));
  sheet.append(
    el('header', { class: 'rr-guide-head' },
      el('div', {}, el('span', { class: 'rr-kicker' }, `${kicker(plan)} · For grown-ups`), el('h1', { class: 'rr-guide-title' }, g.title)),
      el('span', { class: 'rr-kicker' }, `For ${g.names}`)),
    el('p', { class: 'rr-why' }, g.why),
  );
  if (g.thisWeek.length) {
    sheet.append(el('section', { class: 'rr-this-week', 'aria-label': 'This week' }, ...g.thisWeek.map((t) => {
      const box = el('div', { class: 'rr-child-week' },
        el('div', {}, el('span', { class: 'rr-label' }, 'This week'), el('strong', {}, `${t.name}: ${t.label}`)),
        el('p', {}, t.text));
      box.style.borderLeft = `4px solid ${t.color.hex}`;
      return box;
    })));
  }
  sheet.append(el('section', {}, el('h2', { class: 'rr-h' }, 'Four steps to handing it over'),
    el('ol', { class: 'rr-ladder' }, ...g.ladder.map((l, i) => {
      const who = el('div', { class: 'rr-rung-who' }, ...l.who.map((w) => {
        const tag = el('span', { class: 'mc-owner' }, el('span', { class: 'mc-dot', 'aria-hidden': 'true' }), el('span', { class: 'mc-name' }, w.name));
        tag.style.setProperty('--mc', w.color.hex);
        tag.style.setProperty('--mc-ink', w.color.ink);
        return tag;
      }));
      const rung = el('li', { class: 'rr-rung' }, el('span', { class: 'rr-rung-n' }, String(i + 1).padStart(2, '0')), el('h3', {}, l.label), who, el('p', {}, l.text));
      if (l.who.length) rung.dataset.here = '';
      return rung;
    }))));
  if (g.notSure) sheet.append(el('p', { class: 'rr-why' }, el('em', {}, g.notSure)));
  sheet.append(
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-panel rr-say' }, el('h2', { class: 'rr-h' }, 'Say this instead of reminding'), list(g.say)),
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'Try not to'), list(g.skip))),
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'Set it up once'), list(g.setup)),
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'When it isn’t working'), list(g.notWorking))),
  );
  if (g.safety) sheet.append(el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'Safety'), el('p', {}, g.safety)));
  sheet.append(
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-next' }, el('span', { class: 'rr-label' }, 'When to hand it over'), el('p', {}, g.handOverWhen)),
      el('section', { class: 'rr-next' }, el('span', { class: 'rr-label' }, 'At your next Family Meeting'), list(g.nextMeeting, 'rr-next-list'))),
    el('footer', { class: 'rr-foot' }, el('p', { class: 'rr-foot-caps' }, 'Show it · Do it together · Let them lead · Hand it over')),
  );
  return sheet;
}

export function meetingSheet(plan: PreparedResource, m: PreparedMeeting): HTMLElement {
  const sheet = el('article', { class: 'rr-sheet', 'data-format': 'meeting', 'data-meeting-sheet': '', 'aria-label': `Family Meeting: ${m.focus.title}` });
  const part = (n: number, title: string, min: number, ...body: (Node | string)[]) =>
    el('li', { class: 'rr-part' }, el('div', {}, el('span', { class: 'rr-part-n' }, String(n).padStart(2, '0')), el('span', { class: 'rr-part-title' }, title), el('span', { class: 'rr-part-min' }, `${min} minutes`)), el('div', {}, ...body));
  const parts = el('ul', {}, ...m.parts.map((p) => {
    const named = p.name && p.text.startsWith(p.name);
    const li = el('li', {}, ...(named ? [el('strong', {}, p.name!), p.text.slice(p.name!.length)] : [p.text]));
    if (p.color) li.style.setProperty('--dot', p.color.hex);
    return li;
  }));
  sheet.append(
    el('header', { class: 'rr-guide-head' },
      el('div', {}, el('span', { class: 'rr-kicker' }, 'Our Family Meeting · ten minutes'), el('h1', { class: 'rr-guide-title' }, m.focus.title)),
      el('span', { class: 'rr-kicker' }, plan.resource.title)),
    el('ol', { class: 'rr-parts' },
      part(1, 'Our Focus', 2, el('p', {}, m.focus.text), ...(m.focus.why ? [el('p', { class: 'rr-q' }, m.focus.why)] : [])),
      part(2, 'Let’s Talk', 3, el('ul', {}, ...m.talk.map((t) => el('li', { class: 'rr-q' }, t)))),
      part(3, 'Everyone’s Part', 3, parts),
      part(4, 'Let’s Practice', 2, el('p', {}, m.practice))),
    el('p', { class: 'rr-agree' }, m.agree),
    el('footer', { class: 'rr-foot' }, el('p', { class: 'rr-foot-caps' }, `Our Focus · Let’s Talk · Everyone’s Part · Let’s Practice`)),
  );
  return sheet;
}

/**
 * Step a sheet's density up until its content fits one Letter page (March's approach: tighten, never clip). Returns
 * false if even the tightest step overflows, so the editor can say which words are too long. Call once the sheet is
 * in the document and its fonts are loaded.
 */
export function fitSheet(sheet: HTMLElement): boolean {
  const fits = () => {
    const was = sheet.style.height;
    sheet.style.height = 'auto';
    const h = sheet.scrollHeight;
    sheet.style.height = was;
    return h <= 1056;
  };
  for (const d of ['0', '1', '2', '3', '4']) {
    sheet.dataset.density = d;
    if (fits()) { sheet.classList.remove('rr-flag'); return true; }
  }
  sheet.classList.add('rr-flag');
  return false;
}

// ------------------------------------------------------------------ the smaller supports (blueprint §16)

/** US Letter cut into equal cells: quarter (2 × 2, 4.25 × 5.5 in) or eighth (2 × 4, 4.25 × 2.75 in). One cut each way. */
export type CardSize = 'half' | 'quarter' | 'eighth';
const CELL: Record<CardSize, { cols: number; rows: number; w: number; h: number }> = {
  half: { cols: 1, rows: 2, w: 816, h: 528 },
  quarter: { cols: 2, rows: 2, w: 408, h: 528 },
  eighth: { cols: 2, rows: 4, w: 408, h: 264 },
};

const iconOf = (name: string) => `/images/club/responsibility-icons/${name}.png`;
const shortWords = (cue: string) => cue.charAt(0).toUpperCase() + cue.slice(1);

/** Quarter sheet: one cue, one action and its definition of done, for one child (September's card language). */
export function habitCard(plan: PreparedResource, c: PreparedChild, opts: RenderOptions & { emphasis?: 'done' } = {}): HTMLElement {
  const h = plan.resource.supports.habitCard;
  const action = h.action[c.band] ?? h.action.early ?? '';
  const card = el('div', { class: 'rr-qcard', 'data-member': c.memberId, 'data-emphasis': opts.emphasis ?? '' });
  memberVars(card, c);
  card.append(
    el('div', { class: 'rr-qtop' }, el('span', { class: 'rr-kicker' }, 'My habit'), el('span', { class: 'rr-for' }, c.name)),
    el('div', { class: 'rr-qicon' }, el('img', { src: iconOf(h.icon), alt: '' })),
    el('p', { class: 'rr-qtitle' }, fillName(h.title, c.name)),
    el('span', { class: 'rr-label' }, 'After this'),
    editable(el('p', { class: 'rr-qcue' }, el('img', { src: CLOCK_ICON, alt: '' }), shortWords(c.cue)), 'cue', 'when to start', opts),
    el('span', { class: 'rr-label' }, 'I do this'),
    el('p', { class: 'rr-qaction' }, action),
    el('div', { class: 'rr-qdone' }, el('span', { class: 'rr-label' }, 'Done when'), editable(el('p', {}, c.finished), 'finished', 'the finish line', opts)),
  );
  return card;
}

/** Eighth sheet: the one thing that gets forgotten, at the moment it's needed. */
export function checkpointCard(plan: PreparedResource, c: PreparedChild, stepId?: string): HTMLElement {
  const cp = plan.resource.supports.checkpoint;
  const steps = printedSteps(c);
  const step = steps.find((s) => s.id === stepId) ?? steps.find((s) => s.id.startsWith('activity')) ?? steps[0];
  const activity = step?.id.startsWith('activity') ? step.chip.replace(/ things$/, '') : null;
  const question = activity ? cp.activityQuestion.replace('{activity}', activity) : cp.stepQuestion;
  const action = activity ? cp.activityAction.replace('{activityLower}', activity.toLowerCase()) : step?.text ?? '';
  const card = el('div', { class: 'rr-ecard', 'data-member': c.memberId });
  memberVars(card, c);
  card.append(
    el('div', { class: 'rr-eicon' }, el('img', { src: step?.icon ?? iconOf('backpack'), alt: '' })),
    el('div', { class: 'rr-ebody' },
      el('p', { class: 'rr-equestion' }, question),
      el('p', { class: 'rr-eaction' }, action),
      el('p', { class: 'rr-emeta' }, el('span', { class: 'rr-for' }, c.name), step?.when ? el('span', {}, step.when) : '')),
  );
  return card;
}

/** Eighth sheet: a small cue placed where the action happens ("Sofia's bag lives here"). */
export function placeCue(plan: PreparedResource, c: PreparedChild, index: number): HTMLElement {
  const cue = plan.resource.supports.placeCues[index];
  const card = el('div', { class: 'rr-ecard rr-place', 'data-member': c.memberId });
  memberVars(card, c);
  card.append(el('div', { class: 'rr-eicon' }, el('img', { src: iconOf(cue.icon), alt: '' })), el('div', { class: 'rr-ebody' }, el('p', { class: 'rr-eplace' }, fillName(cue.text, c.name)), el('p', { class: 'rr-emeta' }, el('span', { class: 'rr-for' }, c.name))));
  return card;
}

/** Several small cards on one Letter sheet, with cut lines; empty cells stay blank paper. */
export function cardSheet(cards: HTMLElement[], size: CardSize, label: string): HTMLElement {
  const g = CELL[size];
  const sheet = el('article', { class: 'rr-sheet rr-cards', 'data-format': 'cards', 'data-size': size, 'data-plan-sheet': 'sheet', 'aria-label': label });
  const cells = Array.from({ length: g.cols * g.rows }, (_, i) => el('div', { class: 'rr-cell' }, ...(cards[i] ? [cards[i]] : [])));
  sheet.append(...cells);
  return sheet;
}

const fillName = (text: string, name: string) => text.replace(/\{name\}/g, name);

/**
 * Family Rhythm, one moment, half sheet (8.5 × 5.5 in): the team view of the family's own rhythm (./team.ts). Everyone's
 * part in their color, the shared cue, what done looks like for each part, and the moment's finish line. It's a view:
 * reprinting after the rhythm changes replaces it.
 */
export function teamSheet(team: TeamResource, moment: MomentView, familyName: string): HTMLElement {
  const card = el('div', { class: 'rr-team', 'data-moment': moment.id });
  const rows = moment.rows.map((r) => {
    const art = r.icon ? marchIconArt(r.icon) : null;
    const who = el('span', { class: 'rr-team-who' }, ...r.owners.map((o) => { const t = el('span', { class: 'mc-owner' }, el('span', { class: 'mc-dot', 'aria-hidden': 'true' }), el('span', { class: 'mc-name' }, o.name)); t.style.setProperty('--mc', o.color.hex); t.style.setProperty('--mc-ink', o.color.ink); return t; }));
    if (r.mode === 'each') who.append(el('span', { class: 'rr-team-mode' }, 'each their own'));
    if (r.mode === 'together') who.append(el('span', { class: 'rr-team-mode' }, 'together'));
    const bar = el('span', { class: 'rr-team-bar', 'aria-hidden': 'true' });
    bar.style.background = r.owners.length === 1 ? r.owners[0].color.hex : `linear-gradient(${r.owners.map((o, i) => `${o.color.hex} ${(i * 100) / r.owners.length}% ${((i + 1) * 100) / r.owners.length}%`).join(',')})`;
    return el('li', { class: 'rr-team-row' }, bar, who,
      el('span', { class: 'rr-team-icon' }, ...(art ? [el('img', { src: art.src, alt: '' })] : [])),
      el('span', { class: 'rr-team-job' }, el('strong', {}, r.title), el('em', {}, `Done when ${doneOf(r.job, r.title)}.`)));
  });
  card.append(
    el('div', { class: 'rr-qtop' }, el('span', { class: 'rr-kicker' }, `${team.sheet.kicker} · ${familyName}`), el('span', { class: 'rr-kicker' }, 'Our Family Rhythm')),
    el('div', { class: 'rr-team-head' }, el('h2', { class: 'rr-team-title' }, moment.title), habitCueMark(moment.cue)),
    el('ol', { class: 'rr-team-rows' }, ...rows),
    el('p', { class: 'rr-team-finish' }, el('span', { class: 'rr-label' }, team.sheet.finishLabel), ` ${moment.finish.replace(/\.$/, '')}.`),
  );
  return card;
}

/** November's whole jobs, as a half-sheet view of the family's agreements: one column per person, adults included. */
export function wholeJobsSheet(jobs: readonly { ownerId: string | null; title: string; doneMeans: string }[], people: readonly { id: string; name: string; color: { hex: string; ink: string } }[], familyName: string): HTMLElement {
  const card = el('div', { class: 'rr-team rr-whole' });
  const cols = people.map((p) => ({ p, mine: jobs.filter((j) => j.ownerId === p.id) })).filter((c) => c.mine.length).map(({ p, mine }) => {
    const owner = el('span', { class: 'mc-owner' }, el('span', { class: 'mc-dot', 'aria-hidden': 'true' }), el('span', { class: 'mc-name' }, p.name));
    owner.style.setProperty('--mc', p.color.hex); owner.style.setProperty('--mc-ink', p.color.ink);
    const col = el('section', { class: 'rr-whole-col' }, owner, el('ul', {}, ...mine.map((j) => el('li', {}, el('strong', {}, j.title), el('em', {}, j.doneMeans)))));
    col.style.setProperty('--mc', p.color.hex);
    return col;
  });
  card.append(
    el('div', { class: 'rr-qtop' }, el('span', { class: 'rr-kicker' }, `Our whole jobs · ${familyName}`), el('span', { class: 'rr-kicker' }, 'Noticed, done, finished')),
    el('div', { class: 'rr-team-head' }, el('h2', { class: 'rr-team-title' }, 'Who owns what'), el('span', { class: 'rr-kicker' }, 'Nobody else has to check')),
    el('div', { class: 'rr-whole-cols' }, ...cols),
  );
  return card;
}

export interface BuilderPlan {
  problem: string; gap: string; support: string; promise: string | null; why: string; placement: string | null;
  cue: string; action: string; done: string; ladder: { label: string; text: string }[]; say: readonly string[];
  review: string; working: readonly string[]; adjust: readonly string[]; retire: readonly string[]; name: string;
}

/** Family Habit Builder, full sheet: the plan a family can keep and review without the app (format 6). */
export function builderSheet(b: BuilderPlan): HTMLElement {
  const sheet = el('article', { class: 'rr-sheet', 'data-format': 'coaching', 'data-plan-sheet': 'sheet', 'aria-label': 'Our habit plan' });
  const list = (items: readonly string[]) => el('ul', {}, ...items.map((t) => el('li', {}, t)));
  sheet.append(
    el('header', { class: 'rr-guide-head' },
      el('div', {}, el('span', { class: 'rr-kicker' }, 'Family Habit Builder · Organized Mom Collective'), el('h1', { class: 'rr-guide-title' }, 'Our habit plan')),
      el('span', { class: 'rr-kicker' }, b.name ? `For ${b.name}` : '')),
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'What keeps happening'), el('p', {}, b.problem)),
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'What gets in the way'), el('p', {}, b.gap))),
    el('section', { class: 'rr-child-week rr-builder-step' },
      el('div', {}, el('span', { class: 'rr-label' }, 'Our next step'), el('strong', {}, b.support)),
      el('p', {}, ...(b.promise ? [el('em', {}, `“${b.promise}” `)] : []), b.why, ...(b.placement ? [el('br'), `Place it: ${b.placement}`] : []))),
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'When'), el('p', { class: 'rr-builder-big' }, b.cue), el('h2', { class: 'rr-h' }, 'What'), el('p', {}, b.action)),
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, 'Done when'), el('p', { class: 'rr-builder-big' }, b.done))),
    el('section', {}, el('h2', { class: 'rr-h' }, 'Teach it, then step back'),
      el('ol', { class: 'rr-ladder' }, ...b.ladder.map((l, i) => el('li', { class: 'rr-rung' }, el('span', { class: 'rr-rung-n' }, String(i + 1).padStart(2, '0')), el('h3', {}, l.label), el('p', {}, l.text))))),
    el('div', { class: 'rr-cols' },
      el('section', { class: 'rr-panel rr-say' }, el('h2', { class: 'rr-h' }, 'Say this instead of reminding'), list(b.say)),
      el('section', { class: 'rr-panel' }, el('h2', { class: 'rr-h' }, `Review: ${b.review}`), el('p', {}, 'Working if:'), list(b.working.slice(0, 2)), el('p', {}, 'Adjust if:'), list(b.adjust.slice(0, 2)))),
    el('section', { class: 'rr-next' }, el('span', { class: 'rr-label' }, 'Keep, change or let it go'), el('p', {}, `Keep what works. Make it smaller or move the moment if it doesn’t. ${b.retire[0] ?? ''} A reminder that still helps can stay.`)),
    el('footer', { class: 'rr-foot' }, el('p', { class: 'rr-foot-caps' }, 'Notice it · Choose the smallest help · Teach it · Review it')),
  );
  return sheet;
}

/** The shared WHEN mark (club-marks.css) with its approved clock. */
function habitCueMark(text: string) {
  const cue = el('span', { class: 'hc-cue' }, el('img', { class: 'hc-cue-icon', src: CLOCK_ICON, alt: '', width: 12, height: 12 }), el('span', { class: 'hc-cue-label' }, 'When'), el('span', { class: 'hc-cue-text' }, text));
  cue.setAttribute('aria-label', `When: ${text}`);
  return cue;
}

export { FOCUS_LABEL };
