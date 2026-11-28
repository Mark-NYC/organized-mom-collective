#!/usr/bin/env node
/**
 * Rehearses the whole progressive evaluation with NO model and NO spending (docs/intelligence/EVALUATION_PLAN.md):
 * the real runner (scripts/intel-eval.mjs, --live) → the isolated local gateway (scripts/intel-gateway-local.mjs: the
 * real handler, a THROWAWAY Postgres with the real $5 rules, the ledger) → the scripted stand-in instead of a provider.
 *
 * Checks: plan sends nothing; phase order is enforced; A asks each task once; B runs every household through the tasks
 * and grades quality beside the deterministic engine; replay sends nothing and grades the same; personalized answers are
 * keyed to one household; the cumulative spend survives a gateway restart (ledger); escalation targets only short tasks
 * on the strong tier; a phase that doesn't fit what's left sends nothing and writes an approval request.
 * It deletes nothing: everything lives in a new temporary directory, and the gateway's database is recreated on start.
 *
 *   PGHOST=localhost PGUSER=postgres PGPASSWORD=… node scripts/test-intel-eval-pipeline.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'intel-eval-'));
const PORT = 8790 + Math.floor(Math.random() * 100);
const env = { ...process.env, INTEL_INFER_URL: `http://127.0.0.1:${PORT}`, INTEL_EVAL_SECRET: 'pipeline-secret', INTEL_LEDGER: join(dir, 'ledger.jsonl'), INTEL_EVAL_DB: 'intel_eval_pipeline',
  INTEL_FAKE_PROVIDER: 'standin', INTEL_CACHE_DIR: join(dir, 'cache'), INTEL_RESULTS_DIR: join(dir, 'results'), INTEL_EVAL_LOG: join(dir, 'log.md'), INTEL_APPROVAL_FILE: join(dir, 'approval.md') };
let gw;
const startGateway = (extra = {}) => new Promise((resolve) => {
  gw = spawn('node', ['scripts/intel-gateway-local.mjs', String(PORT)], { env: { ...env, ...extra } });
  let out = ''; gw.stdout.on('data', (d) => { out += d; if (/evaluation budget/.test(out)) resolve(out); }); gw.stderr.on('data', (d) => (out += d));
});
const stopGateway = () => new Promise((r) => { gw.on('exit', r); gw.kill(); });
const run = (extra, ...args) => new Promise((resolve) => { const p = spawn('node', ['scripts/intel-eval.mjs', ...args], { env: { ...env, ...extra } }); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => resolve({ code, out })); });
const result = (p) => JSON.parse(readFileSync(join(dir, 'results', `${p}.json`), 'utf8'));
const ledger = () => (existsSync(env.INTEL_LEDGER) ? readFileSync(env.INTEL_LEDGER, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const reserves = () => ledger().filter((l) => l.type === 'reserve');
const spent = () => ledger().filter((l) => l.type === 'settle').reduce((a, l) => a + (l.actual ?? 0), 0);

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
console.log('progressive evaluation, rehearsed end to end (local gateway, real budget rules, scripted stand-in, no network)');
let banner = await startGateway();
check('the gateway starts isolated, with the stand-in clearly named', /SCRIPTED STAND-IN \(not AI\)/.test(banner) && /\$0\.0000 spent or held of \$5\.00/.test(banner), banner.trim().split('\n').pop());

let r = await run({}, 'plan');
check('plan: nothing sent, every phase priced', r.code === 0 && reserves().length === 0 && /Phase B: \d+ requests/.test(r.out));
r = await run({}, 'run', 'B', '--live');
check('B before A passes: refused, nothing sent', r.code === 3 && reserves().length === 0);
r = await run({}, 'run', 'A', '--live');
const a = result('A');
check(`A: each task asked once (${reserves().length} requests)`, r.code === 0 && a.gate.pass && reserves().length === 8 && Object.keys(a.tasks).length === 8, a.gate.why);
r = await run({}, 'run', 'B', '--live');
const b = result('B');
check(`B: every household through the tasks (${reserves().length - 8} more requests), graded beside the deterministic engine`, r.code === 0 && Object.keys(b.worlds).length === 7 && Object.values(b.worlds).every((w) => typeof w.baseline === 'number'));
check('B: quality, twins, changes and history graded', b.contrasts.length === 3 && b.longitudinal.length === 3 && b.gate.pass, b.gate.why);
const afterB = reserves().length, files = readdirSync(join(dir, 'cache')).length;
r = await run({}, 'run', 'B');
check('replay of B: nothing sent, same grades', reserves().length === afterB && JSON.stringify(result('B').worlds) === JSON.stringify(b.worlds) && result('B').mode === 'replay');
r = await run({}, 'run', 'B', '--live');
check('live again: everything cached, nothing sent', reserves().length === afterB && readdirSync(join(dir, 'cache')).length === files);
const personal = readdirSync(join(dir, 'cache')).map((f) => JSON.parse(readFileSync(join(dir, 'cache', f), 'utf8'))).filter((e) => e.task !== 'validate');
check('every personalized answer is keyed to one household', personal.length > 0 && personal.every((e) => e.scope === 'household' && /^syn-/.test(e.household)));

const before = spent();
await stopGateway();
banner = await startGateway();
check(`restart: the cumulative spend is restored from the ledger ($${(before / 1e6).toFixed(4)})`, banner.includes(`$${(before / 1e6).toFixed(4)} spent or held`), banner.trim().split('\n').pop());

if (b.escalate?.length) {
  const n = reserves().length;
  r = await run({}, 'run', 'escalate', '--live');
  const esc = reserves().slice(n);
  check(`escalate: strong model only, only for short tasks (${esc.length} requests: ${[...new Set(esc.map((x) => x.job))].join(', ') || 'none'})`, r.code === 0 && esc.every((x) => x.model === 'gpt-6.1-terra' && b.escalate.includes(x.job)), result('escalate').gate.why);
}

// Out of budget: restart with a cap just above what's spent; with a fresh local cache, phase A can't fit → approval.
await stopGateway();
await startGateway({ INTEL_CAP_MICRO_USD: String(spent() + 10) });
const n = reserves().length;
r = await run({ INTEL_CACHE_DIR: join(dir, 'cache-fresh') }, 'run', 'A', '--live');
const ap = existsSync(env.INTEL_APPROVAL_FILE) ? readFileSync(env.INTEL_APPROVAL_FILE, 'utf8') : '';
check('over what\'s left: nothing sent, approval request with results so far and why', r.code === 4 && reserves().length === n && /approval needed/.test(ap) && /Results so far/.test(ap) && /Why more inference/.test(ap), r.out.trim().split('\n').pop());
check('every live phase is in the log', ['| A |', '| B |'].every((x) => readFileSync(env.INTEL_EVAL_LOG, 'utf8').includes(x)));

await stopGateway();
console.log(failures ? `\n${failures} check(s) failed` : '\nall evaluation pipeline checks passed');
process.exit(failures ? 1 : 0);
