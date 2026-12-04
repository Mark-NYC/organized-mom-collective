/**
 * Batch product creation: many design records in, one report out. Each design is checked, built at every
 * offered size (plus a stress render for personalized designs), priced on both channels and given listing
 * copy; the catalog is checked for duplicate slugs, SKU codes and competing search intent. A failing design
 * never blocks the others, and nothing is published or sent anywhere: the report is for owner review.
 */
import { buildDesign, recordProblems, stressValues, type BuildDeps, type DesignBuild, type DesignRecord } from './design.ts';
import { generateListing, catalogConflicts, type ListingCopy } from './listing.ts';
import { lineById } from './products.ts';
import { engineByRef } from './engines.ts';

export interface BatchItem { slug: string; ok: boolean; problems: string[]; build: DesignBuild | null; listing: ListingCopy | null }
export interface BatchReport { ok: number; failed: number; items: BatchItem[]; catalogProblems: string[] }

export async function runBatch(records: DesignRecord[], deps: BuildDeps, existing: { slug: string; skuCode: string; primary: string; title: string }[] = []): Promise<BatchReport> {
  const items: BatchItem[] = [];
  const slugs = new Set(existing.map((e) => e.slug)), codes = new Set(existing.map((e) => e.skuCode));
  for (const d of records) {
    const pre = recordProblems(d, deps.assets, { slugs, skuCodes: codes });
    slugs.add(d.slug); codes.add(d.skuCode);
    if (pre.length) { items.push({ slug: d.slug, ok: false, problems: pre, build: null, listing: null }); continue; }
    const engine = engineByRef(d.engine)!;
    const build = await buildDesign(d, 1, deps, engine.schema(d.config).length ? stressValues(d) : undefined);
    const listing = generateListing({ title: d.title, brief: d.listing, fields: engine.schema(d.config), line: lineById(d.line)!, offeredSizes: d.offers.filter((o) => o.offered).map((o) => o.size) });
    const problems = [...build.problems, ...build.prices.flatMap((p) => p.problems), ...listing.problems];
    items.push({ slug: d.slug, ok: problems.length === 0, problems, build, listing });
  }
  const catalogProblems = catalogConflicts([
    ...existing.map((e) => ({ slug: e.slug, primary: e.primary, title: e.title })),
    ...records.map((d, i) => ({ slug: d.slug, primary: d.listing.primary.search, title: items[i].listing?.etsyTitle ?? d.title })),
  ]);
  for (const c of catalogProblems) for (const it of items) if (c.includes(it.slug)) { it.ok = false; it.problems.push(c); }
  return { ok: items.filter((i) => i.ok).length, failed: items.filter((i) => !i.ok).length, items, catalogProblems };
}
