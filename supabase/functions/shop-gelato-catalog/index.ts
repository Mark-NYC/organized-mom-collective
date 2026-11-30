/**
 * Read-only Gelato Product Catalog lookup. Dashboard-deployable: no imports.
 *
 * Never creates, updates or submits anything at Gelato except `orders:quote`, which
 * returns prices for a hypothetical shipment and does not create an order.
 * The GELATO_API_KEY never leaves this function.
 *
 * Auth (either):
 *   - a Supabase session for a shop administrator (Authorization: Bearer <access token>), or
 *   - x-lookup-token: a random token whose SHA-256 is in shop_gelato_lookup_tokens and has
 *     not expired (minted by the owner in the SQL editor; see supabase/GELATO.md).
 */
const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || serviceKey;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9_.-]{1,250}$/i;
const COUNTRY = /^[A-Z]{2}$/;

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
const dbHeaders: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
if (serviceKey.startsWith('eyJ')) dbHeaders.Authorization = 'Bearer ' + serviceKey;
async function rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(supabaseUrl + '/rest/v1/rpc/' + name, { method: 'POST', headers: dbHeaders, body: JSON.stringify(body) });
  if (!response.ok) throw new Error('database_rpc_' + name + '_' + response.status);
  return await response.json() as T;
}
async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function authorized(req: Request): Promise<boolean> {
  if (!supabaseUrl || !serviceKey) return false;
  const token = req.headers.get('x-lookup-token') || '';
  if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    return await rpc<boolean>('shop_gelato_lookup_token_valid', { p_hash: await sha256(token) });
  }
  const bearer = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return false;
  const r = await fetch(supabaseUrl + '/auth/v1/user', { headers: { apikey: anonKey, Authorization: 'Bearer ' + bearer } });
  if (!r.ok) return false;
  const user = await r.json();
  return !!user.id && UUID.test(user.id) && await rpc<boolean>('shop_is_admin_user', { p_user: user.id });
}

const PRODUCT = 'https://product.gelatoapis.com/v3';
type Lookup = { url: string; method: 'GET' | 'POST'; body?: unknown };

/** Maps an allow-listed action to one Gelato request. Anything else is rejected. */
function lookup(body: Record<string, unknown>): Lookup | null {
  const s = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
  const country = (s('country') || 'US').toUpperCase();
  if (!COUNTRY.test(country)) return null;
  switch (body.action) {
    case 'catalogs':
      return { method: 'GET', url: PRODUCT + '/catalogs' };
    case 'catalog':
      return SLUG.test(s('catalogUid')) ? { method: 'GET', url: PRODUCT + '/catalogs/' + s('catalogUid') } : null;
    case 'search': {
      if (!SLUG.test(s('catalogUid'))) return null;
      const filters = body.attributeFilters ?? {};
      if (typeof filters !== 'object' || Array.isArray(filters)) return null;
      const limit = Math.min(Math.max(Number(body.limit) || 100, 1), 100);
      const offset = Math.max(Number(body.offset) || 0, 0);
      return { method: 'POST', url: PRODUCT + '/catalogs/' + s('catalogUid') + '/products:search', body: { attributeFilters: filters, limit, offset } };
    }
    case 'product':
      return SLUG.test(s('productUid')) ? { method: 'GET', url: PRODUCT + '/products/' + s('productUid') } : null;
    case 'prices':
      return SLUG.test(s('productUid'))
        ? { method: 'GET', url: PRODUCT + '/products/' + s('productUid') + '/prices?country=' + country + '&currency=USD' }
        : null;
    case 'availability': {
      const uids = body.productUids;
      if (!Array.isArray(uids) || !uids.length || uids.length > 20 || !uids.every((u) => typeof u === 'string' && SLUG.test(u))) return null;
      return { method: 'POST', url: PRODUCT + '/stock/region-availability', body: { products: uids } };
    }
    case 'shipment-methods':
      return { method: 'GET', url: 'https://shipment.gelatoapis.com/v1/shipment-methods?country=' + country };
    case 'quote': {
      // Price quote for a hypothetical shipment to a generic business address. Creates no order.
      if (!SLUG.test(s('productUid'))) return null;
      const fileUrl = s('fileUrl');
      if (fileUrl && !/^https:\/\/[^\s]+$/.test(fileUrl)) return null;
      return {
        method: 'POST', url: 'https://order.gelatoapis.com/v4/orders:quote',
        body: {
          orderReferenceId: 'omc-quote-' + crypto.randomUUID(), customerReferenceId: 'omc-quote', currency: 'USD',
          recipient: { country, firstName: 'Quote', lastName: 'Only', addressLine1: '1 Main Street', city: 'Springfield',
            postCode: '62701', state: 'IL', email: 'quote@example.com' },
          products: [{ itemReferenceId: 'quote-1', productUid: s('productUid'), quantity: 1,
            files: fileUrl ? [{ type: 'default', url: fileUrl }] : [] }],
        },
      };
    }
    default:
      return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  try {
    if (!await authorized(req)) return json({ error: 'unauthorized_or_forbidden' }, 403);
    const key = Deno.env.get('GELATO_API_KEY');
    if (!key) return json({ error: 'gelato_not_configured' }, 503);
    const body = await req.json().catch(() => null);
    const request = body && typeof body === 'object' ? lookup(body as Record<string, unknown>) : null;
    if (!request) return json({ error: 'invalid_lookup' }, 400);
    const response = await fetch(request.url, {
      method: request.method,
      headers: { 'X-API-KEY': key, Accept: 'application/json', ...(request.body ? { 'Content-Type': 'application/json' } : {}) },
      body: request.body ? JSON.stringify(request.body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const text = await response.text();
    let data: unknown = text;
    try { data = JSON.parse(text); } catch { /* keep text */ }
    return json({ upstream_status: response.status, data }, response.ok ? 200 : 502);
  } catch (e) {
    console.error('gelato catalog lookup failed', (e as Error).message);
    return json({ error: 'server_error' }, 500);
  }
});
