/**
 * Physical products, independent of artwork. A design is offered on a product LINE in some of its sizes;
 * the line owns the Gelato UID pattern, trim, verified costs and the print geometry rules. The frame data
 * itself stays single-sourced in ../wall-art/catalog.ts (verified 2026-12-03); this file only describes how
 * the studio may use it. Adding a line (e.g. hanging posters, canvas) is a data entry here plus verified
 * costs, never new fulfillment code.
 */
import { BLEED_MM, FRAME_COVER_MM, FRAMES, frameCosts, frameUid, type FrameLine, type FrameSize } from '../wall-art/catalog.ts';

export interface ProductSize {
  size: string;
  label: string;
  trimMm: { w: number; h: number };
  productUid: string;
  productCents: number;
  shippingCents: number;
  defaultPriceCents: number;
  defaultEtsyPriceCents: number;
}

export interface ProductLine {
  id: string;
  label: string;
  /** Short name used in SKUs: OMC-<DESIGN>-<SKU_PART>-<SIZE>. */
  skuPart: string;
  /** New studio designs may use it. The mounted line exists only for Heaven Is Our Home. */
  forNewDesigns: boolean;
  bleedMm: number;
  /** Minimum ink distance from the trim (frame rebate + air). */
  clearanceMm: number;
  /** Smallest printed cap height allowed, mm (≈ 7 pt). */
  minCapHeightMm: number;
  /** Verification record for its costs and UIDs. */
  verified: string;
  sizes: ProductSize[];
}

const frameLine = (line: FrameLine): ProductSize[] => FRAMES.map((f) => ({
  size: f.size, label: f.label, trimMm: f.trimMm, productUid: frameUid(f, line),
  ...frameCosts(f, line), defaultPriceCents: f.defaultPriceCents, defaultEtsyPriceCents: f.defaultEtsyPriceCents,
}));

export const PRODUCT_LINES: readonly ProductLine[] = [
  {
    id: 'framed-natural-wood', label: 'Natural wood framed print (12 mm frame, plexiglass, 200 gsm matte)', skuPart: 'WOOD',
    forNewDesigns: true, bleedMm: BLEED_MM, clearanceMm: FRAME_COVER_MM + 3, minCapHeightMm: 2.5,
    verified: 'Gelato Product Catalog, Prices, Stock and Quote APIs, 2026-12-03 (docs/shop/FRAMED_WALL_ART_STANDARD.md)',
    sizes: frameLine('unmounted'),
  },
  {
    id: 'framed-natural-wood-mounted', label: 'Natural wood framed print, mounted (Heaven Is Our Home only)', skuPart: 'WOOD',
    forNewDesigns: false, bleedMm: BLEED_MM, clearanceMm: FRAME_COVER_MM + 3, minCapHeightMm: 2.5,
    verified: 'Gelato quotes, 2026-12-03', sizes: frameLine('mounted'),
  },
];

export const lineById = (id: string) => PRODUCT_LINES.find((l) => l.id === id) ?? null;
export const sizeOf = (line: ProductLine, size: string) => line.sizes.find((s) => s.size === size) ?? null;
export type { FrameSize };

/** Aspect ratio (w / h) of a size; designs are portrait. */
export const aspect = (s: Pick<ProductSize, 'trimMm'>) => s.trimMm.w / s.trimMm.h;
