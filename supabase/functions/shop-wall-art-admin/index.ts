// Supabase Edge Function "shop-wall-art-admin": owner-only tools for framed wall art, every design
// (natural wood frame): designs, uploads, print files, availability, shipping quotes, unpaid Gelato DRAFTS
// for website and Etsy orders. Never production orders. Verify JWT OFF: it checks the caller itself (signed-in
// shop admin, or a short-lived lookup token for the read-only / preview actions and the scheduled job).
// Logic: ../_shared/wall-art/admin-handler.ts. Plumbing mirrors shop-house-rules-admin/index.ts.
import * as PDFLib from 'npm:pdf-lib@1.17.1';
import { createDb } from '../_shared/db.ts';
import { readEnv } from '../_shared/env.ts';
import { getGelatoOrder, quoteShipping } from '../_shared/house-rules/gelato-quote.ts';
import { createEtsyReader } from '../_shared/house-rules/etsy-api.ts';
import { ARTWORK_BUCKET, COMMIT_SHA, IMAGE_BUCKET, REPO_ARTWORK_PATH, REPO_IMAGE_PATH, createWallArtAdminHandler, liveGelato } from '../_shared/wall-art/admin-handler.ts';

const SUPPORT_EMAIL = 'contact@organizedmomcollective.com';
const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;
const gelatoKey = Deno.env.get('GELATO_API_KEY') || '';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
if (serviceKey.startsWith('eyJ')) headers.Authorization = `Bearer ${serviceKey}`;
const db = createDb(supabaseUrl, serviceKey);
/** Same check as family-values/admin-handler.ts signedStorageUrl (inlined to keep this bundle small). */
function signedStorageUrl(base: string, relative: string, bucket: string): string {
  const path = relative.startsWith('/storage/v1/') ? relative : `/storage/v1${relative.startsWith('/') ? '' : '/'}${relative}`;
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin || !url.pathname.startsWith(`/storage/v1/object/sign/${bucket}/`) || !url.searchParams.get('token')) throw new Error('storage_sign_unexpected');
  return url.toString();
}
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function update(table: string, filter: string, patch: Record<string, unknown>) {
  const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
  if (!r.ok) throw new Error(`update_${table}_${r.status}`);
}
const etsyKey = Deno.env.get('ETSY_API_KEY') || '';
// Optional: Cloudflare Pages → Settings → Builds → Deploy hooks. Rebuilds the static site (pages, /shop, sitemap).
const deployHook = Deno.env.get('CLOUDFLARE_DEPLOY_HOOK_URL') || '';
// Optional instant rebuild without Cloudflare access: a fine-grained GitHub token limited to this repository
// with the single permission "Actions: read and write" starts the wall-art-sync workflow at once.
// Without either secret the scheduled wall-art-sync workflow still rebuilds within about 15 minutes.
const dispatchToken = Deno.env.get('GITHUB_DISPATCH_TOKEN') || '';
const SYNC_WORKFLOW = 'https://api.github.com/repos/Mark-NYC/organized-mom-collective/actions/workflows/wall-art-sync.yml/dispatches';
const etsySecret = Deno.env.get('ETSY_SHARED_SECRET') || '';
const REPO_RAW = 'https://raw.githubusercontent.com/Mark-NYC/organized-mom-collective';

Deno.serve(createWallArtAdminHandler({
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
  db,
  async insert(table, row) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}`, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!r.ok) throw new Error(`insert_${table}_${r.status}`);
  },
  update,
  storage: {
    async download(path, bucket = ARTWORK_BUCKET) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${encodePath(path)}`, { headers, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`storage_download_${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    },
    async upload(path, bytes, opts) {
      const bucket = opts?.bucket ?? ARTWORK_BUCKET;
      if (bucket !== ARTWORK_BUCKET && bucket !== IMAGE_BUCKET) throw new Error('bucket_not_allowed');
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${encodePath(path)}`, {
        method: 'POST', headers: { ...headers, 'Content-Type': opts?.contentType ?? 'application/pdf', 'x-upsert': 'false' }, body: new Blob([bytes as Uint8Array<ArrayBuffer>]), signal: AbortSignal.timeout(20000),
      });
      if (r.status === 409 || r.status === 400) {
        const t = await r.text();
        if (/exists|Duplicate/i.test(t)) return false;
        throw new Error(`storage_upload_${r.status}`);
      }
      if (!r.ok) throw new Error(`storage_upload_${r.status}`);
      return true;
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
    // One-time upload URL: the browser PUTs the file straight to private (or image) storage; never overwrites.
    async signUpload(path, bucket) {
      if (bucket !== ARTWORK_BUCKET && bucket !== IMAGE_BUCKET) throw new Error('bucket_not_allowed');
      const r = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${encodePath(path)}`, {
        method: 'POST', headers: { ...headers, 'x-upsert': 'false' }, body: '{}', signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`storage_upload_sign_${r.status}`);
      const data = await r.json() as { url?: string };
      if (!data.url) throw new Error('storage_upload_sign_missing');
      const url = new URL(`/storage/v1${data.url.startsWith('/') ? '' : '/'}${data.url}`, supabaseUrl);
      if (!url.pathname.startsWith(`/storage/v1/object/upload/sign/${bucket}/`) || !url.searchParams.get('token')) throw new Error('storage_upload_sign_unexpected');
      return url.toString();
    },
    publicUrl: (path, bucket) => `${supabaseUrl}/storage/v1/object/public/${bucket}/${encodePath(path)}`,
  },
  gelato: {
    check: (uids) => (gelatoKey ? liveGelato(fetch, gelatoKey).check(uids) : Promise.reject(new Error('gelato_not_configured'))),
    draft: (payload) => (gelatoKey ? liveGelato(fetch, gelatoKey).draft(payload) : Promise.resolve({ ok: false, uncertain: false, code: 'gelato_not_configured' })),
    quote: (uid, address) => quoteShipping(fetch, gelatoKey, uid, address, () => crypto.randomUUID()),
    order: (id) => (gelatoKey ? getGelatoOrder(fetch, gelatoKey, id) : Promise.resolve({ error: 'gelato_not_configured' })),
  },
  pdfLib: PDFLib,
  // Photos committed to this (public) repository, at a pinned commit. Fixed origin; the handler validates the path.
  async repoFile(commit, path) {
    if (!COMMIT_SHA.test(commit) || !(REPO_IMAGE_PATH.test(path) || REPO_ARTWORK_PATH.test(path))) throw new Error('repo_path_not_allowed');
    const r = await fetch(`${REPO_RAW}/${commit}/${path}`, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`repo_file_${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  },
  newId: () => crypto.randomUUID(),
  // Read-only Etsy access through the shop connection authorized on /admin/etsy.
  etsy: etsyKey && etsySecret ? createEtsyReader({ fetch, keystring: etsyKey, sharedSecret: etsySecret, db, update }) : undefined,
  etsyContactEmail: SUPPORT_EMAIL,
  publishSite: deployHook
    ? async () => (await fetch(deployHook, { method: 'POST', signal: AbortSignal.timeout(15000) })).ok
    : dispatchToken
      ? async () => (await fetch(SYNC_WORKFLOW, {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${dispatchToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'omc-wall-art-admin' },
        body: JSON.stringify({ ref: 'main' }),
      })).status === 204
      : undefined,
}));
