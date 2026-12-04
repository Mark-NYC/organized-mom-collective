/**
 * Channel economics for every product line. Website: the existing frame margin model (Gelato landed cost,
 * Stripe 2.9 % + $0.30, Stripe Tax 0.5 %; ../wall-art/catalog.ts). Etsy: the published US fee schedule the
 * listing packs already use (docs/shop/FAMILY_DEFINITION_ETSY.md): 6.5 % transaction, 3 % + $0.25 payment
 * processing, $0.20 listing; Offsite Ads (15 %) is reported as a stress case. Confirm fees in Shop Manager →
 * Finances before relying on them. Contribution is before ads, returns and overhead.
 *
 * Margin protection: a price below MIN_MARGIN is REFUSED everywhere (studio save, batch, publish checks);
 * below TARGET is flagged. Suggestions are the smallest .99 price that meets the target.
 */
import { MIN_MARGIN, TARGET_MARGIN, margin, GELATO_SURCHARGE_CENTS } from '../wall-art/catalog.ts';
import type { ProductSize } from './products.ts';

export { MIN_MARGIN, TARGET_MARGIN };
export const ETSY_TRANSACTION = 0.065;
export const ETSY_PROCESSING = 0.03;
export const ETSY_PROCESSING_FIXED_CENTS = 25;
export const ETSY_LISTING_CENTS = 20;
export const ETSY_OFFSITE_ADS = 0.15;

export type MarginStatus = 'ok' | 'below_target' | 'refused';
export interface ChannelMargin { priceCents: number; landedCents: number; feesCents: number; contributionCents: number; margin: number; status: MarginStatus }

const status = (pct: number): MarginStatus => (pct >= TARGET_MARGIN ? 'ok' : pct >= MIN_MARGIN ? 'below_target' : 'refused');
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function websiteMargin(priceCents: number, s: Pick<ProductSize, 'productCents' | 'shippingCents'>): ChannelMargin {
  const m = margin(priceCents, s);
  return { priceCents, landedCents: m.landedCents, feesCents: m.feesCents, contributionCents: m.contributionCents, margin: m.margin, status: m.status };
}

export function etsyMargin(priceCents: number, s: Pick<ProductSize, 'productCents' | 'shippingCents'>, offsiteAds = false): ChannelMargin {
  const landed = s.productCents + s.shippingCents + GELATO_SURCHARGE_CENTS;
  const fees = Math.round(priceCents * (ETSY_TRANSACTION + ETSY_PROCESSING + (offsiteAds ? ETSY_OFFSITE_ADS : 0))) + ETSY_PROCESSING_FIXED_CENTS + ETSY_LISTING_CENTS;
  const contribution = priceCents - landed - fees;
  const pct = priceCents > 0 ? contribution / priceCents : 0;
  return { priceCents, landedCents: landed, feesCents: fees, contributionCents: contribution, margin: r3(pct), status: status(pct) };
}

/** Smallest x.99 price meeting `target` on the channel. */
export function suggestPrice(s: Pick<ProductSize, 'productCents' | 'shippingCents'>, channel: 'website' | 'etsy', target = TARGET_MARGIN): number {
  for (let dollars = 1; dollars < 2000; dollars++) {
    const cents = dollars * 100 + 99;
    const m = channel === 'website' ? websiteMargin(cents, s) : etsyMargin(cents, s);
    if (m.margin >= target) return cents;
  }
  throw new Error('no_price_meets_target');
}

export interface PriceCheck { size: string; website: ChannelMargin; etsy: ChannelMargin; etsyWithAds: ChannelMargin; problems: string[] }

/** Every offered size, both channels. `problems` non-empty = the offer can't be saved or launched. */
export function checkPrices(rows: { size: ProductSize; priceCents: number; etsyPriceCents: number }[]): PriceCheck[] {
  return rows.map(({ size, priceCents, etsyPriceCents }) => {
    const website = websiteMargin(priceCents, size), etsy = etsyMargin(etsyPriceCents, size), etsyWithAds = etsyMargin(etsyPriceCents, size, true);
    const problems: string[] = [];
    if (!Number.isInteger(priceCents) || priceCents < 100) problems.push(`${size.label}: invalid website price`);
    if (!Number.isInteger(etsyPriceCents) || etsyPriceCents < 100) problems.push(`${size.label}: invalid Etsy price`);
    if (website.status === 'refused') problems.push(`${size.label}: website margin ${(website.margin * 100).toFixed(1)} % is below the ${MIN_MARGIN * 100} % floor`);
    if (etsy.status === 'refused') problems.push(`${size.label}: Etsy margin ${(etsy.margin * 100).toFixed(1)} % is below the ${MIN_MARGIN * 100} % floor`);
    return { size: size.size, website, etsy, etsyWithAds, problems };
  });
}

/**
 * Re-check stored prices against fresh costs (a Gelato price rise): returns the sizes that fell below the
 * floor and must be paused or repriced. Never changes a price by itself.
 */
export function repriceAlerts(rows: { size: ProductSize; priceCents: number; etsyPriceCents: number }[], fresh: Record<string, { productCents: number; shippingCents: number }>) {
  return checkPrices(rows.map((r) => ({ ...r, size: { ...r.size, ...(fresh[r.size.size] ?? {}) } }))).filter((c) => c.problems.length);
}
