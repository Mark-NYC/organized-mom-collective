import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CALENDAR_OPTIONS } from '../src/config';
import { routes } from '../src/routes';
import { SCHEDULER_SLUG } from '../src/data/scheduler';
import {
  FEED_COLUMNS,
  FEED_ORIGIN,
  FEED_PRODUCTS,
  feedCell,
  feedCsv,
  feedPrice,
  feedRows,
  handleFeed,
  type Catalog,
} from '../api/pinterest-feed';

/** Shaped like the live shop_catalog() answer on 2026-10-15, with the store switched to Open. */
const catalog = (over: Partial<Catalog> = {}): Catalog => ({
  checkout_mode: 'live',
  products: [
    { slug: 'calendar-26-week', kind: 'physical', price_cents: 3400, currency: 'usd', available: true },
    { slug: 'weekly-reset-system', kind: 'digital', price_cents: 900, currency: 'usd', available: true },
    { slug: 'take-back-control', kind: 'digital', price_cents: 2900, currency: 'usd', available: true },
  ],
  shipping_rates: [
    { label: 'USPS Ground Advantage', amount_cents: 895, test_only: false, min_units: 1, max_units: null, free_over_cents: null },
    { label: 'Standard shipping (test placeholder)', amount_cents: 600, test_only: true, min_units: 1, max_units: null, free_over_cents: null },
  ],
  ...over,
});

/** Minimal RFC 4180 parser, to read the feed back the way Pinterest would. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\r' && text[i + 1] === '\n') row.push(cell), rows.push(row), (row = []), (cell = ''), i++;
    else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows;
}

const req = (method = 'GET') => new Request('https://www.organizedmomcollective.com/pinterest-feed.csv', { method });
const env = { PUBLIC_SUPABASE_URL: 'https://example.supabase.co', PUBLIC_SUPABASE_ANON_KEY: 'anon' };

describe('pinterest feed rows', () => {
  it('lists only opted-in products from the active catalog', () => {
    expect(feedRows(catalog()).map((r) => r.id)).toEqual(['calendar-26-week']);
    expect(feedRows(catalog({ products: [] }))).toEqual([]);
  });

  it('says "in stock" only when the store is Open and the product is in stock', () => {
    expect(feedRows(catalog())[0].availability).toBe('in stock');
    for (const mode of ['preview', 'off'] as const) {
      const rows = feedRows(catalog({ checkout_mode: mode }));
      expect(rows.map((r) => [r.id, r.availability])).toEqual([['calendar-26-week', 'out of stock']]);
    }
    const soldOut = catalog();
    soldOut.products[0].available = false;
    expect(feedRows(soldOut)[0].availability).toBe('out of stock');
  });

  // Regression: a header-only file is what Pinterest rejected with "Catalogs doesn't support your
  // file type". While the store is closed the calendar must still be listed (as out of stock).
  it('never collapses to a header-only file while an opted-in product is active', () => {
    for (const mode of ['live', 'preview', 'off'] as const) {
      const csv = feedCsv(feedRows(catalog({ checkout_mode: mode })));
      expect(parseCsv(csv).length).toBeGreaterThan(1);
    }
  });

  it('takes price and currency from the database, never from the copy', () => {
    const c = catalog();
    c.products[0].price_cents = 3650;
    const [row] = feedRows(c);
    expect(row.price).toBe('36.50 USD');
    expect(row.availability).toBe('in stock');
    expect(row.shipping).toBe('US::USPS Ground Advantage:8.95 USD');
  });

  it('exports the monthly calendar separately with live price and availability', () => {
    const c = catalog();
    c.products.push({ slug: SCHEDULER_SLUG, kind: 'physical', price_cents: 3099, currency: 'usd', available: true });
    const rows = feedRows(c);
    expect(rows.map(r => r.id)).toEqual(['calendar-26-week', SCHEDULER_SLUG]);
    expect(rows[1]).toMatchObject({ price: '30.99 USD', availability: 'in stock', link: FEED_ORIGIN + routes.scheduler, item_group_id: '' });
    c.products[c.products.length - 1].available = false;
    expect(feedRows(c)[1].availability).toBe('out of stock');
  });

  it('formats prices as Pinterest requires', () => {
    expect(feedPrice(3400, 'usd')).toBe('34.00 USD');
    expect(feedPrice(5, 'usd')).toBe('0.05 USD');
  });

  it('fills every required field with absolute HTTPS links on the live host', () => {
    for (const row of feedRows(catalog())) {
      for (const f of ['id', 'title', 'description', 'link', 'image_link', 'price', 'availability'] as const) expect(row[f]).not.toBe('');
      expect(row.id.length).toBeLessThanOrEqual(127);
      expect(row.title.length).toBeLessThanOrEqual(500);
      expect(row.description.length).toBeLessThanOrEqual(10000);
      const links = [row.link, row.image_link, ...row.additional_image_link.split(',').filter(Boolean)];
      for (const l of links) {
        expect(l.startsWith(FEED_ORIGIN + '/')).toBe(true);
        expect(new URL(l).protocol).toBe('https:');
      }
      expect(['in stock', 'out of stock', 'preorder']).toContain(row.availability);
      expect(row.condition).toBe('new');
    }
  });
});

describe('pinterest feed copy and assets', () => {
  it('links each product to a real page that sells it', () => {
    const pages = new Set<unknown>(Object.values(routes));
    for (const [slug, copy] of Object.entries(FEED_PRODUCTS)) {
      expect(pages.has(copy.path)).toBe(true);
      // A calendar is only buyable on /calendar when an option there is wired to its shop product.
      if (copy.path === routes.scheduler) expect(slug).toBe(SCHEDULER_SLUG);
      if (copy.path === routes.calendar) expect(CALENDAR_OPTIONS.some((o) => o.websiteProduct === slug)).toBe(true);
    }
  });

  it('ships every image as a JPEG or WebP in public/', () => {
    for (const copy of Object.values(FEED_PRODUCTS)) {
      expect(copy.images.length).toBeGreaterThan(0);
      expect(copy.images.length).toBeLessThanOrEqual(11);
      for (const src of copy.images) {
        expect(src).toMatch(/^\/images\/.+\.(jpe?g|webp)$/);
        const file = new URL(`../public${src}`, import.meta.url);
        expect(existsSync(file)).toBe(true);
        const bytes = readFileSync(file);
        if (src.endsWith('.webp')) {
          expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
          expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
        } else {
          expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
        }
      }
    }
  });

  it('never calls the companion an app or promises features that are not live', () => {
    for (const copy of Object.values(FEED_PRODUCTS)) {
      const text = `${copy.title} ${copy.description}`;
      expect(text).not.toMatch(/\bapps?\b|sync|integrat|google calendar|icloud|outlook/i);
    }
  });
});

describe('pinterest feed CSV', () => {
  it('quotes commas, quotes and line breaks and reads back losslessly', () => {
    expect(feedCell('plain')).toBe('plain');
    expect(feedCell('a, b')).toBe('"a, b"');
    expect(feedCell('say "hi"')).toBe('"say ""hi"""');
    expect(feedCell('two\nlines')).toBe('"two\nlines"');
    const rows = feedRows(catalog());
    const parsed = parseCsv(feedCsv(rows));
    expect(parsed[0]).toEqual([...FEED_COLUMNS]);
    expect(parsed.slice(1)).toEqual(rows.map((r) => FEED_COLUMNS.map((c) => r[c])));
  });

  it('is plain CSV: no HTML, JSON, BOM or blank lines', () => {
    const csv = feedCsv(feedRows(catalog({ checkout_mode: 'preview' })));
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
    expect(csv.startsWith('id,title,')).toBe(true);
    expect(csv).not.toMatch(/<\s*(!doctype|html|body)|^\s*[{[]/im);
    expect(csv).not.toMatch(/\r\n\r\n/);
  });
});

describe('pinterest feed routing', () => {
  it('serves /pinterest-feed.csv from the Pages Function and never redirects it', () => {
    expect(existsSync(new URL('../functions/pinterest-feed.csv.ts', import.meta.url))).toBe(true);
    expect(readFileSync(new URL('../astro.config.mjs', import.meta.url), 'utf8')).not.toContain('pinterest-feed');
  });

  it('has no static file or Astro page shadowing the feed path', () => {
    expect(existsSync(new URL('../public/pinterest-feed.csv', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../src/pages/pinterest-feed.csv.ts', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../src/middleware.ts', import.meta.url))).toBe(false);
  });
});

describe('pinterest feed endpoint', () => {
  it('serves UTF-8 CSV from the public catalog RPC, with no secrets', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(catalog()), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleFeed(req(), env);
    vi.unstubAllGlobals();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('cache-control')).toContain('s-maxage=300');
    const text = await res.text();
    expect(text.startsWith('id,title,description,link,image_link,price,availability')).toBe(true);
    expect(text).toContain('34.00 USD');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.supabase.co/rest/v1/rpc/shop_catalog');
    expect(init.method).toBe('POST');
  });

  it('answers 503, not an empty feed, when the catalog cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 500 })));
    const res = await handleFeed(req(), env);
    vi.unstubAllGlobals();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await handleFeed(req(), {})).status).toBe(503);
  });

  it('supports HEAD and refuses other methods', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(catalog()), { status: 200 })));
    const head = await handleFeed(req('HEAD'), env);
    vi.unstubAllGlobals();
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect((await handleFeed(req('POST'), env)).status).toBe(405);
  });
});

describe('pinterest feed: personalized poster', () => {
  const poster = (over: Partial<{ purchasable: boolean; product_active: boolean }> = {}) => ({
    product_active: over.product_active ?? true,
    variants: [
      ['12x16', 'natural-wood', 4499, false], ['12x16', 'black', 4499, false], ['12x16', 'white', 4499, true],
      ['18x24', 'natural-wood', 5499, false], ['18x24', 'black', 5499, true], ['18x24', 'white', 5499, false],
    ].map(([size, hanger, price, ok]) => ({ key: `${size}-${hanger}`, size: size as string, hanger: hanger as string, price_cents: price as number, available: ok as boolean, purchasable: (over.purchasable ?? true) && (ok as boolean) })),
  });
  const withPoster = (p: ReturnType<typeof poster> | null) =>
    catalog({ products: [...catalog().products, { slug: 'family-values-poster', kind: 'physical', price_cents: 4499, currency: 'usd', available: true }], poster: p });

  it('lists one item per size and hanger color, grouped, with live prices and $0 US shipping', () => {
    const rows = feedRows(withPoster(poster())).filter((r) => r.item_group_id === 'family-values-poster');
    expect(rows.map((r) => [r.id, r.price, r.availability])).toEqual([
      ['family-values-poster-12x16-natural-wood', '44.99 USD', 'out of stock'],
      ['family-values-poster-12x16-black', '44.99 USD', 'out of stock'],
      ['family-values-poster-12x16-white', '44.99 USD', 'in stock'],
      ['family-values-poster-18x24-natural-wood', '54.99 USD', 'out of stock'],
      ['family-values-poster-18x24-black', '54.99 USD', 'in stock'],
      ['family-values-poster-18x24-white', '54.99 USD', 'out of stock'],
    ]);
    for (const r of rows) {
      expect(r.link).toBe(`${FEED_ORIGIN}${routes.familyValuesPoster}`);
      expect(r.shipping).toBe('US::US shipping included:0.00 USD');
      for (const src of [r.image_link, ...r.additional_image_link.split(',')]) {
        expect(existsSync(new URL(`../public${src.replace(FEED_ORIGIN, '')}`, import.meta.url))).toBe(true);
      }
      expect(`${r.title} ${r.description}`).not.toMatch(/\bapps?\b|canvas|framed/i);
    }
  });
  it('is never "in stock" while the store is closed, the poster is off, or a variant is not purchasable', () => {
    const closed = feedRows({ ...withPoster(poster()), checkout_mode: 'off' }).filter((r) => r.item_group_id === 'family-values-poster');
    expect(closed.every((r) => r.availability === 'out of stock')).toBe(true);
    const off = feedRows(withPoster(poster({ product_active: false }))).filter((r) => r.item_group_id === 'family-values-poster');
    expect(off.every((r) => r.availability === 'out of stock')).toBe(true);
    const disabled = feedRows(withPoster(poster({ purchasable: false }))).filter((r) => r.item_group_id === 'family-values-poster');
    expect(disabled.every((r) => r.availability === 'out of stock')).toBe(true);
  });
  it('leaves the poster out when it is inactive (not in the catalog) or its variants cannot be read', () => {
    expect(feedRows(catalog({ poster: poster() })).some((r) => r.item_group_id === 'family-values-poster')).toBe(false);
    expect(feedRows(withPoster(null)).some((r) => r.item_group_id === 'family-values-poster')).toBe(false);
  });
});
