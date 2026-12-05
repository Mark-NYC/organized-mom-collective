// Runs the OMC Signature typography bench (bench.ts): bundles it with esbuild, renders every sheet and the
// monogram artwork through the production outline path, and rasterizes the SVGs with Playwright Chromium.
//   node scripts/omc-signature/bench.mjs [--only=pairs,surnames,monograms] [--out=DIR] [--scale=1]
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const out = resolve(arg('out', 'design/fonts/omc-signature/sheets'));
const only = arg('only', '').split(',').filter(Boolean);
const scale = Number(arg('scale', '1'));
mkdirSync(out, { recursive: true });

mkdirSync('node_modules/.cache', { recursive: true });
const tmp = resolve('node_modules/.cache', `omc-bench-${process.pid}.mjs`);
await build({ entryPoints: ['scripts/omc-signature/bench.ts'], bundle: true, platform: 'node', format: 'esm', outfile: tmp, packages: 'external', logLevel: 'error' });
const bench = await import(pathToFileURL(tmp).href);
rmSync(tmp);

const fonts = await bench.loadFonts(['omc-signature', 'montserrat-400', 'libre-baskerville', 'cormorant-garamond']);
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: scale });
async function png(svg, file) {
  const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const width = Math.round(Number(svg.match(/width="([\d.]+)"/)?.[1] ?? w));
  const height = Math.round(width * Number(h) / Number(w));
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0">${svg.replace(/<svg /, `<svg style="display:block;width:${width}px;height:${height}px" `)}</body></html>`);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}
const want = (n) => !only.length || only.some((o) => n.includes(o));
for (const s of bench.sheets()) if (want(s.name)) console.log(await png(bench.sheetSvg(s, fonts['omc-signature'], fonts['montserrat-400']), join(out, `${s.name}.png`)));
if (want('monograms')) {
  const { out: arts, trimSvg } = bench.monogramSvgs(fonts, bench.SURNAMES, ['2025-04-27', '2019', '2012-09-08']);
  const problems = arts.filter((a) => !a.ok);
  for (const a of arts.filter((a) => a.name.startsWith('18x24') || a.name.endsWith('goering'))) console.log(await png(a.svg, join(out, `10-monogram-${a.name}.png`)));
  for (const n of ['goering', 'ng', 'montgomery']) console.log(await png(trimSvg(n, '18x24', '2025-04-27'), join(out, `11-print-18x24-${n}.png`)));
  writeFileSync(join(out, 'monogram-report.json'), JSON.stringify(arts.map(({ name, ok, issues }) => ({ name, ok, issues })), null, 1));
  console.log(problems.length ? `PROBLEMS: ${JSON.stringify(problems.map((p) => [p.name, p.issues]))}` : `all ${arts.length} monograms render without issues`);
}
await browser.close();
