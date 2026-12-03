/** Physical frame catalog independent of artwork. Historical verification: 2026-12-01.
 * Do not activate products from this catalog alone. Refresh stock and costs first.
 */
export const FRAME_SIZES = [
  { size: '12x16', w: 300, h: 400, priceCents: 7999, landedCents: 5084 },
  { size: '16x20', w: 400, h: 500, priceCents: 9999, landedCents: 6645 },
  { size: '18x24', w: 450, h: 600, priceCents: 11999, landedCents: 7407 },
  { size: '24x32', w: 600, h: 800, priceCents: 15999, landedCents: 10584 },
] as const;
export type VerifiedFrameSize = typeof FRAME_SIZES[number]['size'];
export const frameUid = (frame: typeof FRAME_SIZES[number]) => {
  const s = `${frame.w}x${frame.h}-mm-${frame.size}-inch`;
  return `framed_poster_${s}_natural-wood_wood_w12xt22-mm_plexiglass_${s}_200-gsm-80lb-uncoated_4-0_ver`;
};
export interface DesignVariant {
  group: string;
  slug: string;
  size: string;
  sku: string;
  productUid: string;
  productionPath: string;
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
