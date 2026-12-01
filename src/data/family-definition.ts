/**
 * Family Definition framed wall art: what the website shows. The checkout prices come from the database
 * (shop_products); the central product ↔ Gelato ↔ Etsy mapping is supabase/functions/_shared/wall-art/products.ts.
 * tests/wall-art.test.ts keeps the three in agreement.
 */
import { routes } from '../routes';
import { shopConfigured, shopEnabled } from '../lib/shop';

export const FAMILY_DEFINITION_PAGE = '/family-definition-print';
export const FAMILY_DEFINITION_IMAGE = '/images/products/il_1588xN.3248050317_849k.webp';

export interface FramedSize {
  slug: string;
  label: string;
  /** The paper Gelato prints: metric, named by its nearest inch size. */
  paper: string;
  priceCents: number;
  room: string;
}

export const FRAMED_SIZES: readonly FramedSize[] = [
  { slug: 'family-definition-wood-12x16', label: '12 × 16 in', paper: '30 × 40 cm', priceCents: 7999, room: 'Shelves, desks and gallery walls' },
  { slug: 'family-definition-wood-16x20', label: '16 × 20 in', paper: '40 × 50 cm', priceCents: 9999, room: 'Entryways and hallways' },
  { slug: 'family-definition-wood-18x24', label: '18 × 24 in', paper: '45 × 60 cm', priceCents: 11999, room: 'Above a console or sofa' },
  { slug: 'family-definition-wood-24x32', label: '24 × 32 in', paper: '60 × 80 cm', priceCents: 15999, room: 'A large statement wall' },
];

export const fromPrice = Math.min(...FRAMED_SIZES.map((s) => s.priceCents));

/**
 * Only photos that show what ships: a natural wood frame, no mat. Black, white and matted frames from the
 * digital listing's photography are deliberately left out (natural wood is the only frame sold).
 */
export const FRAMED_PHOTOS = [
  { src: FAMILY_DEFINITION_IMAGE, alt: 'Family definition print in a natural wood frame on a white wall', caption: 'Natural wood frame' },
  { src: '/images/products/il_1588xN.3233244460_j1pz.webp', alt: 'Close-up of the family definition typography, shown unframed', caption: 'Design detail (shown unframed)' },
] as const;

/** The website checkout for one size, only in shop-enabled builds (the database still decides availability). */
export const framedCheckoutUrl = (slug: string) => (shopEnabled() && shopConfigured() ? `${routes.checkout}?product=${slug}` : null);
