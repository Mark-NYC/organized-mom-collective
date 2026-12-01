/**
 * The Gelato calls the poster pipeline makes. Runtime-neutral (fetch is passed in) and never
 * logs or returns the API key. Docs: https://dashboard.gelato.com/docs/
 */
export const GELATO_PRODUCT_API = 'https://product.gelatoapis.com/v3';
export const GELATO_ORDER_API = 'https://order.gelatoapis.com/v4/orders';
/** Gelato's stock region that serves US addresses. */
export const US_STOCK_REGION = 'US-CA';

export interface VariantAvailability {
  product_uid: string;
  /** Gelato's status for the US-CA stock region (in-stock, out-of-stock, ...), or 'unknown'. */
  stock_status: string;
  us_supported: boolean;
  error: string | null;
}

/**
 * Available only when the US stock region says in-stock AND the product supports US delivery.
 * A shipping quote is deliberately not part of this: Gelato quotes shipping for products it
 * reports out of stock, so a quote proves nothing about availability. Made-to-order products
 * (canvas, wood: Gelato says `non-stockable`, i.e. no inventory to run out of) pass `madeToOrder`.
 */
export const isAvailable = (a: Pick<VariantAvailability, 'stock_status' | 'us_supported'>, madeToOrder = false) =>
  (a.stock_status === 'in-stock' || (madeToOrder && a.stock_status === 'non-stockable')) && a.us_supported;

/** US support from a product record: listed as supported (or no allow-list) and not excluded. */
export function supportsUS(product: { supportedCountries?: unknown; notSupportedCountries?: unknown }): boolean {
  const yes = Array.isArray(product.supportedCountries) ? (product.supportedCountries as string[]) : [];
  const no = Array.isArray(product.notSupportedCountries) ? (product.notSupportedCountries as string[]) : [];
  return !no.includes('US') && (yes.length === 0 || yes.includes('US'));
}

const headers = (key: string, body = false) => ({ 'X-API-KEY': key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) });

/** One stock-region call for all products plus one product call each. Failures become 'unknown'. */
export async function checkAvailability(fetchFn: typeof fetch, key: string, productUids: string[]): Promise<VariantAvailability[]> {
  const stock = new Map<string, string>();
  let stockError: string | null = null;
  try {
    const r = await fetchFn(`${GELATO_PRODUCT_API}/stock/region-availability`, {
      method: 'POST', headers: headers(key, true), body: JSON.stringify({ products: productUids }), signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`stock_http_${r.status}`);
    const data = await r.json() as { productsAvailability?: { productUid: string; availability?: { stockRegionUid: string; status: string }[] }[] };
    for (const p of data.productsAvailability ?? []) {
      const region = p.availability?.find((a) => a.stockRegionUid === US_STOCK_REGION);
      if (region) stock.set(p.productUid, String(region.status));
    }
  } catch (e) {
    stockError = (e as Error).message.slice(0, 80);
  }
  return Promise.all(productUids.map(async (uid) => {
    let us = false;
    let error = stockError;
    try {
      const r = await fetchFn(`${GELATO_PRODUCT_API}/products/${encodeURIComponent(uid)}`, { headers: headers(key), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`product_http_${r.status}`);
      us = supportsUS(await r.json());
    } catch (e) {
      error = error ?? (e as Error).message.slice(0, 80);
    }
    return { product_uid: uid, stock_status: stock.get(uid) ?? 'unknown', us_supported: us, error };
  }));
}

export interface DraftItem { itemReferenceId: string; productUid: string; quantity: number; fileUrl: string }
export interface Recipient {
  firstName: string; lastName: string; addressLine1: string; addressLine2?: string;
  city: string; state: string; postCode: string; country: 'US'; email: string; phone?: string;
}

/** Order payload, always orderType "draft": Gelato produces nothing until it's converted by hand. */
export function draftPayload(orderReferenceId: string, customerReferenceId: string, items: DraftItem[], recipient: Recipient) {
  return {
    orderType: 'draft', orderReferenceId, customerReferenceId, currency: 'USD',
    items: items.map((i) => ({ itemReferenceId: i.itemReferenceId, productUid: i.productUid, quantity: i.quantity, files: [{ type: 'default', url: i.fileUrl }] })),
    shippingAddress: {
      firstName: recipient.firstName, lastName: recipient.lastName, addressLine1: recipient.addressLine1,
      addressLine2: recipient.addressLine2 || undefined, city: recipient.city, state: recipient.state,
      postCode: recipient.postCode, country: recipient.country, email: recipient.email, phone: recipient.phone || undefined,
    },
  };
}

export type DraftResult = { ok: true; id: string } | { ok: false; uncertain: boolean; code: string };

/** Creates the draft. A timeout or unreadable reply is "uncertain": check Gelato before any retry. */
export async function createDraft(fetchFn: typeof fetch, key: string, payload: ReturnType<typeof draftPayload>): Promise<DraftResult> {
  if (payload.orderType !== 'draft') return { ok: false, uncertain: false, code: 'not_a_draft' };
  let r: Response;
  try {
    r = await fetchFn(GELATO_ORDER_API, { method: 'POST', headers: headers(key, true), body: JSON.stringify(payload), signal: AbortSignal.timeout(20000) });
  } catch {
    return { ok: false, uncertain: true, code: 'network_uncertain' };
  }
  if (!r.ok) return { ok: false, uncertain: r.status >= 500, code: `http_${r.status}` };
  const data = await r.json().catch(() => null) as { id?: string } | null;
  return data?.id ? { ok: true, id: String(data.id) } : { ok: false, uncertain: true, code: 'missing_order_id' };
}

/** Validates an owner-entered US address for a sample. */
export function parseRecipient(raw: unknown): Recipient | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const t = (k: string, max: number, required = true) => {
    const v = typeof r[k] === 'string' ? (r[k] as string).trim() : '';
    if ((required && !v) || v.length > max) throw new Error(k);
    return v;
  };
  try {
    const out: Recipient = {
      firstName: t('firstName', 60), lastName: t('lastName', 60), addressLine1: t('addressLine1', 120),
      addressLine2: t('addressLine2', 120, false), city: t('city', 60), state: t('state', 2).toUpperCase(),
      postCode: t('postCode', 10), country: 'US', email: t('email', 160), phone: t('phone', 30, false),
    };
    if (!/^[A-Z]{2}$/.test(out.state) || !/^\d{5}(-\d{4})?$/.test(out.postCode) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) return null;
    return out;
  } catch {
    return null;
  }
}
