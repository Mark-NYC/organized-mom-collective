// The Perfect Blend: listing-specific SKU registry. No order routing is enabled here.
import { MATERIALS, variantFor, type SizeKey } from '../house-rules/design.ts';
import { palettes } from '../family-years/palettes.ts';

export const LISTING_ID = '4633602438';
export const PRODUCT_SLUG = 'the-perfect-blend';
export const COLORS = {
  II: { key: 'ivory', ...palettes.ivory },
  BW: { key: 'black-white', label: 'Black & White', paper: '#ffffff', ink: '#000000' },
  OC: { key: 'olive', ...palettes.olive },
  RB: { key: 'rust', ...palettes.rust },
  OB: { key: 'oxblood', ...palettes.oxblood },
} as const;
const SIZES = {
  '248': { size: '8x24' as SizeKey, label: '24 × 8 in', slim: 6999, thick: 8499 },
  '3612': { size: '12x36' as SizeKey, label: '36 × 12 in', slim: 10999, thick: 12999 },
} as const;

export const BLEND_VARIANTS = Object.entries(SIZES).flatMap(([sizeCode, size]) =>
  (['S', 'T'] as const).flatMap(thickness => Object.entries(COLORS).map(([colorCode, color]) => {
    const material = thickness === 'S' ? 'canvas-slim' : 'canvas-thick';
    const physical = variantFor(material, size.size);
    const wrapMm = MATERIALS[material].wrapMm!;
    // Catalog UID is portrait. Rotate the landscape art for its portrait print sheet.
    const frontMm = { w: physical.frontMm.h, h: physical.frontMm.w };
    return {
      sku: `TPB-${sizeCode}-${thickness}-${colorCode}`,
      size: size.label, material, thicknessIn: thickness === 'S' ? 0.8 : 1.6,
      color, productUid: physical.productUid, wrapMm,
      frontMm, landscapeSheetMm: { w: frontMm.w + 2 * wrapMm, h: frontMm.h + 2 * wrapMm },
      catalogSheetMm: { w: frontMm.h + 2 * wrapMm, h: frontMm.w + 2 * wrapMm },
      etsyPriceCents: thickness === 'S' ? size.slim : size.thick,
    };
  }))
);

// Fail closed for missing SKU or any other listing; never guess a color or thickness.
export function resolveBlendVariant(listingId: string, sku: string) {
  if (listingId !== LISTING_ID) return null;
  return BLEND_VARIANTS.find(v => v.sku === sku) ?? null;
}
