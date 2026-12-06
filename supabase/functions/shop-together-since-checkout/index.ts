// Supabase Edge Function "shop-together-since-checkout": public checkout for the personalized Together Since
// framed print. Closed until the owner activates the product and enables sizes (docs/shop/TOGETHER_SINCE.md).
// Logic: ../_shared/together-since/checkout-handler.ts. Verify JWT OFF (public). Print fonts are fetched from
// the site and checksum-verified (../_shared/together-since/fonts.ts).
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { depsFromEnv } from '../_shared/deps.ts';
import { checkAvailability } from '../_shared/family-values/gelato.ts';
import { createTogetherSinceCheckoutHandler } from '../_shared/together-since/checkout-handler.ts';
import { createFontLoader } from '../_shared/together-since/fonts.ts';

const deps = depsFromEnv((key) => Deno.env.get(key));
const gelatoKey = Deno.env.get('GELATO_API_KEY') ?? '';
const fontBase = Deno.env.get('STUDIO_FONT_BASE_URL') || 'https://www.organizedmomcollective.com';

Deno.serve(createTogetherSinceCheckoutHandler({
  ...deps,
  async checkVariant(uid) {
    if (!gelatoKey) throw new Error('gelato_not_configured');
    const [result] = await checkAvailability(fetch, gelatoKey, [uid]);
    return result;
  },
  fonts: createFontLoader(fontkit, fetch, fontBase),
}));
