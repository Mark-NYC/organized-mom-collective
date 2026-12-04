/**
 * Physical frame catalog, independent of artwork: the ONE place for the natural wood framed poster's
 * Gelato product UIDs, trims, costs and the default website price ladder. Every design reuses these.
 *
 * Product: Gelato framed poster, natural wood frame 12 mm wide × 22 mm deep, plexiglass, 200 gsm (80 lb)
 * uncoated paper, 4-0, portrait, no mat, the UNMOUNTED `framed_poster_…` line with METRIC-FIRST sizes
 * (Family Definition's verified pattern). The inch-first twins list the US as unsupported: never used.
 *
 * Verified with the Product Catalog, Prices and Stock APIs on 2026-12-03 (supabase/GELATO.md → Wall art
 * system): all six `ProductStatus: activated`, US in supportedCountries, US-CA in-stock. Shipping is the
 * cheapest ground quote to sample US homes (house-rules/gelato-quote.ts SAMPLE_RESIDENTIAL_ADDRESSES).
 * Costs move: refresh them (shop-wall-art-admin `quote-shipping`, `refresh-availability`) before a launch or
 * a price change. Nothing here activates a product.
 */
/** Every size the system knows. 8x12 is an extra size (not in the default ladder): see EXTRA_FRAMES. */
export const FRAME_SIZE_KEYS = ['8x12', '12x16', '12x18', '16x20', '18x24', '24x32', '24x36'] as const;
export type FrameSize = typeof FRAME_SIZE_KEYS[number];
/** The standard ladder: the sizes a NEW design gets (FRAMES). */
export const LADDER_SIZE_KEYS = ['12x16', '12x18', '16x20', '18x24', '24x32', '24x36'] as const satisfies readonly FrameSize[];

export interface FrameSpec {
  size: FrameSize;
  /** Customer-facing name: the nearest inch size, as Gelato names it. */
  label: string;
  /** Gelato's paper trim (what prints behind the frame), metric. */
  trimMm: { w: number; h: number };
  /** Gelato product price, USD cents, US, 2026-12-03 (unmounted, the standard line). */
  productCents: number;
  /** The same frame's MOUNTED twin (`framed_poster_mounted_…`), quote 2026-12-03. Only Heaven Is Our Home uses it. */
  mountedProductCents: number;
  /** Cheapest ground shipping, live Gelato quote 2026-12-03 (Springfield, IL sample address; Gelato classed some sizes
   *  commercial). 12x18 = 18.90 and 24x36 = 39.90 (UPS Ground Residential): the two sizes FD does not sell. */
  shippingCents: number;
  /** Default website price (US shipping included) for a new design. */
  defaultPriceCents: number;
  /** Default Etsy price (covers Etsy fees). */
  defaultEtsyPriceCents: number;
  weightG: number;
  /**
   * Gelato's own format names when they don't follow `{trim}-mm-{size}-inch` (8x12 is A4 paper and is named
   * `210x297mm-8x12-inch` for the frame and `a4-8x12-inch` for the paper). Absent = the standard pattern.
   */
  uidFormat?: { frame: string; paper: string };
}

/** Per-order Gelato surcharge seen on every quote. */
export const GELATO_SURCHARGE_CENTS = 40;
/** Gelato's PDF rule: 4 mm bleed on every side; keep everything important at least 4 mm inside the trim. */
export const BLEED_MM = 4;
export const SAFE_MM = 4;
/** The frame's rebate hides about this much of the trim on each side (Gelato: 4–5 mm). */
export const FRAME_COVER_MM = 5;

export const FRAMES: readonly FrameSpec[] = [
  { size: '12x16', label: '12 × 16 in', trimMm: { w: 300, h: 400 }, productCents: 3654, mountedProductCents: 4030, shippingCents: 1390, defaultPriceCents: 7999, defaultEtsyPriceCents: 8999, weightG: 524 },
  { size: '12x18', label: '12 × 18 in', trimMm: { w: 300, h: 450 }, productCents: 3482, mountedProductCents: 3832, shippingCents: 1890, defaultPriceCents: 8499, defaultEtsyPriceCents: 9499, weightG: 678 },
  { size: '16x20', label: '16 × 20 in', trimMm: { w: 400, h: 500 }, productCents: 4415, mountedProductCents: 4891, shippingCents: 2190, defaultPriceCents: 9999, defaultEtsyPriceCents: 11499, weightG: 870 },
  { size: '18x24', label: '18 × 24 in', trimMm: { w: 450, h: 600 }, productCents: 5177, mountedProductCents: 5687, shippingCents: 2190, defaultPriceCents: 11999, defaultEtsyPriceCents: 13499, weightG: 1054 },
  { size: '24x32', label: '24 × 32 in', trimMm: { w: 600, h: 800 }, productCents: 7554, mountedProductCents: 8031, shippingCents: 2990, defaultPriceCents: 15999, defaultEtsyPriceCents: 17999, weightG: 2713 },
  { size: '24x36', label: '24 × 36 in', trimMm: { w: 600, h: 900 }, productCents: 8819, mountedProductCents: 9330, shippingCents: 3990, defaultPriceCents: 19999, defaultEtsyPriceCents: 21499, weightG: 2708 },
];

/**
 * Sizes outside the default ladder: never created for a new design, only for a design that sells them.
 *
 * 8x12 (Heaven Is Our Home, 2026-12-04): Gelato's "8x12" in this frame family is A4 paper, 210 x 297 mm
 * (aspect 0.707, not 2:3). Product Catalog, stock and Quote APIs 2026-12-04: the metric-first UIDs are
 * activated, US-supported, US-CA in-stock and quote fulfilled in the US; the inch-first twin
 * (`8x12-inch-210x297-mm`) lists the US as unsupported. Unmounted 22.08, mounted 25.52, USPS Ground Advantage 13.90.
 * The true-2:3 alternative is a different product line (`frame_and_poster_product_frs_8x12-inch…`, 80 lb cover
 * paper, 22.08): not used, so the 8x12 stays on the same 200 gsm framed_poster family as every other size.
 * The default prices are Heaven's Etsy price; set real ones per design.
 */
export const EXTRA_FRAMES: readonly FrameSpec[] = [
  { size: '8x12', label: '8 × 12 in', trimMm: { w: 210, h: 297 }, productCents: 2208, mountedProductCents: 2552, shippingCents: 1390, defaultPriceCents: 5999, defaultEtsyPriceCents: 5999, weightG: 212,
    uidFormat: { frame: '210x297mm-8x12-inch', paper: 'a4-8x12-inch' } },
];
/** Every frame, smallest first (display order). */
export const ALL_FRAMES: readonly FrameSpec[] = [...EXTRA_FRAMES, ...FRAMES];

export const isFrameSize = (s: unknown): s is FrameSize => typeof s === 'string' && (FRAME_SIZE_KEYS as readonly string[]).includes(s);
export const frameBySize = (size: string): FrameSpec | null => ALL_FRAMES.find((f) => f.size === size) ?? null;

/**
 * Frame line. 'unmounted' is the standard for every design. 'mounted' (`framed_poster_mounted_…`, same frame,
 * same paper, about $4–5 more) exists only so Heaven Is Our Home keeps the product it has always been sold as.
 */
export type FrameLine = 'unmounted' | 'mounted';
export const FRAME_LINES: readonly FrameLine[] = ['unmounted', 'mounted'];

/** The verified Gelato Product UID for a size and line. Built from the verified pattern, asserted by tests. */
export function frameUid(frame: Pick<FrameSpec, 'size' | 'trimMm' | 'uidFormat'>, line: FrameLine = 'unmounted'): string {
  const s = `${frame.trimMm.w}x${frame.trimMm.h}-mm-${frame.size}-inch`;
  const fmt = frame.uidFormat ?? { frame: s, paper: s };
  return `framed_poster_${line === 'mounted' ? 'mounted_' : ''}${fmt.frame}_natural-wood_wood_w12xt22-mm_plexiglass_${fmt.paper}_200-gsm-80lb-uncoated_4-0_ver`;
}

/** Costs of a frame in a line (shipping is the same for both lines: same box, same weight class). */
export const frameCosts = (f: FrameSpec, line: FrameLine = 'unmounted') =>
  ({ productCents: line === 'mounted' ? f.mountedProductCents : f.productCents, shippingCents: f.shippingCents });
export const ALL_FRAME_UIDS = FRAMES.map((f) => frameUid(f));

/** "12 x 16 in", "12x16", "12″ × 16″", "12 by 16 inches (30 x 40 cm)", "8 x 12": the first two numbers name the size. */
export function frameSizeFromText(text: string): FrameSize | null {
  const m = text.replace(/[″"']/g, ' ').match(/(?<!\d)(\d{1,2})\s*(?:x|×|by)\s*(\d{1,2})(?!\d)/i);
  if (!m) return null;
  const s = `${m[1]}x${m[2]}`;
  return isFrameSize(s) ? s : null;
}

// ------------------------------------------------------------------------------------- economics
export const STRIPE_PERCENT = 0.029;
export const STRIPE_FIXED_CENTS = 30;
export const STRIPE_TAX_PERCENT = 0.005;
/** Owner's target: roughly 30 % contribution before marketing. Below FLOOR a price is refused. */
export const TARGET_MARGIN = 0.3;
export const MIN_MARGIN = 0.15;

export const landedCents = (f: Pick<FrameSpec, 'productCents' | 'shippingCents'>) => f.productCents + f.shippingCents + GELATO_SURCHARGE_CENTS;

/** Contribution after Gelato (product + ground shipping + surcharge), Stripe and Stripe Tax; before ads, returns, overhead. */
export function margin(priceCents: number, f: Pick<FrameSpec, 'productCents' | 'shippingCents'>) {
  const fees = Math.round(priceCents * (STRIPE_PERCENT + STRIPE_TAX_PERCENT)) + STRIPE_FIXED_CENTS;
  const contribution = priceCents - landedCents(f) - fees;
  const pct = priceCents > 0 ? contribution / priceCents : 0;
  return { landedCents: landedCents(f), feesCents: fees, contributionCents: contribution, margin: Math.round(pct * 1000) / 1000,
    status: pct >= TARGET_MARGIN ? 'ok' as const : pct >= MIN_MARGIN ? 'below_target' as const : 'refused' as const };
}

// --------------------------------------------------------------------- design-scoped resolution
export interface DesignVariant {
  /** The design's product group, e.g. "you-belong-here-wood". */
  group: string;
  /** shop_products.slug: unique per design AND size. */
  slug: string;
  size: string;
  sku: string;
  productUid: string;
  productionPath: string | null;
}
/** Never infer artwork identity from a physical product UID or an unscoped size. */
export function resolveDesignVariant<T extends DesignVariant>(
  variants: readonly T[], group: string, size: string, sku?: string,
): T | null {
  if (!group.trim() || !size.trim()) return null;
  const matches = variants.filter(v => v.group === group && v.size === size &&
    (sku === undefined || v.sku === sku.trim().toUpperCase()));
  return matches.length === 1 ? matches[0] : null;
}
/** Stock checks may be deduplicated by UID, but results must fan out to every artwork. */
export function variantsForFrame<T extends DesignVariant>(variants: readonly T[], uid: string): T[] {
  return variants.filter(v => v.productUid === uid);
}
