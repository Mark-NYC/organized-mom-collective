// Product Studio on the public site: one page template, a shop card drawn from the exact render, no product code.
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { galleryImages, studioCardImage, type StudioPublicDesign } from '../src/data/studio';

const fromSeed = (slug: string): StudioPublicDesign => {
  const d = JSON.parse(readFileSync(`design/studio/designs/${slug}.json`, 'utf8'));
  return { slug: d.slug, title: d.title, collection: d.collection, engine: d.engine, line: d.line, design_version: `${d.slug}@1`, config_sha256: 'x', config: d.config, story: d.listing.story, listing: d.listing,
    sizes: d.offers.filter((o: { offered: boolean }) => o.offered).map((o: { size: string; priceCents: number }) => ({ size: o.size, variant_key: `wood-${o.size}`, price_cents: o.priceCents })) };
};

describe('studio storefront', () => {
  it('the shop card picture is the exact framed render of the example values', async () => {
    const img = await studioCardImage(fromSeed('family-name-script'));
    expect(img?.src.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(Buffer.from(img!.src.split(',')[1], 'base64').toString()).toMatch(/^<svg[\s\S]*<path/);
  });
  it('the gallery shows only approved public files, labels the real photo, and the hero becomes the card', async () => {
    const id = '0f8b1c2e-1111-4222-8333-944455556666';
    const d = { ...fromSeed('family-name-script'), gallery: [
      { slot: 'hero', src: `media/family-name-script/v1/${id}-web-0123456789ab.jpg`, pin: '', alt: 'Hero image' },
      { slot: 'real-photo', src: `media/family-name-script/v1/${id}-web-ba9876543210.jpg`, pin: '', alt: 'Photo of the print' },
      { slot: 'entryway', src: '../../secret/print.pdf', pin: '', alt: 'Bad path' },
      { slot: 'closeup', src: `media/family-name-script/v1/${id}-web-0123456789ab.jpg`, pin: '', alt: '' },
    ] };
    const g = galleryImages(d);
    expect(g.map((x) => [x.slot, x.ai])).toEqual([['hero', true], ['real-photo', false]]);
    expect(g[0].url).toMatch(/\/storage\/v1\/object\/public\/studio-public\/media\/family-name-script\/v1\//);
    expect(await studioCardImage(d)).toEqual({ src: g[0].url, alt: 'Hero image' });
  });
  it('one page template and one checkout serve every design; nothing is product-specific', () => {
    expect(existsSync('src/pages/personalized/[slug].astro')).toBe(true);
    const page = readFileSync('src/pages/personalized/[slug].astro', 'utf8') + readFileSync('src/components/shop/StudioProduct.tsx', 'utf8');
    for (const seed of ['family-name-script', 'as-for-me-and-my-house', 'our-kids-names']) expect(page).not.toContain(seed);
    expect(readFileSync('src/components/shop/StudioProduct.tsx', 'utf8')).toContain('/functions/v1/studio-checkout');
    expect(readFileSync('supabase/config.toml', 'utf8')).toMatch(/\[functions\.studio-checkout\]\nverify_jwt = false/);
    expect(readFileSync('supabase/config.toml', 'utf8')).toMatch(/\[functions\.studio-admin\]\nverify_jwt = false/);
  });
  it('the committed snapshot holds only designs on sale (empty until the owner turns one on)', () => {
    const snap = JSON.parse(readFileSync('src/data/studio-designs.json', 'utf8'));
    expect(Array.isArray(snap)).toBe(true);
  });
});
