import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  COLOR_KEYS, COLORWAYS, DEFAULT_DESIGN, DESIGN_VERSION, landedCents, normalizePersonalization, parseEtsyPersonalization,
  printedDate, PRODUCT_SLUG, SIZES, sizeSpec, validDate, VARIANTS, variantBySku, type Personalization,
} from '../supabase/functions/_shared/together-since/design';
import { HEART, layoutDesign, LINES, placeLine, type Fonts } from '../supabase/functions/_shared/together-since/layout';
import { PrintCheckError, renderPrintPdf } from '../supabase/functions/_shared/together-since/pdf';
import { checkListing, ETSY_LISTING_ID, readTransaction, readVariationLabel, type InventoryProduct, type MatrixEntry } from '../supabase/functions/_shared/together-since/etsy';
import { createTogetherSinceAdminHandler, PREVIEW_DESIGNS, PREVIEW_RECIPIENT, previewReference, type VariantRow } from '../supabase/functions/_shared/together-since/admin-handler';
import { createTogetherSinceCheckoutHandler } from '../supabase/functions/_shared/together-since/checkout-handler';
import { STUDIO_FONTS, loadStudioFonts } from '../supabase/functions/_shared/studio/fonts';
import { palettes } from '../supabase/functions/_shared/family-years/palettes';
import { frameBySize } from '../supabase/functions/_shared/wall-art/catalog';
import { depsFromEnv } from '../supabase/functions/_shared/deps';

let fonts: Fonts;
beforeAll(async () => {
  const set = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync('public' + f)), ['barokah', 'cormorant-garamond']);
  fonts = { script: set.barokah!, serif: set['cormorant-garamond']! };
});
const design = (o: Partial<Personalization> = {}): Personalization => ({ ...DEFAULT_DESIGN, ...o });
const PT = 72 / 25.4;

describe('product definition', () => {
  it('has ten unique SKUs: two landscape sizes × five colorways', () => {
    expect(VARIANTS).toHaveLength(10);
    expect(VARIANTS.map((v) => v.sku).sort()).toEqual([
      'TS-1612-BW', 'TS-1612-IV', 'TS-1612-OL', 'TS-1612-OX', 'TS-1612-RU',
      'TS-2418-BW', 'TS-2418-IV', 'TS-2418-OL', 'TS-2418-OX', 'TS-2418-RU',
    ]);
    expect(variantBySku('ts-2418-ox')).toMatchObject({ size: '24x18', color: 'oxblood' });
    expect(variantBySku('TS-3624-IV')).toBeNull();
  });
  it('keeps the approved five palettes exactly', () => {
    expect(COLOR_KEYS).toEqual(['ivory', 'black-white', 'rust', 'olive', 'oxblood']);
    for (const k of ['ivory', 'rust', 'olive', 'oxblood'] as const) expect({ ...COLORWAYS[k], code: undefined }).toMatchObject(palettes[k]);
    expect(COLORWAYS['black-white']).toMatchObject({ label: 'Black & White', paper: '#ffffff', ink: '#000000' });
    expect(COLOR_KEYS.map((k) => COLORWAYS[k].label)).toEqual(['Ivory & Ink', 'Black & White', 'Rust & Butter', 'Olive & Cream', 'Oxblood & Blush']);
  });
  it('uses the verified landscape twins of the standard frame, exact 4:3 trims, wall-art ladder prices', () => {
    for (const s of SIZES) {
      expect(s.productUid).toMatch(/^framed_poster_\d+x\d+-mm-\d+x\d+-inch_natural-wood_wood_w12xt22-mm_plexiglass_.*_200-gsm-80lb-uncoated_4-0_hor$/);
      expect(s.trimMm.w / s.trimMm.h).toBeCloseTo(4 / 3, 10);
      expect(s.trimMm.w).toBeGreaterThan(s.trimMm.h);
    }
    // Same paper, frame and cost as the portrait standard; price = the live Etsy price (at or below the ladder).
    const portrait = { '16x12': frameBySize('12x16')!, '24x18': frameBySize('18x24')! };
    for (const s of SIZES) {
      const p = portrait[s.key];
      expect(s.productUid.replace(/_hor$/, '_ver')).toContain(`${p.trimMm.w}x${p.trimMm.h}-mm`);
      expect([s.productCents, s.shippingCents]).toEqual([p.productCents, p.shippingCents]);
      expect(s.priceCents).toBe({ '16x12': 6999, '24x18': 10999 }[s.key]);
      expect(s.priceCents).toBeLessThanOrEqual(p.defaultPriceCents);
      const contribution = s.priceCents - landedCents(s) - Math.round(s.priceCents * 0.034) - 30;
      expect(contribution / s.priceCents).toBeGreaterThan(0.15); // the /admin/wall-art floor
    }
  });
});

describe('personalization validation', () => {
  it('accepts the default and defaults an empty heading to Together Since', () => {
    const r = normalizePersonalization({ ...DEFAULT_DESIGN, heading: '  ' });
    expect(r.ok && r.value.heading).toBe('Together Since');
  });
  it('normalizes apostrophes, accents and spaces', () => {
    const r = normalizePersonalization(design({ first: "  D'Angelo ", second: 'Zoë' }));
    expect(r.ok && [r.value.first, r.value.second]).toEqual(['D’Angelo', 'Zoë']);
  });
  it('validates calendar dates, leap years included', () => {
    expect(validDate('2024-02-29')).toBe(true);
    expect(validDate('2000-02-29')).toBe(true);
    for (const d of ['2023-02-29', '1900-02-29', '2014-13-01', '2014-04-31', '2014-6-14', '1899-12-31', '2100-01-01', '']) expect(validDate(d)).toBe(false);
    expect(printedDate('2014-06-14')).toBe('06 . 14 . 2014');
  });
  it('refuses missing, long or invalid names, headings, sizes and colors', () => {
    const errs = (o: Partial<Personalization> | Record<string, unknown>) => { const r = normalizePersonalization({ ...DEFAULT_DESIGN, ...o }); return r.ok ? [] : r.errors.map((e) => `${e.field}_${e.code}`); };
    expect(errs({ first: '' })).toEqual(['first_required']);
    expect(errs({ second: 'x'.repeat(31) })).toEqual(['second_too_long']);
    expect(errs({ first: 'Ann & Bo' })).toEqual(['first_invalid_characters']);
    expect(errs({ first: '3Pac' })).toEqual(['first_invalid_characters']);
    expect(errs({ heading: 'x'.repeat(36) })).toEqual(['heading_too_long']);
    expect(errs({ heading: 'Love <3' })).toEqual(['heading_invalid_characters']);
    expect(errs({ size: '12x16' })).toEqual(['size_invalid']);
    expect(errs({ color: 'navy' })).toEqual(['color_invalid']);
    expect(errs({ date: '2023-02-29' })).toEqual(['date_invalid']);
  });
});

describe('Etsy personalization text', () => {
  const ok = (raw: string) => { const r = parseEtsyPersonalization(raw); expect(r.problems).toEqual([]); return [r.first, r.second, r.date, r.heading]; };
  it('reads the listing example and common variations', () => {
    expect(ok('James & Elizabeth, 06/14/2014, Together Since')).toEqual(['James', 'Elizabeth', '2014-06-14', 'Together Since']);
    expect(ok('James & Elizabeth, 06/14/2014, Together Since.')).toEqual(['James', 'Elizabeth', '2014-06-14', 'Together Since']);
    expect(ok('James and Elizabeth\n6/14/2014')).toEqual(['James', 'Elizabeth', '2014-06-14', '']);
    expect(ok('James, Elizabeth, 06-14-2014')).toEqual(['James', 'Elizabeth', '2014-06-14', '']);
    expect(ok('Mary-Kate + Jean-Luc; 02.29.2020; Forever Yours')).toEqual(['Mary-Kate', 'Jean-Luc', '2020-02-29', 'Forever Yours']);
    expect(ok("D'Angelo & Zoë\nJune 14, 2014\nOur Story Began")).toEqual(['D’Angelo', 'Zoë', '2014-06-14', 'Our Story Began']);
    expect(ok('Names: Ana Lucía & José Ramón, Date: 12/31/1999')).toEqual(['Ana Lucía', 'José Ramón', '1999-12-31', '']);
  });
  it('never guesses: ambiguous or invalid input is held for review', () => {
    const problems = (raw: string) => parseEtsyPersonalization(raw).problems;
    expect(problems('James & Elizabeth, 14/06/2014')).toContain('date_day_first');
    expect(problems('James & Elizabeth, 06/14/14')).toContain('date_two_digit_year');
    expect(problems('James & Elizabeth, 02/29/2023')).toContain('date_invalid');
    expect(problems('James & Elizabeth')).toContain('date_missing');
    expect(problems('James & Elizabeth & Ann, 06/14/2014')).toContain('more_than_two_names');
    expect(problems('James, 06/14/2014')).toContain('names_not_two');
    expect(problems('James & Elizabeth, 06/14/2014, Together Since, Est. 2014')).toContain('ambiguous_heading');
    expect(problems('James & Elizabeth, 06/14/2014, 07/01/2015')).toContain('multiple_dates');
  });
});

describe('artwork layout and print file', () => {
  it('matches the generator’s Chromium measurements (getBBox, 2026-12-06)', () => {
    // [line, text, chromium width, chromium height]
    const chromium: [keyof typeof LINES, string, number, number][] = [
      ['heading', 'TOGETHER SINCE', 629.84375, 68], ['date', '06 . 14 . 2014', 399.890625, 77],
      ['names', 'James & Elizabeth', 4897.9794921875, 1274], ['names', 'Al & Bo', 2934.720458984375, 1274],
      ['heading', 'FOREVER AND ALWAYS YOURS', 1080.90625, 68],
    ];
    for (const [key, text, w, h] of chromium) {
      const l = placeLine(fonts, key, text);
      expect(l.box.h).toBe(h);
      expect(Math.abs(l.box.w - w)).toBeLessThan(1);
    }
    expect(placeLine(fonts, 'names', 'James & Elizabeth').fit).toBeCloseTo(0.25903, 4);
  });
  it('places every line on its approved center and the heart at its approved spot', () => {
    const r = layoutDesign(design(), fonts);
    if (!r.ok) throw new Error('layout');
    const k = 400 / 1600;
    for (const t of r.scene.texts) expect((t.box.l + t.box.r) / 2 / k).toBeGreaterThan(760), expect((t.box.l + t.box.r) / 2 / k).toBeLessThan(840);
    const heart = r.scene.shapes.filter((s) => s.role === 'ornament');
    expect(heart.map((s) => s.kind)).toEqual(['fill', 'stroke']);
    expect(HEART.transform).toEqual([0.108, 0, 0, -0.108, 681.2, 827.488]);
    expect(heart[1].kind === 'stroke' && heart[1].width).toBeCloseTo(13.333333 * 0.108 * k, 6);
  });
  it('fits long names uniformly and refuses names too long to print clearly', () => {
    const long = layoutDesign(design({ first: 'Mary-Elizabeth', second: 'Christopher-James' }), fonts);
    expect(long.ok).toBe(true);
    if (long.ok) expect(long.lines.find((l) => l.key === 'names')!.fit).toBeLessThan(0.15);
    const unequal = layoutDesign(design({ first: 'Bo', second: 'Bartholomew-Alexander' }), fonts);
    expect(unequal.ok).toBe(true);
    const tooLong = layoutDesign(design({ first: 'Maximilian-Alexander', second: 'Anna-Sophia Featherstonehaugh' }), fonts);
    expect(!tooLong.ok && tooLong.issues[0]).toMatchObject({ code: 'text_too_long', field: 'names' });
  });
  it('refuses characters the script cannot draw instead of substituting a font', () => {
    const r = layoutDesign(design({ second: 'Małgorzata Ś' }), fonts);
    expect(!r.ok && r.issues[0]).toMatchObject({ code: 'missing_glyphs', field: 'names', detail: 'Ś' });
  });
  for (const s of SIZES) for (const color of COLOR_KEYS) {
    it(`renders ${s.key} ${color}: landscape page = trim + 4 mm bleed, vector only, colors, clearance`, async () => {
      const p = design({ size: s.key, color, first: 'Mary-Elizabeth', second: 'José', heading: 'Forever Yours' });
      const r = await renderPrintPdf(PDFLib, fonts, p);
      expect(r.productUid).toBe(sizeSpec(s.key).productUid);
      expect(r.pageMm).toEqual({ w: s.trimMm.w + 8, h: s.trimMm.h + 8 });
      expect(r.pageMm.w).toBeGreaterThan(r.pageMm.h);
      expect(Math.min(...Object.values(r.clearanceMm))).toBeGreaterThan(30);
      const doc = await PDFLib.PDFDocument.load(r.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      expect(page.getWidth() / PT).toBeCloseTo(s.trimMm.w + 8, 3);
      expect(page.getHeight() / PT).toBeCloseTo(s.trimMm.h + 8, 3);
      const trim = page.getTrimBox();
      expect([trim.x / PT, trim.y / PT, trim.width / PT, trim.height / PT].map((n) => Math.round(n * 1000) / 1000)).toEqual([4, 4, s.trimMm.w, s.trimMm.h]);
      const res = page.node.Resources()!;
      for (const k of ['Font', 'XObject']) expect((res.lookup(PDFLib.PDFName.of(k)) as PDFLib.PDFDict | undefined)?.keys().length ?? 0).toBe(0);
      expect(new TextDecoder('latin1').decode(r.bytes)).not.toMatch(/\/JavaScript|\/OpenAction|\/Encrypt/);
      const contents = doc.context.lookup(page.node.get(PDFLib.PDFName.of('Contents'))) as PDFLib.PDFArray;
      expect(contents.size()).toBe(1);
      const stream = doc.context.lookup(contents.get(0)) as PDFLib.PDFRawStream;
      const text = inflateSync(Buffer.from(stream.contents)).toString('latin1');
      expect(text).not.toMatch(/\bTf\b|\bDo\b|\bBT\b/);
      const rgb = (hex: string) => [1, 3, 5].map((i) => String(Math.round(parseInt(hex.slice(i, i + 2), 16) / 255 * 1000) / 1000));
      expect(text).toContain(`${rgb(COLORWAYS[color].paper).join(' ')} rg`);
      expect(text).toContain(`${rgb(COLORWAYS[color].ink).join(' ')} RG`);
    });
  }
  it('scales one design uniformly between sizes (same composition, never stretched)', () => {
    const a = layoutDesign(design({ size: '16x12' }), fonts), b = layoutDesign(design({ size: '24x18' }), fonts);
    if (!a.ok || !b.ok) throw new Error('layout');
    a.scene.texts.forEach((t, i) => {
      const u = b.scene.texts[i];
      for (const side of ['l', 't', 'r', 'b'] as const) expect(u.box[side]).toBeCloseTo(t.box[side] * 1.5, 6);
    });
  });
  it('is deterministic', async () => {
    const [x, y] = await Promise.all([renderPrintPdf(PDFLib, fonts, design()), renderPrintPdf(PDFLib, fonts, design())]);
    expect(x.sha256).toBe(y.sha256);
  });
  it('refuses unprintable designs with PrintCheckError', async () => {
    await expect(renderPrintPdf(PDFLib, fonts, design({ first: 'Maximilian-Alexander', second: 'Anna-Sophia Featherstonehaugh' }))).rejects.toBeInstanceOf(PrintCheckError);
  });
  it('pins the fonts the print and the preview share', () => {
    expect(STUDIO_FONTS.barokah.file).toBe('/fonts/barokah/BarokahSignature.ttf');
    expect(STUDIO_FONTS['cormorant-garamond'].file).toBe('/fonts/family-values/cormorant-garamond.ttf');
  });
});

// ------------------------------------------------------------------------------------- Etsy listing
function etsyProducts(opts: { skus?: boolean; drop?: number } = {}): InventoryProduct[] {
  const label = { ivory: 'Ivory & Ink', 'black-white': 'Black & White', rust: 'Rust & Butter', olive: 'Olive & Cream', oxblood: 'Oxblood/Blush' } as const;
  return VARIANTS.filter((_, i) => i !== opts.drop).map((v, i) => ({
    product_id: 1000 + i, sku: opts.skus === false ? '' : v.sku, is_deleted: false,
    property_values: [{ property_id: 513, property_name: 'Size & Color', value_ids: [5000 + i], values: [`${v.size} ${label[v.color]}`] }],
    offerings: [{ offering_id: 2000 + i, is_enabled: true, is_deleted: false, quantity: 999, price: { amount: v.size === '16x12' ? 8999 : 13499, divisor: 100, currency_code: 'USD' } }],
  }));
}
const question = [{ question_id: 1, question_text: 'Personalization', question_type: 'text_input', required: true, max_allowed_characters: 256 }];

describe('Etsy listing and variant resolution', () => {
  it('reads every Size & Color label to one size and colorway', () => {
    expect(readVariationLabel('16x12 Ivory & Ink')).toEqual({ size: '16x12', color: 'ivory' });
    expect(readVariationLabel('24x18 Oxblood/Blush')).toEqual({ size: '24x18', color: 'oxblood' });
    expect(readVariationLabel('24 × 18 in Black &amp; White')).toEqual({ size: '24x18', color: 'black-white' });
    expect(readVariationLabel('12x16 Ivory & Ink')).toBeNull();
    expect(readVariationLabel('16x12 Ivory Olive')).toBeNull();
  });
  it('verifies all ten variants and records their Etsy IDs and SKUs', () => {
    const c = checkListing({}, question, etsyProducts());
    expect(c.ok).toBe(true);
    expect(c.matrix).toHaveLength(10);
    expect(c.warnings).toEqual([]);
    for (const m of c.matrix) expect(m.sku).toBe(m.expectedSku);
  });
  it('maps the live SKU when it differs, warns when it is missing, refuses an incomplete matrix', () => {
    expect(checkListing({}, question, etsyProducts({ skus: false })).warnings).toHaveLength(10);
    const missing = checkListing({}, question, etsyProducts({ drop: 3 }));
    expect(missing.ok).toBe(false);
    expect(checkListing({}, [], etsyProducts()).ok).toBe(false);
    expect(checkListing({ is_personalizable: true, personalization_is_required: true }, [], etsyProducts()).ok).toBe(true);
  });
  const matrix = (): MatrixEntry[] => checkListing({}, question, etsyProducts()).matrix;
  const tx = (i: number, text: string, o: Record<string, unknown> = {}) => ({
    transaction_id: 77, listing_id: ETSY_LISTING_ID, product_id: 1000 + i, sku: VARIANTS[i].sku, quantity: 1,
    variations: [
      { property_id: 513, value_id: 5000 + i, formatted_name: 'Size & Color', formatted_value: etsyProducts()[i].property_values![0].values![0] },
      { property_id: 54, value_id: null, formatted_name: 'Personalization', formatted_value: text },
    ], ...o,
  });
  for (const [i, v] of VARIANTS.entries()) {
    it(`resolves ${v.sku} from a receipt line`, () => {
      const r = readTransaction(tx(i, 'James &amp; Elizabeth, 06/14/2014, Together Since'), matrix());
      expect(r.problems).toEqual([]);
      expect(r.personalization).toEqual({ size: v.size, color: v.color, first: 'James', second: 'Elizabeth', date: '2014-06-14', heading: 'Together Since' });
    });
  }
  it('holds conflicting or missing variant data for review', () => {
    expect(readTransaction(tx(0, 'A & B, 01/01/2000', { sku: 'TS-2418-OX' }), matrix()).problems).toContain('sku_mismatch');
    expect(readTransaction(tx(0, 'A & B, 01/01/2000', { product_id: 999 }), matrix()).problems).toContain('etsy_product_mismatch');
    const wrongValue = tx(0, 'A & B, 01/01/2000');
    wrongValue.variations[0].value_id = 5009;
    expect(readTransaction(wrongValue, matrix()).problems).toContain('unmapped_variation');
    expect(readTransaction(tx(0, ''), matrix()).problems).toContain('personalization_missing');
    expect(readTransaction(tx(0, 'James & Elizabeth, 14/06/2014'), matrix()).personalization).toBeNull();
  });
});

// ------------------------------------------------------------------------------------- admin
function fakeAdmin(opts: { claim?: boolean; etsyClaim?: boolean } = {}) {
  const rows: VariantRow[] = SIZES.map((s, i) => ({ id: `v${i}`, product_id: 'p1', variant_key: s.variantKey, gelato_product_uid: s.productUid, enabled: false, price_cents: s.priceCents }));
  const drafts: any[] = [], samples: any[] = [], artwork: any[] = [], updates: any[] = [];
  let ids = 0, claimed = false;
  const etsyOrder: any = {
    transaction_id: '77', receipt_id: '55', quantity: 1, revision: 'r1', status: 'review', payment_status: 'paid', problems: [],
    variant: { size: '24x18', color: 'olive' }, personalization: design({ size: '24x18', color: 'olive' }),
  };
  const order = {
    id: '11111111-1111-4111-8111-111111111111', payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'a@b.co',
    shipping_name: 'Ann Smith', customer_name: null, phone: null, shipping_address: { line1: '1 Elm St', city: 'Plano', state: 'TX', postal_code: '75093', country: 'US' },
    shop_order_items: [{ id: 'i1', product_slug: PRODUCT_SLUG, quantity: 1, variant_id: 'v1', personalization: { ...design({ size: '24x18' }), design_version: DESIGN_VERSION } }],
  };
  const handler = createTogetherSinceAdminHandler({
    authorize: async (req) => (req.headers.get('x-token') ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
    db: {
      select: async (table: string, q: string) => {
        if (table === 'shop_product_variants') return rows;
        if (table === 'shop_orders') return [order];
        if (table === 'shop_etsy_together_since_orders') return [etsyOrder];
        if (table === 'shop_poster_samples') return samples.filter((s) => q.includes(`external_reference=eq.${s.external_reference}`));
        return [];
      },
      rpc: async (name: string) => {
        if (name === 'shop_gelato_claim') { if (claimed || opts.claim === false) return false; claimed = true; return true; }
        if (name === 'shop_etsy_together_since_claim') { if (etsyOrder.status !== 'review' || opts.etsyClaim === false) return false; etsyOrder.status = 'submitting'; return true; }
        return null;
      },
    } as any,
    etsy: {
      get: async (path: string) => path.includes('receipts')
        ? { receipt_id: 55, is_paid: true, status: 'paid', name: 'Ann Smith', first_line: '1 Elm St', city: 'Plano', state: 'TX', zip: '75093', country_iso: 'US', transactions: [{ transaction_id: 77, listing_id: ETSY_LISTING_ID, quantity: 1 }] }
        : {},
      shopId: async () => '1', receipts: async () => [], tokenScopes: async () => [],
    } as any,
    insert: async (table, row) => { if (table === 'shop_poster_samples') samples.push(row); if (table === 'shop_personalized_artwork') artwork.push(row); },
    update: async (table, filter, patch) => { updates.push({ table, filter, patch }); const s = samples.find((x) => filter === `id=eq.${x.id}`); if (s) Object.assign(s, patch); },
    storage: { upload: async () => {}, sign: async (p) => `https://signed/${p}`, remove: async () => {}, probe: async () => ({ status: 200, bytes: 1 }), publicUrl: (p) => p },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })),
      draft: async (payload) => { drafts.push(payload); return { ok: true, id: `g${drafts.length}` }; },
      order: async (id) => ({ id, orderType: 'draft', fulfillmentStatus: 'draft' }),
      deleteDraft: async () => ({ ok: true, status: 200 }),
    },
    pdfLib: PDFLib,
    fonts: async () => fonts,
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  });
  const call = (body: unknown, token = false) => handler(new Request('https://x/f', { method: 'POST', headers: token ? { 'x-token': '1' } : {}, body: JSON.stringify(body) }));
  return { call, drafts, samples, artwork, updates, etsyOrder };
}

describe('admin: Gelato drafts, approval and duplicate protection', () => {
  it('creates exactly one unpaid DRAFT per website order, with the landscape UID and private artwork', async () => {
    const f = fakeAdmin();
    const res = await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' });
    expect(res.status).toBe(200);
    expect(f.drafts).toHaveLength(1);
    const d = f.drafts[0];
    expect(d.orderType).toBe('draft');
    expect(d.items[0].productUid).toBe(sizeSpec('24x18').productUid);
    expect(d.items[0].files[0].url).toMatch(/^https:\/\/signed\/personalized\/together-since\/[0-9a-f-]{36}\.pdf$/);
    expect(d.shippingAddress).toMatchObject({ firstName: 'Ann', lastName: 'Smith', state: 'TX', country: 'US' });
    expect(f.artwork[0]).toMatchObject({ purpose: 'order', design_version: DESIGN_VERSION, page_mm: { w: 608, h: 458 } });
    const again = await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' });
    expect(again.status).toBe(409);
    expect(f.drafts).toHaveLength(1);
  });
  it('approves an Etsy line once, after re-checking the receipt, as a draft', async () => {
    const f = fakeAdmin();
    const res = await f.call({ action: 'etsy-approve', transaction_id: '77', revision: 'r1' });
    expect(res.status).toBe(200);
    expect(f.drafts[0]).toMatchObject({ orderType: 'draft', orderReferenceId: 'omc-etsy-together-since-77' });
    expect(f.drafts[0].items[0].productUid).toBe(sizeSpec('24x18').productUid);
    expect((await f.call({ action: 'etsy-approve', transaction_id: '77', revision: 'r1' })).status).toBe(409);
    expect(f.drafts).toHaveLength(1);
  });
  it('refuses to approve an Etsy line with open problems', async () => {
    const f = fakeAdmin();
    f.etsyOrder.problems = ['date_day_first'];
    expect((await f.call({ action: 'etsy-approve', transaction_id: '77', revision: 'r1' })).status).toBe(422);
    expect(f.drafts).toHaveLength(0);
  });
  it('lookup tokens cannot approve or draft customer orders', async () => {
    const f = fakeAdmin();
    expect((await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' }, true)).status).toBe(403);
    expect((await f.call({ action: 'etsy-approve', transaction_id: '77', revision: 'r1' }, true)).status).toBe(403);
    expect(f.drafts).toHaveLength(0);
  });
  it('preview drafts: one per size × colorway, each once, to the DO NOT SHIP placeholder', async () => {
    expect(new Set(PREVIEW_DESIGNS.map((d) => `${d.size}/${d.color}`)).size).toBe(10);
    const f = fakeAdmin();
    for (let i = 0; i < 4; i++) await f.call({ action: 'preview-drafts', limit: 3 }, true);
    expect(f.drafts).toHaveLength(10);
    expect(f.drafts.every((d) => d.orderType === 'draft' && d.shippingAddress.lastName === PREVIEW_RECIPIENT.lastName)).toBe(true);
    expect(new Set(f.samples.map((s) => s.external_reference))).toEqual(new Set(PREVIEW_DESIGNS.map(previewReference)));
    // The database column only takes ^[A-Za-z0-9-]{1,40}$.
    for (const d of PREVIEW_DESIGNS) expect(previewReference(d)).toMatch(/^ts-preview-[A-Za-z0-9-]{1,29}$/);
    await f.call({ action: 'preview-drafts', limit: 10 }, true);
    expect(f.drafts).toHaveLength(10);
  }, 60000);
});

describe('checkout', () => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_x', SITE_URL: 'https://www.organizedmomcollective.com',
    SHOP_ALLOWED_ORIGINS: 'https://www.organizedmomcollective.com',
  };
  function handler(opts: { stock?: string } = {}) {
    const base = depsFromEnv((k) => env[k]);
    const calls: { name: string; args: any }[] = [];
    const h = createTogetherSinceCheckoutHandler({
      ...base,
      db: { ...base.db, rpc: async (name: string, args: any) => { calls.push({ name, args }); if (name === 'shop_create_personalized_order') throw new Error('checkout_closed'); return null; } } as any,
      checkVariant: async (uid) => ({ product_uid: uid, stock_status: opts.stock ?? 'in-stock', us_supported: true, error: null }),
      fonts: async () => fonts,
    });
    const call = (personalization: unknown) => h(new Request('https://x/f', { method: 'POST', headers: { origin: 'https://www.organizedmomcollective.com' }, body: JSON.stringify({ action: 'create', personalization }) }));
    return { call, calls };
  }
  it('validates server-side and refuses invalid dates before reserving anything', async () => {
    const h = handler();
    const res = await h.call(design({ date: '2023-02-29' }));
    expect(res.status).toBe(422);
    expect(h.calls.find((c) => c.name === 'shop_create_personalized_order')).toBeUndefined();
  });
  it('refuses lettering too long to print', async () => {
    const h = handler();
    const res = await h.call(design({ first: 'Maximilian-Alexander', second: 'Anna-Sophia Featherstonehaugh' }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe('design_does_not_fit');
  });
  it('refuses an out-of-stock frame (fail closed)', async () => {
    const h = handler({ stock: 'out-of-stock' });
    expect((await h.call(design())).status).toBe(409);
    expect(h.calls.find((c) => c.name === 'shop_create_personalized_order')).toBeUndefined();
  });
  it('sends the variant from the size, never a browser price, with the design version and default heading', async () => {
    const h = handler();
    await h.call({ ...design({ size: '24x18', heading: '' }), price_cents: 1 });
    const c = h.calls.find((x) => x.name === 'shop_create_personalized_order');
    expect(c?.args).toMatchObject({ p_product_slug: 'together-since', p_variant_key: 'wood-24x18' });
    expect(c?.args.p_personalization).toMatchObject({ design_version: DESIGN_VERSION, heading: 'Together Since', color: 'ivory' });
    expect(c?.args.p_personalization.price_cents).toBeUndefined();
  });
});
