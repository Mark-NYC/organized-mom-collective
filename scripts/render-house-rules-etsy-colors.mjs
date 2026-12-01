// Renders the Etsy color-selection listing image for the Family House Rules canvas (3000 × 2400 px) from
// the SAME mapping the order import uses (ETSY_COLOR_COMBINATIONS) and the builder's own layout engine,
// fonts and palette: each tile is the real sign layout (Modern Farmhouse, default words) in that pair.
// Numbers and labels are printed exactly as the Etsy dropdown options. Usage:
//   node --experimental-strip-types scripts/render-house-rules-etsy-colors.mjs
// Writes design/etsy/house-rules/etsy-color-combinations-3000x2400.{png,jpg} and a JSON manifest.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fontkit from '@pdf-lib/fontkit';
import { BACKGROUNDS, DEFAULT_DESIGN, DESIGN, FONTS, fitDesign, TEXT_COLORS } from '../supabase/functions/_shared/house-rules/design.ts';
import { fontkitMeasurer, loadFonts } from '../supabase/functions/_shared/house-rules/pdf.ts';
import { checkEtsyMapping, ETSY_COLOR_COMBINATIONS, etsyColorOption } from '../supabase/functions/_shared/house-rules/etsy.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const OUT = 'design/etsy/house-rules';
const W = 3000, H = 2400;
mkdirSync(OUT, { recursive: true });

const bad = checkEtsyMapping().filter((c) => !c.ok);
if (bad.length) throw new Error(`Mapping check failed: ${bad.map((c) => c.id).join(', ')}`);

const fonts = await loadFonts(fontkit, async (k) => new Uint8Array(readFileSync(`public${FONTS[k].path}${k}.ttf`)), Object.keys(FONTS));
const measurer = fontkitMeasurer(fonts);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The builder's layout as SVG markup (same drawing rules as src/lib/house-rules-render.ts drawLayout). */
function signSvg(layout) {
  const parts = [`<rect x="0" y="0" width="${layout.width}" height="${layout.height}" fill="${layout.background}"/>`];
  for (const s of layout.shapes) {
    if (s.kind === 'line') parts.push(`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${s.color}" stroke-width="${s.width}"/>`);
    else if (s.kind === 'rect') parts.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="none" stroke="${s.color}" stroke-width="${s.width}"/>`);
    else parts.push(`<path d="M${s.cx} ${s.cy - s.r}L${s.cx + s.r} ${s.cy}L${s.cx} ${s.cy + s.r}L${s.cx - s.r} ${s.cy}Z" fill="${s.color}"/>`);
  }
  for (const r of layout.runs) {
    parts.push(`<text x="${r.x}" y="${r.baseline}" fill="${r.color}" style="font-family:'${FONTS[r.font].cssFamily}';font-size:${r.size}px;letter-spacing:${r.letterSpacing}em;font-kerning:normal${r.letterSpacing ? ';font-variant-ligatures:none' : ''}">${esc(r.text)}</text>`);
  }
  return `<svg viewBox="0 0 ${DESIGN.width} ${DESIGN.height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

const tiles = ETSY_COLOR_COMBINATIONS.map((c) => {
  const p = { ...DEFAULT_DESIGN, template: 'farmhouse', background: c.background, text: c.text };
  const fit = fitDesign(p, measurer);
  if (!fit.ok) throw new Error(`${c.id} does not fit`);
  return { c, svg: signSvg(fit.layout), bg: BACKGROUNDS.find((b) => b.key === c.background).hex };
});

// Fonts embedded (a page set from a string can't read local files): the same woff2 files the website serves.
const face = Object.keys(FONTS).map((k) => `@font-face{font-family:'${FONTS[k].cssFamily}';src:url('data:font/woff2;base64,${readFileSync(`public${FONTS[k].path}${k}.woff2`).toString('base64')}') format('woff2')}`).join('\n');
const label = FONTS['montserrat-600'].cssFamily, body = FONTS['montserrat-400'].cssFamily, serif = FONTS['cormorant-garamond'].cssFamily;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${face}
*{box-sizing:border-box;margin:0;padding:0}
body{width:${W}px;height:${H}px;background:#FBF7F1;color:#2E2C29;font-family:'${body}';overflow:hidden}
header{height:340px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px}
h1{font-family:'${serif}';font-weight:400;font-size:118px;line-height:1}
.sub{font-family:'${label}';font-size:34px;letter-spacing:.22em;text-transform:uppercase;color:#6E675F}
main{display:grid;grid-template-columns:repeat(7,1fr);gap:70px 40px;padding:0 90px}
.tile{display:flex;flex-direction:column;align-items:center}
.sign{width:252px;height:756px;box-shadow:0 14px 26px rgba(40,32,24,.18),0 2px 5px rgba(40,32,24,.12);outline:1px solid rgba(0,0,0,.08)}
.sign svg{display:block;width:100%;height:100%}
.num{margin-top:34px;font-family:'${label}';font-size:54px;line-height:1;letter-spacing:.04em}
.name{margin-top:14px;font-family:'${body}';font-size:30px;line-height:1.3;text-align:center;max-width:340px}
</style></head><body>
<header><h1>Choose your color combination</h1><p class="sub">Select the number in the Color Combination box</p></header>
<main>${tiles.map((t) => `<div class="tile" data-id="${t.c.id}"><div class="sign">${t.svg}</div><p class="num">${t.c.id}</p><p class="name">${esc(t.c.backgroundName)} +<br>${esc(t.c.letteringName)}</p></div>`).join('')}</main>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(async (families) => { await Promise.all(families.map((f) => document.fonts.load(`40px '${f}'`))); await document.fonts.ready; }, Object.values(FONTS).map((f) => f.cssFamily));
const missing = await page.evaluate((families) => families.filter((f) => !document.fonts.check(`40px '${f}'`)), [...new Set(Object.values(FONTS).map((f) => f.cssFamily))]);
if (missing.length) throw new Error(`Fonts not loaded: ${missing.join(', ')}`);
const usedFamilies = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
if (usedFamilies.length < 4) throw new Error(`Only ${usedFamilies.length} fonts loaded`);
// Every label on the image, read back from the rendered page, must equal the Etsy option exactly.
const shown = await page.$$eval('.tile', (els) => els.map((e) => `${e.querySelector('.num').innerText} ${e.querySelector('.name').innerText}`.replace(/\s+/g, ' ').trim()));
const expected = ETSY_COLOR_COMBINATIONS.map(etsyColorOption);
if (JSON.stringify(shown) !== JSON.stringify(expected)) throw new Error(`Labels differ from Etsy options:\n${shown.join('\n')}`);
const overflow = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth);
if (overflow) throw new Error('Content overflows 3000 × 2400');
const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: W, height: H } });
await browser.close();

const pngPath = `${OUT}/etsy-color-combinations-3000x2400.png`;
const jpgPath = `${OUT}/etsy-color-combinations-3000x2400.jpg`;
writeFileSync(pngPath, png);
await sharp(png).jpeg({ quality: 90, mozjpeg: true }).toFile(jpgPath);
const meta = await sharp(png).metadata();
if (meta.width !== W || meta.height !== H) throw new Error(`Wrong size ${meta.width} × ${meta.height}`);
writeFileSync(`${OUT}/etsy-color-combinations.json`, JSON.stringify({
  size: `${W} × ${H} px`, generated_from: 'supabase/functions/_shared/house-rules/etsy.ts ETSY_COLOR_COMBINATIONS',
  options: checkEtsyMapping().map((c) => ({ option: etsyColorOption(c), background: c.background, background_hex: c.backgroundHex, lettering: c.text, lettering_hex: c.textHex, contrast: c.contrast })),
  png_sha256: createHash('sha256').update(png).digest('hex'),
}, null, 2) + '\n');
console.log(`✓ ${pngPath} (${W} × ${H}), labels match the 14 Etsy options`);
