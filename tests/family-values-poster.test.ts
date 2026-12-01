import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  BLEED_MM, DEFAULT_VALUES, DESIGN, FONTS, inkExtentMm, layoutDesign, LIMITS, normalizePersonalization, PAIRINGS,
  SAFE_MARGIN_MM, SIZES, VARIANTS, type FontKey, type Personalization, type SizeKey,
} from '../supabase/functions/_shared/family-values/design';
import { fontkitMeasurer, loadFonts, renderPosterPdf, type Fontkit, type PdfLib } from '../supabase/functions/_shared/family-values/pdf';
import { checkAvailability, draftPayload, isAvailable, parseRecipient, supportsUS, type VariantAvailability } from '../supabase/functions/_shared/family-values/gelato';
import { createPosterAdminHandler, signedStorageUrl, type VariantRow } from '../supabase/functions/_shared/family-values/admin-handler';
import { createPosterCheckoutHandler } from '../supabase/functions/_shared/family-values/checkout-handler';
import { depsFromEnv } from '../supabase/functions/_shared/deps';

const fontFile = (k: FontKey) => new Uint8Array(readFileSync(`public/fonts/family-values/${k}.ttf`));
const fonts = await loadFonts(fontkit as unknown as Fontkit, async (k) => fontFile(k));
const lib = PDFLib as unknown as PdfLib;

const base: Personalization = {
  family: 'Anderson', values: DEFAULT_VALUES.map((v) => v[0]), descriptions: DEFAULT_VALUES.map((v) => v[1]),
  established: '', pairing: 'heirloom', size: '18x24', hanger: 'natural-wood',
};
const longest: Personalization = {
  ...base,
  family: 'W'.repeat(LIMITS.family),
  values: Array(6).fill('W'.repeat(LIMITS.value)),
  descriptions: Array(6).fill('W'.repeat(LIMITS.description)),
  established: '2026',
};
const migration = (name: string) => readFileSync(`supabase/migrations/${name}`, 'utf8');

describe('Gelato variants', () => {
  it('maps the six verified US product UIDs (Classic Matte 170 gsm, portrait, metric paper) at $44.99 / $54.99', () => {
    expect(VARIANTS.map((v) => [v.key, v.productUid, v.priceCents])).toEqual([
      ['12x16-natural-wood', 'wall_hanging_poster_310-mm_natural-wood_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['12x16-black', 'wall_hanging_poster_310-mm_black_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['12x16-white', 'wall_hanging_poster_310-mm_white_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['18x24-natural-wood', 'wall_hanging_poster_450-mm_natural-wood_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 5499],
      ['18x24-black', 'wall_hanging_poster_450-mm_black_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 5499],
      ['18x24-white', 'wall_hanging_poster_450-mm_white_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 5499],
    ]);
  });
  it('seeds disabled mappings and keeps the product off and away from the calendar', () => {
    const seed = migration('20261217000000_shop_family_values_poster.sql');
    for (const v of VARIANTS) expect(seed).toContain(`'${v.key}'`), expect(seed).toContain(`'${v.productUid}'`);
    expect(seed).toMatch(/4499, '\[\]', false, 0,/); // product inactive, no stock
    const checkout = migration('20261218000000_shop_family_values_poster_checkout.sql');
    expect(checkout).toContain("set price_cents = 5499");
    for (const sql of [seed, checkout]) {
      expect(sql).not.toMatch(/enabled\s*=\s*true/);
      expect(sql).not.toMatch(/set\s+active\s*=\s*true/i);
      expect(sql).not.toContain('family-schedule-calendar-2027');
      expect(sql).not.toMatch(/create or replace function public\.shop_(create_order|mark_paid|release_hold|restock_order|gelato_claim|gelato_record)\b/);
    }
  });
});

describe('launch (owner decision 2026-11-30)', () => {
  const sql = migration('20261219000000_shop_family_values_poster_launch.sql');
  it('opens the poster with a cap of 10, keeps stock-gating, and leaves the calendar alone', () => {
    expect(sql).toMatch(/set active = true, stock = 10/);
    expect(sql).toMatch(/where slug = 'family-values-poster' and not active/);
    expect(sql).toMatch(/set enabled = true/);
    expect(sql).not.toContain('family-schedule-calendar-2027');
    expect(sql).not.toMatch(/shop_settings|checkout_mode|shop_gelato_products/);
  });
  it('refuses poster lines without a variant and design, so the generic checkout cannot sell it', () => {
    expect(sql).toMatch(/product_slug = 'family-values-poster' and \(new\.variant_id is null or new\.personalization is null\)/);
    expect(sql).toMatch(/raise exception 'unavailable:family-values-poster'/);
  });
});

describe('fonts', () => {
  it('pins the self-hosted files and their vertical metrics', () => {
    for (const key of Object.keys(FONTS) as FontKey[]) {
      const bytes = fontFile(key);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(FONTS[key].sha256);
      const f = fontkit.create(bytes);
      expect([f.unitsPerEm, f.ascent, f.descent]).toEqual([FONTS[key].unitsPerEm, FONTS[key].ascent, FONTS[key].descent]);
    }
  });
  it('refuses a font file that does not match its checksum', async () => {
    await expect(loadFonts(fontkit as unknown as Fontkit, async () => fontFile('lora'), ['allura'])).rejects.toThrow('font_checksum_mismatch_allura');
  });
});

describe('personalization', () => {
  it('accepts the default design and cleans whitespace', () => {
    const r = normalizePersonalization({ ...base, family: '  The   Garcías ' });
    expect(r.ok && r.value.family).toBe('The Garcías');
  });
  it('rejects what cannot be printed', () => {
    const bad = normalizePersonalization({ ...base, family: 'Smith 🏡', values: base.values.slice(0, 5), established: '20', pairing: 'x', size: '16x20', hanger: 'gold' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toEqual(expect.arrayContaining([
      "Family name has characters the fonts can't print", 'Value must have 6 entries', 'Year established must be a four-digit year',
      'Unknown font pairing', 'Unknown size', 'Unknown hanger color',
    ]));
    expect(normalizePersonalization({ ...base, family: 'x'.repeat(LIMITS.family + 1) }).ok).toBe(false);
    expect(normalizePersonalization({ ...base, descriptions: ['', ...base.descriptions.slice(1)] }).ok).toBe(false);
  });
});

describe('layout', () => {
  const m = fontkitMeasurer(fonts);
  it('uses the approved 480 × 640 (3:4) preview box, the same ratio as both sizes', () => {
    expect(DESIGN.width / DESIGN.height).toBe(0.75);
    for (const s of Object.values(SIZES)) expect(s.trimMm.w / s.trimMm.h).toBe(0.75);
  });
  for (const pairing of PAIRINGS) {
    it(`keeps the longest ${pairing.name} text inside the design and clear of the hanger`, () => {
      const layout = layoutDesign({ ...longest, pairing: pairing.id }, m);
      for (const r of layout.runs) {
        expect(r.x).toBeGreaterThanOrEqual(240 - 388 / 2 - 0.01);
        expect(r.x + r.width).toBeLessThanOrEqual(240 + 388 / 2 + 0.01);
      }
      const titles = layout.runs.filter((r) => r.id.startsWith('value-'));
      expect(new Set(titles.map((t) => t.size)).size).toBe(1);
      for (const size of Object.keys(SIZES) as SizeKey[]) {
        const ink = inkExtentMm(layout, size);
        expect(ink.top).toBeGreaterThanOrEqual(SAFE_MARGIN_MM);
        expect(ink.trimHeight - ink.bottom).toBeGreaterThanOrEqual(SAFE_MARGIN_MM);
      }
    });
  }
  it('keeps the preview geometry: default sizes and rows', () => {
    const layout = layoutDesign(base, m);
    const run = (id: string) => layout.runs.find((r) => r.id === id)!;
    // 80 units, capped by the 80-unit em-box height rule (Great Vibes em = 1.252).
    expect(run('family').size).toBeCloseTo(80 / 1.252, 6);
    expect(run('heading').size).toBe(14);
    expect(run('closing').text).toBe('THIS IS WHO WE ARE');
    expect(run('closing').baseline).toBe(DESIGN.height - 47);
    expect(layoutDesign({ ...base, established: '2020' }, m).runs.at(-1)!.text).toBe('ESTABLISHED 2020');
  });
});

describe('print PDF (Gelato specs)', () => {
  it('is one page at trim + 4 mm bleed with a TrimBox, and deterministic', async () => {
    expect(BLEED_MM).toBe(4);
    for (const size of ['12x16', '18x24'] as const) {
      const a = await renderPosterPdf(lib, fonts, { ...base, size });
      const b = await renderPosterPdf(lib, fonts, { ...base, size });
      expect(a.sha256).toBe(b.sha256);
      const doc = await PDFLib.PDFDocument.load(a.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      const pt = (mm: number) => (mm * 72) / 25.4;
      expect(page.getWidth()).toBeCloseTo(pt(SIZES[size].trimMm.w + 8), 2);
      expect(page.getHeight()).toBeCloseTo(pt(SIZES[size].trimMm.h + 8), 2);
      const trim = page.getTrimBox();
      expect([trim.x, trim.width, trim.height].map((n) => +n.toFixed(2))).toEqual([+pt(4).toFixed(2), +pt(SIZES[size].trimMm.w).toFixed(2), +pt(SIZES[size].trimMm.h).toFixed(2)]);
    }
    expect((await renderPosterPdf(lib, fonts, { ...base, size: '12x16' })).pageMm).toEqual({ w: 308, h: 408 });
  });
  it('draws text as black-ink outlines (no embedded fonts, no RGB, words not in the file)', async () => {
    const { bytes } = await renderPosterPdf(lib, fonts, { ...base, family: 'Zebulon' });
    const raw = Buffer.from(bytes).toString('latin1');
    // Page content is Flate-compressed: inflate every stream to read the drawing operators.
    const content = [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)]
      .map((m) => { try { return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { return m[1]; } }).join('\n');
    for (const text of [raw, content]) {
      expect(text).not.toContain('/FontFile');
      expect(text).not.toContain('Zebulon');
    }
    expect(content).toMatch(/0 0 0 0\.72 k/);
    expect(content).not.toMatch(/ (rg|RG)\b/);
  });
  it('changes with every design choice', async () => {
    const hashes = new Set<string>();
    for (const pairing of PAIRINGS) hashes.add((await renderPosterPdf(lib, fonts, { ...base, pairing: pairing.id })).sha256);
    hashes.add((await renderPosterPdf(lib, fonts, { ...base, established: '2019' })).sha256);
    expect(hashes.size).toBe(PAIRINGS.length + 1);
  });
});

// ------------------------------------------------------------------------- availability

const IN: Omit<VariantAvailability, 'product_uid'> = { stock_status: 'in-stock', us_supported: true, error: null };
const OUT: Omit<VariantAvailability, 'product_uid'> = { stock_status: 'out-of-stock', us_supported: true, error: null };

describe('Gelato availability', () => {
  it('needs US stock AND US support; nothing else counts', () => {
    expect(isAvailable(IN)).toBe(true);
    expect(isAvailable(OUT)).toBe(false);
    expect(isAvailable({ stock_status: 'in-stock', us_supported: false })).toBe(false);
    expect(isAvailable({ stock_status: 'unknown', us_supported: true })).toBe(false);
    expect(supportsUS({ supportedCountries: ['CA', 'US'], notSupportedCountries: [] })).toBe(true);
    expect(supportsUS({ supportedCountries: [], notSupportedCountries: ['US'] })).toBe(false);
  });
  it('reads the US-CA stock region and the product record, never a shipping quote', async () => {
    const calls: string[] = [];
    const uid = VARIANTS[0].productUid;
    const f = (async (url: string) => {
      calls.push(url);
      if (url.endsWith('/stock/region-availability')) {
        return Response.json({ productsAvailability: [{ productUid: uid, availability: [{ stockRegionUid: 'EU', status: 'in-stock' }, { stockRegionUid: 'US-CA', status: 'out-of-stock' }] }] });
      }
      return Response.json({ supportedCountries: ['US'], notSupportedCountries: [] });
    }) as unknown as typeof fetch;
    const [r] = await checkAvailability(f, 'key', [uid]);
    expect(r).toMatchObject({ stock_status: 'out-of-stock', us_supported: true });
    expect(isAvailable(r)).toBe(false);
    expect(calls.some((c) => c.includes('quote'))).toBe(false);
  });
  it('fails closed when Gelato is unreachable', async () => {
    const f = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
    const [r] = await checkAvailability(f, 'key', [VARIANTS[0].productUid]);
    expect(r.stock_status).toBe('unknown');
    expect(isAvailable(r)).toBe(false);
  });
  it('schedules a refresh every 3 hours and treats checks older than 6 hours as unavailable', () => {
    const sql = migration('20261218000000_shop_family_values_poster_checkout.sql');
    expect(sql).toContain("cron.schedule('omc-poster-availability', '17 */3 * * *'");
    expect(sql).toMatch(/gelato_stock_status = 'in-stock' and v\.gelato_us_supported\s+and v\.availability_checked_at > now\(\) - interval '6 hours'/);
  });
});

// ------------------------------------------------------------------------- checkout

const env = {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', STRIPE_SECRET_KEY: 'sk_test_x',
  SHOP_SITE_URL: 'https://organizedmomcollective.com',
};
function checkoutSetup(check: Omit<VariantAvailability, 'product_uid'> | 'throw', dbError?: string) {
  const rpcs: { name: string; body: Record<string, unknown> }[] = [];
  const stripe: Record<string, string>[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://db.test/rest/v1/rpc/')) {
      const name = url.split('/').pop()!;
      rpcs.push({ name, body: JSON.parse(String(init?.body ?? '{}')) });
      if (name === 'shop_create_poster_order') {
        if (dbError) return Response.json({ message: dbError }, { status: 400 });
        return Response.json({
          order_id: '44444444-4444-4444-8444-444444444444', digital: false, subtotal_cents: 5499, checkout_minutes: 30,
          tax_mode: 'automatic', product_tax_code: 'txcd_99999999',
          items: [{ product_id: 'p', slug: 'family-values-poster', name: 'Personalized Family Values Poster (18 × 24 in, natural wood hanger)', edition: null, unit_price_cents: 5499, quantity: 1, image: null, kind: 'physical', tax_code: 'txcd_99999999' }],
          shipping_rates: [{ id: 'poster-included', label: 'US shipping (included)', amount_cents: 0, min_days: null, max_days: null }],
          tax_rates: [],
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
  const handler = createPosterCheckoutHandler({
    ...depsFromEnv((k) => (env as Record<string, string>)[k], f),
    checkVariant: async (uid) => { if (check === 'throw') throw new Error('down'); return { product_uid: uid, ...check }; },
  });
  const call = (body: unknown) => handler(new Request('https://fn/shop-poster-checkout', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'https://organizedmomcollective.com' } }));
  return { call, rpcs, stripe };
}

describe('poster checkout', () => {
  it('opens Stripe for the variant price with US shipping included at $0', async () => {
    const { call, rpcs, stripe } = checkoutSetup(IN);
    const r = await call({ action: 'create', personalization: base });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ client_secret: 'secret_123', session_id: 'cs_test_abcdefghijkl' });
    const create = rpcs.find((x) => x.name === 'shop_create_poster_order')!.body;
    expect(create).toMatchObject({ p_variant_key: '18x24-natural-wood', p_available: true, p_livemode: false });
    expect(create.p_personalization).toMatchObject({ family: 'Anderson', size: '18x24', hanger: 'natural-wood' });
    expect(stripe[0]['line_items[0][price_data][unit_amount]']).toBe('5499');
    expect(stripe[0]['shipping_options[0][shipping_rate_data][fixed_amount][amount]']).toBe('0');
    expect(stripe[0]['shipping_address_collection[allowed_countries][0]']).toBe('US');
    expect(rpcs.map((x) => x.name)).toEqual(['shop_record_variant_availability', 'shop_create_poster_order', 'shop_attach_session']);
  });
  it('refuses an out-of-stock variant before reserving anything', async () => {
    const { call, rpcs, stripe } = checkoutSetup(OUT);
    const r = await call({ action: 'create', personalization: base });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('sold_out');
    expect(rpcs.map((x) => x.name)).toEqual(['shop_record_variant_availability']);
    expect(stripe).toHaveLength(0);
  });
  it('refuses when Gelato cannot be reached (fail closed)', async () => {
    const { call, rpcs } = checkoutSetup('throw');
    expect((await call({ action: 'create', personalization: base })).status).toBe(409);
    expect(rpcs[0].body.p).toEqual([expect.objectContaining({ stock_status: 'unknown', us_supported: false })]);
  });
  it('passes the database’s refusal through (product off, variant disabled)', async () => {
    const { call, stripe } = checkoutSetup(IN, 'unavailable:family-values-poster');
    const r = await call({ action: 'create', personalization: base });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('unavailable');
    expect(stripe).toHaveLength(0);
  });
  it('validates the design server-side', async () => {
    const { call, rpcs } = checkoutSetup(IN);
    expect((await call({ action: 'create', personalization: { ...base, family: '' } })).status).toBe(422);
    expect(rpcs).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------- owner tools

const ADMIN = { kind: 'admin' as const, userId: '55555555-5555-4555-8555-555555555555' };
const rows: VariantRow[] = VARIANTS.map((v, i) => ({ id: `0000000${i}-0000-4000-8000-000000000000`, product_id: 'p', variant_key: v.key, gelato_product_uid: v.productUid, enabled: false, price_cents: v.priceCents }));
const recipient = { firstName: 'Sam', lastName: 'Owner', addressLine1: '1 Elm St', city: 'Austin', state: 'tx', postCode: '78701', email: 'owner@example.com' };

function adminSetup(opts: { caller?: typeof ADMIN | { kind: 'token' } | null; stock?: Omit<VariantAvailability, 'product_uid'>; order?: Record<string, unknown>; claim?: boolean } = {}) {
  const log = { uploads: [] as string[], inserts: [] as { table: string; row: Record<string, unknown> }[], updates: [] as { table: string; patch: Record<string, unknown> }[], drafts: [] as ReturnType<typeof draftPayload>[], rpcs: [] as string[], signed: [] as number[], removed: [] as string[] };
  const stored = new Map<string, number>();
  let n = 0;
  const handler = createPosterAdminHandler({
    authorize: async () => (opts.caller === undefined ? ADMIN : opts.caller),
    db: {
      rpc: async <T,>(name: string) => { log.rpcs.push(name); return (name === 'shop_gelato_claim' ? (opts.claim ?? true) : null) as T; },
      select: async <T,>(table: string) => (table === 'shop_product_variants' ? rows : table === 'shop_orders' ? (opts.order ? [opts.order] : []) : []) as T[],
    },
    insert: async (table, row) => { log.inserts.push({ table, row }); },
    update: async (table, _f, patch) => { log.updates.push({ table, patch }); },
    storage: {
      upload: async (path, bytes) => { log.uploads.push(path); stored.set(path, bytes.length); },
      sign: async (path, s) => { log.signed.push(s); return `https://db.test/storage/v1/object/sign/gelato-print-files/${path}?token=t`; },
      remove: async (path) => { log.removed.push(path); stored.delete(path); },
      probe: async (url) => {
        const path = url.split('/gelato-print-files/')[1]?.split('?')[0] ?? '';
        return url.includes('/object/sign/') && stored.has(path) ? { status: 200, bytes: stored.get(path)! } : { status: 400, bytes: 0 };
      },
      publicUrl: (path) => `https://db.test/storage/v1/object/public/gelato-print-files/${path}`,
    },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, ...(opts.stock ?? IN) })),
      draft: async (payload) => { log.drafts.push(payload); return { ok: true, id: 'gelato-draft-1' }; },
    },
    pdfLib: lib, fontkit: fontkit as unknown as Fontkit, fontBytes: async (k) => fontFile(k),
    newId: () => `6666666${n++}-6666-4666-8666-666666666666`,
  });
  const call = (body: unknown) => handler(new Request('https://fn/shop-poster-admin', { method: 'POST', body: JSON.stringify(body) }));
  return { call, log };
}

describe('owner sample workflow', () => {
  it('only lets the scheduled token refresh availability; everything else needs the signed-in owner', async () => {
    const token = adminSetup({ caller: { kind: 'token' } });
    expect((await token.call({ action: 'refresh-availability' })).status).toBe(200);
    expect((await token.call({ action: 'sample-draft', personalization: base, recipient })).status).toBe(403);
    expect((await adminSetup({ caller: null }).call({ action: 'overview' })).status).toBe(403);
  });
  it('renders the website artwork, stores it privately and creates a Gelato DRAFT to the owner', async () => {
    const { call, log } = adminSetup();
    const r = await call({ action: 'sample-draft', personalization: { ...base, size: '12x16', hanger: 'white' }, recipient });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ gelato_order_id: 'gelato-draft-1', order_type: 'draft', variant_key: '12x16-white' });
    expect(body.artwork.page_mm).toEqual({ w: 308, h: 408 });
    expect(log.uploads).toEqual([`personalized/family-values/${body.artwork.id}.pdf`]);
    expect(log.inserts.map((x) => x.table)).toEqual(['shop_personalized_artwork', 'shop_poster_samples']);
    expect(log.inserts[0].row).toMatchObject({ purpose: 'sample', design_version: 'family-values-poster-v2' });
    const draft = log.drafts[0];
    expect(draft.orderType).toBe('draft');
    expect(draft.items[0].productUid).toBe(VARIANTS.find((v) => v.key === '12x16-white')!.productUid);
    expect(draft.shippingAddress).toMatchObject({ state: 'TX', country: 'US', postCode: '78701' });
    expect(log.signed).toEqual([7 * 24 * 3600, 600]);
    expect(log.updates[0]).toMatchObject({ table: 'shop_poster_samples', patch: { status: 'draft', gelato_order_id: 'gelato-draft-1' } });
  });
  it('refuses a sample for an out-of-stock variant and sends nothing to Gelato', async () => {
    const { call, log } = adminSetup({ stock: OUT });
    const r = await call({ action: 'sample-draft', personalization: base, recipient });
    expect(r.status).toBe(409);
    expect(log.drafts).toHaveLength(0);
    expect(log.uploads).toHaveLength(0);
  });
  it('rejects an incomplete or non-US address', () => {
    expect(parseRecipient({ ...recipient, postCode: 'SW1A 1AA' })).toBeNull();
    expect(parseRecipient({ ...recipient, email: '' })).toBeNull();
    expect(parseRecipient(recipient)?.country).toBe('US');
  });
});

describe('owner page CORS (the live function answered preflights with 405)', () => {
  it('answers the website’s preflight and refuses other origins', async () => {
    const h = createPosterAdminHandler({ allowedOrigins: ['https://organizedmomcollective.com'], authorize: async () => null } as never);
    const ok = await h(new Request('https://fn/shop-poster-admin', { method: 'OPTIONS', headers: { origin: 'https://organizedmomcollective.com' } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://organizedmomcollective.com');
    expect((await h(new Request('https://fn/shop-poster-admin', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }))).status).toBe(403);
    const denied = await h(new Request('https://fn/shop-poster-admin', { method: 'POST', body: '{}', headers: { origin: 'https://organizedmomcollective.com' } }));
    expect(denied.status).toBe(403);
    expect(denied.headers.get('access-control-allow-origin')).toBe('https://organizedmomcollective.com');
  });
});

describe('signed storage links', () => {
  const base = 'https://abc.supabase.co';
  it('resolves Storage\'s relative sign response under /storage/v1 (the live bug the self-test caught)', () => {
    expect(signedStorageUrl(base, '/object/sign/gelato-print-files/personalized/family-values/x.pdf?token=t1', 'gelato-print-files'))
      .toBe('https://abc.supabase.co/storage/v1/object/sign/gelato-print-files/personalized/family-values/x.pdf?token=t1');
    expect(signedStorageUrl(base, '/storage/v1/object/sign/gelato-print-files/a.pdf?token=t2', 'gelato-print-files'))
      .toBe('https://abc.supabase.co/storage/v1/object/sign/gelato-print-files/a.pdf?token=t2');
  });
  it('refuses other hosts, other buckets, public links and unsigned links', () => {
    for (const bad of ['https://evil.example/storage/v1/object/sign/gelato-print-files/a.pdf?token=t', '/object/sign/shop-downloads/a.pdf?token=t',
      '/object/public/gelato-print-files/a.pdf', '/object/sign/gelato-print-files/a.pdf']) {
      expect(() => signedStorageUrl(base, bad, 'gelato-print-files')).toThrow('storage_sign_unexpected');
    }
  });
});

describe('production self-test', () => {
  it('renders every style and size with all seven fonts, round-trips private storage and cleans up, with no Gelato or database writes', async () => {
    const { call, log } = adminSetup({ caller: { kind: 'token' } });
    const r = await call({ action: 'self-test' });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ ok: true, fonts_verified: 7, design_version: 'family-values-poster-v2' });
    expect(body.renders).toHaveLength(PAIRINGS.length * 2);
    expect(body.renders.map((x: { page_mm: unknown }) => x.page_mm)).toEqual(expect.arrayContaining([{ w: 308, h: 408 }, { w: 458, h: 608 }]));
    expect(body.storage).toEqual({ uploaded: true, signed_link_status: 200, signed_link_bytes_match: true, unsigned_public_status: 400 });
    expect(log.uploads).toHaveLength(1);
    expect(log.uploads[0]).toMatch(/^selftest\/family-values\/.+\.pdf$/);
    expect(log.removed).toEqual(log.uploads);
    expect(log.drafts).toHaveLength(0);
    expect(log.inserts).toHaveLength(0);
    expect(JSON.stringify(body)).not.toMatch(/https?:\/\//);
  });
});

describe('paid order drafts', () => {
  const order = {
    id: '77777777-7777-4777-8777-777777777777', payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled',
    email: 'buyer@example.com', shipping_name: 'Pat Buyer', customer_name: 'Pat Buyer', phone: null,
    shipping_address: { line1: '2 Oak Ave', line2: null, city: 'Denver', state: 'CO', postal_code: '80202', country: 'US' },
    shop_order_items: [{ id: '88888888-8888-4888-8888-888888888888', product_slug: 'family-values-poster', quantity: 1, variant_id: rows[4].id, personalization: { ...base, hanger: 'black' } }],
  };
  it('turns a paid poster order into one Gelato DRAFT with its own artwork, and never returns a file link', async () => {
    const { call, log } = adminSetup({ order });
    const r = await call({ action: 'order-draft', order_id: order.id });
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(text).not.toMatch(/https?:\/\//);
    expect(log.rpcs).toEqual(['shop_gelato_claim', 'shop_gelato_record']);
    expect(log.inserts[0].row).toMatchObject({ purpose: 'order', order_item_id: order.shop_order_items[0].id });
    expect(log.updates).toEqual([{ table: 'shop_order_items', patch: { artwork_id: log.inserts[0].row.id } }]);
    expect(log.drafts[0]).toMatchObject({ orderType: 'draft', orderReferenceId: order.id, shippingAddress: { city: 'Denver', state: 'CO' } });
    expect(log.drafts[0].items[0].productUid).toBe(rows[4].gelato_product_uid);
  });
  it('refuses calendar or mixed orders, so calendar fulfillment stays with shop-gelato-draft', async () => {
    const { call, log } = adminSetup({ order: { ...order, shop_order_items: [...order.shop_order_items, { id: 'x', product_slug: 'family-schedule-calendar-2027', quantity: 1, variant_id: null, personalization: null }] } });
    expect((await call({ action: 'order-draft', order_id: order.id })).status).toBe(422);
    expect(log.rpcs).toHaveLength(0);
    expect(log.drafts).toHaveLength(0);
  });
  it('does nothing twice: a second claim is refused before Gelato is contacted', async () => {
    const { call, log } = adminSetup({ order, claim: false });
    expect((await call({ action: 'order-draft', order_id: order.id })).status).toBe(409);
    expect(log.drafts).toHaveLength(0);
  });
});

describe('poster checkout page', () => {
  const product = readFileSync('src/pages/family-values-poster.astro', 'utf8');
  const checkout = readFileSync('src/pages/checkout/poster.astro', 'utf8');
  it('sends "Order this poster" to its own checkout page instead of paying inside the product page', () => {
    expect(product).toContain('location.href = routes.posterCheckout');
    expect(product).not.toMatch(/initEmbeddedCheckout|startPosterCheckout/);
    expect(checkout).toMatch(/startPosterCheckout\(parsed\.value\)/);
    expect(checkout).toContain('initEmbeddedCheckout');
    expect(checkout).toContain('indexable={false}');
  });
  it('validates the carried-over design again and frees the hold when she goes back to change it', () => {
    expect(checkout).toContain('normalizePersonalization(loadPosterDesign())');
    expect(checkout).toMatch(/change-design[\s\S]*cancelCheckout\(sessionId\)/);
    expect(checkout).not.toMatch(/'[^'\n]*Gelato[^'\n]*'/); // no customer-facing string names the printer
  });
});

describe('personalized final-sale policy (owner decision 2026-11-30)', () => {
  const product = readFileSync('src/pages/family-values-poster.astro', 'utf8');
  const checkout = readFileSync('src/pages/checkout/poster.astro', 'utf8');
  const returns = readFileSync('src/pages/returns.astro', 'utf8');
  it('shows a short final-sale notice by the Order button and before the payment form', () => {
    for (const page of [product, checkout]) {
      expect(page).toContain('{PERSONALIZED_LINE}');
      expect(page).toContain('${routes.returns}#personalized');
    }
    expect(product.indexOf('id="final-sale"')).toBeGreaterThan(product.indexOf('id="order-button"'));
    expect(product.indexOf('id="final-sale"')).toBeLessThan(product.indexOf('id="preview-notice"'));
    expect(checkout.indexOf('id="final-sale"')).toBeLessThan(checkout.indexOf('id="stripe-checkout"'));
  });
  it('publishes its own section on /returns and leaves the calendar terms untouched', async () => {
    const { PERSONALIZED_LINE, POLICY, RETURNS_LINE } = await import('../src/data/support');
    expect(PERSONALIZED_LINE).toMatch(/final sale/);
    expect(PERSONALIZED_LINE).toMatch(/damaged, defective or printed incorrectly/);
    expect(POLICY).toEqual({ effective: '2026-10-16', returnWindowDays: 14, refundStartBusinessDays: 5 });
    expect(RETURNS_LINE).toBe('14-day returns on unused calendars. If your order arrives damaged or incorrect, we’ll make it right.');
    const section = returns.slice(returns.indexOf('id="personalized"'), returns.indexOf('id="downloads" class'));
    expect(section).toMatch(/final sale/);
    expect(section).toMatch(/damaged/);
    expect(section).toMatch(/printing defect/);
    expect(section).toMatch(/wasn’t produced as you ordered/);
    expect(section).toMatch(/rights you have under the law/);
    expect(section).toContain('routes.supportContact');
    expect(section).toContain('SUPPORT_EMAIL');
  });
});
