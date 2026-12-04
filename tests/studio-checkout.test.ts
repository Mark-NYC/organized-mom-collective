// studio-checkout: one public checkout for every studio design, driven by the live approved version only.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import fontkit from '@pdf-lib/fontkit';
import { createStudioCheckoutHandler } from '../supabase/functions/_shared/studio/checkout-handler';
import { loadStudioFonts, FONT_KEYS, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { configHash, type DesignRecord } from '../supabase/functions/_shared/studio/design';
import { depsFromEnv } from '../supabase/functions/_shared/deps';

const env: Record<string, string> = {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_x', SITE_URL: 'https://www.organizedmomcollective.com',
  SHOP_ALLOWED_ORIGINS: 'https://www.organizedmomcollective.com',
};
const seed = (slug: string): DesignRecord => JSON.parse(readFileSync(`design/studio/designs/${slug}.json`, 'utf8'));
let fonts: FontSet;
beforeAll(async () => { fonts = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)), FONT_KEYS); });

async function world(opts: { approved?: boolean; live?: number | null; stock?: string; tamper?: boolean } = {}) {
  const d = seed('family-name-script');
  const hash = await configHash(d);
  const designs = [{ slug: d.slug, sku_code: d.skuCode, title: d.title, collection: d.collection, line: d.line, live_version: opts.live === undefined ? 1 : opts.live, offers: d.offers, listing: d.listing }];
  const versions = [{ version: 1, engine: d.engine, config: opts.tamper ? { ...d.config, margins: { ...(d.config as { margins?: object }).margins, top: 1 } } : d.config, config_sha256: hash, approved_at: opts.approved === false ? null : '2026-12-04T00:00:00Z' }];
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const base = depsFromEnv((k) => env[k]);
  const h = createStudioCheckoutHandler({
    ...base,
    db: { ...base.db,
      select: async (table: string) => (table === 'studio_designs' ? designs : versions) as never,
      rpc: async (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); if (name === 'shop_create_personalized_order') throw new Error('stop_here'); return null; } } as never,
    checkVariant: async (uid) => ({ product_uid: uid, stock_status: opts.stock ?? 'in-stock', us_supported: true, error: null }),
    build: async () => ({ fonts, assets: {} }),
  });
  const call = (body: unknown) => h(new Request('https://x/f', { method: 'POST', headers: { origin: 'https://www.organizedmomcollective.com' }, body: JSON.stringify(body) }));
  return { d, hash, call, calls };
}

describe('studio checkout', () => {
  it('reserves the live version with its config hash and normalized values; never a browser price', async () => {
    const w = await world();
    await w.call({ action: 'create', slug: w.d.slug, size: '16x20', values: { surname: '  Lopez ', established: '2019' }, price_cents: 1 });
    const c = w.calls.find((x) => x.name === 'shop_create_personalized_order');
    expect(c?.args).toMatchObject({ p_product_slug: w.d.slug, p_variant_key: 'wood-16x20', p_personalization: { design_version: `${w.d.slug}@1`, config_sha256: w.hash, values: { surname: 'Lopez', established: '2019' } } });
    expect(JSON.stringify(c?.args)).not.toContain('price');
  });
  it('refuses values the print would not hold, before reserving anything', async () => {
    const w = await world();
    const r = await w.call({ action: 'create', slug: w.d.slug, size: '16x20', values: { surname: 'Nguyễn', established: '2019' } });
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(/design_does_not_fit|invalid_personalization/);
    expect(w.calls.some((c) => c.name === 'shop_create_personalized_order')).toBe(false);
  });
  it('refuses unapproved, not-live, tampered or unoffered versions and out-of-stock frames', async () => {
    for (const o of [{ approved: false }, { live: null }, { tamper: true }]) {
      const w = await world(o);
      expect((await w.call({ action: 'create', slug: w.d.slug, size: '16x20', values: { surname: 'Lopez', established: '2019' } })).status, JSON.stringify(o)).toBe(409);
    }
    const w = await world({ stock: 'out-of-stock' });
    expect((await w.call({ action: 'create', slug: w.d.slug, size: '16x20', values: { surname: 'Lopez', established: '2019' } })).status).toBe(409);
    expect((await w.call({ action: 'create', slug: w.d.slug, size: '99x99', values: {} })).status).toBe(409);
    expect((await w.call({ action: 'create', slug: '../x', size: '16x20' })).status).toBe(400);
    expect(w.calls.some((c) => c.name === 'shop_create_personalized_order')).toBe(false);
  });
});
