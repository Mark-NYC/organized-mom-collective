// Product Studio batch build: design records in, review package out. Nothing is uploaded, listed or ordered.
//
//   node --experimental-strip-types scripts/studio-build.mjs [design/studio/designs/<slug>.json …]
//
// For each design (default: every record in design/studio/designs/): validates the record, renders every
// offered size from the engine (example values, plus a longest-input stress render for personalized designs),
// writes the print PDFs, checks them, prices both channels, writes listing copy, and renders listing images
// from the EXACT artwork: Etsy 3000 × 2400 hero, frame close-up, size comparison, frame finish,
// personalization steps, 2000 × 2000 square thumbnail and 1000 × 1500 Pinterest image.
// Output: design/studio/out/<slug>/ (git-ignored) and design/studio/out/report.json + report.md.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { runBatch } from '../supabase/functions/_shared/studio/batch.ts';
import { loadStudioFonts, FONT_KEYS } from '../supabase/functions/_shared/studio/fonts.ts';
import { loadAssetLibrary } from '../supabase/functions/_shared/studio/assets.ts';
import { renderSize } from '../supabase/functions/_shared/studio/design.ts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines.ts';
import { exampleValues } from '../supabase/functions/_shared/studio/personalization.ts';
import { lineById } from '../supabase/functions/_shared/studio/products.ts';
import { FORMATS, frontMockup, closeupMockup, sizeComparisonMockup, finishMockup, personalizationMockup, hiddenByFrame } from '../supabase/functions/_shared/studio/mockups.ts';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const DIR = 'design/studio/designs';
const OUT = 'design/studio/out';
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => `${DIR}/${f}`);
const records = files.map((f) => JSON.parse(readFileSync(f, 'utf8')));

const fonts = await loadStudioFonts(fontkit, async (file) => new Uint8Array(readFileSync(`public${file}`)), FONT_KEYS);
const assets = await loadAssetLibrary((p) => (existsSync(p) ? readFileSync(p, 'utf8') : null));
const deps = { pdfLib: PDFLib, fonts, assets };
const report = await runBatch(records, deps);
const labelFont = fonts['montserrat-400'];

const png = (svg, file) => sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toFile(file);
const jpg = (svg, file) => sharp(Buffer.from(svg), { density: 72 }).flatten({ background: '#ffffff' }).jpeg({ quality: 90, mozjpeg: true }).toFile(file);

for (const item of report.items) {
  const d = records.find((r) => r.slug === item.slug);
  const dir = `${OUT}/${d.slug}`;
  mkdirSync(dir, { recursive: true });
  if (!item.build) { writeFileSync(`${dir}/problems.txt`, item.problems.join('\n') + '\n'); continue; }
  for (const s of item.build.sizes) if (s.pdf) writeFileSync(`${dir}/print-${s.size.size}.pdf`, s.pdf.bytes);
  if (item.listing) writeFileSync(`${dir}/listing.json`, JSON.stringify(item.listing, null, 2) + '\n');
  const ok = item.build.sizes.filter((s) => s.ok && s.scene);
  if (!ok.length) continue;
  // Listing images use the hero size's real render (example values: never a customer's data).
  const hero = ok.find((s) => s.size.size === '18x24') ?? ok[ok.length - 1];
  if (hiddenByFrame(hero.scene)) { item.problems.push('ink sits under the frame rebate'); item.ok = false; continue; }
  const engine = engineByRef(d.engine);
  const line = lineById(d.line);
  const sceneFor = (size) => ok.find((s) => s.size.size === size.size)?.scene;
  const offered = ok.map((s) => s.size);
  await jpg(frontMockup(hero.scene, FORMATS.etsy), `${dir}/01-etsy-hero-3000x2400.jpg`);
  await jpg(closeupMockup(hero.scene, FORMATS.etsy, labelFont), `${dir}/02-frame-closeup-3000x2400.jpg`);
  await jpg(sizeComparisonMockup(sceneFor, offered, labelFont), `${dir}/03-size-comparison-3000x2400.jpg`);
  await jpg(finishMockup(hero.scene, line, labelFont), `${dir}/04-frame-finish-3000x2400.jpg`);
  if (engine.schema(d.config).length) await jpg(personalizationMockup(hero.scene, engine.schema(d.config), labelFont), `${dir}/05-personalization-3000x2400.jpg`);
  await jpg(frontMockup(hero.scene, FORMATS.square, 0.86), `${dir}/thumb-square-2000.jpg`);
  await jpg(frontMockup(hero.scene, FORMATS.pinterest, 0.8), `${dir}/pinterest-1000x1500.jpg`);
  // A crisp proof of the artwork alone at print aspect, for the owner's review.
  const proof = await renderSize(d, hero.size.size, exampleValues(engine.schema(d.config)), deps);
  writeFileSync(`${dir}/proof-${hero.size.size}.svg`, (await import('../supabase/functions/_shared/studio/render.ts')).renderSceneSvg(proof.scene, { widthPx: 1200 }));
}

const summary = report.items.map((i) => ({
  slug: i.slug, ok: i.ok, problems: i.problems,
  sizes: i.build?.sizes.map((s) => ({ size: s.size.size, ok: s.ok, sku: s.sku, product: s.productSlug, uid: s.productUid, sha256: s.pdf?.sha256 ?? null, path: s.storagePath ?? null })) ?? [],
  prices: i.build?.prices.map((p) => ({ size: p.size, website: `${(p.website.priceCents / 100).toFixed(2)} @ ${(p.website.margin * 100).toFixed(1)}%`, etsy: `${(p.etsy.priceCents / 100).toFixed(2)} @ ${(p.etsy.margin * 100).toFixed(1)}%`, etsyWithAds: `${(p.etsyWithAds.margin * 100).toFixed(1)}%` })) ?? [],
  title: i.listing?.etsyTitle ?? null,
}));
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/report.json`, JSON.stringify({ built: new Date().toISOString(), ok: report.ok, failed: report.failed, catalogProblems: report.catalogProblems, designs: summary }, null, 2) + '\n');
const md = ['# Product Studio build report', '', `${report.ok} ready for review, ${report.failed} blocked.`, '',
  ...summary.flatMap((s) => [`## ${s.slug} ${s.ok ? '✅' : '⛔'}`, '', s.title ? `**Etsy title:** ${s.title}` : '', '',
    ...(s.problems.length ? ['**Problems**', ...s.problems.map((p) => `- ${p}`), ''] : []),
    ...(s.prices.length ? ['| Size | Website | Etsy | Etsy + Offsite Ads |', '|---|---|---|---|', ...s.prices.map((p) => `| ${p.size} | ${p.website} | ${p.etsy} | ${p.etsyWithAds} |`), ''] : [])])];
writeFileSync(`${OUT}/report.md`, md.join('\n') + '\n');
console.log(`${report.ok} ready, ${report.failed} blocked → ${OUT}/report.md`);
for (const i of report.items) if (!i.ok) console.log(`  ⛔ ${i.slug}: ${i.problems.slice(0, 3).join(' | ')}`);
