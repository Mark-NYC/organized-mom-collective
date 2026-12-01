/**
 * POST /functions/v1/shop-poster-admin (owner only; Verify JWT off, checks the caller itself)
 *
 *   { action: "overview" }                              variants + availability, samples, poster orders
 *   { action: "refresh-availability" }                  re-check all six variants with Gelato (also the
 *                                                       scheduled job, via a 15-minute lookup token)
 *   { action: "render-proof", personalization }         store a print PDF, return a 10-minute proof link
 *   { action: "sample-draft", personalization, recipient }
 *                                                       store the PDF and create a Gelato DRAFT to the owner
 *   { action: "order-draft", order_id }                 paid poster order → artwork → Gelato DRAFT
 *   { action: "self-test" }                             health check (owner or scheduled token): renders a fixed
 *                                                       sample in every style and size with the live fonts, proves
 *                                                       private storage round-trips, deletes the file. No Gelato.
 *
 * Everything sent to Gelato is orderType "draft": nothing is produced or charged until the owner
 * converts it in the Gelato dashboard. Artwork lives in the private gelato-print-files bucket; a
 * signed link is made server-side for Gelato only. The owner gets short proof links for her own
 * proofs and samples, never for customer orders. Logic is runtime-neutral and tested with fakes.
 */
import type { Db } from '../db.ts';
import { DEFAULT_VALUES, DESIGN_VERSION, FONTS, normalizePersonalization, PAIRINGS, SIZES, VARIANTS, type FontKey, type Personalization, type SizeKey } from './design.ts';
import {
  checkAvailability, createDraft, draftPayload, isAvailable, parseRecipient,
  type DraftResult, type Recipient, type VariantAvailability,
} from './gelato.ts';
import { loadFonts, renderPosterPdf, type Fontkit, type PdfLib } from './pdf.ts';

export const ARTWORK_BUCKET = 'gelato-print-files';
export const artworkPath = (id: string) => `personalized/family-values/${id}.pdf`;
/** Gelato fetches the file from this link; drafts may sit a while before the owner converts them. */
export const DRAFT_FILE_URL_SECONDS = 7 * 24 * 3600;
export const PROOF_URL_SECONDS = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turns Storage's sign response (`/object/sign/<bucket>/<path>?token=…`, relative to /storage/v1)
 * into an absolute link, and refuses anything that isn't a signed link into `bucket` on this project.
 */
export function signedStorageUrl(supabaseUrl: string, relative: string, bucket: string): string {
  const base = supabaseUrl.replace(/\/$/, '');
  const path = relative.startsWith('/storage/v1/') ? relative : `/storage/v1${relative.startsWith('/') ? '' : '/'}${relative}`;
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin || !url.pathname.startsWith(`/storage/v1/object/sign/${bucket}/`) || !url.searchParams.get('token')) {
    throw new Error('storage_sign_unexpected');
  }
  return url.toString();
}

export type Caller = { kind: 'admin'; userId: string } | { kind: 'token' };
export interface VariantRow { id: string; product_id: string; variant_key: string; gelato_product_uid: string; enabled: boolean; price_cents: number }

export interface PosterAdminDeps {
  authorize(req: Request): Promise<Caller | null>;
  /** Browser origins allowed to call (the website); the owner pages call cross-origin with a bearer token. */
  allowedOrigins?: string[];
  db: Db;
  /** Service-role row writes (PostgREST). */
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  storage: {
    upload(path: string, bytes: Uint8Array): Promise<void>;
    sign(path: string, seconds: number): Promise<string>;
    remove(path: string): Promise<void>;
    /** Status and size of a GET, with no credentials (proves privacy and signed-link access). */
    probe(url: string): Promise<{ status: number; bytes: number }>;
    publicUrl(path: string): string;
  };
  gelato: { check(uids: string[]): Promise<VariantAvailability[]>; draft(payload: ReturnType<typeof draftPayload>): Promise<DraftResult> };
  pdfLib: PdfLib;
  fontkit: Fontkit;
  fontBytes(key: FontKey): Promise<Uint8Array>;
  newId(): string;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** The live Gelato functions (shared with the checkout). */
export const liveGelato = (fetchFn: typeof fetch, key: string) => ({
  check: (uids: string[]) => checkAvailability(fetchFn, key, uids),
  draft: (payload: ReturnType<typeof draftPayload>) => createDraft(fetchFn, key, payload),
});

export function createPosterAdminHandler(deps: PosterAdminDeps) {
  async function variantRows(): Promise<VariantRow[]> {
    return deps.db.select<VariantRow>('shop_product_variants',
      'select=id,product_id,variant_key,gelato_product_uid,enabled,price_cents,shop_products!inner(slug)&shop_products.slug=eq.family-values-poster&order=sort');
  }

  async function refresh() {
    const results = await deps.gelato.check(VARIANTS.map((v) => v.productUid));
    await deps.db.rpc('shop_record_variant_availability', { p: results });
    return results.map((r) => ({ ...r, variant_key: VARIANTS.find((v) => v.productUid === r.product_uid)?.key, available: isAvailable(r) }));
  }

  /** Renders, stores privately, records. Returns the artwork row id and path. */
  async function renderAndStore(p: Personalization, variant: VariantRow, purpose: 'order' | 'sample' | 'proof', orderItemId: string | null) {
    const pairing = PAIRINGS.find((x) => x.id === p.pairing)!;
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, [pairing.script, pairing.secondary]);
    const rendered = await renderPosterPdf(deps.pdfLib, fonts, p);
    const id = deps.newId();
    if (!UUID.test(id)) throw new Error('bad_artwork_id');
    const path = artworkPath(id);
    await deps.storage.upload(path, rendered.bytes);
    await deps.insert('shop_personalized_artwork', {
      id, product_id: variant.product_id, variant_id: variant.id, order_item_id: orderItemId, purpose,
      personalization: p, design_version: DESIGN_VERSION, storage_object_path: path,
      sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm,
    });
    return { id, path, sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm, trim_mm: rendered.trimMm, bleed_mm: rendered.bleedMm };
  }

  const variantFor = (rows: VariantRow[], p: Personalization) => {
    const code = VARIANTS.find((v) => v.size === p.size && v.hanger === p.hanger)!;
    const row = rows.find((r) => r.variant_key === code.key);
    // The database mapping must agree with the verified UIDs in code.
    return row && row.gelato_product_uid === code.productUid ? row : null;
  };

  async function sampleDraft(body: Record<string, unknown>, caller: Caller) {
    const parsed = normalizePersonalization(body.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
    const recipient = parseRecipient(body.recipient);
    if (!recipient) return json({ error: 'invalid_recipient' }, 422);
    const variant = variantFor(await variantRows(), parsed.value);
    if (!variant) return json({ error: 'unmapped_variant' }, 422);

    const [check] = await deps.gelato.check([variant.gelato_product_uid]);
    await deps.db.rpc('shop_record_variant_availability', { p: [check] });
    if (!isAvailable(check)) return json({ error: 'sold_out', variant_key: variant.variant_key, stock_status: check.stock_status }, 409);

    const art = await renderAndStore(parsed.value, variant, 'sample', null);
    const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
    const sampleId = deps.newId();
    await deps.insert('shop_poster_samples', { id: sampleId, artwork_id: art.id, variant_id: variant.id, created_by: caller.kind === 'admin' ? caller.userId : null });
    const result = await deps.gelato.draft(draftPayload(`omc-sample-${sampleId}`, 'omc-owner-sample',
      [{ itemReferenceId: art.id, productUid: variant.gelato_product_uid, quantity: 1, fileUrl }], recipient));
    await deps.update('shop_poster_samples', `id=eq.${sampleId}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: new Date().toISOString() }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: new Date().toISOString() });
    if (!result.ok) return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, sample_id: sampleId, artwork_id: art.id }, 502);
    return json({
      ok: true, sample_id: sampleId, gelato_order_id: result.id, order_type: 'draft', variant_key: variant.variant_key,
      artwork: { id: art.id, sha256: art.sha256, byte_size: art.byte_size, page_mm: art.page_mm, trim_mm: art.trim_mm, bleed_mm: art.bleed_mm },
      proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS),
    });
  }

  interface OrderItem { id: string; product_slug: string; quantity: number; variant_id: string | null; personalization: unknown }
  interface Order {
    id: string; payment_status: string; digital: boolean; fulfillment_status: string; email: string | null;
    shipping_name: string | null; customer_name: string | null; phone: string | null;
    shipping_address: { line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; postal_code?: string | null; country?: string | null } | null;
    shop_order_items: OrderItem[];
  }

  async function orderDraft(body: Record<string, unknown>) {
    const id = body.order_id;
    if (typeof id !== 'string' || !UUID.test(id)) return json({ error: 'invalid_order_id' }, 400);
    const [order] = await deps.db.select<Order>('shop_orders', `id=eq.${id}&select=*,shop_order_items(*)`);
    if (!order) return json({ error: 'not_found' }, 404);
    if (order.payment_status !== 'paid' || order.digital || order.fulfillment_status !== 'unfulfilled') return json({ error: 'order_not_eligible' }, 409);
    const items = order.shop_order_items;
    if (!items.length || items.some((i) => i.product_slug !== 'family-values-poster' || !i.variant_id || !i.personalization)) {
      return json({ error: 'not_a_poster_order' }, 422);
    }
    const a = order.shipping_address;
    const parts = (order.shipping_name || order.customer_name || '').trim().split(/\s+/);
    const recipient = parseRecipient({
      firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || parts[0] || '', addressLine1: a?.line1 ?? '', addressLine2: a?.line2 ?? '',
      city: a?.city ?? '', state: a?.state ?? '', postCode: a?.postal_code ?? '', email: order.email ?? '', phone: order.phone ?? '',
    });
    if (!recipient || (a?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);

    // Render and sign everything before claiming, so a failure leaves the order untouched.
    const rows = await variantRows();
    const prepared: { item: OrderItem; variant: VariantRow; artId: string; fileUrl: string }[] = [];
    for (const item of items) {
      const parsed = normalizePersonalization(item.personalization);
      if (!parsed.ok) return json({ error: 'invalid_personalization', item: item.id }, 422);
      const variant = rows.find((r) => r.id === item.variant_id);
      if (!variant || variantFor(rows, parsed.value)?.id !== variant.id) return json({ error: 'unmapped_variant', item: item.id }, 422);
      const art = await renderAndStore(parsed.value, variant, 'order', item.id);
      prepared.push({ item, variant, artId: art.id, fileUrl: await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS) });
    }
    const availability = await deps.gelato.check([...new Set(prepared.map((x) => x.variant.gelato_product_uid))]).catch(() => []);

    const claimed = await deps.db.rpc<boolean>('shop_gelato_claim', { p_order: order.id });
    if (!claimed) return json({ error: 'already_claimed_or_not_paid' }, 409);
    for (const x of prepared) await deps.update('shop_order_items', `id=eq.${x.item.id}`, { artwork_id: x.artId });
    const result = await deps.gelato.draft(draftPayload(order.id, order.id,
      prepared.map((x) => ({ itemReferenceId: x.item.id, productUid: x.variant.gelato_product_uid, quantity: x.item.quantity, fileUrl: x.fileUrl })), recipient));
    if (!result.ok) {
      await deps.db.rpc('shop_gelato_record', { p_order: order.id, p_status: 'needs_review', p_error: result.code });
      return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, detail: 'Check Gelato before any retry' }, 502);
    }
    await deps.db.rpc('shop_gelato_record', { p_order: order.id, p_status: 'draft', p_gelato_id: result.id });
    return json({
      ok: true, status: 'draft', gelato_order_id: result.id,
      availability_warning: availability.some((r) => !isAvailable(r)) ? 'A variant is not in stock in the US right now; check the draft in Gelato.' : null,
    });
  }

  /** Production health check with a fixed sample design (never customer data). Creates no rows. */
  async function selfTest() {
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, Object.keys(FONTS) as FontKey[]);
    const renders = [];
    let sample: Uint8Array | null = null;
    for (const pairing of PAIRINGS) {
      for (const size of Object.keys(SIZES) as SizeKey[]) {
        const r = await renderPosterPdf(deps.pdfLib, fonts, {
          family: 'Anderson', values: DEFAULT_VALUES.map((v) => v[0]), descriptions: DEFAULT_VALUES.map((v) => v[1]),
          established: '', pairing: pairing.id, size, hanger: 'natural-wood',
        });
        sample ??= r.bytes;
        renders.push({ pairing: pairing.id, size, page_mm: r.pageMm, bleed_mm: r.bleedMm, bytes: r.bytes.length, sha256: r.sha256 });
      }
    }
    const path = `selftest/family-values/${deps.newId()}.pdf`;
    await deps.storage.upload(path, sample!);
    let storage;
    try {
      const signed = await deps.storage.probe(await deps.storage.sign(path, 60));
      const anonymous = await deps.storage.probe(deps.storage.publicUrl(path));
      storage = { uploaded: true, signed_link_status: signed.status, signed_link_bytes_match: signed.bytes === sample!.length, unsigned_public_status: anonymous.status };
    } finally {
      await deps.storage.remove(path);
    }
    const ok = storage.signed_link_status === 200 && storage.signed_link_bytes_match && storage.unsigned_public_status >= 400;
    return json({ ok, design_version: DESIGN_VERSION, fonts_verified: Object.keys(fonts).length, renders, storage });
  }

  async function overview() {
    const variants = await deps.db.select<Record<string, unknown>>('shop_product_variants',
      'select=variant_key,size,hanger_color,price_cents,enabled,gelato_product_uid,gelato_stock_status,gelato_us_supported,availability_checked_at,availability_error,shop_products!inner(slug,active,stock)&shop_products.slug=eq.family-values-poster&order=sort');
    const samples = await deps.db.select<Record<string, unknown>>('shop_poster_samples',
      'select=id,status,gelato_order_id,error_code,created_at,shop_product_variants(variant_key)&order=created_at.desc&limit=20');
    const orders = await deps.db.select<Record<string, unknown>>('shop_order_items',
      'select=order_id,product_name,artwork_id,shop_orders!inner(order_number,payment_status,fulfillment_status,paid_at)&product_slug=eq.family-values-poster&shop_orders.payment_status=eq.paid&order=order_id&limit=50');
    const claims = orders.length
      ? await deps.db.select<Record<string, unknown>>('shop_gelato_orders', `select=order_id,status,gelato_order_id,error_code&order_id=in.(${[...new Set(orders.map((o) => o.order_id))].join(',')})`)
      : [];
    return json({ variants, samples, orders, claims });
  }

  // CORS: the owner pages (/admin/...) run on the website and call this function cross-origin with an
  // Authorization header, so the browser sends a preflight first. Without an answer, every click fails.
  const cors = (req: Request): Record<string, string> => {
    const origin = req.headers.get('origin')?.replace(/\/$/, '');
    return origin && (deps.allowedOrigins ?? []).includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Max-Age': '600', Vary: 'Origin' }
      : {};
  };
  const handle = async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    try {
      const caller = await deps.authorize(req);
      if (!caller) return json({ error: 'unauthorized_or_forbidden' }, 403);
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const action = body?.action;
      if (action === 'refresh-availability') return json({ ok: true, variants: await refresh() });
      if (action === 'self-test') return await selfTest();
      // Everything else is the signed-in owner only, never the scheduled job's token.
      if (caller.kind !== 'admin') return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (action === 'overview') return await overview();
      if (action === 'sample-draft') return await sampleDraft(body!, caller);
      if (action === 'order-draft') return await orderDraft(body!);
      if (action === 'render-proof') {
        const parsed = normalizePersonalization(body!.personalization);
        if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
        const variant = variantFor(await variantRows(), parsed.value);
        if (!variant) return json({ error: 'unmapped_variant' }, 422);
        const art = await renderAndStore(parsed.value, variant, 'proof', null);
        return json({ ok: true, artwork: { id: art.id, sha256: art.sha256, byte_size: art.byte_size, page_mm: art.page_mm, trim_mm: art.trim_mm, bleed_mm: art.bleed_mm }, proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS) });
      }
      return json({ error: 'invalid_action' }, 400);
    } catch (e) {
      console.error('shop-poster-admin failed', (e as Error).message);
      return json({ error: 'server_error' }, 500);
    }
  };
  return async (req: Request): Promise<Response> => {
    const headers = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: headers['Access-Control-Allow-Origin'] ? 204 : 403, headers });
    const res = await handle(req);
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  };
}

export type { Recipient };
