/**
 * POST /functions/v1/shop-poster-checkout
 *   { action: "create", personalization } → { client_secret, session_id }
 *
 * Public, like shop-checkout, and closed by the same switches plus the poster's own:
 * product active with stock (the owner's order cap) and the variant enabled. Before anything
 * is reserved, Gelato is asked again whether this exact variant is in stock for the US;
 * unknown or out of stock refuses the checkout (fail closed). Then the order is opened in the
 * database (shop_create_poster_order) and Stripe Checkout is created with the shop's own
 * session builder: one line, US shipping included at $0. Cancelling uses shop-checkout's
 * cancel action, which works for any session.
 */
import { checkoutError, sessionParams, type ReservedOrder } from '../checkout.ts';
import { DbError } from '../db.ts';
import { stripeBlockedReason, type ShopDeps } from '../deps.ts';
import { stripeTaxRates } from '../handlers/checkout.ts';
import { clientIp, corsHeaders, json, readJson, safeEqual, type Handler } from '../http.ts';
import { normalizePersonalization, VARIANTS } from './design.ts';
import { isAvailable, type VariantAvailability } from './gelato.ts';

export interface PosterCheckoutDeps extends ShopDeps {
  /** Live Gelato check for one product UID (GELATO_API_KEY stays on the server). */
  checkVariant(productUid: string): Promise<VariantAvailability>;
}

export function createPosterCheckoutHandler(deps: PosterCheckoutDeps): Handler {
  return async (req) => {
    const cors = corsHeaders(req, deps.env.allowedOrigins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    const body = await readJson(req);
    if (!body || body.action !== 'create') return json({ error: 'invalid_request' }, 400, cors);

    const parsed = normalizePersonalization(body.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422, cors);
    const p = parsed.value;
    const variant = VARIANTS.find((v) => v.size === p.size && v.hanger === p.hanger)!;

    const blocked = stripeBlockedReason(deps);
    if (blocked) return json({ error: blocked }, 503, cors);

    try {
      // Fresh availability, recorded either way. Gelato unreachable = not available.
      let check: VariantAvailability;
      try {
        check = await deps.checkVariant(variant.productUid);
      } catch {
        check = { product_uid: variant.productUid, stock_status: 'unknown', us_supported: false, error: 'check_failed' };
      }
      await deps.db.rpc('shop_record_variant_availability', { p: [check] }).catch(() => null);
      if (!isAvailable(check)) return json({ error: 'sold_out', variant: variant.key }, 409, cors);

      const preview = Boolean(deps.env.previewToken) && safeEqual(req.headers.get('x-shop-preview') ?? '', deps.env.previewToken);
      let order: ReservedOrder;
      try {
        order = await deps.db.rpc<ReservedOrder>('shop_create_poster_order', {
          p_variant_key: variant.key, p_personalization: p, p_client: clientIp(req), p_preview: preview,
          p_livemode: deps.stripe.mode === 'live', p_public_allowed: deps.env.liveCheckoutEnabled, p_available: true,
        });
      } catch (err) {
        if (err instanceof DbError) {
          const e = checkoutError(err.message);
          if (e.code !== 'server_error') return json({ error: e.code, variant: variant.key }, e.status, cors);
        }
        throw err;
      }

      try {
        const taxRateIds = order.tax_mode === 'manual' ? await stripeTaxRates(deps, order) : [];
        const params = sessionParams(order, { siteUrl: deps.env.siteUrl, nowSeconds: deps.now(), taxRateIds });
        const session = await deps.stripe.request<{ id: string; client_secret: string; livemode: boolean }>(
          'POST', '/v1/checkout/sessions',
          { ...params, metadata: { ...params.metadata, variant: variant.key } },
          `checkout:${order.order_id}`,
        );
        await deps.db.rpc('shop_attach_session', { p_order: order.order_id, p_session: session.id, p_livemode: session.livemode });
        return json({ client_secret: session.client_secret, session_id: session.id }, 200, cors);
      } catch (err) {
        console.error('shop-poster-checkout: could not open Stripe checkout', (err as Error).message);
        await deps.db.rpc('shop_cancel_checkout', { p_order: order.order_id, p_reason: (err as Error).message.slice(0, 200) });
        return json({ error: 'payment_unavailable' }, 502, cors);
      }
    } catch (err) {
      console.error('shop-poster-checkout', (err as Error).message);
      return json({ error: 'server_error' }, 500, cors);
    }
  };
}
