/**
 * POST /functions/v1/shop-house-rules-admin (owner only; Verify JWT off, checks the caller itself)
 *
 *   { action: "overview" }                              variants + availability, samples, orders
 *   { action: "refresh-availability" }                  re-check all eight variants with Gelato (also the
 *                                                       scheduled job, via a 15-minute lookup token)
 *   { action: "render-proof", personalization }         store a print PDF, return a 10-minute proof link
 *   { action: "sample-draft", personalization, recipient, etsy_order? }
 *                                                       store the PDF and create a Gelato DRAFT to the owner,
 *                                                       or to an Etsy buyer (manual entry; one draft per Etsy order)
 *   { action: "order-draft", order_id }                 paid house-rules order → artwork → Gelato DRAFT
 *   { action: "self-test" }                             renders every design on every variant with the live
 *                                                       fonts, proves private storage round-trips. No Gelato.
 *   { action: "preview-drafts" }                         one unpaid Gelato DRAFT per canvas variant with a fixed
 *                                                       sample design, to a "DO NOT SHIP" placeholder address,
 *                                                       for checking Gelato's own file previews; once per variant
 *   { action: "gelato-order", gelato_order_id }          read-only status, file processing and previews of a
 *                                                       draft this tool created (no address fields)
 *   { action: "quote-shipping", variant_keys?, addresses? }
 *                                                       read-only Gelato quotes (no order) to sample US
 *                                                       residential addresses; canvas variants by default
 *
 * Etsy orders (owner review queue; etsy.ts maps Etsy's answers to this builder's configuration):
 *   { action: "etsy-import" }                           read paid, unshipped Etsy receipts (read-only Etsy API)
 *                                                       and queue each house-rules transaction once: ready, or
 *                                                       needs_review with the reasons. Never contacts Gelato.
 *   { action: "etsy-orders" }                           the queue, newest first
 *   { action: "etsy-proof", transaction_id }             store the print PDF, return a 10-minute link
 *   { action: "etsy-update", transaction_id, personalization, recipient? }
 *                                                       the owner's correction of a held order (re-validated)
 *   { action: "etsy-approve", transaction_id }          the owner's approval: one Gelato DRAFT per transaction,
 *                                                       ever (atomic claim + unique reference tx-<id>)
 *   { action: "etsy-cancel", transaction_id }           set an unapproved order aside
 *   { action: "etsy-auth" }                             the stored Etsy connection: refreshes if due, granted scopes
 *   { action: "etsy-listing-register", listing_id }     register the owner's hand-made listing for this product and
 *                                                       check it (read-only) against the central mapping
 *   { action: "etsy-listings" }                         registered listings with their last check
 *   { action: "etsy-render-check", offset?, limit? }    synthetic Etsy orders (14 colors × 3 styles, 4 variants,
 *                                                       blank fields) parsed and rendered with the live fonts:
 *                                                       PDF hashes, Etsy path vs builder path. Writes nothing.
 *
 * The same pipeline as the Family Values Poster (shop-poster-admin), reusing its storage signing,
 * Gelato calls, draft payload, recipient parsing, claim (shop_gelato_claim: one Gelato order per
 * shop order, ever) and samples table. Everything sent to Gelato is orderType "draft": nothing is
 * produced or charged until the owner converts it in the Gelato dashboard.
 */
import type { Db } from '../db.ts';
import { checkAvailability, createDraft, draftPayload, isAvailable, parseRecipient, type DraftResult, type VariantAvailability } from '../family-values/gelato.ts';
import type { Fontkit } from '../family-values/pdf.ts';
import {
  DEFAULT_DESIGN, DESIGN_VERSION, fitDesign, FONTS, issueMessage, normalizePersonalization, PRODUCT_SLUG, TEMPLATES, VARIANTS, variantFor,
  type FontKey, type Personalization,
} from './design.ts';
import { fontkitMeasurer, fontsFor, loadFonts, PrintCheckError, renderSignPdf, type PdfLib } from './pdf.ts';
import { etsySelfTestCases } from './etsy-selftest.ts';
import { checkEtsyListing, etsyRecipient, isHouseRulesTransaction, parseEtsyTransaction, type EtsyListingProduct, type EtsyListingQuestion, type EtsyReceipt } from './etsy.ts';
import { parseAddresses, type QuoteAddress, type QuoteResult } from './gelato-quote.ts';

export const ARTWORK_BUCKET = 'gelato-print-files';
export const artworkPath = (id: string) => `personalized/house-rules/${id}.pdf`;
export const DRAFT_FILE_URL_SECONDS = 7 * 24 * 3600;
export const PROOF_URL_SECONDS = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Caller = { kind: 'admin'; userId: string } | { kind: 'token' };
export interface VariantRow { id: string; product_id: string; variant_key: string; gelato_product_uid: string; enabled: boolean; price_cents: number }

export interface HouseRulesAdminDeps {
  authorize(req: Request): Promise<Caller | null>;
  /** Browser origins allowed to call (the website); the owner pages call cross-origin with a bearer token. */
  allowedOrigins?: string[];
  db: Db;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  storage: {
    upload(path: string, bytes: Uint8Array): Promise<void>;
    sign(path: string, seconds: number): Promise<string>;
    remove(path: string): Promise<void>;
    probe(url: string): Promise<{ status: number; bytes: number }>;
    publicUrl(path: string): string;
  };
  gelato: {
    check(uids: string[]): Promise<VariantAvailability[]>;
    draft(payload: ReturnType<typeof draftPayload>): Promise<DraftResult>;
    /** Read-only price quote for one product to one address (creates no order). */
    quote(productUid: string, address: QuoteAddress): Promise<QuoteResult>;
    /** Read-only: an order or draft's status, file processing and previews (no address fields). */
    order(id: string): Promise<Record<string, unknown> | { error: string }>;
  };
  pdfLib: PdfLib;
  fontkit: Fontkit;
  fontBytes(key: FontKey): Promise<Uint8Array>;
  newId(): string;
  /** Read-only Etsy access (the shop's stored OAuth connection). Absent: Etsy import is unavailable. */
  etsy?: {
    receipts(): Promise<EtsyReceipt[]>;
    scopes?(): Promise<{ scopes: string[]; expires_at: string; refreshed: boolean }>;
    shopId?(): Promise<string>;
    get?<T>(path: string): Promise<T>;
  };
  /** Gelato needs a recipient email; Etsy doesn't share buyers' addresses, so the shop's support address stands in. */
  etsyContactEmail?: string;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const liveGelato = (fetchFn: typeof fetch, key: string) => ({
  check: (uids: string[]) => checkAvailability(fetchFn, key, uids),
  draft: (payload: ReturnType<typeof draftPayload>) => createDraft(fetchFn, key, payload),
});

export function createHouseRulesAdminHandler(deps: HouseRulesAdminDeps) {
  const variantRows = () => deps.db.select<VariantRow>('shop_product_variants',
    `select=id,product_id,variant_key,gelato_product_uid,enabled,price_cents,shop_products!inner(slug)&shop_products.slug=eq.${PRODUCT_SLUG}&order=sort`);

  async function refresh() {
    const results = await deps.gelato.check(VARIANTS.map((v) => v.productUid));
    await deps.db.rpc('shop_record_variant_availability', { p: results });
    return results.map((r) => ({ ...r, variant_key: VARIANTS.find((v) => v.productUid === r.product_uid)?.key, available: isAvailable(r, true) }));
  }

  /** The database mapping must agree with the verified UIDs in code. */
  const rowFor = (rows: VariantRow[], p: Personalization) => {
    const code = variantFor(p.material, p.size);
    const row = rows.find((r) => r.variant_key === code.key);
    return row && row.gelato_product_uid === code.productUid ? row : null;
  };

  async function render(p: Personalization) {
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, fontsFor(p));
    return renderSignPdf(deps.pdfLib, fonts, p);
  }

  async function renderAndStore(p: Personalization, variant: VariantRow, purpose: 'order' | 'sample' | 'proof', orderItemId: string | null) {
    const rendered = await render(p);
    const id = deps.newId();
    if (!UUID.test(id)) throw new Error('bad_artwork_id');
    const path = artworkPath(id);
    await deps.storage.upload(path, rendered.bytes);
    await deps.insert('shop_personalized_artwork', {
      id, product_id: variant.product_id, variant_id: variant.id, order_item_id: orderItemId, purpose,
      personalization: p, design_version: DESIGN_VERSION, storage_object_path: path,
      sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm,
    });
    return {
      id, path, sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm,
      front_mm: rendered.frontMm, extra_mm: rendered.extraMm, ink_clearance_mm: rendered.inkClearanceMm,
    };
  }

  async function sampleDraft(body: Record<string, unknown>, caller: Caller) {
    const parsed = normalizePersonalization(body.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
    const recipient = parseRecipient(body.recipient);
    if (!recipient) return json({ error: 'invalid_recipient' }, 422);
    // Manual Etsy orders (owner decision 2026-12-01): an Etsy order number, unique per channel.
    const etsy = body.etsy_order === undefined || body.etsy_order === '' ? null : String(body.etsy_order).trim();
    if (etsy !== null && !/^[A-Za-z0-9-]{1,40}$/.test(etsy)) return json({ error: 'invalid_etsy_order' }, 422);
    if (etsy !== null) {
      const existing = await deps.db.select<{ id: string }>('shop_poster_samples', `select=id&channel=eq.etsy&external_reference=eq.${etsy}`);
      if (existing.length) return json({ error: 'duplicate_etsy_order', detail: `Etsy order ${etsy} already has a Gelato draft. Check Gelato before anything else.` }, 409);
      if (/^\d+$/.test(etsy)) {
        const queued = await deps.db.select<{ transaction_id: string }>('shop_etsy_house_rules_orders', `select=transaction_id&receipt_id=eq.${etsy}&status=in.(approved,drafted)`);
        if (queued.length) return json({ error: 'duplicate_etsy_order', detail: `Etsy order ${etsy} was already approved from the Etsy order queue. Check Gelato before anything else.` }, 409);
      }
    }
    const variant = rowFor(await variantRows(), parsed.value);
    if (!variant) return json({ error: 'unmapped_variant' }, 422);

    const [check] = await deps.gelato.check([variant.gelato_product_uid]);
    await deps.db.rpc('shop_record_variant_availability', { p: [check] });
    if (!isAvailable(check, true)) return json({ error: 'sold_out', variant_key: variant.variant_key, stock_status: check.stock_status }, 409);

    const art = await renderAndStore(parsed.value, variant, 'sample', null);
    const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
    const sampleId = deps.newId();
    try {
      await deps.insert('shop_poster_samples', {
        id: sampleId, artwork_id: art.id, variant_id: variant.id, created_by: caller.kind === 'admin' ? caller.userId : null,
        ...(etsy !== null ? { channel: 'etsy', external_reference: etsy } : {}),
      });
    } catch (e) {
      // The unique index is the real guard: two clicks at once can't both get past it.
      if (etsy !== null && /_409$/.test((e as Error).message)) return json({ error: 'duplicate_etsy_order' }, 409);
      throw e;
    }
    const result = await deps.gelato.draft(draftPayload(etsy !== null ? `omc-etsy-${etsy}` : `omc-sample-${sampleId}`, etsy !== null ? 'omc-etsy' : 'omc-owner-sample',
      [{ itemReferenceId: art.id, productUid: variant.gelato_product_uid, quantity: 1, fileUrl }], recipient));
    await deps.update('shop_poster_samples', `id=eq.${sampleId}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: new Date().toISOString() }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: new Date().toISOString() });
    if (!result.ok) return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, sample_id: sampleId, artwork_id: art.id }, 502);
    return json({ ok: true, sample_id: sampleId, gelato_order_id: result.id, order_type: 'draft', variant_key: variant.variant_key, artwork: art, proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS) });
  }

  interface OrderItem { id: string; product_slug: string; quantity: number; variant_id: string | null; personalization: Record<string, unknown> | null }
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
    if (!items.length || items.some((i) => i.product_slug !== PRODUCT_SLUG || !i.variant_id || !i.personalization)) {
      return json({ error: 'not_a_house_rules_order' }, 422);
    }
    // Print exactly what was approved: a design saved under another layout version needs a human look.
    if (items.some((i) => i.personalization!.design_version !== DESIGN_VERSION)) {
      return json({ error: 'design_version_changed', detail: `Order was designed with ${items[0].personalization!.design_version}; this renderer is ${DESIGN_VERSION}.` }, 409);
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
      if (!variant || rowFor(rows, parsed.value)?.id !== variant.id) return json({ error: 'unmapped_variant', item: item.id }, 422);
      let art;
      try {
        art = await renderAndStore(parsed.value, variant, 'order', item.id);
      } catch (e) {
        if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', code: e.message, item: item.id }, 422);
        throw e;
      }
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
      availability_warning: availability.some((r) => !isAvailable(r, true)) ? 'Gelato does not report this product as fulfillable in the US right now; check the draft in Gelato.' : null,
    });
  }

  async function selfTest() {
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, Object.keys(FONTS) as FontKey[]);
    const renders = [];
    let sample: Uint8Array | null = null;
    for (const t of TEMPLATES) {
      for (const v of VARIANTS) {
        const r = await renderSignPdf(deps.pdfLib, fonts, { ...DEFAULT_DESIGN, template: t.id, background: t.background, text: t.text, material: v.material, size: v.size });
        sample ??= r.bytes;
        renders.push({ template: t.id, variant: v.key, page_mm: r.pageMm, front_mm: r.frontMm, extra_mm: r.extraMm, bytes: r.bytes.length, sha256: r.sha256 });
      }
    }
    const path = `selftest/house-rules/${deps.newId()}.pdf`;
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

  async function quoteShipping(body: Record<string, unknown>) {
    const keys = body.variant_keys === undefined
      ? VARIANTS.filter((v) => v.material.startsWith('canvas')).map((v) => v.key)
      : body.variant_keys;
    if (!Array.isArray(keys) || !keys.length || keys.length > 8 || keys.some((k) => !VARIANTS.some((v) => v.key === k))) return json({ error: 'invalid_variant_keys' }, 400);
    const addresses = parseAddresses(body.addresses);
    if (!addresses) return json({ error: 'invalid_addresses' }, 400);
    const quotes: (QuoteResult & { variant_key: string })[] = [];
    for (const key of keys as string[]) {
      const v = VARIANTS.find((x) => x.key === key)!;
      const results = await Promise.all(addresses.map((a) => deps.gelato.quote(v.productUid, a)));
      quotes.push(...results.map((r) => ({ ...r, variant_key: key })));
    }
    return json({ ok: true, quotes });
  }

  /** Fixed sample designs: every template, a light and a dark background, both canvas depths and sizes. */
  const PREVIEW_DESIGNS: Personalization[] = [
    { ...DEFAULT_DESIGN, material: 'canvas-slim', size: '8x24' },
    { ...DEFAULT_DESIGN, template: 'serif', background: 'ivory', text: 'espresso', material: 'canvas-thick', size: '8x24' },
    { ...DEFAULT_DESIGN, template: 'minimal', background: 'linen', text: 'charcoal', material: 'canvas-slim', size: '12x36' },
    { ...DEFAULT_DESIGN, background: 'charcoal', text: 'cream', material: 'canvas-thick', size: '12x36' },
  ];
  /** Placeholder recipient: Gelato needs one on a draft. Edit it in Gelato before converting, or delete the draft. */
  const PREVIEW_RECIPIENT = {
    firstName: 'OMC Print Preview', lastName: 'DO NOT SHIP', addressLine1: '1 Main Street', city: 'Springfield', state: 'IL',
    postCode: '62701', country: 'US' as const, email: 'quote@example.com',
  };

  async function previewDrafts(caller: Caller) {
    const rows = await variantRows();
    const out: Record<string, unknown>[] = [];
    for (const design of PREVIEW_DESIGNS) {
      const variant = rowFor(rows, design);
      const key = variantFor(design.material, design.size).key;
      if (!variant) { out.push({ variant_key: key, error: 'unmapped_variant' }); continue; }
      const reference = `preview-${key}`;
      const existing = await deps.db.select<{ id: string; gelato_order_id: string | null; status: string }>('shop_poster_samples',
        `select=id,gelato_order_id,status&channel=eq.sample&external_reference=eq.${reference}`);
      if (existing.length) { out.push({ variant_key: key, skipped: 'already_created', gelato_order_id: existing[0].gelato_order_id, status: existing[0].status }); continue; }
      const art = await renderAndStore(design, variant, 'sample', null);
      const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
      const sampleId = deps.newId();
      try {
        await deps.insert('shop_poster_samples', { id: sampleId, artwork_id: art.id, variant_id: variant.id, created_by: caller.kind === 'admin' ? caller.userId : null, channel: 'sample', external_reference: reference });
      } catch (e) {
        if (/_409$/.test((e as Error).message)) { out.push({ variant_key: key, skipped: 'already_created' }); continue; }
        throw e;
      }
      const result = await deps.gelato.draft(draftPayload(`omc-${reference}-${sampleId.slice(0, 8)}`, 'omc-print-preview',
        [{ itemReferenceId: art.id, productUid: variant.gelato_product_uid, quantity: 1, fileUrl }], PREVIEW_RECIPIENT));
      await deps.update('shop_poster_samples', `id=eq.${sampleId}`, result.ok
        ? { status: 'draft', gelato_order_id: result.id, updated_at: new Date().toISOString() }
        : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: new Date().toISOString() });
      out.push({ variant_key: key, template: design.template, background: design.background, ...(result.ok ? { gelato_order_id: result.id } : { error: result.code }),
        artwork: { page_mm: art.page_mm, front_mm: art.front_mm, extra_mm: art.extra_mm, ink_clearance_mm: art.ink_clearance_mm, sha256: art.sha256 } });
    }
    return json({ ok: out.every((x) => !('error' in x)), order_type: 'draft', drafts: out });
  }

  async function gelatoOrder(body: Record<string, unknown>) {
    const id = typeof body.gelato_order_id === 'string' ? body.gelato_order_id : '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return json({ error: 'invalid_gelato_order_id' }, 400);
    // Only drafts this tool created (samples, previews, Etsy entries) or claimed shop orders.
    const known = (await deps.db.select('shop_poster_samples', `select=id&gelato_order_id=eq.${id}`)).length
      || (await deps.db.select('shop_gelato_orders', `select=order_id&gelato_order_id=eq.${id}`)).length;
    if (!known) return json({ error: 'unknown_gelato_order' }, 404);
    return json({ ok: true, order: await deps.gelato.order(id) });
  }

  // ------------------------------------------------------------------------------ Etsy queue
  interface EtsyRow {
    transaction_id: string; receipt_id: string; status: string; quantity: number; personalization: Personalization | null;
    variant_key: string | null; recipient: Record<string, string> | null; sample_id: string | null;
  }
  const TX = /^\d{1,20}$/;
  const etsyRow = async (id: unknown) => {
    const tx = typeof id === 'string' || typeof id === 'number' ? String(id) : '';
    if (!TX.test(tx)) return null;
    const [row] = await deps.db.select<EtsyRow>('shop_etsy_house_rules_orders', `transaction_id=eq.${tx}&select=*`);
    return row ?? null;
  };

  /** Validation shared by import, correction and approval: builder rules, fit with the real fonts, US address. */
  async function checkEtsyDesign(p: Personalization, recipient: unknown) {
    const problems: string[] = [];
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, fontsFor(p));
    const fit = fitDesign(p, fontkitMeasurer(fonts));
    if (!fit.ok) problems.push(...fit.issues.map((i) => issueMessage(i)));
    const r = recipient as Record<string, unknown> | null;
    if (!r || String(r.country ?? '').toUpperCase() !== 'US') problems.push('Shipping address is outside the US (Gelato fulfillment here is US only)');
    else if (!parseRecipient(r)) problems.push('Shipping address is incomplete (name, street, city, 2-letter state, ZIP)');
    return problems;
  }

  const registeredListings = () => deps.db.select<{ listing_id: string }>('shop_etsy_listings', `select=listing_id&product_slug=eq.${PRODUCT_SLUG}`)
    .then((r) => r.map((x) => x.listing_id));

  async function etsyAuth() {
    if (!deps.etsy?.scopes || !deps.etsy.shopId) return json({ error: 'etsy_not_configured' }, 503);
    const s = await deps.etsy.scopes();
    const needed = ['transactions_r', 'listings_r', 'shops_r'];
    return json({ ok: true, shop_id: await deps.etsy.shopId(), scopes: s.scopes, token_expires_at: s.expires_at, refreshed_now: s.refreshed,
      order_import_ready: needed.every((x) => s.scopes.includes(x)), missing_for_order_import: needed.filter((x) => !s.scopes.includes(x)) });
  }

  async function etsyListingRegister(body: Record<string, unknown>, caller: Caller) {
    const id = typeof body.listing_id === 'string' || typeof body.listing_id === 'number' ? String(body.listing_id).trim() : '';
    if (!TX.test(id)) return json({ error: 'invalid_listing_id' }, 400);
    if (!deps.etsy?.get || !deps.etsy.shopId) return json({ error: 'etsy_not_configured' }, 503);
    const listing = await deps.etsy.get<Record<string, unknown> & { listing_id: number; shop_id: number; state: string; title: string; url?: string }>(`listings/${id}`);
    const shopId = await deps.etsy.shopId();
    if (String(listing.shop_id) !== shopId) return json({ error: 'listing_not_in_shop' }, 422);
    const [pers, inv] = await Promise.all([
      deps.etsy.get<{ personalization_questions?: EtsyListingQuestion[] }>(`listings/${id}/personalization`),
      deps.etsy.get<{ products?: EtsyListingProduct[] }>(`listings/${id}/inventory`),
    ]);
    // Read-only facts for the owner: the listing's own settings and its shipping and processing profiles.
    const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
    const settled = <T,>(p: Promise<T>) => p.then((v) => v, (e) => ({ error: (e as Error).message, detail: (e as { body?: string }).body?.slice(0, 200) }));
    const shippingId = Number(listing.shipping_profile_id);
    const readinessId = Number((listing as { readiness_state_id?: number }).readiness_state_id);
    const [shipping, readiness] = await Promise.all([
      Number.isSafeInteger(shippingId) && shippingId > 0 ? settled(deps.etsy.get<Record<string, unknown>>(`shops/${shopId}/shipping-profiles/${shippingId}`)) : Promise.resolve(null),
      Number.isSafeInteger(readinessId) && readinessId > 0 ? settled(deps.etsy.get<Record<string, unknown>>(`shops/${shopId}/readiness-state-definitions/${readinessId}`)) : Promise.resolve(null),
    ]);
    const settings = {
      listing: pick(listing, ['state', 'title', 'url', 'quantity', 'price', 'who_made', 'when_made', 'is_supply', 'taxonomy_id', 'is_personalizable', 'has_variations',
        'shipping_profile_id', 'return_policy_id', 'processing_min', 'processing_max', 'readiness_state_id', 'production_partners', 'should_auto_renew', 'item_dimensions_unit', 'tags', 'materials']),
      personalization_questions: (pers.personalization_questions ?? []).map((x) => ({ question_text: x.question_text, question_type: x.question_type, required: x.required, max_allowed_characters: x.max_allowed_characters ?? null, options: (x.options ?? []).length || null })),
      shipping_profile: shipping && !('error' in shipping) ? pick(shipping, ['title', 'origin_country_iso', 'origin_postal_code', 'min_processing_days', 'max_processing_days', 'processing_days_display_label', 'profile_type', 'shipping_profile_destinations', 'shipping_profile_upgrades']) : shipping,
      processing_profile: readiness && !('error' in readiness) ? pick(readiness, ['readiness_state', 'min_processing_time', 'max_processing_time', 'processing_time_unit']) : readiness,
    };
    const check = { ...checkEtsyListing(pers.personalization_questions ?? [], inv.products ?? []), listing: { state: listing.state, title: listing.title, url: listing.url ?? null }, settings };
    const row = { last_check: check, last_checked_at: new Date().toISOString() };
    const [existing] = await deps.db.select<{ product_slug: string }>('shop_etsy_listings', `select=product_slug&listing_id=eq.${id}`);
    if (existing && existing.product_slug !== PRODUCT_SLUG) return json({ error: 'listing_registered_to_other_product', product_slug: existing.product_slug }, 409);
    if (existing) await deps.update('shop_etsy_listings', `listing_id=eq.${id}`, row);
    else await deps.insert('shop_etsy_listings', { listing_id: id, product_slug: PRODUCT_SLUG, registered_by: caller.kind === 'admin' ? caller.userId : null, ...row });
    return json({ ok: true, listing_id: id, registered: true, check });
  }

  /** Every synthetic case rendered twice, from the Etsy transaction and from the builder configuration. */
  async function etsyRenderCheck(body: Record<string, unknown>) {
    // In pages: 47 cases × 2 renders is more CPU than one Edge Function request allows.
    const all = etsySelfTestCases();
    const offset = Number.isInteger(body.offset) && (body.offset as number) >= 0 ? body.offset as number : 0;
    const limit = Number.isInteger(body.limit) && (body.limit as number) >= 1 && (body.limit as number) <= 12 ? body.limit as number : 6;
    const fonts = await loadFonts(deps.fontkit, deps.fontBytes, Object.keys(FONTS) as FontKey[]);
    const out = [];
    for (const c of all.slice(offset, offset + limit)) {
      const parsed = parseEtsyTransaction(c.tx);
      if (!parsed.personalization) { out.push({ name: c.name, ok: false, problems: parsed.problems }); continue; }
      const builder = normalizePersonalization(c.builder);
      if (!builder.ok) { out.push({ name: c.name, ok: false, problems: builder.errors }); continue; }
      const [a, b] = [await renderSignPdf(deps.pdfLib, fonts, parsed.personalization), await renderSignPdf(deps.pdfLib, fonts, builder.value)];
      out.push({
        name: c.name, ok: a.sha256 === b.sha256 && a.productUid === parsed.productUid, sha256: a.sha256, builder_sha256: b.sha256,
        variant_key: parsed.variantKey, product_uid: a.productUid, page_mm: a.pageMm, extra_mm: a.extraMm,
        min_clearance_mm: Math.round(Math.min(...Object.values(a.inkClearanceMm)) * 10) / 10,
      });
    }
    return json({ ok: out.every((x) => x.ok), design_version: DESIGN_VERSION, total: all.length, offset, next: offset + limit < all.length ? offset + limit : null, results: out });
  }

  async function etsyImport() {
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const listings = await registeredListings();
    const receipts = await deps.etsy.receipts();
    const summary = { receipts: receipts.length, transactions: 0, queued: 0, ready: 0, held: 0, already_imported: 0, skipped_other_products: 0 };
    for (const receipt of receipts) {
      if (receipt.is_paid === false || receipt.is_shipped === true || !TX.test(String(receipt.receipt_id))) continue;
      for (const t of receipt.transactions ?? []) {
        summary.transactions++;
        if (!isHouseRulesTransaction(t, listings)) { summary.skipped_other_products++; continue; }
        const tx = String(t.transaction_id);
        if (!TX.test(tx)) continue;
        if (await etsyRow(tx)) { summary.already_imported++; continue; }
        const parsed = parseEtsyTransaction(t);
        const recipient = etsyRecipient(receipt, deps.etsyContactEmail ?? '');
        const problems = [...parsed.problems];
        if (parsed.personalization) problems.push(...await checkEtsyDesign(parsed.personalization, recipient));
        const status = parsed.personalization && !problems.length ? 'ready' : 'needs_review';
        try {
          await deps.insert('shop_etsy_house_rules_orders', {
            transaction_id: tx, receipt_id: String(receipt.receipt_id), listing_id: t.listing_id != null && TX.test(String(t.listing_id)) ? String(t.listing_id) : null,
            quantity: Math.min(parsed.quantity, 20), etsy_created_at: receipt.create_timestamp ? new Date(receipt.create_timestamp * 1000).toISOString() : null,
            status, answers: parsed.answers, raw_variations: t.variations ?? [], personalization: parsed.personalization,
            variant_key: parsed.variantKey, problems, notes: parsed.notes, recipient,
          });
        } catch (e) {
          // The primary key is the real guard: two imports at once can't both queue it.
          if (/_409$/.test((e as Error).message)) { summary.already_imported++; continue; }
          throw e;
        }
        summary.queued++;
        status === 'ready' ? summary.ready++ : summary.held++;
      }
    }
    return json({ ok: true, ...summary });
  }

  async function etsyUpdate(body: Record<string, unknown>, caller: Caller & { kind: 'admin' }) {
    const row = await etsyRow(body.transaction_id);
    if (!row) return json({ error: 'not_found' }, 404);
    if (!['needs_review', 'ready', 'failed'].includes(row.status) || row.sample_id) return json({ error: 'not_editable', status: row.status }, 409);
    const parsed = normalizePersonalization(body.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
    if (!rowFor(await variantRows(), parsed.value)) return json({ error: 'unmapped_variant' }, 422);
    const recipient = body.recipient === undefined ? row.recipient : body.recipient;
    const problems = await checkEtsyDesign(parsed.value, recipient);
    const status = problems.length ? 'needs_review' : 'ready';
    await deps.update('shop_etsy_house_rules_orders', `transaction_id=eq.${row.transaction_id}&sample_id=is.null`, {
      personalization: parsed.value, variant_key: variantFor(parsed.value.material, parsed.value.size).key, recipient, problems, status,
      error_code: null, edited_by: caller.userId, edited_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    return json({ ok: true, status, problems });
  }

  async function etsyApprove(body: Record<string, unknown>, caller: Caller & { kind: 'admin' }) {
    const row = await etsyRow(body.transaction_id);
    if (!row) return json({ error: 'not_found' }, 404);
    if (row.status !== 'ready' || row.sample_id) return json({ error: 'not_ready', status: row.status }, 409);
    const parsed = normalizePersonalization(row.personalization);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
    const recipient = parseRecipient(row.recipient);
    if (!recipient || String(row.recipient?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);
    const variant = rowFor(await variantRows(), parsed.value);
    if (!variant) return json({ error: 'unmapped_variant' }, 422);
    // The same Etsy order entered by hand on this page (by order number) is a duplicate too.
    const manual = await deps.db.select('shop_poster_samples', `select=id&channel=eq.etsy&external_reference=eq.${row.receipt_id}`);
    if (manual.length) return json({ error: 'duplicate_etsy_order', detail: `Etsy order ${row.receipt_id} was already entered by hand. Check Gelato before anything else.` }, 409);

    const [check] = await deps.gelato.check([variant.gelato_product_uid]);
    await deps.db.rpc('shop_record_variant_availability', { p: [check] });
    if (!isAvailable(check, true)) return json({ error: 'sold_out', variant_key: variant.variant_key, stock_status: check.stock_status }, 409);

    // Render before claiming, so a print-check failure leaves the order ready to correct.
    const art = await renderAndStore(parsed.value, variant, 'sample', null);
    const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
    const claimed = await deps.db.rpc<boolean>('shop_etsy_house_rules_claim', { p_transaction: row.transaction_id, p_user: caller.userId });
    if (!claimed) return json({ error: 'already_approved' }, 409);
    const sampleId = deps.newId();
    const reference = `tx-${row.transaction_id}`;
    try {
      await deps.insert('shop_poster_samples', { id: sampleId, artwork_id: art.id, variant_id: variant.id, created_by: caller.userId, channel: 'etsy', external_reference: reference });
    } catch (e) {
      if (/_409$/.test((e as Error).message)) return json({ error: 'duplicate_etsy_order' }, 409);
      throw e;
    }
    await deps.update('shop_etsy_house_rules_orders', `transaction_id=eq.${row.transaction_id}`, { sample_id: sampleId, updated_at: new Date().toISOString() });
    const result = await deps.gelato.draft(draftPayload(`omc-etsy-${reference}`, 'omc-etsy',
      [{ itemReferenceId: art.id, productUid: variant.gelato_product_uid, quantity: row.quantity, fileUrl }], recipient));
    const now = new Date().toISOString();
    await deps.update('shop_poster_samples', `id=eq.${sampleId}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: now }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: now });
    await deps.update('shop_etsy_house_rules_orders', `transaction_id=eq.${row.transaction_id}`, result.ok
      ? { status: 'drafted', gelato_order_id: result.id, updated_at: now }
      : { status: 'failed', error_code: result.uncertain ? `uncertain:${result.code}` : result.code, updated_at: now });
    if (!result.ok) return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, detail: 'Check Gelato before anything else' }, 502);
    return json({ ok: true, order_type: 'draft', gelato_order_id: result.id, sample_id: sampleId, artwork: art });
  }

  async function overview() {
    const variants = await deps.db.select<Record<string, unknown>>('shop_product_variants',
      `select=variant_key,material,size,label,price_cents,enabled,gelato_product_uid,gelato_stock_status,gelato_us_supported,availability_checked_at,availability_error,shop_products!inner(slug,active,stock)&shop_products.slug=eq.${PRODUCT_SLUG}&order=sort`);
    const samples = await deps.db.select<Record<string, unknown>>('shop_poster_samples',
      `select=id,status,gelato_order_id,error_code,created_at,channel,external_reference,shop_product_variants!inner(variant_key,shop_products!inner(slug))&shop_product_variants.shop_products.slug=eq.${PRODUCT_SLUG}&order=created_at.desc&limit=20`);
    const orders = await deps.db.select<Record<string, unknown>>('shop_order_items',
      `select=order_id,product_name,artwork_id,personalization,shop_orders!inner(order_number,payment_status,fulfillment_status,paid_at)&product_slug=eq.${PRODUCT_SLUG}&shop_orders.payment_status=eq.paid&order=order_id&limit=50`);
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
      if (action === 'quote-shipping') return await quoteShipping(body!);
      if (action === 'gelato-order') return await gelatoOrder(body!);
      // Owner-requested print-preview drafts (2026-12-01): unpaid drafts only, once per variant.
      if (action === 'preview-drafts') return await previewDrafts(caller);
      // Etsy, read-only: connection check and registering the owner's hand-made listing (writes only our table).
      if (action === 'etsy-auth') return await etsyAuth();
      if (action === 'etsy-render-check') return await etsyRenderCheck(body!);
      if (action === 'etsy-listing-register') return await etsyListingRegister(body!, caller);
      if (action === 'etsy-listings') return json({ ok: true, listings: await deps.db.select('shop_etsy_listings', `select=*&product_slug=eq.${PRODUCT_SLUG}&order=registered_at`) });
      if (caller.kind !== 'admin') return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (action === 'overview') return await overview();
      if (action === 'sample-draft') return await sampleDraft(body!, caller);
      if (action === 'order-draft') return await orderDraft(body!);
      if (action === 'etsy-import') return await etsyImport();
      if (action === 'etsy-orders') {
        const orders = await deps.db.select('shop_etsy_house_rules_orders', 'select=*&order=imported_at.desc&limit=100');
        return json({ ok: true, etsy_connected: !!deps.etsy, orders });
      }
      if (action === 'etsy-update') return await etsyUpdate(body!, caller);
      if (action === 'etsy-approve') return await etsyApprove(body!, caller);
      if (action === 'etsy-cancel') {
        const row = await etsyRow(body!.transaction_id);
        if (!row) return json({ error: 'not_found' }, 404);
        if (!['needs_review', 'ready', 'failed'].includes(row.status) || row.sample_id) return json({ error: 'not_cancellable', status: row.status }, 409);
        await deps.update('shop_etsy_house_rules_orders', `transaction_id=eq.${row.transaction_id}&sample_id=is.null`, { status: 'cancelled', updated_at: new Date().toISOString() });
        return json({ ok: true, status: 'cancelled' });
      }
      if (action === 'etsy-proof') {
        const row = await etsyRow(body!.transaction_id);
        if (!row) return json({ error: 'not_found' }, 404);
        const parsed = normalizePersonalization(row.personalization);
        if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
        const variant = rowFor(await variantRows(), parsed.value);
        if (!variant) return json({ error: 'unmapped_variant' }, 422);
        const art = await renderAndStore(parsed.value, variant, 'proof', null);
        return json({ ok: true, artwork: art, proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS) });
      }
      if (action === 'render-proof') {
        const parsed = normalizePersonalization(body!.personalization);
        if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
        const variant = rowFor(await variantRows(), parsed.value);
        if (!variant) return json({ error: 'unmapped_variant' }, 422);
        const art = await renderAndStore(parsed.value, variant, 'proof', null);
        return json({ ok: true, artwork: art, proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS) });
      }
      return json({ error: 'invalid_action' }, 400);
    } catch (e) {
      if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', code: e.message }, 422);
      console.error('shop-house-rules-admin failed', (e as Error).message);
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
