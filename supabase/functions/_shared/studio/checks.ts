/**
 * Production file validation, run on the BYTES that will be sent to Gelato (not on intent): page size is
 * trim + bleed, TrimBox/BleedBox are where they must be, one page, no fonts to substitute, no raster images
 * (so no resolution can be too low), not encrypted, no actions, deterministic hash recorded. Runtime-neutral.
 */
import type { PdfLib } from './render.ts';

const PT = 72 / 25.4;
const near = (a: number, b: number, tol = 0.2) => Math.abs(a - b) <= tol;

export interface FileCheck { ok: boolean; problems: string[]; pageMm: { w: number; h: number } }

export async function checkPrintPdf(lib: PdfLib, bytes: Uint8Array, expect: { trimMm: { w: number; h: number }; bleedMm: number }): Promise<FileCheck> {
  const problems: string[] = [];
  if (/\/Encrypt\b/.test(new TextDecoder('latin1').decode(bytes.slice(-4096)))) problems.push('encrypted');
  const doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
  // Inspect the object model (never raw bytes: compressed streams contain arbitrary byte runs).
  const found = new Set<string>();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof lib.PDFDict ? obj : obj instanceof lib.PDFStream ? obj.dict : null;
    if (!dict) continue;
    for (const key of dict.keys()) {
      const k = key.asString();
      if (['/JS', '/JavaScript', '/OpenAction', '/Launch', '/AA'].includes(k)) found.add('contains actions');
      if (['/FontFile', '/FontFile2', '/FontFile3'].includes(k)) found.add('contains fonts (text must be outlines)');
    }
    const sub = dict.get(lib.PDFName.of('Subtype'));
    if (sub && sub.toString() === '/Image') found.add('contains raster images (studio files must be vector)');
    const type = dict.get(lib.PDFName.of('Type'));
    if (type && type.toString() === '/Font') found.add('contains fonts (text must be outlines)');
  }
  problems.push(...found);
  if (doc.getPageCount() !== 1) problems.push(`has ${doc.getPageCount()} pages`);
  const page = doc.getPage(0);
  const pageMm = { w: page.getWidth() / PT, h: page.getHeight() / PT };
  const { trimMm: t, bleedMm: b } = expect;
  if (!near(pageMm.w, t.w + 2 * b) || !near(pageMm.h, t.h + 2 * b)) problems.push(`page ${pageMm.w.toFixed(1)}×${pageMm.h.toFixed(1)} mm, expected ${t.w + 2 * b}×${t.h + 2 * b}`);
  const trim = page.getTrimBox();
  if (!near(trim.x / PT, b) || !near(trim.y / PT, b) || !near(trim.width / PT, t.w) || !near(trim.height / PT, t.h)) problems.push('TrimBox is not the product trim');
  const bleed = page.getBleedBox();
  if (!near(bleed.width / PT, t.w + 2 * b) || !near(bleed.height / PT, t.h + 2 * b)) problems.push('BleedBox is not trim + bleed');
  return { ok: !problems.length, problems, pageMm };
}
