// Verified from Etsy getListingInventory for listing 4633602438 on 2026-12-06.
// Property and value IDs are marketplace identifiers. Keep them scoped to this listing.
export const BLEND_ETSY_PROPERTIES = { sizeAndColor: 513, thickness: 514 } as const;

interface EtsyVariantIds {
  productId: number;
  offeringId: number;
  sizeAndColorValueId: number;
  thicknessValueId: number;
}

export const BLEND_ETSY_VARIATION_IDS: Readonly<Record<string, EtsyVariantIds>> = {
  'TPB-248-S-II': { productId: 36677555110, offeringId: 36449987063, sizeAndColorValueId: 1540743110309, thicknessValueId: 1539498892280 },
  'TPB-248-T-II': { productId: 36296888049, offeringId: 36608836520, sizeAndColorValueId: 1540743110309, thicknessValueId: 1539498892328 },
  'TPB-248-S-BW': { productId: 36677555108, offeringId: 36449987059, sizeAndColorValueId: 1539498891870, thicknessValueId: 1539498892280 },
  'TPB-248-T-BW': { productId: 36296888045, offeringId: 36608836516, sizeAndColorValueId: 1539498891870, thicknessValueId: 1539498892328 },
  'TPB-248-S-OC': { productId: 36677555106, offeringId: 36449987053, sizeAndColorValueId: 1539498891914, thicknessValueId: 1539498892280 },
  'TPB-248-T-OC': { productId: 36296888043, offeringId: 36608836514, sizeAndColorValueId: 1539498891914, thicknessValueId: 1539498892328 },
  'TPB-248-S-RB': { productId: 36677555104, offeringId: 36449987047, sizeAndColorValueId: 1540743110467, thicknessValueId: 1539498892280 },
  'TPB-248-T-RB': { productId: 36677555102, offeringId: 36608836510, sizeAndColorValueId: 1540743110467, thicknessValueId: 1539498892328 },
  'TPB-248-S-OB': { productId: 36677555100, offeringId: 36608836506, sizeAndColorValueId: 1540743110507, thicknessValueId: 1539498892280 },
  'TPB-248-T-OB': { productId: 36296888041, offeringId: 36449987045, sizeAndColorValueId: 1540743110507, thicknessValueId: 1539498892328 },
  'TPB-3612-S-II': { productId: 36677555098, offeringId: 36608836502, sizeAndColorValueId: 1540743110571, thicknessValueId: 1539498892280 },
  'TPB-3612-T-II': { productId: 36296888039, offeringId: 36449987041, sizeAndColorValueId: 1540743110571, thicknessValueId: 1539498892328 },
  'TPB-3612-S-BW': { productId: 36677555096, offeringId: 36449987037, sizeAndColorValueId: 1539498892100, thicknessValueId: 1539498892280 },
  'TPB-3612-T-BW': { productId: 36296888037, offeringId: 36449987031, sizeAndColorValueId: 1539498892100, thicknessValueId: 1539498892328 },
  'TPB-3612-S-OC': { productId: 36677555094, offeringId: 36449987027, sizeAndColorValueId: 1539498892154, thicknessValueId: 1539498892280 },
  'TPB-3612-T-OC': { productId: 36296888035, offeringId: 36449987025, sizeAndColorValueId: 1539498892154, thicknessValueId: 1539498892328 },
  'TPB-3612-S-RB': { productId: 36677555090, offeringId: 36608836496, sizeAndColorValueId: 1540743110727, thicknessValueId: 1539498892280 },
  'TPB-3612-T-RB': { productId: 36296888033, offeringId: 36449987019, sizeAndColorValueId: 1540743110727, thicknessValueId: 1539498892328 },
  'TPB-3612-S-OB': { productId: 36677555088, offeringId: 36608836490, sizeAndColorValueId: 1540743110763, thicknessValueId: 1539498892280 },
  'TPB-3612-T-OB': { productId: 36296888031, offeringId: 36449987011, sizeAndColorValueId: 1540743110763, thicknessValueId: 1539498892328 },
};
