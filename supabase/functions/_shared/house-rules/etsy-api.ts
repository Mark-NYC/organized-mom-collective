/**
 * Etsy Open API v3 access for the house-rules tools, using the shop connection that /admin/etsy
 * (shop-etsy-admin) already authorized and stores in public.etsy_connections. Same token rules as
 * shop-etsy-admin: x-api-key is "keystring:shared_secret", an access token is refreshed when it has under
 * two minutes left, and the rotated refresh token is saved back (so the two functions never disagree).
 *
 * READ-ONLY (owner decision 2026-12-01: the listing is created by hand in Etsy): receipts for the order
 * queue, the token's granted scopes, and listing reads to check a registered listing against our mapping.
 * The only write is saving a refreshed token to our own database. Nothing is ever sent to Etsy but GETs
 * (and the OAuth token refresh / tokenScopes check, which change nothing in the shop).
 * Exception: `send` exists for the Product Studio's batch-approved DRAFT listings only (studio/etsy-run.ts,
 * behind etsyWriteGate). The house-rules tools never call it.
 * Runtime-neutral; credentials are passed in and never returned.
 */
import type { Db } from '../db.ts';
import type { EtsyReceipt } from './etsy.ts';

export const ETSY_API = 'https://openapi.etsy.com/v3/application/';
const TOKEN = 'https://openapi.etsy.com/v3/public/oauth/token';

export interface EtsyClientDeps {
  fetch: typeof fetch;
  keystring: string;
  sharedSecret: string;
  db: Db;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  /** Upper bound on receipts read per import (100 per page). */
  maxReceipts?: number;
}

interface Connection { owner_id: string; shop_id: string; access_token: string; refresh_token: string; expires_at: string }

export class EtsyHttpError extends Error {
  constructor(public status: number, public body: string) { super(`etsy_${status}`); }
}

export function createEtsyClient(deps: EtsyClientDeps) {
  const apiKey = `${deps.keystring}:${deps.sharedSecret}`;
  let refreshed = false;

  async function connection(): Promise<Connection> {
    if (!deps.keystring || !deps.sharedSecret) throw new Error('etsy_credentials_missing');
    const rows = await deps.db.select<Connection>('etsy_connections', 'select=owner_id,shop_id,access_token,refresh_token,expires_at');
    if (!rows.length) throw new Error('etsy_not_connected');
    if (new Set(rows.map((r) => r.shop_id)).size > 1) throw new Error('etsy_multiple_shops');
    let c = rows[0];
    if (!/^\d+$/.test(c.shop_id)) throw new Error('etsy_bad_shop_id');
    if (Date.parse(c.expires_at) < Date.now() + 120_000) {
      const r = await deps.fetch(TOKEN, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': apiKey },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: deps.keystring, refresh_token: c.refresh_token }), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`etsy_refresh_${r.status}`);
      const t = await r.json() as { access_token?: string; refresh_token?: string; expires_in?: number };
      if (typeof t.access_token !== 'string' || typeof t.refresh_token !== 'string' || !Number.isFinite(t.expires_in)) throw new Error('etsy_refresh_invalid');
      const patch = { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: new Date(Date.now() + t.expires_in! * 1000).toISOString() };
      await deps.update('etsy_connections', `owner_id=eq.${c.owner_id}`, patch);
      c = { ...c, ...patch };
      refreshed = true;
    }
    return c;
  }

  async function get<T>(path: string): Promise<T> {
    const c = await connection();
    const r = await deps.fetch(ETSY_API + path.replace('{shop_id}', c.shop_id), {
      method: 'GET', headers: { 'x-api-key': apiKey, Authorization: `Bearer ${c.access_token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30000),
    });
    const text = await r.text();
    if (!r.ok) throw new EtsyHttpError(r.status, text.slice(0, 600));
    return (text ? JSON.parse(text) : null) as T;
  }

  /** A write (POST/PUT/PATCH) for the studio's approved draft batches only. Body is form, multipart or JSON. */
  async function send<T>(method: 'POST' | 'PUT' | 'PATCH', path: string, body: URLSearchParams | FormData | string): Promise<T> {
    const c = await connection();
    const h: Record<string, string> = { 'x-api-key': apiKey, Authorization: `Bearer ${c.access_token}`, Accept: 'application/json' };
    if (typeof body === 'string') h['Content-Type'] = 'application/json';
    const r = await deps.fetch(ETSY_API + path.replace('{shop_id}', c.shop_id), { method, headers: h, body, signal: AbortSignal.timeout(60000) });
    const text = await r.text();
    if (!r.ok) throw new EtsyHttpError(r.status, text.slice(0, 600));
    return (text ? JSON.parse(text) : null) as T;
  }

  return {
    send,
    shopId: async () => (await connection()).shop_id,
    wasRefreshed: () => refreshed,
    get,
    /** The granted OAuth scopes of the stored token (Etsy tokenScopes), and its expiry. */
    async scopes(): Promise<{ scopes: string[]; expires_at: string; refreshed: boolean }> {
      const c = await connection();
      const r = await deps.fetch(ETSY_API + 'scopes', {
        method: 'POST', headers: { 'x-api-key': apiKey, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: c.access_token }), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new EtsyHttpError(r.status, (await r.text()).slice(0, 300));
      const d = await r.json() as { scopes?: string[] };
      return { scopes: d.scopes ?? [], expires_at: c.expires_at, refreshed };
    },
    /** Paid, not-yet-shipped receipts with their transactions, newest first. */
    async receipts(): Promise<EtsyReceipt[]> {
      const out: EtsyReceipt[] = [];
      const max = deps.maxReceipts ?? 300;
      for (let offset = 0; offset < max; offset += 100) {
        const page = await get<{ results?: EtsyReceipt[] }>(
          `shops/{shop_id}/receipts?was_paid=true&was_shipped=false&was_canceled=false&limit=100&offset=${offset}&sort_on=created&sort_order=desc`);
        const results = page.results ?? [];
        out.push(...results);
        if (results.length < 100) break;
      }
      return out;
    },
  };
}
export type EtsyClient = ReturnType<typeof createEtsyClient>;

/** Kept for the order queue's dependency shape. */
export const createEtsyReader = (deps: EtsyClientDeps) => createEtsyClient(deps);
