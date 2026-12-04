/**
 * Browser side of the personalized Our Children print: the print assets (the same Allison file and
 * artwork masters the print renderer embeds, checksum-verified), which sizes are on sale
 * (shop_our_children_variants, public), opening its checkout (shop-our-children-checkout) and saving
 * the customer's design. Prices, availability and Gelato product ids never come from the browser.
 *
 * The preview is drawn with the print engine itself (supabase/functions/_shared/our-children/layout.ts):
 * the shapes on screen are the shapes in the print file. If the font can't load, there is no fallback
 * lettering: the page says so and ordering stays closed.
 */
import {
  DEFAULT_DESIGN, DEFAULT_NAMES, FONT, normalizePersonalization, type ChildCount, type Personalization,
} from '../../supabase/functions/_shared/our-children/design';
import { artPathFromSvg, layoutDesign, layoutSvg, parseArtPath, type ArtPaths, type GlyphFont, type LayoutResult } from '../../supabase/functions/_shared/our-children/layout';
import { previewToken } from './shop';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase-config';

async function sha256(bytes: ArrayBuffer) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

let fontPromise: Promise<GlyphFont> | null = null;
/** Allison, from this site (never a font CDN), verified against the print renderer's checksum. */
export function loadFont(): Promise<GlyphFont> {
  fontPromise ??= (async () => {
    const [{ default: fontkit }, res] = await Promise.all([import('@pdf-lib/fontkit'), fetch(FONT.path)]);
    if (!res.ok) throw new Error('font_unavailable');
    const buf = await res.arrayBuffer();
    if ((await sha256(buf)) !== FONT.sha256) throw new Error('font_checksum_mismatch');
    return fontkit.create(new Uint8Array(buf)) as unknown as GlyphFont;
  })();
  fontPromise.catch(() => { fontPromise = null; });
  return fontPromise;
}

const art: Partial<ArtPaths> = {};
const artLoading = new Map<ChildCount, Promise<void>>();
export function loadArt(count: ChildCount): Promise<void> {
  if (art[count]) return Promise.resolve();
  if (!artLoading.has(count)) {
    const p = fetch(`/images/shop/our-children/${count}.svg`)
      .then((r) => { if (!r.ok) throw new Error('artwork_unavailable'); return r.text(); })
      .then((svg) => { art[count] = parseArtPath(artPathFromSvg(svg)); })
      .finally(() => artLoading.delete(count));
    artLoading.set(count, p);
  }
  return artLoading.get(count)!;
}

/** Lays out a design with the print engine. Artwork for its family size and the font must be loaded. */
export async function layout(p: Personalization): Promise<LayoutResult> {
  const [font] = await Promise.all([loadFont(), loadArt(p.count)]);
  return layoutDesign(p, font, art as ArtPaths);
}
export { layoutSvg };

export interface OurChildrenVariant {
  key: string; size: string; price_cents: number;
  enabled: boolean; available: boolean; purchasable: boolean; checked_at: string | null;
}
export interface OurChildrenVariants { product_active: boolean; variants: OurChildrenVariant[] }

export async function loadVariants(): Promise<OurChildrenVariants | null> {
  if (!SUPABASE_URL) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/shop_our_children_variants`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.ok ? ((await res.json()) as OurChildrenVariants | null) : null;
  } catch {
    return null;
  }
}

export type OurChildrenCheckoutError =
  | 'checkout_closed' | 'rate_limited' | 'sold_out' | 'unavailable' | 'invalid_personalization' | 'design_does_not_fit'
  | 'tax_not_configured' | 'payment_unavailable' | 'network';

export async function startOurChildrenCheckout(personalization: Personalization): Promise<{ client_secret: string; session_id: string } | { error: OurChildrenCheckoutError; details?: string[] }> {
  try {
    const preview = previewToken();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-our-children-checkout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(preview ? { 'x-shop-preview': preview } : {}) },
      body: JSON.stringify({ action: 'create', personalization }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.client_secret) return data;
    const known: OurChildrenCheckoutError[] = ['checkout_closed', 'rate_limited', 'sold_out', 'unavailable', 'invalid_personalization', 'design_does_not_fit', 'tax_not_configured'];
    return { error: known.includes(data.error) ? data.error : 'payment_unavailable', details: Array.isArray(data.details) ? data.details.map(String) : undefined };
  } catch {
    return { error: 'network' };
  }
}

/**
 * Two saves, like the house rules sign: the working draft stays in this browser (localStorage) so she can
 * come back to it; the design being ordered travels to /checkout/our-children in this tab (sessionStorage).
 * Both are re-validated wherever they're read.
 */
const DRAFT_KEY = 'omc:our-children:v1';
const ORDER_KEY = 'omc:our-children-order:v1';

export function saveDraft(design: Personalization & { namesByCount?: Record<number, string[]> }) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(design)); } catch { /* private mode */ }
}
/** A draft can be mid-edit (an empty name); keep its shape, fall back field by field. */
export function loadDraft(): (Personalization & { namesByCount: Record<number, string[]> }) | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return null;
    const out = { ...DEFAULT_DESIGN, namesByCount: { ...DEFAULT_NAMES } as Record<number, string[]> };
    for (const field of ['count', 'surname', 'ink', 'paper', 'size'] as const) {
      const probe = normalizePersonalization({ ...DEFAULT_DESIGN, names: DEFAULT_NAMES[(field === 'count' ? raw.count : DEFAULT_DESIGN.count) as ChildCount] ?? [], [field]: raw[field] });
      if (probe.ok) (out as Record<string, unknown>)[field] = probe.value[field];
    }
    if (raw.namesByCount && typeof raw.namesByCount === 'object') {
      for (const n of [1, 2, 3]) {
        const list = raw.namesByCount[n];
        if (Array.isArray(list) && list.length === n && list.every((x: unknown) => typeof x === 'string')) out.namesByCount[n] = list.map((x: string) => x.slice(0, 40));
      }
    }
    out.names = out.namesByCount[out.count];
    return out;
  } catch {
    return null;
  }
}
export function saveOrderDesign(design: Personalization) {
  try { sessionStorage.setItem(ORDER_KEY, JSON.stringify(design)); } catch { /* checkout says to start again */ }
}
export function loadOrderDesign(): unknown {
  try { return JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? 'null'); } catch { return null; }
}
