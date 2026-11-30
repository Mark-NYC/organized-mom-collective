// Supabase Edge Function "shop-poster-checkout": public checkout for the personalized Family Values
// Poster. Closed until the owner enables the product and its variants (supabase/GELATO.md).
// Logic: ../_shared/family-values/checkout-handler.ts. Verify JWT OFF (public, like shop-checkout).
import { depsFromEnv } from '../_shared/deps.ts';
import { createPosterCheckoutHandler } from '../_shared/family-values/checkout-handler.ts';
import { checkAvailability } from '../_shared/family-values/gelato.ts';

const deps = depsFromEnv((key) => Deno.env.get(key));
const gelatoKey = Deno.env.get('GELATO_API_KEY') ?? '';

Deno.serve(createPosterCheckoutHandler({
  ...deps,
  async checkVariant(uid) {
    if (!gelatoKey) throw new Error('gelato_not_configured');
    const [result] = await checkAvailability(fetch, gelatoKey, [uid]);
    return result;
  },
}));
