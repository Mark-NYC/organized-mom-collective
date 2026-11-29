#!/usr/bin/env node
/**
 * The isolated evaluation backend (docs/intelligence/EVALUATION_PLAN.md → Where it runs): the SAME inference gateway
 * (supabase/functions/_shared/handlers/intel-infer.ts) on this machine, with a THROWAWAY local Postgres holding the
 * budget rules ($5.00 total, serialized, retries counted) and the server-side cache. No Supabase project, no production
 * migration, no real household data.
 *
 * The cumulative total survives sessions: every reservation and settlement is appended to evals/intel/ledger.jsonl
 * (committed with the results), and on start the ledger is replayed into the budget table. A reservation with no
 * settlement (a crash mid-call) is restored as expired at its full estimate, so it keeps counting.
 *
 *   PGHOST=localhost PGUSER=postgres PGPASSWORD=… node scripts/intel-gateway-local.mjs [port=8788]
 *   then: INTEL_INFER_URL=http://127.0.0.1:8788 INTEL_EVAL_SECRET=local-eval node scripts/intel-eval.mjs …
 *
 * The provider key: OPENAI_API_KEY in this process's environment, or (in a Claude Code cloud session) a network secret
 * the session's proxy adds to requests for api.openai.com, in which case a placeholder key is enough and the real key
 * is never visible here. Without either, replay still works and live calls are refused.
 */
import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createJiti } from 'jiti';
import { intelTestDb } from './lib/intel-test-db.mjs';

const PORT = Number(process.argv[2] ?? 8788);
const LEDGER = process.env.INTEL_LEDGER ?? 'evals/intel/ledger.jsonl';
const SECRET = process.env.INTEL_EVAL_SECRET ?? 'local-eval';
const jiti = createJiti(import.meta.url);
const { createIntelInferHandler } = await jiti.import('../supabase/functions/_shared/handlers/intel-infer.ts');
const { openAiProvider } = await jiti.import('../supabase/functions/_shared/intel/provider.ts');

const { db, asOwner } = intelTestDb(process.env.INTEL_EVAL_DB ?? 'intel_eval_local');

// Restore the cumulative spend from the ledger.
const lines = existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const reserved = new Map(), settled = new Map();
for (const l of lines) (l.type === 'reserve' ? reserved : settled).set(`${l.key}#${l.attempt}`, l);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
for (const [k, r] of reserved) {
  const s = settled.get(k);
  const status = !s ? 'expired' : s.actual == null ? 'released' : 'settled';
  asOwner(`insert into public.intel_usage (scope, month, request_key, attempt, status, reserved_micro_usd, actual_micro_usd, job, model, created_at)
    values ('synthetic', date_trunc('month', ${q(r.at)}::timestamptz)::date, ${q(r.key)}, ${r.attempt}, ${q(status)}, ${r.estimate}, ${s?.actual ?? 'null'}, ${q(r.job)}, ${q(r.model)}, ${q(r.at)})`);
}
if (process.env.INTEL_CAP_MICRO_USD) asOwner(`update public.intel_budget_scopes set lifetime_cap_micro_usd = ${Number(process.env.INTEL_CAP_MICRO_USD)} where scope = 'synthetic'`);
const status = JSON.parse(asOwner(`select intel_private.budget_status('synthetic')::text`));

// Every reservation and settlement goes to the ledger before the answer goes back.
const pending = new Map();
const ledgered = {
  async rpc(name, args = {}) {
    const out = await db.rpc(name, args);
    if (name === 'intel_budget_reserve' && out?.ok && out.id && out.reason !== 'existing') {
      const row = { type: 'reserve', at: new Date().toISOString(), key: args.p_request_key, attempt: args.p_attempt, estimate: args.p_estimate_micro_usd, job: args.p_job, model: args.p_model };
      pending.set(out.id, row); appendFileSync(LEDGER, `${JSON.stringify(row)}\n`);
    }
    if (name === 'intel_budget_settle') {
      const r = pending.get(args.p_id);
      if (r) appendFileSync(LEDGER, `${JSON.stringify({ type: 'settle', at: new Date().toISOString(), key: r.key, attempt: r.attempt, actual: args.p_actual_micro_usd, outcome: args.p_usage?.outcome ?? null, tokens: { in: args.p_usage?.input_tokens ?? null, out: args.p_usage?.output_tokens ?? null } })}\n`);
    }
    return out;
  },
};

const key = process.env.OPENAI_API_KEY || (process.env.INTEL_PROXY_KEY ? 'placeholder-proxy-injects' : '');
// Rehearsals only (scripts/test-intel-eval-pipeline.mjs): the scripted stand-in instead of a provider. Never AI.
let provider = key ? openAiProvider(key) : null;
if (process.env.INTEL_FAKE_PROVIDER === 'standin') {
  const { fakeProvider } = await jiti.import('../supabase/functions/_shared/intel/provider.ts');
  const { standIn } = await jiti.import('../src/lib/intel/eval/standin.ts');
  provider = fakeProvider((c) => ({ ok: true, output: standIn(c.task.name, c.input), usage: { input_tokens: Math.ceil(JSON.stringify(c.input).length / 4) + 400, cached_tokens: 0, output_tokens: Math.min(200, c.task.maxOutputTokens(c.input)), reasoning_tokens: 0 }, latencyMs: 1, status: 'completed' }));
}
const handler = createIntelInferHandler({ db: ledgered, provider, evalSecret: SECRET,
  tiers: { cheap: process.env.INTEL_MODEL_CHEAP || 'gpt-6-luna', strong: process.env.INTEL_MODEL_STRONG || 'gpt-6.1-terra' } });
const srv = createServer(async (req, res) => {
  if (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::ffff:127.0.0.1') { res.writeHead(403); return res.end(); }
  let body = ''; for await (const ch of req) body += ch;
  const r = await handler(new Request('http://local/intel-infer', { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined }));
  res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(await r.text());
});
srv.listen(PORT, '127.0.0.1', () => {
  console.log(`intel gateway (isolated, local) on http://127.0.0.1:${PORT} · provider: ${process.env.INTEL_FAKE_PROVIDER === 'standin' ? 'SCRIPTED STAND-IN (not AI)' : key ? 'openai' : 'none (replay only)'} · ledger ${LEDGER} (${lines.length} lines)`);
  console.log(`evaluation budget: $${(status.spent_micro_usd / 1e6).toFixed(4)} spent or held of $${(status.lifetime_cap_micro_usd / 1e6).toFixed(2)}`);
});
