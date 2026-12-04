import { layoutDesign } from './design.ts';

export async function renderFamilyYearsPdf(lib: typeof import('pdf-lib'), design: Record<string, unknown>) {
  const layout = layoutDesign(design);
  const { w, h, bleed, paper, ink, glyphs, rule } = layout;
  const pt = (mm: number) => mm * 72 / 25.4;
  const color = (hex: string) => lib.rgb(...([1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255) as [number, number, number]));
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([pt(w + 2 * bleed), pt(h + 2 * bleed)]);
  page.setTrimBox(pt(bleed), pt(bleed), pt(w), pt(h));
  page.setBleedBox(0, 0, page.getWidth(), page.getHeight());
  const fill = color(ink);
  page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: color(paper) });
  page.drawRectangle({ x: pt(rule.x + bleed), y: pt(h + bleed - rule.y - rule.height), width: pt(rule.width), height: pt(rule.height), color: fill });
  for (const glyph of glyphs) {
    // The glyph outlines have an upward y axis. Cancel drawSvgPath’s y-axis inversion.
    page.pushOperators(lib.pushGraphicsState(), lib.concatTransformationMatrix(1, 0, 0, -1, pt(glyph.x + bleed), pt(h + bleed - glyph.y)));
    page.drawSvgPath(glyph.path, { x: 0, y: 0, scale: pt(glyph.scale), color: fill });
    page.pushOperators(lib.popGraphicsState());
  }
  return { bytes: await doc.save(), productUid: layout.productUid };
}
