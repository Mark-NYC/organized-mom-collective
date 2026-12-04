/**
 * Print-ready PDF for Our Children. Runtime-neutral: pdf-lib and fontkit are passed in.
 *
 * One page: the trim plus Gelato's 4 mm bleed on every side, TrimBox and BleedBox set, the paper
 * color across the whole page (so the bleed is paper, never ink), and every mark as a vector path:
 * the original artwork curves (even-odd fill, as drawn) and Allison's glyph outlines from
 * ./layout.ts. No fonts are embedded (the lettering IS outlines), no images, no preview frame,
 * shadow or website element. Deterministic: the same design always gives the same bytes.
 *
 * Refuses (PrintCheckError) any design the layout flags: an unprintable character, a name too long
 * for its line, a missing heart, or ink inside the frame's clearance.
 */
import { DESIGN_VERSION, hexToRgb, sizeSpec, type Personalization } from './design.ts';
import { layoutDesign, type ArtPaths, type Cmd, type GlyphFont, type Layout } from './layout.ts';

/** The parts of pdf-lib used here. */
export interface PdfLib {
  PDFDocument: { create(): Promise<any> };
  PDFOperator: { of(name: string, args?: unknown[]): unknown };
  PDFNumber: { of(n: number): unknown };
}

export class PrintCheckError extends Error {}

const PT = 72 / 25.4;

export interface RenderedPrint {
  bytes: Uint8Array; sha256: string; designVersion: string; productUid: string;
  pageMm: { w: number; h: number }; trimMm: { w: number; h: number }; bleedMm: number;
  clearanceMm: Layout['clearanceMm']; nameScales: number[]; signatureScale: number;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function renderPrintPdf(lib: PdfLib, font: GlyphFont, art: ArtPaths, p: Personalization): Promise<RenderedPrint> {
  const result = layoutDesign(p, font, art);
  if (!result.ok) throw new PrintCheckError(`layout_${result.issues.map((i) => i.code).join('_')}`);
  const L = result.layout;
  const { k, x0, y0, trimMm, bleedMm } = L.placement;
  const pageW = (trimMm.w + 2 * bleedMm) * PT, pageH = (trimMm.h + 2 * bleedMm) * PT;

  const doc = await lib.PDFDocument.create();
  const fixed = new Date('2026-01-01T00:00:00Z');
  doc.setTitle('Our Children');
  doc.setAuthor('Organized Mom Collective');
  doc.setSubject(`${DESIGN_VERSION} ${p.size}`);
  doc.setProducer('Organized Mom Collective');
  doc.setCreator('our-children');
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);
  const page = doc.addPage([pageW, pageH]);
  page.setTrimBox(bleedMm * PT, bleedMm * PT, trimMm.w * PT, trimMm.h * PT);
  page.setBleedBox(0, 0, pageW, pageH);

  const N = (n: number) => lib.PDFNumber.of(Math.round(n * 1000) / 1000);
  const op = (name: string, ...args: number[]) => lib.PDFOperator.of(name, args.map(N));
  const ops: unknown[] = [];
  const rgb = (hex: string) => hexToRgb(hex);
  // Core units → PDF points (origin bottom-left).
  const X = (u: number) => (bleedMm + x0 + u * k) * PT;
  const Y = (v: number) => pageH - (bleedMm + y0 + v * k) * PT;
  const path = (cmds: Cmd[]) => {
    for (const c of cmds) {
      if (c[0] === 'M') ops.push(op('m', X(c[1]), Y(c[2])));
      else if (c[0] === 'L') ops.push(op('l', X(c[1]), Y(c[2])));
      else if (c[0] === 'C') ops.push(op('c', X(c[1]), Y(c[2]), X(c[3]), Y(c[4]), X(c[5]), Y(c[6])));
      else ops.push(op('h'));
    }
  };

  ops.push(op('q'), op('rg', ...rgb(L.paper)), op('re', 0, 0, pageW, pageH), op('f'), op('Q'));
  for (const s of L.shapes) {
    ops.push(op('q'));
    if (s.kind === 'fill') {
      ops.push(op('rg', ...rgb(s.color)));
      path(s.cmds);
      ops.push(op(s.rule === 'evenodd' ? 'f*' : 'f'));
    } else {
      ops.push(op('RG', ...rgb(s.color)), op('w', s.width * k * PT), op('J', 1), op('j', 1));
      path(s.cmds);
      ops.push(op('S'));
    }
    ops.push(op('Q'));
  }
  page.pushOperators(...ops);

  const bytes: Uint8Array = await doc.save({ useObjectStreams: false });
  return {
    bytes, sha256: await sha256Hex(bytes), designVersion: DESIGN_VERSION, productUid: sizeSpec(p.size).productUid,
    pageMm: { w: trimMm.w + 2 * bleedMm, h: trimMm.h + 2 * bleedMm }, trimMm, bleedMm,
    clearanceMm: L.clearanceMm, nameScales: L.nameScales, signatureScale: L.signatureScale,
  };
}
