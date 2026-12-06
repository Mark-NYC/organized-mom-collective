/**
 * Browser side of the personalized Together Since print: the print fonts (the same Barokah Signature and
 * Cormorant Garamond files the print renderer uses, checksum-verified), which sizes are on sale
 * (shop_together_since_variants, public), opening its checkout (shop-together-since-checkout) and saving the
 * customer's design. Prices, availability and Gelato product ids never come from the browser.
 *
 * The preview is drawn with the print engine itself (supabase/functions/_shared/together-since/layout.ts):
 * the shapes on screen are the shapes in the print file. If a font can't load there is no fallback
 * lettering: the page says so and ordering stays closed.
 */
import { DEFAULT_DESIGN, normalizePersonalization, type Personalization } from '../../supabase/functions/_shared/together-since/design';
import { layoutDesign, type Fonts, type LayoutResult } from '../../supabase/functions/_shared/together-since/layout';
import { loadStudioFonts } from '../../supabase/functions/_shared/studio/fonts';
import { renderSceneSvg } from '../../supabase/functions/_shared/studio/render';
import { previewToken } from './shop';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase-config';

let fontPromise: Promise<Fonts> | null = null;
/** Both print fonts, from this site (never a font CDN), verified against the print renderer's checksums. */
export function loadFonts(): Promise<Fonts> {
  fontPromise ??= (async () => {
    const { default: fontkit } = await import('@pdf-lib/fontkit');
    const set = await loadStudioFonts(fontkit as unknown as { create(b: Uint8Array): unknown }, async (file) => {
      const r = await fetch(file);
      if (!r.ok) throw new Error('font_unavailable');
      return new Uint8Array(await r.arrayBuffer());
    }, ['barokah', 'cormorant-garamond']);
    return { script: set.barokah!, serif: set['cormorant-garamond']! };
  })();
  fontPromise.catch(() => { fontPromise = null; });
  return fontPromise;
}

export async function layout(p: Personalization): Promise<LayoutResult> {
  return layoutDesign(p, await loadFonts());
}
export const sceneSvg = renderSceneSvg;

export interface TogetherSinceVariant {
  key: string; size: string; price_cents: number;
  enabled: boolean; available: boolean; purchasable: boolean; checked_at: string | null;
}
export interface TogetherSinceVariants { product_active: boolean; variants: TogetherSinceVariant[] }

export async function loadVariants(): Promise<TogetherSinceVariants | null> {
  if (!SUPABASE_URL) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/shop_together_since_variants`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.ok ? ((await res.json()) as TogetherSinceVariants | null) : null;
  } catch {
    return null;
  }
}

export type TogetherSinceCheckoutError =
  | 'checkout_closed' | 'rate_limited' | 'sold_out' | 'unavailable' | 'invalid_personalization' | 'design_does_not_fit'
  | 'tax_not_configured' | 'payment_unavailable' | 'network';

export async function startTogetherSinceCheckout(personalization: Personalization): Promise<{ client_secret: string; session_id: string } | { error: TogetherSinceCheckoutError; details?: string[] }> {
  try {
    const preview = previewToken();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-together-since-checkout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(preview ? { 'x-shop-preview': preview } : {}) },
      body: JSON.stringify({ action: 'create', personalization }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.client_secret) return data;
    const known: TogetherSinceCheckoutError[] = ['checkout_closed', 'rate_limited', 'sold_out', 'unavailable', 'invalid_personalization', 'design_does_not_fit', 'tax_not_configured'];
    const details = Array.isArray(data.details) ? data.details.map((d: unknown) => (typeof d === 'string' ? d : JSON.stringify(d))) : undefined;
    return { error: known.includes(data.error) ? data.error : 'payment_unavailable', details };
  } catch {
    return { error: 'network' };
  }
}

/**
 * The working draft stays in this browser (localStorage); the design being ordered travels to
 * /checkout/together-since in this tab (sessionStorage). Both are re-validated wherever they're read.
 */
const DRAFT_KEY = 'omc:together-since:v1';
const ORDER_KEY = 'omc:together-since-order:v1';
export type Draft = Omit<Personalization, 'heading'> & { heading: string };

export function saveDraft(d: Draft) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* private mode */ }
}
/** A draft can be mid-edit (an empty name); keep strings as typed, fall back field by field for the rest. */
export function loadDraft(): Draft | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return null;
    const out: Draft = { ...DEFAULT_DESIGN };
    for (const field of ['size', 'color', 'date'] as const) {
      const probe = normalizePersonalization({ ...DEFAULT_DESIGN, [field]: raw[field] });
      if (probe.ok) (out as Record<string, unknown>)[field] = probe.value[field];
    }
    for (const field of ['first', 'second', 'heading'] as const) if (typeof raw[field] === 'string') out[field] = raw[field].slice(0, 60);
    return out;
  } catch {
    return null;
  }
}
export function saveOrderDesign(p: Personalization) {
  try { sessionStorage.setItem(ORDER_KEY, JSON.stringify(p)); } catch { /* checkout says to start again */ }
}
export function loadOrderDesign(): unknown {
  try { return JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? 'null'); } catch { return null; }
}
