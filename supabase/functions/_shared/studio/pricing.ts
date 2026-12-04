/**
 * Channel economics for every product line. Website: the existing frame margin model (Gelato landed cost,
 * Stripe 2.9 % + $0.30, Stripe Tax 0.5 %; ../wall-art/catalog.ts). Etsy: the published US fee schedule the
 * listing packs already use (docs/shop/FAMILY_DEFINITION_ETSY.md): 6.5 % transaction, 3 % + $0.25 payment
 * processing, $0.20 listing; Offsite Ads at the worst-case 15 % rate. Confirm fees in Shop Manager → Finances
 * before relying on them. Contribution is before returns and overhead.
 *
 * THE pricing policy (PRICING_POLICY, owner decision 2026-12-04), used by the studio UI, save, approval, batch,
 * provisioning (DB price floors) and the Etsy writer:
 *   - target: 30 % contribution under normal conditions (website; Etsy without Offsite Ads). Below = flagged.
 *   - floor:  15 % contribution on the website, and on Etsy WITH Offsite Ads applied. Below = refused.
 * Suggestions are the smallest .99 price meeting the target and the floor. Legacy products are audited
 * against the same policy (auditPrices) but never repriced here.
 */
import { MIN_MARGIN, TARGET_MARGIN, margin, GELATO_SURCHARGE_CENTS } from '../wall-art/catalog.ts';
import type { ProductSize } from './products.ts';

export { MIN_MARGIN, TARGET_MARGIN };
export const ETSY_TRANSACTION = 0.065;
export const ETSY_PROCESSING = 0.03;
export const ETSY_PROCESSING_FIXED_CENTS = 25;
export const ETSY_LISTING_CENTS = 20;
export const ETSY_OFFSITE_ADS = 0.15;

export const PRICING_POLICY = {
  targetMargin: TARGET_MARGIN,
  minMargin: MIN_MARGIN,
  /** Offsite Ads can apply to any Etsy sale (15 % below $10k/yr sales, 12 % above): the floor assumes it does. */
  offsiteAdsRate: ETSY_OFFSITE_ADS,
} as const;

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

type Costs = Pick<ProductSize, 'productCents' | 'shippingCents'>;

/** Does a price meet the policy on a channel? `floor`: never sell below; `target`: the normal goal. */
export function meetsPolicy(priceCents: number, s: Costs, channel: 'website' | 'etsy') {
  const normal = channel === 'website' ? websiteMargin(priceCents, s) : etsyMargin(priceCents, s);
  const worst = channel === 'website' ? normal : etsyMargin(priceCents, s, true);
  return { floor: worst.margin >= MIN_MARGIN, target: normal.margin >= TARGET_MARGIN && worst.margin >= MIN_MARGIN, normal, worst };
}

/** Smallest x.99 price meeting the target (and the floor, with Offsite Ads on Etsy). */
export function suggestPrice(s: Costs, channel: 'website' | 'etsy'): number {
  for (let dollars = 1; dollars < 2000; dollars++) {
    const cents = dollars * 100 + 99;
    if (meetsPolicy(cents, s, channel).target) return cents;
  }
  throw new Error('no_price_meets_target');
}

/** Smallest whole-cent price that meets the floor: what the database enforces for a studio variant. */
export function floorPrice(s: Costs, channel: 'website' | 'etsy'): number {
  let lo = 1, hi = 1_000_000;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (meetsPolicy(mid, s, channel).floor) hi = mid; else lo = mid + 1; }
  return lo;
}

export interface PriceCheck { size: string; website: ChannelMargin; etsy: ChannelMargin; etsyWithAds: ChannelMargin; problems: string[]; warnings: string[] }

/** Every offered size, both channels. `problems` non-empty = the offer can't be saved or launched. */
export function checkPrices(rows: { size: ProductSize; priceCents: number; etsyPriceCents: number }[]): PriceCheck[] {
  return rows.map(({ size, priceCents, etsyPriceCents }) => {
    const website = websiteMargin(priceCents, size), etsy = etsyMargin(etsyPriceCents, size), etsyWithAds = etsyMargin(etsyPriceCents, size, true);
    const problems: string[] = [];
    if (!Number.isInteger(priceCents) || priceCents < 100) problems.push(`${size.label}: invalid website price`);
    if (!Number.isInteger(etsyPriceCents) || etsyPriceCents < 100) problems.push(`${size.label}: invalid Etsy price`);
    if (website.status === 'refused') problems.push(`${size.label}: website margin ${(website.margin * 100).toFixed(1)} % is below the ${MIN_MARGIN * 100} % floor`);
    if (etsyWithAds.margin < MIN_MARGIN) problems.push(`${size.label}: Etsy margin with Offsite Ads ${(etsyWithAds.margin * 100).toFixed(1)} % is below the ${MIN_MARGIN * 100} % floor`);
    const warnings: string[] = [];
    if (website.margin < TARGET_MARGIN && website.margin >= MIN_MARGIN) warnings.push(`${size.label}: website margin under the ${TARGET_MARGIN * 100} % target`);
    if (etsy.margin < TARGET_MARGIN) warnings.push(`${size.label}: Etsy margin under the ${TARGET_MARGIN * 100} % target`);
    return { size: size.size, website, etsy, etsyWithAds, problems, warnings };
  });
}

/**
 * Re-check stored prices against fresh costs (a Gelato price rise): returns the sizes that fell below the
 * floor and must be paused or repriced. Never changes a price by itself.
 */
export function repriceAlerts(rows: { size: ProductSize; priceCents: number; etsyPriceCents: number }[], fresh: Record<string, { productCents: number; shippingCents: number }>) {
  return checkPrices(rows.map((r) => ({ ...r, size: { ...r.size, ...(fresh[r.size.size] ?? {}) } }))).filter((c) => c.problems.length);
}

/**
 * Report-only audit of any priced product against the policy (legacy wall art included). Never changes a price:
 * live prices change only by the owner, in Products & stock / Etsy.
 */
export function auditPrices(rows: { slug: string; label: string; costs: Costs; websiteCents: number | null; etsyCents: number | null }[]) {
  return rows.map((r) => {
    const w = r.websiteCents ? meetsPolicy(r.websiteCents, r.costs, 'website') : null;
    const e = r.etsyCents ? meetsPolicy(r.etsyCents, r.costs, 'etsy') : null;
    const status = (w && !w.floor) || (e && !e.floor) ? 'below_floor' : (w && !w.target) || (e && !e.target) ? 'below_target' : 'ok';
    return { slug: r.slug, label: r.label, status, website: w && { margin: w.normal.margin }, etsy: e && { margin: e.normal.margin, withAds: e.worst.margin },
      suggested: { website: suggestPrice(r.costs, 'website'), etsy: suggestPrice(r.costs, 'etsy') } };
  });
}
