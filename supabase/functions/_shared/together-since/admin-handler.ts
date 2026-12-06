/**
 * POST /functions/v1/shop-together-since-admin (Verify JWT off; checks the caller itself)
 *
 *   { action: "overview" }                          variants, availability, samples, paid website orders, claims
 *   { action: "refresh-availability" }              re-check both landscape frames with Gelato (scheduled job too)
 *   { action: "render-proof", personalization }     store a print PDF privately, return a 10-minute link
 *   { action: "order-draft", order_id }             paid website order → its stored design → ONE Gelato DRAFT
 *   { action: "preview-drafts", limit? }            one unpaid Gelato DRAFT per size × colorway (10), fixed test
 *                                                   designs, to a "DO NOT SHIP" placeholder; once per combination
 *   { action: "delete-preview-drafts" }             deletes those preview drafts, only while Gelato says still drafts
 *   { action: "gelato-order", gelato_order_id }     read-only status and previews of a draft this tool created
 *   { action: "self-test" }                         renders every size × colorway, proves private storage
 *   { action: "etsy-listing-register" }             reads listing 4633692483 (inventory, personalization), records the
 *                                                   verified Size & Color matrix in shop_etsy_listings
 *   { action: "etsy-import" }                       paid, unshipped receipts → shop_etsy_together_since_orders (insert once)
 *   { action: "etsy-orders" }                       the review queue
 *   { action: "etsy-proof" | "etsy-update" | "etsy-approve", transaction_id, revision, personalization? }
 *
 * Lookup tokens (scheduled job, owner tooling) may call refresh-availability, self-test, gelato-order,
 * preview-drafts and delete-preview-drafts. Customer data and approvals need a signed-in shop admin.
 * A separately scoped single-use token may run etsy-listing-register only.
 *
 * Reuses the personalized pipeline: private bucket gelato-print-files, shop_personalized_artwork,
 * shop_poster_samples, shop_gelato_claim / shop_gelato_record (one Gelato order per paid website order, ever)
 * and, for Etsy, an atomic claim of the saved revision before the single Gelato request. Every Gelato request
 * is orderType "draft": nothing is produced or charged until the owner converts it in the Gelato dashboard.
 */
import { etsyRecipient } from '../house-rules/etsy.ts';
import { EtsyHttpError, type EtsyClient } from '../house-rules/etsy-api.ts';
import type { Db } from '../db.ts';
import { checkAvailability, createDraft, draftPayload, isAvailable, parseRecipient, type DraftResult, type VariantAvailability } from '../family-values/gelato.ts';
import {
  COLOR_KEYS, DESIGN_VERSION, normalizePersonalization, PRODUCT_SLUG, SIZES, sizeSpec, type ColorKey, type Personalization, type SizeKey,
} from './design.ts';
import { checkListing, ETSY_LISTING_ID, paymentStatus, readTransaction, type InventoryProduct, type ListingFields, type MatrixEntry, type Question } from './etsy.ts';
import type { Fonts } from './layout.ts';
import { PrintCheckError, renderPrintPdf, type PdfLib } from './pdf.ts';

export const ARTWORK_BUCKET = 'gelato-print-files';
export const artworkPath = (id: string) => `personalized/together-since/${id}.pdf`;
export const DRAFT_FILE_URL_SECONDS = 7 * 24 * 3600;
export const PROOF_URL_SECONDS = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Caller = { kind: 'admin'; userId: string } | { kind: 'token' };
export interface VariantRow { id: string; product_id: string; variant_key: string; gelato_product_uid: string; enabled: boolean; price_cents: number }

export interface TogetherSinceAdminDeps {
  authorize(req: Request): Promise<Caller | null>;
  consumeEtsyRegistrationToken?(req: Request): Promise<boolean>;
  allowedOrigins?: string[];
  db: Db;
  etsy?: EtsyClient;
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
    order(id: string): Promise<Record<string, unknown> | { error: string }>;
    deleteDraft(id: string): Promise<{ ok: boolean; status: number }>;
  };
  pdfLib: PdfLib;
  fonts(): Promise<Fonts>;
  newId(): string;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const liveGelato = (fetchFn: typeof fetch, key: string) => ({
  check: (uids: string[]) => checkAvailability(fetchFn, key, uids),
  draft: (payload: ReturnType<typeof draftPayload>) => createDraft(fetchFn, key, payload),
});

/** Ten fixed preview designs: every size × colorway, short and long names, accents, apostrophes, hyphens, leap day. */
const pv = (size: SizeKey, color: ColorKey, first: string, second: string, date: string, heading = 'Together Since'): Personalization =>
  ({ size, color, first, second, date, heading });
export const PREVIEW_DESIGNS: Personalization[] = [
  pv('16x12', 'ivory', 'James', 'Elizabeth', '2014-06-14'),
  pv('16x12', 'black-white', 'Mary-Elizabeth', 'Christopher-James', '2020-02-29'),
  pv('16x12', 'rust', 'Zoë', 'Renée', '1999-10-02', 'Forever Yours'),
  pv('16x12', 'olive', 'Siobhán', 'D’Angelo', '2008-08-08'),
  pv('16x12', 'oxblood', 'Bo', 'Al', '2023-12-31', 'Our Story Began'),
  pv('24x18', 'ivory', 'Bartholomew', 'Anastasia', '1987-05-23'),
  pv('24x18', 'black-white', 'José Ramón', 'Ana Lucía', '2016-04-09', 'Married'),
  pv('24x18', 'rust', 'Wolfgang Amadeus', 'Anna-Sophia', '2001-09-15'),
  pv('24x18', 'olive', 'Michael', 'Sarah', '2024-02-29', 'Est.'),
  pv('24x18', 'oxblood', 'Jean-Baptiste', 'Marie-Claire', '1975-07-04', 'Together Since'),
];
export const PREVIEW_RECIPIENT = {
  firstName: 'OMC Print Preview', lastName: 'DO NOT SHIP', addressLine1: '1 Main Street', city: 'Springfield', state: 'IL',
  postCode: '62701', country: 'US' as const, email: 'quote@example.com',
};
// shop_poster_samples.external_reference is ^[A-Za-z0-9-]{1,40}$: keep it short (longest is 31 characters).
export const previewReference = (p: Personalization) => `ts-preview-${p.size}-${p.color}-${DESIGN_VERSION.replace(/^together-since-/, '')}`;

export function createTogetherSinceAdminHandler(deps: TogetherSinceAdminDeps) {
  const variantRows = () => deps.db.select<VariantRow>('shop_product_variants',
    `select=id,product_id,variant_key,gelato_product_uid,enabled,price_cents,shop_products!inner(slug)&shop_products.slug=eq.${PRODUCT_SLUG}&order=sort`);

  /** The database mapping must agree with the verified landscape UID in code for that size. */
  const rowFor = (rows: VariantRow[], p: Personalization) => {
    const spec = sizeSpec(p.size);
    const row = rows.find((r) => r.variant_key === spec.variantKey);
    return row && row.gelato_product_uid === spec.productUid ? row : null;
  };

  async function refresh() {
    const results = await deps.gelato.check(SIZES.map((s) => s.productUid));
    await deps.db.rpc('shop_record_variant_availability', { p: results });
    return results.map((r) => ({ ...r, variant_key: SIZES.find((s) => s.productUid === r.product_uid)?.variantKey, available: isAvailable(r) }));
  }

  const render = async (p: Personalization) => renderPrintPdf(deps.pdfLib, await deps.fonts(), p);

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
    return { id, path, sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm, trim_mm: rendered.trimMm, bleed_mm: rendered.bleedMm, ink_clearance_mm: rendered.clearanceMm, fits: rendered.fits };
  }

  async function renderProof(raw: unknown) {
    const parsed = normalizePersonalization(raw);
    if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
    const variant = rowFor(await variantRows(), parsed.value);
    if (!variant) return json({ error: 'unmapped_variant' }, 422);
    try {
      const art = await renderAndStore(parsed.value, variant, 'proof', null);
      return json({ ok: true, artwork: art, proof_url: await deps.storage.sign(art.path, PROOF_URL_SECONDS) });
    } catch (e) {
      if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', code: e.message }, 422);
      throw e;
    }
  }

  // ------------------------------------------------------------------------------------------ Etsy
  const etsyTable = 'shop_etsy_together_since_orders';
  const listingTable = 'shop_etsy_listings';
  const listingFilter = `listing_id=eq.${ETSY_LISTING_ID}`;
  const etsyListing = async () => (await deps.db.select<{ product_slug: string; last_check: { ok: boolean; matrix: MatrixEntry[] } | null }>(
    listingTable, `select=product_slug,last_check&${listingFilter}`))[0];

  async function registerEtsyListing(etsy: EtsyClient, userId: string | null) {
    const id = ETSY_LISTING_ID;
    const listing = await etsy.get<ListingFields & { listing_id: number; shop_id: number; listing_type?: string; state: string; title: string; url?: string }>(`listings/${id}`);
    if (String(listing.shop_id) !== await etsy.shopId() || String(listing.listing_id) !== id) return json({ error: 'listing_not_in_shop' }, 422);
    if (listing.listing_type !== 'physical') return json({ error: 'not_a_physical_listing' }, 422);
    const personalization = await etsy.get<{ personalization_questions?: Question[] }>(`listings/${id}/personalization`).catch((e) => {
      if (e instanceof EtsyHttpError && e.status === 404) return { personalization_questions: [] };
      throw e;
    });
    const inventory = await etsy.get<{ products?: InventoryProduct[] }>(`listings/${id}/inventory`);
    const check = {
      ...checkListing(listing, personalization.personalization_questions ?? [], inventory.products ?? []),
      listing: {
        state: listing.state, title: listing.title, url: listing.url ?? null, is_personalizable: listing.is_personalizable ?? null,
        personalization_instructions: listing.personalization_instructions ?? null, personalization_char_count_max: listing.personalization_char_count_max ?? null,
      },
    };
    const existing = await etsyListing();
    if (existing && existing.product_slug !== PRODUCT_SLUG) return json({ error: 'listing_registered_to_other_product' }, 409);
    const patch = { last_check: check, last_checked_at: new Date().toISOString() };
    if (existing) await deps.update(listingTable, `${listingFilter}&product_slug=eq.${PRODUCT_SLUG}`, patch);
    else await deps.insert(listingTable, { ...patch, listing_id: id, product_slug: PRODUCT_SLUG, registered_by: userId });
    return json({ ok: true, check });
  }

  type Recipient = ReturnType<typeof etsyRecipient>;
  interface EtsyOrder {
    transaction_id: string; receipt_id: string; quantity: number; revision: string; status: string;
    variant: MatrixEntry | null; personalization: Personalization | null; raw_text: string;
    recipient: Recipient; payment_status: ReturnType<typeof paymentStatus>; problems: string[];
  }
  const digits = (id: unknown) => /^\d{1,20}$/.test(String(id)) ? String(id) : null;
  const shipping = (receipt: Parameters<typeof etsyRecipient>[0]) => etsyRecipient(receipt, 'contact@organizedmomcollective.com');
  const validShipping = (r: Recipient) => r.country === 'US' && Boolean(parseRecipient(r));

  async function importEtsyOrders(etsy: EtsyClient) {
    const registration = await etsyListing();
    if (registration?.product_slug !== PRODUCT_SLUG || !registration.last_check?.ok) return json({ error: 'listing_mapping_unverified' }, 409);
    let imported = 0;
    for (const receipt of await etsy.receipts()) {
      const receiptId = digits(receipt.receipt_id);
      if (!receiptId) continue;
      for (const tx of (receipt.transactions ?? []) as Parameters<typeof readTransaction>[0][]) {
        const id = digits(tx.transaction_id);
        if (!id || String(tx.listing_id) !== ETSY_LISTING_ID) continue;
        const read = readTransaction(tx, registration.last_check.matrix);
        const problems = [...read.problems];
        const recipient = shipping(receipt);
        const quantity = Number.isSafeInteger(tx.quantity) && tx.quantity! > 0 ? tx.quantity! : 1;
        if (quantity !== tx.quantity || quantity > 20) problems.push('invalid_quantity');
        if (!validShipping(recipient)) problems.push('incomplete_shipping_address');
        if (read.personalization) {
          try { await render(read.personalization); } catch (e) { if (!(e instanceof PrintCheckError)) throw e; problems.push(e.message); }
        }
        try {
          await deps.insert(etsyTable, {
            transaction_id: id, receipt_id: receiptId, listing_id: ETSY_LISTING_ID, quantity, variant: read.variant,
            raw_text: read.raw.slice(0, 1024), parsed: read.parsed, problems, personalization: problems.length ? null : read.personalization,
            recipient, payment_status: paymentStatus(receipt),
          });
          imported++;
        } catch (e) {
          if (!(e instanceof Error) || e.message !== `insert_${etsyTable}_409`) throw e;
        }
      }
    }
    return json({ ok: true, imported });
  }

  async function handleEtsy(body: Record<string, unknown>, userId: string) {
    const etsy = deps.etsy;
    if (!etsy) return json({ error: 'etsy_not_configured' }, 503);
    if (body.action === 'etsy-listing-register') return registerEtsyListing(etsy, userId);
    if (body.action === 'etsy-import') return importEtsyOrders(etsy);
    if (body.action === 'etsy-orders') return json({ listing: await etsyListing(), orders: await deps.db.select<EtsyOrder>(etsyTable, 'select=*&order=imported_at.desc&limit=100') });
    const id = digits(body.transaction_id);
    if (!id) return json({ error: 'invalid_transaction_id' }, 400);
    const filter = `transaction_id=eq.${id}`;
    const [order] = await deps.db.select<EtsyOrder>(etsyTable, `select=*&${filter}`);
    if (!order) return json({ error: 'not_found' }, 404);
    // Size and colorway always come from the verified Etsy variation, never from the edit form.
    const withVariant = (fields: unknown) => order.variant ? { ...(fields as object), size: order.variant.size, color: order.variant.color } : null;
    if (body.action === 'etsy-proof') return renderProof(withVariant(body.personalization ?? order.personalization));
    if (order.status !== 'review' || body.revision !== order.revision) return json({ error: 'order_changed_or_already_approved' }, 409);
    const editable = `${filter}&revision=eq.${order.revision}&status=eq.review`;
    if (body.action === 'etsy-update') {
      if (!order.variant) return json({ error: 'unmapped_variation' }, 422);
      const parsed = normalizePersonalization(withVariant(body.personalization));
      if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
      try { await render(parsed.value); } catch (e) { if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', detail: e.message }, 422); throw e; }
      const problems = order.problems.filter((p) => ['invalid_quantity', 'incomplete_shipping_address'].includes(p));
      const revision = deps.newId();
      await deps.update(etsyTable, editable, { personalization: parsed.value, problems, revision, corrected_by: userId });
      const [updated] = await deps.db.select<EtsyOrder>(etsyTable, `select=revision&${filter}`);
      return updated?.revision === revision ? json({ ok: true, revision }) : json({ error: 'order_changed_or_already_approved' }, 409);
    }
    if (body.action !== 'etsy-approve') return json({ error: 'unknown_action' }, 400);
    const parsed = normalizePersonalization(order.personalization);
    if (!parsed.ok || !order.variant || order.problems.length || order.payment_status !== 'paid') return json({ error: 'order_needs_review' }, 422);
    if (parsed.value.size !== order.variant.size || parsed.value.color !== order.variant.color) return json({ error: 'variant_changed' }, 409);
    const variant = rowFor(await variantRows(), parsed.value);
    if (!variant) return json({ error: 'unmapped_variant' }, 422);
    const [stock] = await deps.gelato.check([variant.gelato_product_uid]);
    if (!isAvailable(stock, true)) return json({ error: 'sold_out' }, 409);
    const receipt = await etsy.get<Parameters<typeof paymentStatus>[0] & { transactions?: { transaction_id: number | string; listing_id?: number | string; quantity?: number }[] }>(`shops/{shop_id}/receipts/${order.receipt_id}`);
    const payment = paymentStatus(receipt);
    if (payment !== 'paid') {
      await deps.update(etsyTable, editable, { payment_status: payment, revision: deps.newId() });
      return json({ error: 'etsy_order_not_open', payment_status: payment }, 409);
    }
    const tx = receipt.transactions?.find((t) => String(t.transaction_id) === id);
    if (String(receipt.receipt_id) !== order.receipt_id || !tx || String(tx.listing_id) !== ETSY_LISTING_ID || tx.quantity !== order.quantity) {
      return json({ error: 'etsy_transaction_changed' }, 409);
    }
    const address = shipping(receipt);
    const recipient = parseRecipient(address);
    if (!recipient || !validShipping(address)) return json({ error: 'incomplete_shipping_address' }, 422);
    let art;
    try { art = await renderAndStore(parsed.value, variant, 'order', null); }
    catch (e) { if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', code: e.message }, 422); throw e; }
    const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
    const claimed = await deps.db.rpc<boolean>('shop_etsy_together_since_claim', { p_transaction: id, p_revision: order.revision, p_user: userId, p_artwork: art.id });
    if (!claimed) return json({ error: 'order_changed_or_already_approved' }, 409);
    let result: DraftResult;
    try {
      result = await deps.gelato.draft(draftPayload(`omc-etsy-together-since-${id}`, 'omc-etsy',
        [{ itemReferenceId: id, productUid: variant.gelato_product_uid, quantity: order.quantity, fileUrl }], recipient));
    } catch {
      result = { ok: false, uncertain: true, code: 'gelato_response_uncertain' };
    }
    await deps.update(etsyTable, `${filter}&status=eq.submitting`, result.ok
      ? { status: 'drafted', gelato_order_id: result.id, recipient: address }
      : { status: result.uncertain ? 'uncertain' : 'failed', error_code: result.code });
    return result.ok ? json({ ok: true, gelato_order_id: result.id, artwork: art }) : json({ error: result.code }, 502);
  }

  // ------------------------------------------------------------------------------------ website orders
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
    if (!items.length || items.some((i) => i.product_slug !== PRODUCT_SLUG || !i.variant_id || !i.personalization)) return json({ error: 'not_a_together_since_order' }, 422);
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
      try { art = await renderAndStore(parsed.value, variant, 'order', item.id); }
      catch (e) { if (e instanceof PrintCheckError) return json({ error: 'print_check_failed', code: e.message, item: item.id }, 422); throw e; }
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
      availability_warning: availability.some((r) => !isAvailable(r)) ? 'Gelato does not report this frame as fulfillable in the US right now; check the draft in Gelato.' : null,
    });
  }

  // ------------------------------------------------------------------------------------ previews
  async function previewDrafts(body: Record<string, unknown>, caller: Caller) {
    const limit = Math.min(Math.max(Number(body.limit) || 3, 1), PREVIEW_DESIGNS.length);
    const rows = await variantRows();
    const out: Record<string, unknown>[] = [];
    let created = 0;
    for (const design of PREVIEW_DESIGNS) {
      const key = `${design.size}-${design.color}`;
      const variant = rowFor(rows, design);
      if (!variant) { out.push({ preview: key, error: 'unmapped_variant' }); continue; }
      const reference = previewReference(design);
      const existing = await deps.db.select<{ id: string; gelato_order_id: string | null; status: string; artwork_id: string }>('shop_poster_samples',
        `select=id,gelato_order_id,status,artwork_id&channel=eq.sample&external_reference=eq.${reference}`);
      if (existing.length) { out.push({ preview: key, skipped: 'already_created', gelato_order_id: existing[0].gelato_order_id, status: existing[0].status, artwork_id: existing[0].artwork_id }); continue; }
      if (created >= limit) { out.push({ preview: key, pending: true }); continue; }
      created++;
      let art;
      try { art = await renderAndStore(design, variant, 'sample', null); }
      catch (e) { if (e instanceof PrintCheckError) { out.push({ preview: key, error: 'print_check_failed', code: e.message }); continue; } throw e; }
      const fileUrl = await deps.storage.sign(art.path, DRAFT_FILE_URL_SECONDS);
      const sampleId = deps.newId();
      try {
        await deps.insert('shop_poster_samples', { id: sampleId, artwork_id: art.id, variant_id: variant.id, created_by: caller.kind === 'admin' ? caller.userId : null, channel: 'sample', external_reference: reference });
      } catch (e) {
        if (/_409$/.test((e as Error).message)) { out.push({ preview: key, skipped: 'already_created' }); continue; }
        throw e;
      }
      const result = await deps.gelato.draft(draftPayload(`omc-${reference}-${sampleId.slice(0, 8)}`, 'omc-print-preview',
        [{ itemReferenceId: art.id, productUid: variant.gelato_product_uid, quantity: 1, fileUrl }], PREVIEW_RECIPIENT));
      await deps.update('shop_poster_samples', `id=eq.${sampleId}`, result.ok
        ? { status: 'draft', gelato_order_id: result.id, updated_at: new Date().toISOString() }
        : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: new Date().toISOString() });
      out.push({ preview: key, design, ...(result.ok ? { gelato_order_id: result.id } : { error: result.code }), artwork: art });
    }
    return json({ ok: out.every((x) => !('error' in x)), order_type: 'draft', remaining: out.filter((x) => x.pending).length, drafts: out });
  }

  async function deletePreviewDrafts() {
    const rows = await deps.db.select<{ id: string; gelato_order_id: string | null; external_reference: string | null; error_code: string | null }>('shop_poster_samples',
      `select=id,gelato_order_id,external_reference,error_code,shop_product_variants!inner(shop_products!inner(slug))&channel=eq.sample&external_reference=like.ts-preview-*&shop_product_variants.shop_products.slug=eq.${PRODUCT_SLUG}`);
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
      const ref = r.external_reference ?? '';
      if (!r.gelato_order_id || !/^ts-preview-/.test(ref)) { out.push({ preview: ref, skipped: 'no_gelato_order' }); continue; }
      if (r.error_code === 'gelato_draft_deleted') { out.push({ preview: ref, skipped: 'already_deleted' }); continue; }
      const order = await deps.gelato.order(r.gelato_order_id) as Record<string, unknown>;
      if ('error' in order) { out.push({ preview: ref, skipped: `lookup_${order.error}` }); continue; }
      if (order.orderType !== 'draft' || order.fulfillmentStatus !== 'draft') { out.push({ preview: ref, skipped: 'not_a_draft' }); continue; }
      const res = await deps.gelato.deleteDraft(r.gelato_order_id);
      if (res.ok) await deps.update('shop_poster_samples', `id=eq.${r.id}`, { error_code: 'gelato_draft_deleted', updated_at: new Date().toISOString() });
      out.push({ preview: ref, gelato_order_id: r.gelato_order_id, deleted: res.ok, http_status: res.status });
    }
    return json({ ok: out.every((x) => x.deleted === true || x.skipped === 'already_deleted'), results: out });
  }

  async function gelatoOrder(body: Record<string, unknown>) {
    const id = typeof body.gelato_order_id === 'string' ? body.gelato_order_id : '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return json({ error: 'invalid_gelato_order_id' }, 400);
    const known = (await deps.db.select('shop_poster_samples',
      `select=id,shop_product_variants!inner(shop_products!inner(slug))&gelato_order_id=eq.${id}&shop_product_variants.shop_products.slug=eq.${PRODUCT_SLUG}`)).length
      || (await deps.db.select('shop_etsy_together_since_orders', `select=transaction_id&gelato_order_id=eq.${id}`)).length
      || (await deps.db.select('shop_gelato_orders', `select=order_id,shop_orders!inner(shop_order_items!inner(product_slug))&gelato_order_id=eq.${id}&shop_orders.shop_order_items.product_slug=eq.${PRODUCT_SLUG}`)).length;
    if (!known) return json({ error: 'unknown_gelato_order' }, 404);
    return json({ ok: true, order: await deps.gelato.order(id) });
  }

  async function selfTest() {
    const renders = [];
    let sample: Uint8Array | null = null;
    for (const s of SIZES) for (const color of COLOR_KEYS) {
      const r = await render({ size: s.key, color, first: 'Mary-Elizabeth', second: 'Christopher-James', date: '2020-02-29', heading: 'Together Since' });
      sample ??= r.bytes;
      renders.push({ size: s.key, color, bytes: r.bytes.length, sha256: r.sha256, page_mm: r.pageMm, fits: r.fits, min_clearance_mm: Math.round(Math.min(...Object.values(r.clearanceMm)) * 10) / 10 });
    }
    const path = `selftest/together-since/${deps.newId()}.pdf`;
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
    return json({ ok, design_version: DESIGN_VERSION, renders: renders.length, all: renders, storage });
  }

  async function overview() {
    const variants = await deps.db.select<Record<string, unknown>>('shop_product_variants',
      `select=variant_key,size,label,price_cents,enabled,gelato_product_uid,gelato_stock_status,gelato_us_supported,availability_checked_at,availability_error,shop_products!inner(slug,active,stock)&shop_products.slug=eq.${PRODUCT_SLUG}&order=sort`);
    const samples = await deps.db.select<Record<string, unknown>>('shop_poster_samples',
      `select=id,status,gelato_order_id,error_code,created_at,channel,external_reference,shop_product_variants!inner(variant_key,shop_products!inner(slug))&shop_product_variants.shop_products.slug=eq.${PRODUCT_SLUG}&order=created_at.desc&limit=40`);
    const orders = await deps.db.select<Record<string, unknown>>('shop_order_items',
      `select=order_id,product_name,artwork_id,personalization,shop_orders!inner(order_number,payment_status,fulfillment_status,paid_at)&product_slug=eq.${PRODUCT_SLUG}&shop_orders.payment_status=eq.paid&order=order_id&limit=50`);
    const claims = orders.length
      ? await deps.db.select<Record<string, unknown>>('shop_gelato_orders', `select=order_id,status,gelato_order_id,error_code&order_id=in.(${[...new Set(orders.map((o) => o.order_id))].join(',')})`)
      : [];
    return json({ variants, samples, orders, claims });
  }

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
      const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      const action = body.action;
      if (!caller && action === 'etsy-listing-register' && deps.etsy && await deps.consumeEtsyRegistrationToken?.(req)) {
        return await registerEtsyListing(deps.etsy, null);
      }
      if (!caller) return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (action === 'refresh-availability') return json({ ok: true, variants: await refresh() });
      if (action === 'self-test') return await selfTest();
      if (action === 'gelato-order') return await gelatoOrder(body);
      if (action === 'preview-drafts') return await previewDrafts(body, caller);
      if (action === 'delete-preview-drafts') return await deletePreviewDrafts();
      if (caller.kind !== 'admin') return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (typeof action === 'string' && action.startsWith('etsy-')) return await handleEtsy(body, caller.userId);
      if (action === 'overview') return await overview();
      if (action === 'render-proof') return await renderProof(body.personalization);
      if (action === 'order-draft') return await orderDraft(body);
      return json({ error: 'unknown_action' }, 400);
    } catch (e) {
      if (e instanceof EtsyHttpError) return json({ error: 'etsy_read_failed', etsy_status: e.status }, 502);
      console.error('shop-together-since-admin', (e as Error).message);
      return json({ error: 'server_error' }, 500);
    }
  };
  return async (req: Request): Promise<Response> => {
    const c = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c });
    const res = await handle(req);
    for (const [k, v] of Object.entries(c)) res.headers.set(k, v);
    return res;
  };
}
