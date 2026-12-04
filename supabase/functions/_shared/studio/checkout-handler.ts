/**
 * POST /functions/v1/studio-checkout
 *   { action: "create", slug, size, values } → { client_secret, session_id }
 *
 * One public checkout for EVERY studio design (no product-specific code). Closed by the same switches as the
 * other shop checkouts plus the product's own (active, order cap, variant enabled, registered for personalized
 * checkout). Before anything is reserved:
 *   1. the design's LIVE approved version is loaded and its config hash re-checked;
 *   2. the values are normalized with the version's own schema and laid out with the same engine, fonts and
 *      artwork as the print file: anything that wouldn't print (missing glyph, too long) is refused with reasons;
 *   3. the variant comes from the chosen size (never from the browser's price), and Gelato is asked again
 *      whether that exact frame ships in the US (fail closed).
 * The order line stores { design_version, config_sha256, values }; the database (studio_line_guard) refuses a
 * line whose version isn't the live approved one. Payment, abandoned checkouts, refunds and email are the shop's.
 */
import { checkoutError, sessionParams, type ReservedOrder } from '../checkout.ts';
import { DbError } from '../db.ts';
import { stripeBlockedReason, type ShopDeps } from '../deps.ts';
import { stripeTaxRates } from '../handlers/checkout.ts';
import { clientIp, corsHeaders, json, readJson, safeEqual, type Handler } from '../http.ts';
import { isAvailable, type VariantAvailability } from '../family-values/gelato.ts';
import { configHash, type DesignRecord } from './design.ts';
import { engineByRef } from './engines.ts';
import { lineById } from './products.ts';
import { normalizeValues } from './personalization.ts';
import type { FontSet } from './fonts.ts';
import type { AssetLibrary } from './compose.ts';

export interface StudioCheckoutDeps extends ShopDeps {
  checkVariant(productUid: string): Promise<VariantAvailability>;
  /** Checksum-verified fonts and registry artwork, the same the print files use. */
  build(): Promise<{ fonts: FontSet; assets: AssetLibrary }>;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
const SIZE = /^[0-9]{1,2}x[0-9]{1,2}$/;

export function createStudioCheckoutHandler(deps: StudioCheckoutDeps): Handler {
  return async (req) => {
    const cors = corsHeaders(req, deps.env.allowedOrigins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    const body = await readJson(req);
    if (!body || body.action !== 'create' || typeof body.slug !== 'string' || !SLUG.test(body.slug) || typeof body.size !== 'string' || !SIZE.test(body.size)) return json({ error: 'invalid_request' }, 400, cors);
    const blocked = stripeBlockedReason(deps);
    if (blocked) return json({ error: blocked }, 503, cors);
    try {
      const enc = encodeURIComponent(body.slug);
      const [d] = await deps.db.select<{ slug: string; sku_code: string; title: string; collection: string | null; line: string; live_version: number | null; offers: DesignRecord['offers']; listing: DesignRecord['listing'] }>('studio_designs', `slug=eq.${enc}&select=*`);
      if (!d || d.live_version == null) return json({ error: 'unavailable' }, 409, cors);
      const [v] = await deps.db.select<{ version: number; engine: string; config: DesignRecord['config']; config_sha256: string; approved_at: string | null }>('studio_design_versions', `design_slug=eq.${enc}&version=eq.${d.live_version}&select=*`);
      if (!v?.approved_at) return json({ error: 'unavailable' }, 409, cors);
      const rec: DesignRecord = { slug: d.slug, skuCode: d.sku_code, title: d.title, collection: d.collection, engine: v.engine, config: v.config, line: d.line, offers: d.offers, listing: d.listing };
      if ((await configHash(rec)) !== v.config_sha256) return json({ error: 'unavailable' }, 409, cors);
      const engine = engineByRef(rec.engine), line = lineById(rec.line);
      const offer = rec.offers.find((o) => o.offered && o.size === body.size);
      const size = line?.sizes.find((s) => s.size === body.size);
      if (!engine || !line || !offer || !size) return json({ error: 'unavailable', variant: body.size }, 409, cors);

      const norm = normalizeValues(engine.schema(rec.config), body.values ?? {});
      if (!norm.ok) return json({ error: 'invalid_personalization', details: norm.errors }, 422, cors);
      const { fonts, assets } = await deps.build();
      const fit = engine.render(rec.config, norm.value, { trimMm: size.trimMm, fonts, assets, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      if (!fit.ok) return json({ error: 'design_does_not_fit', details: fit.issues }, 422, cors);

      const variantKey = `${line.skuPart.toLowerCase()}-${size.size}`;
      let check: VariantAvailability;
      try { check = await deps.checkVariant(size.productUid); } catch { check = { product_uid: size.productUid, stock_status: 'unknown', us_supported: false, error: 'check_failed' }; }
      await deps.db.rpc('shop_record_variant_availability', { p: [check] }).catch(() => null);
      if (!isAvailable(check)) return json({ error: 'sold_out', variant: variantKey }, 409, cors);

      const designVersion = `${rec.slug}@${v.version}`;
      const preview = Boolean(deps.env.previewToken) && safeEqual(req.headers.get('x-shop-preview') ?? '', deps.env.previewToken);
      let order: ReservedOrder;
      try {
        order = await deps.db.rpc<ReservedOrder>('shop_create_personalized_order', {
          p_product_slug: rec.slug, p_variant_key: variantKey, p_personalization: { design_version: designVersion, config_sha256: v.config_sha256, values: norm.value },
          p_client: clientIp(req), p_preview: preview, p_livemode: deps.stripe.mode === 'live', p_public_allowed: deps.env.liveCheckoutEnabled, p_available: true,
        });
      } catch (err) {
        if (err instanceof DbError) {
          const e = checkoutError(err.message);
          if (e.code !== 'server_error') return json({ error: e.code, variant: variantKey }, e.status, cors);
        }
        throw err;
      }
      try {
        const taxRateIds = order.tax_mode === 'manual' ? await stripeTaxRates(deps, order) : [];
        const params = sessionParams(order, { siteUrl: deps.env.siteUrl, nowSeconds: deps.now(), taxRateIds });
        const session = await deps.stripe.request<{ id: string; client_secret: string; livemode: boolean }>('POST', '/v1/checkout/sessions',
          { ...params, metadata: { ...params.metadata, variant: variantKey, design_version: designVersion } }, `checkout:${order.order_id}`);
        await deps.db.rpc('shop_attach_session', { p_order: order.order_id, p_session: session.id, p_livemode: session.livemode });
        return json({ client_secret: session.client_secret, session_id: session.id }, 200, cors);
      } catch (err) {
        console.error('studio-checkout: could not open Stripe checkout', (err as Error).message);
        await deps.db.rpc('shop_cancel_checkout', { p_order: order.order_id, p_reason: (err as Error).message.slice(0, 200) });
        return json({ error: 'payment_unavailable' }, 502, cors);
      }
    } catch (err) {
      console.error('studio-checkout', (err as Error).message);
      return json({ error: 'server_error' }, 500, cors);
    }
  };
}
