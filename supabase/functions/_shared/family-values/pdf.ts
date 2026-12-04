/**
 * Print-ready PDF for the Family Values Poster. Runtime-neutral: pdf-lib and fontkit are passed
 * in (npm packages in Node, npm: specifiers in Deno), font bytes too (see FONTS in design.ts).
 *
 * Text is drawn as vector outlines from fontkit's shaping (kerning, ligatures, contextual script
 * forms), so the PDF needs no embedded fonts and prints exactly the measured geometry.
 */
import {
  DESIGN_VERSION, FONTS, layoutDesign, PRINT_INK, sheetGeometry,
  type FontKey, type Layout, type Measurer, type Personalization,
} from './design.ts';

/** The parts of @pdf-lib/fontkit used here. */
export interface FontkitFont {
  unitsPerEm: number;
  layout(text: string, features?: Record<string, boolean>): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
    advanceWidth: number;
  };
}
/** Typed loosely: the npm package's own Glyph/Path types are wider than the parts used here (FontkitFont). */
export interface Fontkit { create(bytes: Uint8Array): unknown }
/** The parts of pdf-lib used here. */
export interface PdfLib {
  PDFDocument: { create(): Promise<any> };
  cmyk(c: number, m: number, y: number, k: number): unknown;
}

const PT_PER_MM = 72 / 25.4;
/** Ligatures off when letter-spaced, as browsers do. */
const features = (spacing: number) => (spacing ? { liga: false, clig: false, dlig: false } : undefined);

export function fontkitMeasurer(fonts: Record<FontKey, FontkitFont>): Measurer {
  return {
    width(font, text, size) {
      const f = fonts[font];
      return (f.layout(text).advanceWidth / f.unitsPerEm) * size;
    },
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Loads and verifies the pinned font files; `load` returns the raw .ttf bytes for a key. */
export async function loadFonts(fontkit: Fontkit, load: (key: FontKey) => Promise<Uint8Array>, keys = Object.keys(FONTS) as FontKey[]) {
  const out = {} as Record<FontKey, FontkitFont>;
  for (const key of keys) {
    const bytes = await load(key);
    const hash = await sha256Hex(bytes);
    if (hash !== FONTS[key].sha256) throw new Error(`font_checksum_mismatch_${key}`);
    out[key] = fontkit.create(bytes) as FontkitFont;
  }
  return out;
}

/** SVG path data for one text run, in page points with a top-left origin. */
export function runPath(f: FontkitFont, run: Pick<Layout['runs'][number], 'text' | 'size' | 'x' | 'baseline' | 'letterSpacing'>, originX: number, originY: number, ptPerUnit: number) {
  const k = (run.size * ptPerUnit) / f.unitsPerEm;
  const spacingUnits = (run.letterSpacing * f.unitsPerEm);
  const shaped = f.layout(run.text, features(run.letterSpacing));
  const baseX = originX + run.x * ptPerUnit;
  const baseY = originY + run.baseline * ptPerUnit;
  const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString();
  let pen = 0;
  const parts: string[] = [];
  shaped.glyphs.forEach((glyph, i) => {
    const pos = shaped.positions[i];
    const gx = pen + pos.xOffset;
    const gy = pos.yOffset;
    const pt = (x: number, y: number) => `${fmt(baseX + (gx + x) * k)} ${fmt(baseY - (gy + y) * k)}`;
    for (const { command, args } of glyph.path.commands) {
      if (command === 'moveTo') parts.push(`M${pt(args[0], args[1])}`);
      else if (command === 'lineTo') parts.push(`L${pt(args[0], args[1])}`);
      else if (command === 'quadraticCurveTo') parts.push(`Q${pt(args[0], args[1])} ${pt(args[2], args[3])}`);
      else if (command === 'bezierCurveTo') parts.push(`C${pt(args[0], args[1])} ${pt(args[2], args[3])} ${pt(args[4], args[5])}`);
      else if (command === 'closePath') parts.push('Z');
    }
    pen += pos.xAdvance + (i < shaped.glyphs.length - 1 ? spacingUnits : 0);
  });
  return parts.join('');
}

const ink = (lib: PdfLib, i: { c: number; m: number; y: number; k: number }) => lib.cmyk(i.c, i.m, i.y, i.k);

export interface RenderedPoster {
  bytes: Uint8Array; sha256: string; designVersion: string;
  pageMm: { w: number; h: number }; trimMm: { w: number; h: number }; bleedMm: number;
  layout: Layout;
}

/** One-page PDF: page = trim + 4 mm bleed on every side, TrimBox and BleedBox set, black-ink (K) text as outlines. Deterministic. */
export async function renderPosterPdf(lib: PdfLib, fonts: Record<FontKey, FontkitFont>, p: Personalization): Promise<RenderedPoster> {
  const layout = layoutDesign(p, fontkitMeasurer(fonts));
  const g = sheetGeometry(p.size);
  const pageW = g.pageMm.w * PT_PER_MM;
  const pageH = g.pageMm.h * PT_PER_MM;
  const doc = await lib.PDFDocument.create();
  const fixed = new Date('2026-01-01T00:00:00Z');
  doc.setTitle('Family Values Poster');
  doc.setAuthor('Organized Mom Collective');
  doc.setSubject(DESIGN_VERSION);
  doc.setProducer('Organized Mom Collective');
  doc.setCreator('family-values-poster');
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  const page = doc.addPage([pageW, pageH]);
  const bleed = g.bleedMm * PT_PER_MM;
  page.setTrimBox(bleed, bleed, g.trimMm.w * PT_PER_MM, g.trimMm.h * PT_PER_MM);
  page.setBleedBox(0, 0, pageW, pageH);

  const ptPerUnit = g.scale * PT_PER_MM;
  const originX = bleed + g.artOffsetMm.x * PT_PER_MM;
  const originY = bleed + g.artOffsetMm.y * PT_PER_MM;
  const color = ink(lib, PRINT_INK.text);
  for (const run of layout.runs) {
    const d = runPath(fonts[run.font], run, originX, originY, ptPerUnit);
    if (d) page.drawSvgPath(d, { x: 0, y: pageH, color, borderWidth: 0 });
  }
  const r = layout.rule;
  page.drawLine({
    start: { x: originX + r.x1 * ptPerUnit, y: pageH - (originY + r.y * ptPerUnit) },
    end: { x: originX + r.x2 * ptPerUnit, y: pageH - (originY + r.y * ptPerUnit) },
    thickness: r.strokeWidth * ptPerUnit, color: ink(lib, PRINT_INK.rule),
  });
  const bytes: Uint8Array = await doc.save({ useObjectStreams: false });
  return { bytes, sha256: await sha256Hex(bytes), designVersion: DESIGN_VERSION, pageMm: g.pageMm, trimMm: g.trimMm, bleedMm: g.bleedMm, layout };
}
