// studio-admin handler: access control, versioned saves, approval, provisioning (sales stay off) and the
// unpaid Gelato draft, against an in-memory stand-in for PostgREST and Storage.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { createStudioAdminHandler, type Caller } from '../supabase/functions/_shared/studio/admin-handler';
import { loadStudioFonts, FONT_KEYS } from '../supabase/functions/_shared/studio/fonts';
import { configHash, type BuildDeps, type DesignRecord } from '../supabase/functions/_shared/studio/design';
import type { OrderLine } from '../supabase/functions/_shared/studio/fulfillment';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const seed = (slug: string): DesignRecord => JSON.parse(readFileSync(`design/studio/designs/${slug}.json`, 'utf8'));
let build: BuildDeps;
beforeAll(async () => {
  build = { pdfLib: PDFLib as never, fonts: await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)), FONT_KEYS), assets: {} };
});

type Row = Record<string, unknown>;
const KEYS: Record<string, string[]> = { studio_designs: ['slug'], studio_design_versions: ['design_slug', 'version'], studio_files: ['storage_object_path'], shop_products: ['slug'], shop_product_variants: ['product_id', 'variant_key'], shop_personalized_products: ['slug'], studio_etsy_listings: ['design_slug', 'version'], studio_etsy_orders: ['transaction_id'], studio_listing_images: ['design_slug', 'version', 'rank'], studio_sample_orders: ['id'], studio_assets: ['kind', 'key'], studio_etsy_settings: ['id'], studio_asset_uses: ['kind', 'key', 'design_slug', 'version', 'use'], studio_price_floors: ['product_id', 'variant_key'], studio_media: ['id'] };

function fakeWorld() {
  const t: Record<string, Row[]> = { studio_designs: [], studio_design_versions: [], studio_files: [], shop_products: [], shop_product_variants: [], shop_personalized_products: [], shop_wall_art_designs: [{ slug: 'you-belong-here-literary', sku_code: 'YBHL', title: 'x', status: 'draft' }], ledger: [],
    // As the migration seeds them: every repository font, approved for every use.
    studio_assets: FONT_KEYS.map((key) => ({ kind: 'font', key, approved_at: '2026-12-04T00:00:00Z', retired_at: null, licensed_uses: ['print', 'listing', 'website', 'pinterest'] })) };
  const match = (row: Row, q: string) => q.split('&').every((part) => {
    const [col, cond] = part.split('=');
    if (!cond || ['select', 'order'].includes(col) || col.includes('.') || !(col in row || cond.startsWith('is.') || cond.startsWith('not.'))) return true;
    const v = row[col];
    if (cond === 'is.null') return v == null;
    if (cond === 'not.is.null') return v != null;
    if (cond.startsWith('eq.')) return String(v) === decodeURIComponent(cond.slice(3));
    if (cond.startsWith('neq.')) return String(v) !== decodeURIComponent(cond.slice(4));
    if (cond.startsWith('not.is.null')) return v != null;
    return true;
  });
  const storage = new Map<string, Uint8Array>();
  const gelatoCalls: Row[] = [];
  const orderLines = new Map<string, OrderLine>();
  let id = 0;
  return {
    t, storage, gelatoCalls, orderLines,
    deps: (caller: Caller | null, extra: Record<string, unknown> = {}) => ({
      ...extra,
      allowedOrigins: ['https://www.organizedmomcollective.com'],
      authorize: async () => caller,
      db: {
        select: async <T,>(table: string, q: string) => (t[table] ?? []).filter((r) => match(r, q)).sort((a, b) => (q.includes('order=version.desc') ? Number(b.version) - Number(a.version) : 0)) as T[],
        rpc: async <T,>(name: string, a: Record<string, unknown>) => {
          if (name === 'studio_media_approve') {
            const m = t.studio_media.find((x) => x.id === a.p_id)!;
            const prev = t.studio_media.find((x) => x.design_slug === m.design_slug && x.version === m.version && x.slot === m.slot && x.status === 'approved');
            const rank = prev ? prev.rank : t.studio_media.filter((x) => x.design_slug === m.design_slug && x.status === 'approved').length + 1;
            if (prev) Object.assign(prev, { status: 'replaced', rank: null });
            Object.assign(m, { status: 'approved', rank, review: a.p_review, public_web: a.p_web, public_pin: a.p_pin });
            return rank as T;
          }
          if (name === 'studio_media_reorder') { (a.p_ids as string[]).forEach((id, i) => { t.studio_media.find((x) => x.id === id)!.rank = i + 1; }); return null as T; }
          if (name === 'studio_fulfillment_claim') {
            if (t.ledger.some((r) => r.channel === a.p_channel && r.ref === a.p_ref)) return false as T;
            t.ledger.push({ channel: a.p_channel, ref: a.p_ref, state: 'claimed' }); return true as T;
          }
          const r = t.ledger.find((x) => x.channel === a.p_channel && x.ref === a.p_ref && x.state === 'claimed');
          if (!r) return false as T;
          r.state = a.p_state; r.gelato = a.p_gelato; return true as T;
        },
      },
      insert: async (table: string, row: Row, opts?: { ignoreDuplicates?: boolean }) => {
        t[table] ??= [];
        const keys = KEYS[table] ?? [];
        if (keys.length && t[table].some((r) => keys.every((k) => r[k] === row[k]))) { if (opts?.ignoreDuplicates) return []; throw new Error(`insert_${table}_409`); }
        const full = { id: `id-${++id}`, approved_at: null, ...row };
        t[table].push(full);
        return [full];
      },
      update: async (table: string, filter: string, patch: Row) => { for (const r of t[table].filter((x) => match(x, filter))) Object.assign(r, patch); },
      storage: {
        upload: async (p: string, b: Uint8Array) => { if (!storage.has(p)) storage.set(p, b); },
        read: async (p: string) => storage.get(p) ?? null,
        sign: async (p: string) => `https://project.supabase.co/storage/v1/object/sign/gelato-print-files/${p}?token=t`,
      },
      buildDeps: async () => build,
      sha256: async (b: Uint8Array) => sha(b),
      loadOrderLine: async (c: string, r: string) => orderLines.get(`${c}:${r}`) ?? null,
      gelato: { key: 'k', fetch: (async (_u: string, init: RequestInit) => { gelatoCalls.push(JSON.parse(String(init.body))); return Response.json({ id: `g-${gelatoCalls.length}` }); }) as unknown as typeof fetch },
    }),
  };
}

const OWNER: Caller = { userId: '00000000-0000-4000-8000-000000000001', role: 'owner' };
const STAFF: Caller = { userId: '00000000-0000-4000-8000-000000000002', role: 'staff' };
const call = async (h: (r: Request) => Promise<Response>, body: unknown) => {
  const r = await h(new Request('https://x/functions/v1/studio-admin', { method: 'POST', headers: { origin: 'https://www.organizedmomcollective.com' }, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() as Record<string, unknown> };
};

describe('access control', () => {
  it('anonymous callers get nothing', async () => {
    const w = fakeWorld();
    expect((await call(createStudioAdminHandler(w.deps(null)), { action: 'catalog' })).status).toBe(403);
  });
  it('staff can read the catalog and validate, but every write needs the owner', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(STAFF));
    expect((await call(h, { action: 'catalog' })).status).toBe(200);
    expect((await call(h, { action: 'validate', design: seed('family-name-script') })).status).toBe(200);
    for (const action of ['save', 'approve', 'provision', 'go-live', 'proof', 'approve-proof', 'draft']) {
      const r = await call(h, { action, design: seed('family-name-script'), slug: 'family-name-script', version: 1, channel: 'website', externalRef: 'x' });
      expect(r, action).toEqual({ status: 403, body: { error: 'owner_required' } });
    }
    expect(w.t.studio_designs.length).toBe(0);
  });
  it('rejects non-POST and malformed input', async () => {
    const h = createStudioAdminHandler(fakeWorld().deps(OWNER));
    expect((await h(new Request('https://x', { method: 'GET' }))).status).toBe(405);
    expect((await h(new Request('https://x', { method: 'POST', body: '{' }))).status).toBe(400);
    expect((await call(h, { action: 'draft', channel: 'website', externalRef: '../../etc' })).status).toBe(400);
  });
});

describe('owner workflow', () => {
  it('save → new version only when the config changes; identity is fixed; a slug taken by wall art is refused', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    const d = seed('family-name-script');
    expect((await call(h, { action: 'save', design: d })).body).toMatchObject({ ok: true, version: 1, created: true });
    expect((await call(h, { action: 'save', design: { ...d, title: 'Family Name Script Print' } })).body).toMatchObject({ version: 1, created: false });
    const changed = structuredClone(d); changed.config.palette.ink = '#111111';
    expect((await call(h, { action: 'save', design: changed })).body).toMatchObject({ version: 2, created: true });
    expect((await call(h, { action: 'save', design: { ...d, skuCode: 'ZZZ' } })).status).toBe(409);
    expect((await call(h, { action: 'save', design: { ...seed('our-kids-names'), slug: 'you-belong-here-literary' } })).body.problems).toEqual(expect.arrayContaining([expect.stringContaining('already used')]));
    const bad = structuredClone(d); bad.offers[0].priceCents = 4000;
    expect((await call(h, { action: 'save', design: bad })).status).toBe(422);
  });

  it('static design: approve stores content-addressed files once, provision creates an inactive product with disabled mappings', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    const d = seed('as-for-me-and-my-house');
    await call(h, { action: 'save', design: d });
    const a = await call(h, { action: 'approve', slug: d.slug, version: 1 });
    expect(a.status).toBe(200);
    expect(w.storage.size).toBe(5);
    expect(w.t.studio_files.every((f) => f.kind === 'static' && f.approved_at)).toBe(true);
    expect((await call(h, { action: 'approve', slug: d.slug, version: 1 })).status).toBe(409);
    expect((await call(h, { action: 'provision', slug: d.slug })).status).toBe(409);
    await call(h, { action: 'go-live', slug: d.slug, version: 1 });
    const p = await call(h, { action: 'provision', slug: d.slug });
    expect(p.body).toMatchObject({ ok: true, sales: 'off' });
    expect(w.t.shop_products[0]).toMatchObject({ slug: d.slug, active: false, stock: 0 });
    expect(w.t.shop_product_variants.length).toBe(5);
    expect(w.t.shop_product_variants.every((v) => v.enabled === false)).toBe(true);
    await call(h, { action: 'provision', slug: d.slug });
    expect(w.t.shop_product_variants.length).toBe(5);
  }, 60000);

  it('personalized order: proof → owner approval → exactly one unpaid Gelato draft', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    const d = seed('family-name-script');
    await call(h, { action: 'save', design: d });
    expect((await call(h, { action: 'approve', slug: d.slug, version: 1 })).status).toBe(200);
    await call(h, { action: 'go-live', slug: d.slug, version: 1 });
    await call(h, { action: 'provision', slug: d.slug });
    const line: OrderLine = {
      channel: 'website', externalRef: '9f1c2d3e-0000-4000-8000-00000000abcd', productSlug: 'family-name-script-wood-16x20', quantity: 1, designSlug: d.slug, designVersion: 1,
      configSha256: await configHash(d), personalization: { surname: 'Nguyễn', established: '2019' }, paid: true, unitPriceCents: 9999,
      recipient: { firstName: 'A', lastName: 'B', addressLine1: '1 Main', city: 'Springfield', state: 'IL', postCode: '62701', country: 'US', email: 'a@example.com' },
    };
    w.orderLines.set(`website:${line.externalRef}`, line);
    const req = { channel: 'website', externalRef: line.externalRef };
    // Before approval: refused, nothing sent.
    expect((await call(h, { action: 'draft', ...req })).status).toBe(422);
    // A letter the design's font can't draw is refused at proof time, never substituted.
    const noGlyph = await call(h, { action: 'proof', ...req });
    expect(noGlyph.body).toMatchObject({ error: 'render_failed', problems: [{ code: 'missing_glyphs', detail: 'ễ' }] });
    w.orderLines.set(`website:${line.externalRef}`, { ...line, personalization: { surname: 'Muñoz', established: '2019' } });
    const proof = await call(h, { action: 'proof', ...req });
    expect(proof.status).toBe(200);
    expect((proof.body.texts as { text: string }[]).map((x) => x.text)).toContain('Muñoz');
    // Mappings are disabled until the owner turns sales on: still refused.
    await call(h, { action: 'approve-proof', path: proof.body.path, sha256: proof.body.sha256 });
    const disabled = await call(h, { action: 'draft', ...req });
    expect(disabled.body.problems).toContain('Gelato mapping disabled');
    expect(w.gelatoCalls.length).toBe(0);
    // The owner enables the 16 × 20 mapping (Products & stock in production).
    w.t.shop_product_variants.find((v) => v.variant_key === 'wood-16x20')!.enabled = true;
    const ok = await call(h, { action: 'draft', ...req });
    expect(ok).toEqual({ status: 200, body: { state: 'drafted', gelatoOrderId: 'g-1' } });
    expect(w.gelatoCalls[0]).toMatchObject({ orderType: 'draft', orderReferenceId: `omc-website-${line.externalRef}` });
    expect((await call(h, { action: 'draft', ...req })).status).toBe(409);
    expect(w.gelatoCalls.length).toBe(1);
    // A proof approval can't be swapped for a different file.
    expect((await call(h, { action: 'approve-proof', path: proof.body.path, sha256: 'f'.repeat(64) })).status).toBe(409);
  }, 60000);
});

// ------------------------------------------------------------------------------------ Etsy, samples, images, registry

const png = (w: number, h: number) => {
  const b = new Uint8Array(64); b.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return Buffer.from(b).toString('base64');
};
/** A minimal baseline JPEG header (SOF0) that image-plan.ts imageInfo reads. */
const jpeg = (w: number, h: number, pad = 0) => {
  const b = new Uint8Array(32 + pad); b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255]); return b;
};
const pngBytes = (w: number, h: number) => Uint8Array.from(Buffer.from(png(w, h), 'base64'));
const GEMINI_REVIEW = Object.fromEntries(['text_exact', 'artwork_exact', 'proportions', 'frame_spec', 'scale', 'crop_safe', 'no_false_claims', 'ai_artifacts', 'etsy_honest'].map((k) => [k, true]));
const PHOTO_REVIEW = { real_unedited: true, matches_product: true, crop_safe: true, quality: true };
/** The image studio's browser side: begin → PUT every part to its signed URL → commit. */
async function uploadMedia(h: (r: Request) => Promise<Response>, files: Map<string, Uint8Array>, slug: string, slot: string, master = pngBytes(3000, 2400), parts: Partial<Record<'etsy' | 'website' | 'pinterest', Uint8Array>> = {}) {
  const begin = await call(h, { action: 'media-begin', slug, version: 1, slot, masterType: 'image/png' });
  if (begin.status !== 200) return begin;
  const up = begin.body.uploads as Record<string, string>;
  const bytes = { master, etsy: parts.etsy ?? jpeg(3000, 2400), website: parts.website ?? jpeg(1600, 1280), pinterest: parts.pinterest ?? jpeg(1000, 1500) };
  for (const [k, url] of Object.entries(up)) files.set(url.replace('upload://', ''), bytes[k as keyof typeof bytes]);
  return call(h, { action: 'media-commit', id: begin.body.id, slug, version: 1, slot, masterType: 'image/png', alt: `${slot} image`, promptSha256: slot === 'real-photo' ? undefined : 'a'.repeat(64) });
}
async function approvedSet(h: (r: Request) => Promise<Response>, files: Map<string, Uint8Array>, slug: string, slots = ['hero', 'real-photo', 'entryway', 'living-room', 'closeup', 'frame-detail']) {
  for (const slot of slots) {
    const up = await uploadMedia(h, files, slug, slot);
    expect(up.status, slot).toBe(200);
    expect((await call(h, { action: 'media-review', id: up.body.id, decision: 'approve', review: slot === 'real-photo' ? PHOTO_REVIEW : GEMINI_REVIEW })).status, slot).toBe(200);
  }
}
const mediaStore = (files: Map<string, Uint8Array>, published?: Map<string, Uint8Array>) => ({
  assets: { upload: async (p: string, b: Uint8Array) => { if (!files.has(p)) files.set(p, b); }, read: async (p: string) => files.get(p) ?? null, sign: async (p: string) => `signed://${p}`, signUpload: async (p: string) => `upload://${p}` },
  publicMedia: { upload: async (p: string, b: Uint8Array) => { published?.set(p, b); } },
});
const TEMPLATE_LISTING = { listing_id: 111, type: 'physical', who_made: 'i_did', when_made: 'made_to_order', is_supply: false, taxonomy_id: 2078, shipping_profile_id: 555, return_policy_id: 777, readiness_state_id: 999 };
const TEMPLATE_INV = { products: [{ property_values: [{ property_id: 100, property_name: 'Size', scale_id: 327, value_ids: [5001], values: ['12 x 16 in'] }], offerings: [{ readiness_state_id: 999 }] }] };

function fakeEtsy(opts: { failAt?: string; status?: number } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let next = 9000;
  return {
    calls,
    receipts: [] as unknown[],
    api: {
      scopes: async () => ({ scopes: ['listings_r', 'listings_w', 'transactions_r'] }),
      get: async <T,>(path: string) => (path.endsWith('/inventory') ? TEMPLATE_INV : TEMPLATE_LISTING) as T,
      send: async <T,>(method: string, path: string, body: unknown) => {
        calls.push({ method, path, body });
        if (opts.failAt && path.includes(opts.failAt)) throw Object.assign(new Error('etsy'), { status: opts.status ?? 400 });
        return (path === 'shops/{shop_id}/listings' ? { listing_id: ++next } : {}) as T;
      },
      receipts: async () => [] as never[],
    },
  };
}

async function liveDesign(h: (r: Request) => Promise<Response>, slug = 'family-name-script') {
  const d = seed(slug);
  await call(h, { action: 'save', design: d });
  expect((await call(h, { action: 'approve', slug: d.slug, version: 1 })).status).toBe(200);
  await call(h, { action: 'go-live', slug: d.slug, version: 1 });
  await call(h, { action: 'provision', slug: d.slug });
  return d;
}

describe('Etsy drafts behind explicit batch approval', () => {
  it('propose shows the plan; run refuses until approved; then exactly one DRAFT per version, never active', async () => {
    const w = fakeWorld();
    const etsy = fakeEtsy();
    const files = new Map<string, Uint8Array>();
    const h = createStudioAdminHandler(w.deps(OWNER, { etsy: etsy.api, ...mediaStore(files) }) as never);
    const d = await liveDesign(h);
    // No template, no images: the proposal is refused with reasons, nothing sent.
    const early = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    expect(early.status).toBe(422);
    expect(JSON.stringify(early.body)).toMatch(/no template listing configured/);
    expect((await call(h, { action: 'etsy-template', listingId: '111' })).status).toBe(200);
    // Images: only the hero so far, no real photo → refused with the reason.
    await approvedSet(h, files, d.slug, ['hero']);
    const thin = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    expect(JSON.stringify(thin.body)).toMatch(/no approved real photo/);
    await approvedSet(h, files, d.slug, ['real-photo', 'entryway', 'living-room', 'closeup', 'frame-detail']);
    const prop = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    expect(prop.status).toBe(200);
    const batchId = prop.body.batchId as string;
    w.t.studio_etsy_batches[0].id = batchId;
    expect((await call(h, { action: 'etsy-batch-run', batchId })).body).toEqual({ error: 'batch_not_approved' });
    expect(etsy.calls.length).toBe(0);
    expect((await call(h, { action: 'etsy-batch-approve', batchId })).status).toBe(200);
    const run = await call(h, { action: 'etsy-batch-run', batchId });
    expect(run.body.items).toEqual([{ slug: d.slug, version: 1, state: 'draft', listingId: '9001' }]);
    expect(etsy.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['POST shops/{shop_id}/listings', ...Array(6).fill('POST shops/{shop_id}/listings/9001/images'), 'PUT listings/9001/inventory', 'POST shops/{shop_id}/listings/9001/personalization']);
    // Images go up in the approved order, as the Etsy JPEGs, ranks 1..n.
    expect(etsy.calls.slice(1, 7).map((c) => (c.body as FormData).get('rank'))).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(((etsy.calls[1].body as FormData).get('image') as Blob).type).toBe('image/jpeg');
    const form = etsy.calls[0].body as URLSearchParams;
    expect(form.get('description')).toMatch(/AI-generated images made from our exact artwork file/);
    expect(form.get('state')).toBeNull();
    expect(form.get('when_made')).toBe('made_to_order');
    expect(etsy.calls.every((c) => !String(c.body instanceof URLSearchParams ? c.body.toString() : typeof c.body === 'string' ? c.body : '').includes('active'))).toBe(true);
    const inv = JSON.parse(etsy.calls[7].body as string);
    expect(inv.products[0].property_values[0].values[0]).not.toMatch(/[()]/);
    expect(inv.products[0].property_values[0].value_ids).toEqual([5001]);
    // A second run of the same batch sends nothing.
    await call(h, { action: 'etsy-batch-run', batchId });
    expect(etsy.calls.length).toBe(9);
  }, 60000);

  it('an Etsy refusal is recorded with its step and never retried automatically past the listing', async () => {
    const w = fakeWorld();
    const etsy = fakeEtsy({ failAt: '/inventory', status: 400 });
    const files = new Map<string, Uint8Array>();
    const h = createStudioAdminHandler(w.deps(OWNER, { etsy: etsy.api, ...mediaStore(files) }) as never);
    const d = await liveDesign(h);
    await call(h, { action: 'etsy-template', listingId: '111' });
    await approvedSet(h, files, d.slug);
    const prop = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    w.t.studio_etsy_batches[0].id = prop.body.batchId;
    await call(h, { action: 'etsy-batch-approve', batchId: prop.body.batchId });
    const run = await call(h, { action: 'etsy-batch-run', batchId: prop.body.batchId });
    expect(run.body.items).toEqual([expect.objectContaining({ state: 'failed', listingId: '9001', error: 'inventory:400' })]);
    const before = etsy.calls.length;
    await call(h, { action: 'etsy-batch-run', batchId: prop.body.batchId });
    expect(etsy.calls.length).toBe(before);
  }, 60000);
});

describe('Gemini Listing Image Studio', () => {
  it('measures what is stored, refuses wrong sizes, and only the owner approves with the full checklist', async () => {
    const w = fakeWorld();
    const files = new Map<string, Uint8Array>(), published = new Map<string, Uint8Array>();
    const owner = createStudioAdminHandler(w.deps(OWNER, mediaStore(files, published)) as never);
    const staff = createStudioAdminHandler(w.deps(STAFF, mediaStore(files, published)) as never);
    const d = await liveDesign(owner);
    // Staff may upload; a square Gemini image and a wrong-size Etsy file are refused with the measured reason.
    const square = await uploadMedia(staff, files, d.slug, 'hero', pngBytes(2400, 2400));
    expect(square.status).toBe(422);
    expect(JSON.stringify(square.body)).toMatch(/landscape 5:4/);
    const wrongEtsy = await uploadMedia(staff, files, d.slug, 'hero', pngBytes(3000, 2400), { etsy: jpeg(2000, 1600) });
    expect(JSON.stringify(wrongEtsy.body)).toMatch(/exactly 3000 × 2400/);
    const small = await uploadMedia(staff, files, d.slug, 'hero', pngBytes(2400, 1920));
    expect(small.status).toBe(200);
    expect(small.body.warnings).toEqual([expect.stringMatching(/upscaled/)]);
    const heavy = await uploadMedia(staff, files, d.slug, 'entryway', pngBytes(3000, 2400), { etsy: jpeg(3000, 2400, 1_200_000) });
    expect(heavy.body.warnings).toEqual([expect.stringMatching(/over 1 MB/)]);
    // Staff can't decide; the owner can't approve without every checklist item.
    expect((await call(staff, { action: 'media-review', id: small.body.id, decision: 'approve', review: GEMINI_REVIEW })).status).toBe(403);
    const partial = await call(owner, { action: 'media-review', id: small.body.id, decision: 'approve', review: { ...GEMINI_REVIEW, text_exact: false } });
    expect(partial.body).toMatchObject({ error: 'review_incomplete' });
    expect(published.size).toBe(0);
    // Approval publishes exactly the reviewed website and Pinterest JPEGs, nothing else.
    expect((await call(owner, { action: 'media-review', id: small.body.id, decision: 'approve', review: GEMINI_REVIEW })).body).toMatchObject({ status: 'approved', rank: 1 });
    expect([...published.keys()].map((k) => k.replace(/[0-9a-f-]{36}/, 'ID').replace(/[0-9a-f]{12}\.jpg$/, 'SHA.jpg'))).toEqual([`media/${d.slug}/v1/ID-web-SHA.jpg`, `media/${d.slug}/v1/ID-pin-SHA.jpg`]);
    // A tampered file after review is refused at approval.
    const other = await uploadMedia(staff, files, d.slug, 'closeup');
    const row = w.t.studio_media.find((m) => m.id === other.body.id)!;
    files.set((row.website as { path: string }).path, jpeg(1600, 1280, 9));
    expect((await call(owner, { action: 'media-review', id: other.body.id, decision: 'approve', review: GEMINI_REVIEW })).status).toBe(500);
    // A second hero replaces the first in place; reject is final.
    const hero2 = await uploadMedia(staff, files, d.slug, 'hero');
    await call(owner, { action: 'media-review', id: hero2.body.id, decision: 'approve', review: GEMINI_REVIEW });
    expect(w.t.studio_media.find((m) => m.id === small.body.id)!.status).toBe('replaced');
    expect((await call(owner, { action: 'media-review', id: heavy.body.id, decision: 'reject', note: 'frame too dark' })).body).toMatchObject({ status: 'rejected' });
    expect((await call(owner, { action: 'media-review', id: heavy.body.id, decision: 'approve', review: GEMINI_REVIEW })).body).toMatchObject({ error: 'already_decided' });
  }, 60000);

  it('only an approved version gets images, and real photos are measured as photos', async () => {
    const w = fakeWorld();
    const files = new Map<string, Uint8Array>();
    const h = createStudioAdminHandler(w.deps(OWNER, mediaStore(files)) as never);
    expect((await call(h, { action: 'media-begin', slug: 'nope', version: 1, slot: 'hero', masterType: 'image/png' })).body).toEqual({ error: 'version_not_approved' });
    const d = await liveDesign(h);
    expect((await call(h, { action: 'media-begin', slug: d.slug, version: 1, slot: 'banner', masterType: 'image/png' })).status).toBe(400);
    const tiny = await uploadMedia(h, files, d.slug, 'real-photo', pngBytes(1200, 900));
    expect(JSON.stringify(tiny.body)).toMatch(/at least 2000 × 1600/);
    expect((await uploadMedia(h, files, d.slug, 'real-photo', pngBytes(4032, 3024))).status).toBe(200);
  }, 60000);
});

describe('Etsy order import', () => {
  it('records studio lines once, reads size and personalization exactly, and routes anything unclear to review', async () => {
    const w = fakeWorld();
    const etsy = fakeEtsy();
    const h = createStudioAdminHandler(w.deps(OWNER, { etsy: { ...etsy.api, receipts: async () => receipts }, assets: { upload: async () => {}, read: async () => null, sign: async () => '' } }) as never);
    const d = await liveDesign(h);
    (w.t.studio_etsy_listings ??= []).push({ design_slug: d.slug, version: 1, listing_id: '9001', state: 'draft' });
    const addr = { name: 'Ana Lopez', first_line: '1 Main St', city: 'Springfield', state: 'IL', zip: '62701', country_iso: 'US', buyer_email: 'ana@example.com' };
    const tx = (id: number, extra: Record<string, unknown>) => ({ transaction_id: id, listing_id: 9001, quantity: 1, price: { amount: 9099, divisor: 100, currency_code: 'USD' }, ...extra });
    const receipts = [
      { receipt_id: 1, ...addr, transactions: [
        tx(501, { sku: 'OMC-FNS-WOOD-16X20', variations: [{ property_id: 54, formatted_name: 'Family name', formatted_value: 'Lopez' }, { property_id: 54, formatted_name: 'Year established', formatted_value: '2019' }] }),
        tx(502, { sku: 'OMC-FNS-WOOD-16X20', variations: [{ property_id: 100, formatted_name: 'Size', formatted_value: '12 x 16 in' }, { property_id: 54, formatted_name: 'Family name', formatted_value: 'Lopez' }, { property_id: 54, formatted_name: 'Year established', formatted_value: '2019' }] }),
        { transaction_id: 503, listing_id: 4242, quantity: 1 },
      ] },
    ];
    const r1 = await call(h, { action: 'etsy-import' });
    expect(r1.body).toMatchObject({ ok: true, seen: 2, inserted: 2, review: 1 });
    const rows = w.t.studio_etsy_orders;
    expect(rows.find((x) => x.transaction_id === '503')).toBeUndefined();
    expect(rows.find((x) => x.transaction_id === '501')).toMatchObject({ status: 'ready', product_slug: `${d.slug}-wood-16x20`, unit_price_cents: 9099, problems: [] });
    expect((rows.find((x) => x.transaction_id === '501')!.personalization as Record<string, unknown>)).toMatchObject({ surname: 'Lopez', established: '2019' });
    const bad = rows.find((x) => x.transaction_id === '502')!;
    expect(bad.status).toBe('review');
    expect((bad.problems as string[]).join()).toMatch(/SKU and size variation disagree/);
    const r2 = await call(h, { action: 'etsy-import' });
    expect(r2.body).toMatchObject({ inserted: 0, duplicates: 2 });
  }, 60000);
});

describe('owner sample orders', () => {
  it('a sample line is created for the live version only, with normalized values and a valid address', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    const d = await liveDesign(h);
    const recipient = { firstName: 'Ana', lastName: 'Lopez', addressLine1: '1 Main St', city: 'Springfield', state: 'IL', postCode: '62701', country: 'US', email: 'ana@example.com' };
    expect((await call(h, { action: 'sample-create', slug: d.slug, size: '16x20', values: { surname: 'Lopez', established: '2019' }, recipient: { ...recipient, city: '' } })).body).toEqual({ error: 'recipient_invalid' });
    expect((await call(h, { action: 'sample-create', slug: d.slug, size: '99x99', values: {}, recipient })).body).toEqual({ error: 'size_not_offered' });
    const ok = await call(h, { action: 'sample-create', slug: d.slug, size: '16x20', values: { surname: 'Lopez', established: '2019' }, recipient });
    expect(ok.body).toMatchObject({ ok: true, channel: 'sample' });
    expect(w.t.studio_sample_orders[0]).toMatchObject({ design_slug: d.slug, version: 1, product_slug: `${d.slug}-wood-16x20` });
  }, 60000);

  it('a sample prints from an approved version before go-live, without putting anything on sale', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    const d = seed('family-name-script');
    await call(h, { action: 'save', design: d });
    await call(h, { action: 'approve', slug: d.slug, version: 1 });
    const recipient = { firstName: 'Ana', lastName: 'Lopez', addressLine1: '1 Main St', city: 'Springfield', state: 'IL', postCode: '62701', country: 'US' as const, email: 'ana@example.com' };
    expect((await call(h, { action: 'sample-create', slug: d.slug, size: '16x20', values: {}, recipient })).body).toEqual({ error: 'needs_approved_version' });
    const s = await call(h, { action: 'sample-create', slug: d.slug, version: 1, size: '16x20', values: { surname: 'Lopez', established: '2019' }, recipient });
    expect(s.body).toMatchObject({ ok: true, channel: 'sample' });
    const ref = s.body.externalRef as string;
    w.orderLines.set(`sample:${ref}`, { channel: 'sample', externalRef: ref, productSlug: `${d.slug}-wood-16x20`, quantity: 1, designSlug: d.slug, designVersion: 1,
      configSha256: await configHash(d), personalization: { surname: 'Lopez', established: '2019' }, paid: true, unitPriceCents: 9999, recipient });
    const proof = await call(h, { action: 'proof', channel: 'sample', externalRef: ref });
    await call(h, { action: 'approve-proof', path: proof.body.path, sha256: proof.body.sha256 });
    const drafted = await call(h, { action: "draft", channel: "sample", externalRef: ref });
    expect(drafted).toEqual({ status: 200, body: { state: 'drafted', gelatoOrderId: 'g-1' } });
    expect(w.gelatoCalls[0]).toMatchObject({ orderType: 'draft' });
    // Nothing was created or switched on to make it: no shop product, no variant, design not live.
    expect(w.t.shop_products.length).toBe(0);
    expect(w.t.shop_product_variants.length).toBe(0);
    expect(w.t.studio_designs[0].live_version ?? null).toBeNull();
    // Once provisioned (sales still off), a website line for the same product is refused while the size is off.
    await call(h, { action: 'go-live', slug: d.slug, version: 1 });
    await call(h, { action: 'provision', slug: d.slug });
    w.orderLines.set('website:9f1c2d3e-0000-4000-8000-00000000abce', { ...w.orderLines.get(`sample:${ref}`)!, channel: 'website', externalRef: '9f1c2d3e-0000-4000-8000-00000000abce' });
    const proofW = await call(h, { action: 'proof', channel: 'website', externalRef: '9f1c2d3e-0000-4000-8000-00000000abce' });
    await call(h, { action: 'approve-proof', path: proofW.body.path, sha256: proofW.body.sha256 });
    expect((await call(h, { action: 'draft', channel: 'website', externalRef: '9f1c2d3e-0000-4000-8000-00000000abce' })).body.problems).toContain('Gelato mapping disabled');
  }, 60000);

  it('approval refuses artwork that is not registered, approved and print-licensed', async () => {
    const w = fakeWorld();
    const h = createStudioAdminHandler(w.deps(OWNER));
    w.t.studio_assets = w.t.studio_assets.filter((a) => a.key !== 'great-vibes');
    const d = seed('family-name-script');
    await call(h, { action: 'save', design: d });
    const r = await call(h, { action: 'approve', slug: d.slug, version: 1 });
    expect(r.body).toMatchObject({ error: 'assets_not_registered', problems: [expect.stringMatching(/great-vibes/)] });
    expect(w.t.studio_design_versions[0].approved_at).toBeNull();
  }, 60000);
});
