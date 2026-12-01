/**
 * Read-only Etsy Open API v3 access for the house-rules order queue, using the shop connection that
 * /admin/etsy (shop-etsy-admin) already authorized and stores in public.etsy_connections (scopes include
 * transactions_r). Same token rules as shop-etsy-admin: x-api-key is "keystring:shared_secret", an access
 * token is refreshed when it has under two minutes left, and the rotated refresh token is saved back.
 * Reads only: getShopReceipts (paid, not shipped), which includes each receipt's transactions.
 * Runtime-neutral; credentials are passed in and never returned.
 */
import type { Db } from '../db.ts';
import type { EtsyReceipt } from './etsy.ts';

const API = 'https://openapi.etsy.com/v3/application/';
const TOKEN = 'https://openapi.etsy.com/v3/public/oauth/token';

export interface EtsyReaderDeps {
  fetch: typeof fetch;
  keystring: string;
  sharedSecret: string;
  db: Db;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  /** Upper bound on receipts read per import (100 per page). */
  maxReceipts?: number;
}

interface Connection { owner_id: string; shop_id: string; access_token: string; refresh_token: string; expires_at: string }

export function createEtsyReader(deps: EtsyReaderDeps) {
  const apiKey = `${deps.keystring}:${deps.sharedSecret}`;

  async function connection(): Promise<Connection> {
    const rows = await deps.db.select<Connection>('etsy_connections', 'select=owner_id,shop_id,access_token,refresh_token,expires_at');
    const shops = new Set(rows.map((r) => r.shop_id));
    if (!rows.length) throw new Error('etsy_not_connected');
    if (shops.size > 1) throw new Error('etsy_multiple_shops');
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
    }
    return c;
  }

  async function get<T>(path: string, access: string): Promise<T> {
    const r = await deps.fetch(API + path, { headers: { 'x-api-key': apiKey, Authorization: `Bearer ${access}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`etsy_read_${r.status}`);
    return r.json() as Promise<T>;
  }

  return {
    /** Paid, not-yet-shipped receipts with their transactions, newest first. */
    async receipts(): Promise<EtsyReceipt[]> {
      if (!deps.keystring || !deps.sharedSecret) throw new Error('etsy_credentials_missing');
      const c = await connection();
      const out: EtsyReceipt[] = [];
      const max = deps.maxReceipts ?? 300;
      for (let offset = 0; offset < max; offset += 100) {
        const page = await get<{ count?: number; results?: EtsyReceipt[] }>(
          `shops/${c.shop_id}/receipts?was_paid=true&was_shipped=false&was_canceled=false&limit=100&offset=${offset}&sort_on=created&sort_order=desc`, c.access_token);
        const results = page.results ?? [];
        out.push(...results);
        if (results.length < 100) break;
      }
      return out;
    },
  };
}
