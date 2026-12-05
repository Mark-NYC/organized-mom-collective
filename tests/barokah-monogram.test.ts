import { palettes } from '../supabase/functions/_shared/family-years/palettes';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import * as PDFLib from 'pdf-lib';
import { loadStudioFonts, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import { lineById } from '../supabase/functions/_shared/studio/products';
import { monogramInitial, scriptText, establishedLabel } from '../supabase/functions/_shared/studio/monogram-v3';
import { normalizeValues } from '../supabase/functions/_shared/studio/personalization';
import { shapeLine } from '../supabase/functions/_shared/studio/scene';
import { renderSize, type DesignRecord } from '../supabase/functions/_shared/studio/design';
import { hiddenByFrame } from '../supabase/functions/_shared/studio/mockups';
import { renderSceneSvg } from '../supabase/functions/_shared/studio/render';
let fonts: FontSet;
beforeAll(async () => {
  fonts = await loadStudioFonts(fontkit, async (file) => new Uint8Array(readFileSync(`public${file}`)),
    ['barokah', 'libre-baskerville', 'cormorant-garamond']);
});

const seed = () => JSON.parse(readFileSync('design/studio/designs/family-monogram.json', 'utf8')) as DesignRecord;
const SURNAMES = ['Goering', 'Hanson', 'Anderson', 'Bennett', 'Montgomery', 'Smith', 'Williams', 'Ng', 'O’Brien', 'Rodriguez',
  'Li', 'Hollingsworth', 'Quigley', 'Muñoz', 'Müller', 'Smith-Jones', 'Van der Berg', "D'Angelo", 'W'.repeat(14)];

describe('family-names@3 monogram', () => {
  it('the preview design uses engine v3 with Barokah; v2 stays registered', () => {
    const d = seed();
    expect(d.engine).toBe('family-names@3');
    expect(engineByRef('family-names@2')).not.toBeNull();
    expect(engineByRef('family-names@3')!.problems(d.config, {})).toEqual([]);
  });
  it('renders every test surname at every framed size, with no attached ornament paths', () => {
    const d = seed();
    const engine = engineByRef(d.engine)!;
    const line = lineById(d.line)!;
    for (const size of line.sizes) for (const surname of SURNAMES) for (const established of ['2025-04-27', '2019']) {
      const r = engine.render(d.config, { surname, established }, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      expect(r.ok, `${size.size} ${surname} ${JSON.stringify(r.ok ? '' : r.issues)}`).toBe(true);
      if (!r.ok) continue;
      expect(r.scene.shapes.every((s) => s.role === 'text' && s.kind === 'fill')).toBe(true);
      expect(r.scene.texts.map((t) => t.text)).toEqual([monogramInitial(surname), scriptText(surname), `Est. ${establishedLabel(established)}`]);
    }
  });
  it('matches the Hanson reference positions and carries both swashes past the bleed', async () => {
    const out = await renderSize(seed(), '18x24', { surname: 'Hanson', established: '2025-04-27' }, { pdfLib: PDFLib as never, fonts, assets: {} });
    expect(out.ok).toBe(true);
    expect(out.fileCheck?.ok).toBe(true);
    const { trimMm: { w, h }, texts } = out.scene!;
    expect(hiddenByFrame(out.scene!)).toBe(false);
    const [initial, surname, date] = texts.map((text) => text.box!);
    expect(initial.t / h).toBeCloseTo(0.133, 3);
    expect(initial.b / h).toBeCloseTo(0.595, 3);
    expect((initial.r - initial.l) / w).toBeCloseTo(0.75, 2);
    expect(surname.t / h).toBeCloseTo(0.65, 2);
    expect(surname.b / h).toBeCloseTo(0.79, 2);
    expect(surname.l).toBeLessThan(-lineById(seed().line)!.bleedMm);
    expect(surname.r).toBeGreaterThan(w + lineById(seed().line)!.bleedMm);
    expect(date.t / h).toBeCloseTo(0.855, 3);
    expect((date.r - date.l) / w).toBeCloseTo(0.475, 2);
  });

  it('keeps Classic swashes inside the trim and defaults earlier inputs to Edge-to-Edge', async () => {
    const d = seed();
    const schema = engineByRef(d.engine)!.schema(d.config);
    const values = { surname: 'Hanson', established: '2025-04-27' };
    expect(normalizeValues(schema, values)).toEqual({ ok: true, value: { ...values, layout: 'edge-to-edge', palette: 'black-white' } });
    expect(normalizeValues(schema, { ...values, layout: 'other' }).ok).toBe(false);
    for (const size of lineById(d.line)!.sizes) {
      const out = await renderSize(d, size.size, { ...values, layout: 'classic' }, { pdfLib: PDFLib as never, fonts, assets: {} });
      expect(out.ok, size.size).toBe(true);
      expect(out.fileCheck?.ok).toBe(true);
      const { l, r } = out.scene!.texts[1].box!;
      const inset = lineById(d.line)!.clearanceMm + size.trimMm.w * 0.022;
      expect(l).toBeCloseTo(inset, 2);
      expect(r).toBeCloseTo(size.trimMm.w - inset, 2);
      const [initial, surname, date] = out.scene!.texts.map(text => text.box!);
      expect((initial.b - initial.t) / size.trimMm.h).toBeCloseTo(0.37, 1);
      expect((surname.b - surname.t) / size.trimMm.h).toBeLessThan(0.135);
      expect(date.t / size.trimMm.h).toBeLessThan(0.82);
      expect(out.scene!.shapes[1]).not.toHaveProperty('sideBleed');
    }
  });

  it('uses the timeline names and exact paper and ink colors in both print layouts', async () => {
    const d = seed();
    const schema = engineByRef(d.engine)!.schema(d.config);
    const color = schema.find(field => field.id === 'palette');
    expect(color?.type).toBe('choice');
    if (color?.type !== 'choice') throw new Error('Missing color choices');
    expect(color.options).toEqual([
      { value: 'black-white', label: 'Black & White' },
      ...Object.entries(palettes).map(([value, palette]) => ({ value, label: palette.label })),
    ]);
    for (const [palette, { paper, ink }] of Object.entries(palettes)) {
      for (const layout of ['classic', 'edge-to-edge']) {
        const out = await renderSize(d, '12x16', { surname: 'Hanson', established: '2025-04-27', layout, palette }, { pdfLib: PDFLib as never, fonts, assets: {} });
        expect(out.ok, `${layout} ${palette}`).toBe(true);
        expect(out.fileCheck?.ok).toBe(true);
        expect(out.scene!.paper).toBe(paper);
        expect(out.scene!.shapes.every(shape => shape.color === ink)).toBe(true);
      }
    }
  });

  it('preview and print draw identical outlines: the PDF is built from the same Scene as the preview SVG', async () => {
    const d = seed();
    const out = await renderSize(d, '18x24', { surname: 'Goering', established: '2025-04-27' }, { pdfLib: PDFLib as never, fonts, assets: {} });
    expect(out.ok).toBe(true);
    expect(out.fileCheck?.ok).toBe(true);
    // The preview and PDF share the two endpoint alternates and the ordinary middle lettering.
    const scene = out.scene!;
    const shape = scene.shapes[1];
    const barokah = fonts.barokah!;
    const entry = shapeLine(barokah, 'g', 1, 0, ['salt']);
    const middle = shapeLine(barokah, 'oerin', 1);
    const exit = shapeLine(barokah, 'g', 1, 0, ['swsh']);
    const plain = shapeLine(barokah, 'g', 1);
    expect(entry.ink!.l).toBeLessThan(plain.ink!.l);
    expect(exit.ink!.r).toBeGreaterThan(plain.ink!.r);
    expect(shape.cmds).toHaveLength(entry.cmds.length + middle.cmds.length + exit.cmds.length);
    expect(renderSceneSvg(scene)).toContain('<path');
    const pdfText = Buffer.from(out.pdf!.bytes).toString('latin1');
    expect(pdfText).not.toMatch(/\/FontFile|\/Type\s*\/Font/);
  });
});
