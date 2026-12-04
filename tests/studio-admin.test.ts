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
const KEYS: Record<string, string[]> = { studio_designs: ['slug'], studio_design_versions: ['design_slug', 'version'], studio_files: ['storage_object_path'], shop_products: ['slug'], shop_product_variants: ['product_id', 'variant_key'], shop_personalized_products: ['slug'], studio_etsy_listings: ['design_slug', 'version'], studio_etsy_orders: ['transaction_id'], studio_listing_images: ['design_slug', 'version', 'rank'], studio_sample_orders: ['id'], studio_assets: ['kind', 'key'], studio_etsy_settings: ['id'], studio_asset_uses: ['kind', 'key', 'design_slug', 'version', 'use'], studio_price_floors: ['product_id', 'variant_key'] };

function fakeWorld() {
  const t: Record<string, Row[]> = { studio_designs: [], studio_design_versions: [], studio_files: [], shop_products: [], shop_product_variants: [], shop_personalized_products: [], shop_wall_art_designs: [{ slug: 'you-belong-here-literary', sku_code: 'YBHL', title: 'x', status: 'draft' }], ledger: [] };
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
    const assets = new Map<string, Uint8Array>();
    const store = { upload: async (p: string, b: Uint8Array) => { if (!assets.has(p)) assets.set(p, b); }, read: async (p: string) => assets.get(p) ?? null, sign: async () => 'https://x' };
    const h = createStudioAdminHandler(w.deps(OWNER, { etsy: etsy.api, assets: store }) as never);
    const d = await liveDesign(h);
    // No template, no images: the proposal is refused with reasons, nothing sent.
    const early = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    expect(early.status).toBe(422);
    expect(JSON.stringify(early.body)).toMatch(/no template listing configured/);
    expect((await call(h, { action: 'etsy-template', listingId: '111' })).status).toBe(200);
    const imgs = await call(h, { action: 'listing-images', slug: d.slug, version: 1, images: [{ rank: 1, kind: 'hero', alt: 'Framed family name print', base64: png(3000, 2400) }] });
    expect(imgs.status).toBe(200);
    expect((await call(h, { action: 'listing-images', slug: d.slug, version: 1, images: [{ rank: 2, kind: 'hero', alt: 'x', base64: png(600, 600) }] })).status).toBe(422);
    const prop = await call(h, { action: 'etsy-batch-propose', items: [{ slug: d.slug, version: 1 }] });
    expect(prop.status).toBe(200);
    const batchId = prop.body.batchId as string;
    w.t.studio_etsy_batches[0].id = batchId;
    expect((await call(h, { action: 'etsy-batch-run', batchId })).body).toEqual({ error: 'batch_not_approved' });
    expect(etsy.calls.length).toBe(0);
    expect((await call(h, { action: 'etsy-batch-approve', batchId })).status).toBe(200);
    const run = await call(h, { action: 'etsy-batch-run', batchId });
    expect(run.body.items).toEqual([{ slug: d.slug, version: 1, state: 'draft', listingId: '9001' }]);
    expect(etsy.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['POST shops/{shop_id}/listings', 'POST shops/{shop_id}/listings/9001/images', 'PUT listings/9001/inventory', 'POST shops/{shop_id}/listings/9001/personalization']);
    const form = etsy.calls[0].body as URLSearchParams;
    expect(form.get('state')).toBeNull();
    expect(form.get('when_made')).toBe('made_to_order');
    expect(etsy.calls.every((c) => !String(c.body instanceof URLSearchParams ? c.body.toString() : typeof c.body === 'string' ? c.body : '').includes('active'))).toBe(true);
    const inv = JSON.parse(etsy.calls[2].body as string);
    expect(inv.products[0].property_values[0].values[0]).not.toMatch(/[()]/);
    expect(inv.products[0].property_values[0].value_ids).toEqual([5001]);
    // A second run of the same batch sends nothing.
    await call(h, { action: 'etsy-batch-run', batchId });
    expect(etsy.calls.length).toBe(4);
  }, 60000);

  it('an Etsy refusal is recorded with its step and never retried automatically past the listing', async () => {
    const w = fakeWorld();
    const etsy = fakeEtsy({ failAt: '/inventory', status: 400 });
    const assets = new Map<string, Uint8Array>();
    const h = createStudioAdminHandler(w.deps(OWNER, { etsy: etsy.api, assets: { upload: async (p: string, b: Uint8Array) => { assets.set(p, b); }, read: async (p: string) => assets.get(p) ?? null, sign: async () => '' } }) as never);
    const d = await liveDesign(h);
    await call(h, { action: 'etsy-template', listingId: '111' });
    await call(h, { action: 'listing-images', slug: d.slug, version: 1, images: [{ rank: 1, kind: 'hero', alt: 'Framed print', base64: png(2000, 2000) }] });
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
});
