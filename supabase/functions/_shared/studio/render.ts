/**
 * Scene → print PDF and Scene → SVG. Both draw the identical shapes.
 *
 * PDF: one page of trim + bleed on every side, TrimBox and BleedBox set, the paper color across the whole
 * page (including any artwork drawn into the bleed), every mark a vector path (glyph outlines: no embedded
 * fonts, no images), fixed metadata so the same input always gives the same bytes (SHA-256 identifies the
 * file). Runtime-neutral: pdf-lib is passed in.
 */
import type { Cmd } from './geometry.ts';
import type { Scene } from './scene.ts';
import { sha256Hex } from './fonts.ts';

// deno-lint-ignore no-explicit-any
export type PdfLib = any;
const PT = 72 / 25.4;
export const RENDERER = 'omc-studio-render v1';

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export interface PrintPdf { bytes: Uint8Array; sha256: string; pageMm: { w: number; h: number }; trimMm: { w: number; h: number }; bleedMm: number }

export async function renderScenePdf(lib: PdfLib, scene: Scene, bleedMm: number, meta: { title: string; subject: string }): Promise<PrintPdf> {
  const { w, h } = scene.trimMm;
  const pageW = (w + 2 * bleedMm) * PT, pageH = (h + 2 * bleedMm) * PT;
  const doc = await lib.PDFDocument.create({ updateMetadata: false });
  const fixed = new Date('2026-12-04T00:00:00Z');
  doc.setTitle(meta.title); doc.setSubject(meta.subject); doc.setAuthor('Organized Mom Collective');
  doc.setProducer(RENDERER); doc.setCreator(RENDERER); doc.setCreationDate(fixed); doc.setModificationDate(fixed);
  const page = doc.addPage([pageW, pageH]);
  page.setTrimBox(bleedMm * PT, bleedMm * PT, w * PT, h * PT);
  page.setBleedBox(0, 0, pageW, pageH);
  const N = (n: number) => lib.PDFNumber.of(Math.round(n * 1000) / 1000);
  const op = (name: string, ...args: number[]) => lib.PDFOperator.of(name, args.map(N));
  const X = (x: number) => (bleedMm + x) * PT;
  const Y = (y: number) => pageH - (bleedMm + y) * PT;
  const ops: unknown[] = [];
  const path = (cmds: Cmd[]) => {
    for (const c of cmds) {
      if (c[0] === 'M') ops.push(op('m', X(c[1]), Y(c[2])));
      else if (c[0] === 'L') ops.push(op('l', X(c[1]), Y(c[2])));
      else if (c[0] === 'C') ops.push(op('c', X(c[1]), Y(c[2]), X(c[3]), Y(c[4]), X(c[5]), Y(c[6])));
      else ops.push(op('h'));
    }
  };
  ops.push(op('q'), op('rg', ...hexToRgb(scene.paper)), op('re', 0, 0, pageW, pageH), op('f'), op('Q'));
  for (const s of scene.shapes) {
    if (!s.cmds.length) continue;
    ops.push(op('q'));
    if (s.kind === 'fill') { ops.push(op('rg', ...hexToRgb(s.color))); path(s.cmds); ops.push(op(s.rule === 'evenodd' ? 'f*' : 'f')); }
    else { ops.push(op('RG', ...hexToRgb(s.color)), op('w', s.width * PT), op('J', 1), op('j', 1)); path(s.cmds); ops.push(op('S')); }
    ops.push(op('Q'));
  }
  page.pushOperators(...ops);
  const bytes: Uint8Array = await doc.save({ useObjectStreams: false });
  return { bytes, sha256: await sha256Hex(bytes), pageMm: { w: w + 2 * bleedMm, h: h + 2 * bleedMm }, trimMm: { w, h }, bleedMm };
}

const f = (n: number) => String(Math.round(n * 1000) / 1000);
export function cmdsToD(cmds: Cmd[]): string {
  return cmds.map((c) => (c[0] === 'Z' ? 'Z' : c[0] + c.slice(1).map((n) => f(n as number)).join(' '))).join('');
}

/** SVG of the trim (viewBox in mm). The same shapes as the PDF; used for previews and mockups. */
export function renderSceneSvg(scene: Scene, opts: { widthPx?: number } = {}): string {
  const { w, h } = scene.trimMm;
  const size = opts.widthPx ? ` width="${opts.widthPx}" height="${Math.round((opts.widthPx * h) / w)}"` : '';
  const body = scene.shapes.filter((s) => s.cmds.length).map((s) => s.kind === 'fill'
    ? `<path d="${cmdsToD(s.cmds)}" fill="${s.color}" fill-rule="${s.rule}"/>`
    : `<path d="${cmdsToD(s.cmds)}" fill="none" stroke="${s.color}" stroke-width="${f(s.width)}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}"${size}><rect width="${f(w)}" height="${f(h)}" fill="${scene.paper}"/>${body}</svg>`;
}

/** Stable fingerprint of a scene's geometry: engine version tests pin it. */
export async function sceneHash(scene: Scene): Promise<string> {
  return sha256Hex(new TextEncoder().encode(renderSceneSvg(scene)));
}
