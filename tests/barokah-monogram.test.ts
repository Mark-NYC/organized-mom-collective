import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import * as PDFLib from 'pdf-lib';
import { loadStudioFonts, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import { lineById } from '../supabase/functions/_shared/studio/products';
import { monogramInitial, scriptText, establishedLabel } from '../supabase/functions/_shared/studio/monogram-v3';
import { shapeLine } from '../supabase/functions/_shared/studio/scene';
import { renderSize, type DesignRecord } from '../supabase/functions/_shared/studio/design';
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
  it('renders every test surname at every framed size, inside the safe area, with no attached ornament paths', () => {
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
