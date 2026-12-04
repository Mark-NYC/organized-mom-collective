/**
 * POST /functions/v1/shop-our-children-checkout
 *   { action: "create", personalization } → { client_secret, session_id }
 *
 * Public, like the other shop checkouts, and closed by the same switches plus the product's own:
 * active with an order cap, variant enabled. Before anything is reserved:
 *   1. the design is validated (normalizePersonalization) and laid out with the embedded print font
 *      and artwork (layoutDesign): an unprintable character, a name too long for its line, a missing
 *      heart or ink near the frame is refused with the reason;
 *   2. the variant comes from the chosen size (never from the browser's price);
 *   3. Gelato is asked again whether that exact frame is fulfillable in the US (fail closed).
 * The order line stores the design plus DESIGN_VERSION (frozen by shop_personalization_frozen):
 * that snapshot is what gets printed. Payment verification, duplicate-event handling, abandoned
 * checkout release, refunds and the confirmation email are the shop's own (unchanged).
 */
import { checkoutError, sessionParams, type ReservedOrder } from '../checkout.ts';
import { DbError } from '../db.ts';
import { stripeBlockedReason, type ShopDeps } from '../deps.ts';
import { stripeTaxRates } from '../handlers/checkout.ts';
import { clientIp, corsHeaders, json, readJson, safeEqual, type Handler } from '../http.ts';
import { isAvailable, type VariantAvailability } from '../family-values/gelato.ts';
import { DESIGN_VERSION, normalizePersonalization, PRODUCT_SLUG, sizeSpec } from './design.ts';
import { issueMessage, layoutDesign, type ArtPaths, type GlyphFont } from './layout.ts';

export interface OurChildrenCheckoutDeps extends ShopDeps {
  /** Live Gelato check for one product UID (GELATO_API_KEY stays on the server). */
  checkVariant(productUid: string): Promise<VariantAvailability>;
  /** The embedded, checksum-verified print font and artwork (./assets.ts). */
  assets(): Promise<{ font: GlyphFont; art: ArtPaths }>;
}

export function createOurChildrenCheckoutHandler(deps: OurChildrenCheckoutDeps): Handler {
  return async (req) => {
    const cors = corsHeaders(req, deps.env.allowedOrigins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    const body = await readJson(req);
    if (!body || body.action !== 'create') return json({ error: 'invalid_request' }, 400, cors);

    const parsed = normalizePersonalization(body.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422, cors);
    const p = parsed.value;
    const size = sizeSpec(p.size);

    const blocked = stripeBlockedReason(deps);
    if (blocked) return json({ error: blocked }, 503, cors);

    try {
      // Same font, artwork and rules as the print file: an order that would not print cleanly is refused here.
      const { font, art } = await deps.assets();
      const fit = layoutDesign(p, font, art);
      if (!fit.ok) return json({ error: 'design_does_not_fit', details: fit.issues.map(issueMessage) }, 422, cors);

      let check: VariantAvailability;
      try {
        check = await deps.checkVariant(size.productUid);
      } catch {
        check = { product_uid: size.productUid, stock_status: 'unknown', us_supported: false, error: 'check_failed' };
      }
      await deps.db.rpc('shop_record_variant_availability', { p: [check] }).catch(() => null);
      if (!isAvailable(check)) return json({ error: 'sold_out', variant: size.variantKey }, 409, cors);

      const preview = Boolean(deps.env.previewToken) && safeEqual(req.headers.get('x-shop-preview') ?? '', deps.env.previewToken);
      let order: ReservedOrder;
      try {
        order = await deps.db.rpc<ReservedOrder>('shop_create_personalized_order', {
          p_product_slug: PRODUCT_SLUG, p_variant_key: size.variantKey, p_personalization: { ...p, design_version: DESIGN_VERSION },
          p_client: clientIp(req), p_preview: preview, p_livemode: deps.stripe.mode === 'live',
          p_public_allowed: deps.env.liveCheckoutEnabled, p_available: true,
        });
      } catch (err) {
        if (err instanceof DbError) {
          const e = checkoutError(err.message);
          if (e.code !== 'server_error') return json({ error: e.code, variant: size.variantKey }, e.status, cors);
        }
        throw err;
      }

      try {
        const taxRateIds = order.tax_mode === 'manual' ? await stripeTaxRates(deps, order) : [];
        const params = sessionParams(order, { siteUrl: deps.env.siteUrl, nowSeconds: deps.now(), taxRateIds });
        const session = await deps.stripe.request<{ id: string; client_secret: string; livemode: boolean }>(
          'POST', '/v1/checkout/sessions',
          { ...params, metadata: { ...params.metadata, variant: size.variantKey, design_version: DESIGN_VERSION } },
          `checkout:${order.order_id}`,
        );
        await deps.db.rpc('shop_attach_session', { p_order: order.order_id, p_session: session.id, p_livemode: session.livemode });
        return json({ client_secret: session.client_secret, session_id: session.id }, 200, cors);
      } catch (err) {
        console.error('shop-our-children-checkout: could not open Stripe checkout', (err as Error).message);
        await deps.db.rpc('shop_cancel_checkout', { p_order: order.order_id, p_reason: (err as Error).message.slice(0, 200) });
        return json({ error: 'payment_unavailable' }, 502, cors);
      }
    } catch (err) {
      console.error('shop-our-children-checkout', (err as Error).message);
      return json({ error: 'server_error' }, 500, cors);
    }
  };
}
