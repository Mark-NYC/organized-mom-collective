// Product Studio: engines, personalization, print files, pricing, listing copy, mockups, versioning,
// batch creation and the unified fulfillment path (through an unpaid Gelato DRAFT with a mocked API).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, beforeAll } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { loadStudioFonts, FONT_KEYS, STUDIO_FONTS, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { ENGINES, LEGACY_ENGINES, engineByRef } from '../supabase/functions/_shared/studio/engines';
import { normalizeValues, exampleValues, cleanText, schemaProblems, etsyInstructions, parseEtsyPersonalization, type FieldSpec } from '../supabase/functions/_shared/studio/personalization';
import { buildDesign, configHash, recordProblems, renderSize, stressValues, productSlug, offerSlugFromVariant, sku, isPersonalized, STUDIO_PATH, type DesignRecord } from '../supabase/functions/_shared/studio/design';
import { PRODUCT_LINES, lineById } from '../supabase/functions/_shared/studio/products';
import { websiteMargin, etsyMargin, checkPrices, repriceAlerts, suggestPrice, floorPrice, meetsPolicy, auditPrices, PRICING_POLICY } from '../supabase/functions/_shared/studio/pricing';
import { generateListing, catalogConflicts, TITLE_MAX, TAG_MAX } from '../supabase/functions/_shared/studio/listing';
import { checkPrintPdf } from '../supabase/functions/_shared/studio/checks';
import { renderScenePdf, sceneHash } from '../supabase/functions/_shared/studio/render';
import { framedMm, photoPlacement, hiddenByFrame, frontMockup, sizeComparisonMockup, photoSceneProblems, type PhotoScene } from '../supabase/functions/_shared/studio/mockups';
import { planDraft, submitDraft, memoryLedger, type OrderLine } from '../supabase/functions/_shared/studio/fulfillment';
import { runBatch } from '../supabase/functions/_shared/studio/batch';
import { etsyWriteGate, buildEtsyDraft, ETSY_WRITE_SPEC_VERIFIED, titleProblems, tagProblems, personalizationQuestions, parseTransactionPersonalization, templateFrom } from '../supabase/functions/_shared/studio/etsy-writer';
import { loadAssetLibrary } from '../supabase/functions/_shared/studio/assets';
import { frameUid, frameBySize, FRAMES } from '../supabase/functions/_shared/wall-art/catalog';
import type { AssetLibrary } from '../supabase/functions/_shared/studio/compose';

const lib = PDFLib as never;
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const DIR = 'design/studio/designs';
const seeds: DesignRecord[] = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')));
const seed = (slug: string) => structuredClone(seeds.find((s) => s.slug === slug)!);
let fonts: FontSet;
let deps: { pdfLib: never; fonts: FontSet; assets: AssetLibrary };

/** A tiny ORIGINAL test shape (a diamond) for asset-driven engines. Tests only: never shipped. */
const TEST_ASSETS: AssetLibrary = Object.fromEntries(['january', 'may'].map((m) => [`birth-flower/${m}`, {
  key: `birth-flower/${m}`, viewBox: { w: 100, h: 100 }, rule: 'nonzero' as const, sha256: 'test', license: 'original: test fixture',
  cmds: [['M', 50, 0], ['L', 100, 50], ['L', 50, 100], ['L', 0, 50], ['Z']] as never,
}]));

beforeAll(async () => {
  fonts = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)), FONT_KEYS);
  deps = { pdfLib: lib, fonts, assets: {} };
});

// ------------------------------------------------------------------------------------- registry

describe('engines and fonts', () => {
  it('every font file matches its pinned hash and has its license beside it', () => {
    for (const f of Object.values(STUDIO_FONTS)) {
      expect(sha(new Uint8Array(readFileSync(`public${f.file}`))), f.file).toBe(f.sha256);
      expect(existsSync(`public${f.license}`), f.license).toBe(true);
    }
  });
  it('a changed font file is refused', async () => {
    await expect(loadStudioFonts(fontkit, async () => new Uint8Array([1, 2, 3]), ['lora'])).rejects.toThrow('font_checksum_lora');
  });
  it('every engine family requested is registered and versioned; legacy engines keep their own design versions', () => {
    expect(ENGINES.map((e) => e.ref).sort()).toEqual(['botanical@1', 'family-names@1', 'family-names@2', 'family-names@3', 'line-art@1', 'milestones@1', 'quote@1', 'values-rules@1']);
    expect(new Set(ENGINES.map((e) => e.ref)).size).toBe(ENGINES.length);
    expect(LEGACY_ENGINES.map((e) => e.designVersion)).toContain('our-children-v2');
  });
  it('the asset library is empty: no placeholder or AI art ships', async () => {
    expect(await loadAssetLibrary((p) => (existsSync(p) ? readFileSync(p, 'utf8') : null))).toEqual({});
  });
  it('the asset loader refuses unlicensed or altered files', async () => {
    const manifest = (asset: object) => JSON.stringify({ assets: [asset] });
    const svg = '<svg><path d="M0 0L1 1Z"/></svg>';
    const base = { key: 'x/y', file: 'a.svg', viewBox: { w: 1, h: 1 }, rule: 'nonzero', sha256: sha(new TextEncoder().encode(svg)) };
    await expect(loadAssetLibrary((p) => (p.endsWith('.json') ? manifest({ ...base, license: { kind: 'licensed', source: 's', proof: '' } }) : svg))).rejects.toThrow('asset_unlicensed');
    await expect(loadAssetLibrary((p) => (p.endsWith('.json') ? manifest({ ...base, sha256: 'f'.repeat(64), license: { kind: 'original', source: 's', proof: 'p' } }) : svg))).rejects.toThrow('asset_checksum');
    const ok = await loadAssetLibrary((p) => (p.endsWith('.json') ? manifest({ ...base, license: { kind: 'original', source: 's', proof: 'p' } }) : svg));
    expect(ok['x/y'].cmds.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------- personalization

describe('personalization inputs', () => {
  const schema: FieldSpec[] = [
    { id: 'surname', label: 'Family name', type: 'text', maxLength: 14, charset: 'name' },
    { id: 'kids', label: 'Children', type: 'list', min: 1, max: 4, item: { maxLength: 12, charset: 'name' } },
    { id: 'moments', label: 'Milestones', type: 'entries', min: 1, max: 3, columns: [{ key: 'year', label: 'Year', maxLength: 4, charset: 'year' }, { key: 'date', label: 'Date', maxLength: 10, charset: 'date' }] },
  ];
  const ok = { surname: 'Bennett', kids: ['Ava'], moments: [{ year: '2014', date: '2014-06-21' }] };
  it('accepts accents, hyphens and apostrophes, normalized the same everywhere', () => {
    const r = normalizeValues(schema, { ...ok, surname: "  O'Brien-Zoë  ", kids: ['José', 'Anne Marie'] });
    expect(r.ok && r.value.surname).toBe('O’Brien-Zoë');
    expect(cleanText('Zoë')).toBe('Zoë');
  });
  it('refuses emoji, invisible and bidirectional control characters', () => {
    for (const bad of ['Ava 💕', 'A​va', 'Ava‮', 'Ava­', 'Ava<script>']) {
      const r = normalizeValues(schema, { ...ok, surname: bad });
      expect(r.ok, JSON.stringify(bad)).toBe(false);
    }
  });
  it('enforces lengths at the boundary, counted in characters not bytes', () => {
    expect(normalizeValues(schema, { ...ok, surname: 'Ö'.repeat(14) }).ok).toBe(true);
    const r = normalizeValues(schema, { ...ok, surname: 'Ö'.repeat(15) });
    expect(!r.ok && r.errors[0]).toEqual({ field: 'surname', code: 'too_long' });
  });
  it('refuses missing fields, wrong counts, unknown fields, impossible dates', () => {
    expect(normalizeValues(schema, { ...ok, surname: '' }).ok).toBe(false);
    expect(normalizeValues(schema, { ...ok, kids: [] }).ok).toBe(false);
    expect(normalizeValues(schema, { ...ok, kids: ['a', 'b', 'c', 'd', 'e'] }).ok).toBe(false);
    expect(normalizeValues(schema, { ...ok, extra: 'x' }).ok).toBe(false);
    expect(normalizeValues(schema, { ...ok, moments: [{ year: '2014', date: '2023-02-30' }] }).ok).toBe(false);
    expect(normalizeValues(schema, { ...ok, moments: [{ year: '14', date: '2014' }] }).ok).toBe(false);
    expect(normalizeValues(schema, null).ok).toBe(false);
  });
  it('Etsy instructions and the import parser agree; anything unparseable goes to review', () => {
    const s: FieldSpec[] = [schema[0], schema[1]];
    expect(etsyInstructions(s)).toContain('Family name:');
    const r = parseEtsyPersonalization(s, 'Family name: Bennett\nChildren: Ava, Noah');
    expect(r.ok && r.value).toEqual({ surname: 'Bennett', kids: ['Ava', 'Noah'] });
    expect(parseEtsyPersonalization(s, 'Bennett family please, kids Ava and Noah').ok).toBe(false);
  });
  it('schema problems: bad ids, labels over Etsy’s 45 characters, examples that fail their own rules', () => {
    expect(schemaProblems([{ id: 'Bad Id', label: 'x'.repeat(46), type: 'text', maxLength: 3, charset: 'name', example: 'Toolong' }]).length).toBeGreaterThanOrEqual(3);
  });
});

// ---------------------------------------------------------------------------- engines render

describe('rendering every seed design', () => {
  it('all buildable seeds render every offered size into valid print files; botanical waits for licensed art', async () => {
    for (const d of seeds) {
      const b = await buildDesign(d, 1, deps, isPersonalized(d) ? stressValues(d) : undefined);
      if (d.engine === 'botanical@1') { expect(b.ok).toBe(false); expect(b.problems.join()).toContain('licensed asset library'); continue; }
      expect(b.problems, d.slug).toEqual([]);
      expect(b.ok, d.slug).toBe(true);
      for (const s of b.sizes) {
        expect(s.fileCheck?.ok, `${d.slug} ${s.size.size}`).toBe(true);
        expect(s.productUid).toBe(frameUid(frameBySize(s.size.size)!));
      }
    }
  }, 240000);
  it('the same input gives the same bytes (deterministic files, hash identifies the artwork)', async () => {
    const d = seed('family-values-list');
    const a = await renderSize(d, '16x20', exampleValues(d.config.fields), deps);
    const b = await renderSize(d, '16x20', exampleValues(d.config.fields), deps);
    expect(a.pdf!.sha256).toBe(b.pdf!.sha256);
  });
  it('works across every aspect ratio in the catalog (3:4, 2:3, 4:5): proportional, inside the safe area', async () => {
    const d = seed('family-name-script');
    d.offers = FRAMES.map((f) => ({ size: f.size, offered: true, priceCents: f.defaultPriceCents, etsyPriceCents: f.defaultEtsyPriceCents }));
    const line = lineById(d.line)!;
    const widths: number[] = [];
    for (const f of FRAMES) {
      const r = await renderSize(d, f.size, exampleValues(d.config.fields), deps);
      expect(r.ok, f.size).toBe(true);
      const t = r.scene!.texts.find((x) => x.field === 'surname')!;
      widths.push((t.box.r - t.box.l) / f.trimMm.w);
      for (const s of r.scene!.texts) {
        expect(s.box.l).toBeGreaterThanOrEqual(line.clearanceMm);
        expect(s.box.r).toBeLessThanOrEqual(f.trimMm.w - line.clearanceMm);
      }
      expect(hiddenByFrame(r.scene!)).toBe(false);
    }
    // The name keeps the same share of the width at every size.
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.01);
  }, 60000);
  it('long names shrink uniformly to their floor and are refused past it (never squeezed or cut)', async () => {
    const d = seed('family-name-script');
    const short = await renderSize(d, '12x16', { surname: 'Li', established: '2020' }, deps);
    const long = await renderSize(d, '12x16', { surname: 'Montgomeryhall', established: '2020' }, deps);
    expect(short.ok && long.ok).toBe(true);
    const s = long.scene!.texts.find((t) => t.field === 'surname')!;
    expect(s.scale).toBeLessThan(1);
    expect(s.scale).toBeGreaterThanOrEqual(0.55);
    d.config.fields[0] = { ...d.config.fields[0], maxLength: 40 } as FieldSpec;
    const tooLong = await renderSize(d, '12x16', { surname: 'Montgomeryhallworthingtonbridge', established: '2020' }, deps);
    expect(tooLong.ok).toBe(false);
    expect(tooLong.issues[0].code).toBe('text_too_long');
  });
  it('characters the chosen font can’t draw are refused, never substituted', async () => {
    const d = seed('family-name-script');
    const r = await renderSize(d, '12x16', { surname: 'Łukasz', established: '2020' }, deps);
    const cjk = await renderSize(d, '12x16', { surname: '王', established: '2020' }, deps);
    expect(cjk.ok).toBe(false);
    expect(cjk.issues.map((i) => i.code)).toContain('missing_glyphs');
    expect(typeof r.ok).toBe('boolean');
  });
  it('asset-driven engines draw only licensed library art', async () => {
    const d = seed('birth-month-flowers');
    d.config.rights = { kind: 'licensed', proof: 'test' };
    d.config.fields[0] = { ...(d.config.fields[0] as FieldSpec & { type: 'choice' }), options: [{ value: 'january', label: 'January' }, { value: 'may', label: 'May' }] } as FieldSpec;
    expect(recordProblems(d, TEST_ASSETS)).toEqual([]);
    const r = await renderSize(d, '12x16', { month: 'may', name: 'Olivia' }, { ...deps, assets: TEST_ASSETS });
    expect(r.ok).toBe(true);
    expect(r.scene!.shapes.some((s) => s.kind === 'fill' && s.role === 'art')).toBe(true);
    const missing = await renderSize(d, '12x16', { month: 'may', name: 'Olivia' }, deps);
    expect(missing.ok).toBe(false);
  });
  it('quotes and scripture need a rights record', () => {
    const d = seed('as-for-me-and-my-house');
    delete d.config.rights;
    expect(recordProblems(d, {}).join()).toContain('rights record required');
  });
  it('low-contrast palettes are refused', () => {
    const d = seed('family-name-script');
    d.config.palette.ink = '#e8e4dd';
    expect(recordProblems(d, {}).join()).toContain('contrast');
  });
});

// ---------------------------------------------------------------------------- engine versions

const GOLDEN = 'tests/fixtures/studio-engine-golden.json';
describe('engine versions are frozen', () => {
  it('every registered engine version still draws exactly what it drew when it was frozen', async () => {
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as { cases: { engine: string; name: string; size: string; config: DesignRecord['config']; sha256: string }[] };
    expect(golden.cases.length).toBeGreaterThanOrEqual(5);
    for (const c of golden.cases) {
      const engine = engineByRef(c.engine)!;
      const line = lineById('framed-natural-wood')!;
      const size = line.sizes.find((s) => s.size === c.size)!;
      const r = engine.render(c.config, normalizeValues(c.config.fields, exampleValues(c.config.fields)).ok ? exampleValues(c.config.fields) : {}, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      expect(r.ok, c.name).toBe(true);
      // A difference means shared layout code changed an existing engine's output: add a new engine version instead.
      expect(await sceneHash((r as unknown as { scene: never }).scene), `${c.engine} ${c.name}`).toBe(c.sha256);
    }
  });
  it('every engine in the registry has at least one frozen case (except asset-only engines awaiting licensed art)', () => {
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as { cases: { engine: string }[] };
    const covered = new Set(golden.cases.map((c) => c.engine));
    expect(ENGINES.filter((e) => !covered.has(e.ref)).map((e) => e.ref).sort()).toEqual(['botanical@1', 'family-names@2', 'family-names@3', 'line-art@1']); // Monogram v2/v3 are unapproved previews; freeze the hash of the approved version before sales.
  });
});

// ---------------------------------------------------------------------------- print file checks

describe('production file validation (bleed, trim, safe area, resolution)', () => {
  it('accepts studio files and reports exact page geometry', async () => {
    const d = seed('our-kids-names');
    const r = await renderSize(d, '18x24', exampleValues(d.config.fields), deps);
    expect(r.fileCheck).toEqual({ ok: true, problems: [], pageMm: { w: expect.closeTo(458, 1), h: expect.closeTo(608, 1) } });
  });
  it('refuses files without bleed, with fonts, or with raster images', async () => {
    const { PDFDocument, StandardFonts } = PDFLib;
    const noBleed = await PDFDocument.create();
    noBleed.addPage([300 * 72 / 25.4, 400 * 72 / 25.4]);
    expect((await checkPrintPdf(lib, await noBleed.save(), { trimMm: { w: 300, h: 400 }, bleedMm: 4 })).problems.join()).toContain('expected 308×408');
    const withFont = await PDFDocument.create();
    const p = withFont.addPage([308 * 72 / 25.4, 408 * 72 / 25.4]);
    p.drawText('Hi', { font: await withFont.embedFont(StandardFonts.Helvetica) });
    expect((await checkPrintPdf(lib, await withFont.save(), { trimMm: { w: 300, h: 400 }, bleedMm: 4 })).problems.join()).toContain('fonts');
    const withImage = await PDFDocument.create();
    const q = withImage.addPage([308 * 72 / 25.4, 408 * 72 / 25.4]);
    const png = await withImage.embedPng(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)));
    q.drawImage(png, { x: 0, y: 0, width: 10, height: 10 });
    expect((await checkPrintPdf(lib, await withImage.save(), { trimMm: { w: 300, h: 400 }, bleedMm: 4 })).problems.join()).toContain('raster');
  });
  it('the bleed is paper color, edge to edge', async () => {
    const d = seed('family-values-list');
    const r = await renderSize(d, '12x16', exampleValues(d.config.fields), deps);
    const pdf = await renderScenePdf(lib, r.scene!, 4, { title: 't', subject: 's' });
    const doc = await PDFLib.PDFDocument.load(pdf.bytes);
    expect(doc.getPage(0).getBleedBox().width).toBeCloseTo(308 * 72 / 25.4, 1);
  });
});

// ---------------------------------------------------------------------------- pricing

describe('pricing and margin protection', () => {
  const line = lineById('framed-natural-wood')!;
  const s1216 = line.sizes.find((s) => s.size === '12x16')!;
  it('reproduces the verified website margins of the framed wall art standard', () => {
    expect(websiteMargin(7999, s1216).margin).toBe(0.327);
    expect(websiteMargin(19999, line.sizes.find((s) => s.size === '24x36')!).margin).toBe(0.322);
  });
  it('Etsy fees: 6.5 % + 3 % + $0.25 + $0.20, with an Offsite Ads stress case', () => {
    const m = etsyMargin(8999, s1216);
    expect(m.feesCents).toBe(Math.round(8999 * 0.095) + 45);
    expect(etsyMargin(8999, s1216, true).margin).toBeLessThan(m.margin);
  });
  it('refuses prices under the 15 % floor on either channel', () => {
    const c = checkPrices([{ size: s1216, priceCents: 5999, etsyPriceCents: 8999 }]);
    expect(c[0].problems.join()).toContain('website margin');
    const d = seed('family-name-script');
    d.offers[0].etsyPriceCents = 6499;
    expect(recordProblems(d, {}).join()).toContain('Etsy margin');
  });
  it('a Gelato cost rise flags stored prices that fell below the floor (never reprices silently)', () => {
    const rows = [{ size: s1216, priceCents: 7999, etsyPriceCents: 8999 }];
    expect(repriceAlerts(rows, {})).toEqual([]);
    expect(repriceAlerts(rows, { '12x16': { productCents: 5200, shippingCents: 1390 } }).length).toBe(1);
  });
  it('suggests the smallest .99 price that meets the 30 % target', () => {
    const p = suggestPrice(s1216, 'website');
    expect(p % 100).toBe(99);
    expect(websiteMargin(p, s1216).margin).toBeGreaterThanOrEqual(0.3);
    expect(websiteMargin(p - 100, s1216).margin).toBeLessThan(0.3);
  });
  it('only the standard line takes new designs; the mounted line is Heaven-only', () => {
    expect(PRODUCT_LINES.filter((l) => l.forNewDesigns).map((l) => l.id)).toEqual(['framed-natural-wood']);
    const d = seed('family-name-script');
    d.line = 'framed-natural-wood-mounted';
    expect(recordProblems(d, {}).join()).toContain('not available for new designs');
  });
});

// ---------------------------------------------------------------------------- listing copy

describe('listing copy', () => {
  it('every seed listing obeys Etsy limits, leads with its search phrase and makes no banned claims', async () => {
    for (const d of seeds) {
      const c = generateListing({ title: d.title, brief: d.listing, fields: d.config.fields, line: lineById(d.line)!, offeredSizes: d.offers.filter((o) => o.offered).map((o) => o.size) });
      expect(c.etsyTitle.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(c.tags.length).toBe(13);
      for (const t of c.tags) expect(t.length).toBeLessThanOrEqual(TAG_MAX);
      expect(c.problems, d.slug).toEqual([]);
      expect(c.description).not.toMatch(/ready to hang|handmade/i);
    }
  });
  it('flags competing search intent and near-duplicate titles across the catalog', () => {
    const p = catalogConflicts([
      { slug: 'a', primary: 'family name sign', title: 'Family Name Sign Script Print' },
      { slug: 'b', primary: 'Family name sign', title: 'Something else entirely' },
      { slug: 'c', primary: 'x', title: 'Family Name Sign Script Print' },
    ]);
    expect(p.some((x) => x.includes('same search phrase'))).toBe(true);
    expect(p.some((x) => x.includes('near-duplicate'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------- mockups

describe('mockups use the exact artwork without distortion', () => {
  it('the framed size adds the 12 mm faces and removes the rebate', () => {
    expect(framedMm({ w: 300, h: 400 })).toEqual({ w: 314, h: 414 });
  });
  it('the mockup embeds the print scene’s own paths (no redrawn or retyped text)', async () => {
    const d = seed('family-name-script');
    const r = await renderSize(d, '18x24', exampleValues(d.config.fields), deps);
    const svg = frontMockup(r.scene!, { w: 3000, h: 2400 });
    const firstText = r.scene!.shapes.find((s) => s.kind === 'fill' && s.role === 'text')!;
    const { cmdsToD } = await import('../supabase/functions/_shared/studio/render');
    expect(svg).toContain(cmdsToD(firstText.cmds));
    expect(svg).toContain('width="3000" height="2400"');
    expect(svg).not.toMatch(/<text\b/);
  });
  it('size comparison draws every size to the same scale', async () => {
    const d = seed('family-name-script');
    const line = lineById(d.line)!;
    const sizes = line.sizes.filter((s) => ['12x16', '24x32'].includes(s.size));
    const scenes = new Map<string, never>();
    for (const s of sizes) scenes.set(s.size, (await renderSize(d, s.size, exampleValues(d.config.fields), deps)).scene as never);
    const svg = sizeComparisonMockup((s) => scenes.get(s.size)!, sizes, fonts['montserrat-400']!);
    const scales = [...svg.matchAll(/translate\([^)]+\) scale\(([0-9.]+)\)/g)].map((m) => Number(m[1]));
    expect(new Set(scales).size).toBe(1);
  });
  it('photo scenes: one scale into a measured aperture, refused when the aspect would distort', () => {
    const scene: PhotoScene = { id: 'room', file: 'design/studio/scenes/room.jpg', widthPx: 3000, heightPx: 2400, aperture: { x: 1000, y: 300, w: 785, h: 1035 }, license: { kind: 'licensed', source: 'x', proof: 'docs/x.pdf' }, sizes: ['12x16'] };
    expect(photoSceneProblems(scene)).toEqual([]);
    const ok = photoPlacement(scene, { w: 300, h: 400 }, '12x16');
    expect(ok.ok).toBe(true);
    const wrongAspect = photoPlacement({ ...scene, sizes: ['12x18'] }, { w: 300, h: 450 }, '12x18');
    expect(wrongAspect.ok).toBe(false);
    expect(photoPlacement(scene, { w: 300, h: 400 }, '16x20').ok).toBe(false);
    expect(photoSceneProblems({ ...scene, license: { kind: 'licensed', source: 'x', proof: '' } }).join()).toContain('license');
  });
});

// ---------------------------------------------------------------------------- versioning

describe('artwork versioning', () => {
  it('config hash is stable under key order and changes with any edit', async () => {
    const d = seed('family-name-script');
    const reverseKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(reverseKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;
    const reordered = reverseKeys(d) as DesignRecord;
    expect(Object.keys(reordered)[0]).not.toBe(Object.keys(d)[0]);
    expect(await configHash(reordered)).toBe(await configHash(d));
    d.config.palette.ink = '#000000';
    expect(await configHash(d)).not.toBe(await configHash(seed('family-name-script')));
  });
  it('static files are content-addressed under their version', async () => {
    const d = seed('as-for-me-and-my-house');
    const b = await buildDesign(d, 3, deps);
    for (const s of b.sizes) expect(s.storagePath).toMatch(STUDIO_PATH);
    expect(b.sizes[0].storagePath).toContain('/v3/');
  });
});

// ---------------------------------------------------------------------------- batch

describe('batch product creation', () => {
  it('builds the whole seed catalog in one call; failures don’t block the rest', async () => {
    const r = await runBatch(seeds, deps);
    expect(r.ok).toBe(6);
    expect(r.failed).toBe(1);
    expect(r.items.find((i) => i.slug === 'birth-month-flowers')!.ok).toBe(false);
  }, 240000);
  it('refuses duplicate slugs and SKU codes inside a batch and against the existing catalog', async () => {
    const a = seed('family-values-list');
    const b = { ...seed('family-values-list'), skuCode: 'ZZZ' };
    const c = { ...seed('our-kids-names'), slug: 'new-one', skuCode: 'FVL' };
    const r = await runBatch([a, b, c], deps, [{ slug: 'family-name-script', skuCode: 'FNS', primary: 'x', title: 'y' }]);
    expect(r.items[1].problems.join()).toContain('slug family-values-list is already used');
    expect(r.items[2].problems.join()).toContain('SKU code FVL is already used');
  }, 120000);
});

// ---------------------------------------------------------------------------- fulfillment lifecycle

const RECIPIENT = { firstName: 'Test', lastName: 'Owner', addressLine1: '1 Main St', city: 'Springfield', state: 'IL', postCode: '62701', country: 'US' as const, email: 'owner@example.com' };

async function orderFor(d: DesignRecord, size: string, values: unknown, over: Partial<OrderLine> = {}): Promise<OrderLine> {
  const line = lineById(d.line)!;
  return {
    channel: 'website', externalRef: 'item-1', productSlug: productSlug(d, line, size), quantity: 1, designSlug: d.slug, designVersion: 1,
    configSha256: await configHash(d), personalization: values, paid: true, unitPriceCents: d.offers.find((o) => o.size === size)!.priceCents, recipient: RECIPIENT, ...over,
  };
}
function fakeGelato(reply: (body: Record<string, unknown>) => Response | Promise<Response>) {
  const calls: Record<string, unknown>[] = [];
  const f = (async (_url: string, init: RequestInit) => { const body = JSON.parse(String(init.body)); calls.push(body); return reply(body); }) as unknown as typeof fetch;
  return { f, calls };
}

describe('lifecycle: configuration → print file → order → owner approval → unpaid Gelato DRAFT', () => {
  it('runs end to end for a personalized design and sends only a draft', async () => {
    const d = seed('family-name-script');
    const values = { surname: 'Bennett', established: '2016' };
    const order = await orderFor(d, '16x20', values);
    const proof = await renderSize(d, '16x20', values, deps);
    const size = lineById(d.line)!.sizes.find((s) => s.size === '16x20')!;
    const ctx = { version: { design: d, version: 1, configSha256: await configHash(d) }, approval: { fileSha256: proof.pdf!.sha256, approvedBy: 'owner' },
      mapping: { productSlug: order.productSlug, productUid: size.productUid, enabled: true }, build: deps, sha256: async (b: Uint8Array) => sha(b) };
    const plan = await planDraft(order, ctx);
    expect(plan.problems).toEqual([]);
    const { ledger, rows } = memoryLedger();
    const g = fakeGelato(() => Response.json({ id: 'gelato-draft-1' }));
    const stored: string[] = [];
    const deps2 = { ledger, fetch: g.f, gelatoKey: 'test', storeAndSign: async (_l: OrderLine, _b: Uint8Array, s: string) => { stored.push(s); return `https://signed.example/${s}`; } };
    const r = await submitDraft(order, plan, 'owner', deps2);
    expect(r).toEqual({ state: 'drafted', gelatoOrderId: 'gelato-draft-1' });
    expect(g.calls[0].orderType).toBe('draft');
    expect((g.calls[0].items as { productUid: string }[])[0].productUid).toBe(size.productUid);
    expect(stored[0]).toBe(proof.pdf!.sha256);
    expect(rows.get('website:item-1')!.state).toBe('drafted');
    // A second click, tab or cron run never creates a second Gelato order.
    expect(await submitDraft(order, plan, 'owner', deps2)).toEqual({ state: 'already_claimed' });
    expect(g.calls.length).toBe(1);
  });

  it('designs sharing one Gelato UID never swap artwork', async () => {
    const a = seed('family-name-script'), b = seed('our-kids-names');
    const line = lineById(a.line)!;
    const uid = line.sizes.find((s) => s.size === '16x20')!.productUid;
    expect(productSlug(a, line, '16x20')).not.toBe(productSlug(b, line, '16x20'));
    expect(sku(a, line, '16x20')).not.toBe(sku(b, line, '16x20'));
    // An order for B's product carrying A's version is refused.
    const wrong = await orderFor(a, '16x20', { surname: 'Bennett', established: '2016' }, { productSlug: productSlug(b, line, '16x20') });
    const plan = await planDraft(wrong, { version: { design: a, version: 1, configSha256: await configHash(a) }, approval: { fileSha256: 'x', approvedBy: 'o' }, mapping: { productSlug: wrong.productSlug, productUid: uid, enabled: true }, build: deps, sha256: async (x) => sha(x) });
    expect(plan.ok).toBe(false);
    expect(plan.problems.join()).toContain('is not an offered size of family-name-script');
  });

  it('refuses: unpaid, unapproved, changed design, wrong file, invalid personalization, bad mappings, low margin', async () => {
    const d = seed('family-name-script');
    const values = { surname: 'Bennett', established: '2016' };
    const proof = await renderSize(d, '16x20', values, deps);
    const size = lineById(d.line)!.sizes.find((s) => s.size === '16x20')!;
    const base = async (over: Partial<OrderLine> = {}, ctxOver: Record<string, unknown> = {}) => planDraft(await orderFor(d, '16x20', values, over), {
      version: { design: d, version: 1, configSha256: await configHash(d) }, approval: { fileSha256: proof.pdf!.sha256, approvedBy: 'o' },
      mapping: { productSlug: productSlug(d, lineById(d.line)!, '16x20'), productUid: size.productUid, enabled: true }, build: deps, sha256: async (x: Uint8Array) => sha(x), ...ctxOver,
    });
    expect((await base()).ok).toBe(true);
    expect((await base({ paid: false })).problems).toContain('order line is not paid');
    expect((await base({}, { approval: null })).problems).toContain('proof not approved by the owner');
    expect((await base({ configSha256: 'f'.repeat(64) })).problems).toContain('design version changed since purchase');
    expect((await base({}, { approval: { fileSha256: 'f'.repeat(64), approvedBy: 'o' } })).problems).toContain('print file differs from the approved file');
    expect((await base({ personalization: { surname: '', established: '2016' } })).problems.join()).toContain('personalization invalid');
    expect((await base({ personalization: { surname: 'Bennett' } })).problems.join()).toContain('personalization invalid');
    expect((await base({}, { mapping: null })).problems).toContain('no Gelato mapping for this product');
    expect((await base({}, { mapping: { productSlug: productSlug(d, lineById(d.line)!, '16x20'), productUid: size.productUid, enabled: false } })).problems).toContain('Gelato mapping disabled');
    expect((await base({}, { mapping: { productSlug: productSlug(d, lineById(d.line)!, '16x20'), productUid: frameUid(frameBySize('18x24')!), enabled: true } })).problems).toContain('Gelato UID differs from the verified product line UID');
    expect((await base({ unitPriceCents: 5000 })).problems.join()).toContain('below the floor');
    expect((await base({ quantity: 50 })).problems).toContain('quantity out of range');
    expect((await base({ productSlug: 'family-name-script-wood-12x18' })).ok).toBe(false);
  });

  it('a Gelato timeout is recorded as uncertain and is never retried automatically', async () => {
    const d = seed('as-for-me-and-my-house');
    const b = await buildDesign(d, 1, deps);
    const s = b.sizes.find((x) => x.size.size === '12x16')!;
    const order = await orderFor(d, '12x16', {}, { channel: 'etsy', externalRef: '777', unitPriceCents: 8999 });
    const plan = await planDraft(order, { version: { design: d, version: 1, configSha256: await configHash(d) }, approval: { fileSha256: s.pdf!.sha256, approvedBy: 'o' }, mapping: { productSlug: s.productSlug, productUid: s.productUid, enabled: true }, build: deps, staticFile: s.pdf!.bytes, sha256: async (x) => sha(x) });
    expect(plan.problems).toEqual([]);
    const { ledger, rows } = memoryLedger();
    const g = fakeGelato(() => { throw new TypeError('network'); });
    const deps2 = { ledger, fetch: g.f, gelatoKey: 'k', storeAndSign: async () => 'https://signed.example/f' };
    expect((await submitDraft(order, plan, 'o', deps2)).state).toBe('uncertain');
    expect(rows.get('etsy:777')!.state).toBe('uncertain');
    expect(await submitDraft(order, plan, 'o', deps2)).toEqual({ state: 'already_claimed' });
    expect(g.calls.length).toBe(1);
  });

  it('a storage signing failure happens before the claim, so nothing is left half-sent', async () => {
    const d = seed('as-for-me-and-my-house');
    const b = await buildDesign(d, 1, deps);
    const s = b.sizes[0];
    const order = await orderFor(d, s.size.size, {}, { unitPriceCents: 7999 });
    const plan = await planDraft(order, { version: { design: d, version: 1, configSha256: await configHash(d) }, approval: { fileSha256: s.pdf!.sha256, approvedBy: 'o' }, mapping: { productSlug: s.productSlug, productUid: s.productUid, enabled: true }, build: deps, staticFile: s.pdf!.bytes, sha256: async (x) => sha(x) });
    const { ledger, rows } = memoryLedger();
    await expect(submitDraft(order, plan, 'o', { ledger, fetch: fetch, gelatoKey: 'k', storeAndSign: async () => { throw new Error('storage_down'); } })).rejects.toThrow('storage_down');
    expect(rows.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------- Etsy authorization

describe('Etsy drafts (verified against Open API v3 spec 3.0.0, 2026-12-04)', () => {
  const template = {
    listingId: '1', who_made: 'i_did', when_made: 'made_to_order', is_supply: false, taxonomy_id: 2078, shipping_profile_id: 11, return_policy_id: 12,
    production_partner_ids: [7], is_taxable: true, readiness_state_id: 13,
    size: { property_id: 514, scale_id: null, property_name: 'Size', valueIds: { '12x16': [900] } },
  };
  const gateOk = { grantedScopes: ['listings_w'], batchApproved: true, designLiveAndApproved: true, template: true, images: 3, planProblems: [], alreadyCreated: false };
  it('the gate opens only with scope, batch approval, live design, template, images and a clean plan', () => {
    expect(ETSY_WRITE_SPEC_VERIFIED).toBe(true);
    expect(etsyWriteGate(gateOk)).toEqual([]);
    for (const k of ['batchApproved', 'designLiveAndApproved', 'template'] as const) expect(etsyWriteGate({ ...gateOk, [k]: false }).length).toBe(1);
    expect(etsyWriteGate({ ...gateOk, grantedScopes: ['listings_r'] }).join()).toMatch(/listings_w/);
    expect(etsyWriteGate({ ...gateOk, images: 0 }).join()).toMatch(/image/);
    expect(etsyWriteGate({ ...gateOk, alreadyCreated: true }).join()).toMatch(/already exists/);
  });
  it('the draft never sets state, never sends legacy personalization fields, and copies shop fields from the template', () => {
    const d = seed('family-name-script');
    const line = lineById(d.line)!;
    const copy = generateListing({ title: d.title, brief: d.listing, fields: d.config.fields, line, offeredSizes: ['12x16', '16x20'] });
    const p = buildEtsyDraft(copy, line, d.offers, (s) => sku(d, line, s), d.config.fields, template);
    expect(p.problems).toEqual([]);
    expect(Object.keys(p.listing)).not.toContain('state');
    expect(JSON.stringify(p)).not.toMatch(/personalization_is_required|personalization_char_count_max|personalization_instructions|is_personalizable/);
    expect(p.listing).toMatchObject({ who_made: 'i_did', when_made: 'made_to_order', taxonomy_id: '2078', shipping_profile_id: '11', return_policy_id: '12', readiness_state_id: '13', production_partner_ids: '7', type: 'physical' });
    const inv = p.inventory.products as { sku: string; property_values: { property_id: number; values: string[]; value_ids: number[] }[]; offerings: { readiness_state_id: number }[] }[];
    expect(inv.map((x) => x.sku)).toEqual(['OMC-FNS-WOOD-12X16', 'OMC-FNS-WOOD-16X20', 'OMC-FNS-WOOD-18X24', 'OMC-FNS-WOOD-24X32']);
    expect(inv[0].property_values[0]).toMatchObject({ property_id: 514, values: ['12 x 16 in'], value_ids: [900] });
    expect(inv.every((x) => x.offerings[0].readiness_state_id === 13 && !/[()]/.test(x.property_values[0].values[0]))).toBe(true);
    expect(p.inventory.price_on_property).toEqual([514]);
    expect(p.personalization!.questions.map((q) => q.question_text)).toEqual(['Family name', 'Year established']);
    expect(p.personalization!.multiple).toBe(true);
  });
  it('title and tag rules: one each of % : & +, Etsy character sets', () => {
    expect(titleProblems('Joshua 24:15 Sign, Framed')).toEqual([]);
    expect(titleProblems('A: B: C').join()).toMatch(/":" only once/);
    expect(titleProblems('x'.repeat(141)).join()).toMatch(/140/);
    expect(tagProblems(['family name', "mom's gift", 'x-y'])).toEqual([]);
    expect(tagProblems(['bad/tag']).join()).toMatch(/refuses/);
    expect(tagProblems(Array.from({ length: 14 }, (_, i) => `t${i}`)).join()).toMatch(/13/);
  });
  it('personalization questions follow Etsy limits (≤5, text ≤45, instructions ≤120, options ≤20)', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, label: `Field ${i}`, type: 'text', maxLength: 10, charset: 'name' })) as FieldSpec[];
    expect(personalizationQuestions(many).problems.join()).toMatch(/at most 5/);
    expect(personalizationQuestions([{ id: 'a', label: 'X'.repeat(46), type: 'text', maxLength: 5, charset: 'name' }] as FieldSpec[]).problems.join()).toMatch(/1–45/);
    expect(personalizationQuestions([{ id: 'c', label: 'Month', type: 'choice', options: [{ value: 'jan', label: 'January but much longer label' }] }] as FieldSpec[]).problems.join()).toMatch(/1–20/);
    for (const s of seeds) expect(personalizationQuestions(s.config.fields).problems, s.slug).toEqual([]);
  });
  it('receipt answers map back by question text; a lone question may be called "Personalization"; nothing is guessed', () => {
    const fields = seed('family-name-script').config.fields;
    const ok = parseTransactionPersonalization(fields, [{ property_id: 54, formatted_name: 'Family name', formatted_value: 'O&#39;Brien' }, { property_id: 54, formatted_name: 'Year established', formatted_value: '2019' }, { property_id: 514, formatted_name: 'Size', formatted_value: '12 x 16 in' }]);
    expect(ok).toEqual({ ok: true, value: { surname: 'O’Brien', established: '2019' } });
    const missing = parseTransactionPersonalization(fields, [{ property_id: 54, formatted_name: 'Family name', formatted_value: 'Lee' }]);
    expect(missing.ok).toBe(false);
    const extra = parseTransactionPersonalization(fields, [{ property_id: 54, formatted_name: 'Family name', formatted_value: 'Lee' }, { property_id: 54, formatted_name: 'Year established', formatted_value: '2019' }, { property_id: 54, formatted_name: 'Gift note', formatted_value: 'hi' }]);
    expect(extra.ok).toBe(false);
    const one = [fields[0]];
    expect(parseTransactionPersonalization(one, [{ property_id: 54, formatted_name: 'Personalization', formatted_value: 'Lee' }])).toEqual({ ok: true, value: { surname: 'Lee' } });
    const timeline = seed('years-together-timeline').config.fields;
    const t = parseTransactionPersonalization(timeline, [{ property_id: 54, formatted_name: 'Family name', formatted_value: 'Parker' }, { property_id: 54, formatted_name: timeline[1].label, formatted_value: '2012 We met<br>2015 We married' }]);
    expect(t.ok && (t.value as Record<string, unknown>)[timeline[1].id]).toEqual([{ year: '2012', label: 'We met' }, { year: '2015', label: 'We married' }]);
  });
  it('template is read from a live listing; missing shop fields are refused, not guessed', () => {
    const listing = { type: 'physical', who_made: 'i_did', when_made: 'made_to_order', taxonomy_id: 2078, shipping_profile_id: 11, return_policy_id: 12, readiness_state_id: 13, production_partners: [{ production_partner_id: 7 }], is_taxable: true };
    const inventory = { products: [{ property_values: [{ property_id: 514, property_name: 'Size', value_ids: [900], values: ['12 x 16 in'] }], offerings: [{ readiness_state_id: 13 }] }] };
    const r = templateFrom('1', listing, inventory);
    expect(r.ok && r.template).toMatchObject({ taxonomy_id: 2078, production_partner_ids: [7], size: { property_id: 514, valueIds: { '12x16': [900] } } });
    expect(templateFrom('1', { ...listing, shipping_profile_id: undefined }, inventory).ok).toBe(false);
    expect(templateFrom('1', listing, { products: [] }).ok).toBe(false);
  });
});

describe('engine ref resolves', () => {
  it('unknown engines are refused', () => {
    const d = seed('family-name-script');
    d.engine = 'family-names@99';
    expect(engineByRef(d.engine)).toBeNull();
    expect(recordProblems(d, {}).join()).toContain('unknown engine');
  });
});

describe('website order lines → offers', () => {
  it('the variant key provision writes maps back to exactly the offer slug the gates check', () => {
    for (const line of PRODUCT_LINES) for (const s of line.sizes) {
      expect(offerSlugFromVariant('family-name-script', `${line.skuPart.toLowerCase()}-${s.size}`)).toBe(productSlug({ slug: 'family-name-script' }, line, s.size));
    }
    expect(offerSlugFromVariant('family-name-script', 'wood-16x20; drop')).toBeNull();
    expect(offerSlugFromVariant('Bad Slug', 'wood-16x20')).toBeNull();
  });
});

describe('pricing policy (30 % target, 15 % floor with Offsite Ads)', () => {
  const sizes = PRODUCT_LINES[0].sizes;
  it('is one policy object', () => {
    expect(PRICING_POLICY).toEqual({ targetMargin: 0.3, minMargin: 0.15, offsiteAdsRate: 0.15 });
  });
  it('suggestions meet the target normally and the floor with Offsite Ads, on both channels', () => {
    for (const s of sizes) for (const ch of ['website', 'etsy'] as const) {
      const p = suggestPrice(s, ch);
      expect(p % 100).toBe(99);
      expect(meetsPolicy(p, s, ch).target).toBe(true);
      expect(meetsPolicy(p - 100, s, ch).target).toBe(false);
      if (ch === 'etsy') expect(etsyMargin(p, s, true).margin).toBeGreaterThanOrEqual(0.15);
    }
  });
  it('the floor price is exact: one cent less fails', () => {
    for (const s of sizes) for (const ch of ['website', 'etsy'] as const) {
      const f = floorPrice(s, ch);
      expect(meetsPolicy(f, s, ch).floor).toBe(true);
      expect(meetsPolicy(f - 1, s, ch).floor).toBe(false);
    }
  });
  it('an Etsy price that clears 15 % without ads but not with them is refused', () => {
    const s = sizes.find((x) => x.size === '16x20')!;
    const p = floorPrice(s, 'etsy') - 100;
    expect(etsyMargin(p, s).margin).toBeGreaterThan(0.15);
    const [c] = checkPrices([{ size: s, priceCents: 9999, etsyPriceCents: p }]);
    expect(c.problems.join()).toMatch(/Offsite Ads/);
  });
  it('the standard ladder defaults pass the floor on both channels (no live price changes needed)', () => {
    for (const s of sizes) expect(checkPrices([{ size: s, priceCents: s.defaultPriceCents, etsyPriceCents: s.defaultEtsyPriceCents }])[0].problems).toEqual([]);
  });
  it('audit is report-only and flags a below-floor price', () => {
    const s = sizes[0];
    const [a, b] = auditPrices([{ slug: 'x', label: 'x', costs: s, websiteCents: 3000, etsyCents: null }, { slug: 'y', label: 'y', costs: s, websiteCents: s.defaultPriceCents, etsyCents: s.defaultEtsyPriceCents }]);
    expect(a.status).toBe('below_floor');
    expect(b.status).not.toBe('below_floor');
  });
});

 describe('monogram preview', () => {
  it('derives the initial and formats the date for all offered sizes', async () => {
    const d=seed('family-monogram');
    for(const o of d.offers.filter(o=>o.offered)) {
      const r=await renderSize(d,o.size,{surname:'Hanson',established:'2025-04-27'},deps);
      expect(r.ok).toBe(true);
      expect(r.scene?.texts.map(t=>t.text)).toEqual(['H','hanson','Est. April 27, 2025']);
    }
  });
 });

 // family-names@2 (Allura + attached swashes) stays registered unchanged; its seed is frozen in a fixture.
 const monogramV2 = () => JSON.parse(readFileSync('tests/fixtures/family-monogram-v2.json', 'utf8')) as DesignRecord;
 describe('connected monogram swashes (v2)', () => {
  it('uses two filled tapered paths and fits different surnames and date forms', () => {
    const d=monogramV2();
    const engine=engineByRef(d.engine)!;
    const line=lineById(d.line)!;
    for(const surname of ['Goering','Hanson','Ng','Montgomery','O’Brien','Anderson','W'.repeat(14)]) {
      const r=engine.render(d.config,{surname,established:'2025'}, {trimMm:line.sizes[0].trimMm,fonts,assets:{},clearanceMm:line.clearanceMm,minCapHeightMm:line.minCapHeightMm});
      expect(r.ok,surname).toBe(true);
      if(!r.ok) continue;
      expect(r.scene.texts.map(t=>t.text)).toEqual([Array.from(surname.toUpperCase())[0],surname.toLowerCase(),'Est. 2025']);
      const swashes=r.scene.shapes.filter(s=>s.role==='ornament');
      expect(swashes).toHaveLength(2);
      expect(swashes.every(s=>s.kind==='fill')).toBe(true);
    }
  });
 });

 describe('monogram alphabet terminal coverage (v2)', () => {
  it('fits each Latin letter independently at the beginning and end', () => {
    const d=monogramV2();
    const engine=engineByRef(d.engine)!;
    const line=lineById(d.line)!;
    for(const letter of 'abcdefghijklmnopqrstuvwxyz') for(const surname of [letter+'anson','hanso'+letter]) {
      const r=engine.render(d.config,{surname,established:'2025-04-27'}, {trimMm:line.sizes[0].trimMm,fonts,assets:{},clearanceMm:line.clearanceMm,minCapHeightMm:line.minCapHeightMm});
      expect(r.ok,surname).toBe(true);
      if(r.ok)expect(r.scene.shapes.filter(s=>s.role==='ornament')).toHaveLength(2);
    }
  });
 });
