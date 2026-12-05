// Supabase Edge Function "studio-checkout": the one public checkout for every Product Studio design
// (docs/shop/PRODUCT_STUDIO.md → Website). Closed until the owner activates a product and enables sizes.
// Logic: ../_shared/studio/checkout-handler.ts. Verify JWT OFF (public). Fonts are fetched from the live site and
// checked against their pinned SHA-256; artwork comes from the asset registry (approved, print-licensed, sha-checked).
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { depsFromEnv } from '../_shared/deps.ts';
import { checkAvailability } from '../_shared/family-values/gelato.ts';
import { createStudioCheckoutHandler } from '../_shared/studio/checkout-handler.ts';
import { loadAvailableStudioFonts, FONT_KEYS, type FontSet } from '../_shared/studio/fonts.ts';
import { libraryFromRegistry, ASSET_BUCKET, type AssetRow } from '../_shared/studio/registry.ts';
import type { AssetLibrary } from '../_shared/studio/compose.ts';

const deps = depsFromEnv((key) => Deno.env.get(key));
const gelatoKey = Deno.env.get('GELATO_API_KEY') ?? '';
const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const fontBase = (Deno.env.get('STUDIO_FONT_BASE_URL') || 'https://www.organizedmomcollective.com').replace(/\/$/, '');
const headers: Record<string, string> = { apikey: serviceKey };
if (serviceKey.startsWith('eyJ')) headers.Authorization = `Bearer ${serviceKey}`;

let cached: { fonts: FontSet; assets: AssetLibrary; at: number } | null = null;
async function build() {
  // Fonts never change in place (pinned hashes); artwork can be approved at any time, so refresh every 10 minutes.
  if (cached && Date.now() - cached.at < 600_000) return cached;
  const fonts = cached?.fonts ?? (await loadAvailableStudioFonts(fontkit, async (file) => {
    const r = await fetch(fontBase + file, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`font_fetch_${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }, FONT_KEYS)).fonts;
  const rows = await deps.db.select<AssetRow>('studio_assets', 'kind=eq.artwork&select=*');
  const assets = await libraryFromRegistry(rows, async (r) => {
    if (!r.storage_path) return null;
    const res = await fetch(`${supabaseUrl}/storage/v1/object/${ASSET_BUCKET}/${r.storage_path.split('/').map(encodeURIComponent).join('/')}`, { headers });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  });
  cached = { fonts, assets, at: Date.now() };
  return cached;
}

Deno.serve(createStudioCheckoutHandler({
  ...deps,
  async checkVariant(uid) {
    if (!gelatoKey) throw new Error('gelato_not_configured');
    const [result] = await checkAvailability(fetch, gelatoKey, [uid]);
    return result;
  },
  build,
}));
