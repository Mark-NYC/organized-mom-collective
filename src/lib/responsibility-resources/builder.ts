/**
 * The free, public Family Habit Builder (/family-habit-builder; blueprint §35). Eight steps, no account, no app:
 * the problem → what gets in the way → the next step → a natural cue → what finished looks like → the smallest
 * physical support → how to teach it → when to review it. It runs the Club's own resource definitions, preparer,
 * support selection and printable formats; the only difference from the Club is that the family types what the Club
 * would already know. Saved in this browser only (localStorage, guarded).
 */
import { el } from '../club/plan/dom';
import type { Household } from '../club/profile';
import { habitAreas, habitMoments } from '../../data/family-habits';
import { roomReset } from '../../data/responsibility-resources/room-reset';
import { readyForTomorrow } from '../../data/responsibility-resources/ready-for-tomorrow';
import { kitchenTeam } from '../../data/responsibility-resources/kitchen-team';
import { genericResource } from './generic';
import { freshState, prepareResource, printedSteps, type PreparedResource, type ResourceState } from './prepare';
import { chooseSupport, NEEDS, SUPPORT_LABEL, promiseOf, type Need, type SupportKind } from './support';
import { FOCUS_LABEL, FORMATS, type IconId, type ResponsibilityResource } from './types';
import { builderSheet, cardSheet, checkpointCard, childSheet, fitSheet, habitCard, placeCue } from './render';
import { cardIllustration } from './cards';
/**
 * Paths not in src/routes.ts on purpose: adding a key there changes the inlined routes object in the production
 * support-request dashboard function (supabase/dashboard/, tests/shop.test.ts). Move these into routes.ts with the
 * next approved functions rebuild (blueprint §38).
 */
const FAMILY_CHORE_CHART = '/family-chore-chart';

const KEY = 'omc:habit-builder:v2';
type ProblemId = string;
interface Custom { title: string; action: string; done: string; cue: string }
interface S {
  problem: ProblemId | null;
  name: string;
  age: number | null;
  need: Need | 'unsure' | null;
  step: string | null;
  support: SupportKind | null;
  cue: string | null;
  done: string | null;
  custom: Custom;
  review: 'meeting' | '1w' | '2w';
}
const fresh = (): S => ({ problem: null, name: '', age: 8, need: null, step: null, support: null, cue: null, done: null, custom: { title: '', action: '', done: '', cue: 'After dinner' }, review: 'meeting' });
const store = {
  get: (): S | null => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return x && typeof x === 'object' ? { ...fresh(), ...x } : null; } catch { return null; } },
  set: (s: S) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: fine */ } },
};

const AREA_ICON: Record<string, IconId> = { 'out-the-door': 'shoes-and-coat-away', 'put-away': 'toys-in-toy-basket', bedtime: 'evening-reset' };
/** Problems: the authored resources first, then the existing Habit Builder's areas they don't already cover. */
function problems(s: S): { id: ProblemId; label: string; note?: string; resource: () => ResponsibilityResource | null }[] {
  const areas = habitAreas.filter((a) => ['out-the-door', 'put-away', 'bedtime'].includes(a.id));
  return [
    { id: 'room-reset', label: 'Their room is a mess again', resource: () => roomReset },
    { id: 'ready-for-tomorrow', label: 'School mornings start with a hunt', resource: () => readyForTomorrow },
    { id: 'kitchen-team', label: 'After dinner, one person does everything', note: 'A shared job: this leads to your family’s rhythm.', resource: () => null },
    ...areas.map((a) => ({
      id: `area:${a.id}`, label: a.label,
      resource: () => genericResource({ id: `area-${a.id}`, title: a.label, action: firstPerson(a.action), done: a.doneMeans, cue: habitMoments.find((m) => m.id === a.when)?.label ?? 'After dinner', icon: AREA_ICON[a.id] }),
    })),
    { id: 'custom', label: 'Something else', resource: () => (s.custom.title && s.custom.action && s.custom.done ? genericResource({ id: 'custom', title: s.custom.title, action: s.custom.action, done: s.custom.done, cue: s.custom.cue || 'After dinner' }) : null) },
  ];
}
const firstPerson = (plural: string) => plural.replace(/\btheir own\b/g, 'my').replace(/\btheir\b/g, 'my').replace(/^./, (c) => c.toUpperCase());

export function mountBuilder(root: HTMLElement) {
  let s: S = store.get() ?? fresh();
  const save = () => store.set(s);
  const set = (f: (x: S) => void) => { f(s); save(); draw(); };
  const now = new Date();
  const month = now.toISOString().slice(0, 7);

  function household(): Household {
    const birthYear = s.age === null ? undefined : now.getUTCFullYear() - s.age;
    return { id: 'habit-builder', preferences: {}, profileVersion: 1, members: [
      { id: 'hb-grown-up', firstName: 'Grown-up', kind: 'adult', role: 'parent', isAccountHolder: true },
      { id: 'hb-child', firstName: s.name.trim() || 'Your child', kind: 'child', role: 'child', ...(birthYear ? { birthYear, birthMonth: now.getUTCMonth() + 1 } : {}) },
    ] };
  }
  function plan(resource: ResponsibilityResource): PreparedResource {
    const state: ResourceState = { ...freshState(resource, ['hb-child']), edits: { 'hb-child': { ...(s.cue ? { cue: s.cue } : {}), ...(s.done ? { finished: s.done } : {}) } } };
    // The free builder doesn't know about school: offer school resources to anyone the family says they're for.
    const r = { ...resource, eligibility: { ...resource.eligibility, suppressWhen: resource.eligibility.suppressWhen.filter((x) => x !== 'not-in-school') } };
    return prepareResource({ resource: r, household: household(), profile: null, month, records: [], state });
  }

  function section(n: number, title: string, body: (Node | string)[], open = true) {
    return el('section', { class: `hb2-step${open ? '' : ' is-later'}`, 'aria-labelledby': `hb2-s${n}` },
      el('p', { class: 'hb2-n' }, String(n)), el('div', {}, el('h2', { class: 'hb2-h', id: `hb2-s${n}` }, title), ...body));
  }
  const chip = (label: string, on: boolean, click: () => void, extra = '') => { const b = el('button', { type: 'button', class: `hb2-chip ${extra}`, 'aria-pressed': String(on) }, label); b.addEventListener('click', click); return b; };

  function draw() {
    const list = problems(s);
    const pr = list.find((p) => p.id === s.problem) ?? null;
    const resource = pr?.resource() ?? null;
    const steps: HTMLElement[] = [];

    // 1. The problem, and who it's for.
    const name = el('input', { type: 'text', class: 'hb2-input', value: s.name, maxLength: 24, placeholder: 'First name', 'aria-label': 'Their first name (stays on this device)' });
    name.addEventListener('change', () => set((x) => { x.name = name.value; }));
    const age = el('select', { class: 'hb2-input', 'aria-label': 'Their age' }, el('option', { value: '', selected: s.age === null }, 'Rather not say'), ...Array.from({ length: 13 }, (_, i) => i + 3).map((a) => el('option', { value: String(a), selected: s.age === a }, `${a}`)));
    age.addEventListener('change', () => set((x) => { x.age = age.value ? Number(age.value) : null; }));
    const custom = s.problem === 'custom' ? el('div', { class: 'hb2-grid' }, ...(['title', 'action', 'done', 'cue'] as const).map((k) => {
      const labels = { title: 'Name it (“Shoes away”)', action: 'What they do, in their words (“Put my shoes in the basket.”)', done: 'What finished looks like (“No shoes on the hall floor.”)', cue: 'What it follows (“When we get home”)' };
      const i = el('input', { type: 'text', class: 'hb2-input', value: s.custom[k], maxLength: 90, 'aria-label': labels[k], placeholder: labels[k] });
      i.addEventListener('change', () => set((x) => { x.custom[k] = i.value; }));
      return i;
    })) : '';
    steps.push(section(1, 'What keeps happening?', [
      el('div', { class: 'hb2-chips' }, ...list.map((p) => chip(p.label, p.id === s.problem, () => set((x) => { x.problem = p.id; x.cue = null; x.done = null; x.support = null; x.step = null; })))),
      pr?.note ? el('p', { class: 'hb2-fine' }, pr.note) : '', custom,
      el('div', { class: 'hb2-row' }, el('label', { class: 'hb2-label' }, 'For', name), el('label', { class: 'hb2-label' }, 'Age', age)),
      el('p', { class: 'hb2-fine' }, 'The name goes on the card. Age only changes the wording, never the kind of help. Nothing leaves this device.'),
    ]));

    if (s.problem === 'kitchen-team') {
      steps.push(section(2, 'A shared job belongs on your family’s rhythm', [
        el('p', {}, `${kitchenTeam.intel.problem} When several people need to work together, the answer isn’t one child’s card: it’s one shared moment where everyone has a part, a cue (dinner finishes) and a finish line.`),
        el('p', {}, el('a', { class: 'hb2-link', href: FAMILY_CHORE_CHART }, 'Make your family’s rhythm with the free Family Chore Chart →')),
        el('p', { class: 'hb2-fine' }, 'Give each person one part after dinner, say what done looks like for each part, and hang it in the kitchen. Review it at your Family Meeting.'),
      ]));
      root.replaceChildren(...steps);
      return;
    }
    if (!resource) {
      steps.push(el('p', { class: 'hb2-fine' }, s.problem === 'custom' ? 'Fill in the four lines above to continue.' : 'Choose what keeps happening to continue.'));
      root.replaceChildren(...steps);
      return;
    }
    const p = plan(resource);
    const child = p.children[0];
    if (!child) { root.replaceChildren(...steps, el('p', {}, 'This one is usually for children 3 and up.')); return; }

    // 2. What gets in the way.
    steps.push(section(2, 'What’s getting in the way?', [
      el('div', { class: 'hb2-options' }, ...NEEDS.filter((n) => n.id !== 'coordinating').map((n) => chip(n.label, s.need === n.id, () => set((x) => { x.need = n.id; x.support = null; }), 'hb2-option')),
        chip('I’m not sure yet', s.need === 'unsure', () => set((x) => { x.need = 'unsure'; x.support = null; }), 'hb2-option')),
      s.need === 'one-thing' ? el('label', { class: 'hb2-label' }, 'Which one?', (() => { const sel = el('select', { class: 'hb2-input' }, ...child.steps.map((st) => el('option', { value: st.id, selected: s.step === st.id }, st.text))); sel.addEventListener('change', () => set((x) => { x.step = sel.value; })); return sel; })()) : '',
      el('p', { class: 'hb2-fine' }, 'Not knowing how, not remembering to start, not finishing, and having nowhere to put things are different problems. None of them is about willpower.'),
    ]));

    // 3. The next step.
    const choice = chooseSupport({ resource, child, record: null, need: s.need === 'unsure' ? null : s.need, forgottenStep: s.step });
    const chosen: SupportKind = s.support ?? (choice.supports.find((k) => k !== 'responsibility-card') ?? choice.supports[0]);
    const overrides: SupportKind[] = ['coaching', 'habit-card', 'routine-chart', 'checkpoint', 'place-cues'];
    steps.push(section(3, 'The smallest next step', [
      el('div', { class: 'hb2-result' },
        el('p', { class: 'hb2-result-title' }, choice.supports.map((k) => k === 'responsibility-card' && choice.card ? `${SUPPORT_LABEL[k]} “${choice.card.title}”` : SUPPORT_LABEL[k]).join(' + ')),
        ...(promiseOf(choice.supports[0]) ? [el('p', { class: 'hb2-promise' }, `“${promiseOf(choice.supports[0])}”`)] : []),
        el('ul', {}, ...choice.why.slice(s.need ? 1 : 0).map((w) => el('li', {}, w))),
        choice.placement ? el('p', { class: 'hb2-fine' }, el('strong', {}, 'Place it: '), choice.placement) : '',
        choice.setup?.length ? el('p', { class: 'hb2-fine' }, el('strong', {}, 'Set it up first: '), choice.setup.join(' ')) : '',
        choice.card ? el('div', { class: 'hb2-card' }, el('img', { src: cardIllustration(choice.card), alt: '' }), el('p', { class: 'hb2-fine' }, `If you have our Kids’ Responsibility Cards, “${choice.card.title}” teaches the steps. You don’t need them: showing it and doing it together works too.`)) : ''),
      el('p', { class: 'hb2-fine' }, 'Prefer something else? Choose it:'),
      el('div', { class: 'hb2-chips' }, ...overrides.map((k) => chip(SUPPORT_LABEL[k].replace(/ \(.*/, ''), chosen === k, () => set((x) => { x.support = k; })))),
    ]));

    // 4. Cue. 5. Done.
    const cueIn = el('input', { type: 'text', class: 'hb2-input', value: child.cue, maxLength: 40, 'aria-label': 'Your own moment' });
    cueIn.addEventListener('change', () => set((x) => { x.cue = cueIn.value; }));
    steps.push(section(4, 'A natural cue', [
      el('p', { class: 'hb2-fine' }, 'Something that already happens every day, not a clock time.'),
      el('div', { class: 'hb2-chips' }, ...child.cueOptions.map((c) => chip(c, c === child.cue, () => set((x) => { x.cue = c; })))), cueIn]));
    const doneIn = el('textarea', { class: 'hb2-input', rows: 2, maxLength: 120, 'aria-label': 'What finished looks like' });
    doneIn.value = child.finished;
    doneIn.addEventListener('change', () => set((x) => { x.done = doneIn.value; }));
    steps.push(section(5, 'What finished looks like', [el('p', { class: 'hb2-fine' }, 'Something they can check for themselves, without asking you.'), doneIn]));

    // 6. The support.
    const nodes = printables(p, chosen, s.step);
    const preview = el('div', { class: 'hb2-preview' });
    for (const n of nodes) preview.append(scaledSheet(n.node, Math.min(root.clientWidth - 70, 420)));
    const printBtn = el('button', { type: 'button', class: 'hb2-btn hb2-btn-primary', disabled: !nodes.length }, nodes.length ? 'Print it' : 'Nothing to print');
    printBtn.addEventListener('click', () => printNodes(printables(p, chosen, s.step).map((n) => n.node)));
    steps.push(section(6, 'Your support', [
      nodes.length ? el('p', { class: 'hb2-fine' }, `${FORMATS[formatOf(chosen)].name} · ${FORMATS[formatOf(chosen)].size}${FORMATS[formatOf(chosen)].perSheet && FORMATS[formatOf(chosen)].perSheet! > 1 ? `, ${FORMATS[formatOf(chosen)].perSheet} to a Letter page` : ''}. Straight cuts, home-printer margins.` ) : el('p', {}, 'No printable this time. An agreement and some practice come first; you can add a card later.'),
      preview, el('div', { class: 'hb2-row' }, printBtn)]));

    // 7. Teach.
    const g = resource.guide;
    steps.push(section(7, 'Teach it, then step back', [
      el('ol', { class: 'hb2-ladder' }, ...(['model', 'assist', 'watch', 'launch'] as const).map((st) => el('li', {}, el('strong', {}, FOCUS_LABEL[st]), ` ${g.ladder[st]}`))),
      el('p', { class: 'hb2-fine' }, el('strong', {}, 'Say this instead of reminding: '), g.say.join(' · ')),
      el('p', { class: 'hb2-fine' }, el('strong', {}, 'Try not to: '), g.skip.join(' ')),
    ]));

    // 8. Review.
    const reviewLabel = { meeting: 'at our next Family Meeting', '1w': 'in one week', '2w': 'in two weeks' }[s.review];
    const planBtn = el('button', { type: 'button', class: 'hb2-btn' }, 'Print our habit plan (one page)');
    planBtn.addEventListener('click', () => printNodes([builderSheet({
      problem: resource.intel.problem, gap: s.need && s.need !== 'unsure' ? NEEDS.find((n) => n.id === s.need)!.label : 'Not sure yet: watch for a few days.',
      support: SUPPORT_LABEL[chosen], promise: promiseOf(chosen), why: choice.why.at(-1) ?? '', placement: choice.placement,
      cue: child.cue, action: printedSteps(child).map((x) => x.text).join(' '), done: child.finished,
      ladder: (['model', 'assist', 'watch', 'launch'] as const).map((st) => ({ label: FOCUS_LABEL[st], text: g.ladder[st] })),
      say: g.say, review: reviewLabel, working: resource.intel.evidence.working, adjust: resource.intel.evidence.adjust, retire: resource.intel.retire, name: s.name.trim(),
    })]));
    const reset = el('button', { type: 'button', class: 'hb2-link' }, 'Start over');
    reset.addEventListener('click', () => { s = fresh(); save(); draw(); });
    steps.push(section(8, 'Review it, then keep, change or let it go', [
      el('div', { class: 'hb2-chips' }, ...(['meeting', '1w', '2w'] as const).map((r) => chip({ meeting: 'Next Family Meeting', '1w': 'In a week', '2w': 'In two weeks' }[r], s.review === r, () => set((x) => { x.review = r; })))),
      el('div', { class: 'hb2-two' },
        el('div', {}, el('h3', { class: 'hb2-h3' }, 'It’s working if'), el('ul', {}, ...resource.intel.evidence.working.map((t) => el('li', {}, t)))),
        el('div', {}, el('h3', { class: 'hb2-h3' }, 'Adjust it if'), el('ul', {}, ...resource.intel.evidence.adjust.map((t) => el('li', {}, t))))),
      el('p', { class: 'hb2-fine' }, el('strong', {}, 'When less is enough: '), [...resource.intel.reduce, ...resource.intel.retire].slice(0, 3).join(' '), ' A reminder that still helps can stay: owning it means not needing to be told.'),
      el('div', { class: 'hb2-row' }, planBtn, reset),
      el('p', { class: 'hb2-fine' }, 'The Organized Family app can do this for you: it prepares the support from your family, brings it back to your Family Meeting at the right time, and suggests when to step back.'),
    ]));
    root.replaceChildren(...steps);
    for (const sh of root.querySelectorAll<HTMLElement>('.rr-sheet')) { const t = sh.style.transform; sh.style.transform = 'none'; fitSheet(sh); sh.style.transform = t; }
  }

  function printables(p: PreparedResource, kind: SupportKind, step: string | null) {
    const c = p.children[0];
    if (kind === 'habit-card') return [{ node: cardSheet([habitCard(p, c), habitCard(p, c)], 'quarter', 'Habit Card') }];
    if (kind === 'routine-chart') return [{ node: childSheet(p, c) }];
    if (kind === 'checkpoint') return [{ node: cardSheet([checkpointCard(p, c, step ?? undefined), checkpointCard(p, c, step ?? undefined)], 'eighth', 'Checkpoint') }];
    if (kind === 'place-cues') return [{ node: cardSheet(p.resource.supports.placeCues.map((_, i) => placeCue(p, c, i)), 'eighth', 'Environmental Cues') }];
    return [];
  }
  const formatOf = (k: SupportKind) => (k === 'checkpoint' || k === 'place-cues' ? 'small-reminder' : k === 'routine-chart' ? 'routine-chart' : 'habit-card') as keyof typeof FORMATS;

  function scaledSheet(node: HTMLElement, width: number) {
    const k = Math.max(0.2, Math.min(1, width / 816));
    const frame = el('div', { class: 'hb2-frame' }, node);
    frame.style.width = `${816 * k}px`; frame.style.height = `${1056 * k}px`;
    node.style.transform = `scale(${k})`; node.style.transformOrigin = 'top left'; node.style.position = 'absolute';
    return frame;
  }
  function printNodes(nodes: HTMLElement[]) {
    document.getElementById('rr-print')?.replaceWith();
    const host = el('div', { id: 'rr-print' }, ...nodes);
    document.body.append(host);
    for (const n of nodes) { n.style.transform = 'none'; n.style.position = 'relative'; fitSheet(n); }
    nodes.at(-1)?.setAttribute('data-plan-sheet-end', '');
    const imgs = [...host.querySelectorAll('img')].map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null); })));
    Promise.all(imgs).then(() => { document.documentElement.classList.add('rr-printing'); window.print(); });
  }
  window.addEventListener('afterprint', () => { document.documentElement.classList.remove('rr-printing'); document.getElementById('rr-print')?.replaceWith(); });
  (window as unknown as { __hbPrint: () => number }).__hbPrint = () => {
    const list = problems(s); const r = list.find((x) => x.id === s.problem)?.resource();
    if (!r) return 0;
    const p = plan(r); const c = chooseSupport({ resource: r, child: p.children[0], record: null, need: s.need === 'unsure' ? null : s.need, forgottenStep: s.step });
    const nodes = printables(p, s.support ?? (c.supports.find((k) => k !== 'responsibility-card') ?? c.supports[0]), s.step).map((n) => n.node);
    document.getElementById('rr-print')?.replaceWith();
    document.body.append(el('div', { id: 'rr-print' }, ...nodes));
    for (const n of nodes) { n.style.transform = 'none'; fitSheet(n); }
    nodes.at(-1)?.setAttribute('data-plan-sheet-end', '');
    document.documentElement.classList.add('rr-printing');
    return nodes.length;
  };
  let t = 0;
  new ResizeObserver(() => { clearTimeout(t); t = window.setTimeout(draw, 150); }).observe(root);
  draw();
}
