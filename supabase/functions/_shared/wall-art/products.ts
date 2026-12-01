/**
 * Fixed-design framed wall art (Family Definition, natural wood frame): the ONE place that ties a
 * website product slug, an Etsy SKU / variation, a Gelato Product UID and a private print file together.
 * The database rows (shop_products + shop_gelato_products) must agree with this table; the admin tools
 * refuse anything that doesn't (mappingProblems).
 *
 * Gelato facts verified with the Product Catalog API on 2026-12-01 (supabase/GELATO.md → Family Definition):
 * metric-first framed_poster UIDs, US supported, US-CA in stock, 12 mm natural-wood frame, plexiglass,
 * 200 gsm uncoated paper, portrait. The inch-first twins (`framed_poster_12x16-inch-300x400-mm_...`)
 * list the US as unsupported and must not be used.
 */
export const PRODUCT_GROUP = 'family-definition-wood';
export const MASTER_PREFIX = 'family-definition/';
export const PRODUCTION_PREFIX = 'family-definition/production/';
/** Gelato's PDF rule: 4 mm bleed on every side, safe area at least 4 mm inside the trim. */
export const BLEED_MM = 4;

export interface WallArtVariant {
  /** shop_products.slug (one product per size on the website). */
  slug: string;
  size: '12x16' | '16x20' | '18x24' | '24x32';
  /** Customer-facing size; the sheet is metric, named by its nearest inch size (as Gelato does). */
  label: string;
  /** Gelato's trim, the paper size behind the frame. */
  trimMm: { w: number; h: number };
  productUid: string;
  /** The owner's vector master (inch page size, no bleed). Never changed. */
  masterPath: string;
  /** The production file generated from the master: metric trim + 4 mm bleed, TrimBox/BleedBox. */
  productionPath: string;
  /** Etsy SKU, also used on the website's admin and in reports. */
  sku: string;
  /** Etsy "Size" variation value. */
  etsySize: string;
  websitePriceCents: number;
  etsyPriceCents: number;
}

const uid = (s: string) => `framed_poster_${s}_natural-wood_wood_w12xt22-mm_plexiglass_${s}_200-gsm-80lb-uncoated_4-0_ver`;

export const WALL_ART_VARIANTS: readonly WallArtVariant[] = [
  {
    slug: 'family-definition-wood-12x16', size: '12x16', label: '12 × 16 in', trimMm: { w: 300, h: 400 },
    productUid: uid('300x400-mm-12x16-inch'), masterPath: `${MASTER_PREFIX}Family-12x16.pdf`,
    productionPath: `${PRODUCTION_PREFIX}family-definition-wood-12x16-v1.pdf`, sku: 'OMC-FD-WOOD-12X16', etsySize: '12 x 16 in',
    websitePriceCents: 7999, etsyPriceCents: 8999,
  },
  {
    slug: 'family-definition-wood-16x20', size: '16x20', label: '16 × 20 in', trimMm: { w: 400, h: 500 },
    productUid: uid('400x500-mm-16x20-inch'), masterPath: `${MASTER_PREFIX}Family-16x20.pdf`,
    productionPath: `${PRODUCTION_PREFIX}family-definition-wood-16x20-v1.pdf`, sku: 'OMC-FD-WOOD-16X20', etsySize: '16 x 20 in',
    websitePriceCents: 9999, etsyPriceCents: 10999,
  },
  {
    slug: 'family-definition-wood-18x24', size: '18x24', label: '18 × 24 in', trimMm: { w: 450, h: 600 },
    productUid: uid('450x600-mm-18x24-inch'), masterPath: `${MASTER_PREFIX}Family-18x24.pdf`,
    productionPath: `${PRODUCTION_PREFIX}family-definition-wood-18x24-v1.pdf`, sku: 'OMC-FD-WOOD-18X24', etsySize: '18 x 24 in',
    websitePriceCents: 11999, etsyPriceCents: 13499,
  },
  {
    slug: 'family-definition-wood-24x32', size: '24x32', label: '24 × 32 in', trimMm: { w: 600, h: 800 },
    productUid: uid('600x800-mm-24x32-inch'), masterPath: `${MASTER_PREFIX}Family-24x32.pdf`,
    productionPath: `${PRODUCTION_PREFIX}family-definition-wood-24x32-v1.pdf`, sku: 'OMC-FD-WOOD-24X32', etsySize: '24 x 32 in',
    websitePriceCents: 15999, etsyPriceCents: 17999,
  },
];

export const variantBySlug = (slug: string) => WALL_ART_VARIANTS.find((v) => v.slug === slug) ?? null;
export const variantBySku = (sku: string) => WALL_ART_VARIANTS.find((v) => v.sku === sku.trim().toUpperCase()) ?? null;

/** "12 x 16 in", "12x16", "12″ × 16″", "12 by 16 inches (30 x 40 cm)": the first two numbers name the size. */
export function variantBySizeText(text: string) {
  const m = text.replace(/[″"']/g, ' ').match(/(\d{1,2})\s*(?:x|×|by)\s*(\d{1,2})(?!\d)/i);
  if (!m) return null;
  return WALL_ART_VARIANTS.find((v) => v.size === `${m[1]}x${m[2]}`) ?? null;
}

export interface MappingRow { slug: string; product_uid: string | null; storage_object_path: string | null; enabled: boolean | null; price_cents: number }

/** Every way the live database can disagree with this table. Empty = safe to send to Gelato. */
export function mappingProblems(row: MappingRow | undefined, v: WallArtVariant): string[] {
  if (!row) return [`${v.slug}: no product or Gelato mapping in the database`];
  const p: string[] = [];
  if (row.product_uid !== v.productUid) p.push(`${v.slug}: Gelato UID differs from the verified UID`);
  if (row.storage_object_path !== v.productionPath) p.push(`${v.slug}: print file is not the generated production file`);
  if (row.enabled !== true) p.push(`${v.slug}: Gelato mapping disabled`);
  return p;
}
