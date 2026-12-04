/**
 * Print-ready PDF for the Family House Rules sign. Runtime-neutral: pdf-lib and fontkit are
 * passed in (npm packages in Node, npm: specifiers in Deno), font bytes too (FONTS in design.ts).
 *
 * Text is drawn as vector outlines with the poster's glyph renderer (family-values/pdf.ts), so
 * the PDF needs no embedded fonts and prints exactly the measured geometry. The chosen background
 * color fills the whole page: for canvas that is the front plus Gelato's wrap on every side, so
 * the edges show the background, never type; for wood it is the front plus 4 mm bleed.
 */
import { runPath, sha256Hex, type Fontkit, type FontkitFont } from '../family-values/pdf.ts';
import {
  DESIGN_VERSION, FONTS, fitDesign, hexToRgb, inkBoxMm, MATERIALS, sheetGeometry, TEMPLATES, variantFor,
  type FontKey, type Layout, type Measurer, type Personalization, type SheetGeometry,
} from './design.ts';

export interface PdfLib {
  PDFDocument: { create(): Promise<any> };
  rgb(r: number, g: number, b: number): unknown;
}

const PT_PER_MM = 72 / 25.4;
const features = (spacing: number) => (spacing ? { liga: false, clig: false, dlig: false } : undefined);

/** fontkit measurement with the same feature set the renderer shapes with. */
export function fontkitMeasurer(fonts: Partial<Record<FontKey, FontkitFont>>): Measurer {
  return {
    width(font, text, size, spacing) {
      const f = fonts[font];
      if (!f) throw new Error(`font_not_loaded_${font}`);
      const chars = [...text].length;
      return (f.layout(text, features(spacing)).advanceWidth / f.unitsPerEm) * size + Math.max(0, chars - 1) * spacing * size;
    },
  };
}

/** Loads and verifies the pinned font files; `load` returns the raw .ttf bytes for a key. */
export async function loadFonts(fontkit: Fontkit, load: (key: FontKey) => Promise<Uint8Array>, keys: FontKey[]) {
  const out: Partial<Record<FontKey, FontkitFont>> = {};
  for (const key of keys) {
    const bytes = await load(key);
    if ((await sha256Hex(bytes)) !== FONTS[key].sha256) throw new Error(`font_checksum_mismatch_${key}`);
    out[key] = fontkit.create(bytes) as FontkitFont;
  }
  return out;
}
export const fontsFor = (p: Pick<Personalization, 'template'>) => TEMPLATES.find((t) => t.id === p.template)!.fonts;

export interface RenderedSign {
  bytes: Uint8Array; sha256: string; designVersion: string; productUid: string;
  pageMm: { w: number; h: number }; frontMm: { w: number; h: number }; extraMm: number;
  /** Distance from the printed ink to each edge of the visible front, mm. */
  inkClearanceMm: { left: number; top: number; right: number; bottom: number };
  layout: Layout;
}

export class PrintCheckError extends Error {}

/**
 * Renders one page. Refuses (PrintCheckError) anything that doesn't fit or that would put ink
 * closer to the front's edge than the material's safe margin, so no file with clipped or
 * edge-wrapping type can ever be produced. Deterministic bytes for the same design.
 */
export async function renderSignPdf(lib: PdfLib, fonts: Partial<Record<FontKey, FontkitFont>>, p: Personalization): Promise<RenderedSign> {
  const fit = fitDesign(p, fontkitMeasurer(fonts));
  if (!fit.ok) throw new PrintCheckError(`layout_${fit.issues.map((i) => i.code).join('_')}`);
  const variant = variantFor(p.material, p.size);
  const g = sheetGeometry(variant);
  const ink = inkBoxMm(fit.layout, g);
  if (Math.min(ink.left, ink.top, ink.right, ink.bottom) < g.safeMm) throw new PrintCheckError('ink_outside_safe_area');

  const pageW = g.pageMm.w * PT_PER_MM, pageH = g.pageMm.h * PT_PER_MM;
  const doc = await lib.PDFDocument.create();
  const fixed = new Date('2026-01-01T00:00:00Z');
  doc.setTitle('Family House Rules');
  doc.setAuthor('Organized Mom Collective');
  doc.setSubject(`${DESIGN_VERSION} ${variant.key}`);
  doc.setProducer('Organized Mom Collective');
  doc.setCreator('family-house-rules');
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  const page = doc.addPage([pageW, pageH]);
  const extra = g.extraMm * PT_PER_MM;
  if (MATERIALS[variant.material].kind === 'wood') {
    // Wood: like the poster, a trimmed sheet with bleed.
    page.setTrimBox(extra, extra, g.frontMm.w * PT_PER_MM, g.frontMm.h * PT_PER_MM);
    page.setBleedBox(0, 0, pageW, pageH);
  }
  // Canvas: the page IS Gelato's wrap template (front + wrap), so no TrimBox is set.

  const color = (hex: string) => { const [r, gg, b] = hexToRgb(hex); return lib.rgb(r, gg, b); };
  page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: color(fit.layout.background), borderWidth: 0 });

  const ptPerUnit = g.scale * PT_PER_MM;
  const ox = extra, oy = extra; // front's top-left corner, points from the page's top-left
  const X = (u: number) => ox + u * ptPerUnit;
  const Y = (u: number) => pageH - (oy + u * ptPerUnit);
  for (const s of fit.layout.shapes) {
    if (s.kind === 'line') page.drawLine({ start: { x: X(s.x1), y: Y(s.y1) }, end: { x: X(s.x2), y: Y(s.y2) }, thickness: s.width * ptPerUnit, color: color(s.color) });
    else if (s.kind === 'rect') page.drawRectangle({ x: X(s.x), y: Y(s.y + s.h), width: s.w * ptPerUnit, height: s.h * ptPerUnit, borderColor: color(s.color), borderWidth: s.width * ptPerUnit });
    else {
      const d = `M${X(s.cx)} ${oy + (s.cy - s.r) * ptPerUnit}L${X(s.cx + s.r)} ${oy + s.cy * ptPerUnit}L${X(s.cx)} ${oy + (s.cy + s.r) * ptPerUnit}L${X(s.cx - s.r)} ${oy + s.cy * ptPerUnit}Z`;
      page.drawSvgPath(d, { x: 0, y: pageH, color: color(s.color), borderWidth: 0 });
    }
  }
  for (const run of fit.layout.runs) {
    const d = runPath(fonts[run.font]!, run, ox, oy, ptPerUnit);
    if (d) page.drawSvgPath(d, { x: 0, y: pageH, color: color(run.color), borderWidth: 0 });
  }
  const bytes: Uint8Array = await doc.save({ useObjectStreams: false });
  return {
    bytes, sha256: await sha256Hex(bytes), designVersion: DESIGN_VERSION, productUid: variant.productUid,
    pageMm: g.pageMm, frontMm: g.frontMm, extraMm: g.extraMm, inkClearanceMm: ink, layout: fit.layout,
  };
}

export type { SheetGeometry };
