// Renders representative Family House Rules print PDFs (and PNG proofs when pdftoppm exists)
// into design/house-rules/samples/. Usage: node --experimental-strip-types scripts/render-house-rules-samples.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { DEFAULT_DESIGN, FONTS, VARIANTS } from '../supabase/functions/_shared/house-rules/design.ts';
import { loadFonts, renderSignPdf } from '../supabase/functions/_shared/house-rules/pdf.ts';

const out = 'design/house-rules/samples';
mkdirSync(out, { recursive: true });
const fonts = await loadFonts(fontkit, async (k) => new Uint8Array(readFileSync(`public${FONTS[k].path}${k}.ttf`)), Object.keys(FONTS));
const five = ['Be kind.', 'Tell the truth.', 'Help each other.', 'Say you’re sorry.', 'Have fun together.'];
const fifteen = [...DEFAULT_DESIGN.rules, 'Do your best.', 'Clean up after yourself.', 'Use kind words.', 'Ask for help.', 'Try new things.'];
const samples = [
  // One per Gelato product, each in a different design and color.
  ['canvas-slim-12x36-farmhouse-default', { ...DEFAULT_DESIGN }],
  ['canvas-slim-8x24-serif', { ...DEFAULT_DESIGN, template: 'serif', background: 'ivory', text: 'espresso', size: '8x24' }],
  ['canvas-thick-12x36-minimal', { ...DEFAULT_DESIGN, template: 'minimal', background: 'linen', text: 'charcoal', material: 'canvas-thick' }],
  ['canvas-thick-8x24-farmhouse-charcoal', { ...DEFAULT_DESIGN, heading: 'family-name', family: 'Montgomery-Fitzgerald', rules: five, background: 'charcoal', text: 'cream', material: 'canvas-thick', size: '8x24' }],
  ['wood-10-12x36-serif-sage-custom', { ...DEFAULT_DESIGN, template: 'serif', heading: 'custom', customHeading: 'In This Home We Are Family', background: 'sage', text: 'olive', material: 'wood-10', size: '12x36' }],
  ['wood-10-8x24-minimal-navy', { ...DEFAULT_DESIGN, template: 'minimal', heading: 'what-matters', family: 'García', background: 'warm-white', text: 'navy', material: 'wood-10', size: '8x24' }],
  ['wood-20-12x36-farmhouse-agreements', { ...DEFAULT_DESIGN, heading: 'our-family-agreements', background: 'greige', text: 'black', material: 'wood-20' }],
  ['wood-20-8x24-serif-espresso', { ...DEFAULT_DESIGN, template: 'serif', heading: 'in-this-home', background: 'espresso', text: 'cream', material: 'wood-20', size: '8x24' }],
  // Edge cases: maximum content and minimum content.
  ['edge-minimal-8x24-15-rules', { ...DEFAULT_DESIGN, template: 'minimal', background: 'linen', text: 'charcoal', size: '8x24', rules: fifteen }],
  ['edge-farmhouse-8x24-15-max-length-rules', { ...DEFAULT_DESIGN, size: '8x24', rules: Array(15).fill('We always speak kindly to each other at home') }],
  ['edge-serif-12x36-5-rules-special-characters', { ...DEFAULT_DESIGN, template: 'serif', background: 'ivory', text: 'espresso', family: 'O’Brien-Núñez', rules: ['Say “please” & “thank you.”', 'Don’t give up!', 'Ça va? Ask how they’re doing.', 'Share 50/50.', 'Be kind—always.'] }],
];
const report = [];
for (const [name, p] of samples) {
  const r = await renderSignPdf(PDFLib, fonts, p);
  writeFileSync(`${out}/${name}.pdf`, r.bytes);
  report.push({ name, variant: VARIANTS.find((v) => v.productUid === r.productUid).key, pageMm: r.pageMm, frontMm: r.frontMm, extraMm: r.extraMm, clearanceMm: Object.fromEntries(Object.entries(r.inkClearanceMm).map(([k, v]) => [k, +v.toFixed(1)])), sha256: r.sha256, bytes: r.bytes.length });
  try {
    execFileSync('pdftoppm', ['-png', '-r', '30', '-singlefile', `${out}/${name}.pdf`, `${out}/${name}`]);
    // Proof with guides: solid = visible front (canvas edge / wood trim), dashed = lettering safe area.
    const px = 30 / 25.4, e = r.extraMm, safe = e + (p.material.startsWith('canvas') ? 12 : 6);
    const rect = (inset, w, h) => `rectangle ${(inset * px).toFixed(1)},${(inset * px).toFixed(1)} ${((w - inset) * px).toFixed(1)},${((h - inset) * px).toFixed(1)}`;
    execFileSync('convert', [`${out}/${name}.png`, '-fill', 'none', '-stroke', '#d0006f', '-strokewidth', '1', '-draw', rect(e, r.pageMm.w, r.pageMm.h),
      '-stroke', '#0077cc', '-draw', `stroke-dasharray 4 3 ${rect(safe, r.pageMm.w, r.pageMm.h)}`, '-define', 'png:exclude-chunks=date,time', `${out}/${name}-guides.png`]);
  } catch { /* pdftoppm / ImageMagick optional */ }
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 1));
