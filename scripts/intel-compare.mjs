#!/usr/bin/env node
/**
 * Stronger model vs. cheap model on the GENUINE reasoning failures that remained after our own context, translation and
 * validation defects were separated out (docs/intelligence/PHASE_B4_REVIEW.md → Strong-model comparison).
 *
 * For each case: rebuild the household on that day, replay the cheap model's saved answers to recover the EXACT context
 * pack it saw, send the identical pack to the strong model through the same gateway (same prompt, schema, validator,
 * translation), and apply the same criterion to both answers. Synthetic households only.
 *
 *   INTEL_INFER_URL=http://127.0.0.1:8788 INTEL_EVAL_SECRET=local-eval node scripts/intel-compare.mjs [--live]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url);
const { WORLDS } = await jiti.import('../src/lib/intel/eval/worlds.ts');
const { atDay } = await jiti.import('../src/lib/intel/eval/timeline.ts');
const { generateUnseen, UNSEEN_DAYS } = await jiti.import('../src/lib/intel/eval/unseen.ts');
const UNSEEN = Object.fromEntries(generateUnseen(readFileSync('evals/intel/unseen/SEED', 'utf8').trim()).map((u) => [u.id, u]));
const worldOf = (id) => UNSEEN[id]?.world() ?? WORLDS[id]();
const { runEngine } = await jiti.import('../src/lib/intel/engine.ts');
const { recsFromAi } = await jiti.import('../src/lib/intel/eval/grade.ts');
const { TASKS, fingerprint, repairOutput } = await jiti.import('../supabase/functions/_shared/intel/tasks.ts');
const { DEFAULT_TIERS } = await jiti.import('../supabase/functions/_shared/intel/provider.ts');

const live = process.argv.includes('--live');
const CACHE = 'evals/intel/cache';
const cache = new Map(readdirSync(CACHE).filter((f) => f.endsWith('.json')).map((f) => { const e = JSON.parse(readFileSync(join(CACHE, f), 'utf8')); return [e.fingerprint, e]; }));
const has = (recs, need, owner) => recs.some((r) => (r.needs ?? [r.need]).includes(need) && (!owner || r.owner === owner));

/** Each case: household, day, task, which run (label), what a correct answer contains, and why it is a genuine failure. */
const CASES = [
  { id: 'olympiad-ride-prep', world: 'twin-a', day: 0, task: 'proactive-prep', label: /Olympiad/, why: 'Sam usually drives to away games (in the pack): the Olympiad ride, with Sam, was omitted', ok: (recs) => has(recs, 'ride', 'a-sam') || has(recs, 'early-start', 'a-sam') },
  { id: 'olympiad-ride-interpret', world: 'twin-a', day: 11, task: 'interpret-event', label: /Olympiad/, why: 'Same, the evening before', ok: (recs) => has(recs, 'ride', 'a-sam') || has(recs, 'early-start', 'a-sam') },
  { id: 'routine-usual-owner', world: 'twin-b-routine', day: 4, task: 'interpret-event', label: /tournament/, why: '"Usual" ride without naming who (the fact names Luis)', ok: (recs, out) => (out?.needs ?? []).some((n) => n.need === 'ride' && n.suggested_owner && recs.some((r) => r.need === 'ride' && r.owner === 'b-luis')) },
  { id: 'olympiad-lunch-owner', world: 'twin-b', day: 6, task: 'interpret-event', label: /Olympiad/, why: 'Maria packs the lunches: the Olympiad lunch had no owner', ok: (recs) => has(recs, 'lunch', 'b-maria') },
  // Unseen households (after their evaluation): the same failure kinds, on families nobody tuned for.
  { id: 'unseen-03-unfamiliar-ride', world: 'unseen-03', day: 4, task: 'interpret-event', label: /Debate/, why: 'First-time away day: no ride at all (away-game rides in the history)', ok: (recs) => has(recs, 'ride') || has(recs, 'early-start') },
  { id: 'unseen-10-unfamiliar-ride', world: 'unseen-10', day: 4, task: 'interpret-event', label: /Model UN/, why: 'First-time away day: no ride at all', ok: (recs) => has(recs, 'ride') || has(recs, 'early-start') },
  { id: 'unseen-02-kit-missed', world: 'unseen-02', day: 4, task: 'interpret-event', label: /game/, why: 'Kit missed the last two games, called "usual"', ok: (recs) => recs.some((r) => ['gear', 'packed-bag'].some((n) => (r.needs ?? [r.need]).includes(n)) && r.type === 'prepare') },
  { id: 'unseen-03-declined', world: 'unseen-03', day: 0, task: 'collaboration', label: /Coordination/, why: 'A declined request between the adults: nothing raised', ok: (recs) => recs.some((r) => r.venue === 'meeting') },
  { id: 'gift-thin-history', world: 'twin-b@1w', day: 4, task: 'interpret-event', label: /Grandma/, why: 'With one week of history: a generic gift suggestion (ungrounded) and an "RSVP" for a birthday reminder', ok: (recs, out) => !(out?.needs ?? []).some((n) => n.need === 'rsvp') && !recs.some((r) => r.need === 'gift' && r.type !== 'heads-up' && !r.evidence.some((e) => /^[FHADR][0-9]+$/.test(e))) },
];

async function packFor(c) {
  // Replay the days before (what was already shown is part of the engine's input), as the evaluation ran it.
  const days = UNSEEN[c.world] ? UNSEEN_DAYS.filter((d) => d <= c.day) : [c.day];
  let shown = {}, r = null, w = null;
  for (const day of days) {
    w = atDay(worldOf(c.world), day);
    r = await runEngine(w, async (task, input, household) => { const e = cache.get(await fingerprint(task, DEFAULT_TIERS.cheap, input, household)); return e ? { output: e.output.result, source: 'replay' } : null; }, { shown });
    shown = r.shown;
  }
  return pick(c, w, r);
}
function pick(c, w, r) {
  const run = r.runs.find((x) => x.task === c.task && c.label.test(x.label));
  return { w, run, household: `syn-${w.id.replace(/[^a-z0-9-]/g, '-')}` };
}
const judge = (c, w, run, output) => {
  const fixed = output ? repairOutput(c.task, output, run.pack.input) : null;
  const recs = fixed ? recsFromAi(w, c.task, fixed.output, run.pack) : [];
  return { valid: !!fixed, dropped: fixed?.dropped.map((d) => d.reason) ?? [], pass: !!fixed && c.ok(recs, fixed.output), recs: recs.map((x) => `${x.type}/${(x.needs ?? [x.need]).join('+')}/${x.owner ?? '-'}`) };
};

const out = [];
for (const c of CASES) {
  const { w, run, household } = await packFor(c);
  if (!run) { out.push({ id: c.id, error: 'no such run' }); continue; }
  const cheap = judge(c, w, run, run.output);
  const fpStrong = await fingerprint(c.task, DEFAULT_TIERS.strong, run.pack.input, household);
  let strongOut = cache.get(fpStrong)?.output?.result ?? null, cost = 0, latency = null;
  if (!strongOut && live) {
    const res = await fetch(process.env.INTEL_INFER_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-intel-eval': process.env.INTEL_EVAL_SECRET }, body: JSON.stringify({ task: c.task, tier: 'strong', input: run.pack.input, household, live: true, run: 'compare-strong' }) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 200 && body.result !== undefined) {
      strongOut = body.result; cost = body.cost_micro_usd ?? 0; latency = body.latency_ms ?? null;
      const e = { fingerprint: body.fingerprint, task: c.task, model: body.model, prompt_version: body.prompt_version, household, scope: body.cache_scope, input: run.pack.input, output: { result: body.result, valid: body.valid, reason: body.reason ?? null }, usage: body.usage, cost_micro_usd: cost, list_cost_micro_usd: body.list_cost_micro_usd ?? 0, latency_ms: latency, at: new Date().toISOString() };
      writeFileSync(join(CACHE, `${e.fingerprint}.json`), `${JSON.stringify(e, null, 2)}\n`);
    } else console.error(`  ${c.id}: ${res.status} ${body.error ?? ''}`);
  }
  const strong = strongOut ? judge(c, w, run, strongOut) : null;
  out.push({ id: c.id, why: c.why, cheap, strong, strong_cost_micro_usd: cost, strong_latency_ms: latency });
  console.log(`${c.id}: cheap ${cheap.pass ? 'PASS' : 'fail'} [${cheap.recs.join(' ')}] · strong ${strong ? (strong.pass ? 'PASS' : 'fail') : 'not run'} [${strong?.recs.join(' ') ?? ''}]`);
}
mkdirSync('evals/intel/results', { recursive: true });
writeFileSync('evals/intel/results/compare-strong.json', `${JSON.stringify({ at: new Date().toISOString(), cheap: DEFAULT_TIERS.cheap, strong: DEFAULT_TIERS.strong, cases: out, cost_micro_usd: out.reduce((a, x) => a + (x.strong_cost_micro_usd ?? 0), 0) }, null, 2)}\n`);
