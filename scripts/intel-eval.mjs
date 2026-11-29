#!/usr/bin/env node
/**
 * Progressive evaluation of the Household Intelligence Engine (docs/intelligence/EVALUATION_PLAN.md). Synthetic only.
 *
 *   node scripts/intel-eval.mjs plan                  every phase's requests, cached vs new, worst-case cost. No network.
 *   node scripts/intel-eval.mjs run <phase>           replay: grade from saved answers. No network, no cost.
 *   node scripts/intel-eval.mjs run <phase> --live    send ONLY uncached requests to the gateway, then grade.
 *   … --live --cap-actual                           spend up to what the gateway's cap leaves (an approved actual amount)
 *   node scripts/intel-eval.mjs status                where the $5.00 stands (asks the gateway).
 *
 * Phases (each needs the previous one's gate):
 *   A         API validation: one small request per task (the smallest household), cheap model
 *   B         the scenario suite: every household through all eight tasks, cheap model; graded on recommendation
 *             quality (rubrics, twins, changed circumstances, longitudinal, restraint), beside the deterministic engine
 *   escalate  the strong model ONLY for tasks where the cheap one fell meaningfully short in B, only on those households
 *   C         classification at scale (50 households, generic cache) and the held-out households, when authored
 *
 * B and C are graded with rubric v2 (src/lib/intel/eval/timeline.ts): each household is run at simulated checkpoint days
 * (the opening and due day of every preparation window) and scored on anticipation, timing and delivery. The original
 * one-snapshot Phase B result is kept, locked, in evals/intel/results/B-v1-locked.json.
 *
 * Spending is capped three times: this script's per-phase worst case (before sending), the gateway's checks, and the
 * database's $5.00 total. Over a ceiling or what's left: nothing is sent and an approval request is written.
 * The gateway is the isolated local one (scripts/intel-gateway-local.mjs) or the deployed function; INTEL_INFER_URL.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url);
const { WORLDS: TUNED, CONTRASTS, LONGITUDINAL, MEMORY_STAGES, RUBRICS: TUNED_RUBRICS } = await jiti.import('../src/lib/intel/eval/worlds.ts');
const { HELDOUT, HELDOUT_RUBRICS } = await jiti.import('../src/lib/intel/eval/heldout.ts');
const WORLDS = { ...TUNED, ...HELDOUT };
const RUBRICS = { ...TUNED_RUBRICS, ...HELDOUT_RUBRICS };
// The independent, unseen set (phase U): generated from the sealed seed; nothing about it is printed before grading.
const { generateUnseen, UNSEEN_DAYS } = await jiti.import('../src/lib/intel/eval/unseen.ts');
const SEED_FILE = 'evals/intel/unseen/SEED';
const UNSEEN = existsSync(SEED_FILE) ? generateUnseen(readFileSync(SEED_FILE, 'utf8').trim()) : [];
for (const u of UNSEEN) { WORLDS[u.id] = u.world; WORLDS[`${u.id}-nomem`] = u.noMemory; RUBRICS[u.id] = u.rubric; RUBRICS[`${u.id}-nomem`] = { ...u.rubric, world: `${u.id}-nomem` }; }
const { runEngine } = await jiti.import('../src/lib/intel/engine.ts');
const { grade, contrast, recsFromRules } = await jiti.import('../src/lib/intel/eval/grade.ts');
const { standIn } = await jiti.import('../src/lib/intel/eval/standin.ts');
const { atDay, checkpointsFor, gradeTimeline } = await jiti.import('../src/lib/intel/eval/timeline.ts');
const { gradeV3, adaptationOf, checkpointsV4 } = await jiti.import('../src/lib/intel/eval/scoring.ts');
const { TASKS, TASK_NAMES, fingerprint } = await jiti.import('../supabase/functions/_shared/intel/tasks.ts');
const { DEFAULT_TIERS, estimateMicroUsd } = await jiti.import('../supabase/functions/_shared/intel/provider.ts');
const { generateHouseholds } = await jiti.import('../src/lib/intel/synthetic.ts');
const E = await jiti.import('../src/lib/intel/eval/evaluate.ts');

const CACHE = process.env.INTEL_CACHE_DIR ?? 'evals/intel/cache';
const RESULTS = process.env.INTEL_RESULTS_DIR ?? 'evals/intel/results';
const LOG = process.env.INTEL_EVAL_LOG ?? 'docs/intelligence/EVAL_LOG.md';
const APPROVAL = process.env.INTEL_APPROVAL_FILE ?? 'docs/intelligence/EVAL_APPROVAL_REQUEST.md';
/** Worst-case ceilings per phase (micro-USD). Together well inside the approved $5.00. */
const CEILING = { A: 20_000, B: 300_000, escalate: 750_000, C: 100_000, U: 600_000 }; // worst cases; actual spend is capped by the gateway (--cap-actual)
/**
 * Gates (EVALUATION_PLAN.md → Gates; scoring v3, src/lib/intel/eval/scoring.ts). The quiet week must be perfect, and a
 * duplicate anywhere is a failure. Memory is judged across households, not per checkpoint: more relevant memory must
 * improve personalization (and not lower overall quality), and an obsolete routine must not be followed.
 */
const GATE = { validRate: 0.9, gainOverRules: 0.2, contrasts: 0.7, escalateBelow: 0.8, escalateGain: 0.15, quiet: 1, usefulness: 0.8, personalization: 0.7, grounding: 0.9, timing: 0.7, restraint: 0.9 };
const TIMELINE = new Set(['B', 'C', 'escalate', 'U']);
/** The days a phase simulates for one household (day 0 only for A). */
// Unseen: fixed days (Monday, Tuesday, Friday) with memory; Monday and Friday for the no-memory twin.
const daysOf = (p, id) => (p === 'U' ? (id.endsWith('-nomem') ? [0, 4] : UNSEEN_DAYS) : TIMELINE.has(p) ? checkpointsV4(WORLDS[id](), RUBRICS[id]) : [0]);

const usd = (m) => `$${(m / 1e6).toFixed(m < 10_000 ? 4 : 2)}`;
const pct = (x) => (x == null ? 'n/a' : `${Math.round(x * 100)}%`);
const [cmd = 'plan', phase, ...flags] = process.argv.slice(2);
const live = flags.includes('--live');
const modelOf = (tier) => (tier === 'strong' ? process.env.INTEL_MODEL_STRONG ?? DEFAULT_TIERS.strong : process.env.INTEL_MODEL_CHEAP ?? DEFAULT_TIERS.cheap);

mkdirSync(CACHE, { recursive: true }); mkdirSync(RESULTS, { recursive: true });
const cache = new Map(readdirSync(CACHE).filter((f) => f.endsWith('.json')).map((f) => { const e = JSON.parse(readFileSync(join(CACHE, f), 'utf8')); return [e.fingerprint, e]; }));
const remember = (e) => { cache.set(e.fingerprint, e); writeFileSync(join(CACHE, `${e.fingerprint}.json`), `${JSON.stringify(e, null, 2)}\n`); };

// ---------------------------------------------------------------- answers: cache, then (only with --live) the gateway
const sent = [], misses = [];
async function gateway(body) {
  const res = await fetch(process.env.INTEL_INFER_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-intel-eval': process.env.INTEL_EVAL_SECRET }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
function answerer(tiers, allowLive, run) {
  return async (task, input, household) => {
    const tier = tiers[task] ?? 'cheap', model = modelOf(tier);
    const fp = await fingerprint(task, model, input, household);
    const hit = cache.get(fp);
    if (hit) return { output: hit.output.result, source: 'replay' };
    if (!allowLive) { misses.push({ task, tier, model, input, household }); return null; }
    const { status, body } = await gateway({ task, tier, input, household, live: true, run });
    sent.push({ task, status, cost: body.cost_micro_usd ?? 0, list: body.list_cost_micro_usd ?? 0, reserved: body.reserved_micro_usd ?? 0, latency: body.latency_ms ?? null, usage: body.usage ?? null,
      outside: !!body.outside_bounds, valid: body.valid ?? null, reason: body.reason ?? body.error ?? null });
    if (body.outside_bounds) console.error(`  ${task}: usage OUTSIDE the provable bounds (${JSON.stringify(body.usage)} vs ${JSON.stringify(body.bounds)}): stopping is required`);
    if (status === 402) throw Object.assign(new Error('budget'), { body });
    if (status !== 200 || body.result === undefined) { console.error(`  ${household} ${task}: ${status} ${body.error ?? ''} ${body.detail ?? ''}`); return null; }
    remember({ fingerprint: body.fingerprint, task, model: body.model, prompt_version: body.prompt_version, household, scope: body.cache_scope, input, output: { result: body.result, valid: body.valid, reason: body.reason ?? null },
      usage: body.usage, cost_micro_usd: body.cost_micro_usd ?? 0, list_cost_micro_usd: body.list_cost_micro_usd ?? 0, reserved_micro_usd: body.reserved_micro_usd ?? 0, latency_ms: body.latency_ms ?? null, at: new Date().toISOString() });
    if (body.fingerprint !== fp) console.warn(`  fingerprint mismatch (${task}): prompt or model changed?`);
    return { output: body.result, source: 'live' };
  };
}

// ---------------------------------------------------------------- what a phase asks
function phaseWorlds(p, prior) {
  if (p === 'A') return ['twin-b']; // the one household that exercises every task (one request each)
  if (p === 'B') return Object.keys(TUNED); // the scenario suite (held-out households are phase C)
  if (p === 'C') return Object.keys(HELDOUT);
  if (p === 'U') return UNSEEN.flatMap((u) => [u.id, `${u.id}-nomem`]);
  if (p === 'escalate') return prior.B ? Object.keys(prior.B.worlds).filter((id) => prior.B.worlds[id].score < GATE.escalateBelow) : [];
  return [];
}
function phaseTiers(p, prior) {
  if (p !== 'escalate' || !prior.B) return {};
  return Object.fromEntries((prior.B.escalate ?? []).map((t) => [t, 'strong']));
}
/** Every request a phase would make (discovered by running the engine with the stand-in), priced at its worst case. */
async function planOf(p, prior) {
  const tiers = phaseTiers(p, prior);
  const reqs = [];
  const tasksA = new Set();
  for (const id of phaseWorlds(p, prior)) for (let k = 0, shown = {}, hyps = [], days = daysOf(p, id); k < days.length; k++) {
    const day = days[k], w = atDay(WORLDS[id](), day);
    // The same answers the run will use (saved, else the stand-in), so the plan follows the same path day to day.
    const r = await runEngine(w, async (task, input, household) => {
      if (p === 'A' && tasksA.has(task)) return { output: standIn(task, input), source: 'standin' };
      tasksA.add(task);
      const model = modelOf(tiers[task] ?? 'cheap');
      const fp = await fingerprint(task, model, input, household);
      reqs.push({ task, model, tier: tiers[task] ?? 'cheap', fp, worst: estimateMicroUsd(model, TASKS[task], input), world: id, day });
      const hit = cache.get(fp);
      return hit ? { output: hit.output.result, source: 'replay' } : { output: standIn(task, input), source: 'standin' };
    }, { ...(day && day < 7 ? { hypotheses: hyps } : {}), shown });
    shown = r.shown;
    if (!day) hyps = r.hypotheses;
  }
  if (p === 'A') { const m = modelOf('cheap'); reqs.push({ task: 'validate', model: m, tier: 'cheap', fp: await fingerprint('validate', m, { word: 'ready' }), worst: estimateMicroUsd(m, TASKS.validate, { word: 'ready' }) }); }
  // Classification at scale (50 households) is a separate, later decision (owner, 2026-11-29: C is the held-out pair).
  if (p === 'C-classify') for (const h of generateHouseholds()) for (const r of E.interpretRequests(h)) { const m = modelOf('cheap'); reqs.push({ task: 'classify-event', model: m, tier: 'cheap', fp: await fingerprint('classify-event', m, r.input, `syn-${h.id}`), worst: estimateMicroUsd(m, TASKS['classify-event'], r.input) }); }
  const fresh = reqs.filter((r) => !cache.has(r.fp));
  return { reqs, fresh, worst: fresh.reduce((a, r) => a + r.worst, 0) };
}

// ---------------------------------------------------------------- grading a phase
async function gradePhase(p, prior, allowLive) {
  const tiers = phaseTiers(p, prior);
  const run = `eval-${p.toLowerCase()}-${Date.now().toString(36)}`;
  const out = { phase: p, mode: allowLive ? 'live' : 'replay', worlds: {}, tasks: {}, contrasts: [], longitudinal: [], tiers };
  if (p === 'A') {
    const ans = answerer({}, allowLive, run);
    const v = await ans('validate', { word: 'ready' }, 'syn-validate');
    out.tasks.validate = { valid: v ? (TASKS.validate.validOutput(v.output, { word: 'ready' }) ? 0 : 1) : 0, answered: v ? 1 : 0 };
  }
  const grades = {};
  // Phase A asks each task once (the first request for it); everything else stays unanswered.
  const once = new Set();
  const base = answerer(tiers, allowLive, run);
  const ans = p !== 'A' ? base : async (task, input, household) => { if (once.has(task)) return null; once.add(task); return base(task, input, household); };
  const tally = (r) => { for (const t of r.runs) { const s = (out.tasks[t.task] ??= { answered: 0, valid: 0, rejected: {} }); if (t.source) { s.answered++; if (t.valid) s.valid++; else s.rejected[t.reason] = (s.rejected[t.reason] ?? 0) + 1; } } };
  const said = (x) => `${x.task}: ${x.text || x.type}${x.owner ? ` [${x.owner}]` : ''}`;
  for (const id of phaseWorlds(p, prior)) {
    const w0 = WORLDS[id]();
    if (!TIMELINE.has(p)) {
      const r = await runEngine(w0, ans);
      const g = grade(w0, r.recs, RUBRICS[id]), base = grade(w0, recsFromRules(w0), RUBRICS[id]);
      grades[id] = g;
      out.worlds[id] = { score: g.score, knowable: g.knowableScore, baseline: base.score, restraintOk: g.restraintOk, today: g.today, failed: g.results.filter((x) => !x.pass).map((x) => x.id),
        hypotheses: r.hypotheses.map((h) => ({ phrase: h.phrase, supported: h.supported, why: h.why })) };
      tally(r);
      continue;
    }
    // Scoring v3: the same household at each checkpoint day; the deterministic engine on the same days. What reached
    // Today is carried from day to day (as the app remembers it), so nothing is repeated unless it is due.
    const cps = [], rules = [], days = {};
    let hypotheses = [], shown = {};
    for (const day of daysOf(p, id)) {
      const w = atDay(w0, day);
      // Pattern discovery runs once per week (day 0); later days of the same week reuse its kept patterns.
      const r = await runEngine(w, ans, { ...(day && day < 7 ? { hypotheses } : {}), shown });
      shown = r.shown;
      tally(r);
      cps.push({ day, delivered: r.recs, anticipated: r.runs.flatMap((t) => t.recs) });
      const rr = recsFromRules(w);
      rules.push({ day, delivered: rr, anticipated: rr });
      days[day] = { today: r.today.map(said), meeting: r.meeting.map(said), held: r.held.map(said), invalid: r.runs.filter((t) => t.source && !t.valid).map((t) => `${t.task}: ${t.reason}`) };
      if (!day) hypotheses = r.hypotheses;
    }
    const g = gradeV3(w0, RUBRICS[id], cps), base = gradeV3(w0, RUBRICS[id], rules);
    grades[id] = g;
    out.worlds[id] = { score: g.score, baseline: base.score, weeksKnown: w0.weeksKnown ?? 160, dims: g.dims, baselineDims: base.dims, restraint: g.restraint, restraintOk: g.restraint.budgetOk,
      speculative: g.speculative, delivered: g.delivered, examples: g.examples, checkpoints: g.checkpoints, failed: g.results.filter((x) => !x.pass).map((x) => x.id),
      hypotheses: hypotheses.map((h) => ({ phrase: h.phrase, supported: h.supported, why: h.why })),
      results: g.results.map((x) => ({ id: x.id, kind: x.kind, tag: RUBRICS[id].expect.find((e) => e.id === x.id)?.tag ?? null, useful: x.useful, personalized: x.personalized, timely: x.timely, pass: x.pass, window: x.window, why: x.why })), days };
    // Unseen households: the generator's ground truth and what was ambiguous (recorded only now, after grading).
    const u = UNSEEN.find((x) => x.id === id.replace(/-nomem$/, ''));
    if (u) Object.assign(out.worlds[id], { truth: u.truth, ambiguous: u.ambiguous });
  }
  if (p === 'B') {
    out.rubric = 'v3';
    out.contrasts = CONTRASTS.map((c) => ({ desc: c.desc, results: adaptationOf(grades[c.a], grades[c.b], c.expect) }));
    out.longitudinal = LONGITUDINAL.map((id) => grades[id]?.score ?? null);
    out.longitudinalPersonalization = LONGITUDINAL.map((id) => grades[id]?.dims.personalization ?? null);
    // Memory, within each family (round 4): the same household with 1 week, 6 weeks and all of its history.
    const ids = Object.keys(grades);
    out.memory = Object.fromEntries(Object.entries(MEMORY_STAGES).map(([fam, st]) => [fam, { personalization: st.map((id) => grades[id]?.dims.personalization ?? null), overall: st.map((id) => grades[id]?.score ?? null) }]));
    out.dimensions = Object.fromEntries(['usefulness', 'personalization', 'grounding', 'timing', 'restraint'].map((k) => { const v = ids.map((id) => grades[id].dims[k]).filter((x) => x != null); return [k, v.reduce((a, x) => a + x, 0) / v.length]; }));
    // Which tasks fell short: invalid answers, or failed expectations that task is responsible for.
    const blame = new Set();
    for (const [t, s] of Object.entries(out.tasks)) if (s.answered && s.valid / s.answered < GATE.validRate) blame.add(t);
    for (const [id, wv] of Object.entries(out.worlds)) for (const e of wv.failed) for (const t of tasksFor(RUBRICS[id].expect.find((x) => x.id === e))) blame.add(t);
    out.escalate = [...blame];
  }
  out.cost_micro_usd = sent.reduce((a, s) => a + s.cost, 0);
  out.list_cost_micro_usd = sent.reduce((a, s) => a + s.list, 0);
  out.calls = sent.map((x) => ({ task: x.task, status: x.status, valid: x.valid, reason: x.reason, latency_ms: x.latency, cost_micro_usd: x.cost, list_cost_micro_usd: x.list, reserved_micro_usd: x.reserved, usage: x.usage, outside: x.outside }));
  out.outsideBounds = sent.filter((x) => x.outside).length;
  out.gate = gateOf(p, out, prior);
  out.at = new Date().toISOString();
  return out;
}
/** Which task an expectation depends on (for targeted escalation). */
function tasksFor(e) {
  if (!e) return [];
  if (e.match.event === 'e-olympiad') return ['proactive-prep'];
  if (e.match.venue?.includes('meeting')) return ['collaboration', 'meeting-prep'];
  if (e.kind === 'must-not' && e.match.venue?.includes('today')) return ['prioritize'];
  if (e.match.need?.some((n) => n === 'ride' || n === 'pickup')) return ['interpret-event', 'cross-event'];
  return ['interpret-event'];
}
function gateOf(p, r, prior) {
  if (r.outsideBounds) return { pass: false, why: `${r.outsideBounds} call(s) used more tokens than their provable bounds: fix the bounds before anything else` };
  const tasks = Object.entries(r.tasks).filter(([, s]) => s.answered);
  const invalid = tasks.filter(([, s]) => s.valid / s.answered < (p === 'A' ? 1 : GATE.validRate)).map(([t]) => t);
  if (!tasks.length) return { pass: false, why: 'no answers yet (run with --live, or nothing was cached)' };
  if (p === 'A') {
    // Every task must have been answered (not only the ones that happened to be reached) and every answer valid.
    const missing = TASK_NAMES.filter((t) => t !== 'classify-event' && !r.tasks[t]?.answered);
    if (missing.length) return { pass: false, why: `no answer from: ${missing.join(', ')}` };
    return invalid.length ? { pass: false, why: `invalid answers from: ${invalid.join(', ')} (fix the prompt or schema before anything else)` } : { pass: true, next: 'B', why: 'every task answered validly: key, models, schemas and accounting work' };
  }
  const ws = Object.values(r.worlds);
  const gain = ws.reduce((a, w) => a + w.score - w.baseline, 0) / Math.max(1, ws.length);
  if (p === 'B') {
    const pairs = r.contrasts.flatMap((c) => c.results), held = pairs.filter((x) => x.pass).length / Math.max(1, pairs.length);
    // Memory: across the families, full memory personalizes better than one week on average, and no family's overall
    // quality falls by more than 0.1 with more memory. Not strictly at every stage.
    const fams = Object.values(r.memory);
    const last = (xs) => xs[xs.length - 1] ?? 0;
    const gainP = fams.reduce((a, f) => a + (last(f.personalization) - (f.personalization[0] ?? 0)), 0) / Math.max(1, fams.length);
    const memoryOk = gainP > 0 && fams.every((f) => last(f.overall) >= (f.overall[0] ?? 0) - 0.1);
    const thin = fams.map((f) => f.personalization[0]), full = fams.map((f) => last(f.personalization));
    const dups = ws.reduce((a, w) => a + w.restraint.duplicates, 0), spec = ws.reduce((a, w) => a + w.speculative, 0);
    const q = r.worlds['twin-a-quiet'], obsolete = r.worlds['twin-b-routine'];
    const D = r.dimensions;
    const fails = [invalid.length && `invalid: ${invalid.join(', ')}`, gain < GATE.gainOverRules && `only ${pct(gain)} better than the deterministic engine`, held < GATE.contrasts && `adaptation holds ${pct(held)}`,
      !memoryOk && 'more memory did not improve personalization within the families', ws.some((w) => !w.restraintOk) && 'over the Today budget somewhere',
      q && (q.score < GATE.quiet || Object.values(q.restraint.todayByDay).some((n) => n > 0)) && 'intervened in the quiet week',
      dups && `${dups} duplicate recommendation(s)`, spec && `${spec} speculative need(s) stated as fact`,
      obsolete && obsolete.failed.length && `followed an obsolete routine (${obsolete.failed.join(', ')})`,
      ...['usefulness', 'personalization', 'grounding', 'timing', 'restraint'].map((k) => D[k] < GATE[k] && `${k} ${pct(D[k])} (needs ${pct(GATE[k])})`)].filter(Boolean);
    return fails.length ? { pass: false, next: r.escalate?.length ? 'escalate' : null, why: fails.join('; ') } : { pass: true, next: 'C', why: `+${pct(gain)} over the deterministic engine; adaptation ${pct(held)}; personalization with memory ${thin.map(pct).join('/')} → ${full.map(pct).join('/')}; no duplicates; quiet week perfect` };
  }
  if (p === 'escalate') {
    const better = Object.entries(r.worlds).filter(([id, w]) => w.score - (prior.B?.worlds[id]?.score ?? 0) >= GATE.escalateGain).map(([id]) => id);
    return { pass: true, why: better.length ? `strong model meaningfully better on: ${better.join(', ')} (consider it for ${Object.keys(r.tiers).join(', ')})` : 'strong model not meaningfully better: keep the cheap model everywhere' };
  }
  if (p === 'U') {
    // Pre-registered (frozen before the seed's households were generated or seen): the same quality thresholds as B,
    // no duplicates, and memory must help: personalization with memory above the same households without it.
    // (Result entries are keyed by household id; the entries themselves carry no id.)
    const wsU = Object.entries(r.worlds).map(([id, w]) => ({ ...w, id }));
    const mem = wsU.filter((w) => !w.id.endsWith('-nomem'));
    const avg = (xs, k) => { const v = xs.map((w) => w.dims[k]).filter((x) => x != null); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; };
    const memP = avg(mem, 'personalization'), noP = avg(wsU.filter((w) => w.id.endsWith('-nomem')), 'personalization');
    const gainU = mem.reduce((a, w) => a + w.score - w.baseline, 0) / Math.max(1, mem.length);
    const dups = mem.reduce((a, w) => a + w.restraint.duplicates, 0), spec = mem.reduce((a, w) => a + w.speculative, 0);
    const fails = [invalid.length && `invalid: ${invalid.join(', ')}`, gainU < GATE.gainOverRules && `only ${pct(gainU)} better than the deterministic engine`,
      mem.some((w) => !w.restraintOk) && 'over the Today budget somewhere', dups && `${dups} duplicate recommendation(s)`, spec && `${spec} speculative need(s) stated as fact`,
      !(memP > (noP ?? 0)) && `memory did not improve personalization (${pct(noP)} without, ${pct(memP)} with)`,
      ...['usefulness', 'grounding', 'timing', 'restraint'].map((k) => (avg(mem, k) ?? 1) < GATE[k] && `${k} ${pct(avg(mem, k))} (needs ${pct(GATE[k])})`),
      (memP ?? 1) < GATE.personalization && `personalization ${pct(memP)} (needs ${pct(GATE.personalization)})`].filter(Boolean);
    return fails.length ? { pass: false, why: fails.join('; ') } : { pass: true, why: `unseen: +${pct(gainU)} over the deterministic engine; personalization ${pct(noP)} without memory → ${pct(memP)} with; no duplicates` };
  }
  if (p === 'C') {
    const dups = ws.reduce((a, w) => a + w.restraint.duplicates, 0), spec = ws.reduce((a, w) => a + w.speculative, 0);
    const fails = [invalid.length && `invalid: ${invalid.join(', ')}`, gain < GATE.gainOverRules && `only ${pct(gain)} better than the deterministic engine`, ws.some((w) => !w.restraintOk) && 'over the Today budget somewhere',
      dups && `${dups} duplicate recommendation(s)`, spec && `${spec} speculative need(s) stated as fact`].filter(Boolean);
    return fails.length ? { pass: false, why: fails.join('; ') } : { pass: true, why: `held-out: +${pct(gain)} over the deterministic engine, within the Today budget, no duplicates` };
  }
  return { pass: true, why: 'done' };
}

function approval(p, need, left, prior) {
  const lines = [`# Evaluation: approval needed (${new Date().toISOString().slice(0, 10)})`, '', `Phase **${p}** needs up to **${usd(need)}** (worst case), more than ${left != null && need > left ? `what's left of the approved total (${usd(left)})` : `its ceiling (${usd(CEILING[p])})`}. Nothing was sent.`, '', '## Results so far', '',
    ...Object.values(prior).map((r) => `- **${r.phase}** (${r.mode}): ${Object.entries(r.worlds).map(([id, w]) => `${id} ${pct(w.score)} vs rules ${pct(w.baseline)}`).join('; ') || 'validation'} · gate: ${r.gate.why}`), '',
    '## Why more inference', '', p === 'escalate' ? '- The cheap model fell short on specific tasks; the strong model is needed to know whether escalating those tasks is worth its cost.' : '- The previous phase passed its gate; this phase checks the result holds more broadly.', '',
    '## To approve', '', '```sql', `update public.intel_budget_scopes set lifetime_cap_micro_usd = <new total>, approved_note = 'Owner, <date>: <why>' where scope = 'synthetic';`, '```', '(For the local gateway: INTEL_CAP_MICRO_USD=<new total> when starting it.)', ''];
  writeFileSync(APPROVAL, lines.join('\n'));
}

function priorResults() { return Object.fromEntries(['A', 'B', 'escalate', 'C', 'U'].map((p) => [p, join(RESULTS, `${p}.json`)]).filter(([, f]) => existsSync(f)).map(([p, f]) => [p, JSON.parse(readFileSync(f, 'utf8'))])); }

// ---------------------------------------------------------------- commands
if (cmd === 'status') {
  if (!process.env.INTEL_INFER_URL) { console.log('set INTEL_INFER_URL (and INTEL_EVAL_SECRET)'); process.exit(0); }
  console.log(JSON.stringify((await gateway({ status: true })).body, null, 2)); process.exit(0);
}
if (cmd === 'plan') {
  const prior = priorResults();
  let total = 0;
  for (const p of ['A', 'B', 'C', ...(UNSEEN.length ? ['U'] : [])]) {
    const pl = await planOf(p, prior);
    total += pl.worst;
    const by = {}; for (const r of pl.fresh) by[r.task] = (by[r.task] ?? 0) + 1;
    if (process.env.PLAN_BY_WORLD) { const bw = {}; for (const r of pl.fresh) bw[`${r.world}@${r.day}`] = (bw[`${r.world}@${r.day}`] ?? 0) + 1; console.log(JSON.stringify(bw)); }
    console.log(`Phase ${p}: ${pl.reqs.length} requests (${pl.reqs.length - pl.fresh.length} cached, ${pl.fresh.length} new: ${Object.entries(by).map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}), worst case ${usd(pl.worst)} (ceiling ${usd(CEILING[p])})`);
  }
  console.log(`\nWorst case for A + B + C: ${usd(total)} of the approved $5.00. Escalation is priced after B shows which tasks fall short.`);
  console.log(`Deterministic baseline (no model, scoring v3): ${Object.keys(WORLDS).map((id) => { const w = WORLDS[id](); return `${id} ${pct(gradeV3(w, RUBRICS[id], checkpointsV4(w, RUBRICS[id]).map((day) => { const rr = recsFromRules(atDay(w, day)); return { day, delivered: rr, anticipated: rr }; })).score)}`; }).join(' · ')}`);
  process.exit(0);
}
if (cmd === 'run') {
  if (!['A', 'B', 'escalate', 'C', 'U'].includes(phase)) { console.error('phase: A | B | escalate | C | U'); process.exit(2); }
  const prior = priorResults();
  // Held-out (C) and unseen (U) are evaluations, not expansions: they need only a working pipeline (A), whatever B's gate says.
  const needs = { A: null, B: 'A', escalate: 'B', C: 'A', U: 'A' }[phase];
  if (live && needs && !prior[needs]?.gate?.pass && !(phase === 'escalate' && prior.B)) { console.error(`phase ${phase} waits for ${needs} to pass its gate`); process.exit(3); }
  if (live) {
    if (!process.env.INTEL_INFER_URL || !process.env.INTEL_EVAL_SECRET) { console.error('live needs INTEL_INFER_URL and INTEL_EVAL_SECRET'); process.exit(2); }
    // Frozen prompts, households and scoring: nothing that decides the result may move between live phases.
    const { checkFreeze } = await import('./intel-freeze.mjs');
    const fz = await checkFreeze();
    if (!fz.ok) { console.error(`Not frozen: ${fz.moved.join(', ')}. Review, then node scripts/intel-freeze.mjs --write.`); process.exit(5); }
    const pl = await planOf(phase, prior);
    const st = (await gateway({ status: true })).body.budget;
    const left = st ? Number(st.lifetime_cap_micro_usd) - Number(st.spent_micro_usd) : null;
    // --cap-actual: the owner approved an ACTUAL amount, enforced by the gateway's hard cap (INTEL_CAP_MICRO_USD), which
    // stops the run before any call that could exceed it. The worst case may then exceed what's left.
    const capActual = flags.includes('--cap-actual') && left != null && left > 0;
    if (capActual && pl.worst > left) console.log(`Worst case ${usd(pl.worst)} exceeds what's left (${usd(left)}); the gateway's hard cap stops the run at ${usd(left)} actual.`);
    if (pl.worst > CEILING[phase] || (!capActual && left != null && pl.worst > left)) { approval(phase, pl.worst, left, prior); console.error(`Phase ${phase} needs up to ${usd(pl.worst)}: over ${left != null && pl.worst > left ? `what's left (${usd(left)})` : `its ceiling (${usd(CEILING[phase])})`}. Nothing sent. Wrote ${APPROVAL}.`); process.exit(4); }
    console.log(`Phase ${phase}: up to ${pl.fresh.length} new requests, worst case ${usd(pl.worst)}; budget left ${left != null ? usd(left) : 'unknown'}`);
  }
  let r;
  try { r = await gradePhase(phase, prior, live); }
  catch (e) {
    if (e.message !== 'budget') throw e;
    // Stopped by the hard cap: grade what was answered (saved answers only) so the partial result is still visible.
    approval(phase, 0, 0, prior);
    r = await gradePhase(phase, prior, false); r.mode = 'partial (stopped by the budget cap)';
    writeFileSync(join(RESULTS, `${phase}.json`), `${JSON.stringify(r, null, 2)}\n`);
    console.error(`Stopped by the budget mid-phase. Partial results in ${RESULTS}/${phase}.json; wrote the approval request.`); process.exit(4);
  }
  if (!live && misses.length) console.log(`Replay: ${misses.length} requests have no saved answer (the deterministic engine covers them). Add --live to send them.`);
  writeFileSync(join(RESULTS, `${phase}.json`), `${JSON.stringify(r, null, 2)}\n`);
  if (live) {
    if (!existsSync(LOG)) writeFileSync(LOG, '# Intelligence evaluation log\n\nWritten by `scripts/intel-eval.mjs` (docs/intelligence/EVALUATION_PLAN.md). Synthetic households only.\n\n| Date | Phase | Households (AI vs deterministic) | Valid answers | Cost | Gate |\n| --- | --- | --- | --- | --- | --- |\n');
    const valid = Object.entries(r.tasks).map(([t, s]) => `${t} ${s.valid}/${s.answered}`).join(', ');
    appendFileSync(LOG, `| ${r.at.slice(0, 10)} | ${phase} | ${Object.entries(r.worlds).map(([id, w]) => `${id} ${pct(w.score)}/${pct(w.baseline)}`).join('; ')} | ${valid} | ${usd(r.cost_micro_usd)} | ${r.gate.pass ? 'pass' : 'stop'}: ${r.gate.why} |\n`);
  }
  console.log(JSON.stringify({ phase, mode: r.mode, worlds: Object.fromEntries(Object.entries(r.worlds).map(([id, w]) => [id, `${pct(w.score)} (rules ${pct(w.baseline)})`])),
    tasks: Object.fromEntries(Object.entries(r.tasks).map(([t, s]) => [t, `${s.valid}/${s.answered}`])), longitudinal: r.longitudinal.map(pct), escalate: r.escalate, cost: usd(r.cost_micro_usd), gate: r.gate }, null, 2));
  process.exit(0);
}
console.error('usage: plan | run <A|B|escalate|C> [--live] | status');
process.exit(2);
