/**
 * Renders Family Values Poster print files locally, with the same code the Edge Function uses,
 * for proofing and for the physical sample order. Output: family-values-samples/ (git-ignored).
 *
 *   node scripts/render-family-values-samples.mts            sample design, every pairing × size
 *   node scripts/render-family-values-samples.mts design.json one design (Personalization JSON)
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { DEFAULT_VALUES, inkExtentMm, normalizePersonalization, PAIRINGS, SAFE_MARGIN_MM, SIZES, type SizeKey } from '../supabase/functions/_shared/family-values/design.ts';
import { loadFonts, renderPosterPdf, type Fontkit, type PdfLib } from '../supabase/functions/_shared/family-values/pdf.ts';

const out = 'family-values-samples';
await mkdir(out, { recursive: true });
const fonts = await loadFonts(fontkit as unknown as Fontkit, async (k) => new Uint8Array(await readFile(`public/fonts/family-values/${k}.ttf`)));
const designs = process.argv[2]
  ? [JSON.parse(await readFile(process.argv[2], 'utf8'))]
  : PAIRINGS.flatMap((p) => (Object.keys(SIZES) as SizeKey[]).map((size) => ({
      family: 'Anderson', values: DEFAULT_VALUES.map((v) => v[0]), descriptions: DEFAULT_VALUES.map((v) => v[1]),
      established: '', pairing: p.id, size, hanger: 'natural-wood',
    })));
for (const input of designs) {
  const parsed = normalizePersonalization(input);
  if (!parsed.ok) { console.error(parsed.errors.join('\n')); process.exit(1); }
  const p = parsed.value;
  const r = await renderPosterPdf(PDFLib as unknown as PdfLib, fonts, p);
  const ink = inkExtentMm(r.layout, p.size);
  const name = `${p.pairing}-${p.size}-${p.hanger}.pdf`;
  await writeFile(`${out}/${name}`, r.bytes);
  const safe = ink.top >= SAFE_MARGIN_MM && ink.trimHeight - ink.bottom >= SAFE_MARGIN_MM;
  console.log(`${name}  ${r.pageMm.w}×${r.pageMm.h} mm page (trim ${r.trimMm.w}×${r.trimMm.h}, bleed ${r.bleedMm})  text ${ink.top.toFixed(1)}–${ink.bottom.toFixed(1)} mm  ${safe ? 'clear of hanger' : 'INSIDE HANGER ZONE'}  sha256 ${r.sha256.slice(0, 12)}`);
}
