/**
 * Etsy draft listings: payload builder and authorization gate. NOTHING here is wired to send yet.
 *
 * Status 2026-12-04: Etsy is read-only by owner decision (2026-12-01). The OAuth request in shop-etsy-admin
 * already asks for `listings_w`, but no code writes. Etsy's developer documentation could not be read from
 * the build environment (developers.etsy.com was not reachable), so the field names below follow the
 * repository's existing Etsy notes and are UNVERIFIED. `ETSY_WRITE_SPEC_VERIFIED` stays false until someone
 * checks createDraftListing / uploadListingImage / updateListingInventory against the live docs and records
 * the date in docs/shop/PRODUCT_STUDIO.md. While false, `etsyWriteGate` always refuses.
 *
 * Even when enabled, the writer only ever creates DRAFT listings. Activation (which charges the listing fee
 * and makes the listing public) is never automated: the owner publishes in Etsy by hand.
 */
import type { ListingCopy } from './listing.ts';
import type { ProductLine } from './products.ts';
import type { Offer } from './design.ts';

export const ETSY_WRITE_SPEC_VERIFIED = false;

export interface EtsyShopSettings { taxonomyId: number; shippingProfileId: number; returnPolicyId: number; readinessStateId: number }

export interface GateInput {
  enabledFlag: boolean;
  grantedScopes: string[];
  ownerApprovalId: string | null;
  settings: Partial<EtsyShopSettings>;
  designApproved: boolean;
  listingProblems: string[];
}

export function etsyWriteGate(g: GateInput): string[] {
  const p: string[] = [];
  if (!ETSY_WRITE_SPEC_VERIFIED) p.push('Etsy write API fields are not verified against the current Etsy documentation');
  if (!g.enabledFlag) p.push('ETSY_WRITE_ENABLED is off (owner decision: Etsy is read-only)');
  if (!g.grantedScopes.includes('listings_w')) p.push('the stored Etsy token lacks listings_w');
  if (!g.ownerApprovalId) p.push('no owner approval recorded for this draft');
  if (!g.designApproved) p.push('design version is not approved');
  for (const k of ['taxonomyId', 'shippingProfileId', 'returnPolicyId', 'readinessStateId'] as const) if (!g.settings[k]) p.push(`Etsy ${k} not configured`);
  p.push(...g.listingProblems.map((x) => `listing: ${x}`));
  return p;
}

/** The draft request body and the per-size inventory, built from the same records the website uses. */
export function buildEtsyDraft(copy: ListingCopy, line: ProductLine, offers: Offer[], skuOf: (size: string) => string, settings: EtsyShopSettings) {
  const offered = offers.filter((o) => o.offered);
  const minPrice = Math.min(...offered.map((o) => o.etsyPriceCents));
  return {
    listing: {
      title: copy.etsyTitle, description: copy.description, tags: copy.tags,
      price: minPrice / 100, quantity: 999, type: 'physical', who_made: 'i_did', when_made: 'made_to_order', is_supply: false,
      taxonomy_id: settings.taxonomyId, shipping_profile_id: settings.shippingProfileId, return_policy_id: settings.returnPolicyId,
      readiness_state_id: settings.readinessStateId, should_auto_renew: false,
      is_personalizable: !!copy.personalizationInstructions, personalization_is_required: !!copy.personalizationInstructions,
      personalization_instructions: copy.personalizationInstructions ?? undefined,
    },
    inventory: offered.map((o) => ({
      sku: skuOf(o.size), size: line.sizes.find((s) => s.size === o.size)!.label, price: o.etsyPriceCents / 100, quantity: 999,
    })),
  };
}
