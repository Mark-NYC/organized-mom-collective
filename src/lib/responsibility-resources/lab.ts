/**
 * The interactive reference prototype for responsibility resources (/app/club/lab/ready-for-tomorrow), with the
 * Rivera sample family. Experimental: nothing is saved beyond this browser tab, nothing reaches the database, and the
 * "decisions" made here are sample records that exist only in this tab.
 *
 * Everything the prototype shows comes from the shared layers it is the reference for:
 *   - the recommendation:    family-development/engine.ts (real) → ./recommend.ts (resourceForStep)
 *   - the plan and sheets:   ./prepare.ts (prepareResource, guide, meeting) → ./render.ts (formats)
 *   - follow-through:        engine check-ins on development records (real shape) → ./follow-up.ts
 * The page itself only wires controls to `update()`.
 */
import { el } from '../club/plan/dom';
import { sampleStore } from '../club/store';
import type { Household } from '../club/profile';
import type { FamilyProfile } from '../club/family-profile';
import type { MawlStage } from '../family-development/framework';
import { MAWL_LABEL } from '../family-development/language';
import { buildDevelopmentPlan, type CheckInStep, type DevelopmentStep } from '../family-development/engine';
import type { CheckValue, DevelopmentRecord } from '../family-development/records';
import { skillById } from '../family-development/skills';
import { readyForTomorrow } from '../../data/responsibility-resources/ready-for-tomorrow';
import { FOCUS_LABEL } from './types';
import { LIMITS, MAX_STEPS, fingerprint, freshState, isResourceState, prepareGuide, prepareMeeting, prepareResource, printedSteps, type PreparedChild, type PreparedResource, type ResourceState } from './prepare';
import { resourceForStep } from './recommend';
import { FOLLOW_LABEL, followState, sheetAdvice } from './follow-up';
import { cardSheet, checkpointCard, childSheet, fitSheet, guideSheet, habitCard, meetingSheet, placeCue } from './render';
import { NEEDS, NEED_QUESTION, SUPPORT_LABEL, chooseSupport, type Need, type SupportChoice, type SupportKind } from './support';
import { cardForSkill, cardIllustration } from './cards';
import { roomReset } from '../../data/responsibility-resources/room-reset';
import { kitchenTeam } from '../../data/responsibility-resources/kitchen-team';
import { parker, ANDREW } from '../../data/responsibility-resources/lab-families';
import { SCENARIOS } from '../../data/responsibility-resources/scenarios';
import { outcomes, runScenario, type Answer, type FamilyEvent, type WeekInput } from './simulate';
import { proposeTeam, teamMoment } from './team';
import { teamSheet, wholeJobsSheet } from './render';
import { questionFor, promiseOf } from './support';
import { FORMATS } from './types';
import { rhythmView, type RhythmState } from '../club/engines/family-rhythm';
import { familySnapshot } from '../club/personalize/family';
import { walkYear, livePiecesBy, type SeasonStep } from './seasonal';

const R = readyForTomorrow;
const KEY = 'omc:lab:ready-for-tomorrow:v1';
const TODAY = '2026-12-01';
const WEEK_LATER = '2026-12-08';
const MONTH = TODAY.slice(0, 7);
const STAGES: MawlStage[] = ['model', 'assist', 'watch', 'launch'];

type View = 'meeting' | 'resource' | 'guide' | 'follow' | 'compare' | 'supports' | 'toolkit' | 'room' | 'kitchen' | 'weeks' | 'year';
/** Right-sized supports: one child's situation, as the family describes it (sample, this tab only). */
interface Situation { stage: MawlStage | null; need: Need | null; step: string | null; existing: SupportKind[] }
interface Lab {
  view: View;
  plan: ResourceState;
  approved: string | null;
  /** Sample decisions made in this tab (the shape of household_development rows). */
  records: DevelopmentRecord[];
  child: string;
  sheet: number;
  /** The scenario the follow-up starts from when nothing was agreed in this tab. */
  followDay: string;
  situations?: Record<string, Situation>;
  /** Kitchen Team: accepted into the family's rhythm (this tab). */
  kitchenAccepted?: boolean;
  /** Eight weeks: the scenario and the family's changed answers. */
  sim?: { id: string; overrides: Record<string, Partial<WeekInput>>[] };
  /** Room Reset: the answer given to the one natural question, if any. */
  roomAnswer?: string | null;
  actualSize?: boolean;
  /** Through the year: the month shown, and the kits declined in this tab. */
  yearStep?: number;
  yearDecline?: Record<number, boolean>;
  /** Print the grown-ups' guide too. Off by default: many parents won't need it on paper. */
  printGuide?: boolean;
}

const tab = {
  get: () => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { return null; } },
  set: (v: unknown) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window: fine */ } },
};

export async function mountLab(root: HTMLElement) {
  const store = sampleStore('rivera');
  if (!store) return;
  const household = (await store.household()) as Household;
  const profile = (await store.profile()) as FamilyProfile | null;
  await Promise.all(['400 16px "OMC Print Serif"', 'italic 400 16px "OMC Print Serif"', '400 16px "OMC Print Sans"', '500 16px "OMC Print Sans"', '600 16px "OMC Print Sans"'].map((f) => document.fonts.load(f).catch(() => null)));

  const kids = household.members.filter((m) => m.kind === 'child');
  const first = kids.find((k) => k.firstName === 'Sofia')?.id ?? kids[0]?.id ?? '';
  const saved = tab.get() as Lab | null;
  let lab: Lab = saved && isResourceState(saved.plan) ? saved : {
    view: (new URLSearchParams(location.search).get('view') as View) || 'meeting',
    plan: freshState(R, [first]), approved: null, records: [], child: first, sheet: 0, followDay: WEEK_LATER,
  };
  let undo: ResourceState[] = [];
  let copy: ResourceState | null = null;

  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const working = () => copy ?? lab.plan;
  const prepared = (s: ResourceState = working(), records = lab.records) => prepareResource({ resource: R, household, profile, month: MONTH, records, state: s });
  const save = () => tab.set(lab);
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

  function update(change: (s: ResourceState) => void, opts: { rail?: boolean; coalesce?: string } = {}) {
    const target = working();
    if (!copy && (!opts.coalesce || opts.coalesce !== lastCoalesce)) undo.push(clone(lab.plan));
    lastCoalesce = opts.coalesce ?? '';
    if (undo.length > 50) undo.shift();
    change(target);
    save();
    draw({ rail: opts.rail ?? true });
  }
  let lastCoalesce = '';

  // ---------------------------------------------------------------- shell: tabs

  const views: [View, string][] = [['meeting', '1 · In the Family Meeting'], ['resource', '2 · The resource'], ['guide', '3 · Ten-minute meeting'], ['follow', '4 · A week later'], ['compare', '5 · Side by side'], ['supports', '6 · Right-sized supports'], ['toolkit', '7 · The toolkit'], ['room', '8 · Room Reset'], ['kitchen', '9 · Kitchen Team'], ['weeks', '10 · Eight weeks'], ['year', '11 · Through the year']];
  const nav = q('[data-lab-nav]');
  nav.replaceChildren(...views.map(([v, label]) => {
    const b = el('button', { type: 'button', role: 'tab', 'data-view': v }, label);
    b.addEventListener('click', () => { lab.view = v; save(); draw(); window.scrollTo({ top: 0 }); });
    return b;
  }));

  // ---------------------------------------------------------------- scaled sheets on screen

  function framed(sheet: HTMLElement, width: number, onEdit?: (key: string, memberId?: string) => void) {
    const scale = Math.min(1, width / 816);
    const frame = el('div', { class: 'lab-frame' }, sheet);
    frame.style.width = `${816 * scale}px`;
    frame.style.height = `${1056 * scale}px`;
    sheet.style.transform = `scale(${scale})`;
    sheet.style.transformOrigin = 'top left';
    if (onEdit) {
      const go = (e: Event) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>('[data-edit]');
        if (!t) return;
        if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onEdit(t.dataset.edit!, sheet.dataset.member);
      };
      sheet.addEventListener('click', go);
      sheet.addEventListener('keydown', go);
    }
    return frame;
  }

  function fitAll(scope: HTMLElement) {
    const flagged: string[] = [];
    for (const s of scope.querySelectorAll<HTMLElement>('.rr-sheet')) {
      const t = s.style.transform;
      s.style.transform = 'none';
      if (!fitSheet(s)) flagged.push(s.getAttribute('aria-label') ?? 'a sheet');
      s.style.transform = t;
    }
    return flagged;
  }

  /** What prints: each child's sheet, and the guide only when asked for. */
  const toPrint = (p: PreparedResource) => sheetsOf(p, false).map((s) => s.node).filter((n) => lab.printGuide || n.dataset.format !== 'coaching');
  const sheetsOf = (p: PreparedResource, editable: boolean) => [
    ...p.children.map((c) => ({ label: `${c.name}’s sheet`, node: childSheet(p, c, { editable }) })),
    { label: 'Grown-ups’ guide', node: guideSheet(p, prepareGuide(p)) },
  ];

  // ---------------------------------------------------------------- 1. the recommendation in the Family Meeting

  function drawMeetingView() {
    const box = q('[data-lab-view="meeting"]');
    const ctx = prepared().ctx;
    const plan = buildDevelopmentPlan({ household, profile, records: lab.records, today: TODAY });
    const rows = plan.people.filter((p) => household.members.find((m) => m.id === p.memberId)?.kind === 'child').map((person) => {
      const step = person.step;
      const offer = resourceForStep(step, person.memberId, ctx, lab.records);
      const head = el('div', { class: 'lab-person' }, dot(ctx.colors[person.memberId]?.hex), el('strong', {}, person.firstName + (person.age !== null ? `, ${person.age}` : '')));
      if (!step) return el('li', { class: 'lab-step' }, head, el('p', { class: 'lab-soft' }, 'Nothing new this week.'));
      if (step.kind !== 'suggest') return el('li', { class: 'lab-step' }, head, el('p', {}, `Check in: ${step.record.title}`));
      const body = el('div', { class: 'lab-step-body' },
        el('p', { class: 'lab-skill' }, step.skill.title),
        el('ul', { class: 'lab-why' }, ...step.why.map((w) => el('li', {}, w))),
        el('p', { class: 'lab-meta' }, el('span', { class: 'lab-k' }, 'When '), step.cueOptions.join(' · ')),
        el('p', { class: 'lab-meta' }, el('span', { class: 'lab-k' }, 'Done when '), step.finishLine));
      const agreed = lab.records.some((r) => r.memberId === person.memberId && r.skillId === step.skill.id);
      const actions = el('div', { class: 'lab-actions' });
      if (agreed) actions.append(el('p', { class: 'lab-ok', role: 'status' }, 'Added to your plan (sample, this tab only).'));
      else {
        const add = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, `Add to our plan: ${person.firstName}`);
        add.addEventListener('click', () => agree(person.memberId, step.skill.id, step.skill.title, step.cueOptions[0] ?? null, lab.plan.focus[person.memberId] ?? 'model'));
        const notNow = el('button', { type: 'button', class: 'lab-btn' }, 'Not now');
        notNow.addEventListener('click', () => toast('“Not now” would set it aside without a stage. Nothing is saved in this prototype.'));
        actions.append(add, notNow);
      }
      const li = el('li', { class: 'lab-step' }, head, body);
      if (offer) {
        const p = prepared(previewState(person.memberId, offer.open === 'smaller'));
        const c = p.children[0];
        const thumb = c ? framed(childSheet(p, c), 150) : el('span');
        const open = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, `Open ${offer.resource.title}`);
        open.addEventListener('click', () => openResourceFor(person.memberId));
        li.append(el('div', { class: 'lab-offer' }, thumb, el('div', {},
          el('p', { class: 'lab-eyebrow' }, `Ready-made for ${person.firstName}`),
          el('p', { class: 'lab-offer-title' }, offer.resource.title),
          el('p', { class: 'lab-soft' }, offer.why.at(-1)!),
          open,
          el('p', { class: 'lab-fine' }, 'Opening or printing it doesn’t add anything to your plan.'))));
      } else {
        li.append(el('p', { class: 'lab-fine' }, 'No ready-made resource for this one yet. The engine chose it; the library doesn’t cover it, so nothing is offered.'));
      }
      li.append(actions);
      return li;
    });
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Weekly Family Meeting · Everyone’s Part'),
      el('h2', { class: 'lab-h2' }, 'One next step each'),
      el('p', { class: 'lab-lede' }, 'This is the real recommendation engine running on the Rivera sample (December 1, 2026). The resource rides along with the engine’s step. It isn’t a separate suggestion, and it never appears for a child the engine didn’t choose it for.'),
      el('ol', { class: 'lab-steps' }, ...rows),
    );
    for (const s of box.querySelectorAll<HTMLElement>('.rr-sheet')) { s.style.transform = 'none'; fitSheet(s); s.style.transform = `scale(${150 / 816})`; }
  }

  function previewState(memberId: string, smaller: boolean): ResourceState {
    const s = freshState(R, [memberId]);
    if (smaller) s.edits[memberId] = { smaller: true };
    return s;
  }

  function openResourceFor(memberId: string) {
    if (!lab.plan.memberIds.includes(memberId)) update((s) => { s.memberIds.push(memberId); });
    lab.child = memberId;
    lab.sheet = lab.plan.memberIds.indexOf(memberId);
    lab.view = 'resource';
    save();
    draw();
    window.scrollTo({ top: 0 });
  }

  /** The explicit "We agreed": a sample development record in this tab, as household_development_decide would save. */
  function agree(memberId: string, skillId: string, title: string, cue: string | null, stage: MawlStage) {
    const skill = skillById(skillId);
    lab.records = lab.records.filter((r) => !(r.memberId === memberId && R.skills.includes(r.skillId)));
    lab.records.push({
      id: `sample-${memberId}-${skillId}`, memberId, skillId, title, stage, status: stage === 'launch' ? 'launched' : 'active',
      ...(cue ? { cue } : {}), finishLine: skill?.finishLine, variationsPracticed: 0, category: 'school-prep', agreementLive: true,
      libraryVersion: 1, revision: 1, createdAt: TODAY,
      history: [{ decision: 'start', fromStage: null, toStage: stage, fromStatus: null, toStatus: stage === 'launch' ? 'launched' : 'active', variationPracticed: false, decidedAt: TODAY }],
    });
    save();
    draw();
    toast(`Added to your plan: ${title} (${FOCUS_LABEL[stage]}). Sample record, this tab only.`);
  }

  // ---------------------------------------------------------------- 2. the resource page

  function drawResourceView() {
    const p = prepared();
    const box = q('[data-lab-view="resource"]');
    if (!p.children.some((c) => c.memberId === lab.child)) lab.child = p.children[0]?.memberId ?? '';
    const sheets = sheetsOf(p, true);
    lab.sheet = Math.min(lab.sheet, sheets.length - 1);
    const fp = fingerprint(p);
    const status = copy ? 'copy' : !lab.approved ? 'none' : lab.approved === fp ? 'approved' : 'changed';

    // --- the preview: one sheet at a time, full width of its column
    const picker = el('div', { class: 'lab-seg', role: 'tablist', 'aria-label': 'Sheets' }, ...sheets.map((s, i) => {
      const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(i === lab.sheet) }, s.label);
      b.addEventListener('click', () => { lab.sheet = i; const m = p.children[i]?.memberId; if (m) lab.child = m; save(); draw(); });
      return b;
    }));
    const col = q('[data-lab-preview]');
    const width = Math.min(col.clientWidth || Math.min(window.innerWidth - 32, 600), 640);
    const current = sheets[lab.sheet].node;
    const preview = el('div', { class: 'lab-preview' }, framed(current, width, (key, memberId) => focusEditor(key, memberId)));
    const close = el('button', { type: 'button', class: 'lab-btn lab-proof-close', 'data-lab-proof-close': '' }, 'Done');
    close.addEventListener('click', () => { delete q('[data-lab-view="resource"]').dataset.proof; });
    col.replaceChildren(close, picker, preview, el('p', { class: 'lab-fine' }, 'Dotted words are yours to change: tap one to edit it. Editing marks never print.'));
    fitAll(col);
    const flagged = measureAll(p);
    lastFlagged = flagged;

    // --- the rail
    if (!railDrawn || railFor !== `${lab.child}:${p.children.length}:${status}`) drawRail(p, status, flagged);
    else refreshRail(p, status, flagged);
    box.dataset.mode = copy ? 'copy' : 'plan';
  }

  let lastFlagged: string[] = [];
  /** Fit every printed sheet off screen: the plan can be approved only when all of them fit one page. */
  function measureAll(p: PreparedResource) {
    const box = el('div', { class: 'lab-measure', 'aria-hidden': 'true' }, ...sheetsOf(p, false).map((s) => s.node));
    box.style.cssText = 'position:absolute;left:-12000px;top:0;width:816px';
    document.body.append(box);
    const flagged = [...box.querySelectorAll<HTMLElement>('.rr-sheet')].filter((n) => !fitSheet(n)).map((n) => n.getAttribute('aria-label') ?? 'a sheet');
    box.replaceWith();
    return flagged;
  }

  let railDrawn = false;
  let railFor = '';

  function drawRail(p: PreparedResource, status: string, flagged: string[]) {
    const rail = q('[data-lab-rail]');
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
    const c = p.children.find((x) => x.memberId === lab.child);
    const sections: HTMLElement[] = [];

    sections.push(el('section', { class: 'lab-block' },
      el('p', { class: 'lab-eyebrow' }, 'Family Meeting Club · Ready-made'),
      el('h1', { class: 'lab-title' }, 'Ready for ', el('em', {}, 'Tomorrow')),
      el('p', { class: 'lab-soft' }, `Prepared for ${p.children.map((x) => x.name).join(' and ') || 'nobody yet'} · Rivera sample family`),
      el('div', { class: 'lab-status', 'data-status': status }, el('strong', { 'data-k': 'status' }), el('span', {}, 'Yours to keep · no editing deadline (on demand, not mailed)')),
      compactPreview(p)));

    // Who
    const who = el('div', { class: 'lab-chips' }, ...p.ctx.children.map((k) => {
      const on = working().memberIds.includes(k.id);
      const off = p.notOffered.find((n) => n.memberId === k.id);
      const b = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(on), disabled: Boolean(off), 'data-key': `who:${k.id}` }, dot(p.ctx.colors[k.id]?.hex), `${k.name}${k.age !== null ? `, ${k.age}` : ''}`);
      b.addEventListener('click', () => update((s) => { s.memberIds = on ? s.memberIds.filter((x) => x !== k.id) : [...s.memberIds, k.id]; }));
      return b;
    }));
    sections.push(el('section', { class: 'lab-block' }, el('h2', { class: 'lab-h3' }, 'Who it’s for'), who,
      ...p.notOffered.map((n) => el('p', { class: 'lab-fine' }, `${n.name}: ${n.reason}`))));

    if (c) {
      // child switcher
      if (p.children.length > 1) sections.push(el('div', { class: 'lab-seg', role: 'tablist', 'aria-label': 'Child' }, ...p.children.map((x) => {
        const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(x.memberId === c.memberId) }, dot(x.color.hex), x.name);
        b.addEventListener('click', () => { lab.child = x.memberId; lab.sheet = p.children.indexOf(x); save(); draw(); });
        return b;
      })));
      sections.push(focusBlock(c), cueBlock(c), stepsBlock(c), finishBlock(c));
      sections.push(el('details', { class: 'lab-block lab-notes' }, el('summary', {}, `How ${c.name}’s sheet was prepared`), el('ul', {}, ...c.notes.map((n) => el('li', {}, n)))));
    } else {
      sections.push(el('p', { class: 'lab-soft' }, 'Choose who it’s for to prepare a sheet.'));
    }

    const undoBtn = el('button', { type: 'button', class: 'lab-link', disabled: !undo.length || Boolean(copy), 'data-key': 'undo' }, 'Undo');
    undoBtn.addEventListener('click', () => { const prev = undo.pop(); if (prev) { lab.plan = prev; save(); draw(); } });
    const restore = el('button', { type: 'button', class: 'lab-link', disabled: Boolean(copy), 'data-key': 'restore' }, 'Restore prepared plan');
    restore.addEventListener('click', () => {
      if (!confirm('Put back the prepared plan? Your changes to the wording and steps go away (Undo brings them back).')) return;
      update((s) => { s.edits = {}; s.focus = {}; });
    });
    sections.push(el('div', { class: 'lab-row' }, undoBtn, restore));
    if (flagged.length) sections.push(el('p', { class: 'lab-warn', role: 'alert' }, `Too long to fit one page: ${flagged.join(', ')}. Shorten the outlined words.`));

    rail.replaceChildren(...sections);
    railDrawn = true;
    railFor = `${lab.child}:${p.children.length}:${status}`;
    refreshRail(p, status, flagged);
    if (focusKey) rail.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
    drawBar(p, status);
  }

  /** Phones: a small copy of the sheets and "View full size" (the Club plan screen's preview card). */
  function compactPreview(p: PreparedResource) {
    const sheets = sheetsOf(p, false);
    const thumbs = el('div', { class: 'lab-thumbs', 'data-k': 'thumbs' }, ...sheets.map((s) => framed(s.node, 64)));
    const open = el('button', { type: 'button', class: 'lab-compact' }, thumbs, el('span', {}, el('strong', {}, 'Your printable'), el('span', {}, `${sheets.length} ${sheets.length === 1 ? 'page' : 'pages'}, US Letter · View full size ›`)));
    open.addEventListener('click', () => { q('[data-lab-view="resource"]').dataset.proof = 'open'; q<HTMLElement>('[data-lab-proof-close]').focus(); });
    requestAnimationFrame(() => { for (const n of thumbs.querySelectorAll<HTMLElement>('.rr-sheet')) { n.style.transform = 'none'; fitSheet(n); n.style.transform = `scale(${64 / 816})`; } });
    return open;
  }

  function refreshRail(p: PreparedResource, status: string, flagged: string[]) {
    const thumbs = q('[data-lab-rail]').querySelector<HTMLElement>('[data-k="thumbs"]');
    if (thumbs) {
      thumbs.replaceChildren(...sheetsOf(p, false).map((s) => framed(s.node, 64)));
      for (const n of thumbs.querySelectorAll<HTMLElement>('.rr-sheet')) { n.style.transform = 'none'; fitSheet(n); n.style.transform = `scale(${64 / 816})`; }
    }
    const s = q<HTMLElement>('[data-lab-rail] [data-k="status"]');
    if (s) s.textContent = { none: 'Not approved yet', approved: '✓ Approved for printing', changed: 'Changed since you approved', copy: 'One-time copy: changes aren’t kept' }[status] ?? '';
    q('[data-lab-rail]').querySelector('.lab-warn')?.toggleAttribute('hidden', !flagged.length);
    drawBar(p, status);
  }

  function focusBlock(c: PreparedChild) {
    const locked = c.focusSource === 'family-record';
    const opts: [MawlStage | null, string, string][] = [[null, 'Not sure yet', 'The guide shows all four steps.'], ...STAGES.map((st) => [st, FOCUS_LABEL[st], MAWL_LABEL[st]] as [MawlStage, string, string])];
    const group = el('div', { class: 'lab-options', role: 'radiogroup', 'aria-label': `Where ${c.name} is with this` }, ...opts.map(([st, label, hint]) => {
      const b = el('button', { type: 'button', role: 'radio', class: 'lab-option', 'aria-checked': String(c.focus === st), disabled: locked, 'data-key': `focus:${st}` }, el('strong', {}, label), el('span', {}, hint));
      b.addEventListener('click', () => update((s) => { s.focus[c.memberId] = st; }));
      return b;
    }));
    return el('section', { class: 'lab-block', 'data-editor': 'focus' },
      el('h2', { class: 'lab-h3' }, `Where is ${c.name} with this?`),
      el('p', { class: 'lab-fine' }, locked ? `Your family chose “${FOCUS_LABEL[c.focus!]}” in the Family Meeting. Change it there.` : 'Changes the line under the cue and the grown-ups’ guide. It isn’t saved as a decision and doesn’t add anything to your plan.'),
      group);
  }

  function cueBlock(c: PreparedChild) {
    const input = el('input', { type: 'text', class: 'lab-input', value: c.cue, maxLength: LIMITS.cue, 'data-key': 'cue', 'aria-label': `When ${c.name} starts` });
    input.addEventListener('input', () => update((s) => { (s.edits[c.memberId] ??= {}).cue = input.value; }, { rail: false, coalesce: `cue:${c.memberId}` }));
    const chips = el('div', { class: 'lab-chips' }, ...c.cueOptions.map((o) => {
      const b = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(o === c.cue), 'data-key': `cue:${o}` }, o);
      b.addEventListener('click', () => update((s) => { (s.edits[c.memberId] ??= {}).cue = o; }));
      return b;
    }));
    return el('section', { class: 'lab-block', 'data-editor': 'cue' }, el('h2', { class: 'lab-h3' }, 'When do they start?'),
      el('p', { class: 'lab-fine' }, 'A moment that already happens every school night works best.'), chips, input);
  }

  function stepsBlock(c: PreparedChild) {
    const list = el('ol', { class: 'lab-steplist' }, ...c.steps.map((s, i) => {
      const on = el('input', { type: 'checkbox', checked: s.on, 'data-key': `on:${s.id}`, 'aria-label': `Print step: ${s.text}` });
      on.addEventListener('change', () => update((st) => { const e = (st.edits[c.memberId] ??= {}); (e.steps ??= {})[s.id] = { ...e.steps[s.id], on: on.checked }; if (on.checked) e.smaller = false; }));
      const text = el('textarea', { class: 'lab-input', rows: 2, maxLength: LIMITS.step, disabled: !s.on, 'data-key': `text:${s.id}`, 'aria-label': `Step ${i + 1} wording` });
      text.value = s.text;
      text.addEventListener('input', () => update((st) => { const e = (st.edits[c.memberId] ??= {}); (e.steps ??= {})[s.id] = { ...e.steps[s.id], text: text.value }; }, { rail: false, coalesce: `step:${c.memberId}:${s.id}` }));
      const move = (d: number) => update((st) => {
        const ids = c.steps.map((x) => x.id);
        const j = i + d;
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        (st.edits[c.memberId] ??= {}).order = ids;
      });
      const up = el('button', { type: 'button', class: 'lab-icon-btn', 'aria-label': 'Move up', disabled: i === 0, 'data-key': `up:${s.id}` }, '↑');
      up.addEventListener('click', () => move(-1));
      const down = el('button', { type: 'button', class: 'lab-icon-btn', 'aria-label': 'Move down', disabled: i === c.steps.length - 1, 'data-key': `down:${s.id}` }, '↓');
      down.addEventListener('click', () => move(1));
      const li = el('li', { class: 'lab-stepedit', 'data-step': s.id }, el('img', { src: s.icon, alt: '' }), on, el('div', {}, text, s.note || s.when ? el('p', { class: 'lab-fine' }, [s.when, s.note].filter(Boolean).join(' · ')) : ''), el('span', { class: 'lab-moves' }, up, down));
      if (!s.on) li.classList.add('is-off');
      return li;
    }));
    const add = el('button', { type: 'button', class: 'lab-link', disabled: printedSteps(c).length >= MAX_STEPS, 'data-key': 'add' }, '+ Add a step in your words');
    add.addEventListener('click', () => update((st) => { const e = (st.edits[c.memberId] ??= {}); (e.custom ??= []).push({ id: `custom-${Date.now().toString(36)}`, text: 'Something else for tomorrow.' }); }));
    const smaller = el('button', { type: 'button', class: 'lab-link', 'data-key': 'smaller' }, (lab.plan.edits[c.memberId]?.smaller ? 'Show all the prepared steps' : 'Make it smaller (just the essentials)'));
    smaller.addEventListener('click', () => update((st) => { const e = (st.edits[c.memberId] ??= {}); e.smaller = !e.smaller; if (!e.smaller) delete e.steps; }));
    const onCount = c.steps.filter((x) => x.on).length;
    const tooMany = onCount > MAX_STEPS ? el('p', { class: 'lab-warn', role: 'alert' }, `${onCount} steps are on, and only the first ${MAX_STEPS} print. Turn one off or move the one you need higher.`) : '';
    return el('section', { class: 'lab-block', 'data-editor': 'steps' }, el('h2', { class: 'lab-h3' }, 'What they do'),
      el('p', { class: 'lab-fine' }, `${c.bandNote} Up to ${MAX_STEPS} steps print.`), tooMany, list, el('div', { class: 'lab-row' }, add, smaller));
  }

  function finishBlock(c: PreparedChild) {
    const fin = el('textarea', { class: 'lab-input', rows: 2, maxLength: LIMITS.finished, 'data-key': 'finished', 'aria-label': 'What finished looks like' });
    fin.value = c.finished;
    fin.addEventListener('input', () => update((s) => { (s.edits[c.memberId] ??= {}).finished = fin.value; }, { rail: false, coalesce: `fin:${c.memberId}` }));
    const blocks: (HTMLElement | string)[] = [el('h2', { class: 'lab-h3' }, 'How do they know it’s finished?'), fin];
    if (c.focus === 'watch' || c.focus === 'launch' || c.different) {
      const diff = el('textarea', { class: 'lab-input', rows: 2, maxLength: LIMITS.different, 'data-key': 'different', 'aria-label': 'If tomorrow is different' });
      diff.value = c.different ?? '';
      diff.addEventListener('input', () => update((s) => { (s.edits[c.memberId] ??= {}).different = diff.value; }, { rail: false, coalesce: `diff:${c.memberId}` }));
      blocks.push(el('h2', { class: 'lab-h3' }, 'If tomorrow is different'), el('p', { class: 'lab-fine' }, 'For Let them lead: practicing on an unusual night. Clear it to leave it off.'), diff);
    }
    const card = el('input', { type: 'checkbox', checked: Boolean(c.doorCard), 'data-key': 'door' });
    card.addEventListener('change', () => update((s) => { (s.edits[c.memberId] ??= {}).doorCard = card.checked; }));
    blocks.push(el('label', { class: 'lab-check' }, card, ' Cut-out reminder card for the door'));
    return el('section', { class: 'lab-block', 'data-editor': 'finished' }, ...blocks);
  }

  /** A click on the sheet opens the matching editor. */
  function focusEditor(key: string, memberId?: string) {
    delete q('[data-lab-view="resource"]').dataset.proof;
    if (memberId && memberId !== lab.child) { lab.child = memberId; save(); draw(); }
    const target = key.startsWith('step:') ? `[data-key="text:${CSS.escape(key.slice(5))}"]` : key === 'door' ? '[data-key="door"]' : `[data-key="${key}"]`;
    const node = q('[data-lab-rail]').querySelector<HTMLElement>(target);
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.focus({ preventScroll: true });
    node.closest('.lab-block')?.classList.add('lab-pulse');
    setTimeout(() => node.closest('.lab-block')?.classList.remove('lab-pulse'), 1200);
  }

  // --- the action bar: approve · print · one-time copy
  function drawBar(p: PreparedResource, status: string) {
    const bar = q('[data-lab-bar]');
    const tooLong = lastFlagged.length > 0;
    const fp = fingerprint(p);
    const parts: HTMLElement[] = [];
    if (copy) {
      const printCopy = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, 'Print this copy');
      printCopy.addEventListener('click', () => printSheets(toPrint(p)));
      const done = el('button', { type: 'button', class: 'lab-btn' }, 'Done with the copy');
      done.addEventListener('click', () => { copy = null; draw(); toast('The copy is gone. Your plan is exactly as it was.'); });
      parts.push(printCopy, done);
    } else {
      const approve = el('button', { type: 'button', class: 'lab-btn lab-btn-primary', disabled: status === 'approved' || !p.children.length || tooLong, title: tooLong ? 'Shorten the outlined words so every sheet fits one page' : '' }, status === 'approved' ? '✓ Approved' : status === 'changed' ? 'Approve changes' : 'Approve');
      approve.addEventListener('click', () => { lab.approved = fp; save(); draw(); toast('Approved for printing. That’s about the paper only: nothing is added to your family’s plan.'); });
      const print = el('button', { type: 'button', class: 'lab-btn', disabled: !p.children.length }, 'Download and print');
      print.addEventListener('click', () => printSheets(toPrint(p)));
      const guide = el('input', { type: 'checkbox', checked: Boolean(lab.printGuide) });
      guide.addEventListener('change', () => { lab.printGuide = guide.checked; save(); });
      const guideOpt = el('label', { class: 'lab-check lab-guide-opt' }, guide, ' Include the grown-ups’ guide');
      const cp = el('button', { type: 'button', class: 'lab-link', disabled: !p.children.length }, 'Make a one-time copy');
      cp.addEventListener('click', () => { copy = clone(lab.plan); draw(); toast('One-time copy: change anything, print it, and your plan stays as it is.'); });
      parts.push(approve, print, guideOpt, cp);
    }
    bar.replaceChildren(...parts);
  }

  // ---------------------------------------------------------------- 3. the ten-minute Family Meeting

  function drawGuideView() {
    const p = prepared();
    const box = q('[data-lab-view="guide"]');
    const m = prepareMeeting(p);
    const sheet = meetingSheet(p, m);
    const width = Math.min(box.clientWidth - 32 || 600, 640);
    const print = el('button', { type: 'button', class: 'lab-btn' }, 'Print the meeting guide');
    print.addEventListener('click', () => printSheets([meetingSheet(p, m)]));
    const agreeRows = p.children.map((c) => {
      const has = lab.records.find((r) => r.memberId === c.memberId && R.skills.includes(r.skillId));
      const stage = el('select', { class: 'lab-input', 'aria-label': `Where ${c.name} starts` }, ...STAGES.map((st) => el('option', { value: st, selected: st === (c.focus ?? 'model') }, `${FOCUS_LABEL[st]} (${MAWL_LABEL[st]})`)));
      const b = el('button', { type: 'button', class: 'lab-btn lab-btn-primary', disabled: Boolean(has) }, has ? `On your plan: ${FOCUS_LABEL[has.stage ?? 'model']}` : `We agreed: ${c.name} packs the bag`);
      b.addEventListener('click', () => {
        // The engine's skill for this resource (its foundation, as the engine suggests it); never chosen by age.
        const skill = R.skills[0];
        agree(c.memberId, skill, skillById(skill)!.title, c.cue, stage.value as MawlStage);
      });
      return el('li', { class: 'lab-agree' }, dot(c.color.hex), el('strong', {}, c.name), has ? '' : stage, b);
    });
    box.replaceChildren(
      el('div', { class: 'lab-two' },
        el('div', {},
          el('p', { class: 'lab-eyebrow' }, 'Companion · ten minutes'),
          el('h2', { class: 'lab-h2' }, 'The Family Meeting that goes with it'),
          el('p', { class: 'lab-lede' }, 'The established four parts: Our Focus (2), Let’s Talk (3), Everyone’s Part (3), Let’s Practice (2). Prepared from the same plan, so everyone on a sheet has a part, and Elena gets an optional way in.'),
          print,
          el('h3', { class: 'lab-h3' }, 'Only an explicit choice creates an agreement'),
          el('p', { class: 'lab-fine' }, 'Approving or printing the resource never does. In the app this is the existing “We agreed” step, which saves a development record and its agreement together. Here it creates a sample record in this tab.'),
          el('ul', { class: 'lab-agrees' }, ...agreeRows)),
        el('div', {}, framed(sheet, width))),
    );
    fitAll(box);
  }

  // ---------------------------------------------------------------- 4. a week later

  function drawFollowView() {
    const box = q('[data-lab-view="follow"]');
    if (!lab.records.length) {
      const sample = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, 'Use a sample week: Sofia “Let them lead”, Mateo “Do it together”');
      sample.addEventListener('click', () => {
        agree(first, 'school-bag', 'Pack my backpack', 'After dinner', 'watch');
        const mateo = kids.find((k) => k.firstName === 'Mateo');
        if (mateo) agree(mateo.id, 'school-bag', 'Pack my backpack', 'After dinner', 'assist');
      });
      box.replaceChildren(el('p', { class: 'lab-eyebrow' }, 'A week later'), el('h2', { class: 'lab-h2' }, 'Nothing agreed yet'),
        el('p', { class: 'lab-lede' }, 'Follow-up starts from a family decision. Agree to it in step 1 or 3, or use a sample week.'), sample);
      return;
    }
    const plan = buildDevelopmentPlan({ household, profile, records: lab.records, today: lab.followDay });
    const ctx = prepared().ctx;
    const cards = lab.records.filter((r) => R.skills.includes(r.skillId)).map((r) => {
      const person = plan.people.find((x) => x.memberId === r.memberId);
      const name = person?.firstName ?? '';
      const step: DevelopmentStep | null = person?.step ?? null;
      const check = step?.kind === 'check-in' && step.record.id === r.id ? step as CheckInStep : null;
      const state = followState(r);
      const advice = sheetAdvice(r);
      const card = el('li', { class: 'lab-follow' },
        el('div', { class: 'lab-person' }, dot(ctx.colors[r.memberId]?.hex), el('strong', {}, name), el('span', { class: 'lab-state', 'data-state': state }, FOLLOW_LABEL[state])),
        el('p', { class: 'lab-skill' }, `${r.title} · ${FOCUS_LABEL[r.stage ?? 'model']}`),
        el('p', { class: 'lab-meta' }, el('span', { class: 'lab-k' }, 'When '), r.cue ?? '—'));
      if (check) {
        card.append(el('p', { class: 'lab-q' }, check.question.text),
          el('div', { class: 'lab-row' }, ...check.question.answers.map((a) => {
            const b = el('button', { type: 'button', class: 'lab-btn' }, a.label);
            b.addEventListener('click', () => answer(r.id, check.question.signal, a.value));
            return b;
          })));
        if (check.watchVariation) card.append(el('p', { class: 'lab-fine' }, `Try a different kind of night: ${check.watchVariation}`));
        if (check.hint) card.append(el('p', { class: 'lab-fine' }, check.hint));
      } else if (state !== 'owned') {
        card.append(el('p', { class: 'lab-fine' }, 'Checked in. The next question comes at next week’s meeting, not before.'));
      }
      card.append(el('p', { class: 'lab-advice', 'data-kind': advice.kind }, advice.text));
      const offer = resourceForStep(check ?? null, r.memberId, ctx, lab.records);
      if (offer?.open === 'smaller' || advice.kind === 'smaller') {
        const b = el('button', { type: 'button', class: 'lab-btn' }, `Print a smaller sheet for ${name}`);
        b.addEventListener('click', () => { update((s) => { if (!s.memberIds.includes(r.memberId)) s.memberIds.push(r.memberId); (s.edits[r.memberId] ??= {}).smaller = true; }); openResourceFor(r.memberId); });
        card.append(b);
      }
      if (r.stage === 'watch' && r.status === 'active') {
        const hand = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, `Hand it over to ${name}`);
        hand.addEventListener('click', () => decide(r.id, 'launch'));
        card.append(hand, el('p', { class: 'lab-fine' }, 'Doing it on their own is progress. Handing it over is a separate choice you make, when you’re ready.'));
      }
      if (r.status === 'active' && r.stage !== 'model') {
        const back = el('button', { type: 'button', class: 'lab-link' }, 'Step back a little');
        back.addEventListener('click', () => decide(r.id, STAGES[Math.max(0, STAGES.indexOf(r.stage!) - 1)]));
        card.append(back);
      }
      const p = prepared({ ...freshState(R, [r.memberId]), edits: { [r.memberId]: advice.kind === 'smaller' ? { smaller: true } : {} } });
      if (p.children[0]) card.append(el('div', { class: 'lab-follow-thumb' }, framed(childSheet(p, p.children[0]), 120), el('p', { class: 'lab-fine' }, advice.kind === 'retire' ? 'Their sheet now, without the grown-up line.' : 'The sheet as it would print now.')));
      return card;
    });
    const later = el('button', { type: 'button', class: 'lab-link' }, 'Another week later →');
    later.addEventListener('click', () => { const d = new Date(`${lab.followDay}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); lab.followDay = d.toISOString().slice(0, 10); save(); draw(); });
    const reset = el('button', { type: 'button', class: 'lab-link' }, 'Start the sample over');
    reset.addEventListener('click', () => { lab.records = []; lab.followDay = WEEK_LATER; save(); draw(); });
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, `Weekly Family Meeting · Let’s Talk · ${new Date(`${lab.followDay}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`),
      el('h2', { class: 'lab-h2' }, 'How did it go?'),
      el('p', { class: 'lab-lede' }, 'One question per child, at the weekly meeting. No daily tracking. The questions and the advice come from the real engine reading the family’s development records; the answers here are saved only in this tab.'),
      el('ol', { class: 'lab-follows' }, ...cards),
      el('div', { class: 'lab-row' }, later, reset),
    );
    for (const s of box.querySelectorAll<HTMLElement>('.rr-sheet')) { s.style.transform = 'none'; fitSheet(s); s.style.transform = `scale(${120 / 816})`; }
  }

  function answer(id: string, signal: DevelopmentRecord['lastSignal'], value: CheckValue) {
    const r = lab.records.find((x) => x.id === id);
    if (!r) return;
    r.lastSignal = signal; r.lastValue = value; r.lastCheckInOn = lab.followDay; r.revision++;
    r.history.push({ decision: 'check-in', fromStage: r.stage, toStage: r.stage, fromStatus: r.status, toStatus: r.status, signal, value, variationPracticed: false, decidedAt: lab.followDay });
    save(); draw();
  }

  function decide(id: string, stage: MawlStage) {
    const r = lab.records.find((x) => x.id === id);
    if (!r) return;
    const from = { stage: r.stage, status: r.status };
    r.stage = stage; r.status = stage === 'launch' ? 'launched' : 'active'; r.revision++;
    r.history.push({ decision: stage === 'launch' ? 'advance' : 'step-back', fromStage: from.stage, toStage: stage, fromStatus: from.status, toStatus: r.status, variationPracticed: false, decidedAt: lab.followDay });
    save(); draw();
    if (stage === 'launch') toast('It’s theirs now. Ready for Tomorrow won’t be suggested for them again.');
  }

  // ---------------------------------------------------------------- 5. side by side

  function drawCompareView() {
    const box = q('[data-lab-view="compare"]');
    const both = prepared({ ...freshState(R, kids.filter((k) => ['Sofia', 'Mateo'].includes(k.firstName)).map((k) => k.id)), focus: Object.fromEntries(kids.map((k) => [k.id, k.firstName === 'Sofia' ? 'watch' : k.firstName === 'Mateo' ? 'assist' : null])) as Record<string, MawlStage | null> }, []);
    const W = 260;
    const existing = [
      ['March · Our Family Rhythm', '/images/club/lab/compare-march.webp'],
      ['September · Habit Cards', '/images/club/lab/compare-september.webp'],
      ['October · Daily Reset (front)', '/images/club/lab/compare-october-front.webp'],
      ['October · parent back', '/images/club/lab/compare-october-back.webp'],
    ].map(([label, src]) => el('figure', { class: 'lab-fig' }, el('img', { src, alt: `${label}, Rivera sample`, width: W, height: Math.round(W * 1056 / 816), loading: 'lazy' }), el('figcaption', {}, label)));
    const ours = [...both.children.map((c) => [`Ready for Tomorrow · ${c.name}, ${c.age}`, childSheet(both, c)] as const), ['Ready for Tomorrow · grown-ups’ guide', guideSheet(both, prepareGuide(both))] as const]
      .map(([label, sheet]) => el('figure', { class: 'lab-fig' }, framed(sheet, W), el('figcaption', {}, label)));
    const [s, m] = both.children;
    const diff = s && m ? el('table', { class: 'lab-diff' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, el('span', { class: 'sr-only' }, 'What changes')), el('th', {}, `${s.name}, ${s.age}`), el('th', {}, `${m.name}, ${m.age}`))),
      el('tbody', {}, ...([
        ['Wording', 'Ages 9–12: a few more steps', 'Ages 6–8: pictures first, two across'],
        ['Steps', printedSteps(s).map((x) => x.chip).join(' · '), printedSteps(m).map((x) => x.chip).join(' · ')],
        ['From the family page', printedSteps(s).filter((x) => x.when).map((x) => `${x.chip} (${x.when})`).join('') || '—', printedSteps(m).filter((x) => x.when).map((x) => x.chip).join('') || '—'],
        ['Starting point (chosen)', FOCUS_LABEL[s.focus!], FOCUS_LABEL[m.focus!]],
        ['Line under the cue', s.support ?? '—', m.support ?? '—'],
        ['Finished when', s.finished, m.finished],
        ['If tomorrow is different', s.different ?? '—', m.different ?? '—'],
        ['Door card', s.doorCard ? 'Yes' : '—', m.doorCard ? 'Yes' : '—'],
        ['Marker color', s.color.label, m.color.label],
      ] as const).map(([k, a, b]) => el('tr', {}, el('th', {}, k), el('td', {}, a), el('td', {}, b))))) : el('span');
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Design check'),
      el('h2', { class: 'lab-h2' }, 'Alongside March, September and October'),
      el('p', { class: 'lab-lede' }, 'The existing sheets are captured from their Club pages with the same Rivera sample (unchanged). Ready for Tomorrow uses the same sage family, serif titles, hand-drawn illustrations, cue panel, finish box and member colors.'),
      el('div', { class: 'lab-grid' }, ...existing, ...ours),
      el('h2', { class: 'lab-h2' }, 'Two children, two sheets'),
      el('p', { class: 'lab-lede' }, 'What changes between Sofia and Mateo, all from known information or an explicit choice. Their names are the smallest difference.'),
      diff,
    );
    for (const sh of box.querySelectorAll<HTMLElement>('.rr-sheet')) { sh.style.transform = 'none'; fitSheet(sh); sh.style.transform = `scale(${W / 816})`; }
  }


  // ---------------------------------------------------------------- 6. right-sized supports (blueprint §16–17)

  const situationOf = (id: string): Situation => ((lab.situations ??= {})[id] ??= { stage: null, need: null, step: null, existing: [] });
  const sampleRecord = (id: string, st: Situation): DevelopmentRecord | null => st.stage ? ({
    id: `situation-${id}`, memberId: id, skillId: R.skills[0], title: 'Pack my backpack', stage: st.stage, status: st.stage === 'launch' ? 'launched' : 'active',
    cue: 'After dinner', variationsPracticed: 0, category: 'school-prep', agreementLive: true, libraryVersion: 1, revision: 1, history: [],
  }) : null;
  const twoKids = () => kids.filter((k) => ['Sofia', 'Mateo'].includes(k.firstName)).map((k) => k.id);
  /** Each child prepared with the stage the family chose in this view. */
  function situationPlan() {
    const ids = twoKids();
    const records = ids.map((id) => sampleRecord(id, situationOf(id))).filter((r): r is DevelopmentRecord => Boolean(r));
    return prepared({ ...freshState(R, ids), focus: {} }, records);
  }
  /** The physical items a choice produces, drawn from the same plan. */
  function itemsFor(p: PreparedResource, c: PreparedChild, choice: SupportChoice): { label: string; node: HTMLElement; size: 'full' | 'quarter' | 'eighth' | 'card' }[] {
    const out: { label: string; node: HTMLElement; size: 'full' | 'quarter' | 'eighth' | 'card' }[] = [];
    for (const k of choice.supports) {
      if (k === 'routine-chart') out.push({ label: 'Routine Chart · full sheet', node: childSheet(p, c), size: 'full' });
      if (k === 'habit-card') out.push({ label: choice.gap === 'finish' ? 'Habit Card with its “Done when” · quarter sheet' : 'Habit Card · quarter sheet', node: habitCard(p, c, { emphasis: choice.gap === 'finish' ? 'done' : undefined }), size: 'quarter' });
      if (k === 'checkpoint') out.push({ label: 'Checkpoint Reminder · eighth sheet', node: checkpointCard(p, c, choice.step), size: 'eighth' });
      if (k === 'place-cues') out.push({ label: 'Environmental Cue · eighth sheet', node: placeCue(p, c, 0), size: 'eighth' });
      if (k === 'responsibility-card' && choice.card) out.push({ label: `Your Responsibility Card #${choice.card.deckId} (physical, 4 × 6 in)`, node: deckCard(choice.card.deckId, choice.card.title), size: 'card' });
    }
    return out;
  }
  function deckCard(deckId: number, title: string) {
    return el('div', { class: 'lab-deck', role: 'img', 'aria-label': `Responsibility Card: ${title}` },
      el('img', { src: cardIllustration({ deckId, title, skillId: null }), alt: '' }),
      el('strong', {}, title.replace(/ \(.*\)$/, '')),
      el('span', {}, 'The physical card. Its steps aren’t shown here.'));
  }
  /** Draw an item at a common scale (a full sheet 816px wide → `fullW`), so sizes compare honestly. */
  function scaled(node: HTMLElement, size: 'full' | 'quarter' | 'eighth' | 'card', fullW: number) {
    const k = fullW / 816;
    // A physical card stays legible: never drawn smaller than 120px wide (its real size is noted in the caption).
    if (size === 'card') { const kk = Math.max(k, 120 / 384); node.style.width = `${4 * 96 * kk}px`; node.style.height = `${6 * 96 * kk}px`; return node; }
    const w = size === 'full' ? 816 : 408, h = size === 'full' ? 1056 : size === 'quarter' ? 528 : 264;
    const holder = el('div', { class: 'rr-sheet lab-loose', 'data-format': 'cards' }, node);
    holder.style.cssText = `width:${w}px;height:${h}px;padding:0;display:block`;
    const box = el('div', { class: 'lab-frame' }, size === 'full' ? node : holder);
    box.style.width = `${w * k}px`; box.style.height = `${h * k}px`;
    const inner = size === 'full' ? node : holder;
    inner.style.transform = `scale(${k})`; inner.style.transformOrigin = 'top left'; inner.style.position = 'absolute';
    return box;
  }

  function drawSupportsView() {
    const box = q('[data-lab-view="supports"]');
    const p = situationPlan();
    const columns = p.children.map((c) => {
      const st = situationOf(c.memberId);
      const choice = chooseSupport({ resource: R, child: c, record: c.record, need: st.need, forgottenStep: st.step, existing: st.existing });
      const set = (f: (x: Situation) => void) => { f(st); save(); draw(); };
      const stage = el('select', { class: 'lab-input', 'aria-label': `What ${c.name}’s family agreed` },
        el('option', { value: '', selected: !st.stage }, 'Nothing agreed yet'),
        ...STAGES.map((x) => el('option', { value: x, selected: st.stage === x }, x === 'launch' ? 'Handed over: it’s theirs' : `Agreed: ${FOCUS_LABEL[x]}`)));
      stage.addEventListener('change', () => set((x) => { x.stage = (stage.value || null) as MawlStage | null; }));
      const needs = el('div', { class: 'lab-options', role: 'radiogroup', 'aria-label': NEED_QUESTION },
        ...[{ id: null as Need | null, label: 'Not asked yet' }, ...NEEDS].map((n) => {
          const b = el('button', { type: 'button', role: 'radio', class: 'lab-option', 'aria-checked': String(st.need === n.id) }, el('strong', {}, n.label));
          b.addEventListener('click', () => set((x) => { x.need = n.id; }));
          return b;
        }));
      const stepPick = st.need === 'one-thing' ? (() => {
        const sel = el('select', { class: 'lab-input', 'aria-label': 'Which one?' }, ...printedSteps(c).map((s) => el('option', { value: s.id, selected: s.id === choice.step }, s.text)));
        sel.addEventListener('change', () => set((x) => { x.step = sel.value; }));
        return el('label', { class: 'lab-fine' }, 'Which one?', sel);
      })() : '';
      const existing = el('div', { class: 'lab-row' }, ...(['habit-card', 'routine-chart'] as SupportKind[]).map((k) => {
        const cb = el('input', { type: 'checkbox', checked: st.existing.includes(k) });
        cb.addEventListener('change', () => set((x) => { x.existing = cb.checked ? [...x.existing, k] : x.existing.filter((y) => y !== k); }));
        return el('label', { class: 'lab-check' }, cb, ` Already has a ${SUPPORT_LABEL[k].split(' (')[0]}`);
      }));
      const outcome = { skill: 'Skill: knowing how', habit: 'Habit: remembering and starting', ownership: 'Ownership: noticing, finishing, checking' } as const;
      const purpose = { teaching: 'Teaching support: temporary', ongoing: 'Ongoing habit support', 'family-system': 'Permanent family system' } as const;
      const items = itemsFor(p, c, choice);
      const result = el('section', { class: 'lab-result', 'aria-live': 'polite' },
        el('p', { class: 'lab-eyebrow' }, 'Recommended'),
        el('p', { class: 'lab-result-title' }, choice.supports.map((k) => k === 'responsibility-card' && choice.card ? `Responsibility Card “${choice.card.title.replace(/ \(.*\)$/, '')}”` : SUPPORT_LABEL[k]).join(' + ')),
        el('ul', { class: 'lab-why' }, ...choice.why.map((w) => el('li', {}, w))),
        el('dl', { class: 'lab-dl' },
          ...(choice.outcome ? [el('dt', {}, 'Works on'), el('dd', {}, outcome[choice.outcome])] : []),
          ...(choice.purpose ? [el('dt', {}, 'Kind'), el('dd', {}, purpose[choice.purpose])] : []),
          ...(choice.placement ? [el('dt', {}, 'Place it'), el('dd', {}, choice.placement)] : []),
          el('dt', {}, 'Review'), el('dd', {}, choice.review)),
        items.length ? el('div', { class: 'lab-items' }, ...items.map((it) => el('figure', { class: 'lab-fig' }, scaled(it.node, it.size, 220), el('figcaption', {}, it.label)))) : el('p', { class: 'lab-nothing' }, 'Nothing to print.'),
      );
      return el('section', { class: 'lab-situation' },
        el('div', { class: 'lab-person' }, dot(c.color.hex), el('strong', {}, `${c.name}, ${c.age}`)),
        el('h3', { class: 'lab-h3' }, 'Where things stand'), stage,
        el('h3', { class: 'lab-h3' }, NEED_QUESTION), el('p', { class: 'lab-fine' }, 'Asked only for this job, only if it helps. Skipping it is fine.'), needs, stepPick,
        existing, result);
    });
    const presets: [string, () => void][] = [
      ['Mateo is learning the steps', () => { const m = situationOf(kids.find((k) => k.firstName === 'Mateo')!.id); Object.assign(m, { stage: 'assist', need: null, step: null, existing: [] }); }],
      ['Sofia knows how, forgets to start', () => Object.assign(situationOf(first), { stage: 'watch', need: 'forgets-to-start', step: null, existing: [] })],
      ['Sofia forgets her soccer things', () => Object.assign(situationOf(first), { stage: 'watch', need: 'one-thing', step: null, existing: [] })],
      ['Sofia owns it', () => Object.assign(situationOf(first), { stage: 'launch', need: null, step: null, existing: ['habit-card'] })],
    ];
    const printAll = el('button', { type: 'button', class: 'lab-btn lab-btn-primary' }, 'Print what’s recommended');
    printAll.addEventListener('click', () => printSheets(recommendedSheets(p)));
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Ready for Tomorrow, reconsidered'),
      el('h2', { class: 'lab-h2' }, 'The smallest support that fits the gap'),
      el('p', { class: 'lab-lede' }, 'One resource definition, one family, different needs. Each recommendation comes from what the family agreed or told us, never from age alone. When nothing says what gets in the way, nothing is printed.'),
      el('div', { class: 'lab-row lab-presets' }, ...presets.map(([label, f]) => { const b = el('button', { type: 'button', class: 'lab-chip' }, label); b.addEventListener('click', () => { f(); save(); draw(); }); return b; })),
      el('div', { class: 'lab-situations' }, ...columns),
      el('div', { class: 'lab-row' }, printAll, el('span', { class: 'lab-fine' }, 'Small cards for both children share sheets: one Letter page holds four Habit Cards or eight reminders.')),
    );
    fitAll(box);
  }

  /** Everything recommended, with small cards grouped onto as few Letter sheets as possible. */
  function recommendedSheets(p: PreparedResource) {
    const full: HTMLElement[] = [], quarter: HTMLElement[] = [], eighth: HTMLElement[] = [];
    for (const c of p.children) {
      const st = situationOf(c.memberId);
      const choice = chooseSupport({ resource: R, child: c, record: c.record, need: st.need, forgottenStep: st.step, existing: st.existing });
      for (const it of itemsFor(p, c, choice)) (it.size === 'full' ? full : it.size === 'quarter' ? quarter : it.size === 'eighth' ? eighth : []).push(it.node);
    }
    const sheets = [...full];
    for (let i = 0; i < quarter.length; i += 4) sheets.push(cardSheet(quarter.slice(i, i + 4), 'quarter', 'Habit Cards'));
    for (let i = 0; i < eighth.length; i += 8) sheets.push(cardSheet(eighth.slice(i, i + 8), 'eighth', 'Reminders'));
    return sheets;
  }

  // ---------------------------------------------------------------- 7. the toolkit (blueprint §18)

  function toolkitSheets() {
    const p = prepared({ ...freshState(R, twoKids()), focus: {} }, []);
    const [s, m] = p.children;
    const soccer = printedSteps(s).find((x) => x.id.startsWith('activity'))?.id;
    return {
      routine: childSheet(p, m),
      habit: cardSheet([habitCard(p, s), habitCard(p, m), habitCard(p, s, { emphasis: 'done' })], 'quarter', 'Habit Cards'),
      reminders: cardSheet([checkpointCard(p, s, soccer), checkpointCard(p, m, 'homework'), placeCue(p, s, 0), placeCue(p, m, 0), placeCue(p, s, 1), placeCue(p, m, 2)], 'eighth', 'Checkpoint Reminders and cues'),
    };
  }

  function drawToolkitView() {
    const box = q('[data-lab-view="toolkit"]');
    const W = 300;
    const t = toolkitSheets();
    const actual = Boolean(lab.actualSize);
    const tile = (title: string, size: string, status: string, body: HTMLElement | string, note: string, print?: HTMLElement) => {
      const b = el('figure', { class: 'lab-tool' }, el('div', { class: 'lab-tool-art' }, body), el('figcaption', {},
        el('p', { class: 'lab-eyebrow' }, `${size} · ${status}`), el('p', { class: 'lab-tool-title' }, title), el('p', { class: 'lab-fine' }, note)));
      if (print) { const btn = el('button', { type: 'button', class: 'lab-link' }, 'Print this sheet'); btn.addEventListener('click', () => printSheets([print.cloneNode(true) as HTMLElement])); b.querySelector('figcaption')!.append(btn); }
      return b;
    };
    const img = (src: string, alt: string) => el('img', { src, alt, width: W, height: Math.round(W * 1056 / 816), loading: 'lazy', class: 'lab-capture' });
    const c = cardForSkill('school-bag')!;
    const tiles = [
      tile('Routine Chart', 'Full sheet', 'Built (Ready for Tomorrow, August)', framed(t.routine, W), 'A sequence of related steps in one moment. For a child still learning the order. Teaching support: retire or shrink to a Habit Card once it sticks.', t.routine),
      tile('Habit Card, with its definition of done', 'Quarter sheet, 4 per page', 'Built (this prototype; September’s card language)', framed(t.habit, W), 'One cue, one action, “Done when”. The third card shows the “stops short” version: the finish standard is the card’s focus, so no separate Definition of Done Card is needed.', t.habit),
      tile('Checkpoint Reminder and cues where it happens', 'Eighth sheet, 8 per page', 'Built (this prototype)', framed(t.reminders, W), 'Top: the one thing that gets forgotten (Sofia’s soccer things, Mon & Wed nights). Below: small cues that mark where things live. Environmental Cues and Checkpoints share one eighth-sheet format.', t.reminders),
      tile('Family Rhythm Chart', 'Full sheet', 'Exists (March; Welcome Family Rhythm)', img('/images/club/lab/compare-march.webp', 'March, Our Family Rhythm'), 'Everyone’s part around shared cues. The permanent family system: a new shared job is added here, not on a new chart. A Teamwork Station is one moment of it on a half sheet (proposed, not built).'),
      tile('Responsibility Card', '4 × 6 in physical card', 'Exists (paid product; 21 illustrations in the repo)', deckCard(c.deckId, c.title), 'Teaches a practical skill. Recommended whenever the gap is “knowing how” and a card covers the skill. Its steps stay off the website.'),
      tile('Family Habit Builder', 'Full sheet', 'Exists (HabitBuilder.astro, at /club/tools/habit-builder only)', el('div', { class: 'lab-tool-text' }, el('strong', {}, 'Problem → cue → who → done → practice card'), el('span', {}, 'The standalone, no-app way to set up and review a habit. Proposed: publish it on the public site and restyle its card to these tokens.')), 'The free pathway’s backbone (blueprint §19).'),
    ];
    const toggle = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(actual) }, 'Show one Habit Card at actual size');
    toggle.addEventListener('click', () => { lab.actualSize = !actual; save(); draw(); });
    const p = prepared({ ...freshState(R, twoKids()), focus: {} }, []);
    const actualCard = actual ? el('div', { class: 'lab-actual' }, el('p', { class: 'lab-fine' }, 'At 100% browser zoom on a typical screen this is close to the printed size: 4.25 × 5.5 in.'), (() => { const h = el('div', { class: 'rr-sheet', 'data-format': 'cards' }, habitCard(p, p.children[0])); h.style.cssText = 'width:4.25in;height:5.5in;padding:0;display:block;border:1px dashed #CFCAC3'; h.firstElementChild!.setAttribute('style', 'width:408px;height:528px'); return h; })()) : '';
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'One toolkit, a few formats'),
      el('h2', { class: 'lab-h2' }, 'The physical toolkit, consolidated'),
      el('p', { class: 'lab-lede' }, 'Every format below uses the same tokens: Gelasio and Montserrat, the sage family, member colors, the hand-drawn illustrations, US Letter with straight cuts. Nine proposed formats become six: Definition of Done is part of the Habit Card; Environmental Cue and Checkpoint share the eighth sheet; Teamwork Station is a half-sheet view of the Family Rhythm.'),
      el('div', { class: 'lab-row' }, toggle), actualCard,
      el('div', { class: 'lab-tools' }, ...tiles),
    );
    fitAll(box);
  }


  // ---------------------------------------------------------------- 8. Room Reset: one responsibility, five problems

  function drawRoomView() {
    const box = q('[data-lab-view="room"]');
    const plan = prepareResource({ resource: roomReset, household: parker.household, profile: parker.profile ?? null, month: '2027-01', records: [], state: freshState(roomReset, [ANDREW]) });
    const andrew = plan.children[0];
    const owned = { id: 'room-owned', memberId: ANDREW, skillId: 'floor', title: 'Room Reset', stage: 'launch' as const, status: 'launched' as const, variationsPracticed: 0, category: 'cleaning', agreementLive: true, libraryVersion: 1, revision: 1, history: [] };
    const cases: [string, string, Parameters<typeof chooseSupport>[0]][] = [
      ['Doesn’t know how to tidy the room', 'skill', { resource: roomReset, child: andrew, record: null, need: 'learning-how' }],
      ['Knows how, forgets to start', 'habit', { resource: roomReset, child: andrew, record: null, need: 'forgets-to-start' }],
      ['Starts, doesn’t finish', 'finish', { resource: roomReset, child: andrew, record: null, need: 'stops-short' }],
      ['Always forgets one thing: the hamper', 'one-thing', { resource: roomReset, child: andrew, record: null, need: 'one-thing', forgottenStep: 'hamper' }],
      ['Does it independently', 'owned', { resource: roomReset, child: andrew, record: owned, need: null, existing: ['habit-card'] }],
    ];
    const q1 = questionFor(roomReset, andrew.name);
    const ask = el('section', { class: 'lab-ask' },
      el('p', { class: 'lab-eyebrow' }, 'The one question, when it matters'),
      el('p', { class: 'lab-ask-q' }, q1.text),
      el('div', { class: 'lab-row' }, ...q1.answers.map((a) => { const b = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(lab.roomAnswer === a.gap) }, a.label); b.addEventListener('click', () => { lab.roomAnswer = a.gap; save(); draw(); }); return b; }),
        (() => { const b = el('button', { type: 'button', class: 'lab-link' }, 'Skip'); b.addEventListener('click', () => { lab.roomAnswer = null; save(); draw(); }); return b; })()),
      el('p', { class: 'lab-fine' }, lab.roomAnswer ? 'The matching column is the recommendation. Nothing is printed until you choose to.' : 'Skipped or not asked: no column is chosen, and nothing is printed. The app doesn’t guess.'));
    const cols = cases.map(([label, gap, input]) => {
      const choice = chooseSupport(input);
      const items = itemsFor(plan, andrew, choice);
      const chosen = lab.roomAnswer === gap;
      const promise = choice.supports.map(promiseOf).filter(Boolean)[0];
      return el('section', { class: `lab-case${chosen ? ' is-chosen' : ''}` },
        el('p', { class: 'lab-eyebrow' }, label),
        el('p', { class: 'lab-result-title' }, choice.supports.map((k) => (k === 'responsibility-card' && choice.card ? `Card #${choice.card.deckId}` : SUPPORT_LABEL[k].split(' (')[0])).join(' + ')),
        promise ? el('p', { class: 'lab-promise' }, `“${promise}”`) : '',
        el('ul', { class: 'lab-why' }, ...choice.why.slice(1).map((w) => el('li', {}, w))),
        choice.placement ? el('p', { class: 'lab-fine' }, el('strong', {}, 'Place it: '), choice.placement) : '',
        items.length ? el('div', { class: 'lab-items' }, ...items.map((it) => el('figure', { class: 'lab-fig' }, scaled(it.node, it.size, 190), el('figcaption', {}, it.label)))) : el('p', { class: 'lab-nothing' }, 'Nothing new to print.'));
    });
    const print = el('button', { type: 'button', class: 'lab-btn' }, 'Print Andrew’s Habit Card (quarter sheet)');
    print.addEventListener('click', () => printSheets([cardSheet([habitCard(plan, andrew)], 'quarter', 'Habit Card')]));
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Room Reset · Andrew, 8 · prototype Parker family'),
      el('h2', { class: 'lab-h2' }, 'One responsibility, five different problems'),
      el('p', { class: 'lab-lede' }, 'Prepared from the family page: Andrew is 8, Jen would like him to keep his room picked up, mornings start after breakfast. The definition of done is a test Andrew can do himself: “I can walk to my bed without stepping on anything.” Cards are named by the titles we hold; their contents aren’t shown.'),
      ask, el('div', { class: 'lab-cases' }, ...cols), el('div', { class: 'lab-row' }, print));
    for (const sh of box.querySelectorAll<HTMLElement>('.rr-sheet')) { const t = sh.style.transform; sh.style.transform = 'none'; fitSheet(sh); sh.style.transform = t; }
  }

  // ---------------------------------------------------------------- 9. After-Dinner Kitchen Team: an update, not a chart

  function riveraRhythm(): RhythmState { return { v: 3, profile: familySnapshot(profile)!, month: MONTH }; }
  const rhythmMembers = () => household.members as never;
  function rhythmList(state: RhythmState, highlight: Set<string>) {
    const v = rhythmView(state, rhythmMembers(), household.preferences as never);
    return el('div', { class: 'lab-rhythm' }, ...v.moments.filter((m) => m.enabled).map((m) => el('section', {},
      el('p', { class: 'lab-rhythm-m' }, m.title, el('span', {}, ` · ${m.cue}`)),
      el('ul', {}, ...m.parts.map((r) => el('li', { class: highlight.has(`${r.owners[0]?.name}|${r.title}`) ? 'is-new' : '' }, dot(r.owners[0]?.color.hex), `${r.owners.map((o) => o.name).join(', ')} · ${r.title}`))))));
  }
  function drawKitchenView() {
    const box = q('[data-lab-view="kitchen"]');
    const members = rhythmMembers(), prefs = household.preferences as never;
    const before = riveraRhythm();
    const { state: after, changes } = proposeTeam(before, members, prefs, kitchenTeam);
    const current = lab.kitchenAccepted ? after : before;
    const added = new Set(changes.filter((c) => c.kind === 'added').map((c) => `${c.who}|${c.title}`));
    const moment = teamMoment(current, members, prefs, kitchenTeam);
    const half = moment ? teamSheet(kitchenTeam, moment, 'The Rivera family') : el('p', {}, 'No After Dinner moment yet.');
    const accept = el('button', { type: 'button', class: 'lab-btn lab-btn-primary', disabled: Boolean(lab.kitchenAccepted) }, lab.kitchenAccepted ? '✓ Added to your Family Rhythm (this tab)' : 'Update our Family Rhythm');
    accept.addEventListener('click', () => { lab.kitchenAccepted = true; save(); draw(); toast('Your Family Rhythm now has everyone’s part after dinner. The half sheet replaces your old After Dinner card.'); });
    const undo = el('button', { type: 'button', class: 'lab-link', hidden: !lab.kitchenAccepted }, 'Undo');
    undo.addEventListener('click', () => { lab.kitchenAccepted = false; save(); draw(); });
    const print = el('button', { type: 'button', class: 'lab-btn' }, 'Print the half sheet');
    print.addEventListener('click', () => printSheets([cardSheet([teamSheet(kitchenTeam, teamMoment(current, members, prefs, kitchenTeam)!, 'The Rivera family')], 'half', 'Kitchen team')]));
    const sheet = el('div', { class: 'rr-sheet rr-cards', 'data-format': 'cards', 'data-size': 'half' }, el('div', { class: 'rr-cell' }, half));
    sheet.style.cssText = 'width:816px;height:528px;display:block;padding:0';
    const k = Math.min(1, (box.clientWidth - 32 || 700) / 816);
    const frame = el('div', { class: 'lab-frame' }, sheet);
    frame.style.width = `${816 * k}px`; frame.style.height = `${528 * k}px`;
    sheet.style.transform = `scale(${k})`; sheet.style.transformOrigin = 'top left'; sheet.style.position = 'absolute';
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'After-Dinner Kitchen Team · Rivera sample'),
      el('h2', { class: 'lab-h2' }, 'Everyone’s part, in the rhythm you already have'),
      el('p', { class: 'lab-lede' }, 'Not a new chart and not new data: the team proposes rows for the After Dinner moment of the Riveras’ existing Family Rhythm (the March and Welcome engine), keeps every part that’s already there, and gives everyone without one a part that fits their age. The half sheet is a view of that one moment for the kitchen.'),
      el('div', { class: 'lab-two' },
        el('div', {},
          el('h3', { class: 'lab-h3' }, 'What changes'),
          el('ul', { class: 'lab-changes' }, ...changes.map((c) => el('li', { class: `is-${c.kind}` }, el('strong', {}, c.kind === 'added' ? '+ Added ' : c.kind === 'kept' ? 'Kept ' : ''), c.who ? `${c.who} · ${c.title}` : c.title, c.done ? el('em', {}, ` (done when ${c.done})`) : ''))),
          el('div', { class: 'lab-row' }, accept, undo),
          el('h3', { class: 'lab-h3' }, lab.kitchenAccepted ? 'Your Family Rhythm, updated' : 'Your Family Rhythm today'),
          rhythmList(current, lab.kitchenAccepted ? added : new Set()),
          el('p', { class: 'lab-fine' }, 'Home after this: still one Family Rhythm. The half sheet in the kitchen replaces itself when the rhythm changes; nothing accumulates.')),
        el('div', {}, frame, el('div', { class: 'lab-row' }, print))));
  }

  // ---------------------------------------------------------------- 10. Eight weeks

  const ANSWERS: [Answer, string][] = [['none', 'No answer'], ['strong', 'Usually'], ['partial', 'Sometimes'], ['not-yet', 'Rarely']];
  const EVENTS: [FamilyEvent, string][] = [['none', '—'], ['hand-over', 'Hand it over'], ['step-back', 'Step back'], ['pause', 'Pause the family'], ['resume', 'Resume'], ['schedule-change', 'Schedule changed'], ['disagree', 'We see it differently'], ['decline', 'Not this suggestion'], ['request', 'Asked for help']];
  function drawWeeksView() {
    const box = q('[data-lab-view="weeks"]');
    const sim = (lab.sim ??= { id: SCENARIOS[0].id, overrides: [] });
    const sc = SCENARIOS.find((s) => s.id === sim.id) ?? SCENARIOS[0];
    const weeks = runScenario(sc, sim.overrides);
    const pick = el('div', { class: 'lab-row lab-presets' }, ...SCENARIOS.map((s) => { const b = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(s.id === sc.id) }, s.title); b.addEventListener('click', () => { lab.sim = { id: s.id, overrides: [] }; save(); draw(); }); return b; }));
    const set = (w: number, member: string, patch: Partial<WeekInput>) => { const o = (sim.overrides[w] ??= {}); o[member] = { ...o[member], ...patch }; save(); draw(); };
    const rows = weeks.map((wk, wi) => {
      const controls = wk.children.map((c) => {
        const ans = el('select', { class: 'lab-mini', 'aria-label': `Week ${wk.week}: how did ${c.name}’s go?` }, ...ANSWERS.map(([v, l]) => el('option', { value: v, selected: c.input.answer === v }, l)));
        ans.addEventListener('change', () => set(wi, c.key, { answer: ans.value as Answer }));
        const evt = el('select', { class: 'lab-mini', 'aria-label': `Week ${wk.week}: anything happen?` }, ...EVENTS.map(([v, l]) => el('option', { value: v, selected: c.input.event === v }, l)));
        evt.addEventListener('change', () => set(wi, c.key, { event: evt.value as FamilyEvent }));
        const askEl = c.decision.ask ? el('label', { class: 'lab-fine' }, c.decision.ask.text, (() => {
          const sel = el('select', { class: 'lab-mini' }, el('option', { value: '' }, 'Skip'), ...c.decision.ask!.answers.map((a) => el('option', { value: a.gap }, a.label)));
          sel.addEventListener('change', () => { const g = sel.value; set(Math.min(wi + 1, weeks.length - 1), c.key, { need: g ? NEEDS.find((n) => n.gap === g)!.id : null }); });
          return sel;
        })()) : '';
        return el('div', { class: 'lab-wk-child' }, el('div', { class: 'lab-person' }, dot(p0colors[c.memberId]), el('strong', {}, c.name), el('span', { class: 'lab-state', 'data-state': c.follow }, c.followLabel)),
          el('div', { class: 'lab-row lab-wk-controls' }, ans, evt), askEl,
          el('p', { class: 'lab-wk-decision', 'data-action': c.decision.action }, el('strong', {}, c.decision.headline), ` · ${c.decision.why[0]}`));
      });
      const col = (label: string, items: string[], empty: string) => el('div', { class: 'lab-wk-col' }, el('span', { class: 'lab-k' }, label), items.length ? el('ul', {}, ...items.map((t) => el('li', {}, t))) : el('p', { class: 'lab-fine' }, empty));
      return el('li', { class: `lab-wk${wk.quiet ? ' is-quiet' : ''}${wk.paused ? ' is-paused' : ''}` },
        el('div', { class: 'lab-wk-head' }, el('strong', {}, `Week ${wk.week}`), el('span', { class: 'lab-fine' }, new Date(`${wk.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })), wk.paused ? el('span', { class: 'lab-state' }, 'Paused') : '', wk.quiet ? el('span', { class: 'lab-quiet' }, 'Nothing new. That’s the system working.') : ''),
        el('div', { class: 'lab-wk-kids' }, ...controls),
        el('div', { class: 'lab-wk-cols' },
          col('Family Meeting', wk.meeting, 'Nothing to discuss.'),
          col('Today', wk.today, 'Nothing on Today.'),
          col('Printed', wk.printed, 'Nothing.'),
          col('Stays up', wk.stays, '—'),
          col('Comes down', wk.retired, '—')));
    });
    const reset = el('button', { type: 'button', class: 'lab-link' }, 'Back to the scenario’s answers');
    reset.addEventListener('click', () => { sim.overrides = []; save(); draw(); });
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Eight weeks of family development'),
      el('h2', { class: 'lab-h2' }, 'The engine works itself out of a job'),
      el('p', { class: 'lab-lede' }, 'Pick a scenario, then change any week’s answer or event and watch the decisions follow. The answers are starting guesses, not a script: they include silence, setbacks and disagreement. Every decision is the real rule set; nothing here is saved.'),
      pick, el('p', { class: 'lab-honest' }, el('strong', {}, sc.summary), ` ${sc.honest}`), outcomePanel(sc, weeks), reset,
      el('ol', { class: 'lab-weeks' }, ...rows));
  }
  function outcomePanel(sc: (typeof SCENARIOS)[number], weeks: ReturnType<typeof runScenario>) {
    const o = outcomes(sc, weeks);
    const cell = (k: string, v: string, ok?: boolean) => el('div', { class: `lab-out${ok === false ? ' is-bad' : ''}` }, el('span', { class: 'lab-k' }, k), el('strong', {}, v));
    return el('section', { class: 'lab-outcomes', 'aria-label': 'Developmental outcomes' },
      cell('What a parent sees, week by week', o.involvement.join(' · ')),
      cell('Change, first 3 weeks → last 3', `${o.involvementChange > 0 ? '+' : ''}${o.involvementChange}`),
      cell('Independence', o.independence.map((i) => `${i.name}: ${i.from} → ${i.to}`).join('; ')),
      cell('Printed / taken down', `${o.printed} / ${o.retired}`),
      cell('Most printables per child', String(o.peakPerChild), o.peakPerChild <= 2),
      cell('Quiet weeks', `${o.quietWeeks} of ${weeks.length}`),
      cell('Working supports removed', String(o.workingRemoved), o.workingRemoved === 0),
      cell('Pause or capacity broken', String(o.pauseViolations + o.capacityViolations), o.pauseViolations + o.capacityViolations === 0));
  }
  const p0colors: Record<string, string> = {};
  for (const h of [household, parker.household]) { const v = prepareResource({ resource: roomReset, household: h, profile: null, month: MONTH, records: [], state: freshState(roomReset, []) }); for (const [id, c] of Object.entries(v.ctx.colors)) p0colors[id] = c.hex; }

  // ---------------------------------------------------------------- 11. Through the year: one living Family Rhythm

  function yearSteps() {
    return walkYear({ household, profile, start: riveraRhythm(), year: 2027, accept: lab.yearDecline ? Object.fromEntries(Object.entries(lab.yearDecline).map(([m, d]) => [m, !d])) : undefined });
  }
  function seasonSheets(step: SeasonStep): HTMLElement[] {
    const members = rhythmMembers(), prefs = household.preferences as never;
    if (step.kit.team && step.print.length) { const m = teamMoment(step.rhythm, members, prefs, step.kit.team); return m ? [cardSheet([teamSheet(step.kit.team, m, 'The Rivera family')], 'half', step.kit.team.sheet.title)] : []; }
    if (step.habitCards?.length) {
      // Up to two children: each gets the card and its finish-line twin; more: one card each, four to a sheet.
      const cards = step.habitCards.flatMap((c) => step.habitCards!.length <= 2 ? [habitCard(c.plan, c.plan.children[0]), habitCard(c.plan, c.plan.children[0], { emphasis: 'done' })] : [habitCard(c.plan, c.plan.children[0])]);
      return Array.from({ length: Math.ceil(cards.length / 4) }, (_, i) => cardSheet(cards.slice(i * 4, i * 4 + 4), 'quarter', 'Habit Cards'));
    }
    if (step.wholeJobs?.length) {
      const ctx = rhythmView(step.rhythm, members, prefs).ctx;
      const people = ctx.people.map((p) => ({ id: p.id, name: p.name, color: ctx.colors[p.id] }));
      return [cardSheet([wholeJobsSheet(step.wholeJobs, people, 'The Rivera family')], 'half', 'Our whole jobs')];
    }
    return [];
  }
  function drawYearView() {
    const box = q('[data-lab-view="year"]');
    const steps = yearSteps();
    const at = Math.min(lab.yearStep ?? 0, steps.length);
    const stops = ['Welcome', ...steps.map((s) => new Date(2027, s.kit.month - 1, 1).toLocaleString('en-US', { month: 'long' }))];
    const pick = el('div', { class: 'lab-row lab-presets', role: 'group', 'aria-label': 'Month' }, ...stops.map((label, i) => { const b = el('button', { type: 'button', class: 'lab-chip', 'aria-pressed': String(i === at) }, label); b.addEventListener('click', () => { lab.yearStep = i; save(); draw(); }); return b; }));
    const homeNow = at === 0 ? [{ label: 'Our Family Rhythm', size: 'full' }] : steps[at - 1].home;
    const monthNo = at === 0 ? 0 : steps[at - 1].kit.month;
    const tally = el('section', { class: 'lab-outcomes', 'aria-label': 'What is up at home' },
      el('div', { class: 'lab-out' }, el('span', { class: 'lab-k' }, 'Up at home, consolidated'), el('strong', {}, String(homeNow.length))),
      el('div', { class: 'lab-out' }, el('span', { class: 'lab-k' }, 'Up at home, live curriculum'), el('strong', {}, String(livePiecesBy(monthNo)))),
      el('div', { class: 'lab-out' }, el('span', { class: 'lab-k' }, 'What’s up'), el('strong', {}, homeNow.map((h) => h.label).join(' · '))));
    let detail: HTMLElement;
    if (at === 0) {
      detail = el('div', {}, el('p', { class: 'lab-lede' }, 'The Riveras start the year with the Welcome Family Rhythm: their moments, everyone’s part. Step through the kits to see each one change that rhythm, or print into a slot that already exists, instead of adding a sheet.'), rhythmList(riveraRhythm(), new Set()));
    } else {
      const step = steps[at - 1];
      const declined = Boolean(lab.yearDecline?.[step.kit.month]);
      const toggle = el('button', { type: 'button', class: 'lab-link' }, declined ? 'Accept this month after all' : 'Not this month');
      toggle.addEventListener('click', () => { lab.yearDecline = { ...lab.yearDecline, [step.kit.month]: !declined }; save(); draw(); });
      const added = new Set(step.changes.filter((c) => c.kind === 'added').map((c) => `${c.who}|${c.title}`));
      const sheets = seasonSheets(step);
      const print = el('button', { type: 'button', class: 'lab-btn', disabled: !sheets.length }, sheets.length ? 'Print this month' : 'Nothing to print');
      print.addEventListener('click', () => printSheets(seasonSheets(step)));
      const list = (label: string, items: string[], empty: string) => el('div', {}, el('h3', { class: 'lab-h3' }, label), items.length ? el('ul', { class: 'lab-why' }, ...items.map((t) => el('li', {}, t))) : el('p', { class: 'lab-fine' }, empty));
      const preview = sheets.map((sh) => {
        const half = sh.getAttribute('data-size') !== 'quarter';
        const h = half ? 528 : 1056; sh.style.cssText = `width:816px;height:${h}px;display:block;padding:0`;
        const k = Math.min(1, (box.clientWidth / 2 - 24 || 420) / 816);
        const frame = el('div', { class: 'lab-frame' }, sh);
        frame.style.width = `${816 * k}px`; frame.style.height = `${h * k}px`;
        sh.style.transform = `scale(${k})`; sh.style.transformOrigin = 'top left'; sh.style.position = 'absolute';
        return frame;
      });
      detail = el('div', {},
        el('p', { class: 'lab-result-title' }, step.kit.title),
        el('p', { class: 'lab-promise' }, `Purpose, kept: ${step.kit.purpose}`),
        el('p', { class: 'lab-fine' }, `No longer printed on its own: ${step.kit.replaces}.`),
        step.note ? el('p', { class: 'lab-honest' }, step.note) : '',
        el('div', { class: 'lab-two' },
          el('div', {},
            step.changes.length ? el('div', {}, el('h3', { class: 'lab-h3' }, 'What changes in the rhythm'), el('ul', { class: 'lab-changes' }, ...step.changes.map((c) => el('li', { class: `is-${c.kind}` }, el('strong', {}, c.kind === 'added' ? '+ Added ' : c.kind === 'kept' ? 'Kept ' : ''), c.who ? `${c.who} · ${c.title}` : c.title)))) : '',
            step.wholeJobs?.length ? el('p', { class: 'lab-fine' }, `${step.wholeJobs.length} whole jobs from November’s own engine, adults included. They are the family’s agreements (the November page already saves them); the half sheet is a view, not a new list.`) : '',
            list('Printed this month', step.print.map((p) => `${p.label} (${p.size})`), 'Nothing.'),
            list('Comes down', step.replaced.map((p) => `${p.label}: replaced by this month’s print`), 'Nothing.'),
            step.changes.length ? el('div', {}, el('h3', { class: 'lab-h3' }, 'The rhythm after this month'), rhythmList(step.rhythm, added)) : '',
            el('div', { class: 'lab-row' }, print, toggle)),
          el('div', { class: 'lab-year-preview' }, ...preview)));
    }
    box.replaceChildren(
      el('p', { class: 'lab-eyebrow' }, 'Seasonal curriculum, consolidated (prototype; live months unchanged)'),
      el('h2', { class: 'lab-h2' }, 'One living Family Rhythm through the year'),
      el('p', { class: 'lab-lede' }, 'Each kit keeps its own purpose and season. What changes is where its work lands: March and October update the family’s one rhythm, September prints Habit Cards from the shared component for the habits already on it, and November shows the family’s whole jobs as a half sheet. Each print fills a slot and replaces what was in it.'),
      pick, tally, detail,
      el('p', { class: 'lab-fine' }, `The six formats: ${Object.values(FORMATS).map((f) => `${f.name}: “${f.promise}”`).join(' · ')}`));
  }

  // ---------------------------------------------------------------- printing: exactly one Letter page per sheet

  function printSheets(nodes: HTMLElement[]) {
    let host = document.getElementById('rr-print');
    host?.remove();
    host = el('div', { id: 'rr-print' }, ...nodes);
    document.body.append(host);
    for (const n of nodes) { n.style.transform = 'none'; fitSheet(n); }
    nodes.at(-1)?.setAttribute('data-plan-sheet-end', '');
    const imgs = [...host.querySelectorAll('img')].map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null); })));
    Promise.all(imgs).then(() => { document.documentElement.classList.add('rr-printing'); window.print(); });
  }
  window.addEventListener('afterprint', () => { document.documentElement.classList.remove('rr-printing'); document.getElementById('rr-print')?.remove(); });
  // Expose for the print QA script (scripts/e2e/responsibility-print-qa.mjs).
  (window as unknown as { __rrPrintSet: (which: string) => number }).__rrPrintSet = (which: string) => {
    const p = prepared();
    const kit = which.startsWith('toolkit-') ? toolkitSheets() : null;
    const nodes = which === 'meeting' ? [meetingSheet(p, prepareMeeting(p))]
      : kit ? [kit[which.slice(8) as keyof typeof kit]]
      : which === 'recommended' ? recommendedSheets(situationPlan())
      : which === 'room-habit' ? (() => { const rp = prepareResource({ resource: roomReset, household: parker.household, profile: parker.profile ?? null, month: '2027-01', records: [], state: freshState(roomReset, [ANDREW]) }); const a = rp.children[0]; return [cardSheet([habitCard(rp, a), habitCard(rp, a, { emphasis: 'done' })], 'quarter', 'Room Reset Habit Cards'), cardSheet([checkpointCard(rp, a, 'hamper'), placeCue(rp, a, 0), placeCue(rp, a, 1), placeCue(rp, a, 2)], 'eighth', 'Room Reset reminders')]; })()
      : which === 'room-chart' ? (() => { const rp = prepareResource({ resource: roomReset, household: parker.household, profile: parker.profile ?? null, month: '2027-01', records: [], state: freshState(roomReset, [ANDREW]) }); return [childSheet(rp, rp.children[0])]; })()
      : which.startsWith('season-') ? (() => { const st = yearSteps().find((x) => x.kit.month === Number(which.slice(7))); return st ? seasonSheets(st) : []; })()
      : which === 'kitchen' ? (() => { const st = proposeTeam(riveraRhythm(), rhythmMembers(), household.preferences as never, kitchenTeam).state; const m = teamMoment(st, rhythmMembers(), household.preferences as never, kitchenTeam)!; return [cardSheet([teamSheet(kitchenTeam, m, 'The Rivera family'), teamSheet(kitchenTeam, m, 'The Rivera family')], 'half', 'Kitchen team')]; })()
      : which === 'plan-children' ? toPrint(p)
      : sheetsOf(p, false).map((s) => s.node);
    const host = el('div', { id: 'rr-print' }, ...nodes);
    document.getElementById('rr-print')?.remove();
    document.body.append(host);
    for (const n of nodes) { n.style.transform = 'none'; fitSheet(n); }
    nodes.at(-1)?.setAttribute('data-plan-sheet-end', '');
    document.documentElement.classList.add('rr-printing');
    return nodes.length;
  };

  // ---------------------------------------------------------------- small things

  function dot(hex?: string) {
    const d = el('span', { class: 'lab-dot', 'aria-hidden': 'true' });
    if (hex) d.style.background = hex;
    return d;
  }
  let toastTimer = 0;
  function toast(text: string) {
    const t = q('[data-lab-toast]');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { t.hidden = true; }, 4200);
  }

  function draw(opts: { rail?: boolean } = {}) {
    for (const b of nav.querySelectorAll<HTMLButtonElement>('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === lab.view));
    for (const v of root.querySelectorAll<HTMLElement>('[data-lab-view]')) v.hidden = v.dataset.labView !== lab.view;
    root.dataset.view = lab.view;
    if (lab.view === 'meeting') drawMeetingView();
    if (lab.view === 'resource') { if (opts.rail !== false) railDrawn = false; drawResourceView(); }
    if (lab.view === 'guide') drawGuideView();
    if (lab.view === 'follow') drawFollowView();
    if (lab.view === 'compare') drawCompareView();
    if (lab.view === 'supports') drawSupportsView();
    if (lab.view === 'toolkit') drawToolkitView();
    if (lab.view === 'room') drawRoomView();
    if (lab.view === 'kitchen') drawKitchenView();
    if (lab.view === 'weeks') drawWeeksView();
    if (lab.view === 'year') drawYearView();
    root.dataset.ready = '';
  }
  let resizeTimer = 0;
  new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => draw({ rail: false }), 120); }).observe(q('[data-lab-preview]'));
  draw();
}
