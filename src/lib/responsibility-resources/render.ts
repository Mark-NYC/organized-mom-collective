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

export { FOCUS_LABEL };
