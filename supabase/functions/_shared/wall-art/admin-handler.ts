/**
 * POST /functions/v1/shop-wall-art-admin (owner only; Verify JWT off, checks the caller itself)
 * Fixed-design framed wall art (Family Definition, natural wood). No personalization: every order of a
 * size prints the same private production file.
 *
 * Owner or lookup token (read-only, or writes only to our own tables / private storage / unpaid drafts):
 *   { action: "refresh-availability" }       Gelato US stock + US support for the four UIDs. A size Gelato can't
 *                                            fulfill is paused on the website (active=false, auto_paused) and
 *                                            resumed when it's back. Also the scheduled job.
 *   { action: "quote-shipping", addresses? } read-only Gelato quotes (no order) to sample US homes
 *   { action: "prepare-print-files" }        build the production PDFs from the masters (4 mm bleed, metric
 *                                            trim, TrimBox/BleedBox) and store them privately, once per version
 *   { action: "print-file-links", kind }     10-minute links to the masters or production files (owner QA)
 *   { action: "preview-drafts" }             one unpaid Gelato DRAFT per size to a "DO NOT SHIP" placeholder,
 *                                            once per size, to check Gelato's own file previews
 *   { action: "gelato-order", gelato_order_id } read-only status and previews of a draft this tool created
 *   { action: "etsy-listing-register", listing_id } / { action: "etsy-listings" }
 * Signed-in owner only:
 *   { action: "overview" }                   mapping check, stock caps, availability, paid orders, drafts, Etsy queue
 *   { action: "order-draft", order_id }      paid website order → one unpaid Gelato DRAFT (shop_gelato_claim: once, ever)
 *   { action: "etsy-import" }                paid, unshipped Etsy receipts (read-only) → review queue, once per transaction
 *   { action: "etsy-approve", transaction_id } re-reads the receipt on Etsy, then one unpaid DRAFT per transaction, ever
 *   { action: "etsy-cancel", transaction_id }  set an unapproved Etsy order aside
 *
 * Everything sent to Gelato is orderType "draft": nothing is produced or charged until the owner converts it.
 */
import type { Db } from '../db.ts';
import { createDraft, draftPayload, isAvailable, parseRecipient, checkAvailability, type DraftResult, type VariantAvailability } from '../family-values/gelato.ts';
import { parseAddresses, type QuoteAddress, type QuoteResult } from '../house-rules/gelato-quote.ts';
import { decodeEtsyText, etsyRecipient, type EtsyReceipt, type EtsyTransaction } from './etsy.ts';
import { buildProductionPdf, PrintFileError, type PdfLib } from './print-file.ts';
import { mappingProblems, PRODUCT_GROUP, variantBySizeText, variantBySku, variantBySlug, WALL_ART_VARIANTS, type MappingRow, type WallArtVariant } from './products.ts';

export const ARTWORK_BUCKET = 'gelato-print-files';
export const DRAFT_FILE_URL_SECONDS = 7 * 24 * 3600;
export const LINK_SECONDS = 600;
export const MAX_QUANTITY = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUM = /^\d{1,20}$/;
/** The existing digital-download listing of this design. It stays a separate listing and is never registered here. */
export const DIGITAL_LISTING_ID = '1045453719';

export type Caller = { kind: 'admin'; userId: string } | { kind: 'token' };

export interface WallArtAdminDeps {
  authorize(req: Request): Promise<Caller | null>;
  allowedOrigins?: string[];
  db: Db;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  storage: {
    download(path: string): Promise<Uint8Array>;
    /** Uploads without overwriting; resolves false when the object already exists. */
    upload(path: string, bytes: Uint8Array): Promise<boolean>;
    sign(path: string, seconds: number): Promise<string>;
  };
  gelato: {
    check(uids: string[]): Promise<VariantAvailability[]>;
    draft(payload: ReturnType<typeof draftPayload>): Promise<DraftResult>;
    quote(productUid: string, address: QuoteAddress): Promise<QuoteResult>;
    order(id: string): Promise<Record<string, unknown> | { error: string }>;
  };
  pdfLib: PdfLib;
  newId(): string;
  etsy?: { receipts(): Promise<EtsyReceipt[]>; shopId(): Promise<string>; get<T>(path: string): Promise<T> };
  /** Gelato needs a recipient email; Etsy doesn't share buyers' emails, so the shop's support address stands in. */
  etsyContactEmail: string;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const liveGelato = (fetchFn: typeof fetch, key: string) => ({
  check: (uids: string[]) => checkAvailability(fetchFn, key, uids),
  draft: (payload: ReturnType<typeof draftPayload>) => createDraft(fetchFn, key, payload),
});

/** Placeholder recipient for preview drafts: Gelato needs one. Delete the drafts, never convert them. */
export const PREVIEW_RECIPIENT = {
  firstName: 'OMC Print Preview', lastName: 'DO NOT SHIP', addressLine1: '1 Main Street', city: 'Springfield', state: 'IL',
  postCode: '62701', country: 'US' as const, email: 'quote@example.com',
};

type EtsyTx = EtsyTransaction;
export interface EtsyWallArtRow {
  transaction_id: string; receipt_id: string; listing_id: string | null; sku: string | null; product_slug: string | null;
  quantity: number; status: string; problems: string[]; recipient: Record<string, string> | null; draft_id: string | null;
}

/** Which of our sizes an Etsy transaction is: the SKU first, then the "Size" variation text. */
export function parseEtsyWallArt(t: EtsyTx): { variant: WallArtVariant | null; quantity: number; problems: string[] } {
  const problems: string[] = [];
  const bySku = t.sku ? variantBySku(t.sku) : null;
  const sizeText = (t.variations ?? []).map((v) => decodeEtsyText(`${v.formatted_name ?? ''}: ${v.formatted_value ?? ''}`)).find((s) => /size/i.test(s)) ?? '';
  const bySize = sizeText ? variantBySizeText(sizeText.split(':').slice(1).join(':')) : null;
  if (bySku && bySize && bySku !== bySize) problems.push(`SKU ${t.sku} and the Size variation (${sizeText}) disagree`);
  const variant = bySku ?? bySize;
  if (!variant) problems.push(`Size not recognized (SKU ${t.sku || 'none'}, variation "${sizeText || 'none'}")`);
  const frame = (t.variations ?? []).find((v) => /frame|finish|color|colour/i.test(v.formatted_name ?? ''));
  if (frame && !/natural|wood|oak/i.test(decodeEtsyText(frame.formatted_value ?? ''))) problems.push(`Frame "${decodeEtsyText(frame.formatted_value ?? '')}" is not offered (natural wood only)`);
  const quantity = Number.isInteger(t.quantity) && (t.quantity as number) > 0 ? t.quantity as number : 1;
  if (quantity > MAX_QUANTITY) problems.push(`Quantity ${quantity} is above ${MAX_QUANTITY}: check with the buyer first`);
  return { variant, quantity, problems };
}

export function createWallArtAdminHandler(deps: WallArtAdminDeps) {
  const slugs = WALL_ART_VARIANTS.map((v) => v.slug);
  const inSlugs = `(${slugs.join(',')})`;

  async function mappings(): Promise<(MappingRow & { id: string; active: boolean; stock: number })[]> {
    const rows = await deps.db.select<{ id: string; slug: string; active: boolean; stock: number; price_cents: number; shop_gelato_products: { product_uid: string; storage_object_path: string | null; enabled: boolean } | null }>(
      'shop_products', `select=id,slug,active,stock,price_cents,shop_gelato_products(product_uid,storage_object_path,enabled)&slug=in.${inSlugs}`);
    return rows.map((r) => ({ id: r.id, slug: r.slug, active: r.active, stock: r.stock, price_cents: r.price_cents,
      product_uid: r.shop_gelato_products?.product_uid ?? null, storage_object_path: r.shop_gelato_products?.storage_object_path ?? null, enabled: r.shop_gelato_products?.enabled ?? null }));
  }

  async function refresh() {
    const results = await deps.gelato.check(WALL_ART_VARIANTS.map((v) => v.productUid));
    const rows = results.map((r) => ({ ...r, slug: WALL_ART_VARIANTS.find((v) => v.productUid === r.product_uid)!.slug, available: isAvailable(r) }));
    const applied = await deps.db.rpc('shop_wall_art_record_availability', { p: rows.map((r) => ({ slug: r.slug, stock_status: r.stock_status, us_supported: r.us_supported, error: r.error })) });
    return { variants: rows, applied };
  }

  async function quoteShipping(body: Record<string, unknown>) {
    const addresses = parseAddresses(body.addresses);
    if (!addresses) return json({ error: 'invalid_addresses' }, 400);
    const quotes = [];
    for (const v of WALL_ART_VARIANTS) {
      const results = await Promise.all(addresses.map((a) => deps.gelato.quote(v.productUid, a)));
      quotes.push(...results.map((r) => ({ ...r, slug: v.slug })));
    }
    return json({ ok: true, quotes });
  }

  async function preparePrintFiles() {
    const out = [];
    for (const v of WALL_ART_VARIANTS) {
      const master = await deps.storage.download(v.masterPath);
      const file = await buildProductionPdf(deps.pdfLib, master, v);
      const [existing] = await deps.db.select<{ sha256: string }>('shop_wall_art_print_files', `select=sha256&storage_object_path=eq.${encodeURIComponent(v.productionPath)}`);
      if (existing && existing.sha256 !== file.sha256) {
        out.push({ slug: v.slug, error: 'version_exists_with_other_bytes', detail: 'Bump the production file version instead of overwriting.' });
        continue;
      }
      const uploaded = existing ? false : await deps.storage.upload(v.productionPath, file.bytes);
      if (!existing) {
        await deps.insert('shop_wall_art_print_files', {
          storage_object_path: v.productionPath, product_slug: v.slug, master_path: v.masterPath, master_sha256: file.masterSha256,
          sha256: file.sha256, byte_size: file.bytes.length, page_mm: file.pageMm, trim_mm: file.trimMm, bleed_mm: file.bleedMm,
          master_mm: file.masterMm, scale: file.scale,
        });
      }
      out.push({ slug: v.slug, path: v.productionPath, uploaded, already_stored: !!existing, sha256: file.sha256, master_sha256: file.masterSha256,
        bytes: file.bytes.length, page_mm: file.pageMm, trim_mm: file.trimMm, master_mm: file.masterMm, scale: file.scale, aspect_diff: file.aspectDiff });
    }
    return json({ ok: out.every((x) => !('error' in x)), files: out });
  }

  async function printFileLinks(body: Record<string, unknown>) {
    const kind = body.kind === 'master' ? 'master' : body.kind === 'production' ? 'production' : null;
    if (!kind) return json({ error: 'invalid_kind' }, 400);
    const links = [];
    for (const v of WALL_ART_VARIANTS) links.push({ slug: v.slug, path: kind === 'master' ? v.masterPath : v.productionPath, url: await deps.storage.sign(kind === 'master' ? v.masterPath : v.productionPath, LINK_SECONDS) });
    return json({ ok: true, expires_in: LINK_SECONDS, links });
  }

  /** Signed links for the files of a draft, after checking the live mapping agrees with the verified table. */
  async function preparedFiles(items: { slug: string }[]) {
    const rows = await mappings();
    const problems: string[] = [];
    const files = new Map<string, { v: WallArtVariant; url: string; sha256: string | null }>();
    for (const { slug } of items) {
      const v = variantBySlug(slug);
      if (!v) { problems.push(`${slug}: not a wall art product`); continue; }
      problems.push(...mappingProblems(rows.find((r) => r.slug === slug), v));
      if (files.has(slug)) continue;
      const [pf] = await deps.db.select<{ sha256: string }>('shop_wall_art_print_files', `select=sha256&storage_object_path=eq.${encodeURIComponent(v.productionPath)}&approved=eq.true`);
      if (!pf) { problems.push(`${slug}: production file not generated or not approved`); continue; }
      files.set(slug, { v, url: '', sha256: pf.sha256 });
    }
    if (problems.length) return { problems, files };
    for (const f of files.values()) f.url = await deps.storage.sign(f.v.productionPath, DRAFT_FILE_URL_SECONDS);
    return { problems, files };
  }

  async function previewDrafts(caller: Caller) {
    const out = [];
    for (const v of WALL_ART_VARIANTS) {
      const reference = `preview-${v.slug}`;
      const [existing] = await deps.db.select<{ gelato_order_id: string | null; status: string }>('shop_wall_art_drafts', `select=gelato_order_id,status&reference=eq.${reference}`);
      if (existing) { out.push({ slug: v.slug, skipped: 'already_created', ...existing }); continue; }
      const prepared = await preparedFiles([{ slug: v.slug }]);
      if (prepared.problems.length) { out.push({ slug: v.slug, error: 'not_ready', problems: prepared.problems }); continue; }
      const f = prepared.files.get(v.slug)!;
      const id = deps.newId();
      await deps.insert('shop_wall_art_drafts', { id, kind: 'preview', reference, product_slug: v.slug, quantity: 1, print_sha256: f.sha256, created_by: caller.kind === 'admin' ? caller.userId : null });
      const result = await deps.gelato.draft(draftPayload(`omc-${reference}-${id.slice(0, 8)}`, 'omc-print-preview',
        [{ itemReferenceId: id, productUid: v.productUid, quantity: 1, fileUrl: f.url }], PREVIEW_RECIPIENT));
      await deps.update('shop_wall_art_drafts', `id=eq.${id}`, result.ok
        ? { status: 'draft', gelato_order_id: result.id, updated_at: new Date().toISOString() }
        : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: new Date().toISOString() });
      out.push({ slug: v.slug, ...(result.ok ? { gelato_order_id: result.id } : { error: result.code }) });
    }
    return json({ ok: out.every((x) => !('error' in x)), order_type: 'draft', drafts: out });
  }

  async function gelatoOrder(body: Record<string, unknown>) {
    const id = typeof body.gelato_order_id === 'string' ? body.gelato_order_id : '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return json({ error: 'invalid_gelato_order_id' }, 400);
    const known = (await deps.db.select('shop_wall_art_drafts', `select=id&gelato_order_id=eq.${id}`)).length
      || (await deps.db.select('shop_gelato_orders', `select=order_id&gelato_order_id=eq.${id}`)).length;
    if (!known) return json({ error: 'unknown_gelato_order' }, 404);
    return json({ ok: true, order: await deps.gelato.order(id) });
  }

  // ------------------------------------------------------------------------------ website orders
  interface Order {
    id: string; order_number: number | null; payment_status: string; digital: boolean; fulfillment_status: string; email: string | null;
    shipping_name: string | null; customer_name: string | null; phone: string | null;
    shipping_address: { line1?: string | null; line2?: string | null; city?: string | null; state?: string | null; postal_code?: string | null; country?: string | null } | null;
    shop_order_items: { id: string; product_slug: string; quantity: number }[];
  }

  async function orderDraft(body: Record<string, unknown>) {
    const id = body.order_id;
    if (typeof id !== 'string' || !UUID.test(id)) return json({ error: 'invalid_order_id' }, 400);
    const [order] = await deps.db.select<Order>('shop_orders', `id=eq.${id}&select=*,shop_order_items(*)`);
    if (!order) return json({ error: 'not_found' }, 404);
    if (order.payment_status !== 'paid' || order.digital || order.fulfillment_status !== 'unfulfilled') return json({ error: 'order_not_eligible', payment_status: order.payment_status, fulfillment_status: order.fulfillment_status }, 409);
    const items = order.shop_order_items;
    if (!items.length || items.some((i) => !slugs.includes(i.product_slug))) return json({ error: 'not_a_wall_art_order' }, 422);
    if (items.some((i) => i.quantity > MAX_QUANTITY)) return json({ error: 'quantity_too_large' }, 422);
    const a = order.shipping_address;
    const parts = (order.shipping_name || order.customer_name || '').trim().split(/\s+/);
    const recipient = parseRecipient({
      firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || parts[0] || '', addressLine1: a?.line1 ?? '', addressLine2: a?.line2 ?? '',
      city: a?.city ?? '', state: a?.state ?? '', postCode: a?.postal_code ?? '', email: order.email ?? '', phone: order.phone ?? '',
    });
    if (!recipient || (a?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);
    const prepared = await preparedFiles(items.map((i) => ({ slug: i.product_slug })));
    if (prepared.problems.length) return json({ error: 'mapping_not_ready', problems: prepared.problems }, 422);
    const availability = await deps.gelato.check([...new Set(items.map((i) => variantBySlug(i.product_slug)!.productUid))]).catch(() => []);

    const claimed = await deps.db.rpc<boolean>('shop_gelato_claim', { p_order: order.id });
    if (!claimed) return json({ error: 'already_claimed_or_not_paid' }, 409);
    const result = await deps.gelato.draft(draftPayload(order.id, order.id,
      items.map((i) => { const f = prepared.files.get(i.product_slug)!; return { itemReferenceId: i.id, productUid: f.v.productUid, quantity: i.quantity, fileUrl: f.url }; }), recipient));
    if (!result.ok) {
      await deps.db.rpc('shop_gelato_record', { p_order: order.id, p_status: 'needs_review', p_error: result.code });
      return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, detail: 'Check Gelato before any retry' }, 502);
    }
    await deps.db.rpc('shop_gelato_record', { p_order: order.id, p_status: 'draft', p_gelato_id: result.id });
    return json({
      ok: true, status: 'draft', gelato_order_id: result.id,
      availability_warning: availability.some((r) => !isAvailable(r)) ? 'Gelato does not report this size as in stock for the US right now; check the draft in Gelato.' : null,
    });
  }

  // ------------------------------------------------------------------------------ Etsy
  const registeredListings = () => deps.db.select<{ listing_id: string }>('shop_etsy_listings', `select=listing_id&product_slug=eq.${PRODUCT_GROUP}`).then((r) => r.map((x) => x.listing_id));
  const etsyRow = async (id: unknown) => {
    const tx = typeof id === 'string' || typeof id === 'number' ? String(id) : '';
    if (!NUM.test(tx)) return null;
    const [row] = await deps.db.select<EtsyWallArtRow>('shop_etsy_wall_art_orders', `transaction_id=eq.${tx}&select=*`);
    return row ?? null;
  };
  const addressProblems = (r: Record<string, string>) =>
    String(r.country ?? '').toUpperCase() !== 'US' ? ['Shipping address is outside the US (Gelato fulfillment here is US only)']
      : !parseRecipient(r) ? ['Shipping address is incomplete (name, street, city, 2-letter state, ZIP)'] : [];

  async function etsyListingRegister(body: Record<string, unknown>, caller: Caller) {
    const id = typeof body.listing_id === 'string' || typeof body.listing_id === 'number' ? String(body.listing_id).trim() : '';
    if (!NUM.test(id)) return json({ error: 'invalid_listing_id' }, 400);
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const listing = await deps.etsy.get<{ listing_id: number; shop_id: number; state: string; title: string; url?: string; type?: string; has_variations?: boolean; tags?: string[]; production_partners?: unknown[]; who_made?: string; is_personalizable?: boolean }>(`listings/${id}`);
    if (String(listing.shop_id) !== await deps.etsy.shopId()) return json({ error: 'listing_not_in_shop' }, 422);
    // Etsy's listing "type" (physical / download / both) isn't always returned, so it alone can't prove a
    // listing is physical. Never register the digital download listing (1045453719) or any non-physical one.
    if (id === DIGITAL_LISTING_ID || (listing.type && listing.type !== 'physical')) return json({ error: 'not_a_physical_listing', type: listing.type ?? null, detail: 'The digital download listing must stay separate.' }, 422);
    const inv = await deps.etsy.get<{ products?: { sku?: string | null; is_deleted?: boolean; property_values: { property_name?: string; values: string[] }[]; offerings: { price: { amount: number; divisor: number }; is_enabled?: boolean }[] }[] }>(`listings/${id}/inventory`);
    const problems: string[] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();
    for (const p of (inv.products ?? []).filter((x) => !x.is_deleted)) {
      const size = p.property_values.find((x) => /size/i.test(x.property_name ?? ''))?.values[0] ?? '';
      const v = (p.sku ? variantBySku(p.sku) : null) ?? variantBySizeText(size);
      if (!v) { problems.push(`Product "${size || p.sku || '?'}" maps to no size`); continue; }
      if (p.sku !== v.sku) warnings.push(`${v.label}: SKU is "${p.sku ?? ''}", expected ${v.sku}`);
      if (size && variantBySizeText(size) !== v) problems.push(`${v.label}: SKU and Size value disagree`);
      const o = p.offerings[0];
      const price = o ? Math.round((o.price.amount / o.price.divisor) * 100) : 0;
      if (price < v.etsyPriceCents) warnings.push(`${v.label}: Etsy price $${(price / 100).toFixed(2)} is below the planned $${(v.etsyPriceCents / 100).toFixed(2)}`);
      seen.add(v.slug);
    }
    for (const v of WALL_ART_VARIANTS) if (!seen.has(v.slug)) warnings.push(`${v.label} is not offered on this listing`);
    if (listing.is_personalizable) warnings.push('Personalization is on; this design has none');
    const check = { problems, warnings, listing: { state: listing.state, title: listing.title, url: listing.url ?? null, tags: listing.tags ?? [], who_made: listing.who_made ?? null, production_partners: listing.production_partners ?? [] } };
    // Only a listing whose every product maps to one of our sizes is registered (orders from it are queued).
    if (problems.length || !seen.size) return json({ ok: false, registered: false, listing_id: id, check }, 422);
    const [existing] = await deps.db.select<{ product_slug: string }>('shop_etsy_listings', `select=product_slug&listing_id=eq.${id}`);
    if (existing && existing.product_slug !== PRODUCT_GROUP) return json({ error: 'listing_registered_to_other_product', product_slug: existing.product_slug }, 409);
    const row = { last_check: check, last_checked_at: new Date().toISOString() };
    if (existing) await deps.update('shop_etsy_listings', `listing_id=eq.${id}`, row);
    else await deps.insert('shop_etsy_listings', { listing_id: id, product_slug: PRODUCT_GROUP, registered_by: caller.kind === 'admin' ? caller.userId : null, ...row });
    return json({ ok: true, registered: true, listing_id: id, check });
  }

  async function etsyImport() {
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const listings = await registeredListings();
    if (!listings.length) return json({ error: 'no_registered_listing' }, 409);
    const receipts = await deps.etsy.receipts();
    const summary = { receipts: receipts.length, queued: 0, ready: 0, held: 0, already_imported: 0, canceled_on_etsy: 0 };
    const open = new Set<string>();
    for (const receipt of receipts) {
      if (receipt.is_paid === false || receipt.is_shipped === true || !NUM.test(String(receipt.receipt_id))) continue;
      open.add(String(receipt.receipt_id));
      for (const t of (receipt.transactions ?? []) as EtsyTx[]) {
        if (t.listing_id == null || !listings.includes(String(t.listing_id))) continue;
        const tx = String(t.transaction_id);
        if (!NUM.test(tx)) continue;
        if (await etsyRow(tx)) { summary.already_imported++; continue; }
        const parsed = parseEtsyWallArt(t);
        const recipient = etsyRecipient(receipt, deps.etsyContactEmail);
        const problems = [...parsed.problems, ...addressProblems(recipient)];
        const status = parsed.variant && !problems.length ? 'ready' : 'needs_review';
        try {
          await deps.insert('shop_etsy_wall_art_orders', {
            transaction_id: tx, receipt_id: String(receipt.receipt_id), listing_id: String(t.listing_id), sku: t.sku ?? null,
            product_slug: parsed.variant?.slug ?? null, quantity: Math.min(parsed.quantity, 20), raw_variations: t.variations ?? [],
            etsy_created_at: receipt.create_timestamp ? new Date(receipt.create_timestamp * 1000).toISOString() : null,
            status, problems, recipient,
          });
        } catch (e) {
          if (/_409$/.test((e as Error).message)) { summary.already_imported++; continue; }
          throw e;
        }
        summary.queued++;
        status === 'ready' ? summary.ready++ : summary.held++;
      }
    }
    // Waiting rows whose receipt is no longer open on Etsy (canceled, refunded or marked shipped): re-read and set aside.
    const waiting = await deps.db.select<EtsyWallArtRow>('shop_etsy_wall_art_orders', 'select=*&status=in.(ready,needs_review)');
    for (const row of waiting.filter((r) => !open.has(r.receipt_id))) {
      const state = await receiptState(row.receipt_id);
      if (state.blocked) {
        await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`,
          { status: 'cancelled', problems: [...row.problems, state.reason], updated_at: new Date().toISOString() });
        summary.canceled_on_etsy++;
      }
    }
    return json({ ok: true, ...summary });
  }

  async function receiptState(receiptId: string): Promise<{ blocked: boolean; reason: string }> {
    const r = await deps.etsy!.get<EtsyReceipt>(`shops/{shop_id}/receipts/${receiptId}`);
    const status = String(r.status ?? '').toLowerCase();
    if (status === 'canceled' || status === 'fully refunded' || status === 'partially refunded' || (r.refunds ?? []).length) return { blocked: true, reason: `Etsy says the order is ${r.status ?? 'refunded'}` };
    if (r.is_paid === false) return { blocked: true, reason: 'Etsy says the order is not paid' };
    if (r.is_shipped === true || status === 'completed') return { blocked: true, reason: 'Etsy says the order was already shipped' };
    return { blocked: false, reason: '' };
  }

  async function etsyApprove(body: Record<string, unknown>, caller: Caller & { kind: 'admin' }) {
    const row = await etsyRow(body.transaction_id);
    if (!row) return json({ error: 'not_found' }, 404);
    if (row.status !== 'ready' || row.draft_id) return json({ error: 'not_ready', status: row.status }, 409);
    const v = row.product_slug ? variantBySlug(row.product_slug) : null;
    if (!v) return json({ error: 'unmapped_variant' }, 422);
    if (row.quantity > MAX_QUANTITY) return json({ error: 'quantity_too_large' }, 422);
    const recipient = parseRecipient(row.recipient);
    if (!recipient || String(row.recipient?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    // Etsy is the source of truth for cancellation: read the receipt again right before the draft.
    const state = await receiptState(row.receipt_id);
    if (state.blocked) {
      await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`, { status: 'cancelled', problems: [...row.problems, state.reason], updated_at: new Date().toISOString() });
      return json({ error: 'etsy_order_not_open', detail: state.reason }, 409);
    }
    const prepared = await preparedFiles([{ slug: v.slug }]);
    if (prepared.problems.length) return json({ error: 'mapping_not_ready', problems: prepared.problems }, 422);
    const [check] = await deps.gelato.check([v.productUid]);
    if (!isAvailable(check)) return json({ error: 'sold_out', stock_status: check.stock_status }, 409);
    const f = prepared.files.get(v.slug)!;

    const claimed = await deps.db.rpc<boolean>('shop_etsy_wall_art_claim', { p_transaction: row.transaction_id, p_user: caller.userId });
    if (!claimed) return json({ error: 'already_approved' }, 409);
    const draftId = deps.newId();
    const reference = `etsy-tx-${row.transaction_id}`;
    try {
      await deps.insert('shop_wall_art_drafts', { id: draftId, kind: 'etsy', reference, product_slug: v.slug, quantity: row.quantity, print_sha256: f.sha256, created_by: caller.userId });
    } catch (e) {
      if (/_409$/.test((e as Error).message)) return json({ error: 'already_approved' }, 409);
      throw e;
    }
    await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}`, { draft_id: draftId, updated_at: new Date().toISOString() });
    const result = await deps.gelato.draft(draftPayload(`omc-${reference}`, 'omc-etsy',
      [{ itemReferenceId: draftId, productUid: v.productUid, quantity: row.quantity, fileUrl: f.url }], recipient));
    const now = new Date().toISOString();
    await deps.update('shop_wall_art_drafts', `id=eq.${draftId}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: now }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: now });
    await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}`, result.ok
      ? { status: 'drafted', gelato_order_id: result.id, updated_at: now }
      : { status: 'failed', error_code: result.code, updated_at: now });
    if (!result.ok) return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, detail: 'Check Gelato before anything else.' }, 502);
    return json({ ok: true, gelato_order_id: result.id, order_type: 'draft', reference: `omc-${reference}` });
  }

  async function overview() {
    const rows = await mappings();
    const products = WALL_ART_VARIANTS.map((v) => {
      const r = rows.find((x) => x.slug === v.slug);
      return { slug: v.slug, label: v.label, sku: v.sku, product_uid: v.productUid, active: r?.active ?? false, cap_remaining: r?.stock ?? 0, price_cents: r?.price_cents ?? null, problems: mappingProblems(r, v) };
    });
    const [status, files, drafts, orders, etsy, listings] = await Promise.all([
      deps.db.select('shop_wall_art_status', 'select=*'),
      deps.db.select('shop_wall_art_print_files', 'select=storage_object_path,product_slug,sha256,master_sha256,page_mm,trim_mm,approved,created_at&order=created_at'),
      deps.db.select('shop_wall_art_drafts', 'select=*&order=created_at.desc&limit=50'),
      deps.db.select<{ id: string }>('shop_orders', `select=id,order_number,created_at,payment_status,fulfillment_status,shipping_name,shipping_address,refunded_cents,shop_order_items!inner(product_slug,quantity),shop_gelato_orders(status,gelato_order_id,error_code)&shop_order_items.product_slug=in.${inSlugs}&payment_status=neq.pending&payment_status=neq.expired&order=created_at.desc&limit=50`),
      deps.db.select('shop_etsy_wall_art_orders', 'select=*&order=imported_at.desc&limit=100'),
      deps.db.select('shop_etsy_listings', `select=*&product_slug=eq.${PRODUCT_GROUP}`),
    ]);
    return json({ ok: true, products, status, files, drafts, orders, etsy_orders: etsy, etsy_listings: listings, etsy_connected: !!deps.etsy });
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
      if (!caller) return json({ error: 'unauthorized_or_forbidden' }, 403);
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const action = body?.action;
      if (action === 'refresh-availability') return json({ ok: true, ...(await refresh()) });
      if (action === 'quote-shipping') return await quoteShipping(body!);
      if (action === 'prepare-print-files') return await preparePrintFiles();
      if (action === 'print-file-links') return await printFileLinks(body!);
      if (action === 'preview-drafts') return await previewDrafts(caller);
      if (action === 'gelato-order') return await gelatoOrder(body!);
      if (action === 'etsy-listing-register') return await etsyListingRegister(body!, caller);
      if (action === 'etsy-listings') return json({ ok: true, listings: await deps.db.select('shop_etsy_listings', `select=*&product_slug=eq.${PRODUCT_GROUP}`) });
      if (caller.kind !== 'admin') return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (action === 'overview') return await overview();
      if (action === 'order-draft') return await orderDraft(body!);
      if (action === 'etsy-import') return await etsyImport();
      if (action === 'etsy-approve') return await etsyApprove(body!, caller);
      if (action === 'etsy-cancel') {
        const row = await etsyRow(body!.transaction_id);
        if (!row) return json({ error: 'not_found' }, 404);
        if (!['needs_review', 'ready', 'failed'].includes(row.status) || row.draft_id) return json({ error: 'not_cancellable', status: row.status }, 409);
        await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`, { status: 'cancelled', updated_at: new Date().toISOString() });
        return json({ ok: true });
      }
      return json({ error: 'invalid_action' }, 400);
    } catch (e) {
      if (e instanceof PrintFileError) return json({ error: 'print_file_check_failed', code: e.message }, 422);
      console.error('shop-wall-art-admin failed', (e as Error).message);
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
