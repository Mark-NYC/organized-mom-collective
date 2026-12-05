// OMC Signature typeface and the family-names@3 monogram. Technical gates only: passing these does not make the
// lettering good. Look at the sheets from `node scripts/omc-signature/bench.mjs` before approving any change.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, beforeAll } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { loadStudioFonts, loadAvailableStudioFonts, STUDIO_FONTS, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import { lineById } from '../supabase/functions/_shared/studio/products';
import { renderSize, type DesignRecord } from '../supabase/functions/_shared/studio/design';
import { establishedLabel, monogramInitial, planSurname, scriptText } from '../supabase/functions/_shared/studio/monogram-v3';
import { renderSceneSvg } from '../supabase/functions/_shared/studio/render';
import { shapeLine } from '../supabase/functions/_shared/studio/scene';

const FILE = 'public/fonts/omc-signature/omc-signature.otf';
const META = JSON.parse(readFileSync('design/fonts/omc-signature/omc-signature.glyphs.json', 'utf8')) as {
  _font: { slant: number; joinY: number; highJoinY: number; xHeight: number };
  glyphs: Record<string, { adv: number; base: string }>;
};
const AZ = [...'abcdefghijklmnopqrstuvwxyz'];
const ACCENTED = [...'áàâäãåçéèêëíìîïñóòôöõúùûüýÿčšžřńśźć'];
const SETS = ['ss01', 'ss02', 'ss03'];
const SUFFIX: Record<string, string> = { ss01: '', ss02: '2', ss03: '3' };

type FkGlyph = { id: number; name: string; path: { commands: { command: string; args: number[] }[] }; advanceWidth: number };
type FkFont = {
  unitsPerEm: number;
  hasGlyphForCodePoint(cp: number): boolean;
  directory: { tables: Record<string, unknown> };
  'OS/2': { winAscent: number; winDescent: number };
  layout(t: string, f?: string[]): { glyphs: FkGlyph[]; positions: { xAdvance: number; xOffset: number }[] };
  getGlyph(id: number): FkGlyph;
  numGlyphs: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
};
let font: FkFont;
let fonts: FontSet;
const names = (t: string, f?: string[]) => font.layout(t, f).glyphs.map((g) => g.name);

beforeAll(async () => {
  font = fontkit.create(new Uint8Array(readFileSync(FILE))) as unknown as FkFont;
  fonts = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)), ['barokah', 'omc-signature', 'omc-signature-original', 'windsong', 'libre-baskerville', 'cormorant-garamond', 'allura']);
});

// ---------------------------------------------------------------------------------------- geometry helpers

/** Flattens a glyph outline into closed polygons (font units, y up), offset by dx. */
function polygons(g: FkGlyph, dx = 0): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number][] = [];
  let last: [number, number] = [0, 0];
  for (const { command, args } of g.path.commands) {
    if (command === 'moveTo') { if (cur.length) out.push(cur); cur = [[args[0] + dx, args[1]]]; last = [args[0], args[1]]; }
    else if (command === 'lineTo') { cur.push([args[0] + dx, args[1]]); last = [args[0], args[1]]; }
    else if (command === 'bezierCurveTo' || command === 'quadraticCurveTo') {
      const pts = command === 'quadraticCurveTo'
        ? [last, [args[0], args[1]], [args[0], args[1]], [args[2], args[3]]]
        : [last, [args[0], args[1]], [args[2], args[3]], [args[4], args[5]]];
      for (let i = 1; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        cur.push([u * u * u * pts[0][0] + 3 * u * u * t * pts[1][0] + 3 * u * t * t * pts[2][0] + t * t * t * pts[3][0] + dx,
          u * u * u * pts[0][1] + 3 * u * u * t * pts[1][1] + 3 * u * t * t * pts[2][1] + t * t * t * pts[3][1]]);
      }
      last = [pts[3][0], pts[3][1]] as [number, number];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Nonzero-winding point test: is (x, y) inside the ink? */
function inside(polys: [number, number][][], x: number, y: number): boolean {
  let wn = 0;
  for (const p of polys) for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    if (y0 <= y) { if (y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0) wn++; }
    else if (y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) wn--;
  }
  return wn !== 0;
}

/** Every joined pair meets: the join point at the glyph boundary is inked by BOTH glyphs (no gap, no step). */
function joinProblems(text: string, features?: string[]): string[] {
  const run = font.layout(text, features);
  const problems: string[] = [];
  let pen = 0;
  for (let i = 0; i < run.glyphs.length - 1; i++) {
    const a = run.glyphs[i], b = run.glyphs[i + 1];
    const next = pen + run.positions[i].xAdvance;
    const high = /^[bovw]/.test(META.glyphs[a.name]?.base ?? '');
    const y = (b.name.includes('.hj') || high) ? META._font.highJoinY : META._font.joinY;
    const x = next + META._font.slant * y;
    if (!inside(polygons(a, pen), x - 4, y)) problems.push(`${text}: ${a.name} exit does not reach the join`);
    if (!inside(polygons(b, next), x + 4, y)) problems.push(`${text}: ${b.name} entry does not start at the join`);
    pen = next;
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------- the font

describe('OMC Signature Original (pen-drawn) font file', () => {
  it('is registered with a pinned checksum and its license beside it', () => {
    const spec = STUDIO_FONTS['omc-signature-original'];
    expect(spec.file).toBe('/fonts/omc-signature/omc-signature.otf');
    expect(createHash('sha256').update(readFileSync(FILE)).digest('hex')).toBe(spec.sha256);
    expect(readFileSync(`public${spec.license}`, 'utf8')).toContain('original typeface');
  });
  it('has valid, complete OpenType tables (CFF outlines, cmap, metrics, names, GSUB)', () => {
    for (const t of ['CFF ', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'GSUB']) expect(font.directory.tables, t).toHaveProperty(t);
    expect(font.unitsPerEm).toBe(1000);
    expect(font.numGlyphs).toBeGreaterThan(26 * 14);
  });
  it('draws every lowercase letter, common accent, apostrophe, hyphen, period and space', () => {
    for (const ch of [...AZ, ...ACCENTED, '’', "'", '-', '.', ' ']) expect(font.hasGlyphForCodePoint(ch.codePointAt(0)!), ch).toBe(true);
  });
  it('every glyph has ink inside the font’s clipping box (nothing is cut off by apps that clip to win metrics)', () => {
    const os2 = font['OS/2'];
    for (let id = 1; id < font.numGlyphs; id++) {
      const g = font.getGlyph(id);
      for (const p of polygons(g).flat()) {
        expect(p[1], g.name).toBeLessThanOrEqual(os2.winAscent);
        expect(p[1], g.name).toBeGreaterThanOrEqual(-os2.winDescent);
      }
    }
  });
  it('no visible glyph is empty', () => {
    for (let id = 1; id < font.numGlyphs; id++) {
      const g = font.getGlyph(id);
      if (!g.name.startsWith('space')) expect(g.path.commands.length, g.name).toBeGreaterThan(4);
    }
  });
});

describe('OpenType substitutions in the production shaper (fontkit)', () => {
  it('every letter has beginning, ending and standalone swash alternates in all three lengths', () => {
    for (const c of [...AZ, ...ACCENTED]) for (const set of SETS) {
      const s = SUFFIX[set];
      const base = names(c)[0];
      expect(names(c + 'an', [set])[0], `${c} ${set}`).toBe(`${base}.init${s}`);
      expect(names('an' + c, [set]).at(-1), `${c} ${set}`).toMatch(new RegExp(`^${base}(\\.hj)?\\.fina${s}$`));
      expect(names(c, [set]), `${c} ${set}`).toEqual([`${base}.isol${s}`]);
    }
  });
  it('without a swash set the plain letters are used (calt only)', () => {
    expect(names('hanson')).toEqual(['h', 'a', 'n', 's', 'o', 'n.hj']);
  });
  it('high joins follow b, o, v and w, including after swash forms', () => {
    expect(names('bowow')).toEqual(['b', 'o.hj', 'w.hj', 'o.hj', 'w.hj']);
    expect(names('owen', ['ss01'])).toEqual(['o.init', 'w.hj', 'e.hj', 'n.fina']);
    expect(names('bo', ['ss02'])).toEqual(['b.init2', 'o.hj.fina2']);
  });
  it('apostrophes and hyphens stay inside the word; spaces end words but only the outer ends get swashes', () => {
    expect(names('o’brien', ['ss01'])).toEqual(['o.init', 'quoteright', 'b', 'r.hj', 'i', 'e', 'n.fina']);
    expect(names('smith-jones', ['ss01'])).toEqual(['s.init', 'm', 'i', 't', 'h', 'hyphen', 'j', 'o', 'n.hj', 'e', 's.fina']);
    expect(names('van der berg', ['ss01'])).toEqual(['v.init', 'a.hj', 'n', 'space.word', 'd', 'e', 'r', 'space.word', 'b', 'e.hj', 'r', 'g.fina']);
  });
});

describe('connected strokes', () => {
  it('all 676 lowercase pairs join with no gap (plain and with swash sets)', () => {
    const problems: string[] = [];
    for (const a of AZ) for (const b of AZ) {
      problems.push(...joinProblems(a + b));
      problems.push(...joinProblems(`${a}${b}${a}`, ['ss01']));
    }
    expect(problems).toEqual([]);
  });
  it('the review surnames join end to end in every swash length', () => {
    const problems: string[] = [];
    for (const n of ['goering', 'hanson', 'anderson', 'bennett', 'montgomery', 'smith', 'williams', 'ng', 'rodriguez', 'muñoz', 'gonzález']) for (const s of SETS) problems.push(...joinProblems(n, [s]));
    expect(problems).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------- monogram engine v3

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
  it('derives the initial and formats full dates and year-only dates', () => {
    expect(monogramInitial('o’brien')).toBe('O');
    expect(monogramInitial("'t hooft")).toBe('T');
    expect(monogramInitial('Ångström')).toBe('Å');
    expect(scriptText("D'Angelo  Smith")).toBe('d’angelo smith');
    expect(establishedLabel('2025-04-27')).toBe('April 27, 2025');
    expect(establishedLabel('2025-04')).toBe('April 2025');
    expect(establishedLabel('2019')).toBe('2019');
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
  it('the swashes reach toward both frame edges for short and long names', () => {
    const d = seed();
    const line = lineById(d.line)!;
    const size = line.sizes.find((s) => s.size === '18x24')!;
    for (const surname of ['Ng', 'Smith', 'Goering', 'Montgomery']) {
      const r = engineByRef(d.engine)!.render(d.config, { surname, established: '2025' }, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      const box = r.scene!.texts[1].box;
      expect((box.r - box.l) / size.trimMm.w, surname).toBeGreaterThan(0.8);
    }
  });
  it('chooses longer swashes for shorter names', () => {
    const f = fonts['omc-signature']!;
    // 18x24: safe span ~ 400 mm, script band ~ 129 mm
    expect(planSurname(f, 'montgomery', 400, 129, ['ss01', 'ss02', 'ss03'], 'auto', 30.5)!.set).toBe('ss01');
    const order = (n: string) => ['ss01', 'ss02', 'ss03'].indexOf(planSurname(f, n, 400, 129, ['ss01', 'ss02', 'ss03'], 'auto', 30.5)!.set!);
    expect(order('ng')).toBeGreaterThan(order('montgomery'));
    expect(order('ng')).toBeGreaterThanOrEqual(order('smith'));
    expect(order('smith')).toBeGreaterThanOrEqual(order('montgomery'));
  });
  it('refuses letters the font can’t draw instead of substituting', () => {
    const d = seed();
    const line = lineById(d.line)!;
    const r = engineByRef(d.engine)!.render(d.config, { surname: 'Sωren', established: '2025' }, { trimMm: line.sizes[0].trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatchObject({ code: 'missing_glyphs', detail: 'ω' });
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
  it('an unavailable font only disables the designs that need it', async () => {
    const r = await loadAvailableStudioFonts(fontkit, async (f) => {
      if (f.includes('omc-signature')) throw new Error('font_fetch_404');
      return new Uint8Array(readFileSync(`public${f}`));
    }, ['omc-signature', 'lora']);
    expect(r.unavailable).toEqual(['omc-signature']);
    expect(r.fonts.lora).toBeDefined();
  });
});
