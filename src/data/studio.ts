/**
 * Product Studio designs for the static site: one page per design at /personalized/<slug>
 * (src/pages/personalized/[slug].astro), rendered by the shared StudioProduct component. Read at BUILD time from
 * the public studio_public_designs() RPC (anon key): only designs whose product is active with an enabled size,
 * at their LIVE approved version, with current prices. No costs, files or Gelato ids.
 * If the database can't be read, the committed snapshot src/data/studio-designs.json is used
 * (`npm run studio:snapshot` refreshes it; the wall-art sync workflow commits it), so a build never silently
 * drops a page. Checkout re-checks everything server side (studio-checkout).
 */
import snapshot from './studio-designs.json';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabase-config';
import type { DesignRecord } from '../../supabase/functions/_shared/studio/design';
import type { PublicArtwork } from '../../supabase/functions/_shared/studio/registry';

export interface StudioPublicDesign {
  slug: string;
  title: string;
  collection: string | null;
  engine: string;
  line: string;
  design_version: string;
  config_sha256: string;
  config: DesignRecord['config'];
  story: string | null;
  listing: DesignRecord['listing'];
  sizes: { size: string; variant_key: string; price_cents: number }[];
  /** Website-licensed artwork outlines this version prints with (studio_public_designs). */
  artwork?: PublicArtwork[];
  /** Approved listing images in rank order (Gemini Listing Image Studio). Paths in the public studio-public bucket. */
  gallery?: { slot: string; src: string; pin: string; alt: string }[];
}

/** Public URL of a gallery file. Paths are checked against the media path pattern before use. */
const MEDIA_SRC = /^media\/[a-z0-9-]+\/v[0-9]{1,4}\/[0-9a-f-]{36}-web-[0-9a-f]{12}\.jpg$/;
export function galleryImages(d: StudioPublicDesign) {
  return (d.gallery ?? []).filter((g) => MEDIA_SRC.test(g.src) && g.alt)
    .map((g) => ({ ...g, url: `${SUPABASE_URL}/storage/v1/object/public/studio-public/${g.src}`, ai: g.slot !== 'real-photo' }));
}

let cache: Promise<StudioPublicDesign[]> | null = null;

async function fetchDesigns(): Promise<StudioPublicDesign[] | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || import.meta.env.WALL_ART_OFFLINE === 'true') return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/studio_public_designs`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000),
    });
    // Before the studio migration is applied the function doesn't exist: same as "no designs".
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`http_${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? (data as StudioPublicDesign[]) : null;
  } catch (e) {
    console.warn(`[studio] database not readable (${(e as Error).message}); using src/data/studio-designs.json`);
    return null;
  }
}

export const STUDIO_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
export const studioPath = (slug: string) => `/personalized/${slug}`;

export function getStudioDesigns(): Promise<StudioPublicDesign[]> {
  cache ??= fetchDesigns().then((live) => (live ?? (snapshot as StudioPublicDesign[])).filter((d) => d && STUDIO_SLUG.test(d.slug) && d.sizes?.length));
  return cache;
}

/**
 * A shop-card picture for a studio design: the exact framed render of its example values, drawn at build time
 * by the same engine and fonts as the print (never a photo or an approximation). Returns a data: URI.
 */
export async function studioCardImage(d: StudioPublicDesign): Promise<{ src: string; alt: string } | null> {
  const [{ readFile }, { default: fontkit }, { engineByRef }, { lineById }, { loadStudioFonts }, { exampleValues }, { frontMockup }, { libraryFromPublic }] = await Promise.all([
    import('node:fs/promises'), import('@pdf-lib/fontkit'), import('../../supabase/functions/_shared/studio/engines'), import('../../supabase/functions/_shared/studio/products'),
    import('../../supabase/functions/_shared/studio/fonts'), import('../../supabase/functions/_shared/studio/personalization'), import('../../supabase/functions/_shared/studio/mockups'),
    import('../../supabase/functions/_shared/studio/registry'),
  ]);
  // The approved hero image, when there is one; otherwise the exact framed render below.
  const hero = galleryImages(d).find((g) => g.slot === 'hero');
  if (hero) return { src: hero.url, alt: hero.alt };
  const engine = engineByRef(d.engine), line = lineById(d.line);
  const size = line?.sizes.find((s) => s.size === d.sizes[0]?.size);
  if (!engine || !line || !size) return null;
  const fonts = await loadStudioFonts(fontkit as never, async (file) => new Uint8Array(await readFile(`${process.cwd()}/public${file}`)), engine.fonts(d.config));
  const r = engine.render(d.config, exampleValues(engine.schema(d.config)), { trimMm: size.trimMm, fonts, assets: libraryFromPublic(d.artwork), clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
  if (!r.ok || !r.scene) return null;
  const svg = frontMockup(r.scene, { w: 960, h: 960 }, 0.8, '#f1f2f2');
  return { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, alt: `${d.title}, shown with example personalization in a natural wood frame` };
}
