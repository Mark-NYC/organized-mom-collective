/**
 * Production print file for framed wall art, built from a design's vector PDF master.
 *
 * The master stays untouched. Its single page is embedded as a vector Form XObject (no rasterizing,
 * no re-drawing of letters) on a page of exactly Gelato's metric trim + 4 mm bleed on every side, with
 * TrimBox and BleedBox set. The output is deterministic (fixed dates and producer), so its SHA-256
 * identifies it. Two kinds of master are accepted:
 *
 *  - "bleed": the master already includes the 4 mm bleed (page = trim + 8 mm, or a TrimBox equal to the
 *    trim with at least 4 mm around it). It is placed 1:1: the artwork's own bleed is printed. Required
 *    for any design whose background isn't plain white paper.
 *  - "trim": the master is the trim only (metric, or the inch-named size within 5 % and 0.5 % aspect).
 *    It is scaled UNIFORMLY to the trim and the bleed is white. Only for white-background designs
 *    (Family Definition's original masters are this kind).
 *
 * Refuses (PrintFileError) anything that would need a crop, a stretch or a guess.
 * Runtime-neutral: pdf-lib is passed in (npm:pdf-lib in Deno, the package in Node tests).
 */
import { BLEED_MM } from './catalog.ts';
import type { PaperBackground } from './designs.ts';

export { BLEED_MM };
export const MM = 72 / 25.4;
export const MAX_ASPECT_DIFF = 0.005;
/** Largest uniform rescale of a trim-only master (inch-named masters are 1.6 % off the metric trim). */
export const MAX_SCALE_DIFF = 0.05;
/** Tolerance for "exactly this size" (export rounding). */
export const SIZE_TOL_MM = 0.6;
export const PRODUCER = 'Organized Mom Collective print-file builder v1';
const FIXED_DATE = new Date('2026-12-01T00:00:00Z');

export class PrintFileError extends Error {}

// deno-lint-ignore no-explicit-any
export type PdfLib = any;

/** What the builder needs to know about the target product. */
export interface PrintTarget { label: string; trimMm: { w: number; h: number }; title?: string; background?: PaperBackground }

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
  mode: 'trim' | 'bleed';
}

export async function sha256Hex(bytes: Uint8Array) {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const round = (n: number, p = 3) => Math.round(n * 10 ** p) / 10 ** p;
const near = (a: number, b: number) => Math.abs(a - b) <= SIZE_TOL_MM;

type Box = { x: number; y: number; width: number; height: number };
// deno-lint-ignore no-explicit-any
function ownBox(page: any, pdfLib: PdfLib, name: 'TrimBox' | 'BleedBox'): Box | null {
  const arr = page.node.lookup(pdfLib.PDFName.of(name));
  if (!arr || typeof arr.size !== 'function' || arr.size() !== 4) return null;
  const n = [0, 1, 2, 3].map((i) => arr.lookup(i).asNumber());
  return { x: Math.min(n[0], n[2]), y: Math.min(n[1], n[3]), width: Math.abs(n[2] - n[0]), height: Math.abs(n[3] - n[1]) };
}

/**
 * Decides how a master page maps onto the trim. Shared by the ingestion check (ingest.ts) and the builder,
 * so what the admin sees as "valid" is exactly what gets built.
 */
// deno-lint-ignore no-explicit-any
export function planPlacement(pdfLib: PdfLib, page: any, target: PrintTarget) {
  const crop: Box = page.getCropBox();
  if (page.getRotation().angle % 360 !== 0) throw new PrintFileError('master_rotated');
  const t = target.trimMm;
  const cropMm = { w: crop.width / MM, h: crop.height / MM };
  if (cropMm.w >= cropMm.h) throw new PrintFileError('master_not_portrait');
  const trimBox = ownBox(page, pdfLib, 'TrimBox');
  // 1. Bleed included: page is trim + 2 × bleed, or the master says where its trim is.
  if (near(cropMm.w, t.w + 2 * BLEED_MM) && near(cropMm.h, t.h + 2 * BLEED_MM)) {
    return { mode: 'bleed' as const, source: crop, scale: (t.w + 2 * BLEED_MM) * MM / crop.width, masterMm: cropMm, aspectDiff: 0 };
  }
  if (trimBox && (trimBox.width < crop.width - 1 || trimBox.height < crop.height - 1)) {
    const tm = { w: trimBox.width / MM, h: trimBox.height / MM };
    if (!near(tm.w, t.w) || !near(tm.h, t.h)) throw new PrintFileError(`master_trimbox_${round(tm.w, 1)}x${round(tm.h, 1)}mm_not_${t.w}x${t.h}`);
    const b = BLEED_MM * MM;
    const source = { x: trimBox.x - b, y: trimBox.y - b, width: trimBox.width + 2 * b, height: trimBox.height + 2 * b };
    if (source.x < crop.x - 0.5 || source.y < crop.y - 0.5 || source.x + source.width > crop.x + crop.width + 0.5 || source.y + source.height > crop.y + crop.height + 0.5) {
      throw new PrintFileError('master_bleed_under_4mm');
    }
    return { mode: 'bleed' as const, source, scale: 1, masterMm: tm, aspectDiff: 0 };
  }
  // 2. Trim only: uniform scale, white bleed. Never for a coloured / full-bleed background.
  const aspectDiff = Math.abs(cropMm.w / cropMm.h - t.w / t.h) / (t.w / t.h);
  if (aspectDiff > MAX_ASPECT_DIFF) throw new PrintFileError(`aspect_mismatch_${round(aspectDiff * 100, 2)}pct`);
  const scale = Math.min((t.w * MM) / crop.width, (t.h * MM) / crop.height);
  if (Math.abs(scale - 1) > MAX_SCALE_DIFF) throw new PrintFileError(`master_size_${round(cropMm.w, 1)}x${round(cropMm.h, 1)}mm_not_${t.w}x${t.h}`);
  if ((target.background ?? 'white') !== 'white') throw new PrintFileError('master_needs_bleed');
  return { mode: 'trim' as const, source: crop, scale, masterMm: cropMm, aspectDiff };
}

export async function buildProductionPdf(pdfLib: PdfLib, master: Uint8Array, v: PrintTarget): Promise<ProductionFile> {
  const { PDFDocument, rgb, PDFName, PDFArray, PDFNumber } = pdfLib;
  const src = await PDFDocument.load(master, { updateMetadata: false });
  if (src.getPageCount() !== 1) throw new PrintFileError(`master_pages_${src.getPageCount()}`);
  const page = src.getPage(0);
  const plan = planPlacement(pdfLib, page, v);
  const box = plan.source;

  const out = await PDFDocument.create({ updateMetadata: false });
  const embedded = await out.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
  const b = BLEED_MM * MM;
  const trimW = v.trimMm.w * MM;
  const trimH = v.trimMm.h * MM;
  const pageW = trimW + 2 * b;
  const pageH = trimH + 2 * b;
  const p = out.addPage([pageW, pageH]);
  if (plan.mode === 'trim') {
    // White paper under everything, bleed included; the artwork centred in the trim (sub-mm sliver at most).
    p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(1, 1, 1) });
    const w = box.width * plan.scale;
    const h = box.height * plan.scale;
    p.drawPage(embedded, { x: b + (trimW - w) / 2, y: b + (trimH - h) / 2, width: w, height: h });
  } else {
    // The master's own bleed is printed: its trim lands exactly on ours.
    p.drawPage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
  }

  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    const a = PDFArray.withContext(out.context);
    [x0, y0, x1, y1].forEach((n) => a.push(PDFNumber.of(round(n, 4))));
    return a;
  };
  p.node.set(PDFName.of('TrimBox'), rect(b, b, b + trimW, b + trimH));
  p.node.set(PDFName.of('BleedBox'), rect(0, 0, pageW, pageH));
  out.setTitle(`${v.title ?? 'Family Definition'} ${v.label} natural wood framed poster (production)`);
  out.setProducer(PRODUCER);
  out.setCreator(PRODUCER);
  out.setCreationDate(FIXED_DATE);
  out.setModificationDate(FIXED_DATE);
  const bytes: Uint8Array = await out.save({ useObjectStreams: false });
  return {
    bytes, sha256: await sha256Hex(bytes), masterSha256: await sha256Hex(master),
    pageMm: { w: round(pageW / MM, 2), h: round(pageH / MM, 2) }, trimMm: { ...v.trimMm }, bleedMm: BLEED_MM,
    masterMm: { w: round(plan.masterMm.w, 2), h: round(plan.masterMm.h, 2) }, scale: round(plan.scale, 5), aspectDiff: round(plan.aspectDiff, 6), mode: plan.mode,
  };
}
