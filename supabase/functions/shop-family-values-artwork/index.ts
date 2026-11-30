// Supabase Edge Function: generates a personalized Family Values Poster print file (admin only)
// and stores it in the PRIVATE `gelato-print-files` bucket. Logic and tests: ../_shared/family-values/.
// Does not contact Gelato and creates no orders. Setup: supabase/GELATO.md → Family Values Poster.
// Deploy with its _shared/family-values files (CLI `supabase functions deploy`), Verify JWT OFF:
// it checks the caller itself (shop admin session, or an unexpired lookup token).
import * as PDFLib from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { ARTWORK_BUCKET, createArtworkHandler, type Variant } from '../_shared/family-values/artwork-handler.ts';
import type { FontKey } from '../_shared/family-values/design.ts';

const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;
const fontBase = (Deno.env.get('FAMILY_VALUES_FONT_BASE_URL') || 'https://www.organizedmomcollective.com/fonts/family-values/').replace(/\/?$/, '/');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dbHeaders: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
if (serviceKey.startsWith('eyJ')) dbHeaders.Authorization = 'Bearer ' + serviceKey;

async function rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, { method: 'POST', headers: dbHeaders, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`database_rpc_${name}_${r.status}`);
  return await r.json() as T;
}
async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(createArtworkHandler({
  async authorized(req) {
    if (!supabaseUrl || !serviceKey) return false;
    const token = req.headers.get('x-lookup-token') || '';
    if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) return await rpc<boolean>('shop_gelato_lookup_token_valid', { p_hash: await sha256(token) });
    const bearer = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return false;
    const r = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: 'Bearer ' + bearer } });
    if (!r.ok) return false;
    const user = await r.json();
    return !!user.id && UUID.test(user.id) && await rpc<boolean>('shop_is_admin_user', { p_user: user.id });
  },
  pdfLib: PDFLib,
  fontkit,
  async fontBytes(key: FontKey) {
    const r = await fetch(`${fontBase}${key}.ttf`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`font_fetch_${key}_${r.status}`);
    return new Uint8Array(await r.arrayBuffer()); // checksum verified by loadFonts
  },
  async findVariant(variantKey) {
    const r = await fetch(`${supabaseUrl}/rest/v1/shop_product_variants?variant_key=eq.${encodeURIComponent(variantKey)}`
      + '&select=id,product_id,variant_key,gelato_product_uid,enabled,shop_products!inner(slug)&shop_products.slug=eq.family-values-poster', { headers: dbHeaders });
    if (!r.ok) throw new Error(`database_query_${r.status}`);
    const rows = await r.json() as Variant[];
    return rows[0] ?? null;
  },
  async upload(path, bytes) {
    const r = await fetch(`${supabaseUrl}/storage/v1/object/${ARTWORK_BUCKET}/${path}`, {
      method: 'POST', headers: { ...dbHeaders, 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: bytes,
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`storage_upload_${r.status}`);
  },
  async insertArtwork(row) {
    const r = await fetch(`${supabaseUrl}/rest/v1/shop_personalized_artwork`, {
      method: 'POST', headers: { ...dbHeaders, Prefer: 'return=minimal' }, body: JSON.stringify(row),
    });
    if (!r.ok) throw new Error(`database_insert_${r.status}`);
  },
  newId: () => crypto.randomUUID(),
}));
