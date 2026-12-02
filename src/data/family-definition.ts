/**
 * Family Definition framed wall art: what the website shows. The checkout prices come from the database
 * (shop_products); the central product ↔ Gelato ↔ Etsy mapping is supabase/functions/_shared/wall-art/products.ts.
 * tests/wall-art.test.ts keeps the three in agreement.
 */
import { routes } from '../routes';
import { shopConfigured, shopEnabled } from '../lib/shop';

export const FAMILY_DEFINITION_PAGE = '/family-definition-print';
export const FAMILY_DEFINITION_IMAGE = '/images/products/99571d86-e1a6-4e66-b519-c0d8696560cb.webp';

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
  { src: FAMILY_DEFINITION_IMAGE, alt: "Family definition print above a natural wood console", caption: "Entryway lifestyle mockup" },
  { src: "/images/products/fe37f751-c59c-4973-8bf5-61908a6348fd.webp", alt: "Front view of the natural wood framed family quote", caption: "Framed product mockup" },
  { src: "/images/products/937c5220-06b7-46e2-a9a5-32ff889817d5.webp", alt: "Family print above a cream sofa", caption: "Living room lifestyle mockup" },
  { src: "/images/products/f98d38f0-c624-4d91-a0bb-1462b20a3461.webp", alt: "Family print beside a dining table", caption: "Dining room lifestyle mockup" },
  { src: "/images/products/af3860de-e4f2-4df5-83ef-a122d2c2e36f.webp", alt: "Illustration of natural wood frame, matte paper and plexiglass", caption: "Frame and paper details" },
  { src: "/images/products/1954f421-f86a-40d0-818b-aec93f3fe3c8.webp", alt: "Four framed print sizes from 30 by 40 to 60 by 80 centimeters", caption: "Illustrative size comparison; see exact dimensions below" },
  { src: "/images/products/69962444-6f1b-4867-8b89-d930b838ecee.webp", alt: "Framed family quote on a wooden dresser", caption: "Bedroom lifestyle mockup" },
  { src: "/images/products/3b2c1d1b-050a-4b7d-9066-b1d371e3040c.webp", alt: "Framed family artwork beside gift wrapping supplies", caption: "Gift inspiration; wrapping not included" },
  { src: "/images/products/fef1f886-c136-4213-b148-89dd66b38cdb.webp", alt: "Product features including wood frame and premium matte paper", caption: "Product features" },
  { src: '/images/products/il_1588xN.3248050317_849k.webp', alt: 'Original natural wood framed family definition print', caption: 'Original product reference' },
] as const;

/** The website checkout for one size, only in shop-enabled builds (the database still decides availability). */
export const framedCheckoutUrl = (slug: string) => (shopEnabled() && shopConfigured() ? `${routes.checkout}?product=${slug}` : null);
