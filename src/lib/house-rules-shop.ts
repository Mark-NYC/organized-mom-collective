/**
 * Browser side of the personalized Family House Rules sign: which variants are on sale
 * (shop_house_rules_variants, public), opening its checkout (shop-house-rules-checkout), the owner's
 * tools (shop-house-rules-admin, signed-in admins only) and saving the customer's design.
 * Prices, availability and Gelato product ids never come from the browser.
 * Setup: supabase/GELATO.md → Family House Rules.
 */
import { DEFAULT_DESIGN, normalizePersonalization, type Personalization } from '../../supabase/functions/_shared/house-rules/design';
import { previewToken } from './shop';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase-config';

export interface HouseRulesVariant {
  key: string; material: string; size: string; price_cents: number;
  /** Switched on by the owner. */
  enabled: boolean;
  /** Gelato reports it fulfillable in the US (checked within the last 6 hours). */
  available: boolean;
  /** Enabled, available, and the product is active under its order cap. */
  purchasable: boolean;
  checked_at: string | null;
}
export interface HouseRulesVariants { product_active: boolean; variants: HouseRulesVariant[] }

export async function loadHouseRulesVariants(): Promise<HouseRulesVariants | null> {
  if (!SUPABASE_URL) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/shop_house_rules_variants`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.ok ? ((await res.json()) as HouseRulesVariants | null) : null;
  } catch {
    return null;
  }
}

export type HouseRulesCheckoutError =
  | 'checkout_closed' | 'rate_limited' | 'sold_out' | 'unavailable' | 'invalid_personalization' | 'design_does_not_fit'
  | 'tax_not_configured' | 'payment_unavailable' | 'network';

export async function startHouseRulesCheckout(personalization: Personalization): Promise<{ client_secret: string; session_id: string } | { error: HouseRulesCheckoutError; details?: string[] }> {
  try {
    const preview = previewToken();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-house-rules-checkout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(preview ? { 'x-shop-preview': preview } : {}) },
      body: JSON.stringify({ action: 'create', personalization }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.client_secret) return data;
    const known: HouseRulesCheckoutError[] = ['checkout_closed', 'rate_limited', 'sold_out', 'unavailable', 'invalid_personalization', 'design_does_not_fit', 'tax_not_configured'];
    return { error: known.includes(data.error) ? data.error : 'payment_unavailable', details: Array.isArray(data.details) ? data.details : undefined };
  } catch {
    return { error: 'network' };
  }
}

/** Owner tools. `token` is the signed-in admin's access token. */
export async function houseRulesAdmin<T = Record<string, unknown>>(token: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/shop-house-rules-admin`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(data.error ?? `http_${res.status}`)), { data });
  return data as T;
}

/**
 * Two saves: the working draft stays in this browser (localStorage) so she can come back to it
 * another day; the design being ordered travels to /checkout/house-rules in this tab (sessionStorage).
 * Both are re-validated wherever they're read.
 */
const DRAFT_KEY = 'omc:house-rules:v1';
const ORDER_KEY = 'omc:house-rules-order:v1';

/** A draft can be mid-edit (empty rule, too many characters); keep its shape, not its validity. */
export function saveDraft(design: Personalization) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(design)); } catch { /* private mode */ }
}
export function loadDraft(): Personalization | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rules)) return null;
    const merged = { ...DEFAULT_DESIGN, ...raw, rules: raw.rules.filter((r: unknown) => typeof r === 'string').slice(0, 15) };
    // Unknown keys (a design or color we retired) fall back to defaults field by field.
    const check = normalizePersonalization({ ...merged, rules: merged.rules.map((r: string) => r || 'x'), family: merged.family || 'x', customHeading: merged.customHeading || 'x' });
    if (!check.ok) {
      for (const field of ['template', 'heading', 'background', 'text', 'material', 'size'] as const) {
        const probe = normalizePersonalization({ ...DEFAULT_DESIGN, [field]: merged[field] });
        if (!probe.ok) (merged as Record<string, unknown>)[field] = DEFAULT_DESIGN[field];
      }
    }
    return merged as Personalization;
  } catch {
    return null;
  }
}
export function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}
export function saveOrderDesign(design: Personalization) {
  try { sessionStorage.setItem(ORDER_KEY, JSON.stringify(design)); } catch { /* checkout says to start again */ }
}
export function loadOrderDesign(): unknown {
  try { return JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? 'null'); } catch { return null; }
}
