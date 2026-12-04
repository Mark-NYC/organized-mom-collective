// Supabase Edge Function "shop-our-children-checkout": public checkout for the personalized Our Children
// framed print. Closed until the owner activates the product and enables sizes (docs/shop/OUR_CHILDREN.md).
// Logic: ../_shared/our-children/checkout-handler.ts. Verify JWT OFF (public). The print font and artwork
// are bundled into this function (../_shared/our-children/assets/): no font or artwork is fetched at runtime.
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { depsFromEnv } from '../_shared/deps.ts';
import { checkAvailability } from '../_shared/family-values/gelato.ts';
import { embeddedAssets } from '../_shared/our-children/assets.ts';
import { createOurChildrenCheckoutHandler } from '../_shared/our-children/checkout-handler.ts';

const deps = depsFromEnv((key) => Deno.env.get(key));
const gelatoKey = Deno.env.get('GELATO_API_KEY') ?? '';

Deno.serve(createOurChildrenCheckoutHandler({
  ...deps,
  async checkVariant(uid) {
    if (!gelatoKey) throw new Error('gelato_not_configured');
    const [result] = await checkAvailability(fetch, gelatoKey, [uid]);
    return result;
  },
  assets: () => embeddedAssets(fontkit),
}));
