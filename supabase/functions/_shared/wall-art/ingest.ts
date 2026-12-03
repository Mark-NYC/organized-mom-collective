/**
 * Artwork ingestion checks for externally created masters (no artwork is created here).
 *
 *  PDF master (the production source): one portrait page, metric trim (or trim + 4 mm bleed, or a TrimBox),
 *    no rotation, every font that draws text embedded (or text outlined; a declared font that draws nothing warns), raster images at least 150 dpi at print size
 *    (300 recommended), no encryption, no JavaScript. The placement is decided by print-file.ts
 *    planPlacement, the same function the builder uses.
 *  SVG master (the editable vector source, preserved): physical width/height or a viewBox with the size's
 *    aspect ratio, text converted to outlines (no <text>, no @font-face), no scripts, no external
 *    references. SVGs are validated and stored but production files are built from the PDF master:
 *    a faithful SVG → PDF/X conversion (fonts, gradients, masks, colour) isn't something to approximate.
 *
 * Returns a report; `ok` false means the file must not be used. Warnings need a human look.
 */
import { BLEED_MM, SAFE_MM } from './catalog.ts';
import { planPlacement, MM, PrintFileError, type PdfLib, type PrintTarget } from './print-file.ts';

export interface FontInfo { name: string; subtype: string; embedded: boolean }
export interface ImageInfo { name: string; px: { w: number; h: number }; dpi: number | null }
export interface IngestReport {
  kind: 'pdf' | 'svg';
  ok: boolean;
  errors: string[];
  warnings: string[];
  pages?: number;
  pageMm?: { w: number; h: number };
  mode?: 'trim' | 'bleed';
  scale?: number;
  fonts?: FontInfo[];
  images?: ImageInfo[];
  outlinedText?: boolean;
  outputIntent?: boolean;
  aspect?: { file: number; trim: number; diff: number };
}

export const MIN_DPI = 150;
export const GOOD_DPI = 300;
export const MAX_MASTER_BYTES = 60 * 1024 * 1024;
const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p;

export function sniffKind(bytes: Uint8Array): 'pdf' | 'svg' | null {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 1024));
  if (head.startsWith('%PDF-')) return 'pdf';
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

// ------------------------------------------------------------------------------------------ PDF
type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

/** Minimal content-stream tokenizer: numbers, names and operators; skips strings, arrays, dicts and inline images. */
export function* contentTokens(src: string): Generator<{ t: 'num' | 'name' | 'op'; v: string }> {
  let i = 0;
  const n = src.length;
  const ws = (c: string) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
  const delim = (c: string) => '()<>[]{}/%'.includes(c);
  while (i < n) {
    const c = src[i];
    if (ws(c)) { i++; continue; }
    if (c === '%') { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; }
    if (c === '(') { // literal string with nesting and escapes
      let depth = 1; i++;
      while (i < n && depth) { const d = src[i]; if (d === '\\') i += 2; else { if (d === '(') depth++; else if (d === ')') depth--; i++; } }
      yield { t: 'op', v: '__str' }; continue;
    }
    if (c === '<' && src[i + 1] === '<') { i += 2; yield { t: 'op', v: '<<' }; continue; }
    if (c === '>' && src[i + 1] === '>') { i += 2; yield { t: 'op', v: '>>' }; continue; }
    if (c === '<') { while (i < n && src[i] !== '>') i++; i++; yield { t: 'op', v: '__str' }; continue; }
    if (c === '[' || c === ']' || c === '{' || c === '}') { i++; yield { t: 'op', v: c }; continue; }
    if (c === '/') { let j = i + 1; while (j < n && !ws(src[j]) && !delim(src[j])) j++; yield { t: 'name', v: src.slice(i + 1, j) }; i = j; continue; }
    let j = i; while (j < n && !ws(src[j]) && !delim(src[j])) j++;
    if (j === i) { i++; continue; }
    const w = src.slice(i, j); i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { yield { t: 'num', v: w }; continue; }
    if (w === 'ID') { // inline image data: skip to EI
      const end = src.indexOf('EI', i);
      i = end < 0 ? n : end + 2;
      yield { t: 'op', v: '__inline_image' }; continue;
    }
    yield { t: 'op', v: w };
  }
}

/** Walks a page: embedded fonts, image XObjects with their effective print resolution, nested forms. */
// deno-lint-ignore no-explicit-any
function walk(pdfLib: PdfLib, doc: any, page: any, printScale: number) {
  const { PDFName, PDFDict, PDFRawStream, PDFArray, decodePDFRawStream } = pdfLib;
  const fonts = new Map<string, FontInfo>();
  const images: ImageInfo[] = [];
  const warnings: string[] = [];
  let inlineImages = 0;
  let textOps = 0;
  const seen = new Set<unknown>();
  // deno-lint-ignore no-explicit-any
  const resolve = (x: any) => (x ? doc.context.lookup(x) : x);
  // deno-lint-ignore no-explicit-any
  const fontInfo = (key: string, f: any) => {
    if (!(f instanceof PDFDict) || fonts.has(key)) return;
    const subtype = String(f.get(PDFName.of('Subtype')) ?? '').replace('/', '');
    const base = String(f.get(PDFName.of('BaseFont')) ?? key).replace('/', '');
    let desc = resolve(f.get(PDFName.of('FontDescriptor')));
    if (subtype === 'Type0') {
      const kids = resolve(f.get(PDFName.of('DescendantFonts')));
      const kid = kids instanceof PDFArray ? resolve(kids.get(0)) : null;
      desc = kid instanceof PDFDict ? resolve(kid.get(PDFName.of('FontDescriptor'))) : null;
    }
    const embedded = subtype === 'Type3' || (desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.has(PDFName.of(k))));
    fonts.set(`${base}|${subtype}`, { name: base, subtype, embedded });
  };
  // deno-lint-ignore no-explicit-any
  const visit = (contents: Uint8Array[], resources: any, ctm0: Mat, depth: number) => {
    if (depth > 12) return;
    const res = resolve(resources);
    const fontDict = res instanceof PDFDict ? resolve(res.get(PDFName.of('Font'))) : null;
    if (fontDict instanceof PDFDict) for (const [k, v] of fontDict.entries()) fontInfo(String(k), resolve(v));
    const xobjects = res instanceof PDFDict ? resolve(res.get(PDFName.of('XObject'))) : null;
    const stack: Mat[] = [];
    let ctm = ctm0;
    const nums: (number | string)[] = [];
    const src = contents.map((c) => new TextDecoder('latin1').decode(c)).join('\n');
    for (const tok of contentTokens(src)) {
      if (tok.t === 'num') { nums.push(Number(tok.v)); continue; }
      if (tok.t === 'name') { nums.push(tok.v); continue; }
      const op = tok.v;
      if (op === 'q') stack.push(ctm);
      else if (op === 'Q') ctm = stack.pop() ?? ctm0;
      else if (op === 'cm' && nums.length >= 6) ctm = mul(nums.slice(-6).map(Number) as Mat, ctm);
      else if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') textOps++;
      else if (op === '__inline_image') inlineImages++;
      else if (op === 'Do') {
        const name = String(nums[nums.length - 1] ?? '');
        const ref = xobjects instanceof PDFDict ? xobjects.get(PDFName.of(name)) : null;
        const x = resolve(ref);
        if (x instanceof PDFRawStream) {
          const sub = String(x.dict.get(PDFName.of('Subtype')) ?? '');
          if (sub === '/Image') {
            const pw = Number(resolve(x.dict.get(PDFName.of('Width')))?.asNumber?.() ?? 0);
            const ph = Number(resolve(x.dict.get(PDFName.of('Height')))?.asNumber?.() ?? 0);
            const wPt = Math.hypot(ctm[0], ctm[1]) * printScale;
            const hPt = Math.hypot(ctm[2], ctm[3]) * printScale;
            const dpi = wPt > 0 && hPt > 0 ? Math.min(pw / (wPt / 72), ph / (hPt / 72)) : null;
            images.push({ name, px: { w: pw, h: ph }, dpi: dpi == null ? null : Math.round(dpi) });
          } else if (sub === '/Form' && !seen.has(ref ?? x)) {
            seen.add(ref ?? x);
            const mArr = resolve(x.dict.get(PDFName.of('Matrix')));
            const m: Mat = mArr instanceof PDFArray && mArr.size() === 6 ? [0, 1, 2, 3, 4, 5].map((i) => resolve(mArr.get(i)).asNumber()) as Mat : [1, 0, 0, 1, 0, 0];
            let bytes: Uint8Array;
            try { bytes = decodePDFRawStream(x).decode(); } catch { warnings.push(`Form ${name} could not be decoded; check it by eye`); continue; }
            visit([bytes], x.dict.get(PDFName.of('Resources')) ?? resources, mul(m, ctm), depth + 1);
          }
        }
      }
      nums.length = 0;
    }
  };
  const contents: Uint8Array[] = [];
  const c = resolve(page.node.get(PDFName.of('Contents')));
  const streams = c instanceof PDFArray ? c.asArray().map(resolve) : [c];
  for (const s of streams) {
    if (s instanceof PDFRawStream) {
      try { contents.push(decodePDFRawStream(s).decode()); } catch { warnings.push('A page content stream could not be decoded; check it by eye'); }
    } else if (s && typeof s.getContents === 'function') contents.push(s.getContents());
  }
  visit(contents, page.node.get(PDFName.of('Resources')), [1, 0, 0, 1, 0, 0], 0);
  return { fonts: [...fonts.values()], images, inlineImages, textOps, warnings };
}

export async function inspectPdfMaster(pdfLib: PdfLib, bytes: Uint8Array, target: PrintTarget): Promise<IngestReport> {
  const r: IngestReport = { kind: 'pdf', ok: false, errors: [], warnings: [] };
  if (bytes.length > MAX_MASTER_BYTES) { r.errors.push('file_too_large'); return r; }
  const text = new TextDecoder('latin1').decode(bytes);
  if (/\/Encrypt\s/.test(text)) { r.errors.push('pdf_encrypted'); return r; }
  if (/\/(JavaScript|JS|Launch)\b/.test(text)) r.errors.push('pdf_contains_actions');
  // deno-lint-ignore no-explicit-any
  let doc: any;
  try { doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false }); } catch { r.errors.push('pdf_unreadable'); return r; }
  r.pages = doc.getPageCount();
  if (r.pages !== 1) { r.errors.push(`master_pages_${r.pages}`); return r; }
  const page = doc.getPage(0);
  const crop = page.getCropBox();
  r.pageMm = { w: round(crop.width / MM), h: round(crop.height / MM) };
  r.aspect = { file: round(crop.width / crop.height, 4), trim: round(target.trimMm.w / target.trimMm.h, 4), diff: round(Math.abs(crop.width / crop.height - target.trimMm.w / target.trimMm.h) / (target.trimMm.w / target.trimMm.h), 4) };
  let printScale = 1;
  try {
    const plan = planPlacement(pdfLib, page, target);
    r.mode = plan.mode; r.scale = round(plan.scale, 5); printScale = plan.scale;
    if (plan.mode === 'trim' && Math.abs(plan.scale - 1) > 0.001) r.warnings.push(`Not the exact metric trim: scaled ${round((plan.scale - 1) * 100, 2)} % to ${target.trimMm.w} × ${target.trimMm.h} mm`);
    if (plan.mode === 'trim') r.warnings.push(`No bleed in the file: a ${BLEED_MM} mm white bleed is added. Keep artwork at least ${SAFE_MM} mm inside the trim.`);
  } catch (e) {
    if (e instanceof PrintFileError) r.errors.push(e.message); else throw e;
  }
  const w = walk(pdfLib, doc, page, printScale);
  r.fonts = w.fonts;
  r.images = w.images;
  r.warnings.push(...w.warnings);
  // Outlined = nothing on the page is drawn as text. Exporters (ReportLab) often declare a default font and set it
  // without drawing a glyph; an unembedded font that draws nothing can't print wrong, so it's a warning, not a refusal.
  r.outlinedText = w.textOps === 0;
  for (const f of w.fonts) {
    if (f.embedded) continue;
    if (w.textOps) r.errors.push(`font_not_embedded:${f.name}`);
    else r.warnings.push(`Font ${f.name} is declared but not embedded; no text is drawn on the page (lettering is outlined), so nothing prints in it`);
  }
  for (const i of w.images) {
    if (i.dpi != null && i.dpi < MIN_DPI) r.errors.push(`image_${i.name}_${i.dpi}dpi_below_${MIN_DPI}`);
    else if (i.dpi != null && i.dpi < GOOD_DPI) r.warnings.push(`Image ${i.name} prints at ${i.dpi} dpi (300 recommended)`);
    else if (i.dpi == null) r.warnings.push(`Image ${i.name}: print resolution unknown; check it`);
  }
  if (w.inlineImages) r.warnings.push(`${w.inlineImages} inline image(s): resolution not measured; check them`);
  r.outputIntent = /\/OutputIntents\b/.test(text);
  if (!r.outputIntent) r.warnings.push('No PDF/X output intent (Gelato recommends PDF/X-4, GRACoL 2006). Accepted, as for the existing wall art.');
  r.ok = r.errors.length === 0;
  return r;
}

// ------------------------------------------------------------------------------------------ SVG
const UNIT_MM: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96 };

function lengthMm(v: string | undefined): { mm: number; unit: string } | null {
  const m = v?.trim().match(/^([0-9]*\.?[0-9]+)\s*(mm|cm|in|pt|pc|px)?$/i);
  if (!m) return null;
  const unit = (m[2] ?? 'px').toLowerCase();
  return { mm: Number(m[1]) * UNIT_MM[unit], unit };
}

export function inspectSvgMaster(bytes: Uint8Array, target: PrintTarget): IngestReport {
  const r: IngestReport = { kind: 'svg', ok: false, errors: [], warnings: [] };
  if (bytes.length > MAX_MASTER_BYTES) { r.errors.push('file_too_large'); return r; }
  const s = new TextDecoder('utf-8').decode(bytes);
  const root = s.match(/<svg\b([^>]*)>/i);
  if (!root) { r.errors.push('svg_unreadable'); return r; }
  const attr = (name: string) => root[1].match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
  if (/<script\b/i.test(s) || /\son[a-z]+\s*=/i.test(s)) r.errors.push('svg_contains_script');
  if (/<!ENTITY/i.test(s)) r.errors.push('svg_contains_entities');
  if (/(?:xlink:)?href\s*=\s*["'](?!#|data:)/i.test(s) || /url\(\s*["']?(?!#|data:)/i.test(s) || /@import/i.test(s)) r.errors.push('svg_external_reference');
  r.outlinedText = !/<(text|tspan|textPath)\b/i.test(s) && !/@font-face/i.test(s);
  if (!r.outlinedText) r.errors.push('svg_text_not_outlined');
  if (/<image\b/i.test(s)) r.warnings.push('Embedded raster image: check its resolution at print size (300 dpi recommended)');
  if (/<(filter|mask|foreignObject)\b/i.test(s)) r.warnings.push('Filters, masks or foreignObject: check the PDF export carefully');
  const vb = attr('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const wl = lengthMm(attr('width'));
  const hl = lengthMm(attr('height'));
  let w = 0; let h = 0;
  if (wl && hl && !/%/.test(attr('width') ?? '')) { w = wl.mm; h = hl.mm; if (wl.unit === 'px' || hl.unit === 'px') r.warnings.push('Size given in px (read as 96 px per inch); export with mm or in units'); }
  else if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) { w = vb[2]; h = vb[3]; r.warnings.push('No physical width/height: only the viewBox aspect ratio was checked'); }
  else { r.errors.push('svg_no_size'); }
  if (w && h) {
    const t = target.trimMm;
    r.pageMm = { w: round(w), h: round(h) };
    const exactTrim = Math.abs(w - t.w) <= 0.6 && Math.abs(h - t.h) <= 0.6;
    const withBleed = Math.abs(w - t.w - 2 * BLEED_MM) <= 0.6 && Math.abs(h - t.h - 2 * BLEED_MM) <= 0.6;
    const ratio = w / h;
    const trimRatio = t.w / t.h;
    r.aspect = { file: round(ratio, 4), trim: round(trimRatio, 4), diff: round(Math.abs(ratio - trimRatio) / trimRatio, 4) };
    if (w >= h) r.errors.push('master_not_portrait');
    else if (withBleed) r.mode = 'bleed';
    else if (exactTrim) r.mode = 'trim';
    else if (r.aspect.diff > 0.005) r.errors.push(`aspect_mismatch_${round(r.aspect.diff * 100)}pct`);
    else r.warnings.push(`Not the exact metric trim (${round(w)} × ${round(h)} mm)`);
  }
  r.warnings.push('SVG kept as the editable vector source. Upload the matching PDF master to build the production file.');
  r.ok = r.errors.length === 0;
  return r;
}

export async function inspectMaster(pdfLib: PdfLib, bytes: Uint8Array, target: PrintTarget): Promise<IngestReport> {
  const kind = sniffKind(bytes);
  if (kind === 'pdf') return inspectPdfMaster(pdfLib, bytes, target);
  if (kind === 'svg') return inspectSvgMaster(bytes, target);
  return { kind: 'pdf', ok: false, errors: ['not_pdf_or_svg'], warnings: [] };
}
