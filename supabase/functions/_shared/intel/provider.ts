/**
 * The interpreter's provider layer (docs/intelligence/EVALUATION_PLAN.md): one small interface, OpenAI first.
 *
 * Callers never name a model. They ask for a TIER ('cheap' by default, 'strong' only where the cheap one has shown a
 * meaningful shortcoming); the deployment maps tiers to model ids and our own price table. A model without a price is
 * never called (we couldn't reserve its cost).
 *
 * OpenAI: the Responses API with store: false (nothing kept for later retrieval), strict JSON-schema output, a hard
 * max_output_tokens. The Batch API is not used (it isn't eligible for Zero Data Retention).
 */
import type { TaskSpec } from './tasks.ts';

export type Tier = 'cheap' | 'strong';

/**
 * USD per million tokens, Standard tier, short context (≤272K input). Verified 2026-11-29 on OpenAI's pricing page
 * (developers.openai.com/api/docs/pricing) and the gpt-6-luna model page: cached input is 10% of input, cache writes
 * 1.25×. Update with the page; an unpriced model is never called.
 */
export interface Price { input: number; cachedInput: number; cacheWrite: number; output: number }
export const PRICES: Record<string, Price> = {
  'gpt-6-luna': { input: 0.10, cachedInput: 0.01, cacheWrite: 0.125, output: 0.50 },
  'gpt-6.1-terra': { input: 1.00, cachedInput: 0.05, cacheWrite: 1.25, output: 5.00 },
};
export const DEFAULT_TIERS: Record<Tier, string> = { cheap: 'gpt-6-luna', strong: 'gpt-6.1-terra' };
/** Fixed allowance for the provider's own wrapping of instructions, input and schema (roles, separators, format text). */
export const WRAPPER_TOKENS = 1000;
/** Requests whose provable input ceiling exceeds this are refused before anything is reserved or sent. */
export const MAX_INPUT_TOKENS = 12_000;

export interface Usage { input_tokens: number; cached_tokens: number; output_tokens: number; reasoning_tokens: number }

const bytes = (s: string) => new TextEncoder().encode(s).length;

/**
 * Provable token ceilings for a request, NOT estimates: every token is at least one byte, so the UTF-8 bytes of what is
 * sent (instructions, input, schema) plus a fixed wrapper allowance bound the input tokens; max_output_tokens (which
 * includes reasoning) is enforced by the provider. Checked against the provider's reported usage after every call.
 */
export function tokenBounds(task: TaskSpec, input: unknown): { input: number; output: number } {
  return { input: bytes(task.system) + bytes(JSON.stringify(input)) + bytes(JSON.stringify(task.schema(input))) + WRAPPER_TOKENS, output: task.maxOutputTokens(input) };
}

/**
 * The most a call can cost, for the reservation: the input ceiling at the cache-WRITE rate (the highest input rate),
 * the output ceiling (reasoning included) at the output rate. Micro-USD, rounded up, at least 1. Null for an unpriced
 * model or an input over MAX_INPUT_TOKENS (refused).
 */
export function estimateMicroUsd(model: string, task: TaskSpec, input: unknown): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const b = tokenBounds(task, input);
  if (b.input > MAX_INPUT_TOKENS) return null;
  return Math.max(1, Math.ceil(b.input * Math.max(p.input, p.cacheWrite) + b.output * p.output));
}

/**
 * What a finished call cost (micro-USD), settled conservatively: uncached input at the cache-write rate (usage doesn't
 * say which tokens were written to the cache), cached input at the cached rate, output (reasoning included) at the
 * output rate. The provider's bill is at most this.
 */
export function costMicroUsd(model: string, u: Usage): number {
  const p = PRICES[model];
  if (!p) throw new Error('unpriced_model');
  const fresh = Math.max(0, u.input_tokens - u.cached_tokens);
  return Math.ceil(fresh * Math.max(p.input, p.cacheWrite) + u.cached_tokens * p.cachedInput + u.output_tokens * p.output);
}
/** The same usage at list price (uncached input at the input rate), for reporting beside the conservative figure. */
export function listCostMicroUsd(model: string, u: Usage): number {
  const p = PRICES[model];
  return Math.ceil(Math.max(0, u.input_tokens - u.cached_tokens) * p.input + u.cached_tokens * p.cachedInput + u.output_tokens * p.output);
}

export interface ProviderCall { model: string; task: TaskSpec; input: unknown; timeoutMs?: number }
export type ProviderResult =
  | { ok: true; output: unknown; usage: Usage; latencyMs: number; status: string }
  /** sent: the request may have reached the provider (it may bill); retry: worth another attempt. */
  | { ok: false; error: string; sent: boolean; retry: boolean; usage?: Usage; latencyMs: number };

export interface Provider { name: string; call(c: ProviderCall): Promise<ProviderResult> }

export function openAiProvider(apiKey: string, fetchFn: typeof fetch = fetch, base = 'https://api.openai.com/v1'): Provider {
  return {
    name: 'openai',
    async call({ model, task, input, timeoutMs = 45_000 }) {
      const t0 = Date.now();
      const body = {
        model,
        store: false,
        instructions: task.system,
        input: JSON.stringify(input),
        max_output_tokens: task.maxOutputTokens(input),
        reasoning: { effort: task.reasoning },
        text: { format: { type: 'json_schema', name: task.name.replace(/-/g, '_'), schema: task.schema(input), strict: true } },
      };
      let res: Response;
      try {
        res = await fetchFn(`${base}/responses`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      } catch (e) {
        // A timeout or a dropped connection: it may have been processed. Count it as spent; worth one more try.
        return { ok: false, error: (e as Error).name === 'TimeoutError' ? 'timeout' : 'network', sent: true, retry: true, latencyMs: Date.now() - t0 };
      }
      const latencyMs = Date.now() - t0;
      const j = await res.json().catch(() => null) as Record<string, unknown> | null;
      const usage = readUsage(j?.usage);
      if (!res.ok) {
        // 4xx (bad request, auth, unknown model, quota): refused before any inference, not billed. A rate limit (429)
        // or 5xx is worth retrying; an exhausted quota or billing problem (429 insufficient_quota) is not.
        const code = String(((j?.error as Record<string, unknown> | undefined)?.code ?? (j?.error as Record<string, unknown> | undefined)?.type) ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 22);
        const quota = /quota|billing|credit/.test(code);
        const retry = (res.status === 429 && !quota) || res.status >= 500;
        return { ok: false, error: `http-${res.status}${code ? `-${code}` : ''}`, sent: res.status >= 500, retry, usage: usage ?? undefined, latencyMs };
      }
      const text = outputText(j);
      if (!usage) return { ok: false, error: 'no-usage', sent: true, retry: false, latencyMs };
      if (j?.status && j.status !== 'completed') return { ok: false, error: `status-${String(j.status)}`, sent: true, retry: false, usage, latencyMs };
      try { return { ok: true, output: JSON.parse(text ?? ''), usage, latencyMs, status: 'completed' }; }
      catch { return { ok: false, error: 'not-json', sent: true, retry: false, usage, latencyMs }; }
    },
  };
}

function readUsage(u: unknown): Usage | null {
  if (!u || typeof u !== 'object') return null;
  const x = u as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : 0);
  if (typeof x.input_tokens !== 'number' || typeof x.output_tokens !== 'number') return null;
  return { input_tokens: n(x.input_tokens), cached_tokens: n((x.input_tokens_details as Record<string, unknown> | undefined)?.cached_tokens),
    output_tokens: n(x.output_tokens), reasoning_tokens: n((x.output_tokens_details as Record<string, unknown> | undefined)?.reasoning_tokens) };
}

/** The model's text: the convenience field when present, otherwise the first output_text part of a message. */
function outputText(j: Record<string, unknown> | null): string | null {
  if (!j) return null;
  if (typeof j.output_text === 'string') return j.output_text;
  for (const item of (Array.isArray(j.output) ? j.output : []) as Record<string, unknown>[]) {
    if (item?.type !== 'message') continue;
    for (const c of (Array.isArray(item.content) ? item.content : []) as Record<string, unknown>[]) if (c?.type === 'output_text' && typeof c.text === 'string') return c.text;
  }
  return null;
}

/** A scripted provider for tests and dry runs: never touches the network. */
export function fakeProvider(answer: (c: ProviderCall, attempt: number) => ProviderResult): Provider & { calls: ProviderCall[] } {
  const calls: ProviderCall[] = [];
  return { name: 'fake', calls, async call(c) { calls.push(c); return answer(c, calls.length); } };
}
