/**
 * Design records: a new product is a config record, not code.
 *
 *   design            slug, SKU code, title, collection, engine ref, config, product line, offers, listing brief
 *   design version    immutable snapshot {engine ref, config} identified by its SHA-256 (configHash).
 *                     Orders and production files point at a version, never at "the design", so editing a
 *                     design can't change artwork that was already bought or approved.
 *   offer             design × size → one shop product slug / SKU / Gelato UID / prices
 *   production file   studio/<design>/v<version>/<size>-<sha12>.pdf (static) or
 *                     studio/<design>/orders/<order line>-<sha12>.pdf (personalized), private, never overwritten.
 *
 * Runtime-neutral.
 */
import { engineByRef, type RightsRecord } from './engines.ts';
import { lineById, sizeOf, type ProductLine, type ProductSize } from './products.ts';
import { checkPrices, type PriceCheck } from './pricing.ts';
import { exampleValues, normalizeValues, type Values } from './personalization.ts';
import { renderScenePdf, sceneHash, type PdfLib } from './render.ts';
import { checkPrintPdf, type FileCheck } from './checks.ts';
import { sha256Hex, type FontSet } from './fonts.ts';
import type { AssetLibrary, StackConfig } from './compose.ts';
import type { Issue, Scene } from './scene.ts';
import type { ListingBrief } from './listing.ts';

export const DESIGN_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
export const SKU_CODE = /^[A-Z0-9]{2,8}$/;

export interface Offer { size: string; offered: boolean; priceCents: number; etsyPriceCents: number }
export interface DesignRecord {
  slug: string;
  skuCode: string;
  title: string;
  collection: string | null;
  engine: string;
  config: StackConfig & { rights?: RightsRecord };
  line: string;
  offers: Offer[];
  listing: ListingBrief;
}

export const productSlug = (d: Pick<DesignRecord, 'slug'>, line: ProductLine, size: string) => `${d.slug}-${line.skuPart.toLowerCase()}-${size}`;
export const sku = (d: Pick<DesignRecord, 'skuCode'>, line: ProductLine, size: string) => `OMC-${d.skuCode}-${line.skuPart}-${size.toUpperCase()}`;
/**
 * A website order line stores the shop product (= design slug) and its variant; provision names each variant
 * `<skuPart>-<size>`, so the line's offer slug is `<design>-<variant_key>` (the same string productSlug gives).
 * Null when the variant key isn't one provision could have written: the draft is then refused, never guessed.
 */
export const offerSlugFromVariant = (designSlug: string, variantKey: string) =>
  /^[a-z]+-[0-9]+x[0-9]+$/.test(variantKey) && DESIGN_SLUG.test(designSlug) ? `${designSlug}-${variantKey}` : null;
export const staticFilePath = (slug: string, version: number, size: string, sha: string) => `studio/${slug}/v${version}/${size}-${sha.slice(0, 12)}.pdf`;
export const orderFilePath = (slug: string, orderLine: string, sha: string) => `studio/${slug}/orders/${orderLine}-${sha.slice(0, 12)}.pdf`;
export const STUDIO_PATH = /^studio\/[a-z0-9-]+\/(v[0-9]{1,4}\/[0-9x]+|orders\/[0-9a-z-]{1,64})-[0-9a-f]{12}\.pdf$/;

/** Canonical JSON: sorted keys, no whitespace. The same config always hashes the same. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
export const configHash = (d: Pick<DesignRecord, 'engine' | 'config'>) => sha256Hex(new TextEncoder().encode(canonical({ engine: d.engine, config: d.config })));

/** A design is personalized when its schema has any field; static designs print one file per size. */
export const isPersonalized = (d: Pick<DesignRecord, 'config'>) => d.config.fields.length > 0;

/** Everything wrong with a record before anything is rendered (naming, engine, line, offers, prices). */
export function recordProblems(d: DesignRecord, assets: AssetLibrary, taken: { slugs?: Set<string>; skuCodes?: Set<string> } = {}): string[] {
  const p: string[] = [];
  if (!DESIGN_SLUG.test(d.slug)) p.push('slug must be lowercase words joined by hyphens (max 8)');
  if (!SKU_CODE.test(d.skuCode)) p.push('SKU code must be 2–8 capital letters or digits');
  if (taken.slugs?.has(d.slug)) p.push(`slug ${d.slug} is already used`);
  if (taken.skuCodes?.has(d.skuCode)) p.push(`SKU code ${d.skuCode} is already used`);
  if (d.title.trim().length < 3 || d.title.length > 80) p.push('title must be 3–80 characters');
  const engine = engineByRef(d.engine);
  if (!engine) p.push(`unknown engine ${d.engine}`);
  else p.push(...engine.problems(d.config, assets));
  const line = lineById(d.line);
  if (!line) p.push(`unknown product line ${d.line}`);
  else {
    if (!line.forNewDesigns) p.push(`${line.label} is not available for new designs`);
    const offered = d.offers.filter((o) => o.offered);
    if (!offered.length) p.push('offer at least one size');
    for (const o of d.offers) if (!sizeOf(line, o.size)) p.push(`size ${o.size} is not in ${line.id}`);
    if (new Set(d.offers.map((o) => o.size)).size !== d.offers.length) p.push('a size is listed twice');
    for (const c of priceChecks(d, line)) p.push(...c.problems);
  }
  return p;
}

export function priceChecks(d: DesignRecord, line: ProductLine): PriceCheck[] {
  return checkPrices(d.offers.filter((o) => o.offered).flatMap((o) => {
    const size = sizeOf(line, o.size);
    return size ? [{ size, priceCents: o.priceCents, etsyPriceCents: o.etsyPriceCents }] : [];
  }));
}

export interface BuildDeps { pdfLib: PdfLib; fonts: FontSet; assets: AssetLibrary }
export interface SizeBuild {
  size: ProductSize; productSlug: string; sku: string; productUid: string;
  ok: boolean; issues: Issue[]; scene?: Scene; sceneSha256?: string;
  pdf?: { bytes: Uint8Array; sha256: string }; fileCheck?: FileCheck; storagePath?: string;
}

/** Renders one design version at one size with given values (example values for static/listing use). */
export async function renderSize(d: DesignRecord, sizeKey: string, values: Values, deps: BuildDeps): Promise<Omit<SizeBuild, 'storagePath'>> {
  const engine = engineByRef(d.engine);
  const line = lineById(d.line);
  const size = line ? sizeOf(line, sizeKey) : null;
  if (!engine || !line || !size) throw new Error('design_not_buildable');
  const base = { size, productSlug: productSlug(d, line, size.size), sku: sku(d, line, size.size), productUid: size.productUid };
  const norm = normalizeValues(engine.schema(d.config), values);
  if (!norm.ok) return { ...base, ok: false, issues: norm.errors.map((e) => ({ code: 'empty' as const, field: e.field, detail: e.code })) };
  const r = engine.render(d.config, norm.value, { trimMm: size.trimMm, fonts: deps.fonts, assets: deps.assets, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
  if (!r.ok) return { ...base, ok: false, issues: r.issues, scene: r.scene };
  const pdf = await renderScenePdf(deps.pdfLib, r.scene, line.bleedMm, { title: d.title, subject: `${d.engine} ${size.size}` });
  const fileCheck = await checkPrintPdf(deps.pdfLib, pdf.bytes, { trimMm: size.trimMm, bleedMm: line.bleedMm });
  return { ...base, ok: fileCheck.ok, issues: [], scene: r.scene, sceneSha256: await sceneHash(r.scene), pdf: { bytes: pdf.bytes, sha256: pdf.sha256 }, fileCheck };
}

export interface DesignBuild { slug: string; version: number; configSha256: string; problems: string[]; prices: PriceCheck[]; sizes: SizeBuild[]; ok: boolean }

/**
 * Builds every offered size of a design version. Static designs get their production files; personalized
 * designs are proven with their example values AND a worst-case stress value set (longest allowed input),
 * so a design that can't hold a long name is caught before launch, not at the first order.
 */
export async function buildDesign(d: DesignRecord, version: number, deps: BuildDeps, stress?: Values): Promise<DesignBuild> {
  const problems = recordProblems(d, deps.assets);
  const line = lineById(d.line);
  const configSha256 = await configHash(d);
  if (problems.length || !line) return { slug: d.slug, version, configSha256, problems, prices: [], sizes: [], ok: false };
  const prices = priceChecks(d, line);
  const sizes: SizeBuild[] = [];
  const engine = engineByRef(d.engine)!;
  for (const o of d.offers.filter((x) => x.offered)) {
    const b = await renderSize(d, o.size, exampleValues(engine.schema(d.config)), deps);
    const out: SizeBuild = { ...b, storagePath: b.pdf && !isPersonalized(d) ? staticFilePath(d.slug, version, o.size, b.pdf.sha256) : undefined };
    if (b.ok && stress) {
      const s = await renderSize(d, o.size, stress, deps);
      if (!s.ok) { out.ok = false; out.issues = s.issues.map((i) => ({ ...i, detail: `stress: ${i.detail ?? i.code}` })); }
    }
    sizes.push(out);
  }
  const fileProblems = sizes.filter((s) => !s.ok).map((s) => `${s.size.label}: ${s.issues.map((i) => `${i.code}${i.field ? ` (${i.field})` : ''}${i.detail ? `: ${i.detail}` : ''}`).join('; ') || s.fileCheck?.problems.join('; ')}`);
  return { slug: d.slug, version, configSha256, problems: fileProblems, prices, sizes, ok: !fileProblems.length && prices.every((p) => !p.problems.length) };
}

/**
 * Longest-allowed stress values: every text at its max length, every list at its max count. Letters come
 * from real long names ("Montgomery…"), a realistic worst case; a design that can't hold them must lower
 * its declared maxLength (the buyer form enforces the same number) rather than shrink text past legibility.
 */
export function stressValues(d: DesignRecord): Values {
  const engine = engineByRef(d.engine)!;
  const out: Values = {};
  const fill = (n: number, charset: string) => (charset === 'year' ? '2026' : charset === 'date' ? '2026-12-04' : (charset === 'name' ? 'Montgomery' : 'Montgomery Hall ').repeat(Math.ceil(n / 10)).slice(0, n).trim().padEnd(n, 'y'));
  for (const f of engine.schema(d.config)) {
    if (f.type === 'text') out[f.id] = fill(f.maxLength, f.charset);
    else if (f.type === 'choice') out[f.id] = f.options[0].value;
    else if (f.type === 'list') out[f.id] = Array.from({ length: f.max }, () => fill(f.item.maxLength, f.item.charset));
    else out[f.id] = Array.from({ length: f.max }, () => Object.fromEntries(f.columns.map((c) => [c.key, fill(c.maxLength, c.charset)])));
  }
  return out;
}
