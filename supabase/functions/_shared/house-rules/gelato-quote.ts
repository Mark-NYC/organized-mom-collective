/**
 * Read-only Gelato shipping quotes for the house-rules canvases. `orders:quote` prices a hypothetical
 * shipment and creates no order. Used to check what a RESIDENTIAL US delivery costs (the shared
 * shop-gelato-catalog quote uses a fixed address that Gelato priced as commercial for 12 × 36).
 * Runtime-neutral; the API key is passed in and never returned.
 */
export const GELATO_QUOTE_API = 'https://order.gelatoapis.com/v4/orders:quote';

export interface QuoteAddress { label: string; addressLine1: string; city: string; state: string; postCode: string }
/**
 * Sample destinations across US regions, ordinary residential street addresses (no named person).
 * Quotes vary by distance from Gelato's US print partners, so several are checked.
 */
export const SAMPLE_RESIDENTIAL_ADDRESSES: QuoteAddress[] = [
  { label: 'Northeast (Westchester, NY)', addressLine1: '25 Maple Avenue', city: 'Scarsdale', state: 'NY', postCode: '10583' },
  { label: 'Southeast (suburban Atlanta, GA)', addressLine1: '410 Oak Street', city: 'Marietta', state: 'GA', postCode: '30060' },
  { label: 'Midwest (suburban Chicago, IL)', addressLine1: '1200 Elm Street', city: 'Naperville', state: 'IL', postCode: '60540' },
  { label: 'Texas (suburban Dallas, TX)', addressLine1: '3500 Willow Bend Drive', city: 'Plano', state: 'TX', postCode: '75093' },
  { label: 'West (suburban Phoenix, AZ)', addressLine1: '2100 East Pine Street', city: 'Gilbert', state: 'AZ', postCode: '85234' },
  { label: 'West Coast (Sacramento area, CA)', addressLine1: '800 Cedar Lane', city: 'Roseville', state: 'CA', postCode: '95678' },
];

export interface QuoteResult {
  address: string; product_uid: string; ok: boolean; error: string | null;
  product_price: number | null; fulfillment_country: string | null;
  methods: { name: string; uid: string; price: number; min_days: number | null; max_days: number | null }[];
}

export function parseAddresses(raw: unknown): QuoteAddress[] | null {
  if (raw === undefined) return SAMPLE_RESIDENTIAL_ADDRESSES;
  if (!Array.isArray(raw) || !raw.length || raw.length > 10) return null;
  const out: QuoteAddress[] = [];
  for (const a of raw) {
    if (!a || typeof a !== 'object') return null;
    const r = a as Record<string, unknown>;
    const s = (k: string, max: number) => (typeof r[k] === 'string' && (r[k] as string).trim().length > 0 && (r[k] as string).length <= max ? (r[k] as string).trim() : null);
    const x = { label: s('label', 60) ?? 'Address', addressLine1: s('addressLine1', 120), city: s('city', 60), state: s('state', 2)?.toUpperCase(), postCode: s('postCode', 10) };
    if (!x.addressLine1 || !x.city || !x.state || !/^[A-Z]{2}$/.test(x.state) || !x.postCode || !/^\d{5}$/.test(x.postCode)) return null;
    out.push(x as QuoteAddress);
  }
  return out;
}

export async function quoteShipping(fetchFn: typeof fetch, key: string, productUid: string, a: QuoteAddress, newId: () => string): Promise<QuoteResult> {
  const base = { address: a.label, product_uid: productUid, product_price: null, fulfillment_country: null, methods: [] };
  try {
    const r = await fetchFn(GELATO_QUOTE_API, {
      method: 'POST',
      headers: { 'X-API-KEY': key, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderReferenceId: `omc-quote-${newId()}`, customerReferenceId: 'omc-quote', currency: 'USD',
        recipient: { country: 'US', firstName: 'Quote', lastName: 'Only', addressLine1: a.addressLine1, city: a.city, state: a.state, postCode: a.postCode, email: 'quote@example.com' },
        products: [{ itemReferenceId: 'quote-1', productUid, quantity: 1, files: [] }],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return { ...base, ok: false, error: `http_${r.status}` };
    const data = await r.json() as { quotes?: { fulfillmentCountry?: string; products?: { price?: number }[]; shipmentMethods?: { name: string; shipmentMethodUid: string; price: number; minDeliveryDays?: number; maxDeliveryDays?: number }[] }[] };
    const q = data.quotes?.[0];
    if (!q) return { ...base, ok: false, error: 'no_quote' };
    return {
      ...base, ok: true, error: null, product_price: q.products?.[0]?.price ?? null, fulfillment_country: q.fulfillmentCountry ?? null,
      methods: (q.shipmentMethods ?? []).map((m) => ({ name: m.name, uid: m.shipmentMethodUid, price: m.price, min_days: m.minDeliveryDays ?? null, max_days: m.maxDeliveryDays ?? null }))
        .sort((x, y) => x.price - y.price),
    };
  } catch (e) {
    return { ...base, ok: false, error: (e as Error).message.slice(0, 80) };
  }
}

/**
 * Read-only: one Gelato order (or draft) by id, reduced to what the owner needs to check a print file:
 * status, and per item the product, Gelato's file processing and preview images. No address or
 * customer fields are returned.
 */
export async function getGelatoOrder(fetchFn: typeof fetch, key: string, id: string): Promise<Record<string, unknown> | { error: string }> {
  try {
    const r = await fetchFn(`https://order.gelatoapis.com/v4/orders/${encodeURIComponent(id)}`, {
      headers: { 'X-API-KEY': key, Accept: 'application/json' }, signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return { error: `http_${r.status}` };
    const o = await r.json() as Record<string, unknown> & { items?: Record<string, unknown>[] };
    const pick = (x: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in x).map((k) => [k, x[k]]));
    return {
      ...pick(o, ['id', 'orderType', 'orderReferenceId', 'fulfillmentStatus', 'financialStatus', 'currency', 'createdAt', 'updatedAt']),
      items: (o.items ?? []).map((i) => pick(i, ['id', 'itemReferenceId', 'productUid', 'quantity', 'fulfillmentStatus', 'files', 'processedFileUrl', 'previews', 'options', 'pageCount'])),
    };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 80) };
  }
}
