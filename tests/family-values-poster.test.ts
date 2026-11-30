import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  DEFAULT_VALUES, FONTS, inkExtentMm, layoutDesign, LIMITS, normalizePersonalization, PAIRINGS, SAFE_MARGIN_MM,
  SIZES, VARIANTS, type FontKey, type Personalization, type SizeKey,
} from '../supabase/functions/_shared/family-values/design';
import { fontkitMeasurer, loadFonts, renderPosterPdf, type Fontkit, type PdfLib } from '../supabase/functions/_shared/family-values/pdf';
import { createArtworkHandler } from '../supabase/functions/_shared/family-values/artwork-handler';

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

describe('Gelato variants', () => {
  it('maps the six verified US product UIDs (Classic Matte 170 gsm, portrait, metric paper)', () => {
    expect(VARIANTS.map((v) => [v.key, v.productUid, v.priceCents])).toEqual([
      ['12x16-natural-wood', 'wall_hanging_poster_310-mm_natural-wood_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['12x16-black', 'wall_hanging_poster_310-mm_black_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['12x16-white', 'wall_hanging_poster_310-mm_white_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver', 4499],
      ['18x24-natural-wood', 'wall_hanging_poster_450-mm_natural-wood_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 4999],
      ['18x24-black', 'wall_hanging_poster_450-mm_black_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 4999],
      ['18x24-white', 'wall_hanging_poster_450-mm_white_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver', 4999],
    ]);
  });
  it('matches the migration that seeds the disabled mappings', () => {
    const sql = readFileSync('supabase/migrations/20261217000000_shop_family_values_poster.sql', 'utf8');
    for (const v of VARIANTS) expect(sql).toContain(`'${v.key}'`), expect(sql).toContain(`'${v.productUid}'`);
    expect(sql).toMatch(/4499, '\[\]', false, 0,/); // product inactive, no stock
    expect(sql).not.toMatch(/enabled\s*=\s*true/);
    expect(sql).not.toContain('family-schedule-calendar-2027');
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
    const bad = normalizePersonalization({ ...base, family: 'Smith 🏡', values: base.values.slice(0, 5), established: '20', pairing: 'x', size: '24x36', hanger: 'gold' });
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
    expect(run('closing').baseline).toBe(583);
    expect(layoutDesign({ ...base, established: '2020' }, m).runs.at(-1)!.text).toBe('ESTABLISHED 2020');
  });
});

describe('print PDF', () => {
  it('is one page at trim + 3 mm bleed with a TrimBox, and deterministic', async () => {
    for (const size of ['12x16', '18x24'] as const) {
      const a = await renderPosterPdf(lib, fonts, { ...base, size });
      const b = await renderPosterPdf(lib, fonts, { ...base, size });
      expect(a.sha256).toBe(b.sha256);
      const doc = await PDFLib.PDFDocument.load(a.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      const pt = (mm: number) => (mm * 72) / 25.4;
      expect(page.getWidth()).toBeCloseTo(pt(SIZES[size].trimMm.w + 6), 2);
      expect(page.getHeight()).toBeCloseTo(pt(SIZES[size].trimMm.h + 6), 2);
      const trim = page.getTrimBox();
      expect([trim.x, trim.width, trim.height].map((n) => +n.toFixed(2))).toEqual([+pt(3).toFixed(2), +pt(SIZES[size].trimMm.w).toFixed(2), +pt(SIZES[size].trimMm.h).toFixed(2)]);
    }
  });
  it('draws text as outlines (no embedded fonts, words not in the file)', async () => {
    const { bytes } = await renderPosterPdf(lib, fonts, { ...base, family: 'Zebulon' });
    const raw = Buffer.from(bytes).toString('latin1');
    expect(raw).not.toContain('/FontFile');
    expect(raw).not.toContain('Zebulon');
  });
  it('changes with every design choice', async () => {
    const hashes = new Set<string>();
    for (const pairing of PAIRINGS) hashes.add((await renderPosterPdf(lib, fonts, { ...base, pairing: pairing.id })).sha256);
    hashes.add((await renderPosterPdf(lib, fonts, { ...base, established: '2019' })).sha256);
    expect(hashes.size).toBe(PAIRINGS.length + 1);
  });
});

describe('artwork handler', () => {
  function setup(authorized = true) {
    const uploads: { path: string; size: number }[] = [];
    const rows: Record<string, unknown>[] = [];
    const handler = createArtworkHandler({
      authorized: async () => authorized, pdfLib: lib, fontkit: fontkit as unknown as Fontkit,
      fontBytes: async (k) => fontFile(k),
      findVariant: async (key) => (VARIANTS.some((v) => v.key === key)
        ? { id: '11111111-1111-4111-8111-111111111111', product_id: '22222222-2222-4222-8222-222222222222', variant_key: key, gelato_product_uid: VARIANTS.find((v) => v.key === key)!.productUid, enabled: false }
        : null),
      upload: async (path, bytes) => { uploads.push({ path, size: bytes.length }); },
      insertArtwork: async (row) => { rows.push(row); },
      newId: () => '33333333-3333-4333-8333-333333333333',
    });
    const call = (body: unknown) => handler(new Request('https://x/fn', { method: 'POST', body: JSON.stringify(body) }));
    return { call, uploads, rows };
  }
  it('refuses callers who are not shop admins', async () => {
    const { call, uploads } = setup(false);
    expect((await call({ action: 'render', personalization: base })).status).toBe(403);
    expect(uploads).toHaveLength(0);
  });
  it('rejects invalid designs before rendering', async () => {
    const { call, uploads } = setup();
    const r = await call({ action: 'render', personalization: { ...base, family: '' } });
    expect(r.status).toBe(422);
    expect(uploads).toHaveLength(0);
  });
  it('stores the PDF privately and returns no URL or customer words', async () => {
    const { call, uploads, rows } = setup();
    const r = await call({ action: 'render', personalization: { ...base, size: '12x16', hanger: 'black' } });
    expect(r.status).toBe(200);
    const body = await r.json();
    const text = JSON.stringify(body);
    expect(text).not.toContain('Anderson');
    expect(text).not.toMatch(/https?:\/\//);
    expect(body.gelato_item_preview.productUid).toBe(VARIANTS.find((v) => v.key === '12x16-black')!.productUid);
    expect(body.variant_enabled).toBe(false);
    expect(uploads).toEqual([{ path: 'personalized/family-values/33333333-3333-4333-8333-333333333333.pdf', size: body.byte_size }]);
    expect(rows[0]).toMatchObject({ storage_object_path: uploads[0].path, sha256: body.sha256, order_item_id: null });
  });
});
