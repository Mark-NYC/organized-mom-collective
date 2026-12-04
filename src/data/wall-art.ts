/**
 * Framed wall art designs for the static site: product pages (src/pages/[wallArt].astro), /shop cards and the
 * sitemap. The records live in the database (shop_wall_art_designs, edited on /admin/wall-art) and are read at
 * BUILD time through the public shop_wall_art_public_designs() RPC (anon key; designs on sale or paused only,
 * no UIDs, files or stock). Turning sales on in the admin triggers a rebuild (Cloudflare deploy hook).
 *
 * If the database can't be read (local builds, PUBLIC_SUPABASE_DISABLED, an outage), the committed snapshot
 * src/data/wall-art-designs.json is used instead (`npm run wall-art:snapshot` refreshes it), so a build never
 * silently drops a published page. Prices and availability on the page are refreshed live in the browser from
 * shop_catalog(), as on every product page; checkout re-checks everything server side.
 *
 * Physical facts (sizes, trims) come from the frame catalog shared with fulfillment.
 */
import snapshot from './wall-art-designs.json';
import { ALL_FRAMES, frameBySize } from '../../supabase/functions/_shared/wall-art/catalog';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabase-config';

/** thumb: optional square version of the photo that shows the whole framed artwork (shop card, order email). */
export interface PublicDesignImage { src: string; alt: string; caption?: string; kind?: string; thumb?: string }
export interface PublicDesignSize { size: string; product_slug: string; price_cents: number; available: boolean }
export interface PublicDesign {
  slug: string;
  title: string;
  page_path: string;
  collection: string | null;
  description: string;
  story: string | null;
  details: string[];
  seo_title: string | null;
  seo_description: string | null;
  images: PublicDesignImage[];
  legacy_page: boolean;
  attribution: string | null;
  updated_at?: string;
  sizes: PublicDesignSize[];
}

export const GENERATED_PATH = /^\/[a-z0-9]+(?:-[a-z0-9]+)*-wall-art$/;

let cache: Promise<PublicDesign[]> | null = null;

async function fetchDesigns(): Promise<PublicDesign[] | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || import.meta.env.WALL_ART_OFFLINE === 'true') return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/shop_wall_art_public_designs`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`http_${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? (data as PublicDesign[]) : null;
  } catch (e) {
    console.warn(`[wall-art] database not readable (${(e as Error).message}); using src/data/wall-art-designs.json`);
    return null;
  }
}

/** Every design on sale or paused (legacy pages included). */
export function getWallArtDesigns(): Promise<PublicDesign[]> {
  cache ??= fetchDesigns().then((live) => (live ?? (snapshot as PublicDesign[])).filter((d) => d && typeof d.slug === 'string'));
  return cache;
}

/** The square card image for a design: its first photo's square version when it has one. */
export const cardImage = (d: Pick<PublicDesign, 'images'>) => ({ src: d.images[0].thumb || d.images[0].src, alt: d.images[0].alt });

/** Other generated designs in the same collection (e.g. the editions of one phrase), oldest first: the first is the primary edition. */
export function collectionSiblings(d: PublicDesign, all: PublicDesign[]): PublicDesign[] {
  return d.collection ? all.filter((x) => x.slug !== d.slug && x.collection === d.collection) : [];
}

/** Designs whose page is generated from the shared template (not hand-built ones like Family Definition). */
export async function getGeneratedDesigns(): Promise<PublicDesign[]> {
  return (await getWallArtDesigns()).filter((d) => !d.legacy_page && GENERATED_PATH.test(d.page_path) && d.images.length > 0);
}

// ------------------------------------------------------------------------- listing model
export interface ListingSize { slug: string; size: string; label: string; paper: string; priceCents: number; available: boolean }
export interface Listing {
  title: string;
  seoTitle: string;
  seoDescription: string;
  description: string;
  story: string | null;
  details: string[];
  collection: string | null;
  attribution: string | null;
  photos: { src: string; alt: string; caption: string }[];
  sizes: ListingSize[];
  fromPriceCents: number | null;
  faqs: [string, string][];
}

/** What a wall art listing shows. Shared by the generated page and the admin preview, so they can't drift. */
export function listingModel(d: Pick<PublicDesign, 'title' | 'description' | 'story' | 'details' | 'seo_title' | 'seo_description' | 'collection' | 'attribution' | 'images' | 'sizes'>): Listing {
  const sizes = d.sizes
    .map((s) => ({ s, f: frameBySize(s.size) }))
    .filter((x) => x.f)
    .sort((a, b) => ALL_FRAMES.indexOf(a.f!) - ALL_FRAMES.indexOf(b.f!))
    .map(({ s, f }) => ({ slug: s.product_slug, size: s.size, label: f!.label, paper: `${f!.trimMm.w / 10} × ${f!.trimMm.h / 10} cm`, priceCents: s.price_cents, available: s.available }));
  const paperList = sizes.map((s) => `${s.label} is ${s.paper}`).join(', ');
  return {
    title: d.title,
    seoTitle: d.seo_title || d.title,
    seoDescription: d.seo_description || d.description,
    description: d.description,
    story: d.story,
    details: d.details,
    collection: d.collection,
    attribution: d.attribution,
    photos: d.images.map((i) => ({ src: i.src, alt: i.alt, caption: i.caption || i.alt })),
    sizes,
    fromPriceCents: sizes.length ? Math.min(...sizes.map((s) => s.priceCents)) : null,
    faqs: [
      ['What exactly will I receive?', 'A printed poster, already framed: 200 gsm matte paper behind a protective plexiglass front, in a natural wood frame 12 mm (about ½ in) wide. It isn’t a download, and there’s no mat.'],
      ['Which frame colors are available?', 'Natural wood only, for now.'],
      ['How big is it?', `Each size is a metric print named by its nearest inch size${paperList ? `: ${paperList}` : ''}. The frame adds about ½ in on every side.`],
      ['How long does it take?', 'Each print is made to order by our US print partner and usually arrives within one to two weeks. Shipping within the US is included in the price.'],
      ['What if it arrives damaged?', 'Tell us and send a photo. We’ll replace it or refund you, and you won’t need to send it back.'],
    ],
  };
}
