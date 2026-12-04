import { createEtsyReader } from '../_shared/house-rules/etsy-api.ts';
// Supabase Edge Function "shop-our-children-admin": owner-only Our Children tools (availability, proofs,
// sample, order and preview DRAFTS in Gelato; never production orders). Verify JWT OFF: it checks the caller
// itself (signed-in shop admin; the scheduled availability job and owner tooling use a 15-minute lookup token
// that allows refresh-availability, self-test, quote-shipping, gelato-order and the once-per-combination
// preview-drafts). Logic: ../_shared/our-children/admin-handler.ts. Plumbing mirrors shop-house-rules-admin.
// The print font and artwork are bundled into this function (../_shared/our-children/assets/).
import * as PDFLib from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { createDb } from '../_shared/db.ts';
import { readEnv } from '../_shared/env.ts';
import { signedStorageUrl } from '../_shared/family-values/admin-handler.ts';
import { getGelatoOrder, quoteShipping } from '../_shared/house-rules/gelato-quote.ts';
import { embeddedAssets } from '../_shared/our-children/assets.ts';
import { ARTWORK_BUCKET, createOurChildrenAdminHandler, liveGelato } from '../_shared/our-children/admin-handler.ts';

const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;
const gelatoKey = Deno.env.get('GELATO_API_KEY') || '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
if (serviceKey.startsWith('eyJ')) headers.Authorization = `Bearer ${serviceKey}`;
const db = createDb(supabaseUrl, serviceKey);
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(createOurChildrenAdminHandler({
  allowedOrigins: readEnv((k) => Deno.env.get(k)).allowedOrigins,
  async authorize(req) {
    if (!supabaseUrl || !serviceKey) return null;
    const token = req.headers.get('x-lookup-token') || '';
    if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      return (await db.rpc<boolean>('shop_gelato_lookup_token_valid', { p_hash: await sha256(token) })) ? { kind: 'token' } : null;
    }
    const bearer = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return null;
    const r = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` } });
    if (!r.ok) return null;
    const user = await r.json();
    if (!user.id || !UUID.test(user.id)) return null;
    return (await db.rpc<boolean>('shop_is_admin_user', { p_user: user.id })) ? { kind: 'admin', userId: user.id } : null;
  },
  async consumeEtsyRegistrationToken(req) {
    const token = req.headers.get('x-lookup-token') ?? '';
    if (!supabaseUrl || !serviceKey || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) return false;
    const hash = await sha256(`our-children-etsy-registration:${token}`);
    const r = await fetch(`${supabaseUrl}/rest/v1/shop_gelato_lookup_tokens?token_hash=eq.${hash}&expires_at=gt.now&select=token_hash`, {
      method: 'DELETE', headers: { ...headers, Prefer: 'return=representation' }, signal: AbortSignal.timeout(15000),
    });
    return r.ok && (await r.json()).length === 1;
  },
  db,
  etsy: createEtsyReader({
    fetch, db, keystring: Deno.env.get('ETSY_API_KEY') || '', sharedSecret: Deno.env.get('ETSY_SHARED_SECRET') || '',
    async update(table, filter, patch) {
      const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, {
        method: 'PATCH', headers, body: JSON.stringify(patch), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`etsy_connection_update_${r.status}`);
    },
  }),
  async insert(table, row) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}`, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!r.ok) throw new Error(`insert_${table}_${r.status}`);
  },
  async update(table, filter, patch) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    if (!r.ok) throw new Error(`update_${table}_${r.status}`);
  },
  storage: {
    async upload(path, bytes) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${ARTWORK_BUCKET}/${encodePath(path)}`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: Uint8Array.from(bytes), signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw new Error(`storage_upload_${r.status}`);
    },
    async sign(path, seconds) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/sign/${ARTWORK_BUCKET}/${encodePath(path)}`, {
        method: 'POST', headers, body: JSON.stringify({ expiresIn: seconds }), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`storage_sign_${r.status}`);
      const data = await r.json() as { signedURL?: string; signedUrl?: string };
      const rel = data.signedURL ?? data.signedUrl;
      if (!rel) throw new Error('storage_sign_missing');
      return signedStorageUrl(supabaseUrl, rel, ARTWORK_BUCKET);
    },
    async remove(path) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${ARTWORK_BUCKET}`, {
        method: 'DELETE', headers, body: JSON.stringify({ prefixes: [path] }), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`storage_remove_${r.status}`);
    },
    async probe(url) {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      return { status: r.status, bytes: (await r.arrayBuffer()).byteLength };
    },
    publicUrl: (path) => `${supabaseUrl}/storage/v1/object/public/${ARTWORK_BUCKET}/${encodePath(path)}`,
  },
  gelato: {
    check: (uids) => (gelatoKey ? liveGelato(fetch, gelatoKey).check(uids) : Promise.reject(new Error('gelato_not_configured'))),
    draft: (payload) => (gelatoKey ? liveGelato(fetch, gelatoKey).draft(payload) : Promise.resolve({ ok: false, uncertain: false, code: 'gelato_not_configured' })),
    quote: (uid, address) => quoteShipping(fetch, gelatoKey, uid, address, () => crypto.randomUUID()),
    order: (id) => (gelatoKey ? getGelatoOrder(fetch, gelatoKey, id) : Promise.resolve({ error: 'gelato_not_configured' })),
    async deleteDraft(id) {
      if (!gelatoKey || !/^[A-Za-z0-9-]{8,64}$/.test(id)) return { ok: false, status: 0 };
      const r = await fetch(`https://order.gelatoapis.com/v4/orders/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: { 'X-API-KEY': gelatoKey, Accept: 'application/json' }, signal: AbortSignal.timeout(20000),
      });
      return { ok: r.ok, status: r.status };
    },
  },
  pdfLib: PDFLib,
  assets: () => embeddedAssets(fontkit),
  newId: () => crypto.randomUUID(),
}));
