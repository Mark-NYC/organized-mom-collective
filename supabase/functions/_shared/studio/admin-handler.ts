/**
 * studio-admin: the Product Studio's server side. Runtime-neutral; the Edge Function entry
 * (supabase/functions/studio-admin/index.ts) wires real services, tests pass fakes.
 *
 * Access: every action needs a signed-in shop admin; every action that writes needs the OWNER role.
 * Nothing here enables sales, writes to Etsy or creates a paid Gelato order:
 *   save          → a design record (draft) and, when the config changed, a NEW immutable version
 *   approve       → builds every offered size (plus the long-input stress render), stores static print files
 *                   privately (never overwritten), records them, and approves THAT version
 *   provision     → inactive shop product (order cap 0) with disabled variant mappings, one per offered size
 *   go-live       → points the design at an approved version (still not on sale: sales stay off until the
 *                   owner raises the cap and enables variants in Products & stock, like every other product)
 *   proof / approve-proof → a personalized order's file rendered, stored, and approved by the owner
 *   draft         → one unpaid Gelato DRAFT for one order line, through planDraft's gates and the ledger
 *   sample-create → an owner test line (channel 'sample') for the live version, to proof and draft like any order
 *   asset-*       → the asset registry: register (license + file, sha-pinned, never overwritten), approve, retire, link
 *   media-*       → Gemini Listing Image Studio: begin (signed upload URLs) → commit (server measures the stored files)
 *                   → review (owner: full checklist; approve copies web/Pinterest JPEGs public) → order. Staff may upload.
 *   etsy-template → reads one existing Etsy listing as the shop template (taxonomy, shipping, return policy, …)
 *   etsy-batch-*  → propose (shows the exact plan) → approve (a separate owner act) → run (DRAFTS only, never active)
 *   etsy-import   → paid receipts on studio listings → studio_etsy_orders, insert-once
 *   price-audit   → report-only margins of every priced product against the policy; changes no price
 */
import { buildDesign, configHash, isPersonalized, orderFilePath, productSlug, recordProblems, renderSize, sku, stressValues, type BuildDeps, type DesignRecord } from './design.ts';
import { ENGINES, LEGACY_ENGINES, engineByRef } from './engines.ts';
import { PRODUCT_LINES, lineById } from './products.ts';
import { generateListing } from './listing.ts';
import { floorPrice, PRICING_POLICY } from './pricing.ts';
import { normalizeValues } from './personalization.ts';
import { planDraft, submitDraft, type Ledger, type OrderLine } from './fulfillment.ts';
import { templateFrom } from './etsy-writer.ts';
import { draftPlan, importOrders, runBatch, type EtsyWriter } from './etsy-ops.ts';
import { assetPath, assetUses, registrationProblems, ASSET_KINDS, type AssetKind, type Registration } from './registry.ts';
import { assetKeys } from './engines.ts';
import { artPathFromSvg } from './geometry.ts';
import { ALT_MAX, checkParts, IMAGE_PLAN_VERSION, MASTER, mediaPart, reviewComplete, SLOT_IDS, type DerivativeKind, type SlotId } from './image-plan.ts';
import { auditPrices } from './pricing.ts';
import { parseRecipient } from '../family-values/gelato.ts';
import type { Db } from '../db.ts';

export const BUCKET = 'gelato-print-files';
export const SIGN_SECONDS = 7 * 24 * 3600;
export const PROOF_LINK_SECONDS = 600;

export interface Caller { userId: string; role: 'owner' | 'staff' }
export interface StudioAdminDeps {
  allowedOrigins: string[];
  authorize(req: Request): Promise<Caller | null>;
  db: Db;
  insert(table: string, row: Record<string, unknown>, opts?: { ignoreDuplicates?: boolean }): Promise<unknown[]>;
  update(table: string, filter: string, patch: Record<string, unknown>): Promise<void>;
  storage: { upload(path: string, bytes: Uint8Array): Promise<void>; sign(path: string, seconds: number): Promise<string>; read(path: string): Promise<Uint8Array | null> };
  buildDeps(): Promise<BuildDeps>;
  sha256(bytes: Uint8Array): Promise<string>;
  loadOrderLine(channel: OrderLine['channel'], ref: string): Promise<OrderLine | null>;
  gelato: { fetch: typeof fetch; key: string };
  /** Private studio-assets bucket (registry files, listing images). */
  assets?: { upload(path: string, bytes: Uint8Array, mediaType: string): Promise<void>; read(path: string): Promise<Uint8Array | null>; sign(path: string, seconds: number): Promise<string>;
    /** One-time signed upload URL (the browser PUTs the file straight to storage; nothing large passes through here). */
    signUpload?(path: string): Promise<string> };
  /** Public studio-public bucket: approved website/Pinterest JPEGs only. */
  publicMedia?: { upload(path: string, bytes: Uint8Array, mediaType: string): Promise<void> };
  /** Etsy, through the stored shop connection. Absent: every Etsy action answers etsy_not_configured. */
  etsy?: EtsyWriter;
}

interface DesignRow { slug: string; sku_code: string; title: string; collection: string | null; engine: string; line: string; status: string; live_version: number | null; offers: DesignRecord['offers']; listing: DesignRecord['listing'] }
interface VersionRow { design_slug: string; version: number; engine: string; config: DesignRecord['config']; config_sha256: string; approved_at: string | null }
interface FileRow { storage_object_path: string; design_slug: string; version: number; size: string; kind: string; order_ref: string | null; sha256: string; approved_at: string | null }

const enc = encodeURIComponent;
const b64 = (s: string) => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
interface MediaPartRec { path: string; sha256: string; type: string; w: number; h: number; bytes: number }
interface MediaDbRow { id: string; design_slug: string; version: number; slot: SlotId; source: 'gemini' | 'real_photo'; status: string; rank: number | null; alt_text: string;
  master: MediaPartRec; etsy: MediaPartRec; website: MediaPartRec; pinterest: MediaPartRec; checks: { ok?: boolean } }
const toRecord = (d: DesignRow, v: VersionRow): DesignRecord => ({ slug: d.slug, skuCode: d.sku_code, title: d.title, collection: d.collection, engine: v.engine, config: v.config, line: d.line, offers: d.offers, listing: d.listing });

export function createStudioAdminHandler(deps: StudioAdminDeps) {
  const cors = (req: Request) => {
    const origin = req.headers.get('origin') ?? '';
    return { 'Access-Control-Allow-Origin': deps.allowedOrigins.includes(origin) ? origin : deps.allowedOrigins[0] ?? '', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin', 'Cache-Control': 'no-store' };
  };

  async function design(slug: string) { return (await deps.db.select<DesignRow>('studio_designs', `slug=eq.${enc(slug)}&select=*`))[0] ?? null; }
  async function version(slug: string, v: number) { return (await deps.db.select<VersionRow>('studio_design_versions', `design_slug=eq.${enc(slug)}&version=eq.${v}&select=*`))[0] ?? null; }

  async function catalog() {
    const [designs, versions, wallArt, assets, settings, etsyListings, batches, images, etsyOrders, samples] = await Promise.all([
      deps.db.select<DesignRow>('studio_designs', 'select=*&order=created_at'),
      deps.db.select<VersionRow>('studio_design_versions', 'select=design_slug,version,engine,config_sha256,approved_at&order=version'),
      deps.db.select<{ slug: string; title: string; status: string }>('shop_wall_art_designs', 'select=slug,title,status&order=slug'),
      deps.db.select('studio_assets', 'select=kind,key,media_type,sha256,license_kind,license_source,license_proof,licensed_uses,attribution,restrictions,meta,approved_at,retired_at&order=kind,key'),
      deps.db.select('studio_etsy_settings', 'select=template_listing_id,template,template_read_at'),
      deps.db.select('studio_etsy_listings', 'select=design_slug,version,batch_id,listing_id,state,step,error_code,created_at&order=created_at.desc'),
      deps.db.select('studio_etsy_batches', 'select=id,items,proposed_at,approved_at&order=proposed_at.desc&limit=20'),
      deps.db.select('studio_media', 'select=id,design_slug,version,slot,source,status,rank,alt_text,checks,prompt_sha256,plan_version,review_note,reviewed_at,created_at,public_web,public_pin&order=design_slug,version,created_at'),
      deps.db.select('studio_etsy_orders', 'select=transaction_id,receipt_id,listing_id,product_slug,design_slug,design_version,quantity,status,problems,imported_at&order=imported_at.desc&limit=50'),
      deps.db.select('studio_sample_orders', 'select=id,design_slug,version,size,product_slug,created_at&order=created_at.desc&limit=20'),
    ]);
    return {
      engines: ENGINES.map((e) => ({ ref: e.ref, label: e.label, summary: e.summary })), legacy: LEGACY_ENGINES,
      lines: PRODUCT_LINES.map((l) => ({ id: l.id, label: l.label, forNewDesigns: l.forNewDesigns, sizes: l.sizes.map((s) => ({ size: s.size, label: s.label, productCents: s.productCents, shippingCents: s.shippingCents, defaultPriceCents: s.defaultPriceCents, defaultEtsyPriceCents: s.defaultEtsyPriceCents })) })),
      designs: designs.map((d) => ({ ...d, versions: versions.filter((v) => v.design_slug === d.slug) })),
      wallArt, assets, etsy: { settings: settings[0] ?? null, listings: etsyListings, batches, configured: !!deps.etsy }, media: images, etsyOrders, samples,
    };
  }

  function validate(d: DesignRecord, existing: { slugs: Set<string>; codes: Set<string> }) {
    const engine = engineByRef(d.engine);
    const line = lineById(d.line);
    const problems = recordProblems(d, {}, { slugs: existing.slugs, skuCodes: existing.codes });
    const listing = engine && line ? generateListing({ title: d.title, brief: d.listing, fields: engine.schema(d.config), line, offeredSizes: d.offers.filter((o) => o.offered).map((o) => o.size) }) : null;
    return { problems: [...problems, ...(listing?.problems ?? [])], listing };
  }

  async function save(raw: unknown, caller: Caller) {
    const d = raw as DesignRecord;
    if (!d || typeof d !== 'object' || typeof d.slug !== 'string') return { status: 400, body: { error: 'invalid_design' } };
    const current = await design(d.slug);
    const others = await deps.db.select<{ slug: string; sku_code: string }>('studio_designs', `slug=neq.${enc(d.slug)}&select=slug,sku_code`);
    const wall = await deps.db.select<{ slug: string; sku_code: string }>('shop_wall_art_designs', 'select=slug,sku_code');
    const v = validate(d, { slugs: new Set([...others, ...wall].map((x) => x.slug)), codes: new Set([...others, ...wall].map((x) => x.sku_code)) });
    // Asset problems are allowed in a draft (art may still be in licensing); everything else must be fixed first.
    const blocking = v.problems.filter((p) => !p.includes('asset library') && !p.includes('rights:'));
    if (blocking.length) return { status: 422, body: { error: 'design_invalid', problems: v.problems } };
    if (current && (current.sku_code !== d.skuCode || current.engine !== d.engine || current.line !== d.line)) return { status: 409, body: { error: 'identity_immutable' } };
    const row = { slug: d.slug, sku_code: d.skuCode, title: d.title, collection: d.collection, engine: d.engine, line: d.line, offers: d.offers, listing: d.listing };
    if (current) await deps.update('studio_designs', `slug=eq.${enc(d.slug)}`, { title: row.title, collection: row.collection, offers: row.offers, listing: row.listing });
    else await deps.insert('studio_designs', { ...row, created_by: caller.userId, status: 'draft' });
    const hash = await configHash(d);
    const versions = await deps.db.select<VersionRow>('studio_design_versions', `design_slug=eq.${enc(d.slug)}&select=version,config_sha256&order=version.desc`);
    const same = versions.find((x) => x.config_sha256 === hash);
    if (same) return { status: 200, body: { ok: true, version: same.version, configSha256: hash, created: false, problems: v.problems } };
    const next = (versions[0]?.version ?? 0) + 1;
    await deps.insert('studio_design_versions', { design_slug: d.slug, version: next, engine: d.engine, config: d.config, config_sha256: hash, created_by: caller.userId });
    return { status: 200, body: { ok: true, version: next, configSha256: hash, created: true, problems: v.problems } };
  }

  async function approve(slug: string, ver: number, caller: Caller) {
    const d = await design(slug), v = await version(slug, ver);
    if (!d || !v) return { status: 404, body: { error: 'not_found' } };
    if (v.approved_at) return { status: 409, body: { error: 'already_approved' } };
    const rec = toRecord(d, v);
    if ((await configHash(rec)) !== v.config_sha256) return { status: 409, body: { error: 'version_hash_mismatch' } };
    const bd = await deps.buildDeps();
    const b = await buildDesign(rec, ver, bd, isPersonalized(rec) ? stressValues(rec) : undefined);
    if (!b.ok) return { status: 422, body: { error: 'build_failed', problems: [...b.problems, ...b.prices.flatMap((p) => p.problems)] } };
    // Every registered asset this version prints with, so a license problem traces to every listing (and the public
    // preview knows which artwork to show). All must be registered, approved and print-licensed BEFORE approval.
    const uses = assetUses(bd.fonts ? Object.keys(bd.fonts).filter((k) => JSON.stringify(rec.config).includes(`"${k}"`)) : [], assetKeys(rec.config));
    const registered = uses.length ? await deps.db.select<{ kind: string; key: string; approved_at: string | null; retired_at: string | null; licensed_uses: string[] }>('studio_assets', 'select=kind,key,approved_at,retired_at,licensed_uses') : [];
    const unregistered = uses.filter((u) => !registered.some((a) => a.kind === u.kind && a.key === u.key && a.approved_at && !a.retired_at && a.licensed_uses.includes(u.use)));
    if (unregistered.length) return { status: 422, body: { error: 'assets_not_registered', problems: unregistered.map((u) => `${u.kind} ${u.key}: not registered, approved and licensed for ${u.use}`) } };
    if (!isPersonalized(rec)) {
      for (const s of b.sizes) {
        await deps.storage.upload(s.storagePath!, s.pdf!.bytes);
        await deps.insert('studio_files', { storage_object_path: s.storagePath, design_slug: slug, version: ver, size: s.size.size, kind: 'static', sha256: s.pdf!.sha256, approved_by: caller.userId, approved_at: new Date().toISOString() }, { ignoreDuplicates: true });
      }
    }
    for (const u of uses) await deps.insert('studio_asset_uses', { kind: u.kind, key: u.key, design_slug: slug, version: ver, use: u.use }, { ignoreDuplicates: true });
    await deps.update('studio_design_versions', `design_slug=eq.${enc(slug)}&version=eq.${ver}&approved_at=is.null`, { approved_by: caller.userId, approved_at: new Date().toISOString() });
    return { status: 200, body: { ok: true, sizes: b.sizes.map((s) => ({ size: s.size.size, sku: s.sku, product: s.productSlug, sha256: s.pdf?.sha256, path: s.storagePath ?? null })), prices: b.prices } };
  }

  async function provision(slug: string) {
    const d = await design(slug);
    if (!d || d.live_version == null) return { status: 409, body: { error: 'needs_live_approved_version' } };
    const v = await version(slug, d.live_version);
    const rec = toRecord(d, v!);
    const line = lineById(d.line)!;
    const offered = d.offers.filter((o) => o.offered);
    const products = await deps.insert('shop_products', {
      slug, name: d.title, description: d.listing.story, details: [], price_cents: Math.min(...offered.map((o) => o.priceCents)), images: [],
      active: false, stock: 0, max_per_order: 3, includes_companion: false, ship_units: 1, kind: 'physical', tax_code: 'txcd_99999999', sort: 90,
    }, { ignoreDuplicates: true });
    const product = (products[0] as { id?: string } | undefined)?.id ?? (await deps.db.select<{ id: string }>('shop_products', `slug=eq.${enc(slug)}&select=id`))[0]?.id;
    if (!product) return { status: 500, body: { error: 'product_missing' } };
    for (const [i, o] of offered.entries()) {
      const s = line.sizes.find((x) => x.size === o.size)!;
      const variantKey = `${line.skuPart.toLowerCase()}-${o.size}`;
      // The floor first: the database refuses any studio variant price below it (studio_variant_price_guard).
      await deps.insert('studio_price_floors', { product_id: product, variant_key: variantKey, min_price_cents: floorPrice(s, 'website'),
        basis: { policy: PRICING_POLICY, productCents: s.productCents, shippingCents: s.shippingCents, verified: line.verified } }, { ignoreDuplicates: true });
      await deps.insert('shop_product_variants', {
        product_id: product, variant_key: `${line.skuPart.toLowerCase()}-${o.size}`, size: o.size, label: `${s.label}, natural wood frame`, price_cents: o.priceCents,
        gelato_product_uid: s.productUid, is_default: i === 0, enabled: false, made_to_order: false, sort: i + 1,
      }, { ignoreDuplicates: true });
    }
    await deps.insert('shop_personalized_products', { slug, source: 'studio' }, { ignoreDuplicates: true });
    return { status: 200, body: { ok: true, product: slug, variants: offered.map((o) => ({ size: o.size, sku: sku(rec, line, o.size), product: productSlug(rec, line, o.size) })), sales: 'off' } };
  }

  async function proof(channel: OrderLine['channel'], ref: string, caller: Caller) {
    const line = await deps.loadOrderLine(channel, ref);
    if (!line) return { status: 404, body: { error: 'order_line_not_found' } };
    const d = await design(line.designSlug), v = await version(line.designSlug, line.designVersion);
    if (!d || !v) return { status: 404, body: { error: 'design_version_not_found' } };
    const rec = toRecord(d, v);
    const pl = lineById(rec.line)!;
    const offer = rec.offers.find((o) => productSlug(rec, pl, o.size) === line.productSlug);
    if (!offer) return { status: 409, body: { error: 'product_not_in_design' } };
    const norm = normalizeValues(engineByRef(rec.engine)!.schema(rec.config), line.personalization);
    if (!norm.ok) return { status: 422, body: { error: 'personalization_invalid', problems: norm.errors } };
    const r = await renderSize(rec, offer.size, norm.value, await deps.buildDeps());
    if (!r.ok || !r.pdf) return { status: 422, body: { error: 'render_failed', problems: r.issues } };
    const path = orderFilePath(rec.slug, `${channel}-${ref}`, r.pdf.sha256);
    if (!(await deps.storage.read(path))) await deps.storage.upload(path, r.pdf.bytes);
    await deps.insert('studio_files', { storage_object_path: path, design_slug: rec.slug, version: v.version, size: offer.size, kind: 'proof', order_ref: `${channel}:${ref}`, sha256: r.pdf.sha256, approved_by: null }, { ignoreDuplicates: true });
    void caller;
    return { status: 200, body: { ok: true, path, sha256: r.pdf.sha256, link: await deps.storage.sign(path, PROOF_LINK_SECONDS), texts: r.scene?.texts.map((t) => ({ field: t.field, text: t.text, scale: t.scale })) } };
  }

  async function approveProof(path: string, sha: string, caller: Caller) {
    const f = (await deps.db.select<FileRow>('studio_files', `storage_object_path=eq.${enc(path)}&select=*`))[0];
    if (!f || f.kind !== 'proof' || f.sha256 !== sha) return { status: 409, body: { error: 'proof_mismatch' } };
    if (!f.approved_at) await deps.update('studio_files', `storage_object_path=eq.${enc(path)}&approved_at=is.null`, { approved_by: caller.userId, approved_at: new Date().toISOString() });
    return { status: 200, body: { ok: true } };
  }

  async function draft(channel: OrderLine['channel'], ref: string, caller: Caller) {
    const line = await deps.loadOrderLine(channel, ref);
    if (!line) return { status: 404, body: { error: 'order_line_not_found' } };
    const d = await design(line.designSlug), v = await version(line.designSlug, line.designVersion);
    const rec = d && v ? toRecord(d, v) : null;
    const files = rec ? await deps.db.select<FileRow>('studio_files', `design_slug=eq.${enc(rec.slug)}&version=eq.${line.designVersion}&approved_at=not.is.null&select=*`) : [];
    const pl = rec ? lineById(rec.line) : null;
    const offer = rec && pl ? rec.offers.find((o) => productSlug(rec, pl, o.size) === line.productSlug) : undefined;
    const approvedFile = rec && isPersonalized(rec) ? files.find((f) => f.kind === 'proof' && f.order_ref === `${channel}:${ref}`) : files.find((f) => f.kind === 'static' && f.size === offer?.size);
    // Samples never touch the shop: their mapping is the verified product-line UID itself, so nothing has to be
    // provisioned, switched on or made live to print one. Website and Etsy lines need the shop's enabled mapping.
    const sampleUid = channel === 'sample' && pl && offer ? pl.sizes.find((s) => s.size === offer.size)?.productUid : undefined;
    const variants = sampleUid ? [{ gelato_product_uid: sampleUid, enabled: true }] : rec && pl && offer ? await deps.db.select<{ gelato_product_uid: string; enabled: boolean }>('shop_product_variants', `variant_key=eq.${pl.skuPart.toLowerCase()}-${offer.size}&select=gelato_product_uid,enabled,shop_products!inner(slug)&shop_products.slug=eq.${enc(rec.slug)}`) : [];
    const plan = await planDraft(line, {
      version: rec && v ? { design: rec, version: v.version, configSha256: v.config_sha256 } : null,
      approval: approvedFile ? { fileSha256: approvedFile.sha256, approvedBy: 'owner' } : null,
      mapping: variants[0] ? { productSlug: line.productSlug, productUid: variants[0].gelato_product_uid, enabled: variants[0].enabled } : null,
      build: await deps.buildDeps(), staticFile: approvedFile && rec && !isPersonalized(rec) ? await deps.storage.read(approvedFile.storage_object_path) : null, sha256: deps.sha256,
    });
    if (!plan.ok) return { status: 422, body: { error: 'draft_refused', problems: plan.problems } };
    const ledger: Ledger = {
      claim: (l, s, by) => deps.db.rpc<boolean>('studio_fulfillment_claim', { p_channel: l.channel, p_ref: l.externalRef, p_product: l.productSlug, p_design: l.designSlug, p_version: l.designVersion, p_sha: s, p_user: by }),
      finish: async (l, r) => { if (!(await deps.db.rpc<boolean>('studio_fulfillment_finish', { p_channel: l.channel, p_ref: l.externalRef, p_state: r.state, p_gelato: r.gelatoOrderId ?? null, p_code: r.code ?? null }))) throw new Error('ledger_finish_failed'); },
    };
    const result = await submitDraft(line, plan, caller.userId, {
      ledger, fetch: deps.gelato.fetch, gelatoKey: deps.gelato.key,
      storeAndSign: async (l, bytes, s) => {
        const path = rec && isPersonalized(rec) ? orderFilePath(rec.slug, `${l.channel}-${l.externalRef}`, s) : approvedFile!.storage_object_path;
        if (!(await deps.storage.read(path))) await deps.storage.upload(path, bytes);
        return deps.storage.sign(path, SIGN_SECONDS);
      },
    });
    const status = result.state === 'drafted' ? 200 : result.state === 'already_claimed' ? 409 : result.state === 'refused' ? 422 : 502;
    return { status, body: result };
  }

  // ---------------------------------------------------------------- asset registry

  async function assetRegister(raw: unknown, base64: unknown, caller: Caller) {
    if (!deps.assets) return { status: 503, body: { error: 'assets_not_configured' } };
    const r = raw as Registration;
    if (!r || typeof r !== 'object' || typeof base64 !== 'string' || base64.length > 36_000_000) return { status: 400, body: { error: 'invalid_registration' } };
    let bytes: Uint8Array;
    try { bytes = b64(base64); } catch { return { status: 400, body: { error: 'invalid_file' } }; }
    const problems = registrationProblems(r, bytes);
    if (r.kind === 'font') problems.push('fonts are registered from the repository (fonts.ts), not uploaded');
    if (problems.length) return { status: 422, body: { error: 'registration_invalid', problems } };
    if ((await deps.db.select('studio_assets', `kind=eq.${r.kind}&key=eq.${enc(r.key)}&select=key`)).length) return { status: 409, body: { error: 'asset_key_taken' } };
    const sha = await deps.sha256(bytes);
    const path = assetPath(r.kind, r.key, sha, r.mediaType);
    await deps.assets.upload(path, bytes, r.mediaType);
    await deps.insert('studio_assets', { kind: r.kind, key: r.key, storage_path: path, sha256: sha, media_type: r.mediaType, license_kind: r.license.kind, license_source: r.license.source.trim(),
      license_proof: r.license.proof.trim(), licensed_uses: r.license.uses, attribution: r.license.attribution ?? null, restrictions: r.license.restrictions ?? null,
      // Artwork: the server's own outline of the uploaded bytes (never the client's), locked at approval. The public
      // preview draws it, and only for artwork licensed for website use (studio_public_designs).
      meta: r.kind === 'artwork' ? { ...(r.meta ?? {}), path: artPathFromSvg(new TextDecoder().decode(bytes)) } : r.meta ?? {}, registered_by: caller.userId });
    return { status: 200, body: { ok: true, kind: r.kind, key: r.key, sha256: sha, approved: false } };
  }

  async function assetSet(kind: string, key: string, patch: Record<string, unknown>, guard: string) {
    if (!ASSET_KINDS.includes(kind as AssetKind) || !key) return { status: 400, body: { error: 'invalid_asset' } };
    const [a] = await deps.db.select<{ key: string; approved_at: string | null; retired_at: string | null }>('studio_assets', `kind=eq.${kind}&key=eq.${enc(key)}&select=key,approved_at,retired_at`);
    if (!a) return { status: 404, body: { error: 'not_found' } };
    await deps.update('studio_assets', `kind=eq.${kind}&key=eq.${enc(key)}&${guard}`, patch);
    return { status: 200, body: { ok: true } };
  }

  // ---------------------------------------------------------------- sample orders (owner test prints)

  async function sampleCreate(body: Record<string, unknown>, caller: Caller) {
    const slug = String(body.slug ?? ''), size = String(body.size ?? '');
    const d = await design(slug);
    // Any APPROVED version (default: the live one), so a design can be test-printed before go-live. Samples never
    // touch shop_products or variants: nothing is put on sale to print one.
    const ver = body.version === undefined || body.version === null ? d?.live_version : Number(body.version);
    if (!d || ver == null || !Number.isInteger(ver)) return { status: 409, body: { error: 'needs_approved_version' } };
    const v = await version(slug, ver);
    if (!v?.approved_at) return { status: 409, body: { error: 'needs_approved_version' } };
    const rec = toRecord(d, v);
    const pl = lineById(rec.line)!;
    if (!rec.offers.some((o) => o.offered && o.size === size)) return { status: 422, body: { error: 'size_not_offered' } };
    const norm = normalizeValues(engineByRef(rec.engine)!.schema(rec.config), body.values ?? {});
    if (!norm.ok) return { status: 422, body: { error: 'personalization_invalid', problems: norm.errors } };
    const recipient = parseRecipient(body.recipient);
    if (!recipient) return { status: 422, body: { error: 'recipient_invalid' } };
    const id = `s-${slug.slice(0, 40)}-${Date.now().toString(36)}`;
    await deps.insert('studio_sample_orders', { id, design_slug: slug, version: v.version, size, product_slug: productSlug(rec, pl, size), personalization: norm.value, recipient, created_by: caller.userId });
    return { status: 200, body: { ok: true, channel: 'sample', externalRef: id } };
  }

  // ---------------------------------------------------------------- listing media (Gemini Listing Image Studio)
  // The browser makes the derivatives and uploads every part straight to private storage with one-time URLs; the
  // server then measures what is actually stored. Approval (owner, full checklist) copies the website and Pinterest
  // JPEGs to the public bucket and records the order in one SQL transaction (studio_media_approve).

  async function mediaBegin(body: Record<string, unknown>) {
    if (!deps.assets?.signUpload) return { status: 503, body: { error: 'assets_not_configured' } };
    const slug = String(body.slug ?? ''), ver = Number(body.version), slot = String(body.slot ?? '') as SlotId, masterType = String(body.masterType ?? '');
    if (!SLOT_IDS.includes(slot) || !(MASTER.types as readonly string[]).includes(masterType)) return { status: 400, body: { error: 'invalid_media' } };
    const v = await version(slug, ver);
    if (!v?.approved_at) return { status: 409, body: { error: 'version_not_approved' } };
    const id = crypto.randomUUID();
    const parts = { master: mediaPart(slug, ver, id, 'master', EXT[masterType]), etsy: mediaPart(slug, ver, id, 'etsy', 'jpg'), website: mediaPart(slug, ver, id, 'website', 'jpg'), pinterest: mediaPart(slug, ver, id, 'pinterest', 'jpg') };
    const uploads: Record<string, string> = {};
    for (const [k, p] of Object.entries(parts)) uploads[k] = await deps.assets.signUpload(p);
    return { status: 200, body: { ok: true, id, uploads } };
  }

  async function mediaCommit(body: Record<string, unknown>, caller: Caller) {
    if (!deps.assets) return { status: 503, body: { error: 'assets_not_configured' } };
    const id = String(body.id ?? ''), slug = String(body.slug ?? ''), ver = Number(body.version), slot = String(body.slot ?? '') as SlotId;
    const masterType = String(body.masterType ?? ''), alt = typeof body.alt === 'string' ? body.alt.trim() : '';
    const promptSha = typeof body.promptSha256 === 'string' && /^[0-9a-f]{64}$/.test(body.promptSha256) ? body.promptSha256 : null;
    if (!UUID.test(id) || !SLOT_IDS.includes(slot) || !EXT[masterType] || !alt || alt.length > ALT_MAX) return { status: 400, body: { error: 'invalid_media' } };
    if (slot !== 'real-photo' && !promptSha) return { status: 400, body: { error: 'prompt_sha256_required' } };
    const v = await version(slug, ver);
    if (!v?.approved_at) return { status: 409, body: { error: 'version_not_approved' } };
    const paths = { master: mediaPart(slug, ver, id, 'master', EXT[masterType]), etsy: mediaPart(slug, ver, id, 'etsy', 'jpg'), website: mediaPart(slug, ver, id, 'website', 'jpg'), pinterest: mediaPart(slug, ver, id, 'pinterest', 'jpg') };
    const bytes = { master: await deps.assets.read(paths.master), etsy: await deps.assets.read(paths.etsy), website: await deps.assets.read(paths.website), pinterest: await deps.assets.read(paths.pinterest) };
    const checked = checkParts(slot, bytes);
    if (!checked.ok) return { status: 422, body: { error: 'media_invalid', parts: checked.parts } };
    const rec = async (k: 'master' | DerivativeKind): Promise<MediaPartRec> => { const c = checked.parts.find((x) => x.part === k)!; return { path: paths[k], sha256: await deps.sha256(bytes[k]!), type: c.type!, w: c.w, h: c.h, bytes: c.bytes }; };
    const row = { id, design_slug: slug, version: ver, slot, source: slot === 'real-photo' ? 'real_photo' : 'gemini', prompt_sha256: slot === 'real-photo' ? null : promptSha,
      plan_version: IMAGE_PLAN_VERSION, master: await rec('master'), etsy: await rec('etsy'), website: await rec('website'), pinterest: await rec('pinterest'),
      alt_text: alt, checks: { ok: true, parts: checked.parts }, status: 'pending', created_by: caller.userId };
    await deps.insert('studio_media', row);
    return { status: 200, body: { ok: true, id, status: 'pending', warnings: checked.parts.flatMap((p) => p.warnings) } };
  }

  async function mediaReview(body: Record<string, unknown>, caller: Caller) {
    const id = String(body.id ?? ''), decision = body.decision, note = typeof body.note === 'string' ? body.note.slice(0, 1000) : null;
    if (!UUID.test(id) || (decision !== 'approve' && decision !== 'reject')) return { status: 400, body: { error: 'invalid_review' } };
    const [m] = await deps.db.select<MediaDbRow>('studio_media', `id=eq.${id}&select=*`);
    if (!m) return { status: 404, body: { error: 'not_found' } };
    if (m.status !== 'pending') return { status: 409, body: { error: 'already_decided' } };
    if (decision === 'reject') {
      await deps.update('studio_media', `id=eq.${id}&status=eq.pending`, { status: 'rejected', review: body.review ?? {}, review_note: note, reviewed_by: caller.userId, reviewed_at: new Date().toISOString() });
      return { status: 200, body: { ok: true, status: 'rejected' } };
    }
    if (!reviewComplete(m.slot, body.review)) return { status: 422, body: { error: 'review_incomplete', detail: 'tick every checklist item after comparing with the references' } };
    if (!m.checks?.ok || !deps.assets || !deps.publicMedia) return { status: 409, body: { error: deps.publicMedia ? 'media_checks_failed' : 'public_bucket_not_configured' } };
    // Re-read and re-hash what was reviewed: what goes public is byte-for-byte what was measured.
    const copy = async (part: 'website' | 'pinterest', tag: 'web' | 'pin') => {
      const b = await deps.assets!.read(m[part].path);
      if (!b || (await deps.sha256(b)) !== m[part].sha256) throw new Error(`media_${part}_changed`);
      const path = `media/${m.design_slug}/v${m.version}/${m.id}-${tag}-${m[part].sha256.slice(0, 12)}.jpg`;
      await deps.publicMedia!.upload(path, b, 'image/jpeg');
      return path;
    };
    const web = await copy('website', 'web'), pin = await copy('pinterest', 'pin');
    const rank = await deps.db.rpc<number>('studio_media_approve', { p_id: id, p_review: body.review, p_note: note, p_user: caller.userId, p_web: web, p_pin: pin });
    return { status: 200, body: { ok: true, status: 'approved', rank } };
  }

  async function mediaLinks(body: Record<string, unknown>) {
    if (!deps.assets) return { status: 503, body: { error: 'assets_not_configured' } };
    const slug = String(body.slug ?? ''), ver = Number(body.version);
    const rows = await deps.db.select<MediaDbRow>('studio_media', `design_slug=eq.${enc(slug)}&version=eq.${ver}&status=in.(pending,approved)&select=id,etsy,website,pinterest,master`);
    const links: Record<string, Record<string, string>> = {};
    for (const r of rows.slice(0, 40)) links[r.id] = { etsy: await deps.assets.sign(r.etsy.path, PROOF_LINK_SECONDS), pinterest: await deps.assets.sign(r.pinterest.path, PROOF_LINK_SECONDS), master: await deps.assets.sign(r.master.path, PROOF_LINK_SECONDS) };
    return { status: 200, body: { ok: true, links } };
  }

  // ---------------------------------------------------------------- Etsy

  const opsDeps = () => ({ db: deps.db, insert: deps.insert, update: deps.update, readAsset: (p: string) => deps.assets!.read(p), etsy: deps.etsy! });

  async function etsyTemplate(listingId: string, caller: Caller) {
    const etsy = deps.etsy!;
    const listing = await etsy.get<Record<string, unknown>>(`listings/${listingId}`);
    const inventory = await etsy.get<Parameters<typeof templateFrom>[2]>(`listings/${listingId}/inventory`);
    const t = templateFrom(listingId, listing, inventory);
    if (!t.ok) return { status: 422, body: { error: 'template_invalid', problems: t.problems } };
    await deps.insert('studio_etsy_settings', { id: true, template_listing_id: listingId, template: t.template, template_read_at: new Date().toISOString(), updated_by: caller.userId }, { ignoreDuplicates: true });
    await deps.update('studio_etsy_settings', 'id=eq.true', { template_listing_id: listingId, template: t.template, template_read_at: new Date().toISOString(), updated_by: caller.userId });
    return { status: 200, body: { ok: true, template: t.template } };
  }

  async function batchPropose(items: unknown, caller: Caller) {
    const list = Array.isArray(items) ? items.map((i) => ({ slug: String((i as { slug?: unknown }).slug ?? ''), version: Number((i as { version?: unknown }).version) })) : [];
    if (!list.length || list.length > 25 || list.some((i) => !i.slug || !Number.isInteger(i.version)) || new Set(list.map((i) => `${i.slug}@${i.version}`)).size !== list.length) return { status: 400, body: { error: 'one_to_25_unique_items' } };
    const [settings] = await deps.db.select<{ template: never }>('studio_etsy_settings', 'select=template');
    const scopes = (await deps.etsy!.scopes()).scopes;
    // batchApproved: true here only to show every OTHER problem; the real run checks the stored approval.
    const plans = await Promise.all(list.map((i) => draftPlan(opsDeps(), i.slug, i.version, { template: settings?.template ?? null, scopes, batchApproved: true })));
    const blocked = plans.filter((p) => p.problems.length);
    if (blocked.length) return { status: 422, body: { error: 'batch_has_problems', plans } };
    const [b] = await deps.insert('studio_etsy_batches', { items: list, proposed_by: caller.userId }) as { id: string }[];
    return { status: 200, body: { ok: true, batchId: b.id, plans, next: 'review the plans, then approve this batch' } };
  }

  // ---------------------------------------------------------------- pricing audit (report only)

  async function priceAudit() {
    const variants = await deps.db.select<{ variant_key: string; price_cents: number; gelato_product_uid: string | null; enabled: boolean; shop_products: { slug: string; active: boolean } }>(
      'shop_product_variants', 'select=variant_key,price_cents,gelato_product_uid,enabled,shop_products!inner(slug,active)&gelato_product_uid=not.is.null');
    const sizes = PRODUCT_LINES.flatMap((l) => l.sizes);
    const studio = await deps.db.select<DesignRow>('studio_designs', 'select=slug,line,offers');
    const etsyBySlugSize = new Map(studio.flatMap((d) => d.offers.map((o) => [`${d.slug}:${o.size}`, o.etsyPriceCents] as const)));
    const rows = variants.flatMap((v) => {
      const s = sizes.find((x) => x.productUid === v.gelato_product_uid);
      if (!s) return [];
      return [{ slug: v.shop_products.slug, label: `${v.variant_key}${v.enabled && v.shop_products.active ? ' (on sale)' : ''}`, costs: s, websiteCents: v.price_cents, etsyCents: etsyBySlugSize.get(`${v.shop_products.slug}:${s.size}`) ?? null }];
    });
    const report = auditPrices(rows);
    return { status: 200, body: { ok: true, policy: PRICING_POLICY, report, unknownCosts: variants.filter((v) => !sizes.some((x) => x.productUid === v.gelato_product_uid)).map((v) => `${v.shop_products.slug}/${v.variant_key}`) } };
  }

  return async (req: Request): Promise<Response> => {
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } });
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const caller = await deps.authorize(req).catch(() => null);
    if (!caller) return json({ error: 'forbidden' }, 403);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: 'invalid_json' }, 400); }
    const action = body?.action;
    try {
      if (action === 'catalog') return json(await catalog());
      if (action === 'price-audit') return json((await priceAudit()).body);
      if (action === 'validate') {
        const d = body.design as DesignRecord;
        return json(d && typeof d === 'object' ? validate(d, { slugs: new Set(), codes: new Set() }) : { error: 'invalid_design' }, d ? 200 : 400);
      }
      // Anyone on the shop team may upload listing images and see them; only the owner decides.
      if (action === 'media-begin') { const r = await mediaBegin(body); return json(r.body, r.status); }
      if (action === 'media-commit') { const r = await mediaCommit(body, caller); return json(r.body, r.status); }
      if (action === 'media-links') { const r = await mediaLinks(body); return json(r.body, r.status); }
      if (caller.role !== 'owner') return json({ error: 'owner_required' }, 403);
      const slug = typeof body.slug === 'string' ? body.slug : '';
      const ver = Number(body.version);
      const channel = body.channel as OrderLine['channel'];
      const ref = typeof body.externalRef === 'string' && /^[0-9a-z-]{1,64}$/.test(body.externalRef) ? body.externalRef : '';
      const okRef = ['website', 'etsy', 'sample'].includes(channel) && ref;
      let r: { status: number; body: unknown };
      if (action === 'save') r = await save(body.design, caller);
      else if (action === 'approve' && slug && Number.isInteger(ver)) r = await approve(slug, ver, caller);
      else if (action === 'provision' && slug) r = await provision(slug);
      else if (action === 'go-live' && slug && Number.isInteger(ver)) {
        await deps.update('studio_designs', `slug=eq.${enc(slug)}`, { live_version: ver, status: 'approved' });
        r = { status: 200, body: { ok: true, sales: 'off' } };
      } else if (action === 'proof' && okRef) r = await proof(channel, ref, caller);
      else if (action === 'approve-proof' && typeof body.path === 'string' && typeof body.sha256 === 'string') r = await approveProof(body.path, body.sha256, caller);
      else if (action === 'draft' && okRef) r = await draft(channel, ref, caller);
      else if (action === 'sample-create') r = await sampleCreate(body, caller);
      else if (action === 'asset-register') r = await assetRegister(body.registration, body.file, caller);
      else if (action === 'asset-approve') r = await assetSet(String(body.kind), String(body.key ?? ''), { approved_by: caller.userId, approved_at: new Date().toISOString() }, 'approved_at=is.null&retired_at=is.null');
      else if (action === 'asset-retire') r = await assetSet(String(body.kind), String(body.key ?? ''), { retired_at: new Date().toISOString() }, 'retired_at=is.null');
      else if (action === 'asset-link' && deps.assets) {
        const [a] = await deps.db.select<{ storage_path: string | null }>('studio_assets', `kind=eq.${enc(String(body.kind))}&key=eq.${enc(String(body.key ?? ''))}&select=storage_path`);
        r = a?.storage_path ? { status: 200, body: { ok: true, link: await deps.assets.sign(a.storage_path, PROOF_LINK_SECONDS) } } : { status: 404, body: { error: 'not_found' } };
      } else if (action === 'media-review') r = await mediaReview(body, caller);
      else if (action === 'media-order' && slug && Number.isInteger(ver) && Array.isArray(body.ids) && body.ids.every((x) => typeof x === 'string' && UUID.test(x))) {
        await deps.db.rpc('studio_media_reorder', { p_slug: slug, p_version: ver, p_ids: body.ids });
        r = { status: 200, body: { ok: true } };
      }
      else if (action === 'price-audit') r = await priceAudit();
      else if (String(action).startsWith('etsy-') && !deps.etsy) r = { status: 503, body: { error: 'etsy_not_configured' } };
      else if (action === 'etsy-template' && typeof body.listingId === 'string' && /^[0-9]{1,20}$/.test(body.listingId)) r = await etsyTemplate(body.listingId, caller);
      else if (action === 'etsy-batch-propose') r = await batchPropose(body.items, caller);
      else if (action === 'etsy-batch-approve' && typeof body.batchId === 'string') {
        await deps.update('studio_etsy_batches', `id=eq.${enc(body.batchId)}&approved_at=is.null`, { approved_by: caller.userId, approved_at: new Date().toISOString() });
        const [b] = await deps.db.select<{ approved_at: string | null }>('studio_etsy_batches', `id=eq.${enc(body.batchId)}&select=approved_at`);
        r = b?.approved_at ? { status: 200, body: { ok: true } } : { status: 404, body: { error: 'batch_not_found' } };
      } else if (action === 'etsy-batch-run' && typeof body.batchId === 'string') r = deps.assets ? await runBatch(opsDeps(), body.batchId, caller.userId) : { status: 503, body: { error: 'assets_not_configured' } };
      else if (action === 'etsy-import') r = { status: 200, body: { ok: true, ...(await importOrders(opsDeps())) } };
      else r = { status: 400, body: { error: 'unknown_action' } };
      return json(r.body, r.status);
    } catch (e) {
      // Never echo internals or signed links; the code is enough to look up in the logs.
      return json({ error: 'failed', code: (e as Error).message.slice(0, 80) }, 500);
    }
  };
}
