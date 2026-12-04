/**
 * Wall art designs: artwork identity, kept apart from the physical frame (catalog.ts).
 *
 * One design (title, slug, collection, copy, SEO, images, masters, production files) is sold in any of the
 * six frame sizes. Each design × size is its OWN shop product with its own slug and SKU:
 *
 *   product group   <design>-wood                       e.g. you-belong-here-wood
 *   product slug    <design>-wood-<size>                e.g. you-belong-here-wood-12x16   (shop_products.slug)
 *   SKU             OMC-<CODE>-WOOD-<SIZE>              e.g. OMC-YBH-WOOD-12X16
 *   master          wall-art/<design>/masters/<size>-<sha12>.<pdf|svg>          (private, never overwritten)
 *   production      wall-art/<design>/production/<product slug>-v<N>.pdf       (private, never overwritten)
 *
 * Several designs share the SAME Gelato product UID for a size. Fulfillment therefore always starts from
 * the order's product slug (or a SKU checked against its design) and never from a UID or a bare size.
 * The database (shop_wall_art_designs + shop_wall_art_variants) holds the live records; these helpers
 * name and check them. Family Definition predates the system and keeps its original names (LEGACY).
 */
import { frameBySize, frameUid, isFrameSize, type FrameLine, type FrameSize, type FrameSpec, type DesignVariant } from './catalog.ts';

export const DESIGN_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
export const SKU_CODE = /^[A-Z0-9]{2,8}$/;
export const ARTWORK_BUCKET = 'gelato-print-files';

export type DesignStatus = 'draft' | 'active' | 'paused' | 'retired';
export type PaperBackground = 'white' | 'full-bleed';

/** thumb: an optional square version (shop card, order email) that shows the whole framed artwork, never cropped into it. */
export interface DesignImage { src: string; alt: string; caption?: string; kind?: 'product' | 'lifestyle' | 'detail'; thumb?: string }

/** A row of shop_wall_art_designs. */
export interface DesignRow {
  slug: string;
  product_group: string;
  sku_code: string;
  title: string;
  page_path: string;
  collection: string | null;
  description: string;
  story: string | null;
  details: string[];
  seo_title: string | null;
  seo_description: string | null;
  background: PaperBackground;
  images: DesignImage[];
  status: DesignStatus;
  legacy_page: boolean;
  attribution: string | null;
  /** 'unmounted' (standard) or 'mounted' (Heaven Is Our Home only). Absent in old rows/tests = 'unmounted'. */
  frame_line?: FrameLine;
}

/** A row of shop_wall_art_variants (one per design × size). */
export interface VariantRow {
  product_slug: string;
  design_slug: string;
  size: FrameSize;
  sku: string;
  offered: boolean;
  master_path: string | null;
  production_path: string | null;
  etsy_price_cents: number | null;
}

/** Everything fulfillment needs about one design × size, resolved and checked. */
export interface WallArtVariant extends DesignVariant {
  design: string;
  designTitle: string;
  size: FrameSize;
  label: string;
  trimMm: { w: number; h: number };
  frame: FrameSpec;
  masterPath: string | null;
  etsyPriceCents: number | null;
  offered: boolean;
  background: PaperBackground;
  frameLine: FrameLine;
}

export const productGroup = (design: string) => `${design}-wood`;
export const productSlug = (design: string, size: FrameSize) => `${productGroup(design)}-${size}`;
export const variantSku = (code: string, size: FrameSize) => `OMC-${code}-WOOD-${size.toUpperCase()}`;
export const designPagePath = (design: string) => `/${design}-wall-art`;
export const masterPath = (design: string, size: FrameSize, sha256: string, ext: 'pdf' | 'svg') => `wall-art/${design}/masters/${size}-${sha256.slice(0, 12)}.${ext}`;
export const productionPath = (design: string, slug: string, version: number) => `wall-art/${design}/production/${slug}-v${version}.pdf`;
/** Paths the system may write. Anything else in the bucket (calendar, poster, legacy masters) is never touched. */
export const MANAGED_PATH = /^wall-art\/[a-z0-9-]+\/(masters\/(8x12|12x16|12x18|16x20|18x24|24x32|24x36)-[0-9a-f]{12}\.(pdf|svg)|production\/[a-z0-9x-]+-v[0-9]{1,3}\.pdf)$/;
export const PRODUCTION_PATH = /^(family-definition|wall-art\/[a-z0-9-]+)\/production\/[a-z0-9x-]+-v([0-9]{1,3})\.pdf$/;
/** Heaven Is Our Home's production files from before the system. Kept as they are; adopted into a managed copy on approval. */
export const LEGACY_PRODUCTION_PATH = /^heaven-is-our-home\/heaven-wood-(12x18|24x36)-production\.pdf$/;
/** A production path a variant may point at: a managed version, or (legacy designs only) a pre-system file. */
export const isKnownProductionPath = (path: string, legacy: boolean) => PRODUCTION_PATH.test(path) || (legacy && LEGACY_PRODUCTION_PATH.test(path));

export const versionOf = (path: string | null) => Number(path?.match(PRODUCTION_PATH)?.[2] ?? 0);

/** Joins database rows with the frame catalog. Rows that don't fit the catalog or their design are dropped (and reported by variantProblems). */
export function toVariants(designs: readonly DesignRow[], rows: readonly VariantRow[]): WallArtVariant[] {
  const out: WallArtVariant[] = [];
  for (const r of rows) {
    const d = designs.find((x) => x.slug === r.design_slug);
    const frame = isFrameSize(r.size) ? frameBySize(r.size) : null;
    if (!d || !frame) continue;
    out.push({
      group: d.product_group, design: d.slug, designTitle: d.title, slug: r.product_slug, size: frame.size, sku: r.sku,
      label: frame.label, trimMm: frame.trimMm, frame, productUid: frameUid(frame, d.frame_line ?? 'unmounted'), masterPath: r.master_path,
      productionPath: r.production_path, etsyPriceCents: r.etsy_price_cents, offered: r.offered, background: d.background, frameLine: d.frame_line ?? 'unmounted',
    });
  }
  return out;
}

/** The ways a variant row can disagree with its design's naming rules. Empty = consistent. */
export function variantNamingProblems(d: DesignRow, r: VariantRow): string[] {
  const p: string[] = [];
  if (!isFrameSize(r.size)) return [`${r.product_slug}: size ${r.size} is not in the frame catalog`];
  if (r.product_slug !== `${d.product_group}-${r.size}`) p.push(`${r.product_slug}: slug should be ${d.product_group}-${r.size}`);
  if (!d.legacy_page && r.sku !== variantSku(d.sku_code, r.size)) p.push(`${r.product_slug}: SKU should be ${variantSku(d.sku_code, r.size)}`);
  if (r.production_path && !isKnownProductionPath(r.production_path, d.legacy_page)) p.push(`${r.product_slug}: production path is not a managed production file`);
  if (r.production_path && !d.legacy_page && !r.production_path.startsWith(`wall-art/${d.slug}/production/${r.product_slug}-v`)) p.push(`${r.product_slug}: production file belongs to another design or size`);
  if (r.master_path && !d.legacy_page && !r.master_path.startsWith(`wall-art/${d.slug}/masters/${r.size}-`)) p.push(`${r.product_slug}: master belongs to another design or size`);
  return p;
}

export interface MappingRow { slug: string; product_uid: string | null; storage_object_path: string | null; enabled: boolean | null; price_cents: number }

/**
 * Every way the live Gelato mapping can disagree with the variant. Empty = safe to send to Gelato.
 * The UID must be the frame catalog's for the variant's size; the file must be THIS variant's production file.
 */
export function mappingProblems(row: MappingRow | undefined, v: Pick<WallArtVariant, 'slug' | 'productUid' | 'productionPath'>): string[] {
  if (!row) return [`${v.slug}: no product or Gelato mapping in the database`];
  const p: string[] = [];
  if (row.product_uid !== v.productUid) p.push(`${v.slug}: Gelato UID differs from the verified UID`);
  if (!v.productionPath) p.push(`${v.slug}: no approved production file`);
  else if (row.storage_object_path !== v.productionPath) p.push(`${v.slug}: print file is not the generated production file`);
  if (row.enabled !== true) p.push(`${v.slug}: Gelato mapping disabled`);
  return p;
}

/** Variants of one design, by size text / SKU, scoped to that design only (Etsy). */
export function variantFromSkuOrSize(variants: readonly WallArtVariant[], group: string, sku: string | null | undefined, sizeSize: FrameSize | null) {
  const own = variants.filter((v) => v.group === group);
  const bySku = sku ? own.find((v) => v.sku === sku.trim().toUpperCase()) ?? null : null;
  const bySize = sizeSize ? own.find((v) => v.size === sizeSize) ?? null : null;
  // A SKU from ANOTHER design on this listing is a hard stop, never re-mapped by size.
  const foreignSku = !!sku && !bySku && variants.some((v) => v.sku === sku.trim().toUpperCase());
  return { bySku, bySize, foreignSku };
}

/** What a design needs before sales can be switched on. */
export function launchProblems(d: DesignRow, variants: readonly WallArtVariant[], ctx: {
  mappings: MappingRow[]; approved: Set<string>; images?: number;
}): string[] {
  const p: string[] = [];
  if (d.legacy_page) return p;
  if (!d.title.trim() || d.description.trim().length < 40) p.push('Title and a description of at least 40 characters are required');
  if (!(d.seo_title ?? '').trim() || !(d.seo_description ?? '').trim()) p.push('SEO title and description are required');
  if (!d.images.length) p.push('At least one product image is required');
  for (const img of d.images) if (!img.alt?.trim()) p.push(`Image ${img.src} has no alt text`);
  const offered = variants.filter((v) => v.design === d.slug && v.offered);
  if (!offered.length) p.push('No size is enabled');
  for (const v of offered) {
    p.push(...mappingProblems(ctx.mappings.find((m) => m.slug === v.slug), v));
    if (v.productionPath && !ctx.approved.has(v.productionPath)) p.push(`${v.label}: production file not approved`);
  }
  return p;
}

export function isManagedPath(path: string) { return MANAGED_PATH.test(path) && !path.includes('..'); }
