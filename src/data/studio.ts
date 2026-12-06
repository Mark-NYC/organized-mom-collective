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
import { engineByRef } from '../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../supabase/functions/_shared/studio/products';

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
  cache ??= fetchDesigns().then((live) => (live ?? (snapshot as StudioPublicDesign[])).filter((d) => {
    if (!d || !STUDIO_SLUG.test(d.slug) || !d.sizes?.length) return false;
    // A design published with an engine or product line this build doesn't have yet (work on another branch)
    // gets no page, card or sitemap entry: the page could only say "not available" and checkout would refuse it.
    if (engineByRef(d.engine) && lineById(d.line)) return true;
    console.warn(`[studio] ${d.slug}: engine ${d.engine} / line ${d.line} not in this build; page skipped`);
    return false;
  }));
  return cache;
}

/**
 * A shop-card picture for a studio design: the exact framed render of its example values, drawn at build time
 * by the same engine and fonts as the print (never a photo or an approximation). Returns a data: URI.
 */
export async function studioCardImage(d: StudioPublicDesign): Promise<{ src: string; alt: string } | null> {
  const [{ readFile }, { default: fontkit }, { engineByRef }, { lineById }, { loadStudioFonts }, { exampleValues }, { frontMockup }] = await Promise.all([
    import('node:fs/promises'), import('@pdf-lib/fontkit'), import('../../supabase/functions/_shared/studio/engines'), import('../../supabase/functions/_shared/studio/products'),
    import('../../supabase/functions/_shared/studio/fonts'), import('../../supabase/functions/_shared/studio/personalization'), import('../../supabase/functions/_shared/studio/mockups'),
  ]);
  const engine = engineByRef(d.engine), line = lineById(d.line);
  const size = line?.sizes.find((s) => s.size === d.sizes[0]?.size);
  if (!engine || !line || !size) return null;
  const fonts = await loadStudioFonts(fontkit as never, async (file) => new Uint8Array(await readFile(`${process.cwd()}/public${file}`)), engine.fonts(d.config));
  const r = engine.render(d.config, exampleValues(engine.schema(d.config)), { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
  if (!r.ok || !r.scene) return null;
  const svg = frontMockup(r.scene, { w: 960, h: 960 }, 0.8, '#f1f2f2');
  return { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, alt: `${d.title}, shown with example personalization in a natural wood frame` };
}
