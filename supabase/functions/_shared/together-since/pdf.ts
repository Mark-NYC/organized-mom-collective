/**
 * Print-ready PDF for Together Since: one page of trim + Gelato's 4 mm bleed on every side, TrimBox and
 * BleedBox set, the colorway's paper across the whole page (bleed included), and every mark a vector path
 * (Barokah Signature and Cormorant Garamond glyph outlines, the approved heart). No fonts, no images, no
 * frame, mockup border or website element. Deterministic: the same design always gives the same bytes.
 * Landscape page for Gelato's landscape (`_hor`) frame. Runtime-neutral: pdf-lib is passed in.
 */
import { renderScenePdf, type PdfLib, type PrintPdf } from '../studio/render.ts';
import { BLEED_MM, DESIGN_VERSION, printedNames, sizeSpec, type Personalization } from './design.ts';
import { layoutDesign, type Fonts, type LayoutResult } from './layout.ts';

export type { PdfLib };
export class PrintCheckError extends Error {}

export interface RenderedPrint extends PrintPdf {
  designVersion: string;
  productUid: string;
  clearanceMm: Extract<LayoutResult, { ok: true }>['clearanceMm'];
  fits: Record<string, number>;
}

export async function renderPrintPdf(lib: PdfLib, fonts: Fonts, p: Personalization): Promise<RenderedPrint> {
  const result = layoutDesign(p, fonts);
  if (!result.ok) throw new PrintCheckError(`layout_${result.issues.map((i) => `${i.field}_${i.code}`).join('_')}`);
  const pdf = await renderScenePdf(lib, result.scene, BLEED_MM, {
    title: 'Together Since', subject: `${DESIGN_VERSION} ${p.size} ${p.color} ${printedNames(p)}`,
  });
  return {
    ...pdf, designVersion: DESIGN_VERSION, productUid: sizeSpec(p.size).productUid, clearanceMm: result.clearanceMm,
    fits: Object.fromEntries(result.lines.map((l) => [l.key, Math.round(l.fit * 10000) / 10000])),
  };
}
