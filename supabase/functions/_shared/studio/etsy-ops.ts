/**
 * Studio ⇄ Etsy operations: the batch-approved DRAFT runner and the shared order importer. Runtime-neutral.
 *
 * Draft runner (one approved batch, one item at a time):
 *   gate (etsyWriteGate) → CLAIM a studio_etsy_listings row (PK design_slug+version: a second run finds it and
 *   stops) → createDraftListing → upload images → updateListingInventory → updateListingPersonalization → 'draft'.
 *   Every step is recorded. A failure after Etsy accepted the listing leaves state 'failed' with the step, and
 *   a request whose outcome is unknown (timeout, 5xx) leaves 'uncertain'. Neither is retried automatically: the
 *   owner checks Etsy first. Nothing here ever sends state=active (publishing stays a manual act in Etsy).
 *
 * Importer: paid, unshipped receipts → one studio_etsy_orders row per transaction on a studio listing.
 *   Insert-once (ignore duplicates, never overwritten); the database also refuses transactions held by the
 *   three legacy Etsy order tables and listings that aren't studio listings. A line whose size, personalization
 *   or address can't be read exactly is stored as 'review' with its problems, never guessed.
 */
import { engineByRef } from './engines.ts';
import { lineById } from './products.ts';
import { generateListing } from './listing.ts';
import { productSlug, sku, type DesignRecord } from './design.ts';
import { buildEtsyDraft, etsyWriteGate, parseTransactionPersonalization, sizeKey, PERSONALIZATION_PROPERTY_ID, type EtsyTemplate, type EtsyVariation } from './etsy-writer.ts';
import { etsyRecipient } from '../wall-art/etsy.ts';
import { mediaStatus, type MediaRow } from './image-plan.ts';
import type { Db } from '../db.ts';

export const ETSY_FALLBACK_EMAIL = 'contact@organizedmomcollective.com';

export interface EtsyWriter {
  scopes(): Promise<{ scopes: string[] }>;
  get<T>(path: string): Promise<T>;
  send<T>(method: 'POST' | 'PUT' | 'PATCH', path: string, body: URLSearchParams | FormData | string): Promise<T>;
  receipts(): Promise<EtsyReceiptLike[]>;
}
export interface OpsDeps {
  db: Db;
  insert(table: string, row: Record<string, unknown>, opts?: { ignoreDuplicates?: boolean }): Promise<unknown[]>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  readAsset(path: string): Promise<Uint8Array | null>;
  etsy: EtsyWriter;
}

export interface EtsyTransactionLike {
  transaction_id: number | string; receipt_id?: number | string; listing_id?: number | string | null; quantity?: number; sku?: string | null;
  price?: { amount: number; divisor: number; currency_code?: string } | null;
  variations?: EtsyVariation[]; product_data?: { property_id?: number; property_name?: string; values?: string[] }[];
}
export interface EtsyReceiptLike {
  receipt_id: number | string; name?: string; first_line?: string; second_line?: string | null; city?: string; state?: string | null; zip?: string; country_iso?: string; buyer_email?: string | null;
  transactions?: EtsyTransactionLike[];
}

interface DesignRow { slug: string; sku_code: string; title: string; collection: string | null; line: string; live_version: number | null; offers: DesignRecord['offers']; listing: DesignRecord['listing'] }
interface VersionRow { design_slug: string; version: number; engine: string; config: DesignRecord['config']; approved_at: string | null }
interface ListingRow { design_slug: string; version: number; listing_id: string | null; state: string }
interface ImageRow { rank: number; storage_path: string; alt_text: string }
/** Appended to the Etsy description when Gemini images are in the set (Etsy asks sellers to disclose AI use). */
export const AI_IMAGE_DISCLOSURE = 'About the photos: the room and detail scenes are AI-generated images made from our exact artwork file and the frame\u2019s real measurements, and checked by hand. One photo is an unedited photo of the actual framed print. Your print is made from the artwork file, never from these images.';

const enc = encodeURIComponent;
/** Only a run Etsy refused outright (4xx, no listing id) may be run again; anything else needs the owner to look in Etsy. */
const retryBlocked = (l: ListingRow) => !(l.state === 'failed' && !l.listing_id);
const record = (d: DesignRow, v: VersionRow): DesignRecord => ({ slug: d.slug, skuCode: d.sku_code, title: d.title, collection: d.collection, engine: v.engine, config: v.config, line: d.line, offers: d.offers, listing: d.listing });

async function load(deps: OpsDeps, slug: string, version: number) {
  const [d] = await deps.db.select<DesignRow>('studio_designs', `slug=eq.${enc(slug)}&select=*`);
  const [v] = await deps.db.select<VersionRow>('studio_design_versions', `design_slug=eq.${enc(slug)}&version=eq.${version}&select=*`);
  return d && v ? { d, v, rec: record(d, v) } : null;
}

/** The exact plan for one design version: what would be sent to Etsy, and every reason it can't be yet. */
export async function draftPlan(deps: OpsDeps, slug: string, version: number, ctx: { template: EtsyTemplate | null; scopes: string[]; batchApproved: boolean }) {
  const x = await load(deps, slug, version);
  if (!x) return { slug, version, problems: ['design version not found'], plan: null, images: [] as ImageRow[] };
  const engine = engineByRef(x.rec.engine), line = lineById(x.rec.line);
  if (!engine || !line) return { slug, version, problems: ['unknown engine or product line'], plan: null, images: [] as ImageRow[] };
  const schema = engine.schema(x.rec.config);
  const copy = generateListing({ title: x.rec.title, brief: x.rec.listing, fields: schema, line, offeredSizes: x.rec.offers.filter((o) => o.offered).map((o) => o.size) });
  // Listing images: the owner-approved media set (Gemini Listing Image Studio), in the chosen order, Etsy JPEGs.
  const media = await deps.db.select<MediaRow & { alt_text: string; etsy: { path: string } }>('studio_media', `design_slug=eq.${enc(slug)}&version=eq.${version}&status=in.(approved,pending)&select=id,slot,source,status,rank,alt_text,etsy`);
  const status = mediaStatus(media);
  const approved = media.filter((m) => m.status === 'approved').sort((a, b) => a.rank! - b.rank!);
  const images: ImageRow[] = approved.map((m, i) => ({ rank: i + 1, storage_path: m.etsy.path, alt_text: m.alt_text }));
  const existing = await deps.db.select<ListingRow>('studio_etsy_listings', `design_slug=eq.${enc(slug)}&version=eq.${version}&select=design_slug,version,listing_id,state`);
  const plan = ctx.template ? buildEtsyDraft(copy, line, x.rec.offers, (s) => sku(x.rec, line, s), schema, ctx.template) : null;
  if (plan && approved.some((m) => m.source === 'gemini')) plan.listing.description = `${plan.listing.description}\n\n${AI_IMAGE_DISCLOSURE}`;
  const problems = etsyWriteGate({
    grantedScopes: ctx.scopes, batchApproved: ctx.batchApproved, designLiveAndApproved: x.d.live_version === version && !!x.v.approved_at,
    template: !!ctx.template, images: images.length, planProblems: [...copy.problems, ...(plan?.problems ?? []), ...status.problems.map((p) => `images: ${p}`)], alreadyCreated: existing.some(retryBlocked),
  });
  // Shown with the plan: the draft can be made, but don't publish it in Etsy until these are cleared.
  return { slug, version, problems, publishBlockers: status.publishBlockers.map((p) => `images: ${p}`), plan, images, copy: { title: copy.etsyTitle, tags: copy.tags } };
}

const isUncertain = (e: unknown) => !(e && typeof e === 'object' && 'status' in e && Number((e as { status: number }).status) >= 400 && Number((e as { status: number }).status) < 500);
const code = (step: string, e: unknown) => `${step}:${e && typeof e === 'object' && 'status' in e ? (e as { status: number }).status : String((e as Error)?.message ?? e).slice(0, 40)}`;

/** Runs one owner-approved batch. Returns a per-item outcome; never publishes. */
export async function runBatch(deps: OpsDeps, batchId: string, by: string) {
  const [batch] = await deps.db.select<{ id: string; items: { slug: string; version: number }[]; approved_at: string | null }>('studio_etsy_batches', `id=eq.${enc(batchId)}&select=*`);
  if (!batch) return { status: 404, body: { error: 'batch_not_found' } };
  if (!batch.approved_at) return { status: 409, body: { error: 'batch_not_approved' } };
  const [settings] = await deps.db.select<{ template: EtsyTemplate | null }>('studio_etsy_settings', 'select=template');
  const scopes = (await deps.etsy.scopes()).scopes;
  const out: { slug: string; version: number; state: string; listingId?: string; problems?: string[]; error?: string }[] = [];
  for (const item of batch.items) {
    const p = await draftPlan(deps, item.slug, item.version, { template: settings?.template ?? null, scopes, batchApproved: true });
    if (p.problems.length || !p.plan) { out.push({ ...item, state: 'refused', problems: p.problems }); continue; }
    const plan = p.plan;
    // Claim first: the primary key makes a second run (or a concurrent one) a no-op for this version.
    const claimed = await deps.insert('studio_etsy_listings', { design_slug: item.slug, version: item.version, batch_id: batch.id, state: 'creating', step: 'claimed',
      questions: plan.personalization?.questions ?? null, sizes: Object.fromEntries((plan.inventory.products as { sku: string; property_values: { values: string[] }[] }[]).map((x) => [sizeKey(x.property_values[0].values[0]), x.sku])), created_by: by }, { ignoreDuplicates: true });
    const row = `design_slug=eq.${enc(item.slug)}&version=eq.${item.version}`;
    if (!claimed.length) {
      // A refused earlier run (failed, no listing) of THIS batch may be re-claimed; nothing else may.
      await deps.update('studio_etsy_listings', `${row}&batch_id=eq.${batch.id}&state=eq.failed&listing_id=is.null`, { state: 'creating', step: 'reclaimed', error_code: null });
      const [now] = await deps.db.select<ListingRow & { step: string }>('studio_etsy_listings', `${row}&select=design_slug,version,listing_id,state,step`);
      if (!now || now.state !== 'creating' || now.step !== 'reclaimed') { out.push({ ...item, state: 'already_claimed' }); continue; }
    }
    let listingId: string | null = null;
    let step = 'listing';
    try {
      const created = await deps.etsy.send<{ listing_id?: number }>('POST', 'shops/{shop_id}/listings', new URLSearchParams(plan.listing));
      if (!created?.listing_id) throw new Error('no_listing_id');
      listingId = String(created.listing_id);
      await deps.update('studio_etsy_listings', row, { listing_id: listingId, step: 'listing' });
      step = 'images';
      for (const img of p.images) {
        const bytes = await deps.readAsset(img.storage_path);
        if (!bytes) throw new Error('image_missing');
        const form = new FormData();
        form.append('image', new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), `${item.slug}-${img.rank}.jpg`);
        form.append('rank', String(img.rank));
        form.append('alt_text', img.alt_text);
        await deps.etsy.send('POST', `shops/{shop_id}/listings/${listingId}/images`, form);
      }
      await deps.update('studio_etsy_listings', row, { step: 'images' });
      step = 'inventory';
      await deps.etsy.send('PUT', `listings/${listingId}/inventory`, JSON.stringify(plan.inventory));
      await deps.update('studio_etsy_listings', row, { step: 'inventory' });
      if (plan.personalization) {
        step = 'personalization';
        await deps.etsy.send('POST', `shops/{shop_id}/listings/${listingId}/personalization${plan.personalization.multiple ? '?supports_multiple_personalization_questions=true' : ''}`,
          JSON.stringify({ personalization_questions: plan.personalization.questions }));
      }
      await deps.update('studio_etsy_listings', row, { state: 'draft', step: 'done', error_code: null });
      out.push({ ...item, state: 'draft', listingId });
    } catch (e) {
      // Before Etsy answered with an id we can't know whether a listing exists: 'uncertain' unless Etsy refused it (4xx).
      const state = listingId || !isUncertain(e) ? 'failed' : 'uncertain';
      await deps.update('studio_etsy_listings', row, { state, step, error_code: code(step, e) });
      out.push({ ...item, state, listingId: listingId ?? undefined, error: code(step, e) });
    }
  }
  return { status: 200, body: { ok: true, items: out } };
}

/** Pulls paid, unshipped receipts and records studio lines once. Legacy listings are left to their own importers. */
export async function importOrders(deps: OpsDeps) {
  const listings = await deps.db.select<ListingRow>('studio_etsy_listings', 'listing_id=not.is.null&select=design_slug,version,listing_id,state');
  const byListing = new Map(listings.map((l) => [l.listing_id!, l]));
  const receipts = await deps.etsy.receipts();
  const designs = new Map<string, Awaited<ReturnType<typeof load>>>();
  const result = { seen: 0, inserted: 0, review: 0, duplicates: 0, refused: [] as string[] };
  for (const r of receipts) {
    for (const t of r.transactions ?? []) {
      const l = t.listing_id != null ? byListing.get(String(t.listing_id)) : undefined;
      if (!l) continue;
      result.seen++;
      const key = `${l.design_slug}@${l.version}`;
      if (!designs.has(key)) designs.set(key, await load(deps, l.design_slug, l.version));
      const x = designs.get(key);
      const problems: string[] = [];
      let size: string | null = null, offerSlug: string | null = null, value: unknown = null;
      const line = x ? lineById(x.rec.line) : null;
      if (!x || !line) problems.push('design version not found');
      else {
        const offered = x.rec.offers.filter((o) => o.offered);
        const bySku = t.sku ? offered.find((o) => sku(x.rec, line, o.size) === t.sku) : undefined;
        const sizeVar = (t.variations ?? []).find((v) => v.property_id !== PERSONALIZATION_PROPERTY_ID && /size/i.test(v.formatted_name ?? ''));
        const byLabel = sizeVar?.formatted_value ? offered.find((o) => o.size === sizeKey(sizeVar.formatted_value!)) : undefined;
        if (bySku && byLabel && bySku.size !== byLabel.size) problems.push('SKU and size variation disagree');
        const o = bySku ?? byLabel;
        if (!o) problems.push('size could not be read exactly');
        else { size = o.size; offerSlug = productSlug(x.rec, line, o.size); }
        const parsed = parseTransactionPersonalization(engineByRef(x.rec.engine)!.schema(x.rec.config), t.variations);
        if (parsed.ok) value = parsed.value; else { problems.push(...parsed.problems); value = { raw: parsed.raw }; }
      }
      const recipient = etsyRecipient(r as never, ETSY_FALLBACK_EMAIL);
      if (!recipient.firstName || !recipient.addressLine1 || !recipient.city || !recipient.postCode || recipient.country !== 'US' || !recipient.state) problems.push('shipping address incomplete or outside the US');
      const qty = Number(t.quantity ?? 1);
      if (!Number.isInteger(qty) || qty < 1 || qty > 20) { result.refused.push(`${t.transaction_id}:quantity`); continue; }
      const cents = t.price && t.price.divisor > 0 && (t.price.currency_code ?? 'USD') === 'USD' ? Math.round((t.price.amount * 100) / t.price.divisor) : null;
      if (!cents) problems.push('price missing or not in USD');
      void size;
      try {
        const rows = await deps.insert('studio_etsy_orders', {
          transaction_id: String(t.transaction_id), receipt_id: String(r.receipt_id), listing_id: l.listing_id, product_slug: offerSlug, design_slug: l.design_slug,
          design_version: l.version, quantity: qty, unit_price_cents: cents, status: problems.length ? 'review' : 'ready', personalization: value, problems, recipient,
        }, { ignoreDuplicates: true });
        if (!rows.length) result.duplicates++; else { result.inserted++; if (problems.length) result.review++; }
      } catch (e) {
        result.refused.push(`${t.transaction_id}:${(e as Error).message.slice(0, 40)}`);
      }
    }
  }
  return result;
}
