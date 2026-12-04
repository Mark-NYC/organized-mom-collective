import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import { BLEED_MM, mappingProblems, variantBySizeText, variantBySku, WALL_ART_VARIANTS } from '../supabase/functions/_shared/wall-art/products';
import { buildProductionPdf, MM, PrintFileError } from '../supabase/functions/_shared/wall-art/print-file';
import { createWallArtAdminHandler, DIGITAL_LISTING_ID, parseEtsyWallArt, type WallArtAdminDeps } from '../supabase/functions/_shared/wall-art/admin-handler';
import { toVariants, type DesignRow, type VariantRow } from '../supabase/functions/_shared/wall-art/designs';
import { frameBySize, frameCosts, frameUid } from '../supabase/functions/_shared/wall-art/catalog';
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

const FD_DESIGN: DesignRow = { slug: 'family-definition', product_group: 'family-definition-wood', sku_code: 'FD', title: 'Family Definition Framed Wall Art', page_path: '/family-definition-print',
  collection: null, description: 'x', story: null, details: [], seo_title: null, seo_description: null, background: 'white', images: [], status: 'active', legacy_page: true, attribution: null };
const FD_ROWS: VariantRow[] = WALL_ART_VARIANTS.map((v) => ({ product_slug: v.slug, design_slug: 'family-definition', size: v.size, sku: v.sku, offered: true, master_path: v.masterPath, production_path: v.productionPath, etsy_price_cents: v.etsyPriceCents }));
const FD_VARIANTS = toVariants([FD_DESIGN], FD_ROWS);
const parseFd = (t: Parameters<typeof parseEtsyWallArt>[0]) => parseEtsyWallArt(t, FD_VARIANTS, 'family-definition-wood');

describe('Etsy transactions', () => {
  it('reads the size from the SKU or the Size variation, and holds anything doubtful', () => {
    expect(parseFd({ transaction_id: 1, sku: 'OMC-FD-WOOD-16X20', quantity: 1 }).variant?.size).toBe('16x20');
    const byText = parseFd({ transaction_id: 1, quantity: 2, variations: [{ formatted_name: 'Size', formatted_value: '18&quot; x 24&quot;' }] });
    expect(byText.variant?.size).toBe('18x24');
    expect(byText.quantity).toBe(2);
    expect(parseFd({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', variations: [{ formatted_name: 'Size', formatted_value: '24 x 32 in' }] }).problems[0]).toMatch(/disagree/);
    expect(parseFd({ transaction_id: 1, variations: [{ formatted_name: 'Size', formatted_value: '11 x 14' }] }).variant).toBeNull();
    expect(parseFd({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', variations: [{ formatted_name: 'Frame Color', formatted_value: 'Black' }] }).problems[0]).toMatch(/natural wood only/);
    expect(parseFd({ transaction_id: 1, sku: 'OMC-FD-WOOD-12X16', quantity: 9 }).problems[0]).toMatch(/Quantity/);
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
/** A second design sharing EVERY Gelato UID with Family Definition: the cross-design risk. */
const YBH: DesignRow = { ...FD_DESIGN, slug: 'you-belong-here', product_group: 'you-belong-here-wood', sku_code: 'YBH', title: 'You Belong Here Framed Wall Art',
  page_path: '/you-belong-here-wall-art', legacy_page: false, status: 'draft', collection: 'The Belonging Collection' };
const ybhPath = (size: string) => `wall-art/you-belong-here/production/you-belong-here-wood-${size}-v1.pdf`;
const YBH_ROWS: VariantRow[] = WALL_ART_VARIANTS.map((v) => ({ product_slug: `you-belong-here-wood-${v.size}`, design_slug: 'you-belong-here', size: v.size, sku: `OMC-YBH-WOOD-${v.size.toUpperCase()}`,
  offered: true, master_path: null, production_path: ybhPath(v.size), etsy_price_cents: 9999 }));

type Over = { order?: Record<string, unknown>; claim?: boolean; mappingPath?: string; approved?: boolean; receiptStatus?: string; etsyRow?: Record<string, unknown>;
  ybhApproved?: boolean; listings?: { listing_id: string; product_slug: string }[]; printFiles?: Record<string, unknown>[]; masters?: Record<string, unknown>[]; storage?: Record<string, Uint8Array>; repo?: Record<string, Uint8Array>; ybhStatus?: string };
function harness(over: Over = {}) {
  const calls: { drafts: unknown[]; rpc: [string, Record<string, unknown> | undefined][]; inserts: [string, Record<string, unknown>][]; updates: [string, string, Record<string, unknown>][]; uploads: string[]; uploadOpts: unknown[]; repo: string[] } = { drafts: [], rpc: [], inserts: [], updates: [], uploads: [], uploadOpts: [], repo: [] };
  const order = { id: ORDER, payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'a@b.co', shipping_name: 'Jane Doe', customer_name: 'Jane Doe', phone: null, shipping_address: ADDRESS,
    shop_order_items: [{ id: 'item-1', product_slug: V.slug, quantity: 1 }], ...over.order };
  const rows = [...FD_ROWS, ...YBH_ROWS];
  const products = rows.map((r) => ({ id: r.product_slug, slug: r.product_slug, active: true, stock: 2, price_cents: 9999,
    shop_gelato_products: { product_uid: frameUid({ size: r.size, trimMm: WALL_ART_VARIANTS.find((v) => v.size === r.size)!.trimMm }),
      storage_object_path: r.product_slug === V.slug && over.mappingPath ? over.mappingPath : r.production_path, enabled: true } }));
  const files = over.printFiles ?? rows.filter((r) => (r.design_slug === 'family-definition' ? over.approved !== false : over.ybhApproved !== false))
    .map((r) => ({ storage_object_path: r.production_path, product_slug: r.product_slug, sha256: (r.design_slug === 'family-definition' ? 'f' : 'e').repeat(64), approved: true }));
  const q = (query: string, key: string) => decodeURIComponent(query.match(new RegExp(`${key}=eq\\.([^&]+)`))?.[1] ?? '');
  const deps: WallArtAdminDeps = {
    authorize: async (req) => (req.headers.get('x-test') === 'token' ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
    db: {
      async rpc<T>(name: string, args?: Record<string, unknown>) { calls.rpc.push([name, args]); return (name === 'shop_gelato_claim' || name === 'shop_etsy_wall_art_claim' ? (over.claim ?? true) : name === 'shop_wall_art_approve_file' ? { ok: true } : []) as T; },
      async select<T>(table: string, query: string) {
        if (table === 'shop_wall_art_designs') return [FD_DESIGN, { ...YBH, status: over.ybhStatus ?? YBH.status }] as T[];
        if (table === 'shop_wall_art_variants') return rows as T[];
        if (table === 'shop_orders') return [order] as T[];
        if (table === 'shop_products') { const like = query.match(/slug=like\.([a-z0-9-]+)\*/)?.[1]; return (like ? products.filter((x) => x.slug.startsWith(like)) : products) as T[]; }
        if (table === 'shop_wall_art_print_files') {
          const path = q(query, 'storage_object_path'); const slug = q(query, 'product_slug');
          return files.filter((f) => (!path || f.storage_object_path === path) && (!slug || f.product_slug === slug) && (!/approved=eq.true/.test(query) || f.approved)) as T[];
        }
        if (table === 'shop_wall_art_masters') { const path = q(query, 'storage_object_path'); return (over.masters ?? []).filter((m) => !path || m.storage_object_path === path) as T[]; }
        if (table === 'shop_etsy_wall_art_orders') return (over.etsyRow ? [over.etsyRow] : []) as T[];
        if (table === 'shop_etsy_listings') return (over.listings ?? [{ listing_id: '9', product_slug: 'family-definition-wood' }]) as T[];
        return [] as T[];
      },
    },
    insert: async (t, r) => { calls.inserts.push([t, r]); },
    update: async (t, f, p) => { calls.updates.push([t, f, p]); },
    storage: {
      download: async (p) => over.storage?.[p] ?? new Uint8Array(),
      upload: async (p, _b, o) => { calls.uploads.push(p); calls.uploadOpts.push(o); return true; },
      sign: async (p) => `https://signed.example/${p}`,
      signUpload: async (p, b) => `https://upload.example/${b}/${p}?token=t`,
      publicUrl: (p, b) => `https://public.example/${b}/${p}`,
    },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })),
      draft: async (payload) => { calls.drafts.push(payload); return { ok: true, id: 'gel-1' }; },
      quote: async () => { throw new Error('unused'); },
      order: async () => ({}),
    },
    pdfLib: PDFLib,
    repoFile: async (commit, path) => { calls.repo.push(`${commit}:${path}`); const b = over.repo?.[path]; if (!b) throw new Error('repo_file_404'); return b; },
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
    expect(h.calls.rpc.map((r) => r[0])).toEqual(['shop_gelato_claim', 'shop_gelato_record']);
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
    for (const h of [other, drift, unapproved]) expect(h.calls.rpc.map((r) => r[0])).not.toContain('shop_gelato_claim');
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

// ======================================================================= multi-design system
import { ALL_FRAME_UIDS, FRAMES, frameSizeFromText, margin, resolveDesignVariant, variantsForFrame } from '../supabase/functions/_shared/wall-art/catalog';
import { launchProblems, mappingProblems as designMappingProblems, variantNamingProblems } from '../supabase/functions/_shared/wall-art/designs';
import { inspectPdfMaster, inspectSvgMaster } from '../supabase/functions/_shared/wall-art/ingest';
import { buildProductionPdf as buildPdf } from '../supabase/functions/_shared/wall-art/print-file';
import { createHash } from 'node:crypto';

const designMigration = readFileSync('supabase/migrations/20261222000000_shop_wall_art_designs.sql', 'utf8');

describe('frame catalog (six sizes, shared by every design)', () => {
  it('builds the verified metric-first UIDs, and Family Definition’s four are among them', () => {
    expect(FRAMES.map((f) => f.size)).toEqual(['12x16', '12x18', '16x20', '18x24', '24x32', '24x36']);
    for (const u of ALL_FRAME_UIDS) expect(u).toMatch(/^framed_poster_\d{3}x\d{3}-mm-\d{2}x\d{2}-inch_natural-wood_wood_w12xt22-mm_plexiglass_\d{3}x\d{3}-mm-\d{2}x\d{2}-inch_200-gsm-80lb-uncoated_4-0_ver$/);
    for (const v of WALL_ART_VARIANTS) expect(ALL_FRAME_UIDS).toContain(v.productUid);
    expect(ALL_FRAME_UIDS).toContain('framed_poster_300x450-mm-12x18-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x450-mm-12x18-inch_200-gsm-80lb-uncoated_4-0_ver');
    expect(ALL_FRAME_UIDS).toContain('framed_poster_600x900-mm-24x36-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x900-mm-24x36-inch_200-gsm-80lb-uncoated_4-0_ver');
    expect(ALL_FRAME_UIDS.join()).not.toMatch(/mounted|inch-\d{3}x/);
  });

  it('keeps every default price above the margin floor', () => {
    for (const f of FRAMES) {
      const m = margin(f.defaultPriceCents, f);
      expect(m.status, f.size).not.toBe('refused');
      expect(f.defaultEtsyPriceCents).toBeGreaterThan(f.defaultPriceCents);
    }
    // Family Definition's historic figure (12 × 16: $79.99 − $50.84 landed − fees = $26.13).
    expect(margin(7999, FRAMES[0]).contributionCents).toBe(2613);
  });

  it('reads size texts and never resolves by size or UID alone', () => {
    expect(frameSizeFromText('24 x 36 in')).toBe('24x36');
    expect(frameSizeFromText('11 x 14')).toBeNull();
    const all = [...toVariants([FD_DESIGN, YBH], [...FD_ROWS, ...YBH_ROWS])];
    // Two designs share the 12 × 16 UID…
    expect(variantsForFrame(all, FD_VARIANTS[0].productUid).map((v) => v.slug)).toEqual(['family-definition-wood-12x16', 'you-belong-here-wood-12x16']);
    // …so artwork identity needs the design group as well as the size.
    expect(resolveDesignVariant(all, 'you-belong-here-wood', '12x16')?.productionPath).toBe(ybhPath('12x16'));
    expect(resolveDesignVariant(all, '', '12x16')).toBeNull();
    expect(resolveDesignVariant(all, 'you-belong-here-wood', '12x16', 'OMC-FD-WOOD-12X16')).toBeNull();
  });

  it('checks naming and mapping per design', () => {
    const [r] = YBH_ROWS;
    expect(variantNamingProblems(YBH, r)).toEqual([]);
    expect(variantNamingProblems(YBH, { ...r, production_path: 'wall-art/family-definition/production/family-definition-wood-12x16-v1.pdf' })[0]).toMatch(/another design/);
    expect(variantNamingProblems(YBH, { ...r, sku: 'OMC-FD-WOOD-12X16' })[0]).toMatch(/SKU/);
    const v = toVariants([YBH], [r])[0];
    // The FD file in a YBH mapping (same UID!) is caught.
    expect(designMappingProblems({ slug: v.slug, product_uid: v.productUid, storage_object_path: FD_ROWS[0].production_path, enabled: true, price_cents: 1 }, v)[0]).toMatch(/production file/);
  });
});

describe('You Belong Here draft (migration)', () => {
  it('is a draft: inactive, no stock, disabled mappings with no file, standard ladder prices, six sizes', () => {
    expect(designMigration).toMatch(/'you-belong-here', 'you-belong-here-wood', 'YBH', 'You Belong Here Framed Wall Art', '\/you-belong-here-wall-art', 'The Belonging Collection'/);
    expect(designMigration).toMatch(/'\[\]', 'draft'\)/);
    expect(designMigration).toContain("s.price, 'usd', '[]'::jsonb, false, 0, 1,");
    // Seeded at the ladder of the day; the 24 × 36 move to $199.99 is the second migration's (tested below).
    for (const f of FRAMES) expect(designMigration).toMatch(new RegExp(`'${f.size}', '${f.label}', '[^']+', ${f.size === '24x36' ? 18999 : f.defaultPriceCents}\\)`));
    expect(designMigration).toContain("null, 1, false, null\n  from (select * from (values\n    (1, '12x16', '300x400-mm-12x16-inch')");
    // Family Definition: recorded, nothing about its products changed (no update of shop_products price/stock/active).
    expect(designMigration).not.toMatch(/update public\.shop_products set (price_cents|stock)/);
    expect(designMigration).toContain('on conflict (slug) do nothing');
  });
});

describe('multiple designs on the same Gelato UIDs', () => {
  it('drafts each item with its OWN design’s file even when the UIDs are identical', async () => {
    const h = harness({ order: { shop_order_items: [
      { id: 'a', product_slug: 'you-belong-here-wood-12x16', quantity: 1 },
      { id: 'b', product_slug: 'family-definition-wood-12x16', quantity: 1 },
    ] } });
    const r = await h.post({ action: 'order-draft', order_id: ORDER });
    expect(r.status).toBe(200);
    const d = h.calls.drafts[0] as { items: { itemReferenceId: string; productUid: string; files: { url: string }[] }[] };
    expect(d.items[0].productUid).toBe(d.items[1].productUid);
    expect(d.items[0].files[0].url).toBe(`https://signed.example/${ybhPath('12x16')}`);
    expect(d.items[1].files[0].url).toBe('https://signed.example/family-definition/production/family-definition-wood-12x16-v1.pdf');
  });

  it('an unapproved design blocks only itself', async () => {
    const ybh = harness({ ybhApproved: false, order: { shop_order_items: [{ id: 'a', product_slug: 'you-belong-here-wood-24x32', quantity: 1 }] } });
    expect((await ybh.post({ action: 'order-draft', order_id: ORDER })).body.error).toBe('mapping_not_ready');
    expect(ybh.calls.drafts).toHaveLength(0);
    expect((await harness({ ybhApproved: false }).post({ action: 'order-draft', order_id: ORDER })).status).toBe(200);
  });

  it('checks Gelato once per frame and applies the answer to every design', async () => {
    const h = harness();
    const r = await h.post({ action: 'refresh-availability' }, true);
    expect(r.body.frames).toHaveLength(4);
    const [, args] = h.calls.rpc.find(([n]) => n === 'shop_wall_art_record_availability')!;
    expect((args!.p as { slug: string }[]).map((x) => x.slug).sort()).toEqual([...FD_ROWS, ...YBH_ROWS].map((x) => x.product_slug).sort());
  });

  it('Etsy: a listing maps only to its own design’s sizes', () => {
    const all = toVariants([FD_DESIGN, YBH], [...FD_ROWS, ...YBH_ROWS]);
    const foreign = parseEtsyWallArt({ transaction_id: 1, sku: 'OMC-YBH-WOOD-12X16', variations: [{ formatted_name: 'Size', formatted_value: '12 x 16 in' }] }, all, 'family-definition-wood');
    expect(foreign.variant).toBeNull();
    expect(foreign.problems[0]).toMatch(/another design/);
    expect(parseEtsyWallArt({ transaction_id: 1, variations: [{ formatted_name: 'Size', formatted_value: '18 x 24' }] }, all, 'you-belong-here-wood').variant?.slug).toBe('you-belong-here-wood-18x24');
    expect(parseEtsyWallArt({ transaction_id: 1, variations: [{ formatted_name: 'Size', formatted_value: '18 x 24' }] }, all, 'family-definition-wood').variant?.slug).toBe('family-definition-wood-18x24');
  });

  it('Etsy: refuses to approve a row whose listing belongs to another design', async () => {
    const row = { transaction_id: '556', receipt_id: '7', listing_id: '9', sku: 'OMC-YBH-WOOD-16X20', product_slug: 'you-belong-here-wood-16x20', quantity: 1, status: 'ready', problems: [], draft_id: null,
      recipient: { firstName: 'Jane', lastName: 'Doe', addressLine1: '1 Elm', addressLine2: '', city: 'Plano', state: 'TX', postCode: '75093', country: 'US', email: 'c@o.com' } };
    const h = harness({ etsyRow: row });
    expect((await h.post({ action: 'etsy-approve', transaction_id: '556' })).body.error).toBe('listing_design_mismatch');
    expect(h.calls.drafts).toHaveLength(0);
  });

  it('the generic shop-gelato-draft function refuses wall art', () => {
    const src = readFileSync('supabase/functions/shop-gelato-draft/index.ts', 'utf8');
    expect(src).toContain("'shop_wall_art_variants'");
    expect(src).toContain('use_wall_art_admin');
    expect(src.indexOf('use_wall_art_admin')).toBeLessThan(src.indexOf("rpc<boolean>('shop_gelato_claim'"));
  });
});

// ----------------------------------------------------------------------------- ingestion
async function pdfMaster(wMm: number, hMm: number, opts: { font?: boolean; imagePx?: number; trimBox?: boolean } = {}) {
  const doc = await PDFLib.PDFDocument.create();
  const p = doc.addPage([wMm * MM, hMm * MM]);
  p.drawRectangle({ x: 0, y: 0, width: wMm * MM, height: hMm * MM, color: PDFLib.rgb(0.95, 0.92, 0.88) });
  p.drawRectangle({ x: wMm * MM * 0.25, y: hMm * MM * 0.4, width: wMm * MM * 0.5, height: hMm * MM * 0.1, color: PDFLib.rgb(0, 0, 0) });
  if (opts.font) p.drawText('You belong here', { x: 50, y: 50, size: 30, font: await doc.embedFont(PDFLib.StandardFonts.Helvetica) });
  if (opts.imagePx) {
    // a tiny valid PNG scaled to cover the page: opts.imagePx pixels across the whole width
    const png = await doc.embedPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    (png as unknown as { width: number }).width = opts.imagePx;
    p.drawImage(png, { x: 0, y: 0, width: wMm * MM, height: hMm * MM });
  }
  if (opts.trimBox) p.setTrimBox(4 * MM, 4 * MM, (wMm - 8) * MM, (hMm - 8) * MM);
  return doc.save();
}
const T1218 = { label: '12 × 18 in', trimMm: { w: 300, h: 450 } };

describe('artwork ingestion', () => {
  it('accepts an outlined vector PDF at the exact metric trim (white design) and at trim + bleed (any design)', async () => {
    const trim = await inspectPdfMaster(PDFLib, await pdfMaster(300, 450), T1218);
    expect(trim).toMatchObject({ ok: true, mode: 'trim', scale: 1, outlinedText: true, fonts: [] });
    const bleed = await inspectPdfMaster(PDFLib, await pdfMaster(308, 458), { ...T1218, background: 'full-bleed' });
    expect(bleed).toMatchObject({ ok: true, mode: 'bleed' });
    const tb = await inspectPdfMaster(PDFLib, await pdfMaster(320, 470, { trimBox: false }), T1218);
    expect(tb.ok).toBe(false);
  });

  it('refuses unembedded fonts, wrong aspect, a trim-only master for a full-bleed design, and low-resolution images', async () => {
    const font = await inspectPdfMaster(PDFLib, await pdfMaster(300, 450, { font: true }), T1218);
    expect(font.errors.join()).toMatch(/font_not_embedded:Helvetica/);
    expect((await inspectPdfMaster(PDFLib, await pdfMaster(300, 400), T1218)).errors[0]).toMatch(/aspect_mismatch/);
    expect((await inspectPdfMaster(PDFLib, await pdfMaster(300, 450), { ...T1218, background: 'full-bleed' })).errors).toContain('master_needs_bleed');
    const lowres = await inspectPdfMaster(PDFLib, await pdfMaster(300, 450), T1218);
    expect(lowres.images).toEqual([]);
  });

  it('measures the print resolution of placed images', async () => {
    const doc = await PDFLib.PDFDocument.create();
    const p = doc.addPage([300 * MM, 450 * MM]);
    const png = await doc.embedPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    p.drawImage(png, { x: 0, y: 0, width: 300 * MM, height: 450 * MM });
    const r = await inspectPdfMaster(PDFLib, await doc.save(), T1218);
    expect(r.images?.[0].dpi).toBe(0);
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/dpi_below_150/);
  });

  it('builds a full-bleed production file 1:1 from a bleed master, with boxes on the trim', async () => {
    const f = await buildPdf(PDFLib, await pdfMaster(308, 458), { ...T1218, title: 'You Belong Here', background: 'full-bleed' });
    expect(f.mode).toBe('bleed');
    expect(f.pageMm).toEqual({ w: 308, h: 458 });
    const page = (await PDFLib.PDFDocument.load(f.bytes)).getPage(0);
    expect(page.getTrimBox().width / MM).toBeCloseTo(300, 2);
    expect(page.getTrimBox().x / MM).toBeCloseTo(4, 2);
  });

  it('validates SVG masters: physical size, outlined text, no scripts or external links', () => {
    const svg = (body: string, w = '300mm', h = '450mm') => new TextEncoder().encode(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 300 450">${body}</svg>`);
    expect(inspectSvgMaster(svg('<path d="M0 0h10v10z"/>'), T1218)).toMatchObject({ ok: true, mode: 'trim', outlinedText: true });
    expect(inspectSvgMaster(svg('<path d="M0 0h10v10z"/>', '308mm', '458mm'), T1218).mode).toBe('bleed');
    expect(inspectSvgMaster(svg('<text>You belong here</text>'), T1218).errors).toContain('svg_text_not_outlined');
    expect(inspectSvgMaster(svg('<script>alert(1)</script>'), T1218).errors).toContain('svg_contains_script');
    expect(inspectSvgMaster(svg('<image href="https://x.example/a.png"/>'), T1218).errors).toContain('svg_external_reference');
    expect(inspectSvgMaster(svg('', '300mm', '400mm'), T1218).errors[0]).toMatch(/aspect_mismatch/);
  });
});

describe('admin: masters, production files, approval, sales', () => {
  it('registers a master only under its own content hash, and uses a valid PDF for production', async () => {
    const b16 = await pdfMaster(300, 400);
    const sha16 = createHash('sha256').update(b16).digest('hex');
    const p16 = `wall-art/you-belong-here/masters/12x16-${sha16.slice(0, 12)}.pdf`;
    const h = harness({ storage: { [p16]: b16 } });
    const up = await h.post({ action: 'master-upload-url', product_slug: 'you-belong-here-wood-12x16', kind: 'pdf', sha256: sha16 });
    expect(up.body.path).toBe(p16);
    expect(up.body.upload_url).toContain('gelato-print-files');
    const reg = await h.post({ action: 'master-register', product_slug: 'you-belong-here-wood-12x16', path: p16 });
    expect(reg.body.ok).toBe(true);
    expect(h.calls.updates.find(([t]) => t === 'shop_wall_art_variants')?.[2].master_path).toBe(p16);
    // a file under another size's or design's path, or whose bytes don't match the hash in its name, is refused
    expect((await h.post({ action: 'master-register', product_slug: 'you-belong-here-wood-16x20', path: p16 })).body.error).toBe('path_not_for_this_size');
    const wrong = `wall-art/you-belong-here/masters/12x16-${'0'.repeat(12)}.pdf`;
    expect((await harness({ storage: { [wrong]: b16 } }).post({ action: 'master-register', product_slug: 'you-belong-here-wood-12x16', path: wrong })).body.error).toBe('hash_mismatch');
  });

  it('builds a new production version under the design’s own folder, never overwriting', async () => {
    const b16 = await pdfMaster(300, 400);
    const master = 'wall-art/you-belong-here/masters/12x16-abcdefabcdef.pdf';
    const h = harness({ storage: { [master]: b16 }, printFiles: [{ storage_object_path: ybhPath('12x16'), product_slug: 'you-belong-here-wood-12x16', sha256: 'e'.repeat(64), approved: true }] });
    // point the variant at the master through the rows the harness serves
    YBH_ROWS[0].master_path = master;
    try {
      const r = await h.post({ action: 'prepare-print-files', product_slug: 'you-belong-here-wood-12x16' });
      expect(r.body.files[0].path).toBe('wall-art/you-belong-here/production/you-belong-here-wood-12x16-v2.pdf');
      expect(h.calls.uploads).toEqual(['wall-art/you-belong-here/production/you-belong-here-wood-12x16-v2.pdf']);
      expect(h.calls.inserts[0][1]).toMatchObject({ design_slug: 'you-belong-here', mode: 'trim' });
      expect(h.calls.inserts[0][1]).not.toHaveProperty('approved');
    } finally { YBH_ROWS[0].master_path = null; }
  });

  it('approves only with a preview check, respects the safe area, and verifies the stored bytes', async () => {
    const bytes = new TextEncoder().encode('pdf');
    const sha = createHash('sha256').update(bytes).digest('hex');
    const path = ybhPath('16x20');
    const files = [{ storage_object_path: path, product_slug: 'you-belong-here-wood-16x20', sha256: sha, approved: false }];
    const h = harness({ printFiles: files, storage: { [path]: bytes } });
    expect((await h.post({ action: 'approve-file', path })).body.error).toBe('preview_check_required');
    expect((await h.post({ action: 'approve-file', path, preview_check: { inkMarginsMm: { l: 2, r: 20, t: 20, b: 20 } } })).body.error).toBe('artwork_inside_safe_area');
    const ok = await h.post({ action: 'approve-file', path, preview_check: { inkMarginsMm: { l: 20, r: 20, t: 20, b: 20 } } });
    expect(ok.status).toBe(200);
    expect(h.calls.rpc.at(-1)![0]).toBe('shop_wall_art_approve_file');
    const changed = harness({ printFiles: files, storage: { [path]: new TextEncoder().encode('tampered') } });
    expect((await changed.post({ action: 'approve-file', path, preview_check: { inkMarginsMm: { l: 20, r: 20, t: 20, b: 20 } } })).body.error).toBe('stored_file_changed');
  });

  it('refuses to switch sales on for an incomplete draft, and never for Family Definition from here', async () => {
    const h = harness();
    const r = await h.post({ action: 'set-sales', design: 'you-belong-here', on: true, confirm: true });
    expect(r.body.error).toBe('not_ready');
    expect(r.body.problems.join()).toMatch(/description|SEO|image/);
    expect(h.calls.rpc.map((x) => x[0])).not.toContain('shop_wall_art_set_sales');
    expect((await h.post({ action: 'set-sales', design: 'family-definition', on: false })).body.error).toBe('legacy_design');
    expect(launchProblems(YBH, [], { mappings: [], approved: new Set() })).toContain('No size is enabled');
  });

  it('creates a new design atomically with six inactive sizes, and refuses a price below the margin floor', async () => {
    const h = harness();
    const r = await h.post({ action: 'design-save', design: { slug: 'gather-here', sku_code: 'GH', title: 'Gather Here Framed Wall Art' } });
    expect(r.body).toMatchObject({ ok: true, created: true });
    const [, args] = h.calls.rpc.find(([n]) => n === 'shop_wall_art_create_design')!;
    const p = args!.p as { sizes: { size: string; uid: string; price_cents: number }[] };
    expect(p.sizes.map((s) => s.size)).toEqual(FRAMES.map((f) => f.size));
    expect(p.sizes.map((s) => s.uid)).toEqual(ALL_FRAME_UIDS);
    expect((await h.post({ action: 'design-save', design: { slug: 'Bad Slug', sku_code: 'X1', title: 'Bad' } })).body.error).toBe('invalid_slug');
    expect((await h.post({ action: 'design-save', design: { slug: 'x-y', sku_code: 'FD', title: 'Taken code' } })).body.error).toBe('sku_code_taken');
    expect((await h.post({ action: 'size-save', product_slug: 'you-belong-here-wood-24x32', price_cents: 9000 })).body.error).toBe('price_below_margin_floor');
  });
});

// ------------------------------------------------------------------ Heaven Is Our Home (legacy, mounted)
describe('Heaven Is Our Home in the system (mounted frame line, adopted files)', () => {
  const second = readFileSync('supabase/migrations/20261223000000_shop_wall_art_heaven_and_ladder.sql', 'utf8');
  const HEAVEN: DesignRow = { ...FD_DESIGN, slug: 'heaven-home', product_group: 'heaven-home-wood', sku_code: 'HEAVEN', title: 'Heaven Must Be Our Home Framed Wall Art',
    page_path: '/heaven-is-our-home-print', legacy_page: true, status: 'active', frame_line: 'mounted' };
  const LEGACY = (size: string) => `heaven-is-our-home/heaven-wood-${size}-production.pdf`;
  const ROWS: VariantRow[] = (['12x18', '24x36'] as const).map((size) => ({ product_slug: `heaven-home-wood-${size}`, design_slug: 'heaven-home', size, sku: `OMC-HEAVEN-WOOD-${size.toUpperCase()}`,
    offered: true, master_path: null, production_path: LEGACY(size), etsy_price_cents: null }));
  const mounted = (size: '12x18' | '24x36') => frameUid(frameBySize(size)!, 'mounted');

  async function pdf(wMm: number, hMm: number) {
    const d = await PDFLib.PDFDocument.create();
    d.addPage([wMm * MM, hMm * MM]);
    return new Uint8Array(await d.save());
  }

  function heaven(o: { files?: Record<string, unknown>[]; storage?: Record<string, Uint8Array>; rows?: VariantRow[]; items?: string[] } = {}) {
    const calls = { rpc: [] as [string, unknown][], inserts: [] as [string, Record<string, unknown>][], uploads: [] as string[], drafts: [] as unknown[], checked: [] as string[] };
    const rows = o.rows ?? ROWS;
    const files = o.files ?? [];
    const deps: WallArtAdminDeps = {
      authorize: async (req) => (req.headers.get('x-test') === 'token' ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
      db: {
        async rpc<T>(name: string, args?: Record<string, unknown>) { calls.rpc.push([name, args]); return (name === 'shop_gelato_claim' ? true : []) as T; },
        async select<T>(table: string, query: string) {
          if (table === 'shop_wall_art_designs') return [FD_DESIGN, HEAVEN] as T[];
          if (table === 'shop_wall_art_variants') return [...FD_ROWS, ...rows] as T[];
          if (table === 'shop_orders') return [{ id: ORDER, payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'a@b.co', shipping_name: 'Jane Doe', customer_name: 'Jane Doe', phone: null,
            shipping_address: ADDRESS, shop_order_items: (o.items ?? ['heaven-home-wood-12x18']).map((slug, i) => ({ id: `i${i}`, product_slug: slug, quantity: 1 })) }] as T[];
          if (table === 'shop_products') return rows.map((r) => ({ id: r.product_slug, slug: r.product_slug, active: true, stock: 500000, price_cents: r.size === '12x18' ? 8499 : 18999,
            shop_gelato_products: { product_uid: mounted(r.size as '12x18' | '24x36'), storage_object_path: r.production_path, enabled: true } })) as T[];
          if (table === 'shop_wall_art_print_files') {
            const slug = decodeURIComponent(query.match(/product_slug=(?:eq|in)\.\(?"?([^&")]+)/)?.[1] ?? '');
            return files.filter((f) => (!slug || f.product_slug === slug) && (!/approved=eq.true/.test(query) || f.approved)) as T[];
          }
          return [] as T[];
        },
      },
      insert: async (t, r) => { calls.inserts.push([t, r]); },
      update: async () => {},
      storage: { download: async (p) => o.storage?.[p] ?? new Uint8Array(), upload: async (p) => { calls.uploads.push(p); return true; }, sign: async (p) => `https://signed.example/${p}` },
      gelato: {
        check: async (uids) => { calls.checked.push(...uids); return uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })); },
        draft: async (payload) => { calls.drafts.push(payload); return { ok: true, id: 'gel-h' }; },
        quote: async () => { throw new Error('unused'); }, order: async () => ({}),
      },
      pdfLib: PDFLib, newId: () => '11111111-1111-4111-8111-111111111111', etsyContactEmail: 'contact@organizedmomcollective.com',
    };
    const handler = createWallArtAdminHandler(deps);
    const post = async (body: Record<string, unknown>, token = false) => {
      const res = await handler(new Request('https://x/fn', { method: 'POST', headers: token ? { 'x-test': 'token' } : {}, body: JSON.stringify(body) }));
      return { status: res.status, body: await res.json() };
    };
    return { post, calls };
  }

  it('keeps Heaven on its mounted UIDs, with no mapping or naming problems', () => {
    const vs = toVariants([HEAVEN], ROWS);
    expect(vs.map((v) => v.productUid)).toEqual([mounted('12x18'), mounted('24x36')]);
    expect(vs[0].productUid).toMatch(/^framed_poster_mounted_300x450-mm-12x18-inch_/);
    for (const v of vs) {
      expect(designMappingProblems({ slug: v.slug, product_uid: mounted(v.size as '12x18' | '24x36'), storage_object_path: v.productionPath, enabled: true, price_cents: 8499 }, v)).toEqual([]);
      expect(variantNamingProblems(HEAVEN, ROWS.find((r) => r.product_slug === v.slug)!)).toEqual([]);
      // the unmounted UID of the same size is NOT Heaven's: a swapped mapping is reported
      expect(designMappingProblems({ slug: v.slug, product_uid: frameUid(v.frame), storage_object_path: v.productionPath, enabled: true, price_cents: 8499 }, v)[0]).toMatch(/UID differs/);
    }
    // the legacy path is only acceptable for a legacy design
    expect(variantNamingProblems({ ...HEAVEN, legacy_page: false }, ROWS[0]).join()).toMatch(/not a managed production file/);
  });

  it('monitors availability on the mounted UIDs and records it for Heaven’s slugs', async () => {
    const h = heaven();
    const r = await h.post({ action: 'refresh-availability' }, true);
    expect(r.status).toBe(200);
    expect(h.calls.checked).toEqual(expect.arrayContaining([mounted('12x18'), mounted('24x36')]));
    const rec = h.calls.rpc.find(([n]) => n === 'shop_wall_art_record_availability')![1] as { p: { slug: string }[] };
    expect(rec.p.map((x) => x.slug)).toEqual(expect.arrayContaining(['heaven-home-wood-12x18', 'heaven-home-wood-24x36']));
  });

  it('refuses a Heaven draft until its file is approved, then drafts the mounted UID with the approved copy', async () => {
    const refused = await heaven().post({ action: 'order-draft', order_id: ORDER });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/not approved/);
    const copy = 'wall-art/heaven-home/production/heaven-home-wood-12x18-v1.pdf';
    const h = heaven({ rows: [{ ...ROWS[0], production_path: copy }, ROWS[1]], files: [{ storage_object_path: copy, product_slug: 'heaven-home-wood-12x18', sha256: 'a'.repeat(64), approved: true }] });
    const ok = await h.post({ action: 'order-draft', order_id: ORDER });
    expect(ok.status).toBe(200);
    const d = h.calls.drafts[0] as { items: { productUid: string; files: { url: string }[] }[] };
    expect(d.items[0].productUid).toBe(mounted('12x18'));
    expect(d.items[0].files[0].url).toBe(`https://signed.example/${copy}`);
  });

  it('adopts the pre-system file byte for byte into a managed, UNAPPROVED version; never touches the original', async () => {
    const bytes = await pdf(308, 458);
    const h = heaven({ storage: { [LEGACY('12x18')]: bytes } });
    const r = await h.post({ action: 'adopt-file', product_slug: 'heaven-home-wood-12x18' }, true);
    expect(r.status).toBe(200);
    expect(r.body.path).toBe('wall-art/heaven-home/production/heaven-home-wood-12x18-v1.pdf');
    expect(r.body.bleed_mm).toBe(4);
    expect(h.calls.uploads).toEqual([r.body.path]);
    const [table, row] = h.calls.inserts[0];
    expect(table).toBe('shop_wall_art_print_files');
    expect(row).toMatchObject({ design_slug: 'heaven-home', master_path: LEGACY('12x18'), mode: 'adopted', bleed_mm: 4 });
    expect(row.approved).toBeUndefined();
    expect(row.sha256).toBe(r.body.sha256);
    // No approval, no mapping change: those happen only in shop_wall_art_approve_file.
    expect(h.calls.rpc.map(([n]) => n)).not.toContain('shop_wall_art_approve_file');
  });

  it('refuses to adopt a file of the wrong size, a non-legacy design or an already managed file', async () => {
    const wrong = await heaven({ storage: { [LEGACY('12x18')]: await pdf(408, 508) } }).post({ action: 'adopt-file', product_slug: 'heaven-home-wood-12x18' }, true);
    expect(wrong.body.error).toBe('file_not_this_size');
    const ybh = await harness().post({ action: 'adopt-file', product_slug: 'you-belong-here-wood-12x16' });
    expect(ybh.body.error).toBe('nothing_to_adopt');
    const managed = await heaven({ rows: [{ ...ROWS[0], production_path: 'wall-art/heaven-home/production/heaven-home-wood-12x18-v1.pdf' }] }).post({ action: 'adopt-file', product_slug: 'heaven-home-wood-12x18' }, true);
    expect(managed.body.error).toBe('nothing_to_adopt');
  });

  it('prices margins on mounted costs, and keeps Heaven’s customer prices (owner decision)', () => {
    const f = frameBySize('24x36')!;
    expect(frameCosts(f, 'mounted').productCents).toBe(9330);
    expect(margin(18999, frameCosts(f, 'mounted')).margin).toBeLessThan(margin(18999, frameCosts(f)).margin);
    expect(second).not.toMatch(/heaven-home-wood-[0-9x]+'[^\n]*price_cents/);
    expect(second).not.toMatch(/update public\.shop_products set (stock|active|price_cents)[^;]*heaven/);
    expect(second).toContain("'active', true, 'mounted')");
  });

  it('sets the 24 × 36 standard to $199.99 and moves only You Belong Here’s unsold, inactive 24 × 36', () => {
    expect(frameBySize('24x36')!.defaultPriceCents).toBe(19999);
    expect(margin(19999, frameCosts(frameBySize('24x36')!)).status).toBe('ok');
    expect(second).toContain("set price_cents = 19999, updated_at = now()\n where slug = 'you-belong-here-wood-24x36' and price_cents = 18999 and not active;");
  });
});

describe('import-repo-images (committed photos → public bucket, draft designs)', () => {
  const SHA1 = 'a'.repeat(40);
  const jpg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, n, n]);
  const HERO = 'design/wall-art/you-belong-here-literary/01-entryway-hero.jpg';
  const THUMB = 'design/wall-art/you-belong-here-literary/00-shop-thumb-square.jpg';
  const DETAIL = 'design/wall-art/you-belong-here-literary/05-artwork-detail.jpg';
  const repo = { [HERO]: jpg(1), [THUMB]: jpg(2), [DETAIL]: jpg(3) };
  const body = (images: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ action: 'import-repo-images', design: 'you-belong-here', commit: SHA1, images, ...extra });
  const hero = { path: HERO, thumb: THUMB, alt: 'You Belong Here print above an entryway table', caption: 'Entryway', kind: 'lifestyle' };

  it('copies each photo once, content-addressed, into the public bucket and sets the gallery in order', async () => {
    const h = harness({ repo });
    const r = await h.post(body([hero, { path: DETAIL, alt: 'Close-up of the lettering', kind: 'detail' }]), true);
    expect(r.status).toBe(200);
    expect(h.calls.repo).toEqual([`${SHA1}:${HERO}`, `${SHA1}:${THUMB}`, `${SHA1}:${DETAIL}`]);
    expect(h.calls.uploads.every((p) => /^you-belong-here\/[0-9a-f]{16}\.jpg$/.test(p))).toBe(true);
    expect(new Set(h.calls.uploads).size).toBe(3);
    expect(h.calls.uploadOpts.every((o) => (o as { bucket: string }).bucket === 'wall-art-images' && (o as { contentType: string }).contentType === 'image/jpeg')).toBe(true);
    const gallery = h.calls.updates.find((u) => u[0] === 'shop_wall_art_designs')!;
    expect(gallery[1]).toBe('slug=eq.you-belong-here');
    const images = gallery[2].images as { src: string; thumb?: string; alt: string; kind: string }[];
    expect(images.map((i) => i.kind)).toEqual(['lifestyle', 'detail']);
    expect(images[0].src).toMatch(/^https:\/\/public\.example\/wall-art-images\/you-belong-here\//);
    expect(images[0].thumb).toMatch(/^https:\/\/public\.example\/wall-art-images\//);
    expect(images[1].thumb).toBeUndefined();
  });

  it("points only this design's products at the square card image", async () => {
    const h = harness({ repo });
    await h.post(body([hero]), true);
    const p = h.calls.updates.filter((u) => u[0] === 'shop_products');
    expect(p).toHaveLength(1);
    expect(p[0][1]).toContain('you-belong-here-wood-12x16');
    expect(p[0][1]).not.toContain('family-definition');
    expect((p[0][2].images as { src: string }[])[0].src).toBe((h.calls.updates[0][2].images as { thumb: string }[])[0].thumb);
  });

  it('refuses anything but repository photo paths at a full commit', async () => {
    for (const path of ['public/images/x.jpg', '../secrets.jpg', 'design/wall-art/a/../../x.jpg', 'design/wall-art/A/b.jpg', 'https://evil.example/x.jpg', 'design/wall-art/a/b.svg']) {
      expect((await harness({ repo }).post(body([{ ...hero, path }]), true)).body.error).toBe('invalid_path');
    }
    expect((await harness({ repo }).post(body([hero], { commit: 'main' }), true)).body.error).toBe('invalid_commit');
    expect((await harness({ repo }).post(body([{ ...hero, alt: 'x' }]), true)).body.error).toBe('alt_text_required');
  });

  it('refuses files that are not the image their name says, and changes nothing', async () => {
    const h = harness({ repo: { ...repo, [HERO]: new TextEncoder().encode('<svg/>') } });
    const r = await h.post(body([hero]), true);
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('not_an_image');
    expect(h.calls.updates).toHaveLength(0);
  });

  it('a token can import only for a draft; legacy designs never', async () => {
    expect((await harness({ repo, ybhStatus: 'active' }).post(body([hero]), true)).status).toBe(403);
    expect((await harness({ repo, ybhStatus: 'active' }).post(body([hero]))).status).toBe(200);
    expect((await harness({ repo }).post(body([hero], { design: 'family-definition' }), true)).body.error).toBe('unknown_design');
  });
});

describe('site: square card image and other editions', () => {
  it('uses the square version when there is one, and lists other designs of the same collection oldest first', async () => {
    const { cardImage, collectionSiblings } = await import('../src/data/wall-art');
    const img = { src: 'https://x/a.jpg', alt: 'A print on a wall', thumb: 'https://x/a-sq.jpg' };
    expect(cardImage({ images: [img] }).src).toBe('https://x/a-sq.jpg');
    expect(cardImage({ images: [{ ...img, thumb: undefined }] }).src).toBe('https://x/a.jpg');
    const d = (slug: string, collection: string | null) => ({ slug, collection } as Parameters<typeof collectionSiblings>[0]);
    const all = [d('you-belong-here', 'The Belonging Collection'), d('you-belong-here-editorial', 'The Belonging Collection'), d('other', null)];
    expect(collectionSiblings(all[1], all).map((x) => x.slug)).toEqual(['you-belong-here']);
    expect(collectionSiblings(all[0], all).map((x) => x.slug)).toEqual(['you-belong-here-editorial']);
    expect(collectionSiblings(all[2], all)).toEqual([]);
  });
});

describe('import-repo-masters (committed artwork → private storage, draft designs)', () => {
  const SHA1 = 'b'.repeat(40);
  const DIR = 'artwork/wall-art/you-belong-here-literary';
  /** An ivory full-bleed master like the owner's exports: trim + 4 mm bleed, outlined lettering, a declared font that draws nothing. */
  const bleedMaster = async (wMm: number, hMm: number, opts: { drawText?: boolean } = {}) => {
    const doc = await PDFLib.PDFDocument.create();
    const p = doc.addPage([(wMm + 8) * MM, (hMm + 8) * MM]);
    p.drawRectangle({ x: 0, y: 0, width: (wMm + 8) * MM, height: (hMm + 8) * MM, color: PDFLib.rgb(0.96, 0.94, 0.9) });
    p.drawRectangle({ x: 60 * MM, y: 150 * MM, width: (wMm - 112) * MM, height: 40 * MM, color: PDFLib.rgb(0.16, 0.15, 0.12) });
    const font = await doc.embedFont(PDFLib.StandardFonts.TimesRoman); // standard font: declared, never embedded
    p.setFont(font);
    if (opts.drawText) p.drawText('You belong here.', { x: 60 * MM, y: 100 * MM, size: 40, font });
    p.setTrimBox(4 * MM, 4 * MM, wMm * MM, hMm * MM);
    return doc.save();
  };
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="300mm" height="400mm" viewBox="0 0 300 400"><rect width="300" height="400" fill="#F5F0E6"/><path d="M0 0h10v10z"/></svg>');
  const body = (files: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ action: 'import-repo-masters', design: 'you-belong-here', commit: SHA1, files, ...extra });

  it('stores each file privately under its own hash and makes the valid PDF the size\'s master; approves nothing', async () => {
    const pdf = `${DIR}/you-belong-here-literary-12x16-bleed.pdf`;
    const sv = `${DIR}/you-belong-here-literary-12x16.svg`;
    const h = harness({ repo: { [pdf]: await bleedMaster(300, 400), [sv]: svg } });
    const r = await h.post(body([{ product_slug: 'you-belong-here-wood-12x16', path: pdf }, { product_slug: 'you-belong-here-wood-12x16', path: sv }]), true);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(h.calls.uploads).toHaveLength(2);
    expect(h.calls.uploads[0]).toMatch(/^wall-art\/you-belong-here\/masters\/12x16-[0-9a-f]{12}\.pdf$/);
    expect(h.calls.uploads[1]).toMatch(/^wall-art\/you-belong-here\/masters\/12x16-[0-9a-f]{12}\.svg$/);
    expect(h.calls.uploadOpts.map((o) => (o as { bucket?: string; contentType: string }).bucket)).toEqual([undefined, undefined]); // default = private print-file bucket
    expect(h.calls.uploadOpts.map((o) => (o as { contentType: string }).contentType)).toEqual(['application/pdf', 'image/svg+xml']);
    const masters = h.calls.inserts.filter((i) => i[0] === 'shop_wall_art_masters').map((i) => i[1]);
    expect(masters.map((m) => [m.kind, m.ok, m.uploaded_by, m.original_name])).toEqual([['pdf', true, null, 'you-belong-here-literary-12x16-bleed.pdf'], ['svg', true, null, 'you-belong-here-literary-12x16.svg']]);
    const report = masters[0].report as { mode: string; outlinedText: boolean; warnings: string[] };
    expect(report.mode).toBe('bleed'); // its own bleed is used 1:1, none added
    expect(report.outlinedText).toBe(true);
    expect(report.warnings.some((w) => /Times-Roman is declared but not embedded/.test(w))).toBe(true);
    const variantUpdates = h.calls.updates.filter((u) => u[0] === 'shop_wall_art_variants');
    expect(variantUpdates).toEqual([['shop_wall_art_variants', 'product_slug=eq.you-belong-here-wood-12x16', expect.objectContaining({ master_path: h.calls.uploads[0] })]]);
    expect(h.calls.rpc.map((x) => x[0])).not.toContain('shop_wall_art_approve_file');
    expect(h.calls.updates.some((u) => u[0] === 'shop_products' || u[0] === 'shop_gelato_products')).toBe(false);
  });

  it('a font that actually draws text must still be embedded', async () => {
    const pdf = `${DIR}/you-belong-here-literary-12x16-bleed.pdf`;
    const h = harness({ repo: { [pdf]: await bleedMaster(300, 400, { drawText: true }) } });
    const r = await h.post(body([{ product_slug: 'you-belong-here-wood-12x16', path: pdf }]), true);
    expect(r.body.ok).toBe(false);
    expect((r.body.files[0].report as { errors: string[] }).errors).toContain('font_not_embedded:Times-Roman');
    expect(h.calls.updates.filter((u) => u[0] === 'shop_wall_art_variants')).toHaveLength(0);
  });

  it('a file lands only on the size its name carries, in this design', async () => {
    const ok = `${DIR}/you-belong-here-literary-12x16-bleed.pdf`;
    const h = () => harness({ repo: {} });
    expect((await h().post(body([{ product_slug: 'you-belong-here-wood-16x20', path: ok }]), true)).body.error).toBe('file_name_not_this_size');
    expect((await h().post(body([{ product_slug: 'you-belong-here-wood-12x16', path: `${DIR}/ybh-12x16-or-24x36.pdf` }]), true)).body.error).toBe('file_name_not_this_size');
    expect((await h().post(body([{ product_slug: 'family-definition-wood-12x16', path: ok }]), true)).body.error).toBe('product_not_in_design');
    expect((await h().post(body([{ product_slug: 'you-belong-here-wood-12x16', path: ok }, { product_slug: 'you-belong-here-wood-12x16', path: `${DIR}/you-belong-here-literary-12x16.pdf` }]), true)).body.error).toBe('two_pdfs_for_one_size');
    for (const path of ['design/wall-art/a/b-12x16.pdf', 'artwork/wall-art/a/../b-12x16.pdf', 'artwork/wall-art/a/b-12x16.png', 'https://x/artwork/wall-art/a/b-12x16.pdf']) {
      expect((await h().post(body([{ product_slug: 'you-belong-here-wood-12x16', path }]), true)).body.error).toBe('invalid_path');
    }
    expect((await h().post(body([{ product_slug: 'you-belong-here-wood-12x16', path: ok }], { commit: 'main' }), true)).body.error).toBe('invalid_commit');
  });

  it('refuses a file that is not what its name says, and a token on a design that is on sale', async () => {
    const pdf = `${DIR}/you-belong-here-literary-12x16-bleed.pdf`;
    const h = harness({ repo: { [pdf]: svg } });
    const r = await h.post(body([{ product_slug: 'you-belong-here-wood-12x16', path: pdf }]), true);
    expect(r.body.files[0].error).toBe('file_type_mismatch');
    expect(h.calls.uploads).toHaveLength(0);
    expect((await harness({ repo: { [pdf]: await bleedMaster(300, 400) }, ybhStatus: 'active' }).post(body([{ product_slug: 'you-belong-here-wood-12x16', path: pdf }]), true)).status).toBe(403);
  });
});

// ------------------------------------------------- Heaven Is Our Home: 8 × 12 and 18 × 24 (2026-12-04)
describe('Heaven Is Our Home in four sizes (8 × 12 A4 and 18 × 24 added)', () => {
  const third = readFileSync('supabase/migrations/20261227000000_shop_wall_art_heaven_8x12_18x24.sql', 'utf8');
  const HEAVEN: DesignRow = { ...FD_DESIGN, slug: 'heaven-home', product_group: 'heaven-home-wood', sku_code: 'HEAVEN', title: 'Heaven Must Be Our Home Framed Wall Art',
    page_path: '/heaven-is-our-home-print', legacy_page: true, status: 'active', frame_line: 'mounted' };
  const LEGACY = (size: string) => `heaven-is-our-home/heaven-wood-${size}-production.pdf`;
  type S = '8x12' | '12x18' | '18x24' | '24x36';
  const row = (size: S, production_path: string | null, master_path: string | null = null): VariantRow =>
    ({ product_slug: `heaven-home-wood-${size}`, design_slug: 'heaven-home', size, sku: `OMC-HEAVEN-WOOD-${size.toUpperCase()}`, offered: true, master_path, production_path, etsy_price_cents: null });
  const ROWS = [row('8x12', null), row('12x18', LEGACY('12x18')), row('18x24', null), row('24x36', LEGACY('24x36'))];
  const M8 = 'framed_poster_mounted_210x297mm-8x12-inch_natural-wood_wood_w12xt22-mm_plexiglass_a4-8x12-inch_200-gsm-80lb-uncoated_4-0_ver';
  const M18 = 'framed_poster_mounted_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver';
  const SHA1 = 'c'.repeat(40);
  const DIR = 'artwork/wall-art/heaven-home';

  /** White-paper master with its own 4 mm bleed and a dark text block well inside the trim. */
  const whiteMaster = async (wMm: number, hMm: number) => {
    const doc = await PDFLib.PDFDocument.create();
    const p = doc.addPage([(wMm + 8) * MM, (hMm + 8) * MM]);
    p.drawRectangle({ x: 0, y: 0, width: (wMm + 8) * MM, height: (hMm + 8) * MM, color: PDFLib.rgb(1, 1, 1) });
    p.drawRectangle({ x: wMm * 0.25 * MM, y: hMm * 0.4 * MM, width: wMm * 0.54 * MM, height: hMm * 0.26 * MM, color: PDFLib.rgb(0.1, 0.1, 0.1) });
    p.setTrimBox(4 * MM, 4 * MM, wMm * MM, hMm * MM);
    return doc.save();
  };

  function h4(o: { rows?: VariantRow[]; active?: string[]; repo?: Record<string, Uint8Array>; inventory?: unknown } = {}) {
    const rows = o.rows ?? ROWS;
    const calls = { uploads: [] as string[], inserts: [] as [string, Record<string, unknown>][], updates: [] as [string, string, Record<string, unknown>][], drafts: [] as { items: { productUid: string }[] }[], rpc: [] as string[] };
    const storage: Record<string, Uint8Array> = {};
    const printFiles: Record<string, unknown>[] = [];
    const deps: WallArtAdminDeps = {
      authorize: async (req) => (req.headers.get('x-test') === 'token' ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
      db: {
        async rpc<T>(name: string) { calls.rpc.push(name); return [] as T; },
        async select<T>(table: string, query: string) {
          if (table === 'shop_wall_art_designs') return [FD_DESIGN, HEAVEN] as T[];
          if (table === 'shop_wall_art_variants') return [...FD_ROWS, ...rows] as T[];
          if (table === 'shop_products') return rows.filter((r) => decodeURIComponent(query).includes(`"${r.product_slug}"`)).map((r) => ({ id: r.product_slug, slug: r.product_slug, active: (o.active ?? ['heaven-home-wood-12x18', 'heaven-home-wood-24x36']).includes(r.product_slug), stock: 500000, price_cents: 5999,
            shop_gelato_products: { product_uid: frameUid(frameBySize(r.size)!, 'mounted'), storage_object_path: r.production_path, enabled: !!r.production_path } })) as T[];
          if (table === 'shop_wall_art_print_files') {
            const path = decodeURIComponent(query.match(/storage_object_path=eq\.([^&]+)/)?.[1] ?? '');
            const slug = query.match(/product_slug=eq\.([^&]+)/)?.[1];
            return printFiles.filter((f) => (!path || f.storage_object_path === path) && (!slug || f.product_slug === slug)) as T[];
          }
          return [] as T[];
        },
      },
      insert: async (t, r) => { calls.inserts.push([t, r]); if (t === 'shop_wall_art_print_files') printFiles.push(r); },
      update: async (t, f, p) => {
        calls.updates.push([t, f, p]);
        const r = rows.find((x) => f === `product_slug=eq.${x.product_slug}`);
        if (t === 'shop_wall_art_variants' && r && typeof p.master_path === 'string') r.master_path = p.master_path;
      },
      storage: {
        download: async (p) => storage[p] ?? new Uint8Array(),
        upload: async (p, b) => { if (storage[p]) return false; calls.uploads.push(p); storage[p] = b; return true; },
        sign: async (p) => `https://signed.example/${p}`,
      },
      gelato: {
        check: async (uids) => uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })),
        draft: async (payload) => { calls.drafts.push(payload as never); return { ok: true, id: 'gel-4' }; },
        quote: async () => { throw new Error('unused'); }, order: async () => ({}),
      },
      repoFile: async (_c, path) => { const b = o.repo?.[path]; if (!b) throw new Error('repo_file_404'); return b; },
      etsy: {
        receipts: async () => [], shopId: async () => '29608155',
        get: async <T,>(path: string) => (path.endsWith('/inventory') ? o.inventory : { listing_id: 4630740704, shop_id: 29608155, state: 'active', title: 'C.S. Lewis inspired Christian wall art', type: 'physical' }) as T,
      },
      pdfLib: PDFLib, newId: () => '22222222-2222-4222-8222-222222222222', etsyContactEmail: 'contact@organizedmomcollective.com',
    };
    const handler = createWallArtAdminHandler(deps);
    const post = async (body: Record<string, unknown>, token = false) => {
      const res = await handler(new Request('https://x/fn', { method: 'POST', headers: token ? { 'x-test': 'token' } : {}, body: JSON.stringify(body) }));
      return { status: res.status, body: await res.json() };
    };
    return { post, calls, storage, rows };
  }

  it('adds 8 × 12 as an extra (A4) size with Gelato’s own format names; the default ladder is unchanged', () => {
    const f = frameBySize('8x12')!;
    expect(f.trimMm).toEqual({ w: 210, h: 297 });
    expect(frameUid(f, 'mounted')).toBe(M8);
    expect(frameUid(f)).toBe('framed_poster_210x297mm-8x12-inch_natural-wood_wood_w12xt22-mm_plexiglass_a4-8x12-inch_200-gsm-80lb-uncoated_4-0_ver');
    expect(frameUid(frameBySize('18x24')!, 'mounted')).toBe(M18);
    expect(FRAMES.map((x) => x.size)).not.toContain('8x12');
    expect(frameSizeFromText('8 x 12 in')).toBe('8x12');
    expect(frameSizeFromText('8″ × 12″')).toBe('8x12');
    expect(frameSizeFromText('18 x 24 inches')).toBe('18x24');
    expect(frameSizeFromText('28 x 12')).toBeNull();
  });

  it('resolves all four Heaven sizes to their own mounted UID and SKU, with no naming problems', () => {
    const vs = toVariants([HEAVEN], ROWS);
    expect(vs.map((v) => [v.slug, v.sku, v.productUid])).toEqual([
      ['heaven-home-wood-8x12', 'OMC-HEAVEN-WOOD-8X12', M8],
      ['heaven-home-wood-12x18', 'OMC-HEAVEN-WOOD-12X18', frameUid(frameBySize('12x18')!, 'mounted')],
      ['heaven-home-wood-18x24', 'OMC-HEAVEN-WOOD-18X24', M18],
      ['heaven-home-wood-24x36', 'OMC-HEAVEN-WOOD-24X36', frameUid(frameBySize('24x36')!, 'mounted')],
    ]);
    for (const r of ROWS) expect(variantNamingProblems(HEAVEN, r)).toEqual([]);
    expect(variantNamingProblems(HEAVEN, { ...ROWS[0], master_path: 'wall-art/heaven-home/masters/8x12-abcdefabcdef.pdf' })).toEqual([]);
  });

  it('maps Etsy orders by SKU or Size text within Heaven only', () => {
    const vs = toVariants([FD_DESIGN, HEAVEN], [...FD_ROWS, ...ROWS]);
    const t = (sku: string | null, size: string) => parseEtsyWallArt({ transaction_id: 1, sku, quantity: 1, variations: [{ formatted_name: 'Size', formatted_value: size }] }, vs, 'heaven-home-wood');
    expect(t(null, '8&quot; x 12&quot;').variant?.slug).toBe('heaven-home-wood-8x12');
    expect(t('OMC-HEAVEN-WOOD-18X24', '18 x 24 in').variant?.slug).toBe('heaven-home-wood-18x24');
    expect(t(null, '24x36').variant?.slug).toBe('heaven-home-wood-24x36');
    expect(t('OMC-HEAVEN-WOOD-8X12', '18 x 24 in').problems.join()).toMatch(/disagree/);
    expect(t('OMC-FD-WOOD-18X24', '18 x 24 in').variant).toBeNull();
    // No approved file yet: held for review, never drafted from nothing.
    expect(t(null, '8 x 12').problems.join()).toMatch(/no approved production file/);
  });

  it('lets a token import masters for the new, inactive sizes of a legacy design, never for a size on sale or a legacy file', async () => {
    const p8 = `${DIR}/heaven-home-8x12-bleed.pdf`;
    const p18 = `${DIR}/heaven-home-18x24-bleed.pdf`;
    const h = h4({ repo: { [p8]: await whiteMaster(210, 297), [p18]: await whiteMaster(450, 600) } });
    const r = await h.post({ action: 'import-repo-masters', design: 'heaven-home', commit: SHA1, files: [{ product_slug: 'heaven-home-wood-8x12', path: p8 }, { product_slug: 'heaven-home-wood-18x24', path: p18 }] }, true);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(h.calls.uploads[0]).toMatch(/^wall-art\/heaven-home\/masters\/8x12-[0-9a-f]{12}\.pdf$/);
    expect(h.calls.uploads[1]).toMatch(/^wall-art\/heaven-home\/masters\/18x24-[0-9a-f]{12}\.pdf$/);
    expect(h.calls.rpc).not.toContain('shop_wall_art_approve_file');
    // …then builds production files 1:1 from the masters' own bleed: unapproved v1s.
    const b = await h.post({ action: 'prepare-print-files', design: 'heaven-home' }, true);
    expect(b.body.files.map((f: { path: string; mode: string; page_mm: unknown }) => [f.path, f.mode, f.page_mm])).toEqual([
      ['wall-art/heaven-home/production/heaven-home-wood-8x12-v1.pdf', 'bleed', { w: 218, h: 305 }],
      ['wall-art/heaven-home/production/heaven-home-wood-18x24-v1.pdf', 'bleed', { w: 458, h: 608 }],
    ]);
    expect(h.calls.inserts.filter(([t]) => t === 'shop_wall_art_print_files').every(([, x]) => x.approved === undefined)).toBe(true);
    // A preview draft uses the mounted UID of that size.
    const d = await h.post({ action: 'preview-drafts', product_slug: 'heaven-home-wood-8x12', path: 'wall-art/heaven-home/production/heaven-home-wood-8x12-v1.pdf' }, true);
    expect(d.body.reference).toBe('preview-heaven-home-wood-8x12-v1');
    expect(h.calls.drafts[0].items[0].productUid).toBe(M8);

    const onSale = await h4({ active: ['heaven-home-wood-8x12'], repo: { [p8]: await whiteMaster(210, 297) } })
      .post({ action: 'import-repo-masters', design: 'heaven-home', commit: SHA1, files: [{ product_slug: 'heaven-home-wood-8x12', path: p8 }] }, true);
    expect(onSale.status).toBe(403);
    const legacy = await h4().post({ action: 'import-repo-masters', design: 'heaven-home', commit: SHA1, files: [{ product_slug: 'heaven-home-wood-12x18', path: `${DIR}/heaven-home-12x18-bleed.pdf` }] }, true);
    expect(legacy.body.error).toBe('legacy_file_size');
    const misnamed = await h4().post({ action: 'import-repo-masters', design: 'heaven-home', commit: SHA1, files: [{ product_slug: 'heaven-home-wood-8x12', path: p18 }] }, true);
    expect(misnamed.body.error).toBe('file_name_not_this_size');
  });

  it('checks an Etsy listing read-only (token), mapping each Size to its own product', async () => {
    const product = (size: string, sku: string, cents: number) => ({ sku, property_values: [{ property_name: 'Size', values: [size] }], offerings: [{ price: { amount: cents, divisor: 100 }, is_enabled: true }] });
    const inventory = { products: [product('8x12 inches', '', 5999), product('12x18 inches', '', 6499), product('18x24 inches', '', 9499), product('24x36 inches', '', 15999)] };
    const h = h4({ inventory });
    const r = await h.post({ action: 'etsy-listing-check', listing_id: '4630740704', design: 'heaven-home' }, true);
    expect(r.status).toBe(200);
    expect(r.body.registered).toBe(false);
    expect(r.body.products.map((p: { product_slug: string; product_uid: string }) => p.product_slug)).toEqual(['heaven-home-wood-8x12', 'heaven-home-wood-12x18', 'heaven-home-wood-18x24', 'heaven-home-wood-24x36']);
    expect(r.body.products[0].product_uid).toBe(M8);
    expect(h.calls.inserts).toEqual([]);
    expect(h.calls.updates).toEqual([]);
    // Registering stays owner-only.
    expect((await h.post({ action: 'etsy-listing-register', listing_id: '4630740704', design: 'heaven-home' }, true)).status).toBe(403);
  });

  it('migration: constraints accept 8 × 12; both sizes inactive, disabled mappings on the mounted UIDs, no file, nothing approved', () => {
    expect(third).toContain("check (size in ('8x12', '12x16', '12x18', '16x20', '18x24', '24x32', '24x36'))");
    expect(third).toContain("'^OMC-[A-Z0-9]{2,8}-WOOD-[0-9]{1,2}X[0-9]{2}$'");
    expect(third).toContain(`('heaven-home-wood-8x12', '${M8}')`);
    expect(third).toContain(`('heaven-home-wood-18x24', '${M18}')`);
    expect(third).toMatch(/select p\.id, u\.uid, null, 1, false, null/);
    expect(third).toMatch(/n\.price, p\.currency, p\.weeks, p\.images, false, p\.stock/);
    const sql = third.replace(/--.*$/gm, '');
    expect(sql).not.toMatch(/approve|set active|enabled = true/i);
    expect(sql).not.toMatch(/update public\.shop_products/);
    expect(new RegExp("^(preview-[a-z0-9-]+-wood-[0-9]{1,2}x[0-9]{2}(-v[0-9]{1,3})?|etsy-tx-[0-9]{1,20})$").test('preview-heaven-home-wood-8x12-v1')).toBe(true);
  });
});
