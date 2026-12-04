/**
 * POST /functions/v1/shop-wall-art-admin (owner only; Verify JWT off, checks the caller itself)
 * Framed wall art for ANY number of designs (natural wood frame, six sizes). Designs and their sizes live in
 * shop_wall_art_designs / shop_wall_art_variants; the frame (Gelato UID per size) in catalog.ts. Every
 * order item is resolved by its own product slug → design × size; never by UID or size alone.
 *
 * Owner or lookup token (read-only, or writes only to our own tables / private storage / unpaid drafts):
 *   refresh-availability                Gelato US stock + US support, one check per frame UID, fanned out to
 *                                       every design using it. Unfulfillable sizes are paused, resumed later.
 *   quote-shipping { addresses? }       read-only Gelato quotes to sample US homes, per frame size
 *   prepare-print-files { design?, product_slug? }  build production PDFs from valid PDF masters (new version
 *                                       per new master; never overwrites; unapproved until the owner approves)
 *   adopt-file { product_slug }         legacy design (Heaven): copy its pre-system production file, byte for byte,
 *                                       to the next managed version, recorded UNAPPROVED (original untouched)
 *   print-file-links { product_slug, kind }  10-minute links to one variant's master or production file
 *   preview-drafts { product_slug }     one unpaid DO-NOT-SHIP Gelato draft per production file version
 *   gelato-order { gelato_order_id }    read-only status of a draft this tool created
 *   etsy-listings
 *   etsy-listing-check { listing_id, design }  read-only: how each product of an Etsy listing maps to the design's sizes
 *   import-repo-images { design, commit, images: [{ path, alt, caption?, kind?, thumb? }] }
 *                                       set a DRAFT design's gallery from photos committed to this repository under
 *                                       design/wall-art/ at one pinned commit: copied (content-addressed, never
 *                                       overwritten) into the public wall-art-images bucket, in the order given.
 *                                       A signed-in owner may also use it on a design that is on sale or paused.
 *   import-repo-masters { design, commit, files: [{ product_slug, path }] }
 *                                       register a DRAFT design's artwork masters (PDF/SVG) committed under
 *                                       artwork/wall-art/ at one pinned commit: each file goes to private storage
 *                                       under its own hash and through the same checks as master-register. The file
 *                                       name must carry the size (…-12x16….pdf). Approves nothing. A token may also add
 *                                       masters to sizes that aren't on sale (e.g. a new size of a legacy design).
 *                                       Pre-system (legacy) files are never replaced this way.
 * Signed-in owner only:
 *   overview                            designs, sizes, margins, mappings, files, masters, orders, drafts, Etsy
 *   design-save { design }              create a design (six inactive products, disabled mappings) or edit its copy
 *   size-save { product_slug, ... }     offered on/off, price (margin-checked), sales cap, Etsy price
 *   image-upload-url / image-add / image-remove / image-order   public product & lifestyle photos
 *   master-upload-url / master-register vector masters (PDF/SVG) to private storage, validated, never overwritten
 *   approve-file { path, preview_check }  approve a production file: points variant + Gelato mapping at it
 *   set-sales { design, on }            switch a whole design's sales on (only if every launch check passes) or off
 *   publish-site                        trigger the website rebuild now (Cloudflare deploy hook, or GitHub dispatch)
 *   order-draft { order_id }            paid website order → one unpaid Gelato DRAFT (shop_gelato_claim: once, ever)
 *   etsy-listing-register { listing_id, design }  /  etsy-import  /  etsy-approve  /  etsy-cancel
 *
 * Everything sent to Gelato is orderType "draft": nothing is produced or charged until the owner converts it.
 */
import type { Db } from '../db.ts';
import { createDraft, draftPayload, isAvailable, parseRecipient, checkAvailability, type DraftResult, type VariantAvailability } from '../family-values/gelato.ts';
import { parseAddresses, type QuoteAddress, type QuoteResult } from '../house-rules/gelato-quote.ts';
import { ALL_FRAMES, FRAMES, FRAME_SIZE_KEYS, frameCosts, frameSizeFromText, frameUid, isFrameSize, margin, variantsForFrame, type FrameSize } from './catalog.ts';
import {
  ARTWORK_BUCKET, DESIGN_SLUG, LEGACY_PRODUCTION_PATH, SKU_CODE, isManagedPath, launchProblems, mappingProblems, masterPath, productGroup, productionPath,
  toVariants, variantFromSkuOrSize, variantNamingProblems, versionOf,
  type DesignImage, type DesignRow, type MappingRow, type VariantRow, type WallArtVariant,
} from './designs.ts';
import { decodeEtsyText, etsyRecipient, type EtsyReceipt, type EtsyTransaction } from './etsy.ts';
import { inspectMaster, MAX_MASTER_BYTES, sniffKind } from './ingest.ts';
import { BLEED_MM, buildProductionPdf, MM, PrintFileError, sha256Hex, type PdfLib } from './print-file.ts';

export { ARTWORK_BUCKET };
export const IMAGE_BUCKET = 'wall-art-images';
export const DRAFT_FILE_URL_SECONDS = 7 * 24 * 3600;
export const LINK_SECONDS = 600;
export const MAX_QUANTITY = 5;
export const MAX_IMAGES = 12;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Photos the owner committed for a design: design/wall-art/<folder>/<file>.jpg|png|webp (lowercase, no dots or slashes beyond these). */
export const REPO_IMAGE_PATH = /^design\/wall-art\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\.(jpg|png|webp)$/;
export const COMMIT_SHA = /^[0-9a-f]{40}$/;
/** Artwork masters the owner committed: artwork/wall-art/<folder>/<file>.pdf|svg (copied to private storage, then removed from the tree). */
export const REPO_ARTWORK_PATH = /^artwork\/wall-art\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\.(pdf|svg)$/;
export const MAX_REPO_MASTERS = 24;
const IMAGE_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUM = /^\d{1,20}$/;
const SHA = /^[0-9a-f]{64}$/;
/** The existing digital-download listing of Family Definition. It stays separate and is never registered here. */
export const DIGITAL_LISTING_ID = '1045453719';

export type Caller = { kind: 'admin'; userId: string } | { kind: 'token' };

export interface WallArtAdminDeps {
  authorize(req: Request): Promise<Caller | null>;
  allowedOrigins?: string[];
  db: Db;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  storage: {
    download(path: string, bucket?: string): Promise<Uint8Array>;
    /** Uploads without overwriting; resolves false when the object already exists. Default: private print files (PDF). */
    upload(path: string, bytes: Uint8Array, opts?: { bucket?: string; contentType?: string }): Promise<boolean>;
    sign(path: string, seconds: number): Promise<string>;
    /** A one-time URL the browser PUTs a file to (never overwrites). */
    signUpload?(path: string, bucket: string): Promise<string>;
    publicUrl?(path: string, bucket: string): string;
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
  /**
   * Reads one file of THIS repository at a pinned commit (raw.githubusercontent.com, fixed origin). Only paths that
   * pass REPO_IMAGE_PATH or REPO_ARTWORK_PATH are ever requested, so callers can't make the function fetch anything else.
   */
  repoFile?(commit: string, path: string): Promise<Uint8Array>;
  /** Cloudflare Pages deploy hook (rebuilds the static site so a design's page, shop card and sitemap entry appear). */
  publishSite?(): Promise<boolean>;
}

class ImportError extends Error { constructor(code: string, readonly path: string) { super(code); } }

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

/** "You Belong Here Framed Wall Art" → "You Belong Here"; "…Framed Wall Art, Literary Edition" → "You Belong Here, Literary Edition". */
export const artworkName = (title: string) => title.replace(/\s+framed wall art(?=,|$)/i, '').trim();

export interface EtsyWallArtRow {
  transaction_id: string; receipt_id: string; listing_id: string | null; sku: string | null; product_slug: string | null;
  quantity: number; status: string; problems: string[]; recipient: Record<string, string> | null; draft_id: string | null;
}

/** Which size of THIS design an Etsy transaction is: the SKU first, then the "Size" variation text, both scoped to the design. */
export function parseEtsyWallArt(t: EtsyTransaction, variants: readonly WallArtVariant[], group: string): { variant: WallArtVariant | null; quantity: number; problems: string[] } {
  const problems: string[] = [];
  const sizeText = (t.variations ?? []).map((v) => decodeEtsyText(`${v.formatted_name ?? ''}: ${v.formatted_value ?? ''}`)).find((s) => /size/i.test(s)) ?? '';
  const size = sizeText ? frameSizeFromText(sizeText.split(':').slice(1).join(':')) : null;
  const { bySku, bySize, foreignSku } = variantFromSkuOrSize(variants, group, t.sku, size);
  if (foreignSku) problems.push(`SKU ${t.sku} belongs to another design than this listing's`);
  if (bySku && bySize && bySku !== bySize) problems.push(`SKU ${t.sku} and the Size variation (${sizeText}) disagree`);
  const variant = foreignSku ? null : bySku ?? bySize;
  if (!variant && !foreignSku) problems.push(`Size not recognized (SKU ${t.sku || 'none'}, variation "${sizeText || 'none'}")`);
  if (variant && !variant.productionPath) problems.push(`${variant.label} has no approved production file`);
  const frame = (t.variations ?? []).find((v) => /frame|finish|color|colour/i.test(v.formatted_name ?? ''));
  if (frame && !/natural|wood|oak/i.test(decodeEtsyText(frame.formatted_value ?? ''))) problems.push(`Frame "${decodeEtsyText(frame.formatted_value ?? '')}" is not offered (natural wood only)`);
  const quantity = Number.isInteger(t.quantity) && (t.quantity as number) > 0 ? t.quantity as number : 1;
  if (quantity > MAX_QUANTITY) problems.push(`Quantity ${quantity} is above ${MAX_QUANTITY}: check with the buyer first`);
  return { variant, quantity, problems };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const nowIso = () => new Date().toISOString();
const inList = (xs: string[]) => `(${xs.map((x) => `"${x}"`).join(',')})`;

export function createWallArtAdminHandler(deps: WallArtAdminDeps) {
  // ---------------------------------------------------------------------------------- loading
  async function load() {
    const [designs, rows] = await Promise.all([
      deps.db.select<DesignRow>('shop_wall_art_designs', 'select=*&order=created_at'),
      deps.db.select<VariantRow>('shop_wall_art_variants', 'select=*'),
    ]);
    return { designs, rows, variants: toVariants(designs, rows) };
  }

  async function mappings(slugs: string[]): Promise<(MappingRow & { id: string; active: boolean; stock: number })[]> {
    if (!slugs.length) return [];
    const rows = await deps.db.select<{ id: string; slug: string; active: boolean; stock: number; price_cents: number; shop_gelato_products: { product_uid: string; storage_object_path: string | null; enabled: boolean } | null }>(
      'shop_products', `select=id,slug,active,stock,price_cents,shop_gelato_products(product_uid,storage_object_path,enabled)&slug=in.${inList(slugs)}`);
    return rows.map((r) => ({ id: r.id, slug: r.slug, active: r.active, stock: r.stock, price_cents: r.price_cents,
      product_uid: r.shop_gelato_products?.product_uid ?? null, storage_object_path: r.shop_gelato_products?.storage_object_path ?? null, enabled: r.shop_gelato_products?.enabled ?? null }));
  }

  async function approvedPaths(slugs: string[]) {
    if (!slugs.length) return new Map<string, string>();
    const rows = await deps.db.select<{ storage_object_path: string; sha256: string }>('shop_wall_art_print_files', `select=storage_object_path,sha256&product_slug=in.${inList(slugs)}&approved=eq.true`);
    return new Map(rows.map((r) => [r.storage_object_path, r.sha256]));
  }

  const findVariant = (variants: WallArtVariant[], slug: unknown) => (typeof slug === 'string' ? variants.find((v) => v.slug === slug) ?? null : null);

  // ----------------------------------------------------------------------------- availability
  async function refresh() {
    const { variants } = await load();
    const uids = [...new Set(variants.map((v) => v.productUid))];
    const results = uids.length ? await deps.gelato.check(uids) : [];
    // One Gelato answer per physical frame, applied to EVERY design that uses it.
    const rows = results.flatMap((r) => variantsForFrame(variants, r.product_uid).map((v) => ({ ...r, slug: v.slug, design: v.design, available: isAvailable(r) })));
    const applied = rows.length ? await deps.db.rpc('shop_wall_art_record_availability', { p: rows.map((r) => ({ slug: r.slug, stock_status: r.stock_status, us_supported: r.us_supported, error: r.error })) }) : [];
    return { variants: rows, frames: results, applied };
  }

  async function quoteShipping(body: Record<string, unknown>) {
    const addresses = parseAddresses(body.addresses);
    if (!addresses) return json({ error: 'invalid_addresses' }, 400);
    const quotes = [];
    for (const f of FRAMES) {
      const results = await Promise.all(addresses.map((a) => deps.gelato.quote(frameUid(f), a)));
      quotes.push(...results.map((r) => ({ ...r, size: f.size })));
    }
    return json({ ok: true, quotes });
  }

  // ------------------------------------------------------------------------------ print files
  async function preparePrintFiles(body: Record<string, unknown>) {
    const { designs, variants } = await load();
    const targets = variants.filter((v) => (body.product_slug ? v.slug === body.product_slug : body.design ? v.design === body.design : true) && v.masterPath && /\.pdf$/i.test(v.masterPath));
    if (!targets.length) return json({ error: 'no_pdf_master', detail: 'Upload and validate a PDF master for the size first.' }, 409);
    const out = [];
    for (const v of targets) {
      const d = designs.find((x) => x.slug === v.design)!;
      const master = await deps.storage.download(v.masterPath!);
      let file;
      try {
        file = await buildProductionPdf(deps.pdfLib, master, { label: v.label, trimMm: v.trimMm, title: artworkName(d.title), background: d.background });
      } catch (e) {
        if (e instanceof PrintFileError) { out.push({ slug: v.slug, error: 'print_file_check_failed', code: e.message }); continue; }
        throw e;
      }
      const existing = await deps.db.select<{ storage_object_path: string; sha256: string }>('shop_wall_art_print_files', `select=storage_object_path,sha256&product_slug=eq.${v.slug}`);
      const same = existing.find((x) => x.sha256 === file.sha256);
      if (same) { out.push({ slug: v.slug, path: same.storage_object_path, already_stored: true, sha256: file.sha256 }); continue; }
      const version = Math.max(0, ...existing.map((x) => versionOf(x.storage_object_path))) + 1;
      const path = productionPath(v.design, v.slug, version);
      const uploaded = await deps.storage.upload(path, file.bytes);
      if (!uploaded) { out.push({ slug: v.slug, error: 'version_exists_with_other_bytes', detail: 'Another file holds this version; nothing was overwritten.' }); continue; }
      await deps.insert('shop_wall_art_print_files', {
        storage_object_path: path, product_slug: v.slug, design_slug: v.design, master_path: v.masterPath, master_sha256: file.masterSha256,
        sha256: file.sha256, byte_size: file.bytes.length, page_mm: file.pageMm, trim_mm: file.trimMm, bleed_mm: file.bleedMm,
        master_mm: file.masterMm, scale: file.scale, mode: file.mode,
      });
      out.push({ slug: v.slug, path, uploaded, version, sha256: file.sha256, master_sha256: file.masterSha256, bytes: file.bytes.length,
        page_mm: file.pageMm, trim_mm: file.trimMm, master_mm: file.masterMm, scale: file.scale, aspect_diff: file.aspectDiff, mode: file.mode });
    }
    return json({ ok: out.every((x) => !('error' in x)), files: out });
  }

  async function printFileLinks(body: Record<string, unknown>) {
    const { variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    let path: string | null = null;
    if (body.kind === 'master') path = v.masterPath;
    else if (body.kind === 'production') path = v.productionPath;
    else if (typeof body.path === 'string') {
      // a specific unapproved version of THIS variant (for checking before approval)
      const [pf] = await deps.db.select<{ storage_object_path: string }>('shop_wall_art_print_files', `select=storage_object_path&storage_object_path=eq.${encodeURIComponent(body.path)}&product_slug=eq.${v.slug}`);
      const [m] = pf ? [] : await deps.db.select<{ storage_object_path: string }>('shop_wall_art_masters', `select=storage_object_path&storage_object_path=eq.${encodeURIComponent(body.path)}&design_slug=eq.${v.design}&size=eq.${v.size}`);
      path = pf?.storage_object_path ?? m?.storage_object_path ?? null;
    }
    if (!path) return json({ error: 'no_file' }, 404);
    return json({ ok: true, expires_in: LINK_SECONDS, path, url: await deps.storage.sign(path, LINK_SECONDS) });
  }

  /** Signed links for a draft, after checking each live mapping agrees with its variant and its file is approved. */
  async function preparedFiles(items: { slug: string }[], variants: WallArtVariant[], requireApproved = true) {
    const rows = await mappings([...new Set(items.map((i) => i.slug))]);
    const approved = await approvedPaths([...new Set(items.map((i) => i.slug))]);
    const problems: string[] = [];
    const files = new Map<string, { v: WallArtVariant; url: string; sha256: string | null }>();
    for (const { slug } of items) {
      const v = variants.find((x) => x.slug === slug);
      if (!v) { problems.push(`${slug}: not a wall art product`); continue; }
      if (files.has(slug)) continue;
      problems.push(...mappingProblems(rows.find((r) => r.slug === slug), v));
      const sha = v.productionPath ? approved.get(v.productionPath) : undefined;
      if (requireApproved && !sha) { problems.push(`${slug}: production file not generated or not approved`); continue; }
      files.set(slug, { v, url: '', sha256: sha ?? null });
    }
    if (problems.length) return { problems, files };
    for (const f of files.values()) f.url = await deps.storage.sign(f.v.productionPath!, DRAFT_FILE_URL_SECONDS);
    return { problems, files };
  }

  /** One DO-NOT-SHIP draft per production file version (approved or not: checking Gelato's preview is part of approving). */
  async function previewDrafts(body: Record<string, unknown>, caller: Caller) {
    const { variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    const path = typeof body.path === 'string' ? body.path : v.productionPath;
    const [pf] = path ? await deps.db.select<{ storage_object_path: string; sha256: string }>('shop_wall_art_print_files', `select=storage_object_path,sha256&storage_object_path=eq.${encodeURIComponent(path)}&product_slug=eq.${v.slug}`) : [];
    if (!pf) return json({ error: 'no_production_file' }, 404);
    const reference = `preview-${v.slug}-v${versionOf(pf.storage_object_path)}`;
    const [existing] = await deps.db.select<{ gelato_order_id: string | null; status: string }>('shop_wall_art_drafts', `select=gelato_order_id,status&reference=eq.${reference}`);
    if (existing) return json({ ok: true, skipped: 'already_created', ...existing });
    const id = deps.newId();
    await deps.insert('shop_wall_art_drafts', { id, kind: 'preview', reference, product_slug: v.slug, quantity: 1, print_sha256: pf.sha256, created_by: caller.kind === 'admin' ? caller.userId : null });
    const url = await deps.storage.sign(pf.storage_object_path, DRAFT_FILE_URL_SECONDS);
    const result = await deps.gelato.draft(draftPayload(`omc-${reference}-${id.slice(0, 8)}`, 'omc-print-preview',
      [{ itemReferenceId: id, productUid: v.productUid, quantity: 1, fileUrl: url }], PREVIEW_RECIPIENT));
    await deps.update('shop_wall_art_drafts', `id=eq.${id}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: nowIso() }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: nowIso() });
    return result.ok ? json({ ok: true, order_type: 'draft', gelato_order_id: result.id, reference }) : json({ error: result.code }, 502);
  }

  async function gelatoOrder(body: Record<string, unknown>) {
    const id = typeof body.gelato_order_id === 'string' ? body.gelato_order_id : '';
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return json({ error: 'invalid_gelato_order_id' }, 400);
    const known = (await deps.db.select('shop_wall_art_drafts', `select=id&gelato_order_id=eq.${id}`)).length
      || (await deps.db.select('shop_gelato_orders', `select=order_id&gelato_order_id=eq.${id}`)).length;
    if (!known) return json({ error: 'unknown_gelato_order' }, 404);
    return json({ ok: true, order: await deps.gelato.order(id) });
  }

  // ----------------------------------------------------------------------------- design editing
  async function designSave(body: Record<string, unknown>) {
    const input = (body.design ?? {}) as Record<string, unknown>;
    const { designs } = await load();
    const slug = str(input.slug, 60).toLowerCase();
    const existing = designs.find((d) => d.slug === slug);
    const details = Array.isArray(input.details) ? input.details.map((x) => str(x, 160)).filter(Boolean).slice(0, 10) : [];
    const fields = {
      title: str(input.title, 120), collection: str(input.collection, 80) || null, description: str(input.description, 600),
      story: str(input.story, 2000) || null, details, seo_title: str(input.seo_title, 70) || null, seo_description: str(input.seo_description, 170) || null,
      background: input.background === 'full-bleed' ? 'full-bleed' : 'white', attribution: str(input.attribution, 200) || null,
    };
    if (fields.title.length < 3) return json({ error: 'title_required' }, 400);
    if (existing) {
      if (existing.legacy_page) return json({ error: 'legacy_design', detail: 'This design has its own hand-built page; edit it in code.' }, 409);
      // A background change would change how existing masters are built: only before anything is approved.
      if (fields.background !== existing.background && (await approvedPaths((await load()).rows.filter((r) => r.design_slug === slug).map((r) => r.product_slug))).size) {
        return json({ error: 'background_locked', detail: 'Production files are approved; upload new masters as a new design version instead.' }, 409);
      }
      await deps.update('shop_wall_art_designs', `slug=eq.${slug}`, { ...fields, updated_at: nowIso() });
      return json({ ok: true, slug, created: false });
    }
    if (!DESIGN_SLUG.test(slug)) return json({ error: 'invalid_slug', detail: 'Lowercase words joined by hyphens, e.g. you-belong-here.' }, 400);
    const code = str(input.sku_code, 8).toUpperCase();
    if (!SKU_CODE.test(code)) return json({ error: 'invalid_sku_code', detail: '2–8 capital letters or digits, e.g. YBH.' }, 400);
    if (designs.some((d) => d.sku_code === code)) return json({ error: 'sku_code_taken' }, 409);
    const taken = await deps.db.select<{ slug: string }>('shop_products', `select=slug&slug=like.${productGroup(slug)}-*`);
    if (taken.length) return json({ error: 'product_slugs_taken', slugs: taken.map((t) => t.slug) }, 409);
    // One transaction: the design, six inactive products (stock 0), their variants and DISABLED Gelato mappings.
    await deps.db.rpc('shop_wall_art_create_design', { p: {
      slug, sku_code: code, artwork_name: artworkName(fields.title), ...fields,
      sizes: FRAMES.map((f) => ({ size: f.size, label: f.label, uid: frameUid(f), price_cents: f.defaultPriceCents, etsy_price_cents: f.defaultEtsyPriceCents,
        paper: `Paper ${f.trimMm.w / 10} × ${f.trimMm.h / 10} cm (about ${f.label})` })),
    } });
    return json({ ok: true, slug, created: true });
  }

  async function sizeSave(body: Record<string, unknown>) {
    const { designs, variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    const d = designs.find((x) => x.slug === v.design)!;
    const productPatch: Record<string, unknown> = {};
    const variantPatch: Record<string, unknown> = {};
    const warnings: string[] = [];
    if (body.price_cents !== undefined) {
      const price = Number(body.price_cents);
      if (!Number.isInteger(price) || price < 1000 || price > 100000) return json({ error: 'invalid_price' }, 400);
      const m = margin(price, frameCosts(v.frame, v.frameLine));
      if (m.status === 'refused') return json({ error: 'price_below_margin_floor', margin: m }, 422);
      if (m.status === 'below_target') warnings.push(`Contribution ${(m.margin * 100).toFixed(1)} % is below the 30 % target`);
      productPatch.price_cents = price;
    }
    if (body.stock !== undefined) {
      const stock = Number(body.stock);
      if (!Number.isInteger(stock) || stock < 0 || stock > 1000) return json({ error: 'invalid_stock' }, 400);
      productPatch.stock = stock;
    }
    if (body.etsy_price_cents !== undefined) {
      const e = body.etsy_price_cents === null ? null : Number(body.etsy_price_cents);
      if (e !== null && (!Number.isInteger(e) || e < 1000 || e > 100000)) return json({ error: 'invalid_etsy_price' }, 400);
      variantPatch.etsy_price_cents = e;
    }
    if (body.offered !== undefined) {
      if (d.legacy_page) return json({ error: 'legacy_design', detail: `${d.title} has a hand-built page: its sizes are switched on and off in Products & stock.` }, 409);
      variantPatch.offered = body.offered === true;
      // A size switched off stops selling at once.
      if (body.offered !== true) productPatch.active = false;
    }
    if (Object.keys(productPatch).length) await deps.update('shop_products', `slug=eq.${v.slug}`, { ...productPatch, updated_at: nowIso() });
    if (Object.keys(variantPatch).length) await deps.update('shop_wall_art_variants', `product_slug=eq.${v.slug}`, { ...variantPatch, updated_at: nowIso() });
    return json({ ok: true, warnings });
  }

  // --------------------------------------------------------------------------------- images
  async function imageUploadUrl(body: Record<string, unknown>) {
    const { designs } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d || d.legacy_page) return json({ error: 'unknown_design' }, 404);
    const ext = ({ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' } as Record<string, string>)[String(body.content_type)];
    if (!ext) return json({ error: 'jpeg_webp_or_png_only' }, 400);
    if (!deps.storage.signUpload) return json({ error: 'uploads_not_configured' }, 503);
    const path = `${d.slug}/${deps.newId()}.${ext}`;
    return json({ ok: true, path, upload_url: await deps.storage.signUpload(path, IMAGE_BUCKET) });
  }

  const sniffImage = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'webp' : null);

  async function imageAdd(body: Record<string, unknown>) {
    const { designs } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d || d.legacy_page) return json({ error: 'unknown_design' }, 404);
    const path = str(body.path, 200);
    if (!new RegExp(`^${d.slug}/[0-9a-f-]{36}\\.(jpg|webp|png)$`).test(path)) return json({ error: 'invalid_path' }, 400);
    const alt = str(body.alt, 200);
    if (alt.length < 8) return json({ error: 'alt_text_required', detail: 'Describe the photo for screen readers and Pinterest (8+ characters).' }, 400);
    if (d.images.length >= MAX_IMAGES) return json({ error: 'too_many_images' }, 409);
    const bytes = await deps.storage.download(path, IMAGE_BUCKET);
    if (bytes.length > MAX_IMAGE_BYTES) return json({ error: 'image_too_large' }, 422);
    if (sniffImage(bytes) !== path.split('.').pop()) return json({ error: 'not_an_image' }, 422);
    if (!deps.storage.publicUrl) return json({ error: 'uploads_not_configured' }, 503);
    const kind = ['product', 'lifestyle', 'detail'].includes(String(body.kind)) ? String(body.kind) as DesignImage['kind'] : 'lifestyle';
    const image: DesignImage = { src: deps.storage.publicUrl(path, IMAGE_BUCKET), alt, caption: str(body.caption, 120) || undefined, kind };
    await deps.update('shop_wall_art_designs', `slug=eq.${d.slug}`, { images: [...d.images, image], updated_at: nowIso() });
    return json({ ok: true, image });
  }

  /** Copies committed photos into the public bucket and makes them the design's gallery, in order (see header). */
  async function importRepoImages(body: Record<string, unknown>, caller: Caller) {
    const { designs, variants } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d || d.legacy_page) return json({ error: 'unknown_design' }, 404);
    if (caller.kind === 'token' && d.status !== 'draft') return json({ error: 'draft_only', detail: 'Change the photos of a design on sale from /admin/wall-art.' }, 403);
    if (!deps.repoFile || !deps.storage.publicUrl) return json({ error: 'uploads_not_configured' }, 503);
    const commit = str(body.commit, 40);
    if (!COMMIT_SHA.test(commit)) return json({ error: 'invalid_commit', detail: 'A full 40-character commit SHA.' }, 400);
    const list = Array.isArray(body.images) ? body.images as Record<string, unknown>[] : [];
    if (!list.length || list.length > MAX_IMAGES) return json({ error: 'invalid_images', detail: `1–${MAX_IMAGES} photos.` }, 400);
    for (const [i, x] of list.entries()) {
      if (!REPO_IMAGE_PATH.test(str(x?.path, 200)) || (x.thumb !== undefined && !REPO_IMAGE_PATH.test(str(x.thumb, 200)))) return json({ error: 'invalid_path', index: i }, 400);
      if (str(x.alt, 200).length < 8) return json({ error: 'alt_text_required', index: i }, 400);
    }
    const copied = new Map<string, string>();
    const copy = async (path: string) => {
      if (copied.has(path)) return copied.get(path)!;
      const bytes = await deps.repoFile!(commit, path);
      const ext = path.split('.').pop()!;
      if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new ImportError('image_size', path);
      if (sniffImage(bytes) !== ext) throw new ImportError('not_an_image', path);
      const dest = `${d.slug}/${(await sha256Hex(bytes)).slice(0, 16)}.${ext}`;
      await deps.storage.upload(dest, bytes, { bucket: IMAGE_BUCKET, contentType: IMAGE_TYPES[ext] }); // false = already there (same bytes)
      const url = deps.storage.publicUrl!(dest, IMAGE_BUCKET);
      copied.set(path, url);
      return url;
    };
    const images: DesignImage[] = [];
    try {
      for (const x of list) {
        const kind = ['product', 'lifestyle', 'detail'].includes(String(x.kind)) ? String(x.kind) as DesignImage['kind'] : 'lifestyle';
        const image: DesignImage = { src: await copy(str(x.path, 200)), alt: str(x.alt, 200), kind };
        const caption = str(x.caption, 120);
        if (caption) image.caption = caption;
        if (x.thumb !== undefined) image.thumb = await copy(str(x.thumb, 200));
        images.push(image);
      }
    } catch (e) {
      if (e instanceof ImportError) return json({ error: e.message, path: e.path }, 422);
      throw e;
    }
    await deps.update('shop_wall_art_designs', `slug=eq.${d.slug}`, { images, updated_at: nowIso() });
    // Checkout and order history show the product's own image: the first photo's square version, for this design's sizes only.
    const card = [{ src: images[0].thumb ?? images[0].src, alt: images[0].alt }];
    const slugs = variants.filter((v) => v.design === d.slug).map((v) => v.slug);
    if (slugs.length) await deps.update('shop_products', `slug=in.${inList(slugs)}`, { images: card, updated_at: nowIso() });
    return json({ ok: true, commit, images, product_image: card[0] });
  }

  async function imageEdit(body: Record<string, unknown>, action: 'image-remove' | 'image-order') {
    const { designs } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d || d.legacy_page) return json({ error: 'unknown_design' }, 404);
    let images = d.images;
    if (action === 'image-remove') images = images.filter((i) => i.src !== body.src);
    else {
      const order = Array.isArray(body.srcs) ? body.srcs.map(String) : [];
      if (order.length !== images.length || !images.every((i) => order.includes(i.src))) return json({ error: 'order_must_list_every_image' }, 400);
      images = order.map((s) => images.find((i) => i.src === s)!);
    }
    // Removing the last photo of a design on sale would leave a page without a picture.
    if (!images.length && d.status === 'active') return json({ error: 'design_on_sale_needs_a_photo' }, 409);
    await deps.update('shop_wall_art_designs', `slug=eq.${d.slug}`, { images, updated_at: nowIso() });
    return json({ ok: true, images });
  }

  // --------------------------------------------------------------------------------- masters
  async function masterUploadUrl(body: Record<string, unknown>) {
    const { variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    const kind = body.kind === 'svg' ? 'svg' : body.kind === 'pdf' ? 'pdf' : null;
    const sha = str(body.sha256, 64).toLowerCase();
    if (!kind || !SHA.test(sha)) return json({ error: 'kind_and_sha256_required' }, 400);
    const path = masterPath(v.design, v.size, sha, kind);
    const [known] = await deps.db.select<{ storage_object_path: string }>('shop_wall_art_masters', `select=storage_object_path&storage_object_path=eq.${encodeURIComponent(path)}`);
    if (known) return json({ ok: true, path, already_registered: true });
    if (!deps.storage.signUpload) return json({ error: 'uploads_not_configured' }, 503);
    return json({ ok: true, path, upload_url: await deps.storage.signUpload(path, ARTWORK_BUCKET) });
  }

  /** Validates stored master bytes and records them; a valid PDF becomes the size's production source. Shared by master-register and import-repo-masters. */
  async function recordMaster(v: WallArtVariant, d: DesignRow, path: string, bytes: Uint8Array, originalName: string | null, userId: string | null) {
    const sha = await sha256Hex(bytes);
    // The path names the file's own hash: what was uploaded is what was announced, and nothing can be swapped later.
    if (!path.includes(`-${sha.slice(0, 12)}.`)) return { error: 'hash_mismatch', status: 422 } as const;
    const kind = sniffKind(bytes);
    if (!kind || !path.endsWith(`.${kind}`)) return { error: 'file_type_mismatch', status: 422 } as const;
    const report = await inspectMaster(deps.pdfLib, bytes, { label: v.label, trimMm: v.trimMm, background: d.background });
    await deps.insert('shop_wall_art_masters', {
      storage_object_path: path, design_slug: v.design, size: v.size, kind, sha256: sha, byte_size: bytes.length, ok: report.ok, report,
      original_name: originalName, uploaded_by: userId,
    });
    // A valid PDF becomes the size's production source; the original stays as uploaded, forever.
    if (report.ok && kind === 'pdf') await deps.update('shop_wall_art_variants', `product_slug=eq.${v.slug}`, { master_path: path, updated_at: nowIso() });
    return { ok: report.ok, path, sha256: sha, report, used_for_production: report.ok && kind === 'pdf' };
  }

  const knownMaster = async (path: string) =>
    (await deps.db.select<{ ok: boolean; report: unknown; sha256: string }>('shop_wall_art_masters', `select=ok,report,sha256&storage_object_path=eq.${encodeURIComponent(path)}`))[0];

  async function masterRegister(body: Record<string, unknown>, caller: Caller & { kind: 'admin' }) {
    const { designs, variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    const d = designs.find((x) => x.slug === v.design)!;
    const path = str(body.path, 200);
    if (!isManagedPath(path) || !path.startsWith(`wall-art/${v.design}/masters/${v.size}-`)) return json({ error: 'path_not_for_this_size' }, 400);
    const known = await knownMaster(path);
    if (known) return json({ ok: known.ok, path, report: known.report, already_registered: true });
    const r = await recordMaster(v, d, path, await deps.storage.download(path), str(body.original_name, 200) || null, caller.userId);
    return 'error' in r ? json({ error: r.error }, r.status) : json(r);
  }

  /**
   * Artwork masters committed to this repository enter private storage (see header). The size comes from the product
   * named for each file and must also appear in its file name, so a file can't land on the wrong size. Nothing is
   * approved: production files are built, previewed and approved separately.
   */
  async function importRepoMasters(body: Record<string, unknown>, caller: Caller) {
    const { designs, variants } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d) return json({ error: 'unknown_design' }, 404);
    if (!deps.repoFile) return json({ error: 'uploads_not_configured' }, 503);
    const commit = str(body.commit, 40);
    if (!COMMIT_SHA.test(commit)) return json({ error: 'invalid_commit', detail: 'A full 40-character commit SHA.' }, 400);
    const list = Array.isArray(body.files) ? body.files as Record<string, unknown>[] : [];
    if (!list.length || list.length > MAX_REPO_MASTERS) return json({ error: 'invalid_files', detail: `1–${MAX_REPO_MASTERS} files.` }, 400);
    const plan: { v: WallArtVariant; path: string }[] = [];
    const pdfSizes = new Set<string>();
    for (const [i, x] of list.entries()) {
      const path = str(x?.path, 200);
      const v = variants.find((y) => y.slug === x?.product_slug && y.design === d.slug);
      if (!v) return json({ error: 'product_not_in_design', index: i }, 400);
      if (!REPO_ARTWORK_PATH.test(path)) return json({ error: 'invalid_path', index: i }, 400);
      const file = path.split('/').pop()!;
      if (!new RegExp(`-${v.size}[-.]`).test(file) || FRAME_SIZE_KEYS.some((s) => s !== v.size && new RegExp(`-${s}[-.]`).test(file))) return json({ error: 'file_name_not_this_size', index: i, size: v.size }, 400);
      if (file.endsWith('.pdf')) {
        if (pdfSizes.has(v.size)) return json({ error: 'two_pdfs_for_one_size', index: i, size: v.size }, 400);
        pdfSizes.add(v.size);
      }
      // A legacy design (Heaven) gains managed sizes this way; its pre-system files are never replaced by an import.
      if (d.legacy_page && v.productionPath && LEGACY_PRODUCTION_PATH.test(v.productionPath)) return json({ error: 'legacy_file_size', index: i, detail: 'This size sells a pre-system file: adopt it instead.' }, 409);
      plan.push({ v, path });
    }
    // A lookup token may add masters only where nothing is on sale: a draft design, or sizes whose products are inactive
    // (a new size of a design on sale). Masters approve nothing either way.
    if (caller.kind === 'token' && d.status !== 'draft') {
      const live = (await mappings(plan.map((x) => x.v.slug))).filter((m) => m.active);
      if (live.length || plan.some((x) => x.v.productionPath)) return json({ error: 'draft_only', detail: 'Upload masters for a size on sale from /admin/wall-art.' }, 403);
    }
    const out = [];
    for (const { v, path: repoPath } of plan) {
      const bytes = await deps.repoFile(commit, repoPath);
      const kind = sniffKind(bytes);
      if (!bytes.length || bytes.length > MAX_MASTER_BYTES) { out.push({ slug: v.slug, repo_path: repoPath, error: 'file_size' }); continue; }
      if (!kind || !repoPath.endsWith(`.${kind}`)) { out.push({ slug: v.slug, repo_path: repoPath, error: 'file_type_mismatch' }); continue; }
      const sha = await sha256Hex(bytes);
      const path = masterPath(v.design, v.size, sha, kind);
      const known = await knownMaster(path);
      if (known) { out.push({ slug: v.slug, repo_path: repoPath, path, sha256: sha, ok: known.ok, already_registered: true }); continue; }
      if (!await deps.storage.upload(path, bytes, { contentType: kind === 'pdf' ? 'application/pdf' : 'image/svg+xml' })) {
        // Already stored without a record (an interrupted earlier import): use it only if it is these exact bytes.
        if (await sha256Hex(await deps.storage.download(path)) !== sha) { out.push({ slug: v.slug, repo_path: repoPath, path, error: 'stored_object_differs' }); continue; }
      }
      const r = await recordMaster(v, d, path, bytes, repoPath.split('/').pop()!, caller.kind === 'admin' ? caller.userId : null);
      out.push({ slug: v.slug, repo_path: repoPath, ...('error' in r ? { path, error: r.error } : r) });
    }
    return json({ ok: out.every((x) => !('error' in x) && x.ok !== false), commit, files: out });
  }

  async function approveFile(body: Record<string, unknown>, caller: Caller & { kind: 'admin' }) {
    const path = str(body.path, 200);
    const [pf] = await deps.db.select<{ storage_object_path: string; product_slug: string; sha256: string; approved: boolean }>('shop_wall_art_print_files', `select=storage_object_path,product_slug,sha256,approved&storage_object_path=eq.${encodeURIComponent(path)}`);
    if (!pf) return json({ error: 'file_not_found' }, 404);
    const check = (body.preview_check ?? null) as { inkMarginsMm?: Record<string, number>; bleedOk?: boolean; galatoPreviewOk?: boolean } | null;
    const margins = check?.inkMarginsMm ? Object.values(check.inkMarginsMm).map(Number) : [];
    if (margins.length !== 4 || margins.some((n) => !Number.isFinite(n))) return json({ error: 'preview_check_required', detail: 'Open the production preview and run its check first.' }, 400);
    const note = str(body.note, 300);
    if (Math.min(...margins) < 4 && note.length < 10) return json({ error: 'artwork_inside_safe_area', detail: 'Ink is within 4 mm of the trim. Fix the master, or explain why it is intended (a full-bleed background) in the note.' }, 422);
    // Integrity: the stored bytes are still the generated file.
    const bytes = await deps.storage.download(path);
    if (await sha256Hex(bytes) !== pf.sha256) return json({ error: 'stored_file_changed' }, 409);
    const r = await deps.db.rpc<{ ok: boolean; error?: string }>('shop_wall_art_approve_file', { p_path: path, p_user: caller.userId, p_check: check, p_note: note || null });
    return r.ok ? json(r) : json(r, 409);
  }

  /**
   * A legacy design's pre-system production file (Heaven Is Our Home) enters the approval workflow: the exact
   * bytes are copied to the next managed version (the original is never touched or deleted), recorded UNAPPROVED
   * with their hash and geometry, then checked and approved like any generated file. Approval points the variant
   * and the Gelato mapping at the managed copy in one transaction.
   */
  async function adoptFile(body: Record<string, unknown>) {
    const { designs, variants } = await load();
    const v = findVariant(variants, body.product_slug);
    if (!v) return json({ error: 'unknown_product' }, 404);
    const d = designs.find((x) => x.slug === v.design)!;
    if (!d.legacy_page || !v.productionPath || !LEGACY_PRODUCTION_PATH.test(v.productionPath)) return json({ error: 'nothing_to_adopt', detail: 'Only a legacy design\'s pre-system production file can be adopted.' }, 409);
    const bytes = await deps.storage.download(v.productionPath);
    const sha = await sha256Hex(bytes);
    const existing = await deps.db.select<{ storage_object_path: string; sha256: string }>('shop_wall_art_print_files', `select=storage_object_path,sha256&product_slug=eq.${v.slug}`);
    const same = existing.find((x) => x.sha256 === sha);
    if (same) return json({ ok: true, path: same.storage_object_path, already_stored: true, sha256: sha });
    let doc;
    try { doc = await deps.pdfLib.PDFDocument.load(bytes, { updateMetadata: false }); } catch { return json({ error: 'pdf_unreadable' }, 422); }
    if (doc.getPageCount() !== 1) return json({ error: `pages_${doc.getPageCount()}` }, 422);
    const box = doc.getPage(0).getMediaBox();
    const pageMm = { w: Math.round(box.width / MM * 100) / 100, h: Math.round(box.height / MM * 100) / 100 };
    const near = (a: number, b: number) => Math.abs(a - b) <= 0.6;
    const bleed = near(pageMm.w, v.trimMm.w + 2 * BLEED_MM) && near(pageMm.h, v.trimMm.h + 2 * BLEED_MM) ? BLEED_MM
      : near(pageMm.w, v.trimMm.w) && near(pageMm.h, v.trimMm.h) ? 0 : null;
    if (bleed === null) return json({ error: 'file_not_this_size', detail: `Page ${pageMm.w} × ${pageMm.h} mm is neither the ${v.label} trim nor trim + 4 mm bleed.` }, 422);
    const version = Math.max(0, ...existing.map((x) => versionOf(x.storage_object_path))) + 1;
    const path = productionPath(v.design, v.slug, version);
    if (!await deps.storage.upload(path, bytes)) return json({ error: 'version_exists_with_other_bytes' }, 409);
    await deps.insert('shop_wall_art_print_files', {
      storage_object_path: path, product_slug: v.slug, design_slug: v.design, master_path: v.productionPath, master_sha256: sha,
      sha256: sha, byte_size: bytes.length, page_mm: pageMm, trim_mm: v.trimMm, bleed_mm: bleed, master_mm: pageMm, scale: 1, mode: 'adopted',
    });
    return json({ ok: true, path, version, sha256: sha, page_mm: pageMm, bleed_mm: bleed,
      warnings: bleed ? [] : ['No bleed in this file: Gelato asks for 4 mm. Approve only if its preview shows nothing important near the edge.'] });
  }

  // ------------------------------------------------------------------------------------ sales
  async function setSales(body: Record<string, unknown>) {
    const { designs, variants } = await load();
    const d = designs.find((x) => x.slug === body.design);
    if (!d) return json({ error: 'unknown_design' }, 404);
    if (d.legacy_page) return json({ error: 'legacy_design', detail: `${d.title} has a hand-built page: it is switched on and off in Products & stock.` }, 409);
    if (body.on !== true) {
      const off = await deps.db.rpc<Record<string, unknown>>('shop_wall_art_set_sales', { p_design: d.slug, p_on: false });
      const rebuilt = deps.publishSite ? await deps.publishSite().catch(() => false) : false;
      return json({ ...off, site_rebuild: rebuilt ? 'started' : 'scheduled' });
    }
    const own = variants.filter((v) => v.design === d.slug);
    const maps = await mappings(own.map((v) => v.slug));
    const approved = await approvedPaths(own.map((v) => v.slug));
    const problems = launchProblems(d, own, { mappings: maps, approved: new Set(approved.keys()) });
    for (const r of (await load()).rows.filter((r) => r.design_slug === d.slug)) problems.push(...variantNamingProblems(d, r));
    const offered = own.filter((v) => v.offered);
    for (const v of offered) {
      const m = margin(maps.find((x) => x.slug === v.slug)?.price_cents ?? 0, frameCosts(v.frame, v.frameLine));
      if (m.status === 'refused') problems.push(`${v.label}: price is below the margin floor`);
    }
    const avail = offered.length ? await deps.gelato.check([...new Set(offered.map((v) => v.productUid))]) : [];
    for (const v of offered) if (!isAvailable(avail.find((a) => a.product_uid === v.productUid) ?? { stock_status: 'unknown', us_supported: false })) problems.push(`${v.label}: Gelato can't fulfill it in the US right now`);
    if (problems.length) return json({ error: 'not_ready', problems }, 422);
    if (body.confirm !== true) return json({ error: 'confirm_required' }, 400);
    const r = await deps.db.rpc<Record<string, unknown>>('shop_wall_art_set_sales', { p_design: d.slug, p_on: true });
    const zeroCap = offered.filter((v) => (maps.find((m) => m.slug === v.slug)?.stock ?? 0) <= 0).map((v) => v.label);
    const published = deps.publishSite ? await deps.publishSite().catch(() => false) : false;
    return json({ ...r, site_rebuild: published ? 'started' : 'scheduled', warnings: zeroCap.length ? [`Sales cap is 0 for ${zeroCap.join(', ')}: shown as sold out until you raise it`] : [] });
  }

  // ---------------------------------------------------------------------------- website orders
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
    const { variants } = await load();
    const items = order.shop_order_items;
    // Each item is resolved by its OWN product slug (design × size). A UID or size is never used to find artwork.
    if (!items.length || items.some((i) => !variants.some((v) => v.slug === i.product_slug))) return json({ error: 'not_a_wall_art_order' }, 422);
    if (items.some((i) => i.quantity > MAX_QUANTITY)) return json({ error: 'quantity_too_large' }, 422);
    const a = order.shipping_address;
    const parts = (order.shipping_name || order.customer_name || '').trim().split(/\s+/);
    const recipient = parseRecipient({
      firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || parts[0] || '', addressLine1: a?.line1 ?? '', addressLine2: a?.line2 ?? '',
      city: a?.city ?? '', state: a?.state ?? '', postCode: a?.postal_code ?? '', email: order.email ?? '', phone: order.phone ?? '',
    });
    if (!recipient || (a?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);
    const prepared = await preparedFiles(items.map((i) => ({ slug: i.product_slug })), variants);
    if (prepared.problems.length) return json({ error: 'mapping_not_ready', problems: prepared.problems }, 422);
    const availability = await deps.gelato.check([...new Set([...prepared.files.values()].map((f) => f.v.productUid))]).catch(() => []);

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
      items: [...prepared.files.values()].map((f) => ({ slug: f.v.slug, design: f.v.design, size: f.v.size, sha256: f.sha256 })),
      availability_warning: availability.some((r) => !isAvailable(r)) ? 'Gelato does not report one of these sizes as in stock for the US right now; check the draft in Gelato.' : null,
    });
  }

  // -------------------------------------------------------------------------------------- Etsy
  /** listing id → the design group it was registered to. */
  async function registeredListings(groups: string[]) {
    if (!groups.length) return new Map<string, string>();
    const rows = await deps.db.select<{ listing_id: string; product_slug: string }>('shop_etsy_listings', `select=listing_id,product_slug&product_slug=in.${inList(groups)}`);
    return new Map(rows.map((r) => [r.listing_id, r.product_slug]));
  }
  const etsyRow = async (id: unknown) => {
    const tx = typeof id === 'string' || typeof id === 'number' ? String(id) : '';
    if (!NUM.test(tx)) return null;
    const [row] = await deps.db.select<EtsyWallArtRow>('shop_etsy_wall_art_orders', `transaction_id=eq.${tx}&select=*`);
    return row ?? null;
  };
  const addressProblems = (r: Record<string, string>) =>
    String(r.country ?? '').toUpperCase() !== 'US' ? ['Shipping address is outside the US (Gelato fulfillment here is US only)']
      : !parseRecipient(r) ? ['Shipping address is incomplete (name, street, city, 2-letter state, ZIP)'] : [];

  /** register false = read-only check (lookup token allowed): reads the Etsy listing and reports how each product maps, writes nothing. */
  async function etsyListingRegister(body: Record<string, unknown>, caller: Caller, register = true) {
    const id = typeof body.listing_id === 'string' || typeof body.listing_id === 'number' ? String(body.listing_id).trim() : '';
    if (!NUM.test(id)) return json({ error: 'invalid_listing_id' }, 400);
    const { designs, variants } = await load();
    // One listing = one design. Older calls without a design meant Family Definition.
    const d = designs.find((x) => x.slug === (typeof body.design === 'string' ? body.design : 'family-definition'));
    if (!d) return json({ error: 'unknown_design' }, 404);
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const listing = await deps.etsy.get<{ listing_id: number; shop_id: number; state: string; title: string; url?: string; type?: string; tags?: string[]; production_partners?: unknown[]; who_made?: string; is_personalizable?: boolean }>(`listings/${id}`);
    if (String(listing.shop_id) !== await deps.etsy.shopId()) return json({ error: 'listing_not_in_shop' }, 422);
    // Etsy's listing "type" isn't always returned, so it alone can't prove a listing is physical.
    if (id === DIGITAL_LISTING_ID || (listing.type && listing.type !== 'physical')) return json({ error: 'not_a_physical_listing', type: listing.type ?? null, detail: 'The digital download listing must stay separate.' }, 422);
    const inv = await deps.etsy.get<{ products?: { sku?: string | null; is_deleted?: boolean; property_values: { property_name?: string; values: string[] }[]; offerings: { price: { amount: number; divisor: number }; is_enabled?: boolean }[] }[] }>(`listings/${id}/inventory`);
    const problems: string[] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();
    const mapped: { size_value: string; etsy_sku: string | null; price_cents: number; enabled: boolean; product_slug: string | null; expected_sku: string | null; product_uid: string | null; production_path: string | null }[] = [];
    const own = variants.filter((v) => v.group === d.product_group);
    for (const p of (inv.products ?? []).filter((x) => !x.is_deleted)) {
      const sizeText = p.property_values.find((x) => /size/i.test(x.property_name ?? ''))?.values[0] ?? '';
      const { bySku, bySize, foreignSku } = variantFromSkuOrSize(variants, d.product_group, p.sku, frameSizeFromText(sizeText));
      if (foreignSku) { problems.push(`SKU ${p.sku} belongs to another design`); continue; }
      const v = bySku ?? bySize;
      const o0 = p.offerings[0];
      mapped.push({ size_value: sizeText, etsy_sku: p.sku ?? null, price_cents: o0 ? Math.round((o0.price.amount / o0.price.divisor) * 100) : 0, enabled: o0?.is_enabled !== false,
        product_slug: v?.slug ?? null, expected_sku: v?.sku ?? null, product_uid: v?.productUid ?? null, production_path: v?.productionPath ?? null });
      if (!v) { problems.push(`Product "${sizeText || p.sku || '?'}" maps to no size of ${d.title}`); continue; }
      if (p.sku !== v.sku) warnings.push(`${v.label}: SKU is "${p.sku ?? ''}", expected ${v.sku}`);
      if (bySku && bySize && bySku !== bySize) problems.push(`${v.label}: SKU and Size value disagree`);
      if (!v.offered) warnings.push(`${v.label} is offered on Etsy but switched off here`);
      const o = p.offerings[0];
      const price = o ? Math.round((o.price.amount / o.price.divisor) * 100) : 0;
      if (v.etsyPriceCents && price < v.etsyPriceCents) warnings.push(`${v.label}: Etsy price $${(price / 100).toFixed(2)} is below the planned $${(v.etsyPriceCents / 100).toFixed(2)}`);
      seen.add(v.slug);
    }
    for (const v of own.filter((x) => x.offered)) if (!seen.has(v.slug)) warnings.push(`${v.label} is not offered on this listing`);
    if (listing.is_personalizable) warnings.push('Personalization is on; this design has none');
    const check = { problems, warnings, design: d.slug, listing: { state: listing.state, title: listing.title, url: listing.url ?? null, tags: listing.tags ?? [], who_made: listing.who_made ?? null, production_partners: listing.production_partners ?? [] } };
    if (!register) return json({ ok: !problems.length && seen.size > 0, registered: false, listing_id: id, check, products: mapped });
    if (problems.length || !seen.size) return json({ ok: false, registered: false, listing_id: id, check }, 422);
    const [existing] = await deps.db.select<{ product_slug: string }>('shop_etsy_listings', `select=product_slug&listing_id=eq.${id}`);
    if (existing && existing.product_slug !== d.product_group) return json({ error: 'listing_registered_to_other_product', product_slug: existing.product_slug }, 409);
    const row = { last_check: check, last_checked_at: nowIso() };
    if (existing) await deps.update('shop_etsy_listings', `listing_id=eq.${id}`, row);
    else await deps.insert('shop_etsy_listings', { listing_id: id, product_slug: d.product_group, registered_by: caller.kind === 'admin' ? caller.userId : null, ...row });
    return json({ ok: true, registered: true, listing_id: id, check });
  }

  async function etsyImport() {
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const { designs, variants } = await load();
    const listings = await registeredListings(designs.map((d) => d.product_group));
    if (!listings.size) return json({ error: 'no_registered_listing' }, 409);
    const receipts = await deps.etsy.receipts();
    const summary = { receipts: receipts.length, queued: 0, ready: 0, held: 0, already_imported: 0, canceled_on_etsy: 0 };
    const open = new Set<string>();
    for (const receipt of receipts) {
      if (receipt.is_paid === false || receipt.is_shipped === true || !NUM.test(String(receipt.receipt_id))) continue;
      open.add(String(receipt.receipt_id));
      for (const t of (receipt.transactions ?? []) as EtsyTransaction[]) {
        const group = t.listing_id == null ? undefined : listings.get(String(t.listing_id));
        if (!group) continue;
        const tx = String(t.transaction_id);
        if (!NUM.test(tx)) continue;
        if (await etsyRow(tx)) { summary.already_imported++; continue; }
        // Scoped to the design this listing was registered to: a size never maps across designs.
        const parsed = parseEtsyWallArt(t, variants, group);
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
    const waiting = await deps.db.select<EtsyWallArtRow>('shop_etsy_wall_art_orders', 'select=*&status=in.(ready,needs_review)');
    for (const row of waiting.filter((r) => !open.has(r.receipt_id))) {
      const state = await receiptState(row.receipt_id);
      if (state.blocked) {
        await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`,
          { status: 'cancelled', problems: [...row.problems, state.reason], updated_at: nowIso() });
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
    const { designs, variants } = await load();
    const v = row.product_slug ? variants.find((x) => x.slug === row.product_slug) ?? null : null;
    if (!v) return json({ error: 'unmapped_variant' }, 422);
    // The listing the transaction came from must still be registered to the variant's own design.
    const listings = await registeredListings(designs.map((d) => d.product_group));
    if (!row.listing_id || listings.get(row.listing_id) !== v.group) return json({ error: 'listing_design_mismatch' }, 422);
    if (row.quantity > MAX_QUANTITY) return json({ error: 'quantity_too_large' }, 422);
    const recipient = parseRecipient(row.recipient);
    if (!recipient || String(row.recipient?.country ?? '').toUpperCase() !== 'US') return json({ error: 'incomplete_shipping_address' }, 422);
    if (!deps.etsy) return json({ error: 'etsy_not_configured' }, 503);
    const state = await receiptState(row.receipt_id);
    if (state.blocked) {
      await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`, { status: 'cancelled', problems: [...row.problems, state.reason], updated_at: nowIso() });
      return json({ error: 'etsy_order_not_open', detail: state.reason }, 409);
    }
    const prepared = await preparedFiles([{ slug: v.slug }], variants);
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
    await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}`, { draft_id: draftId, updated_at: nowIso() });
    const result = await deps.gelato.draft(draftPayload(`omc-${reference}`, 'omc-etsy',
      [{ itemReferenceId: draftId, productUid: v.productUid, quantity: row.quantity, fileUrl: f.url }], recipient));
    const now = nowIso();
    await deps.update('shop_wall_art_drafts', `id=eq.${draftId}`, result.ok
      ? { status: 'draft', gelato_order_id: result.id, updated_at: now }
      : { status: result.uncertain ? 'needs_review' : 'failed', error_code: result.code, updated_at: now });
    await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}`, result.ok
      ? { status: 'drafted', gelato_order_id: result.id, updated_at: now }
      : { status: 'failed', error_code: result.code, updated_at: now });
    if (!result.ok) return json({ error: result.uncertain ? 'gelato_response_uncertain' : 'gelato_rejected', code: result.code, detail: 'Check Gelato before anything else.' }, 502);
    return json({ ok: true, gelato_order_id: result.id, order_type: 'draft', reference: `omc-${reference}` });
  }

  // ---------------------------------------------------------------------------------- overview
  async function overview() {
    const { designs, rows, variants } = await load();
    const slugs = variants.map((v) => v.slug);
    const maps = await mappings(slugs);
    const [status, files, masters, drafts, orders, etsy, listings] = await Promise.all([
      deps.db.select('shop_wall_art_status', 'select=*'),
      deps.db.select<{ storage_object_path: string; product_slug: string; approved: boolean }>('shop_wall_art_print_files', 'select=storage_object_path,product_slug,design_slug,sha256,master_sha256,master_path,page_mm,trim_mm,master_mm,scale,mode,approved,approved_at,approved_note,preview_check,created_at&order=created_at'),
      deps.db.select('shop_wall_art_masters', 'select=storage_object_path,design_slug,size,kind,sha256,byte_size,ok,report,original_name,created_at&order=created_at.desc&limit=200'),
      deps.db.select('shop_wall_art_drafts', 'select=*&order=created_at.desc&limit=50'),
      slugs.length ? deps.db.select('shop_orders', `select=id,order_number,created_at,payment_status,fulfillment_status,shipping_name,shipping_address,refunded_cents,shop_order_items!inner(product_slug,quantity),shop_gelato_orders(status,gelato_order_id,error_code)&shop_order_items.product_slug=in.${inList(slugs)}&payment_status=neq.pending&payment_status=neq.expired&order=created_at.desc&limit=50`) : [],
      deps.db.select('shop_etsy_wall_art_orders', 'select=*&order=imported_at.desc&limit=100'),
      deps.db.select('shop_etsy_listings', `select=*&product_slug=in.${inList(designs.map((d) => d.product_group))}`),
    ]);
    const approved = new Set(files.filter((f) => f.approved).map((f) => f.storage_object_path));
    const out = designs.map((d) => {
      const own = variants.filter((v) => v.design === d.slug).sort((a, b) => ALL_FRAMES.indexOf(a.frame) - ALL_FRAMES.indexOf(b.frame));
      return {
        ...d,
        launch_problems: d.legacy_page ? [] : launchProblems(d, own, { mappings: maps, approved }),
        naming_problems: rows.filter((r) => r.design_slug === d.slug).flatMap((r) => variantNamingProblems(d, r)),
        sizes: own.map((v) => {
          const m = maps.find((x) => x.slug === v.slug);
          return {
            product_slug: v.slug, size: v.size, label: v.label, sku: v.sku, offered: v.offered, product_uid: v.productUid, frame_line: v.frameLine, trim_mm: v.trimMm,
            active: m?.active ?? false, cap_remaining: m?.stock ?? 0, price_cents: m?.price_cents ?? null, etsy_price_cents: v.etsyPriceCents,
            master_path: v.masterPath, production_path: v.productionPath,
            margin: m ? margin(m.price_cents, frameCosts(v.frame, v.frameLine)) : null,
            problems: v.productionPath || m?.enabled ? mappingProblems(m, v) : [],
          };
        }),
      };
    });
    return json({ ok: true, designs: out, frames: ALL_FRAMES.map((f) => ({ ...f, uid: frameUid(f), margin_at_default: margin(f.defaultPriceCents, f) })),
      status, files, masters, drafts, orders, etsy_orders: etsy, etsy_listings: listings, etsy_connected: !!deps.etsy, publish_configured: !!deps.publishSite });
  }

  // ---------------------------------------------------------------------------------- routing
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
      const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      const action = body.action;
      if (action === 'refresh-availability') return json({ ok: true, ...(await refresh()) });
      if (action === 'quote-shipping') return await quoteShipping(body);
      if (action === 'prepare-print-files') return await preparePrintFiles(body);
      if (action === 'adopt-file') return await adoptFile(body);
      if (action === 'import-repo-images') return await importRepoImages(body, caller);
      if (action === 'import-repo-masters') return await importRepoMasters(body, caller);
      if (action === 'print-file-links') return await printFileLinks(body);
      if (action === 'preview-drafts') return await previewDrafts(body, caller);
      if (action === 'gelato-order') return await gelatoOrder(body);
      if (action === 'etsy-listing-check') return await etsyListingRegister(body, caller, false);
      if (action === 'etsy-listings') {
        const { designs } = await load();
        return json({ ok: true, listings: await deps.db.select('shop_etsy_listings', `select=*&product_slug=in.${inList(designs.map((d) => d.product_group))}`) });
      }
      if (caller.kind !== 'admin') return json({ error: 'unauthorized_or_forbidden' }, 403);
      if (action === 'overview') return await overview();
      if (action === 'design-save') return await designSave(body);
      if (action === 'size-save') return await sizeSave(body);
      if (action === 'image-upload-url') return await imageUploadUrl(body);
      if (action === 'image-add') return await imageAdd(body);
      if (action === 'image-remove' || action === 'image-order') return await imageEdit(body, action);
      if (action === 'master-upload-url') return await masterUploadUrl(body);
      if (action === 'master-register') return await masterRegister(body, caller);
      if (action === 'approve-file') return await approveFile(body, caller);
      if (action === 'set-sales') return await setSales(body);
      if (action === 'publish-site') return json({ ok: deps.publishSite ? await deps.publishSite() : false, configured: !!deps.publishSite });
      if (action === 'etsy-listing-register') return await etsyListingRegister(body, caller);
      if (action === 'order-draft') return await orderDraft(body);
      if (action === 'etsy-import') return await etsyImport();
      if (action === 'etsy-approve') return await etsyApprove(body, caller);
      if (action === 'etsy-cancel') {
        const row = await etsyRow(body.transaction_id);
        if (!row) return json({ error: 'not_found' }, 404);
        if (!['needs_review', 'ready', 'failed'].includes(row.status) || row.draft_id) return json({ error: 'not_cancellable', status: row.status }, 409);
        await deps.update('shop_etsy_wall_art_orders', `transaction_id=eq.${row.transaction_id}&draft_id=is.null`, { status: 'cancelled', updated_at: nowIso() });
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

export { FRAME_SIZE_KEYS, isFrameSize };
export type { FrameSize };
