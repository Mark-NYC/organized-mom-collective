// Supabase Edge Function "shop-house-rules-checkout": public checkout for the personalized Family House
// Rules sign. Closed until the owner activates the product and enables variants (supabase/GELATO.md →
// Family House Rules). Logic: ../_shared/house-rules/checkout-handler.ts. Verify JWT OFF (public).
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { depsFromEnv } from '../_shared/deps.ts';
import { checkAvailability } from '../_shared/family-values/gelato.ts';
import { createHouseRulesCheckoutHandler } from '../_shared/house-rules/checkout-handler.ts';
import { FONTS, type FontKey } from '../_shared/house-rules/design.ts';

const deps = depsFromEnv((key) => Deno.env.get(key));
const gelatoKey = Deno.env.get('GELATO_API_KEY') ?? '';
const fontOrigin = (Deno.env.get('HOUSE_RULES_FONT_ORIGIN') || 'https://www.organizedmomcollective.com').replace(/\/$/, '');
const fontCache = new Map<FontKey, Uint8Array>();

Deno.serve(createHouseRulesCheckoutHandler({
  ...deps,
  async checkVariant(uid) {
    if (!gelatoKey) throw new Error('gelato_not_configured');
    const [result] = await checkAvailability(fetch, gelatoKey, [uid]);
    return result;
  },
  fontkit,
  async fontBytes(key) {
    const cached = fontCache.get(key);
    if (cached) return cached;
    const r = await fetch(`${fontOrigin}${FONTS[key].path}${key}.ttf`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`font_fetch_${key}_${r.status}`);
    const bytes = new Uint8Array(await r.arrayBuffer()); // checksum verified by loadFonts
    fontCache.set(key, bytes);
    return bytes;
  },
}));
