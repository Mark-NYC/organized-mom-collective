/**
 * The Household Intelligence Lab (docs/intelligence/EVALUATION_PLAN.md → Lab): a private review tool, never product UI.
 *
 * Pick a household (twins, changed circumstances, a quiet week, the same family after 1, 6 or all weeks of history) and
 * where answers come from:
 *   - Deterministic engine only: V21 exactly as it ships today
 *   - Saved AI answers (replay): previously generated, validated answers from evals/intel/cache. No calls, no cost.
 *   - Scripted stand-in (NOT AI): rehearses the whole pipeline before any live inference
 * The household is shown on the ACTUAL V21 Today and Family Meeting components (two phones side by side to compare),
 * with every suggestion's "Why?", the rubric grades, each AI task's validity, and the patterns code accepted or rejected.
 * Advance simulated time: the same household on a later day (the evaluation's checkpoints have saved answers), to see
 * a held item surface when its preparation window opens. Grades are rubric v2: anticipation, timing and delivery over
 * every checkpoint (src/lib/intel/eval/timeline.ts).
 * Live inference never happens here: it is an explicit command (scripts/intel-eval.mjs … --live).
 */
import { useEffect, useMemo, useState } from 'react';
import { fingerprint, type TaskName } from '../../../supabase/functions/_shared/intel/tasks';
import { DEFAULT_TIERS } from '../../../supabase/functions/_shared/intel/provider';
import { runEngine, type Answer, type EngineResult } from '../../lib/intel/engine';
import { standIn } from '../../lib/intel/eval/standin';
import { CONTRASTS, LONGITUDINAL, RUBRICS as TUNED_RUBRICS, WORLDS as TUNED } from '../../lib/intel/eval/worlds';
import { HELDOUT, HELDOUT_RUBRICS } from '../../lib/intel/eval/heldout';
import { recsFromRules } from '../../lib/intel/eval/grade';
import { atDay, type Checkpoint } from '../../lib/intel/eval/timeline';
import { checkpointsV4 } from '../../lib/intel/eval/scoring';
import { generateUnseen, UNSEEN_DAYS } from '../../lib/intel/eval/unseen';
import type { Rubric } from '../../lib/intel/eval/worlds';
// The unseen evaluation households (generated from the sealed seed, shown only after their evaluation).
import unseenSeed from '../../../evals/intel/unseen/SEED?raw';
import { adaptationOf, gradeV3, type V3Grade } from '../../lib/intel/eval/scoring';
import { addDays } from '../../lib/calendar/recurrence';
import { engineView, withEngine } from '../../lib/intel/view';
import { memberColors } from '../../data/club/family-colors';
import type { V16State } from '../../lib/v16/model';
import type { World } from '../../lib/intel/world';
import Meeting from '../v16/Meeting';
import TodayV21 from '../v21/TodayV21';
import type { Ctx, Route } from '../v16/shared';

type Source = 'rules' | 'replay' | 'standin';
const SOURCES: [Source, string][] = [['rules', 'Deterministic engine only (V21 today)'], ['replay', 'Saved AI answers (replay, no cost)'], ['standin', 'Scripted stand-in (NOT AI)']];

// Saved answers (synthetic households only), bundled at build time. Empty until the first approved live run.
const SAVED = import.meta.glob('../../../evals/intel/cache/*.json', { eager: true, import: 'default' }) as Record<string, { fingerprint: string; output: { result: unknown; valid: boolean } }>;
const cache = new Map(Object.values(SAVED).map((e) => [e.fingerprint, e]));

function answerFor(source: Source): Answer {
  return async (task: TaskName, input, household) => {
    if (source === 'standin') return { output: standIn(task, input), source: 'standin' };
    if (source !== 'replay') return null;
    const hit = cache.get(await fingerprint(task, DEFAULT_TIERS.cheap, input, household));
    return hit?.output?.valid ? { output: hit.output.result, source: 'replay' } : null;
  };
}

const UNSEEN = generateUnseen(String(unseenSeed).trim());
const WORLDS: Record<string, () => World> = { ...TUNED, ...HELDOUT, ...Object.fromEntries(UNSEEN.flatMap((u) => [[u.id, u.world], [`${u.id}-nomem`, u.noMemory]])) };
const RUBRICS: Record<string, Rubric> = { ...TUNED_RUBRICS, ...HELDOUT_RUBRICS, ...Object.fromEntries(UNSEEN.flatMap((u) => [[u.id, u.rubric], [`${u.id}-nomem`, { ...u.rubric, world: `${u.id}-nomem` }]])) };
/** The simulated days of a household, exactly as the evaluation ran it. */
const daysFor = (id: string) => (id.startsWith('unseen-') ? (id.endsWith('-nomem') ? [0, 4] : UNSEEN_DAYS) : checkpointsV4(WORLDS[id](), RUBRICS[id]));
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = (w: World, n: number) => { const d = addDays(w.today, n); return `${WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${d.slice(5)} (day ${n})`; };

interface Run { world: World; day: number; result: EngineResult | null; state: V16State; graded: V3Grade }

/**
 * A household over its checkpoint days, exactly as the evaluation runs it: patterns found on day 0 carry through that
 * week, and what reached Today is remembered from day to day (so nothing is repeated unless it is due).
 */
const timelines = new Map<string, Promise<{ days: Map<number, { world: World; result: EngineResult | null }>; graded: V3Grade }>>();
function timeline(id: string, source: Source) {
  const k = `${id}:${source}`;
  if (!timelines.has(k)) timelines.set(k, (async () => {
    const w0 = WORLDS[id]();
    const days = new Map<number, { world: World; result: EngineResult | null }>();
    const cps: Checkpoint[] = [];
    let shown: Record<string, string> = {}, hypotheses: EngineResult['hypotheses'] | undefined;
    for (const day of daysFor(id)) {
      const world = atDay(w0, day);
      if (source === 'rules') { const rr = recsFromRules(world); days.set(day, { world, result: null }); cps.push({ day, delivered: rr, anticipated: rr }); continue; }
      const result = await runEngine(world, answerFor(source), { ...(day && day < 7 && hypotheses ? { hypotheses } : {}), shown });
      shown = result.shown;
      if (!day) hypotheses = result.hypotheses;
      days.set(day, { world, result });
      cps.push({ day, delivered: result.recs, anticipated: result.runs.flatMap((t) => t.recs) });
    }
    return { days, graded: gradeV3(w0, RUBRICS[id], cps) };
  })());
  return timelines.get(k)!;
}
async function compute(id: string, source: Source, day: number): Promise<Run> {
  const t = await timeline(id, source);
  const at = t.days.get(day) ?? { world: atDay(WORLDS[id](), day), result: null };
  const { world, result } = at;
  return { world, day, result, graded: t.graded, state: result ? withEngine(world.state, engineView(world, result, source === 'replay' ? 'replay' : 'standin')) : world.state };
}

export default function LabApp() {
  const [left, setLeft] = useState('twin-a');
  const [right, setRight] = useState('twin-b');
  const [source, setSource] = useState<Source>(cache.size ? 'replay' : 'standin');
  const [route, setRoute] = useState<'today' | 'meeting'>('today');
  const [day, setDay] = useState(0);
  // The simulated days with saved answers: both households' checkpoints (other days fall back to the deterministic engine).
  const days = useMemo(() => [...new Set([left, right].flatMap(daysFor))].sort((a, b) => a - b), [left, right]);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [summary, setSummary] = useState<{ rules: Record<string, number>; engine: Record<string, number>; contrasts: { desc: string; pass: number; total: number }[] } | null>(null);

  useEffect(() => { let live = true; Promise.all([compute(left, source, day), compute(right, source, day)]).then(([a, b]) => { if (live) setRuns({ [left]: a, [right]: b }); }); return () => { live = false; }; }, [left, right, source, day]);
  useEffect(() => {
    let live = true;
    (async () => {
      const ids = Object.keys(WORLDS);
      const rules: Record<string, number> = {}, engine: Record<string, number> = {}, grades: Record<string, V3Grade> = {};
      for (const id of ids) { const g = (await timeline(id, source)).graded; grades[id] = g; engine[id] = g.score; rules[id] = (await timeline(id, 'rules')).graded.score; }
      const contrasts = CONTRASTS.map((c) => { const xs = adaptationOf(grades[c.a], grades[c.b], c.expect); return { desc: c.desc, pass: xs.filter((x) => x.pass).length, total: xs.length }; });
      if (live) setSummary({ rules, engine, contrasts });
    })();
    return () => { live = false; };
  }, [source]);

  return (
    <div className="v21-stage lab-stage" data-lab>
      <header className="lab-bar" aria-label="Lab controls (not part of the app)">
        <p className="lab-title">Household Intelligence Lab <span>synthetic households only · nothing is sent anywhere</span></p>
        <div className="lab-controls">
          <label>Answers<select value={source} onChange={(e) => setSource(e.target.value as Source)} data-lab-source>{SOURCES.map(([v, l]) => <option key={v} value={v} disabled={v === 'replay' && !cache.size}>{l}{v === 'replay' && !cache.size ? ' · none saved yet' : ''}</option>)}</select></label>
          <label>Left<select value={left} onChange={(e) => setLeft(e.target.value)} data-lab-left>{Object.keys(WORLDS).map((id) => <option key={id} value={id}>{WORLDS[id]().label}</option>)}</select></label>
          <label>Right<select value={right} onChange={(e) => setRight(e.target.value)} data-lab-right>{Object.keys(WORLDS).map((id) => <option key={id} value={id}>{WORLDS[id]().label}</option>)}</select></label>
          <label>Simulated day<select value={day} onChange={(e) => setDay(Number(e.target.value))} data-lab-day>{days.map((n) => <option key={n} value={n}>{dayLabel(WORLDS[left](), n)}</option>)}</select></label>
          <button type="button" className="lab-step" onClick={() => setDay(days.find((n) => n > day) ?? day)} disabled={!days.some((n) => n > day)} data-lab-advance>Advance →</button>
          <div className="lab-seg" role="group" aria-label="Screen">
            <button type="button" aria-pressed={route === 'today'} onClick={() => setRoute('today')} data-lab-route="today">Today</button>
            <button type="button" aria-pressed={route === 'meeting'} onClick={() => setRoute('meeting')} data-lab-route="meeting">Family Meeting</button>
          </div>
        </div>
        {source === 'standin' && <p className="lab-warn" data-lab-standin>Scripted stand-in: fixed logic over the context packs, used to rehearse the pipeline. It is not AI and is not evidence of model quality.</p>}
        {source === 'replay' && <p className="lab-note">Saved answers from the evaluation ({cache.size}). A household or task without one falls back to the deterministic engine.</p>}
      </header>

      <div className="lab-pair">
        {[left, right].map((id, i) => { const r = runs[id]; return r ? <Phone key={`${i}:${id}:${source}:${route}:${r.day}`} run={r} route={route} /> : <div key={i} className="lab-loading" aria-busy="true" />; })}
      </div>

      {summary && (
        <section className="lab-panel" data-lab-summary>
          <h2>Quality against the rubrics (scoring v3: six dimensions over simulated time)</h2>
          <table><thead><tr><th>Household</th><th>Deterministic engine</th><th>{SOURCES.find((s) => s[0] === source)![1]}</th></tr></thead>
            <tbody>{Object.keys(WORLDS).map((id) => <tr key={id}><td>{WORLDS[id]().label}</td><td>{pct(summary.rules[id])}</td><td>{source === 'rules' ? '·' : pct(summary.engine[id])}</td></tr>)}</tbody></table>
          <p className="lab-small">Same week, different families, and changed circumstances: {summary.contrasts.map((c) => `${c.desc} ${c.pass}/${c.total}`).join(' · ')}</p>
          <p className="lab-small">Longitudinal (same family, more history): {LONGITUDINAL.map((id) => pct(summary.engine[id] ?? summary.rules[id])).join(' → ')}</p>
        </section>
      )}
      <div className="lab-pair">{[left, right].map((id, i) => runs[id] && <Details key={i} run={runs[id]} />)}</div>
    </div>
  );
}

function Phone({ run, route }: { run: Run; route: 'today' | 'meeting' }) {
  const [s, setS] = useState<V16State>(() => (route === 'meeting' ? { ...run.state, meeting: { ...run.state.meeting, step: 1, started: true } } : run.state));
  const w = run.world;
  const people = w.household.members;
  const ctx: Ctx = useMemo(() => ({
    look: 'v17', gen: 21, s, set: (f) => setS((x) => f(x)), today: w.today, monday: w.monday, household: w.household, colors: memberColors(w.household),
    names: Object.fromEntries(people.map((m) => [m.id, m.firstName])), people, kids: new Set(people.filter((m) => m.kind === 'child').map((m) => m.id)), club: null,
    go: (_r: Route) => {},
  }), [s, w, people]);
  return (
    <div className="lab-col" data-lab-world={w.id}>
      <p className="lab-col-head">{w.label}</p>
      <div className="v16 family-brand v17 v18 v21 v21-phone" data-look="v21" data-theme="brown" data-v16 data-route={route}>
        <header className="v16-header"><div className="v16-header-inner"><span className="v21-wordmark">organized<em>family.</em></span></div></header>
        <main className="v16-main">{route === 'today' ? <TodayV21 ctx={ctx} /> : <Meeting ctx={ctx} />}</main>
      </div>
    </div>
  );
}

function Details({ run }: { run: Run }) {
  const g = run.graded, d = g.dims, r = g.restraint;
  const mark = (x: V3Grade['results'][number]) => (x.kind === 'must-not' ? (x.pass ? '✓' : '✗') : x.pass ? '✓' : x.useful ? '½' : '✗');
  return (
    <section className="lab-panel" data-lab-details={run.world.id}>
      <h2>{run.world.label}: {pct(g.score)}</h2>
      <p className="lab-small" data-lab-dims>Useful {pct(d.usefulness)} · personalized {pct(d.personalization ?? undefined)} · grounded {pct(d.grounding)} · on time {pct(d.timing)} · restraint {pct(d.restraint)} · checkpoints: days {g.checkpoints.join(', ')}</p>
      <ul className="lab-list">{g.results.map((x) => <li key={x.id} data-pass={x.pass}><b>{mark(x)}</b> {x.desc}{x.window ? ` · window day ${x.window.from}–${x.window.due}` : ''}{!x.knowable ? ' · not knowable yet' : ''}<span>{x.why}</span></li>)}</ul>
      <p className="lab-small">Today by day: {Object.entries(r.todayByDay).map(([k, n]) => `day ${k}: ${n}`).join(' · ')} (at most {r.maxToday}) {r.budgetOk ? '✓' : '✗ over budget'} · duplicates {r.duplicates} · repeated {r.repeats} · too early {r.early}{g.speculative ? ` · speculative ${g.speculative}` : ''}</p>
      {g.examples.duplicates.length > 0 && <p className="lab-small" data-lab-dups>Duplicates: {g.examples.duplicates.join(' · ')}</p>}
      {run.result && run.result.held.length > 0 && <p className="lab-small" data-lab-held>Held for later on this day: {run.result.held.map((h) => h.text || `${h.type} ${h.need ?? ''}`).join(' · ')}</p>}
      {run.result && <>
        <h3>AI tasks</h3>
        <ul className="lab-list">{run.result.runs.map((t, i) => <li key={i} data-valid={t.valid}><b>{t.valid ? '✓' : '✗'}</b> {t.task} · {t.label}<span>{t.source ?? 'no answer'} · {JSON.stringify(t.pack.input).length} chars{t.reason && t.reason !== 'no-answer' ? ` · rejected: ${t.reason}` : ''}</span></li>)}</ul>
        {run.result.hypotheses.length > 0 && <>
          <h3>Patterns (re-tested by code)</h3>
          <ul className="lab-list">{run.result.hypotheses.map((h, i) => <li key={i} data-pass={h.supported}><b>{h.supported ? '✓' : '✗'}</b> {h.phrase}<span>{h.why}</span></li>)}</ul>
        </>}
      </>}
    </section>
  );
}

const pct = (x: number | undefined) => (x == null ? '·' : `${Math.round(x * 100)}%`);
