/**
 * Production print file for fixed-design framed wall art, built from the owner's vector master.
 *
 * The master stays untouched. Its single page is embedded as a vector Form XObject (no rasterizing,
 * no re-drawing of letters), scaled UNIFORMLY to Gelato's metric trim and centred on a page that adds
 * Gelato's 4 mm bleed on every side. The bleed is white, continuing the artwork's white paper. TrimBox
 * and BleedBox are set; the output is deterministic (fixed dates and producer), so its SHA-256 identifies it.
 *
 * Refuses (PrintFileError) a master that isn't exactly one page, or whose aspect ratio differs from the
 * trim by more than 0.5 % (which would need a crop or a stretch: never done silently).
 * Runtime-neutral: pdf-lib is passed in (npm:pdf-lib in Deno, the package in Node tests).
 */
import { BLEED_MM, type WallArtVariant } from './products.ts';

export const MM = 72 / 25.4;
export const MAX_ASPECT_DIFF = 0.005;
export const PRODUCER = 'Organized Mom Collective print-file builder v1';
const FIXED_DATE = new Date('2026-12-01T00:00:00Z');

export class PrintFileError extends Error {}

// Only what's used of pdf-lib, so Deno and Node can pass their own copy.
// deno-lint-ignore no-explicit-any
export type PdfLib = any;

export interface ProductionFile {
  bytes: Uint8Array;
  sha256: string;
  masterSha256: string;
  pageMm: { w: number; h: number };
  trimMm: { w: number; h: number };
  bleedMm: number;
  masterMm: { w: number; h: number };
  scale: number;
  aspectDiff: number;
}

async function sha256(bytes: Uint8Array) {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const round = (n: number, p = 3) => Math.round(n * 10 ** p) / 10 ** p;

export async function buildProductionPdf(pdfLib: PdfLib, master: Uint8Array, v: WallArtVariant): Promise<ProductionFile> {
  const { PDFDocument, rgb, PDFName, PDFArray, PDFNumber } = pdfLib;
  const src = await PDFDocument.load(master, { updateMetadata: false });
  if (src.getPageCount() !== 1) throw new PrintFileError(`master_pages_${src.getPageCount()}`);
  const page = src.getPage(0);
  // The visible area is the CropBox (defaults to the MediaBox).
  const box = page.getCropBox();
  if (page.getRotation().angle % 360 !== 0) throw new PrintFileError('master_rotated');
  const masterMm = { w: box.width / MM, h: box.height / MM };
  if (masterMm.w >= masterMm.h) throw new PrintFileError('master_not_portrait');
  const aspectDiff = Math.abs(masterMm.w / masterMm.h - v.trimMm.w / v.trimMm.h) / (v.trimMm.w / v.trimMm.h);
  if (aspectDiff > MAX_ASPECT_DIFF) throw new PrintFileError(`aspect_mismatch_${round(aspectDiff * 100, 2)}pct`);

  const out = await PDFDocument.create({ updateMetadata: false });
  const embedded = await out.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
  const b = BLEED_MM * MM;
  const trimW = v.trimMm.w * MM;
  const trimH = v.trimMm.h * MM;
  const pageW = trimW + 2 * b;
  const pageH = trimH + 2 * b;
  const p = out.addPage([pageW, pageH]);
  // White paper under everything, bleed included.
  p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(1, 1, 1) });
  // Uniform scale: width and height scale differ by at most MAX_ASPECT_DIFF; use the one that keeps the
  // artwork inside the trim, and centre it (a sub-millimetre white sliver at most, inside the bleed).
  const scale = Math.min(trimW / box.width, trimH / box.height);
  const w = box.width * scale;
  const h = box.height * scale;
  p.drawPage(embedded, { x: b + (trimW - w) / 2, y: b + (trimH - h) / 2, width: w, height: h });

  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    const a = PDFArray.withContext(out.context);
    [x0, y0, x1, y1].forEach((n) => a.push(PDFNumber.of(round(n, 4))));
    return a;
  };
  p.node.set(PDFName.of('TrimBox'), rect(b, b, b + trimW, b + trimH));
  p.node.set(PDFName.of('BleedBox'), rect(0, 0, pageW, pageH));
  out.setTitle(`Family Definition ${v.label} natural wood framed poster (production)`);
  out.setProducer(PRODUCER);
  out.setCreator(PRODUCER);
  out.setCreationDate(FIXED_DATE);
  out.setModificationDate(FIXED_DATE);
  const bytes: Uint8Array = await out.save({ useObjectStreams: false });
  return {
    bytes, sha256: await sha256(bytes), masterSha256: await sha256(master),
    pageMm: { w: round(pageW / MM, 2), h: round(pageH / MM, 2) }, trimMm: { ...v.trimMm }, bleedMm: BLEED_MM,
    masterMm: { w: round(masterMm.w, 2), h: round(masterMm.h, 2) }, scale: round(scale, 5), aspectDiff: round(aspectDiff, 6),
  };
}
