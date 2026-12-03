import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  BACKGROUNDS, contrast, DEFAULT_DESIGN, DEFAULT_RULES, DESIGN, DESIGN_VERSION, FONTS, fitDesign, HEADINGS, inkBoxMm, LIMITS, MATERIALS,
  MIN_CONTRAST, normalizePersonalization, sheetGeometry, SIZE_ORDER, SUPPORTED_CHARACTERS, TEMPLATES, TEXT_COLORS, VARIANTS, variantFor, wrap,
  type FontKey, type Personalization,
} from '../supabase/functions/_shared/house-rules/design';
import { fontkitMeasurer, loadFonts, PrintCheckError, renderSignPdf, type PdfLib } from '../supabase/functions/_shared/house-rules/pdf';
import type { Fontkit } from '../supabase/functions/_shared/family-values/pdf';
import { draftPayload, isAvailable, type VariantAvailability } from '../supabase/functions/_shared/family-values/gelato';
import { createHouseRulesAdminHandler, type VariantRow } from '../supabase/functions/_shared/house-rules/admin-handler';
import { createHouseRulesCheckoutHandler } from '../supabase/functions/_shared/house-rules/checkout-handler';
import { depsFromEnv } from '../supabase/functions/_shared/deps';
import { feedRows, HOUSE_RULES_SLUG, type Catalog } from '../api/pinterest-feed';

const fontFile = (k: FontKey) => new Uint8Array(readFileSync(`public${FONTS[k].path}${k}.ttf`));
const fonts = await loadFonts(fontkit as unknown as Fontkit, async (k) => fontFile(k), Object.keys(FONTS) as FontKey[]);
const m = fontkitMeasurer(fonts);
const lib = PDFLib as unknown as PdfLib;
const migration = readFileSync('supabase/migrations/20261220000000_shop_family_house_rules.sql', 'utf8');
const base: Personalization = { ...DEFAULT_DESIGN };
const fifteen = [...DEFAULT_RULES, 'Do your best.', 'Clean up after yourself.', 'Use kind words.', 'Ask for help.', 'Try new things.'];

// ------------------------------------------------------------------------------- Gelato data

describe('Gelato variants (verified 2026-12-01)', () => {
  it('maps eight US-fulfillable 1:3 products, canvas in inches and wood in metric', () => {
    expect(VARIANTS.map((v) => [v.key, v.productUid, v.priceCents])).toEqual([
      ['canvas-slim-8x24', 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', 6900],
      ['canvas-slim-12x36', 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', 10900],
      ['canvas-thick-8x24', 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', 8900],
      ['canvas-thick-12x36', 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', 13900],
      ['wood-10-8x24', 'wood_200x600-mm-8x24-inch_lined-plywood_10-mm_hor-grain_4-0_ver', 11900],
      ['wood-10-12x36', 'wood_300x900-mm-12x36-inch_lined-plywood_10-mm_hor-grain_4-0_ver', 15900],
      ['wood-20-8x24', 'wood_200x600-mm-8x24-inch_lined-plywood_20-mm_hor-grain_4-0_ver', 14900],
      ['wood-20-12x36', 'wood_300x900-mm-12x36-inch_lined-plywood_20-mm_hor-grain_4-0_ver', 19900],
    ]);
    // The inch-named wood twins list the US as not supported; never map them.
    expect(VARIANTS.some((v) => /wood_(8x24|12x36)-inch/.test(v.productUid))).toBe(false);
    // No framed product: Gelato has no US-fulfillable framed canvas or framed poster at 1:3.
    expect(VARIANTS.some((v) => /frame/.test(v.productUid))).toBe(false);
    for (const v of VARIANTS) expect(v.frontMm.h / v.frontMm.w).toBeCloseTo(3, 6);
  });
  it('seeds every mapping disabled and the product inactive with no order cap, and leaves the poster and calendar alone', () => {
    for (const v of VARIANTS) expect(migration).toContain(`'${v.productUid}'`);
    expect(migration).toMatch(/6900, '\[\]', false, 0, 3,/);
    expect(migration).toMatch(/v\.is_default, false, true, v\.sort/); // enabled = false, made_to_order = true
    expect(migration).toMatch(/enabled = false, updated_at = now\(\);/);
    expect(migration).not.toMatch(/set\s+(active|enabled)\s*=\s*true/i);
    expect(migration).not.toContain('family-schedule-calendar-2027');
    expect(migration).not.toMatch(/update public\.shop_(products|product_variants)[^;]*family-values-poster/);
    expect(migration).not.toMatch(/function public\.shop_(create_poster_order|create_order|mark_paid|gelato_claim|gelato_record)\b/);
  });
  it('applies the owner’s canvas prices in a follow-up migration that changes nothing else', () => {
    const prices = readFileSync('supabase/migrations/20261220010000_shop_house_rules_canvas_prices.sql', 'utf8');
    expect(prices).toContain("('canvas-thick-8x24', 8900), ('canvas-thick-12x36', 13900)");
    expect(prices).not.toMatch(/(enabled|active|stock)\s*=/i);
    expect(prices).toContain("p.slug = 'family-house-rules'");
  });
  it('treats Gelato’s non-stockable as available only for made-to-order variants', () => {
    expect(isAvailable({ stock_status: 'non-stockable', us_supported: true }, true)).toBe(true);
    expect(isAvailable({ stock_status: 'non-stockable', us_supported: true })).toBe(false); // the poster's rule is unchanged
    expect(isAvailable({ stock_status: 'non-stockable', us_supported: false }, true)).toBe(false);
    expect(isAvailable({ stock_status: 'unknown', us_supported: true }, true)).toBe(false);
    expect(migration).toMatch(/v\.gelato_stock_status = 'in-stock' or \(v\.made_to_order and v\.gelato_stock_status = 'non-stockable'\)/);
  });
  it('freezes purchased designs and keeps generic checkout away from this product', () => {
    expect(migration).toMatch(/raise exception 'personalization_immutable'/);
    expect(migration).toMatch(/new\.product_slug = 'family-house-rules' and \(new\.variant_id is null or new\.personalization is null\)/);
    expect(migration).toMatch(/p_personalization ->> 'design_version'/);
  });
});

// ------------------------------------------------------------------------------- fonts

describe('fonts', () => {
  it('pins the self-hosted files and their vertical metrics; the poster’s files are reused byte for byte', () => {
    for (const key of Object.keys(FONTS) as FontKey[]) {
      const bytes = fontFile(key);
      expect(createHash('sha256').update(bytes).digest('hex'), key).toBe(FONTS[key].sha256);
      const f = fontkit.create(bytes);
      expect([f.unitsPerEm, f.ascent, f.descent], key).toEqual([FONTS[key].unitsPerEm, FONTS[key].ascent, FONTS[key].descent]);
    }
    expect(FONTS['dancing-script'].path).toBe('/fonts/family-values/');
  });
  it('can print every supported character and its capital in every font (caps templates included)', () => {
    for (const key of Object.keys(FONTS) as FontKey[]) {
      const f = fontkit.create(fontFile(key)) as unknown as { hasGlyphForCodePoint(c: number): boolean };
      const chars = new Set([...SUPPORTED_CHARACTERS, ...SUPPORTED_CHARACTERS.toLocaleUpperCase('en-US')]);
      const missing = [...chars].filter((c) => !f.hasGlyphForCodePoint(c.codePointAt(0)!));
      expect(missing, key).toEqual([]);
    }
  });
  it('ships an OFL license beside every new font', () => {
    for (const lic of ['OFL-barlowcondensed.txt', 'OFL-montserrat.txt']) expect(readFileSync(`public/fonts/house-rules/${lic}`, 'utf8')).toContain('SIL Open Font License');
  });
});

// ------------------------------------------------------------------------------- personalization

describe('personalization', () => {
  it('accepts the defaults and cleans whitespace', () => {
    const r = normalizePersonalization({ ...base, family: '  García  ', rules: base.rules.map((x) => ` ${x}  `) });
    expect(r.ok && r.value.family).toBe('García');
    expect(r.ok && r.value.rules[0]).toBe('Be kind.');
  });
  it('enforces 5–15 rules, lengths, printable characters, headings and readable colors', () => {
    const errs = (p: unknown) => { const r = normalizePersonalization(p); return r.ok ? [] : r.errors; };
    expect(errs({ ...base, rules: base.rules.slice(0, 4) })).toContain('Choose between 5 and 15 rules');
    expect(errs({ ...base, rules: [...fifteen, 'One more.'] })).toContain('Choose between 5 and 15 rules');
    expect(errs({ ...base, rules: [...base.rules.slice(1), 'x'.repeat(LIMITS.rule + 1)] })).toContain(`Rule 10 is longer than ${LIMITS.rule} characters`);
    expect(errs({ ...base, rules: ['Be kind 💛', ...base.rules.slice(1)] })).toContain("Rule 1 has characters the fonts can't print");
    expect(errs({ ...base, rules: ['', ...base.rules.slice(1)] })).toContain('Rule 1 is required');
    expect(errs({ ...base, heading: 'family-name', family: '' })).toContain('Family name is required');
    expect(errs({ ...base, heading: 'custom', customHeading: '' })).toContain('Heading is required');
    expect(errs({ ...base, background: 'charcoal', text: 'black' })).toContain('Text color is too close to the background to read');
    expect(errs({ ...base, material: 'framed-canvas' })).toContain('Unknown material');
    expect(errs({ ...base, size: '12x40' })).toContain('Unknown size');
    expect(errs({ ...base, template: 'etsy-copy' })).toContain('Unknown design');
    expect(errs({ ...base, family: '' })).toEqual([]); // the family line is optional
  });
  it('offers the six heading presets plus a custom heading', () => {
    expect(HEADINGS.map((h) => h.label)).toEqual(['Our House Rules', 'The [Family Name] Family', 'In This Home', 'Our Family Agreements', 'Our Family Values', 'What Matters to Us', 'Write my own']);
  });
  it('offers only color pairs that pass contrast for each template’s defaults', () => {
    for (const t of TEMPLATES) {
      const bg = BACKGROUNDS.find((c) => c.key === t.background)!.hex;
      const fg = TEXT_COLORS.find((c) => c.key === t.text)!.hex;
      expect(contrast(bg, fg), t.id).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
    for (const bg of BACKGROUNDS) expect(TEXT_COLORS.some((c) => contrast(bg.hex, c.hex) >= MIN_CONTRAST), bg.key).toBe(true);
  });
});

// ------------------------------------------------------------------------------- layout

describe('adaptive layout', () => {
  const cases: [string, Partial<Personalization>][] = [
    ['defaults', {}],
    ['minimum 5 short rules', { rules: ['Be kind.', 'Tell the truth.', 'Help.', 'Hug.', 'Play.'] }],
    ['maximum 15 rules', { rules: fifteen }],
    ['15 rules at the length limit', { rules: Array(15).fill('We always speak kindly to each other at home') }],
    ['longest family name heading', { heading: 'family-name', family: 'Montgomery-Fitzgerald' }],
    ['longest family line', { family: 'Wolfeschlegelsteinhaus' }],
    ['long custom heading', { heading: 'custom', customHeading: 'In This Home We Are Family' }],
    ['accents and punctuation', { family: 'García-O’Neil', rules: ['Say “please” & “thank you.”', 'Don’t give up!', 'Ça va? Ask how they’re doing.', 'Share 50/50.', 'Be kind—always.'] }],
    ['no family line', { family: '' }],
  ];
  for (const t of TEMPLATES) {
    for (const [name, over] of cases) {
      it(`${t.id}: ${name} fits, readable, inside the safe area of every variant`, () => {
        const p = { ...base, template: t.id, background: t.background, text: t.text, ...over } as Personalization;
        const fit = fitDesign(p, m);
        expect(fit.issues).toEqual([]);
        expect(fit.ruleSize).toBeGreaterThanOrEqual(fit.minRuleSize);
        expect(fit.layout.runs.every((r) => !r.text.includes('\u0000') && r.text === r.text.trim())).toBe(true);
        // No text run overlaps another.
        const boxes = fit.layout.runs.map((r) => ({ id: r.id, l: r.x, r: r.x + r.width, t: r.baseline - r.size * 0.75, b: r.baseline + r.size * 0.2 }));
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i], boxes[j]];
          expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b, `${a.id} overlaps ${b.id}`).toBe(false);
        }
        for (const v of VARIANTS) {
          const g = sheetGeometry(v);
          const ink = inkBoxMm(fit.layout, g);
          expect(Math.min(ink.left, ink.top, ink.right, ink.bottom), v.key).toBeGreaterThanOrEqual(g.safeMm);
        }
      });
    }
  }
  it('refuses what cannot fit instead of shrinking it below the readable floor', () => {
    const unbreakable = fitDesign({ ...base, rules: ['W'.repeat(44), ...base.rules.slice(1)] }, m);
    expect(unbreakable.ok).toBe(false);
    expect(unbreakable.issues).toContainEqual({ code: 'rule_too_long', index: 0 });
    expect(fitDesign({ ...base, heading: 'custom', customHeading: 'W'.repeat(28) }, m).issues).toContainEqual({ code: 'heading_too_long' });
  });
  it('prefers one line per rule, and balances lines when a rule must wrap', () => {
    const fit = fitDesign(base, m);
    expect(fit.layout.runs.filter((r) => r.id.startsWith('rule-')).every((r) => !/-\d+-\d+$/.test(r.id))).toBe(true);
    const lines = wrap(m, { font: 'montserrat-400', spacing: 0, caps: false, lineHeight: 1.3 }, 'We always speak kindly to each other at home', 12, 150)!;
    expect(lines.length).toBe(2);
    const widths = lines.map((l) => m.width('montserrat-400', l, 12, 0));
    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(40);
  });
  it('gives the browser a stricter fit than the server, so an order the page allows always prints', () => {
    for (const t of TEMPLATES) {
      const p = { ...base, template: t.id, rules: fifteen };
      expect(fitDesign(p, m, 1.04).ruleSize).toBeLessThanOrEqual(fitDesign(p, m).ruleSize);
    }
  });
  it('uses the exact 1:3 design box', () => expect(DESIGN.height / DESIGN.width).toBe(3));
});

// ------------------------------------------------------------------------------- print PDF

const pt = (mm: number) => (mm * 72) / 25.4;
describe('print PDF per Gelato product', () => {
  for (const v of VARIANTS) {
    it(`${v.key}: page = front + ${MATERIALS[v.material].kind === 'canvas' ? 'canvas wrap' : '4 mm bleed'}, one page, deterministic`, async () => {
      const p = { ...base, material: v.material, size: v.size };
      const a = await renderSignPdf(lib, fonts, p);
      expect((await renderSignPdf(lib, fonts, p)).sha256).toBe(a.sha256);
      expect(a.productUid).toBe(v.productUid);
      const extra = MATERIALS[v.material].kind === 'canvas' ? (v.material === 'canvas-slim' ? 49 : 55) : 4;
      expect(a.extraMm).toBe(extra);
      expect(a.pageMm).toEqual({ w: +(v.frontMm.w + 2 * extra).toFixed(3), h: +(v.frontMm.h + 2 * extra).toFixed(3) });
      const doc = await PDFLib.PDFDocument.load(a.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      expect(page.getWidth()).toBeCloseTo(pt(a.pageMm.w), 2);
      expect(page.getHeight()).toBeCloseTo(pt(a.pageMm.h), 2);
      if (MATERIALS[v.material].kind === 'wood') {
        const trim = page.getTrimBox();
        expect([trim.x, trim.y, trim.width, trim.height].map((n) => +n.toFixed(2))).toEqual([pt(4), pt(4), pt(v.frontMm.w), pt(v.frontMm.h)].map((n) => +n.toFixed(2)));
      }
      expect(Math.min(...Object.values(a.inkClearanceMm))).toBeGreaterThanOrEqual(MATERIALS[v.material].safeMm);
    });
  }
  it('fills the whole page (wrap included) with the background and draws text as outlines, no fonts', async () => {
    const { bytes } = await renderSignPdf(lib, fonts, { ...base, family: 'Zebulon', background: 'sage', text: 'olive' });
    const raw = Buffer.from(bytes).toString('latin1');
    const content = [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)]
      .map((x) => { try { return inflateSync(Buffer.from(x[1], 'latin1')).toString('latin1'); } catch { return x[1]; } }).join('\n');
    expect(raw).not.toContain('/FontFile');
    expect(content).not.toContain('Zebulon');
    // First paint: a page-size rectangle in the sage background (D7DDCD).
    const sage = [0xd7, 0xdd, 0xcd].map((c) => +(c / 255).toFixed(4));
    expect(content).toMatch(new RegExp(`${sage[0].toString().slice(0, 5)}\\d* ${sage[1].toString().slice(0, 5)}\\d* ${sage[2].toString().slice(0, 5)}\\d* rg`));
  });
  it('refuses to produce a file for a design that does not fit', async () => {
    await expect(renderSignPdf(lib, fonts, { ...base, rules: ['W'.repeat(44), ...base.rules.slice(1)] })).rejects.toBeInstanceOf(PrintCheckError);
  });
  it('changes with every design choice', async () => {
    const hashes = new Set<string>();
    for (const t of TEMPLATES) hashes.add((await renderSignPdf(lib, fonts, { ...base, template: t.id })).sha256);
    hashes.add((await renderSignPdf(lib, fonts, { ...base, rules: [...base.rules].reverse() })).sha256);
    hashes.add((await renderSignPdf(lib, fonts, { ...base, text: 'navy' })).sha256);
    expect(hashes.size).toBe(TEMPLATES.length + 2);
  });
});

// ------------------------------------------------------------------------------- checkout

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', STRIPE_SECRET_KEY: 'sk_test_x', SHOP_SITE_URL: 'https://organizedmomcollective.com' };
const NS: Omit<VariantAvailability, 'product_uid'> = { stock_status: 'non-stockable', us_supported: true, error: null };
function checkoutSetup(check: Omit<VariantAvailability, 'product_uid'> | 'throw', dbError?: string) {
  const rpcs: { name: string; body: Record<string, unknown> }[] = [];
  const stripe: Record<string, string>[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://db.test/rest/v1/rpc/')) {
      const name = url.split('/').pop()!;
      rpcs.push({ name, body: JSON.parse(String(init?.body ?? '{}')) });
      if (name === 'shop_create_personalized_order') {
        if (dbError) return Response.json({ message: dbError }, { status: 400 });
        return Response.json({
          order_id: '44444444-4444-4444-8444-444444444444', digital: false, subtotal_cents: 10900, checkout_minutes: 30, tax_mode: 'automatic', product_tax_code: 'txcd_99999999',
          items: [{ product_id: 'p', slug: 'family-house-rules', name: 'Personalized Family House Rules (slim canvas, 12 × 36 in)', edition: null, unit_price_cents: 10900, quantity: 1, image: null, kind: 'physical', tax_code: 'txcd_99999999' }],
          shipping_rates: [{ id: 'personalized-included', label: 'US shipping (included)', amount_cents: 0, min_days: null, max_days: null }], tax_rates: [],
        });
      }
      return new Response('null');
    }
    if (url.startsWith('https://api.stripe.com/v1/checkout/sessions')) {
      stripe.push(Object.fromEntries(new URLSearchParams(String(init?.body))));
      return Response.json({ id: 'cs_test_abcdefghijkl', client_secret: 'secret_123', livemode: false });
    }
    throw new Error(`unexpected ${url}`);
  }) as unknown as typeof fetch;
  const handler = createHouseRulesCheckoutHandler({
    ...depsFromEnv((k) => (env as Record<string, string>)[k], f),
    checkVariant: async (uid) => { if (check === 'throw') throw new Error('down'); return { product_uid: uid, ...check }; },
    fontkit: fontkit as unknown as Fontkit, fontBytes: async (k) => fontFile(k),
  });
  const call = (body: unknown) => handler(new Request('https://fn/shop-house-rules-checkout', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'https://organizedmomcollective.com' } }));
  return { call, rpcs, stripe };
}

describe('house rules checkout', () => {
  it('prices from the server variant, snapshots the design with its version, US shipping at $0', async () => {
    const { call, rpcs, stripe } = checkoutSetup(NS);
    const r = await call({ action: 'create', personalization: { ...base, priceCents: 1 } });
    expect(r.status).toBe(200);
    const create = rpcs.find((x) => x.name === 'shop_create_personalized_order')!.body;
    expect(create).toMatchObject({ p_product_slug: 'family-house-rules', p_variant_key: 'canvas-slim-12x36', p_available: true });
    expect(create.p_personalization).toMatchObject({ template: 'farmhouse', rules: base.rules, design_version: DESIGN_VERSION });
    expect(create.p_personalization).not.toHaveProperty('priceCents');
    expect(stripe[0]['line_items[0][price_data][unit_amount]']).toBe('10900');
    expect(stripe[0]['shipping_options[0][shipping_rate_data][fixed_amount][amount]']).toBe('0');
    expect(stripe[0]['metadata[design_version]']).toBe(DESIGN_VERSION);
  });
  it('rejects unknown variants and invalid designs before touching the database', async () => {
    const { call, rpcs } = checkoutSetup(NS);
    expect((await call({ action: 'create', personalization: { ...base, material: 'framed-canvas' } })).status).toBe(422);
    expect((await call({ action: 'create', personalization: { ...base, size: '12x40' } })).status).toBe(422);
    expect((await call({ action: 'create', personalization: { ...base, rules: ['Hi'] } })).status).toBe(422);
    expect(rpcs).toHaveLength(0);
  });
  it('rejects a design that would not print cleanly (server re-fits with the print fonts)', async () => {
    const { call, rpcs } = checkoutSetup(NS);
    const r = await call({ action: 'create', personalization: { ...base, rules: ['W'.repeat(44), ...base.rules.slice(1)] } });
    expect(r.status).toBe(422);
    expect((await r.json()).error).toBe('design_does_not_fit');
    expect(rpcs).toHaveLength(0);
  });
  it('fails closed when Gelato is unreachable or says the US is not supported', async () => {
    for (const check of ['throw', { ...NS, us_supported: false }] as const) {
      const { call, stripe } = checkoutSetup(check);
      expect((await call({ action: 'create', personalization: base })).status).toBe(409);
      expect(stripe).toHaveLength(0);
    }
  });
  it('passes the database refusal through while the product is off', async () => {
    const { call, stripe } = checkoutSetup(NS, 'unavailable:family-house-rules');
    const r = await call({ action: 'create', personalization: base });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('unavailable');
    expect(stripe).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------- owner tools

const ADMIN = { kind: 'admin' as const, userId: '55555555-5555-4555-8555-555555555555' };
const rows: VariantRow[] = VARIANTS.map((v, i) => ({ id: `0000000${i}-0000-4000-8000-000000000000`, product_id: 'p', variant_key: v.key, gelato_product_uid: v.productUid, enabled: false, price_cents: v.priceCents }));
const recipient = { firstName: 'Sam', lastName: 'Owner', addressLine1: '1 Elm St', city: 'Austin', state: 'tx', postCode: '78701', email: 'owner@example.com' };
const ORDER_ID = '77777777-7777-4777-8777-777777777777';
const paidOrder = (over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) => ({
  id: ORDER_ID, payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'mom@example.com',
  shipping_name: 'Jamie Rivera', customer_name: null, phone: null,
  shipping_address: { line1: '9 Oak Ave', city: 'Boise', state: 'ID', postal_code: '83702', country: 'US' },
  shop_order_items: [{ id: '88888888-8888-4888-8888-888888888888', product_slug: 'family-house-rules', quantity: 1, variant_id: rows[1].id,
    personalization: { ...base, design_version: DESIGN_VERSION }, ...item }],
  ...over,
});

function adminSetup(opts: { caller?: typeof ADMIN | { kind: 'token' } | null; order?: Record<string, unknown>; claim?: boolean; check?: Omit<VariantAvailability, 'product_uid'>; etsyTaken?: string[] } = {}) {
  const log = { uploads: [] as string[], inserts: [] as { table: string; row: Record<string, unknown> }[], updates: [] as { table: string; patch: Record<string, unknown> }[], drafts: [] as ReturnType<typeof draftPayload>[], rpcs: [] as { name: string; body: unknown }[] };
  const stored = new Map<string, number>();
  let n = 0;
  let claimed = false;
  const handler = createHouseRulesAdminHandler({
    allowedOrigins: ['https://organizedmomcollective.com'],
    authorize: async () => (opts.caller === undefined ? ADMIN : opts.caller),
    db: {
      rpc: async <T,>(name: string, body: unknown) => {
        log.rpcs.push({ name, body });
        if (name === 'shop_gelato_claim') { const first = !claimed && (opts.claim ?? true); claimed = true; return first as T; }
        return null as T;
      },
      select: async <T,>(table: string, query: string) => (table === 'shop_product_variants' ? rows : table === 'shop_orders' ? (opts.order ? [opts.order] : [])
        : table === 'shop_poster_samples' && (opts.etsyTaken ?? []).some((r) => query.includes(`external_reference=eq.${r}`)) ? [{ id: 'x' }] : []) as T[],
    },
    insert: async (table, row) => { log.inserts.push({ table, row }); },
    update: async (table, _f, patch) => { log.updates.push({ table, patch }); },
    storage: {
      upload: async (path, bytes) => { log.uploads.push(path); stored.set(path, bytes.length); },
      sign: async (path) => `https://db.test/storage/v1/object/sign/gelato-print-files/${path}?token=t`,
      remove: async (path) => { stored.delete(path); },
      probe: async (url) => {
        const path = url.split('/gelato-print-files/')[1]?.split('?')[0] ?? '';
        return url.includes('/object/sign/') && stored.has(path) ? { status: 200, bytes: stored.get(path)! } : { status: 400, bytes: 0 };
      },
      publicUrl: (path) => `https://db.test/storage/v1/object/public/gelato-print-files/${path}`,
    },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, ...(opts.check ?? NS) })),
      draft: async (payload) => { log.drafts.push(payload); return { ok: true, id: `gelato-draft-${log.drafts.length}` }; },
      order: async (id) => ({ id, orderType: 'draft', items: [] }),
      quote: async (uid, a) => ({ address: a.label, product_uid: uid, ok: true, error: null, product_price: 24.39, fulfillment_country: 'US', methods: [{ name: 'UPS Ground Residential', uid: 'ups_ground_residential', price: 15.08, min_days: 9, max_days: 11 }] }),
    },
    pdfLib: lib, fontkit: fontkit as unknown as Fontkit, fontBytes: async (k) => fontFile(k),
    newId: () => `6666666${n++}-6666-4666-8666-666666666666`,
  });
  const call = (body: unknown) => handler(new Request('https://fn/shop-house-rules-admin', { method: 'POST', body: JSON.stringify(body) }));
  return { call, log };
}

describe('fulfillment (Gelato drafts only)', () => {
  it('turns a paid order into ONE draft with the exact stored design, to the customer', async () => {
    const { call, log } = adminSetup({ order: paidOrder() });
    const r = await call({ action: 'order-draft', order_id: ORDER_ID });
    expect(r.status).toBe(200);
    expect(log.drafts).toHaveLength(1);
    const d = log.drafts[0];
    expect(d.orderType).toBe('draft');
    expect(d.orderReferenceId).toBe(ORDER_ID);
    expect(d.items).toEqual([expect.objectContaining({ productUid: VARIANTS[1].productUid, quantity: 1, itemReferenceId: '88888888-8888-4888-8888-888888888888' })]);
    expect(d.shippingAddress).toMatchObject({ firstName: 'Jamie', lastName: 'Rivera', state: 'ID', country: 'US' });
    expect(log.uploads[0]).toMatch(/^personalized\/house-rules\/[0-9a-f-]{36}\.pdf$/);
    const art = log.inserts.find((x) => x.table === 'shop_personalized_artwork')!.row;
    expect(art).toMatchObject({ purpose: 'order', design_version: DESIGN_VERSION, personalization: base });
    expect(log.rpcs.map((x) => x.name)).toEqual(['shop_gelato_claim', 'shop_gelato_record']);
    // Second click: refused by the claim, nothing new sent to Gelato.
    const again = await call({ action: 'order-draft', order_id: ORDER_ID });
    expect(again.status).toBe(409);
    expect(log.drafts).toHaveLength(1);
  });
  it('refuses duplicates, unpaid, digital, mixed and changed-version orders', async () => {
    expect((await adminSetup({ order: paidOrder(), claim: false }).call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(409);
    expect((await adminSetup({ order: paidOrder({ payment_status: 'pending' }) }).call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(409);
    expect((await adminSetup({ order: paidOrder({}, { product_slug: 'family-values-poster' }) }).call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(422);
    const changed = adminSetup({ order: paidOrder({}, { personalization: { ...base, design_version: 'family-house-rules-v0' } }) });
    const r = await changed.call({ action: 'order-draft', order_id: ORDER_ID });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('design_version_changed');
    expect(changed.log.drafts).toHaveLength(0);
    expect((await adminSetup({ order: paidOrder({ shipping_address: { line1: '1 Rue', city: 'Paris', state: 'XX', postal_code: '75001', country: 'FR' } }) }).call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(422);
  });
  it('rejects a variant that disagrees with the design (no silent substitution)', async () => {
    const { call, log } = adminSetup({ order: paidOrder({}, { variant_id: rows[0].id }) });
    expect((await call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(422);
    expect(log.drafts).toHaveLength(0);
  });
  it('creates owner sample drafts and refuses non-US products', async () => {
    const ok = adminSetup();
    const r = await ok.call({ action: 'sample-draft', personalization: { ...base, material: 'canvas-thick', size: '8x24' }, recipient });
    expect(r.status).toBe(200);
    expect((await r.json()).artwork.page_mm).toEqual({ w: 313.2, h: 719.6 });
    expect(ok.log.drafts[0].items[0].productUid).toBe(variantFor('canvas-thick', '8x24').productUid);
    const blocked = adminSetup({ check: { ...NS, us_supported: false } });
    expect((await blocked.call({ action: 'sample-draft', personalization: base, recipient })).status).toBe(409);
    expect(blocked.log.drafts).toHaveLength(0);
  });
  it('answers the admin page’s CORS preflight for the website only, and tags responses', async () => {
    const h = createHouseRulesAdminHandler({ allowedOrigins: ['https://organizedmomcollective.com'], authorize: async () => ADMIN } as never);
    const pre = await h(new Request('https://fn/x', { method: 'OPTIONS', headers: { origin: 'https://organizedmomcollective.com' } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://organizedmomcollective.com');
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
    const evil = await h(new Request('https://fn/x', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }));
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
    const { call } = adminSetup();
    const r = await call({ action: 'nope' });
    expect(r.status).toBe(400);
    expect(r.headers.get('access-control-allow-origin')).toBe(null); // no Origin header sent: no CORS headers
  });
  it('enters an Etsy order manually once, and refuses the same Etsy order number twice', async () => {
    const first = adminSetup();
    const r = await first.call({ action: 'sample-draft', personalization: base, recipient, etsy_order: '3412345678' });
    expect(r.status).toBe(200);
    expect(first.log.drafts[0]).toMatchObject({ orderType: 'draft', orderReferenceId: 'omc-etsy-3412345678', customerReferenceId: 'omc-etsy' });
    expect(first.log.inserts.find((x) => x.table === 'shop_poster_samples')!.row).toMatchObject({ channel: 'etsy', external_reference: '3412345678' });
    const again = adminSetup({ etsyTaken: ['3412345678'] });
    const dup = await again.call({ action: 'sample-draft', personalization: base, recipient, etsy_order: '3412345678' });
    expect(dup.status).toBe(409);
    expect((await dup.json()).error).toBe('duplicate_etsy_order');
    expect(again.log.drafts).toHaveLength(0);
    expect((await adminSetup().call({ action: 'sample-draft', personalization: base, recipient, etsy_order: 'x y' })).status).toBe(422);
    const sql = readFileSync('supabase/migrations/20261220020000_shop_house_rules_manual_orders.sql', 'utf8');
    expect(sql).toMatch(/create unique index if not exists shop_poster_samples_external_reference/);
  });
  it('prepares one unpaid print-preview draft per canvas variant, to a DO NOT SHIP placeholder, once', async () => {
    const first = adminSetup({ caller: { kind: 'token' } });
    const r = await first.call({ action: 'preview-drafts' });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.drafts.map((d: { variant_key: string }) => d.variant_key)).toEqual(['canvas-slim-8x24', 'canvas-thick-8x24', 'canvas-slim-12x36', 'canvas-thick-12x36']);
    expect(first.log.drafts).toHaveLength(4);
    for (const d of first.log.drafts) {
      expect(d.orderType).toBe('draft');
      expect(d.shippingAddress).toMatchObject({ lastName: 'DO NOT SHIP' });
    }
    expect(first.log.drafts.map((d) => d.items[0].productUid)).toEqual(['canvas-slim-8x24', 'canvas-thick-8x24', 'canvas-slim-12x36', 'canvas-thick-12x36'].map((k) => VARIANTS.find((v) => v.key === k)!.productUid));
    expect(body.drafts.find((d: { variant_key: string }) => d.variant_key === 'canvas-thick-12x36').artwork.page_mm).toEqual({ w: 414.8, h: 1024.4 });
    // A second run creates nothing new.
    const again = adminSetup({ caller: { kind: 'token' }, etsyTaken: ['preview-canvas-slim-8x24', 'preview-canvas-thick-8x24', 'preview-canvas-slim-12x36', 'preview-canvas-thick-12x36'] });
    const r2 = await (await again.call({ action: 'preview-drafts' })).json();
    expect(again.log.drafts).toHaveLength(0);
    expect(r2.drafts.every((d: { skipped?: string }) => d.skipped === 'already_created')).toBe(true);
  });
  it('reads back only drafts it created', async () => {
    const { call } = adminSetup({ caller: { kind: 'token' } });
    expect((await call({ action: 'gelato-order', gelato_order_id: 'abc' })).status).toBe(400);
    expect((await call({ action: 'gelato-order', gelato_order_id: '11111111-2222-3333-4444-555555555555' })).status).toBe(404);
  });
  it('quotes residential shipping for the four canvas variants by default, read-only', async () => {
    const { call, log } = adminSetup({ caller: { kind: 'token' } });
    const r = await call({ action: 'quote-shipping' });
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(new Set(body.quotes.map((q: { variant_key: string }) => q.variant_key))).toEqual(new Set(['canvas-slim-8x24', 'canvas-slim-12x36', 'canvas-thick-8x24', 'canvas-thick-12x36']));
    expect(body.quotes).toHaveLength(4 * 6);
    expect(log.drafts).toHaveLength(0);
    expect((await call({ action: 'quote-shipping', variant_keys: ['framed-canvas'] })).status).toBe(400);
    expect((await call({ action: 'quote-shipping', addresses: [{ addressLine1: '1 A St', city: 'X', state: 'ZZZ', postCode: '1' }] })).status).toBe(400);
  });
  it('lets the scheduled token refresh availability and self-test, nothing else', async () => {
    const token = adminSetup({ caller: { kind: 'token' } });
    expect((await token.call({ action: 'refresh-availability' })).status).toBe(200);
    expect((await token.call({ action: 'order-draft', order_id: ORDER_ID })).status).toBe(403);
    const st = await token.call({ action: 'self-test' });
    const body = await st.json();
    expect(body).toMatchObject({ ok: true, fonts_verified: Object.keys(FONTS).length });
    expect(body.renders).toHaveLength(TEMPLATES.length * VARIANTS.length);
    expect(token.log.drafts).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------- feed

describe('Pinterest feed', () => {
  const catalog = (over: Partial<Catalog> = {}, variant: Record<string, unknown> = {}): Catalog => ({
    checkout_mode: 'live', shipping_rates: [],
    products: [{ slug: HOUSE_RULES_SLUG, kind: 'physical', price_cents: 6900, currency: 'usd', available: true } as Catalog['products'][number]],
    houseRules: { product_active: true, variants: SIZE_ORDER.map((s) => ({ key: `canvas-slim-${s}`, material: 'canvas-slim', size: s, price_cents: variantFor('canvas-slim', s).priceCents, enabled: true, available: true, purchasable: true, ...variant })).concat([{ key: 'wood-10-8x24', material: 'wood-10', size: '8x24', price_cents: 11900, enabled: false, available: true, purchasable: false }]) },
    ...over,
  });
  it('exports only enabled variants, in stock only when purchasable and the store is open', () => {
    const rows = feedRows(catalog()).filter((r) => r.item_group_id === HOUSE_RULES_SLUG);
    expect(rows.map((r) => [r.id, r.price, r.availability])).toEqual([
      ['family-house-rules-canvas-slim-8x24', '69.00 USD', 'in stock'],
      ['family-house-rules-canvas-slim-12x36', '109.00 USD', 'in stock'],
    ]);
    expect(rows[0].shipping).toBe('US::US shipping included:0.00 USD');
    expect(feedRows(catalog({ checkout_mode: 'off' })).filter((r) => r.item_group_id === HOUSE_RULES_SLUG).every((r) => r.availability === 'out of stock')).toBe(true);
    expect(feedRows(catalog({}, { purchasable: false })).filter((r) => r.item_group_id === HOUSE_RULES_SLUG).every((r) => r.availability === 'out of stock')).toBe(true);
  });
  it('leaves the product out while inactive (absent from the catalog)', () => {
    expect(feedRows(catalog({ products: [] })).some((r) => r.item_group_id === HOUSE_RULES_SLUG)).toBe(false);
  });
});

// ------------------------------------------------------------------------------- site wiring

describe('site wiring and launch controls', () => {
  const read = (f: string) => readFileSync(f, 'utf8');
  it('keeps the page noindex, out of the sitemap and the shop grid until launched', () => {
    // The owner may switch the product on or off; the wiring must honor either state.
    expect(read('src/data/house-rules.ts')).toMatch(/export const HOUSE_RULES_LAUNCHED = (true|false);/);
    expect(read('src/pages/family-house-rules.astro')).toContain('HOUSE_RULES_LAUNCHED && shopEnabled() && shopConfigured() && Boolean(dbVariant(key)?.purchasable)');
    expect(read('src/pages/family-house-rules.astro')).toContain('indexable={HOUSE_RULES_LAUNCHED}');
    expect(read('src/pages/sitemap.xml.ts')).toContain('...(HOUSE_RULES_LAUNCHED ? [{ path: routes.familyHouseRules }] : [])');
    expect(read('src/pages/shop.astro')).toContain('listed: HOUSE_RULES_LAUNCHED');
  });
  it('never shows temporary mockups in production without the explicit flag, and labels them', () => {
    const page = read('src/pages/family-house-rules.astro');
    expect(page).toContain("const tempAllowed = import.meta.env.DEV || params.get('mockups') === 'temp';");
    expect(read('src/data/house-rules.ts')).toContain('Temporary development mockup: not a product photo');
  });
});

// ------------------------------------------------------------------------------- room mockups

describe('room mockups (owner-approved 2026-12-01)', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  const measured = JSON.parse(read('src/data/house-rules-mockups.json')) as { slots: {
    material: string; size: string; src: string; shade: string; image: { w: number; h: number };
    facePx: { x: number; y: number; w: number; h: number; ratio: number }; boxPx: { x: number; y: number; w: number; h: number };
    sidePx: number; box: Record<string, number>; faceInBox: Record<string, number>;
  }[] };
  it('uses the four approved files exactly as uploaded (never resized or regenerated)', () => {
    const approved: Record<string, string> = {
      'canvas-slim-8x24': '696ed52e3df1a3e65ef84ea36566730f962af9918afd110393730b6754d01f37',
      'canvas-thick-8x24': 'fe738afa6205f0188efd628dffbfdf0b4a6344198fa96ec083aaa4df8f0239c7',
      'canvas-slim-12x36': 'fa6e81f6c9b78f8cecbd6c155d787d32bb87ab3bc9b7975fe4eb259ffd2786de',
      'canvas-thick-12x36': '3a2281fe1b3865af1fb6126df9755611bb30e5a076946eaa85df551be63de3e0',
    };
    for (const [slot, hash] of Object.entries(approved)) {
      expect(createHash('sha256').update(readFileSync(`public/images/shop/house-rules/mockups/house-rules-${slot}.webp`)).digest('hex'), slot).toBe(hash);
    }
  });
  it('has one measured scene per canvas variant, with a near-1:3 face and the colored box around it', () => {
    expect(measured.slots.map((s) => `${s.material}-${s.size}`).sort()).toEqual(['canvas-slim-12x36', 'canvas-slim-8x24', 'canvas-thick-12x36', 'canvas-thick-8x24']);
    for (const s of measured.slots) {
      expect(s.image).toEqual({ w: 1122, h: 1402 });
      expect(s.facePx.h / s.facePx.w).toBeGreaterThan(2.95);
      expect(s.facePx.h / s.facePx.w).toBeLessThan(3.15);
      // the box holds the face plus its rim and wrapped side edge
      expect(s.boxPx.x).toBeLessThanOrEqual(s.facePx.x);
      expect(s.boxPx.x + s.boxPx.w).toBeGreaterThanOrEqual(s.facePx.x + s.facePx.w + s.sidePx);
      // shade map matches the box pixel for pixel
      const png = readFileSync(`public${s.shade}`);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([s.boxPx.w, s.boxPx.h]);
    }
    // thick canvases show more of their wrapped edge than slim ones, in both sizes
    const side = (m: string, z: string) => measured.slots.find((s) => s.material === m && s.size === z)!.sidePx;
    for (const z of ['8x24', '12x36']) expect(side('canvas-thick', z)).toBeGreaterThan(side('canvas-slim', z));
  });
  it('captions the room view as illustrative and draws the design at 1:3 on the face', () => {
    expect(read('src/data/house-rules.ts')).toContain("export const ROOM_CAPTION = 'Illustrative room preview. Not to scale.';");
    const page = read('src/pages/family-house-rules.astro');
    expect(page).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(page).not.toContain('preserveAspectRatio="none"');
    expect(page).toContain("$('#room-canvas').style.background = bg;");
  });
  it('draws the size comparison to scale (inches): 8 × 24, 12 × 36 and a 36 × 80 door, centres at 57 in', () => {
    const page = read('src/pages/family-house-rules.astro');
    expect(page).toContain('<rect x="52" y="11" width="8" height="24"');
    expect(page).toContain('<rect x="80" y="5" width="12" height="36"');
    expect(page).toContain('<rect x="0" y="0" width="36" height="80"');
    // floor at y = 80: centre 57 in above it = y 23 for both
    expect(11 + 24 / 2).toBe(80 - 57);
    expect(5 + 36 / 2).toBe(80 - 57);
  });
  it('points the shop card, structured data, feed and email at existing default-design renders', () => {
    for (const s of measured.slots) expect(() => readFileSync(`public/images/shop/house-rules/mockups/house-rules-${s.material}-${s.size}-default.webp`)).not.toThrow();
    expect(read('src/pages/shop.astro')).toContain('house-rules-canvas-slim-12x36-default.webp');
    expect(read('api/pinterest-feed.ts')).toContain('-default.webp');
    expect(() => readFileSync('public/email/family-house-rules.jpg')).not.toThrow();
  });
});
