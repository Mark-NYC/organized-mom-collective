import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import { BLEED_MM, mappingProblems, variantBySizeText, variantBySku, WALL_ART_VARIANTS } from '../supabase/functions/_shared/wall-art/products';
import { buildProductionPdf, MM, PrintFileError } from '../supabase/functions/_shared/wall-art/print-file';
import { createWallArtAdminHandler, DIGITAL_LISTING_ID, parseEtsyWallArt, type WallArtAdminDeps } from '../supabase/functions/_shared/wall-art/admin-handler';
import { etsyRecipient } from '../supabase/functions/_shared/wall-art/etsy';
import { etsyRecipient as houseRulesRecipient } from '../supabase/functions/_shared/house-rules/etsy';
import { FRAMED_PHOTOS, FRAMED_SIZES } from '../src/data/family-definition';
import { FEED_PRODUCTS, feedRows, type Catalog } from '../api/pinterest-feed';
import { routes } from '../src/routes';

const migration = readFileSync('supabase/migrations/20261221000000_shop_family_definition_wall_art.sql', 'utf8');

describe('Family Definition mapping', () => {
  it('uses the verified metric-first, US-supported Gelato UIDs (never the inch-first twins)', () => {
    for (const v of WALL_ART_VARIANTS) {
      expect(v.productUid).toMatch(/^framed_poster_\d{3}x\d{3}-mm-\d{2}x\d{2}-inch_natural-wood_wood_w12xt22-mm_plexiglass_\d{3}x\d{3}-mm-\d{2}x\d{2}-inch_200-gsm-80lb-uncoated_4-0_ver$/);
      expect(v.productUid).toContain(`${v.trimMm.w}x${v.trimMm.h}-mm-${v.size}-inch`);
      expect(migration).toContain(`'${v.slug}', '${v.productUid}', '${v.productionPath}'`);
    }
    expect(new Set(WALL_ART_VARIANTS.map((v) => v.sku)).size).toBe(4);
    expect(new Set(WALL_ART_VARIANTS.map((v) => v.productUid)).size).toBe(4);
  });

  it('agrees with the website data and the migration on slugs and prices', () => {
    for (const v of WALL_ART_VARIANTS) {
      const site = FRAMED_SIZES.find((s) => s.slug === v.slug)!;
      expect(site.priceCents).toBe(v.websitePriceCents);
      expect(site.paper).toBe(`${v.trimMm.w / 10} × ${v.trimMm.h / 10} cm`);
      expect(migration).toMatch(new RegExp(`'${v.slug}', '[^']+', '[^']+', ${v.websitePriceCents}\\)`));
      // Etsy runs higher than the website to cover Etsy's fees.
      expect(v.etsyPriceCents).toBeGreaterThan(v.websitePriceCents);
    }
  });

  it('maps Etsy SKUs and size texts to exactly one size', () => {
    expect(variantBySku('omc-fd-wood-18x24')?.slug).toBe('family-definition-wood-18x24');
    expect(variantBySizeText('12 x 16 in')?.size).toBe('12x16');
    expect(variantBySizeText('16" x 20"')?.size).toBe('16x20');
    expect(variantBySizeText('24 × 32 inches (60 x 80 cm)')?.size).toBe('24x32');
    expect(variantBySizeText('11 x 14 in')).toBeNull();
    expect(variantBySizeText('A4')).toBeNull();
  });

  it('flags every way the live mapping can drift', () => {
    const v = WALL_ART_VARIANTS[0];
    const ok = { slug: v.slug, product_uid: v.productUid, storage_object_path: v.productionPath, enabled: true, price_cents: 7999 };
    expect(mappingProblems(ok, v)).toEqual([]);
    expect(mappingProblems(undefined, v)).toHaveLength(1);
    expect(mappingProblems({ ...ok, product_uid: v.productUid.replace('300x400-mm-12x16-inch', '12x16-inch-300x400-mm') }, v)[0]).toMatch(/UID/);
    expect(mappingProblems({ ...ok, storage_object_path: 'family-definition/Family-12x16.pdf' }, v)[0]).toMatch(/production file/);
    expect(mappingProblems({ ...ok, enabled: false }, v)[0]).toMatch(/disabled/);
  });
});

/** A stand-in master the shape of the owner's: one inch-sized page, white, with black vector ink. */
async function master(wIn: number, hIn: number, pages = 1) {
  const doc = await PDFLib.PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([wIn * 72, hIn * 72]);
    p.drawRectangle({ x: 0, y: 0, width: wIn * 72, height: hIn * 72, color: PDFLib.rgb(1, 1, 1) });
    p.drawRectangle({ x: wIn * 18, y: hIn * 30, width: wIn * 36, height: hIn * 12, color: PDFLib.rgb(0, 0, 0) });
  }
  return doc.save();
}

describe('production print file', () => {
  it('fits the master to Gelato’s metric trim plus 4 mm bleed, with TrimBox and BleedBox, deterministically', async () => {
    for (const v of WALL_ART_VARIANTS) {
      const [w, h] = v.size.split('x').map(Number);
      const src = await master(w, h);
      const a = await buildProductionPdf(PDFLib, src, v);
      const b = await buildProductionPdf(PDFLib, src, v);
      expect(a.sha256).toBe(b.sha256);
      expect(a.pageMm).toEqual({ w: v.trimMm.w + 2 * BLEED_MM, h: v.trimMm.h + 2 * BLEED_MM });
      expect(a.aspectDiff).toBe(0);
      const doc = await PDFLib.PDFDocument.load(a.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      const trim = page.getTrimBox();
      const bleed = page.getBleedBox();
      expect(trim.x / MM).toBeCloseTo(BLEED_MM, 2);
      expect(trim.width / MM).toBeCloseTo(v.trimMm.w, 2);
      expect(trim.height / MM).toBeCloseTo(v.trimMm.h, 2);
      expect(bleed.width / MM).toBeCloseTo(v.trimMm.w + 2 * BLEED_MM, 2);
      // The master is embedded as a vector form (no raster images), uniformly scaled.
      expect(Buffer.from(a.bytes).toString('latin1')).toContain('/Subtype /Form');
      expect(Buffer.from(a.bytes).toString('latin1')).not.toContain('/Subtype /Image');
    }
  });

  it('refuses a master that would need a crop or a stretch, or has more than one page', async () => {
    const v = WALL_ART_VARIANTS[0];
    await expect(buildProductionPdf(PDFLib, await master(11, 14), v)).rejects.toBeInstanceOf(PrintFileError);
    await expect(buildProductionPdf(PDFLib, await master(12, 16, 2), v)).rejects.toThrow('master_pages_2');
    await expect(buildProductionPdf(PDFLib, await master(16, 12), v)).rejects.toThrow('master_not_portrait');
  });
});

describe('Etsy transactions', () => {
  it('reads the size from the SKU or the Size variation, and holds anything doubtful', () => {
    expect(parseEtsyWallArt({ transaction_id: 1, sku: 'OMC-FD-WOOD-16X20', quantity: 1 }).variant?.size).toBe('16x20');
    const byText = parseEtsyWallArt({ transaction_id: 1, quantity: 2, variations: [{ formatted_name: 'Size', formatted_value: '18&quot; x 24&quot;' }] });
    expect(byText.variant?.size).toBe('18x24');
    expect(byText.quantity).toBe(2);
    expect(parseEtsyWallArt({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', variations: [{ formatted_name: 'Size', formatted_value: '24 x 32 in' }] }).problems[0]).toMatch(/disagree/);
    expect(parseEtsyWallArt({ transaction_id: 1, variations: [{ formatted_name: 'Size', formatted_value: '11 x 14' }] }).variant).toBeNull();
    expect(parseEtsyWallArt({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', variations: [{ formatted_name: 'Frame Color', formatted_value: 'Black' }] }).problems[0]).toMatch(/natural wood only/);
    expect(parseEtsyWallArt({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', quantity: 9 }).problems[0]).toMatch(/Quantity/);
  });

  it('maps the shipping address exactly like the house-rules import', () => {
    const r = { receipt_id: 1, name: 'Jane  Q. Doe', first_line: '1 Elm &amp; Oak St', second_line: 'Apt 2', city: 'Plano', state: 'tx', zip: '75093', country_iso: 'US', buyer_email: null };
    expect(etsyRecipient(r, 'contact@example.com')).toEqual(houseRulesRecipient(r, 'contact@example.com'));
  });
});

// ---------------------------------------------------------------------------------------- handler
const V = WALL_ART_VARIANTS[1];
const ORDER = 'b1b2c3d4-0000-4000-8000-000000000001';
const ADDRESS = { line1: '25 Maple Avenue', city: 'Scarsdale', state: 'NY', postal_code: '10583', country: 'US' };

function harness(over: { order?: Record<string, unknown>; claim?: boolean; mappingPath?: string; approved?: boolean; receiptStatus?: string; etsyRow?: Record<string, unknown> } = {}) {
  const calls: { drafts: unknown[]; rpc: string[]; inserts: [string, Record<string, unknown>][]; updates: [string, string, Record<string, unknown>][] } = { drafts: [], rpc: [], inserts: [], updates: [] };
  const order = { id: ORDER, payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'a@b.co', shipping_name: 'Jane Doe', customer_name: 'Jane Doe', phone: null, shipping_address: ADDRESS,
    shop_order_items: [{ id: 'item-1', product_slug: V.slug, quantity: 1 }], ...over.order };
  const deps: WallArtAdminDeps = {
    authorize: async (req) => (req.headers.get('x-test') === 'token' ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
    db: {
      async rpc<T>(name: string) { calls.rpc.push(name); return (name === 'shop_gelato_claim' || name === 'shop_etsy_wall_art_claim' ? (over.claim ?? true) : []) as T; },
      async select<T>(table: string) {
        if (table === 'shop_orders') return [order] as T[];
        if (table === 'shop_products') return WALL_ART_VARIANTS.map((v) => ({ id: v.slug, slug: v.slug, active: true, stock: 2, price_cents: v.websitePriceCents,
          shop_gelato_products: { product_uid: v.productUid, storage_object_path: v === V && over.mappingPath ? over.mappingPath : v.productionPath, enabled: true } })) as T[];
        if (table === 'shop_wall_art_print_files') return (over.approved === false ? [] : [{ sha256: 'f'.repeat(64) }]) as T[];
        if (table === 'shop_etsy_wall_art_orders') return (over.etsyRow ? [over.etsyRow] : []) as T[];
        return [] as T[];
      },
    },
    insert: async (t, r) => { calls.inserts.push([t, r]); },
    update: async (t, f, p) => { calls.updates.push([t, f, p]); },
    storage: { download: async () => new Uint8Array(), upload: async () => true, sign: async (p) => `https://signed.example/${p}` },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })),
      draft: async (payload) => { calls.drafts.push(payload); return { ok: true, id: 'gel-1' }; },
      quote: async () => { throw new Error('unused'); },
      order: async () => ({}),
    },
    pdfLib: PDFLib,
    newId: () => '11111111-1111-4111-8111-111111111111',
    etsy: {
      receipts: async () => [],
      shopId: async () => '29608155',
      get: async <T,>(path: string) => (path.startsWith('listings/') ? { listing_id: 1, shop_id: 29608155, state: 'active', title: 'Digital', type: undefined } : { receipt_id: 7, status: over.receiptStatus ?? 'Paid', is_paid: true, is_shipped: false }) as T,
    },
    etsyContactEmail: 'contact@organizedmomcollective.com',
  };
  const handler = createWallArtAdminHandler(deps);
  const post = async (body: Record<string, unknown>, token = false) => {
    const res = await handler(new Request('https://x/fn', { method: 'POST', headers: token ? { 'x-test': 'token' } : {}, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  return { post, calls };
}

describe('website order → Gelato draft', () => {
  it('creates one unpaid draft with the production file, after the claim', async () => {
    const h = harness();
    const r = await h.post({ action: 'order-draft', order_id: ORDER });
    expect(r.status).toBe(200);
    expect(h.calls.rpc).toEqual(['shop_gelato_claim', 'shop_gelato_record']);
    const d = h.calls.drafts[0] as { orderType: string; orderReferenceId: string; items: { productUid: string; files: { url: string }[]; quantity: number }[]; shippingAddress: { country: string } };
    expect(d.orderType).toBe('draft');
    expect(d.orderReferenceId).toBe(ORDER);
    expect(d.items[0].productUid).toBe(V.productUid);
    expect(d.items[0].files[0].url).toBe(`https://signed.example/${V.productionPath}`);
    expect(d.shippingAddress.country).toBe('US');
  });

  it('never drafts twice, and never for refunded, canceled or shipped orders', async () => {
    expect((await harness({ claim: false }).post({ action: 'order-draft', order_id: ORDER })).status).toBe(409);
    for (const order of [{ payment_status: 'refunded' }, { payment_status: 'partially_refunded' }, { fulfillment_status: 'canceled' }, { fulfillment_status: 'shipped' }]) {
      const h = harness({ order });
      expect((await h.post({ action: 'order-draft', order_id: ORDER })).status).toBe(409);
      expect(h.calls.drafts).toHaveLength(0);
    }
  });

  it('refuses other products, a drifted mapping, an unapproved file, and token callers', async () => {
    const other = harness({ order: { shop_order_items: [{ id: 'i', product_slug: 'family-schedule-calendar-2027', quantity: 1 }] } });
    expect((await other.post({ action: 'order-draft', order_id: ORDER })).status).toBe(422);
    const drift = harness({ mappingPath: 'family-definition/Family-16x20.pdf' });
    expect((await drift.post({ action: 'order-draft', order_id: ORDER })).body.error).toBe('mapping_not_ready');
    const unapproved = harness({ approved: false });
    expect((await unapproved.post({ action: 'order-draft', order_id: ORDER })).body.error).toBe('mapping_not_ready');
    for (const h of [other, drift, unapproved]) expect(h.calls.rpc).not.toContain('shop_gelato_claim');
    expect((await harness().post({ action: 'order-draft', order_id: ORDER }, true)).status).toBe(403);
  });
});

describe('Etsy order → Gelato draft', () => {
  const row = { transaction_id: '555', receipt_id: '7', listing_id: '9', sku: V.sku, product_slug: V.slug, quantity: 2, status: 'ready', problems: [], draft_id: null,
    recipient: { firstName: 'Jane', lastName: 'Doe', addressLine1: '1 Elm', addressLine2: '', city: 'Plano', state: 'TX', postCode: '75093', country: 'US', email: 'contact@organizedmomcollective.com' } };

  it('approves once into an unpaid draft with the buyer’s quantity', async () => {
    const h = harness({ etsyRow: row });
    const r = await h.post({ action: 'etsy-approve', transaction_id: '555' });
    expect(r.status).toBe(200);
    const d = h.calls.drafts[0] as { orderType: string; orderReferenceId: string; items: { quantity: number }[] };
    expect(d).toMatchObject({ orderType: 'draft', orderReferenceId: 'omc-etsy-tx-555' });
    expect(d.items[0].quantity).toBe(2);
    expect((await harness({ etsyRow: row, claim: false }).post({ action: 'etsy-approve', transaction_id: '555' })).body.error).toBe('already_approved');
  });

  it('re-reads Etsy and refuses canceled or refunded orders', async () => {
    for (const receiptStatus of ['Canceled', 'Fully Refunded']) {
      const h = harness({ etsyRow: row, receiptStatus });
      expect((await h.post({ action: 'etsy-approve', transaction_id: '555' })).body.error).toBe('etsy_order_not_open');
      expect(h.calls.drafts).toHaveLength(0);
    }
  });

  it('never registers the digital download listing', async () => {
    const h = harness();
    const r = await h.post({ action: 'etsy-listing-register', listing_id: DIGITAL_LISTING_ID });
    expect(r.body.error).toBe('not_a_physical_listing');
    expect(h.calls.inserts).toHaveLength(0);
  });
});

describe('website and feed', () => {
  it('shows only natural-wood photos that exist', () => {
    for (const p of FRAMED_PHOTOS) expect(existsSync(`public${p.src}`)).toBe(true);
    expect(FRAMED_PHOTOS.map((p) => p.src).join()).not.toMatch(/3280924025|3233233910|3229366247/); // black, white and matted frames
  });

  it('has an email picture for every size', () => {
    for (const v of WALL_ART_VARIANTS) expect(existsSync(`public/email/${v.slug}.jpg`)).toBe(true);
  });

  it('exports every size to the Pinterest feed with free US shipping and live availability', () => {
    const catalog: Catalog = {
      checkout_mode: 'live',
      products: WALL_ART_VARIANTS.map((v, i) => ({ slug: v.slug, kind: 'physical', price_cents: v.websitePriceCents, currency: 'usd', available: i !== 3 })),
      shipping_rates: [{ label: 'Free US Shipping', amount_cents: 0, test_only: false, min_units: 1, max_units: null, free_over_cents: null }],
    };
    const rows = feedRows(catalog);
    expect(rows.map((r) => r.id)).toEqual(WALL_ART_VARIANTS.map((v) => v.slug));
    for (const r of rows) {
      expect(r.link).toBe(`https://www.organizedmomcollective.com${routes.familyDefinitionPrint}`);
      expect(r.image_link).toMatch(/\.jpg$/);
      expect(r.shipping).toBe('US::Free US Shipping:0.00 USD');
      expect(r.item_group_id).toBe('family-definition-framed');
      expect(r.title).toMatch(/Natural Wood Frame/);
    }
    expect(rows[3].availability).toBe('out of stock');
    expect(rows[0].price).toBe('79.99 USD');
    for (const v of WALL_ART_VARIANTS) for (const img of FEED_PRODUCTS[v.slug].images) expect(existsSync(`public${img}`)).toBe(true);
  });
});
