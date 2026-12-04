// Supabase Edge Function "studio-admin": the Product Studio's server side (docs/shop/PRODUCT_STUDIO.md).
// Logic: ../_shared/studio/admin-handler.ts. Verify JWT OFF: it checks the caller itself (signed-in shop admin;
// writes need the owner role). Needs migration 20261228000000_product_studio.sql. It never enables sales, never
// publishes an Etsy listing (owner-approved batches create DRAFTS only) and never converts a Gelato draft.
import * as PDFLib from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { createDb } from '../_shared/db.ts';
import { readEnv } from '../_shared/env.ts';
import { createStudioAdminHandler, BUCKET } from '../_shared/studio/admin-handler.ts';
import { loadStudioFonts, FONT_KEYS, sha256Hex } from '../_shared/studio/fonts.ts';
import { loadAssetLibrary } from '../_shared/studio/assets.ts';
import { libraryFromRegistry, ASSET_BUCKET, type AssetRow } from '../_shared/studio/registry.ts';
import { createEtsyClient } from '../_shared/house-rules/etsy-api.ts';
import { MEDIA_PUBLIC_BUCKET } from '../_shared/studio/image-plan.ts';
import type { OrderLine } from '../_shared/studio/fulfillment.ts';
import { offerSlugFromVariant, type BuildDeps } from '../_shared/studio/design.ts';

const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;
const gelatoKey = Deno.env.get('GELATO_API_KEY') || '';
// Fonts come from the live site (checksum-pinned); licensed art from this repository at a pinned commit.
const fontBase = (Deno.env.get('STUDIO_FONT_BASE_URL') || 'https://www.organizedmomcollective.com').replace(/\/$/, '');
const assetCommit = Deno.env.get('STUDIO_ASSET_COMMIT') || '';
const REPO_RAW = 'https://raw.githubusercontent.com/Mark-NYC/organized-mom-collective';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
if (serviceKey.startsWith('eyJ')) headers.Authorization = `Bearer ${serviceKey}`;
const db = createDb(supabaseUrl, serviceKey);
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** A private bucket: upload never overwrites (x-upsert false), signed links stay on this project's storage. */
function bucket(name: string) {
  return {
    async upload(path: string, bytes: Uint8Array, mediaType = 'application/pdf') {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${name}/${encodePath(path)}`, { method: 'POST', headers: { ...headers, 'Content-Type': mediaType, 'x-upsert': 'false' }, body: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mediaType }) });
      if (!r.ok && r.status !== 409 && r.status !== 400) throw new Error(`storage_upload_${r.status}`);
      // Storage answers 400 "Duplicate" for an existing object on some versions: confirm it is really there.
      if (r.status === 400 && !(await this.read(path))) throw new Error('storage_upload_400');
    },
    async read(path: string) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${name}/${encodePath(path)}`, { headers });
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
    async sign(path: string, seconds: number) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/sign/${name}/${encodePath(path)}`, { method: 'POST', headers, body: JSON.stringify({ expiresIn: seconds }) });
      if (!r.ok) throw new Error(`storage_sign_${r.status}`);
      const { signedURL } = await r.json() as { signedURL?: string };
      if (!signedURL) throw new Error('storage_sign_missing');
      const url = new URL(`/storage/v1${signedURL.startsWith('/') ? '' : '/'}${signedURL}`, supabaseUrl);
      if (url.origin !== new URL(supabaseUrl).origin || !url.pathname.startsWith(`/storage/v1/object/sign/${name}/`)) throw new Error('storage_sign_unexpected');
      return url.toString();
    },
    /** One-time upload URL for a NEW object (no upsert): the browser PUTs the file there with the anon key. */
    async signUpload(path: string) {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/${name}/${encodePath(path)}`, { method: 'POST', headers, body: '{}' });
      if (!r.ok) throw new Error(`storage_sign_upload_${r.status}`);
      const { url: rel } = await r.json() as { url?: string };
      if (!rel) throw new Error('storage_sign_upload_missing');
      const url = new URL(`/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`, supabaseUrl);
      if (url.origin !== new URL(supabaseUrl).origin || !url.pathname.startsWith(`/storage/v1/object/upload/sign/${name}/`)) throw new Error('storage_sign_upload_unexpected');
      return url.toString();
    },
  };
}
const printFiles = bucket(BUCKET);
const studioAssets = bucket(ASSET_BUCKET);
const publicMedia = bucket(MEDIA_PUBLIC_BUCKET);

let cached: BuildDeps | null = null;
async function buildDeps(): Promise<BuildDeps> {
  if (cached) return cached;
  const fonts = await loadStudioFonts(fontkit, async (file) => {
    const r = await fetch(fontBase + file, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`font_fetch_${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }, FONT_KEYS);
  const files = new Map<string, string | null>();
  if (/^[0-9a-f]{40}$/.test(assetCommit)) {
    const get = async (p: string) => { const r = await fetch(`${REPO_RAW}/${assetCommit}/${p}`, { redirect: 'error' }); return r.ok ? r.text() : null; };
    const manifest = await get('artwork/studio/assets/manifest.json');
    files.set('artwork/studio/assets/manifest.json', manifest);
    for (const a of manifest ? JSON.parse(manifest).assets ?? [] : []) files.set(a.file, await get(a.file));
  }
  // Artwork: the registry (approved, print-licensed, sha-checked) plus the pinned repository manifest, if any.
  const registered = await libraryFromRegistry(await db.select<AssetRow>('studio_assets', 'kind=eq.artwork&select=*'), (r) => (r.storage_path ? studioAssets.read(r.storage_path) : Promise.resolve(null)));
  cached = { pdfLib: PDFLib, fonts, assets: { ...(await loadAssetLibrary((p) => files.get(p) ?? null)), ...registered } };
  return cached;
}

async function loadOrderLine(channel: OrderLine['channel'], ref: string): Promise<OrderLine | null> {
  if (channel === 'website') {
    if (!UUID.test(ref)) return null;
    const [item] = await db.select<{ id: string; product_slug: string; quantity: number; unit_price_cents: number; personalization: Record<string, unknown> | null;
      shop_product_variants: { variant_key: string } | null;
      shop_orders: { paid_at: string | null; payment_status: string; fulfillment_status: string; email: string | null; shipping_name: string | null; shipping_address: Record<string, string> | null } }>(
      'shop_order_items', `id=eq.${ref}&select=id,product_slug,quantity,unit_price_cents,personalization,shop_product_variants(variant_key),shop_orders(paid_at,payment_status,fulfillment_status,email,shipping_name,shipping_address)`);
    if (!item?.personalization || !item.shop_product_variants) return null;
    // The line's product is the design; the variant says which size. Gates compare per-size offer slugs.
    const offer = offerSlugFromVariant(item.product_slug, item.shop_product_variants.variant_key);
    if (!offer) return null;
    const [slug, version] = String(item.personalization.design_version ?? '').split('@');
    const o = item.shop_orders, a = o.shipping_address ?? {};
    const [firstName, ...rest] = (o.shipping_name ?? '').trim().split(/\s+/);
    const recipient = a.line1 && a.city && a.state && a.postal_code && a.country === 'US' && o.email && firstName
      ? { firstName, lastName: rest.join(' ') || firstName, addressLine1: a.line1, addressLine2: a.line2 || undefined, city: a.city, state: a.state, postCode: a.postal_code, country: 'US' as const, email: o.email }
      : null;
    return { channel, externalRef: ref, productSlug: offer, quantity: item.quantity, designSlug: slug, designVersion: Number(version),
      configSha256: String(item.personalization.config_sha256 ?? ''), personalization: item.personalization.values ?? {}, paid: !!o.paid_at && o.payment_status === 'paid' && o.fulfillment_status === 'unfulfilled',
      unitPriceCents: item.unit_price_cents, recipient };
  }
  if (channel === 'sample') {
    const [r] = await db.select<{ id: string; design_slug: string; version: number; size: string; product_slug: string; personalization: Record<string, unknown>; recipient: OrderLine['recipient'] }>(
      'studio_sample_orders', `id=eq.${encodeURIComponent(ref)}&select=*`);
    if (!r) return null;
    const [v] = await db.select<{ config_sha256: string }>('studio_design_versions', `design_slug=eq.${encodeURIComponent(r.design_slug)}&version=eq.${r.version}&select=config_sha256`);
    const [d] = await db.select<{ offers: { size: string; priceCents: number }[] }>('studio_designs', `slug=eq.${encodeURIComponent(r.design_slug)}&select=offers`);
    // An owner test print: "paid" means owner-authorized; it still only ever becomes a Gelato draft.
    return { channel, externalRef: ref, productSlug: r.product_slug, quantity: 1, designSlug: r.design_slug, designVersion: r.version, configSha256: v?.config_sha256 ?? '',
      personalization: r.personalization, paid: true, unitPriceCents: d?.offers.find((o) => o.size === r.size)?.priceCents ?? 0, recipient: r.recipient };
  }
  if (channel === 'etsy') {
    const [r] = await db.select<{ transaction_id: string; product_slug: string; design_slug: string; design_version: number; quantity: number; unit_price_cents: number | null; status: string; personalization: Record<string, unknown> | null; recipient: OrderLine['recipient']; problems: string[] }>(
      'studio_etsy_orders', `transaction_id=eq.${encodeURIComponent(ref)}&select=*`);
    if (!r || r.status !== 'ready' || r.problems.length) return null;
    const [v] = await db.select<{ config_sha256: string }>('studio_design_versions', `design_slug=eq.${encodeURIComponent(r.design_slug)}&version=eq.${r.design_version}&select=config_sha256`);
    return { channel, externalRef: ref, productSlug: r.product_slug, quantity: r.quantity, designSlug: r.design_slug, designVersion: r.design_version, configSha256: v?.config_sha256 ?? '',
      personalization: r.personalization ?? {}, paid: true, unitPriceCents: r.unit_price_cents ?? 0, recipient: r.recipient };
  }
  return null;
}

Deno.serve(createStudioAdminHandler({
  allowedOrigins: readEnv((k) => Deno.env.get(k)).allowedOrigins,
  async authorize(req) {
    if (!supabaseUrl || !serviceKey) return null;
    const bearer = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return null;
    const r = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${bearer}` } });
    if (!r.ok) return null;
    const user = await r.json();
    if (!user.id || !UUID.test(user.id)) return null;
    const [row] = await db.select<{ role: string }>('admin_users', `user_id=eq.${user.id}&select=role`);
    return row ? { userId: user.id, role: row.role === 'owner' ? 'owner' : 'staff' } : null;
  },
  db,
  async insert(table, row, opts) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}`, { method: 'POST', headers: { ...headers, Prefer: `return=representation${opts?.ignoreDuplicates ? ',resolution=ignore-duplicates' : ''}` }, body: JSON.stringify(row) });
    if (!r.ok) throw new Error(`insert_${table}_${r.status}`);
    return r.json();
  },
  async update(table, filter, patch) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    if (!r.ok) throw new Error(`update_${table}_${r.status}`);
  },
  storage: { upload: (p, b) => printFiles.upload(p, b), read: (p) => printFiles.read(p), sign: (p, s) => printFiles.sign(p, s) },
  assets: studioAssets,
  publicMedia: { upload: (p, b, t) => publicMedia.upload(p, b, t) },
  etsy: Deno.env.get('ETSY_API_KEY') ? createEtsyClient({ fetch, keystring: Deno.env.get('ETSY_API_KEY') || '', sharedSecret: Deno.env.get('ETSY_SHARED_SECRET') || '', db,
    async update(table, filter, patch) { const r = await fetch(`${supabaseUrl}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(patch) }); if (!r.ok) throw new Error(`update_${table}_${r.status}`); } }) as never : undefined,
  buildDeps,
  sha256: sha256Hex,
  loadOrderLine,
  gelato: { fetch, key: gelatoKey },
}));
