// Etsy orders for the Family House Rules canvas: mapping, parsing, rendering and the owner review queue.
// Synthetic Etsy orders only; Gelato is a fake that records payloads (nothing real is created or charged).
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  BACKGROUNDS, contrast, DEFAULT_RULES, FONTS, fitDesign, LIMITS, MIN_CONTRAST, TEMPLATES, TEXT_COLORS, VARIANTS, variantFor,
  type FontKey,
} from '../supabase/functions/_shared/house-rules/design';
import { fontkitMeasurer, loadFonts, renderSignPdf, type PdfLib } from '../supabase/functions/_shared/house-rules/pdf';
import type { Fontkit } from '../supabase/functions/_shared/family-values/pdf';
import type { draftPayload, VariantAvailability } from '../supabase/functions/_shared/family-values/gelato';
import { createHouseRulesAdminHandler, type VariantRow } from '../supabase/functions/_shared/house-rules/admin-handler';
import { etsySelfTestCases } from '../supabase/functions/_shared/house-rules/etsy-selftest';
import {
  checkEtsyMapping, decodeEtsyText, ETSY_COLOR_COMBINATIONS, ETSY_DROPDOWN_LABEL_MAX, ETSY_DEPTHS, ETSY_QUESTIONS, ETSY_SIZES, ETSY_STYLES, etsyColorOption, etsyRecipient,
  checkEtsyListing, ETSY_TEXT_LIMITS, matchColor, parseEtsyTransaction, type EtsyListingProduct, type EtsyListingQuestion, type EtsyReceipt, type EtsyTransaction,
} from '../supabase/functions/_shared/house-rules/etsy';

const fontFile = (k: FontKey) => new Uint8Array(readFileSync(`public${FONTS[k].path}${k}.ttf`));
const fonts = await loadFonts(fontkit as unknown as Fontkit, async (k) => fontFile(k), Object.keys(FONTS) as FontKey[]);
const measurer = fontkitMeasurer(fonts);
const lib = PDFLib as unknown as PdfLib;

/** The exact listing the owner specified (2026-12-01). */
const OWNER_LIST = [
  '01 White / Black', '02 White / Charcoal', '03 White / Brown', '04 White / Olive', '05 White / Navy', '06 Beige / Black',
  '07 Beige / Brown', '08 Linen / Charcoal', '09 Sage / Olive', '10 Taupe / Black', '11 Taupe / Brown', '12 Charcoal / White',
  '13 Espresso / White', '14 Charcoal / Beige',
];

/** A synthetic Etsy transaction in the Open API v3 shape: one variations entry per question and per variation. */
function tx(over: Partial<Record<'color' | 'style' | 'heading' | 'family' | 'rules' | 'size' | 'depth', string | null>> = {}, extra: Partial<EtsyTransaction> = {}): EtsyTransaction {
  const v = {
    color: '01 White / Black', style: 'Modern Farmhouse', heading: 'Our House Rules', family: 'Anderson',
    rules: DEFAULT_RULES.join('\n'), size: '12" x 36"', depth: 'Slim (0.8 in)', ...over,
  };
  const names: [keyof typeof v, string][] = [['size', 'Size'], ['depth', 'Canvas Depth'], ['color', 'Color Combination'], ['style', 'Design Style'],
    ['heading', 'Custom Heading'], ['family', 'Family Name'], ['rules', 'Family Rules']];
  return {
    transaction_id: 4100000001, receipt_id: 3900000001, listing_id: 1800000001, quantity: 1, title: 'Personalized Family House Rules Canvas',
    // Etsy's documented format: every personalization answer is a property_id 54 entry named by its question;
    // Size and Canvas Depth are custom variations (property ids 513 / 514).
    variations: names.filter(([k]) => v[k] !== null).map(([k, name]) => ({
      property_id: k === 'size' ? 513 : k === 'depth' ? 514 : 54, value_id: null, formatted_name: name, formatted_value: v[k]!,
    })),
    ...extra,
  };
}

// -------------------------------------------------------------------------------- the mapping

describe('Etsy color combinations (one central mapping)', () => {
  it('lists exactly the 14 options, numbered and labeled as on Etsy', () => {
    expect(ETSY_COLOR_COMBINATIONS.map(etsyColorOption)).toEqual(OWNER_LIST);
    expect(new Set(ETSY_COLOR_COMBINATIONS.map((c) => c.id)).size).toBe(14);
  });
  it('fits Etsy’s 20-character dropdown limit', () => {
    for (const o of ETSY_COLOR_COMBINATIONS.map(etsyColorOption)) expect([...o].length, o).toBeLessThanOrEqual(ETSY_DROPDOWN_LABEL_MAX);
    for (const s of ETSY_STYLES) expect(s.name.length).toBeLessThanOrEqual(ETSY_DROPDOWN_LABEL_MAX);
  });
  it('uses only existing builder color keys, never hex values of its own, and every pair passes contrast', () => {
    for (const c of ETSY_COLOR_COMBINATIONS) {
      expect(Object.keys(c).sort()).toEqual(['background', 'backgroundName', 'id', 'label', 'letteringName', 'text']);
      expect(BACKGROUNDS.map((b) => b.key)).toContain(c.background);
      expect(TEXT_COLORS.map((t) => t.key)).toContain(c.text);
    }
    const checked = checkEtsyMapping();
    expect(checked.every((c) => c.ok)).toBe(true);
    for (const c of checked) expect(c.contrast).toBeGreaterThanOrEqual(MIN_CONTRAST);
    // The source file carries no hex colors at all.
    expect(readFileSync('supabase/functions/_shared/house-rules/etsy.ts', 'utf8')).not.toMatch(/#[0-9a-f]{6}\b/i);
  });
  it('records the owner-approved name mappings (2026-12-01)', () => {
    const by = Object.fromEntries(ETSY_COLOR_COMBINATIONS.map((c) => [c.id, `${c.background}/${c.text}`]));
    expect(by).toEqual({
      '01': 'warm-white/black', '02': 'warm-white/charcoal', '03': 'warm-white/espresso', '04': 'warm-white/olive', '05': 'warm-white/navy',
      '06': 'ivory/black', '07': 'ivory/espresso', '08': 'linen/charcoal', '09': 'sage/olive', '10': 'greige/black', '11': 'greige/espresso',
      '12': 'charcoal/white', '13': 'espresso/white', '14': 'charcoal/cream',
    });
  });
  it('maps the three styles and the four canvas variants to the builder and Gelato', () => {
    expect(ETSY_STYLES).toEqual([{ name: 'Modern Farmhouse', template: 'farmhouse' }, { name: 'Timeless Serif', template: 'serif' }, { name: 'Modern Minimalist', template: 'minimal' }]);
    expect(ETSY_QUESTIONS.map((q) => q.name)).toEqual(['Color Combination', 'Design Style', 'Custom Heading', 'Family Name', 'Family Rules']);
    const uids = ETSY_DEPTHS.flatMap((d) => ETSY_SIZES.map((s) => variantFor(d.material, s.size).productUid));
    expect(uids).toEqual(VARIANTS.filter((v) => v.material.startsWith('canvas')).map((v) => variantFor(v.material, v.size).productUid).sort((a, b) => uids.indexOf(a) - uids.indexOf(b)));
    expect(new Set(uids).size).toBe(4);
  });
});

// ---------------------------------------------------------------------------------- parsing

describe('parsing Etsy transactions', () => {
  it('reads a complete order into the builder configuration', () => {
    const p = parseEtsyTransaction(tx());
    expect(p.status).toBe('ready');
    expect(p.problems).toEqual([]);
    expect(p.personalization).toEqual({ template: 'farmhouse', family: 'Anderson', heading: 'our-house-rules', customHeading: '', rules: DEFAULT_RULES, background: 'warm-white', text: 'black', material: 'canvas-slim', size: '12x36' });
    expect(p.productUid).toBe(variantFor('canvas-slim', '12x36').productUid);
  });
  it('matches the color option by number and label, and refuses disagreements', () => {
    expect(matchColor('07 Beige / Brown').combination?.id).toBe('07');
    expect(matchColor('7 - beige / brown').combination?.id).toBe('07');
    expect(matchColor('Beige / Brown').combination?.id).toBe('07');
    expect(matchColor('07').combination?.id).toBe('07');
    expect(matchColor('07 White / Black').combination).toBeNull();
    expect(matchColor('12 White / Charcoal').combination).toBeNull();
    expect(matchColor('15 Black / Gold').combination).toBeNull();
    expect(matchColor('Rose / White').combination).toBeNull();
  });
  it('preserves the buyer’s wording: one rule per line, entities and <br> decoded, only spaces trimmed', () => {
    const rules = 'We say “please” &amp; “thank you.”<br>Don&#39;t give up!\r\n  Be   kind—always.  \n\nShare 50/50.\nHug every day.';
    const p = parseEtsyTransaction(tx({ rules }));
    expect(p.personalization!.rules).toEqual(['We say “please” & “thank you.”', 'Don\'t give up!', 'Be kind—always.', 'Share 50/50.', 'Hug every day.']);
    expect(p.notes).toEqual([]);
  });
  it('strips typed list numbers and bullets, and says so', () => {
    const p = parseEtsyTransaction(tx({ rules: '1. Be kind.\n2) Tell the truth.\n- Help each other.\n• Say sorry.\n5: Have fun.' }));
    expect(p.personalization!.rules).toEqual(['Be kind.', 'Tell the truth.', 'Help each other.', 'Say sorry.', 'Have fun.']);
    expect(p.notes.join(' ')).toMatch(/list numbers or bullets/);
  });
  it('turns headings into presets when the words match, otherwise the buyer’s own words', () => {
    expect(parseEtsyTransaction(tx({ heading: 'in this home' })).personalization).toMatchObject({ heading: 'in-this-home', customHeading: '' });
    expect(parseEtsyTransaction(tx({ heading: 'The Anderson Family' })).personalization).toMatchObject({ heading: 'family-name' });
    expect(parseEtsyTransaction(tx({ heading: 'Rules of the Nest' })).personalization).toMatchObject({ heading: 'custom', customHeading: 'Rules of the Nest' });
    const blank = parseEtsyTransaction(tx({ heading: null }));
    expect(blank.personalization).toMatchObject({ heading: 'our-house-rules' });
    expect(blank.notes.join(' ')).toMatch(/blank/);
  });
  it('shortens "The Smith Family" to the family name, and notes it', () => {
    const p = parseEtsyTransaction(tx({ family: 'The Smith Family' }));
    expect(p.personalization!.family).toBe('Smith');
    expect(p.notes.join(' ')).toMatch(/shortened/);
  });
  it('holds orders with missing, invalid or unrecognized selections', () => {
    const held = (over: Parameters<typeof tx>[0], re: RegExp, extra: Partial<EtsyTransaction> = {}) => {
      const p = parseEtsyTransaction(tx(over, extra));
      expect(p.status).toBe('needs_review');
      expect(p.personalization).toBeNull();
      expect(p.problems.join(' | ')).toMatch(re);
    };
    held({ color: null }, /Color Combination is missing/);
    held({ color: '15 Black / Gold' }, /isn't one of the 14/);
    held({ style: 'Boho Script' }, /Design Style "Boho Script"/);
    held({ style: null }, /Design Style is missing/);
    held({ size: '16 x 20' }, /Size "16 x 20"/);
    held({ depth: 'Framed' }, /Canvas Depth "Framed"/);
    held({ rules: 'Be kind, tell the truth, help each other, say sorry, have fun' }, /1 found.*one line/);
    held({ rules: DEFAULT_RULES.concat(DEFAULT_RULES).join('\n') }, /20 found/);
    held({ rules: null }, /Family Rules are missing/);
    held({ rules: `${'x'.repeat(LIMITS.rule + 1)}\n${DEFAULT_RULES.slice(0, 4).join('\n')}` }, /Rule 1 is longer/);
    held({ heading: 'A heading that is far too long to fit' }, /Heading is longer/);
    held({ family: 'Smith ✿' }, /can't print/);
    held({}, /Old single-box personalization/, { variations: [{ property_id: 54, formatted_name: 'Personalization', formatted_value: 'Color 01, Farmhouse, Smith…' }] });
  });
  it('reads variations from product_data when they aren’t in variations', () => {
    const t = tx({ size: null, depth: null }, {});
    t.product_data = [{ property_name: 'Size', values: ['8 x 24 in'] }, { property_name: 'Canvas Depth', values: ['Thick (1.6 in)'] }];
    expect(parseEtsyTransaction(t).variantKey).toBe('canvas-thick-8x24');
  });
  it('maps the Etsy shipping address, with the shop address as Gelato contact when Etsy shares no email', () => {
    const r = etsyRecipient({ receipt_id: 1, name: 'Jamie  Lee Rivera', first_line: '9 Oak Ave', second_line: 'Apt 2', city: 'Boise', state: 'id', zip: '83702', country_iso: 'US' }, 'contact@shop.test');
    expect(r).toEqual({ firstName: 'Jamie', lastName: 'Lee Rivera', addressLine1: '9 Oak Ave', addressLine2: 'Apt 2', city: 'Boise', state: 'ID', postCode: '83702', country: 'US', email: 'contact@shop.test' });
  });
  it('decodes entities without inventing characters', () => {
    expect(decodeEtsyText('O&#39;Brien &amp; Sons &#x2014; &unknown;')).toBe('O\'Brien & Sons — &unknown;');
  });
});

// ------------------------------------------------------------- rendering every combination

describe('every color combination × every style renders with the existing renderer', () => {
  for (const c of ETSY_COLOR_COMBINATIONS) {
    for (const s of ETSY_STYLES) {
      it(`${etsyColorOption(c)} · ${s.name}`, async () => {
        const p = parseEtsyTransaction(tx({ color: etsyColorOption(c), style: s.name }));
        expect(p.status).toBe('ready');
        expect(p.personalization).toMatchObject({ background: c.background, text: c.text, template: s.template });
        expect(fitDesign(p.personalization!, measurer).ok).toBe(true);
        const pdf = await renderSignPdf(lib, fonts, p.personalization!);
        expect(pdf.bytes.length).toBeGreaterThan(1000);
        // The page background is the builder's own hex for that key.
        const bg = BACKGROUNDS.find((b) => b.key === c.background)!.hex;
        expect(contrast(bg, TEXT_COLORS.find((t) => t.key === c.text)!.hex)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      });
    }
  }
});

describe('every canvas variant offered on Etsy', () => {
  for (const d of ETSY_DEPTHS) {
    for (const s of ETSY_SIZES) {
      it(`${d.name} · ${s.name}`, async () => {
        const p = parseEtsyTransaction(tx({ size: s.name, depth: d.name, style: 'Timeless Serif', color: '13 Espresso / White' }));
        const v = variantFor(d.material, s.size);
        expect(p.variantKey).toBe(v.key);
        expect(p.productUid).toBe(v.productUid);
        const pdf = await renderSignPdf(lib, fonts, p.personalization!);
        expect(pdf.productUid).toBe(v.productUid);
        expect(pdf.frontMm).toEqual(v.frontMm);
      });
    }
  }
});

// ------------------------------------------ Etsy order artwork = website builder artwork (byte for byte)

describe('an Etsy order renders exactly what the website builder renders for the same choices', () => {
  const cases = etsySelfTestCases();
  it('covers 14 colors × 3 styles, the 4 canvas variants and blank optional fields', () => {
    expect(cases).toHaveLength(14 * 3 + 4 + 1);
  });
  it('produces identical PDFs (same SHA-256) through both paths, and records the reference hashes', async () => {
    const reference: Record<string, string> = {};
    for (const c of cases) {
      const parsed = parseEtsyTransaction(c.tx);
      expect(parsed.status, c.name).toBe('ready');
      expect(parsed.personalization, c.name).toEqual(c.builder);
      const [a, b] = [await renderSignPdf(lib, fonts, parsed.personalization!), await renderSignPdf(lib, fonts, c.builder)];
      expect(a.sha256, c.name).toBe(b.sha256);
      expect(a.productUid).toBe(parsed.productUid);
      reference[c.name] = a.sha256;
    }
    // Compared with the production function's etsy-render-check (same fonts, same code): docs/shop/HOUSE_RULES_ETSY.md.
    writeFileSync('design/etsy/house-rules/render-check-reference.json', JSON.stringify(reference, null, 2) + '\n');
  }, 120_000);
});

// -------------------------------------------------------- the owner's hand-made listing (read-only)

const goodQuestions = (): EtsyListingQuestion[] => [
  { question_text: 'Color Combination', question_type: 'dropdown', required: true, options: OWNER_LIST.map((label) => ({ label })) },
  { question_text: 'Design Style', question_type: 'dropdown', required: true, options: ETSY_STYLES.map((s) => ({ label: s.name })) },
  { question_text: 'Custom Heading', question_type: 'text_input', required: false, max_allowed_characters: 28 },
  { question_text: 'Family Name', question_type: 'text_input', required: false, max_allowed_characters: 22 },
  { question_text: 'Family Rules', question_type: 'text_input', required: true, max_allowed_characters: 674 },
];
const goodProducts = (): EtsyListingProduct[] => ETSY_DEPTHS.flatMap((d) => ETSY_SIZES.map((s) => ({
  sku: `OMC-HR-${variantFor(d.material, s.size).key.toUpperCase()}`,
  property_values: [{ property_name: 'Size', values: [s.name] }, { property_name: 'Canvas Depth', values: [d.name] }],
  offerings: [{ price: { amount: variantFor(d.material, s.size).priceCents, divisor: 100 }, is_enabled: true }],
})));

describe('checking the owner’s Etsy listing against the mapping', () => {
  it('uses the builder’s limits for the text questions', () => {
    expect(ETSY_TEXT_LIMITS).toEqual({ heading: 28, family: 22, rules: 674 });
  });
  it('passes a listing set up as documented', () => {
    const c = checkEtsyListing(goodQuestions(), goodProducts());
    expect(c.problems).toEqual([]);
    expect(c.warnings).toEqual([]);
    expect(c.variants.map((v) => v.gelato_uid)).toEqual(VARIANTS.filter((v) => v.material.startsWith('canvas')).map((v) => v.productUid));
  });
  it('flags misspelled or missing options, wrong types and missing variants', () => {
    const qs = goodQuestions();
    qs[0].options = qs[0].options!.map((o) => (o.label === '06 Beige / Black' ? { label: '06 Beige/Black' } : o));
    qs[1].options = [{ label: 'Modern Farmhouse' }, { label: 'Boho' }];
    qs[4] = { ...qs[4], question_type: 'dropdown' };
    const c = checkEtsyListing(qs, goodProducts().slice(1));
    expect(c.ok).toBe(false);
    expect(c.problems.join(' | ')).toMatch(/missing or spelled differently: 06 Beige \/ Black/);
    expect(c.problems.join(' | ')).toMatch(/we don't map: 06 Beige\/Black/);
    expect(c.problems.join(' | ')).toMatch(/Design Style options missing or spelled differently: Timeless Serif, Modern Minimalist/);
    expect(c.problems.join(' | ')).toMatch(/Design Style options we don't map: Boho/);
    expect(c.problems.join(' | ')).toMatch(/"Family Rules" should be a text question/);
    expect(c.problems.join(' | ')).toMatch(/No enabled variation for canvas-slim-8x24/);
  });
  it('accepts the owner’s listing structure: Color Combination and Style as variations, one Size & Thickness', () => {
    // Listing 4629785672 (read 2026-12-01): 3 variations, 4 × 14 × 3 = 168 products; text questions only.
    const sizes = ['8&quot; x 24&quot; Slim', '12&quot; x 36&quot; Slim', '8&quot; x 24&quot; Thick', '12&quot; x 36&quot; Thick'];
    const price: Record<string, number> = { [sizes[0]]: 6900, [sizes[1]]: 10900, [sizes[2]]: 8900, [sizes[3]]: 13900 };
    const products: EtsyListingProduct[] = sizes.flatMap((z) => OWNER_LIST.flatMap((c) => ETSY_STYLES.map((s) => ({
      sku: null, offerings: [{ price: { amount: price[z], divisor: 100 }, is_enabled: true }],
      property_values: [{ property_name: 'Size & Thickness', values: [z] }, { property_name: 'Color Combination', values: [c] }, { property_name: 'Style', values: [s.name] }],
    }))));
    const textOnly = goodQuestions().slice(2);
    const c = checkEtsyListing(textOnly, products);
    expect(c.problems).toEqual([]);
    expect(c.structure).toMatchObject({ color: 'variation', style: 'variation', enabled_products: 168 });
    expect(c.variants.map((v) => [v.variant_key, v.etsy_price_cents, v.products])).toEqual([
      ['canvas-slim-8x24', 6900, 42], ['canvas-slim-12x36', 10900, 42], ['canvas-thick-8x24', 8900, 42], ['canvas-thick-12x36', 13900, 42],
    ]);
    // Without the text questions the listing can't be fulfilled from Etsy data alone.
    expect(checkEtsyListing([], products).problems).toEqual(['No "Family Rules" personalization question']);
  });

  it('parses an order from that listing: variations for size/depth, color and style; text answers from personalization', () => {
    const t: EtsyTransaction = { transaction_id: 4100000099, listing_id: 4629785672, quantity: 1, variations: [
      { property_id: 513, formatted_name: 'Size &amp; Thickness', formatted_value: '12&quot; x 36&quot; Thick' },
      { property_id: 514, formatted_name: 'Color Combination', formatted_value: '14 Charcoal / Beige' },
      { property_id: 516, formatted_name: 'Style', formatted_value: 'Timeless Serif' },
      { property_id: 54, formatted_name: 'Custom Heading', formatted_value: 'In This Home' },
      { property_id: 54, formatted_name: 'Family Name', formatted_value: 'Rivera' },
      { property_id: 54, formatted_name: 'Family Rules', formatted_value: DEFAULT_RULES.join('\n') },
    ] };
    const p = parseEtsyTransaction(t);
    expect(p.status).toBe('ready');
    expect(p.personalization).toMatchObject({ template: 'serif', background: 'charcoal', text: 'cream', material: 'canvas-thick', size: '12x36', heading: 'in-this-home', family: 'Rivera' });
    expect(p.productUid).toBe(variantFor('canvas-thick', '12x36').productUid);
  });

  it('warns when Etsy allows longer answers than the sign takes', () => {
    const qs = goodQuestions();
    qs[2] = { ...qs[2], max_allowed_characters: 256 };
    expect(checkEtsyListing(qs, goodProducts()).warnings.join()).toMatch(/allows 256 characters; the sign takes 28/);
  });
});

// --------------------------------------------------------------- the owner review queue (handler)

const ADMIN = { kind: 'admin' as const, userId: '55555555-5555-4555-8555-555555555555' };
const NS: Omit<VariantAvailability, 'product_uid'> = { stock_status: 'non-stockable', us_supported: true, error: null };
const variantRows: VariantRow[] = VARIANTS.map((v, i) => ({ id: `0000000${i}-0000-4000-8000-000000000000`, product_id: 'p', variant_key: v.key, gelato_product_uid: v.productUid, enabled: false, price_cents: v.priceCents }));
const receipt = (transactions: EtsyTransaction[], over: Partial<EtsyReceipt> = {}): EtsyReceipt => ({
  receipt_id: 3900000001, name: 'Jamie Rivera', first_line: '9 Oak Ave', city: 'Boise', state: 'ID', zip: '83702', country_iso: 'US',
  is_paid: true, is_shipped: false, create_timestamp: 1764590000, transactions, ...over,
});

/** In-memory tables with the database's guards: primary key on the queue, unique (channel, reference) on drafts. */
function queue(receipts: EtsyReceipt[], opts: { manualEtsy?: string[]; gelatoFails?: boolean; etsyGet?: (path: string) => unknown; registered?: string[] } = {}) {
  const listings: Record<string, unknown>[] = (opts.registered ?? []).map((id) => ({ listing_id: id, product_slug: 'family-house-rules' }));
  const etsyRows = new Map<string, Record<string, unknown>>();
  const samples: Record<string, unknown>[] = (opts.manualEtsy ?? []).map((r) => ({ id: `m-${r}`, channel: 'etsy', external_reference: r }));
  const drafts: ReturnType<typeof draftPayload>[] = [];
  const artwork: Record<string, unknown>[] = [];
  let n = 0;
  const filterMatch = (row: Record<string, unknown>, filter: string) => filter.split('&').every((f) => {
    // PostgREST filters: column=operator.value
    const k = f.slice(0, f.indexOf('='));
    const rest = f.slice(k.length + 1);
    const op = rest.slice(0, rest.indexOf('.'));
    const val = rest.slice(op.length + 1);
    if (op === 'eq') return String(row[k]) === val;
    if (op === 'is' && val === 'null') return row[k] == null;
    if (op === 'in') return val.slice(1, -1).split(',').includes(String(row[k]));
    return true;
  });
  const handler = createHouseRulesAdminHandler({
    authorize: async () => ADMIN,
    db: {
      rpc: async <T,>(name: string, body: Record<string, unknown> = {}) => {
        if (name === 'shop_etsy_house_rules_claim') {
          const r = etsyRows.get(String(body.p_transaction));
          if (!r || r.status !== 'ready' || r.sample_id) return false as T;
          Object.assign(r, { status: 'approved', approved_by: body.p_user });
          return true as T;
        }
        return null as T;
      },
      select: async <T,>(table: string, query: string) => {
        const filter = query.split('&').filter((q) => !q.startsWith('select=') && !q.startsWith('order=') && !q.startsWith('limit=')).join('&');
        if (table === 'shop_product_variants') return variantRows as T[];
        if (table === 'shop_etsy_house_rules_orders') return [...etsyRows.values()].filter((r) => !filter || filterMatch(r, filter)).map((r) => structuredClone(r)) as T[];
        if (table === 'shop_poster_samples') return samples.filter((r) => filterMatch(r, filter)) as T[];
        if (table === 'shop_etsy_listings') return listings.filter((r) => !filter || filterMatch(r, filter)) as T[];
        return [] as T[];
      },
    },
    insert: async (table, row) => {
      if (table === 'shop_etsy_house_rules_orders') {
        if (etsyRows.has(String(row.transaction_id))) throw new Error('insert_shop_etsy_house_rules_orders_409');
        etsyRows.set(String(row.transaction_id), { sample_id: null, ...structuredClone(row) });
      } else if (table === 'shop_poster_samples') {
        if (samples.some((s) => s.channel === row.channel && s.external_reference === row.external_reference)) throw new Error('insert_shop_poster_samples_409');
        samples.push({ status: 'submitting', ...row });
      } else if (table === 'shop_personalized_artwork') artwork.push(row);
      else if (table === 'shop_etsy_listings') listings.push({ ...row });
    },
    update: async (table, filter, patch) => {
      if (table === 'shop_etsy_house_rules_orders') for (const r of etsyRows.values()) { if (filterMatch(r, filter)) Object.assign(r, patch); }
      if (table === 'shop_poster_samples') for (const r of samples) { if (filterMatch(r, filter)) Object.assign(r, patch); }
      if (table === 'shop_etsy_listings') for (const r of listings) { if (filterMatch(r, filter)) Object.assign(r, patch); }
    },
    storage: { upload: async () => {}, sign: async (path) => `https://db.test/sign/${path}`, remove: async () => {}, probe: async () => ({ status: 200, bytes: 1 }), publicUrl: (p) => p },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, ...NS })),
      draft: async (payload) => { drafts.push(payload); return opts.gelatoFails ? { ok: false, uncertain: false, code: 'http_400' } : { ok: true, id: `gelato-draft-${drafts.length}` }; },
      quote: async () => { throw new Error('no quotes in tests'); },
      order: async () => ({ error: 'none' }),
    },
    pdfLib: lib, fontkit: fontkit as unknown as Fontkit, fontBytes: async (k) => fontFile(k),
    newId: () => `6666666${(n++).toString(16)}-6666-4666-8666-666666666666`.slice(-36).replace(/^.{8}/, (s) => s.padStart(8, '6')),
    etsy: {
      receipts: async () => structuredClone(receipts),
      scopes: async () => ({ scopes: ['shops_r', 'listings_r', 'transactions_r', 'listings_w'], expires_at: '2026-12-01T20:00:00Z', refreshed: true }),
      shopId: async () => '29608155',
      get: async <T,>(path: string) => { if (!opts.etsyGet) throw new Error('no etsy reads in this test'); return opts.etsyGet(path) as T; },
    },
    etsyContactEmail: 'contact@shop.test',
  });
  const call = async (body: unknown) => {
    const r = await handler(new Request('https://fn/shop-house-rules-admin', { method: 'POST', body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() as Record<string, any> };
  };
  return { call, etsyRows, samples, drafts, artwork, listings };
}

describe('Etsy order queue: import, review, approval (synthetic orders, fake Gelato)', () => {
  const T1 = tx();
  const T2 = tx({ color: '13 Espresso / White', style: 'Modern Minimalist', size: '8" x 24"', depth: 'Thick (1.6 in)', heading: 'Rules of the Nest' }, { transaction_id: 4100000002 });
  const BAD = tx({ color: '15 Black / Gold' }, { transaction_id: 4100000003 });
  const OTHER = { transaction_id: 4100000009, title: 'Family Values Poster', variations: [{ formatted_name: 'Size', formatted_value: '12 x 16' }] };

  it('queues each house-rules transaction once: ready or held, never touching Gelato', async () => {
    const q = queue([receipt([T1, T2, BAD, OTHER])]);
    const first = await q.call({ action: 'etsy-import' });
    expect(first.body).toMatchObject({ ok: true, queued: 3, ready: 2, held: 1, skipped_other_products: 1, already_imported: 0 });
    const again = await q.call({ action: 'etsy-import' });
    expect(again.body).toMatchObject({ queued: 0, already_imported: 3 });
    expect(q.etsyRows.size).toBe(3);
    expect(q.drafts).toHaveLength(0);
    expect(q.etsyRows.get('4100000003')).toMatchObject({ status: 'needs_review', personalization: null });
    expect((q.etsyRows.get('4100000003')!.problems as string[]).join()).toMatch(/isn't one of the 14/);
    expect(q.etsyRows.get('4100000002')).toMatchObject({ status: 'ready', variant_key: 'canvas-thick-8x24', recipient: expect.objectContaining({ state: 'ID', email: 'contact@shop.test' }) });
  });

  it('skips unpaid, shipped and non-US receipts correctly', async () => {
    const q = queue([receipt([T1], { is_paid: false }), receipt([T2], { receipt_id: 3900000002, is_shipped: true }),
      receipt([tx({}, { transaction_id: 4100000005 })], { receipt_id: 3900000003, country_iso: 'CA', state: 'ON', zip: 'M5V 2T6' })]);
    const r = await q.call({ action: 'etsy-import' });
    expect(r.body).toMatchObject({ queued: 1, held: 1 });
    expect((q.etsyRows.get('4100000005')!.problems as string[]).join()).toMatch(/outside the US/);
  });

  it('holds designs that don’t fit, using the real fonts', async () => {
    // 44 characters is within the builder's limit, but one unbreakable word can't fit the sign's width.
    const rules = ['W'.repeat(LIMITS.rule), ...DEFAULT_RULES.slice(1)];
    const q = queue([receipt([tx({ rules: rules.join('\n') }, { transaction_id: 4100000006 })])]);
    await q.call({ action: 'etsy-import' });
    const row = q.etsyRows.get('4100000006')!;
    expect(row.status).toBe('needs_review');
    expect((row.problems as string[]).join()).toMatch(/Rule 1 is too long/);
  });

  it('requires approval, creates exactly one unpaid Gelato DRAFT per transaction, with the right product and file', async () => {
    const q = queue([receipt([T1, T2])]);
    await q.call({ action: 'etsy-import' });
    expect(q.drafts).toHaveLength(0);
    const ok = await q.call({ action: 'etsy-approve', transaction_id: '4100000002' });
    expect(ok.status).toBe(200);
    expect(q.drafts).toHaveLength(1);
    const d = q.drafts[0];
    expect(d.orderType).toBe('draft');
    expect(d.orderReferenceId).toBe('omc-etsy-tx-4100000002');
    expect(d.items).toEqual([expect.objectContaining({ productUid: variantFor('canvas-thick', '8x24').productUid, quantity: 1 })]);
    expect(d.shippingAddress).toMatchObject({ firstName: 'Jamie', lastName: 'Rivera', state: 'ID', country: 'US' });
    expect(q.artwork[0]).toMatchObject({ purpose: 'sample', personalization: expect.objectContaining({ background: 'espresso', text: 'white', template: 'minimal', customHeading: 'Rules of the Nest' }) });
    expect(q.etsyRows.get('4100000002')).toMatchObject({ status: 'drafted', gelato_order_id: 'gelato-draft-1' });
    expect(q.samples.find((s) => s.external_reference === 'tx-4100000002')).toMatchObject({ channel: 'etsy', status: 'draft' });
    // Second click, re-import, a second tab: still one draft.
    expect((await q.call({ action: 'etsy-approve', transaction_id: '4100000002' })).status).toBe(409);
    await q.call({ action: 'etsy-import' });
    expect((await q.call({ action: 'etsy-approve', transaction_id: '4100000002' })).status).toBe(409);
    expect(q.drafts).toHaveLength(1);
  });

  it('two approvals at once still make one draft (atomic claim + unique reference)', async () => {
    const q = queue([receipt([T1])]);
    await q.call({ action: 'etsy-import' });
    const both = await Promise.all([q.call({ action: 'etsy-approve', transaction_id: '4100000001' }), q.call({ action: 'etsy-approve', transaction_id: '4100000001' })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(q.drafts).toHaveLength(1);
  });

  it('refuses to approve held orders, and an order already entered by hand', async () => {
    const q = queue([receipt([BAD])]);
    await q.call({ action: 'etsy-import' });
    expect((await q.call({ action: 'etsy-approve', transaction_id: '4100000003' })).body.error).toBe('not_ready');
    const manual = queue([receipt([T1])], { manualEtsy: ['3900000001'] });
    await manual.call({ action: 'etsy-import' });
    const r = await manual.call({ action: 'etsy-approve', transaction_id: '4100000001' });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('duplicate_etsy_order');
    expect(manual.drafts).toHaveLength(0);
  });

  it('lets the owner correct a held order, re-validated, before approving', async () => {
    const q = queue([receipt([BAD])]);
    await q.call({ action: 'etsy-import' });
    const bad = await q.call({ action: 'etsy-update', transaction_id: '4100000003', personalization: { template: 'farmhouse', family: 'Anderson', heading: 'our-house-rules', customHeading: '', rules: ['Only one'], background: 'warm-white', text: 'black', material: 'canvas-slim', size: '12x36' } });
    expect(bad.status).toBe(422);
    const fixed = await q.call({ action: 'etsy-update', transaction_id: '4100000003', personalization: parseEtsyTransaction(T1).personalization });
    expect(fixed.body).toMatchObject({ ok: true, status: 'ready' });
    expect(q.etsyRows.get('4100000003')).toMatchObject({ status: 'ready', edited_by: ADMIN.userId });
    expect((await q.call({ action: 'etsy-approve', transaction_id: '4100000003' })).status).toBe(200);
    expect((await q.call({ action: 'etsy-update', transaction_id: '4100000003', personalization: parseEtsyTransaction(T1).personalization })).status).toBe(409);
  });

  it('records a Gelato refusal as failed, without retrying', async () => {
    const q = queue([receipt([T1])], { gelatoFails: true });
    await q.call({ action: 'etsy-import' });
    const r = await q.call({ action: 'etsy-approve', transaction_id: '4100000001' });
    expect(r.status).toBe(502);
    expect(q.etsyRows.get('4100000001')).toMatchObject({ status: 'failed', error_code: 'http_400' });
    expect((await q.call({ action: 'etsy-approve', transaction_id: '4100000001' })).status).toBe(409);
    expect(q.drafts).toHaveLength(1);
  });

  it('cancels only unapproved orders, and the manual Etsy entry refuses a receipt the queue already drafted', async () => {
    const q = queue([receipt([T1, T2])]);
    await q.call({ action: 'etsy-import' });
    expect((await q.call({ action: 'etsy-cancel', transaction_id: '4100000001' })).body.status).toBe('cancelled');
    await q.call({ action: 'etsy-approve', transaction_id: '4100000002' });
    expect((await q.call({ action: 'etsy-cancel', transaction_id: '4100000002' })).status).toBe(409);
    const manual = await q.call({ action: 'sample-draft', etsy_order: '3900000001', personalization: parseEtsyTransaction(T1).personalization,
      recipient: { firstName: 'Jamie', lastName: 'Rivera', addressLine1: '9 Oak Ave', city: 'Boise', state: 'ID', postCode: '83702', email: 'contact@shop.test' } });
    expect(manual.status).toBe(409);
    expect(q.drafts).toHaveLength(1);
  });

  it('serves a proof link for review and lists the queue', async () => {
    const q = queue([receipt([T1])]);
    await q.call({ action: 'etsy-import' });
    const proof = await q.call({ action: 'etsy-proof', transaction_id: '4100000001' });
    expect(proof.status).toBe(200);
    expect(proof.body.proof_url).toMatch(/^https:\/\/db\.test\/sign\/personalized\/house-rules\//);
    const list = await q.call({ action: 'etsy-orders' });
    expect(list.body).toMatchObject({ ok: true, etsy_connected: true });
    expect(list.body.orders).toHaveLength(1);
    expect((await q.call({ action: 'etsy-proof', transaction_id: 'abc' })).status).toBe(404);
  });

  it('treats every transaction from a registered listing as house rules, even with missing answers (held)', async () => {
    const bare = { transaction_id: 4100000020, listing_id: 1800000077, quantity: 1, variations: [{ property_id: 513, formatted_name: 'Size', formatted_value: '8 x 24 in' }] };
    const unregistered = queue([receipt([bare])]);
    expect((await unregistered.call({ action: 'etsy-import' })).body).toMatchObject({ queued: 0, skipped_other_products: 1 });
    const registered = queue([receipt([bare])], { registered: ['1800000077'] });
    expect((await registered.call({ action: 'etsy-import' })).body).toMatchObject({ queued: 1, held: 1 });
    expect((registered.etsyRows.get('4100000020')!.problems as string[]).join()).toMatch(/Color Combination is missing/);
  });

  it('reports the Etsy connection’s granted scopes (read-only)', async () => {
    const r = await queue([]).call({ action: 'etsy-auth' });
    expect(r.body).toMatchObject({ ok: true, shop_id: '29608155', order_import_ready: true, missing_for_order_import: [], refreshed_now: true });
  });

  it('registers the owner’s listing and checks it against the mapping without writing to Etsy', async () => {
    const reads: string[] = [];
    const q = queue([], { etsyGet: (path) => {
      reads.push(path);
      if (path === 'listings/1800000001') return { listing_id: 1800000001, shop_id: 29608155, state: 'draft', title: 'House Rules', url: 'https://www.etsy.com/listing/1800000001' };
      if (path.endsWith('/personalization')) return { personalization_questions: goodQuestions() };
      if (path.endsWith('/inventory')) return { products: goodProducts() };
      throw new Error(path);
    } });
    const r = await q.call({ action: 'etsy-listing-register', listing_id: '1800000001' });
    expect(r.body).toMatchObject({ ok: true, registered: true, check: { ok: true, problems: [] } });
    expect(r.body.check.variants.map((v: { etsy_price_cents: number }) => v.etsy_price_cents)).toEqual([6900, 10900, 8900, 13900]);
    expect(q.listings).toHaveLength(1);
    expect(reads).toEqual(['listings/1800000001', 'listings/1800000001/personalization', 'listings/1800000001/inventory']);
    // Again: updates the check, doesn't duplicate.
    await q.call({ action: 'etsy-listing-register', listing_id: '1800000001' });
    expect(q.listings).toHaveLength(1);
    // A listing from another shop is refused.
    const other = queue([], { etsyGet: () => ({ listing_id: 5, shop_id: 1, state: 'active', title: 'x' }) });
    expect((await other.call({ action: 'etsy-listing-register', listing_id: '5' })).body.error).toBe('listing_not_in_shop');
  });

  it('runs the render check in pages, every case identical through both paths, writing nothing', async () => {
    const q = queue([]);
    let offset: number | null = 0;
    const names: string[] = [];
    while (offset !== null) {
      const r = await q.call({ action: 'etsy-render-check', offset, limit: 12 });
      expect(r.body.ok).toBe(true);
      names.push(...r.body.results.map((x: { name: string }) => x.name));
      offset = r.body.next;
    }
    expect(names).toEqual(etsySelfTestCases().map((c) => c.name));
    expect(q.artwork).toHaveLength(0);
    expect(q.drafts).toHaveLength(0);
  }, 120_000);

  it('has a migration with the guards the handler relies on', () => {
    const sql = readFileSync('supabase/migrations/20261220030000_shop_house_rules_etsy_orders.sql', 'utf8');
    expect(sql).toMatch(/transaction_id text primary key/);
    expect(sql).toMatch(/sample_id uuid unique references public\.shop_poster_samples/);
    expect(sql).toMatch(/revoke all on public\.shop_etsy_house_rules_orders from anon, authenticated/);
    expect(sql).toMatch(/where transaction_id = p_transaction and status = 'ready' and sample_id is null/);
    expect(TEMPLATES).toHaveLength(3);
  });
});
