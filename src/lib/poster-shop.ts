/**
 * Browser side of the personalized Family Values Poster: which variants a shopper may pick
 * (shop_poster_variants, public), opening its checkout (shop-poster-checkout) and the owner's
 * tools (shop-poster-admin, signed-in admins only). Prices, availability and Gelato product
 * ids never come from the browser. Setup: supabase/GELATO.md → Family Values Poster.
 */
import type { Personalization } from '../../supabase/functions/_shared/family-values/design';
import { previewToken } from './shop';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase-config';

export interface PosterVariant {
  key: string; size: string; hanger: string; price_cents: number;
  /** Gelato reports it in stock for the US (checked within the last 6 hours). */
  available: boolean;
  /** Available, and the owner has switched the product and this variant on. */
  purchasable: boolean;
  checked_at: string | null;
}
export interface PosterVariants { product_active: boolean; variants: PosterVariant[] }

export async function loadPosterVariants(): Promise<PosterVariants | null> {
  if (!SUPABASE_URL) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/shop_poster_variants`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.ok ? ((await res.json()) as PosterVariants | null) : null;
  } catch {
    return null;
  }
}

export type PosterCheckoutError =
  | 'checkout_closed' | 'rate_limited' | 'sold_out' | 'unavailable' | 'invalid_personalization'
  | 'tax_not_configured' | 'payment_unavailable' | 'network';

export async function startPosterCheckout(personalization: Personalization): Promise<{ client_secret: string; session_id: string } | { error: PosterCheckoutError }> {
  try {
    const preview = previewToken();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-poster-checkout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(preview ? { 'x-shop-preview': preview } : {}) },
      body: JSON.stringify({ action: 'create', personalization }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.client_secret) return data;
    const known: PosterCheckoutError[] = ['checkout_closed', 'rate_limited', 'sold_out', 'unavailable', 'invalid_personalization', 'tax_not_configured'];
    return { error: known.includes(data.error) ? data.error : 'payment_unavailable' };
  } catch {
    return { error: 'network' };
  }
}

/** Owner tools. `token` is the signed-in admin's access token. */
export async function posterAdmin<T = Record<string, unknown>>(token: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-poster-admin`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(data.error ?? `http_${res.status}`)), { data });
  return data as T;
}

/** The design being ordered, kept for this browser tab between the product page and /checkout/poster. */
const DESIGN_KEY = 'omc:poster-design:v1';
export function savePosterDesign(design: Personalization) {
  try { sessionStorage.setItem(DESIGN_KEY, JSON.stringify(design)); } catch { /* private mode: checkout says to start again */ }
}
export function loadPosterDesign(): unknown {
  try { return JSON.parse(sessionStorage.getItem(DESIGN_KEY) ?? 'null'); } catch { return null; }
}

/** Owner tools for the Family Definition framed wall art (shop-wall-art-admin), as the signed-in admin. */
export async function wallArtAdmin<T = Record<string, unknown>>(token: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-wall-art-admin`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(data.error ?? `http_${res.status}`)), { data });
  return data as T;
}
