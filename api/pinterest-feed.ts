/**
 * Pinterest catalog feed: https://www.organizedmomcollective.com/pinterest-feed.csv
 * (served by functions/pinterest-feed.csv.ts, a Cloudflare Pages Function). Pinterest fetches it daily.
 *
 * A function, not a build-time file, so price, stock and the store switch are read live
 * from the shop database on every fetch (cached at the edge for 5 minutes). It calls only the
 * public shop_catalog() RPC with the public anon key, the same call the /checkout page makes:
 * no stock counts, no Stripe or service-role secrets, no admin endpoints.
 *
 * A product is listed when it's active in Dashboard → Inventory (inactive = unpublished or future,
 * never listed) and has an entry in FEED_PRODUCTS below (landing page, Pinterest copy, product images).
 * It's "in stock" only when it can be bought right now: store switch Open (checkout_mode 'live') AND
 * in stock (shop_catalog's `available`). Otherwise it's listed as "out of stock", which Pinterest
 * keeps in the catalog but doesn't show as buyable. Listing it either way keeps the feed from being
 * a header row only, which Pinterest refuses ("Catalogs doesn't support your file type").
 *
 * Price, currency and availability always come from the database; nothing here can override them.
 * Setup and Pinterest steps: supabase/SHOP.md → Pinterest catalog feed.
 */

/** The host that serves the site (the bare domain 308-redirects here). Product and image links use it. */
export const FEED_ORIGIN = 'https://www.organizedmomcollective.com';
export const BRAND = 'Organized Mom Collective';

export interface FeedProductCopy {
  /** Page where this product can be bought, a path from src/routes.ts. */
  path: string;
  title: string;
  description: string;
  /** JPEG or WebP files in public/, primary first (Pinterest takes up to 10 additional images). */
  images: string[];
  /** Variants of one product share a group (e.g. the 26- and 52-week calendar). */
  itemGroupId?: string;
  size?: string;
  productType: string;
  googleProductCategory: string;
}

/** Family Definition framed wall art, one feed item per size (fixed design; natural wood frame only). */
function familyDefinitionFeed(size: string, paper: string): FeedProductCopy {
  return {
    path: '/family-definition-print',
    title: `Family Definition Framed Wall Art, Natural Wood Frame, ${size}, Black and White Family Quote Print`,
    description:
      'A framed reminder that the richest parts of life are the people we share it with: our black-and-white family definition ' +
      `print with handwritten “Family” lettering. Printed on 200 gsm matte paper (${paper}) behind a plexiglass front, in a natural wood frame. ` +
      'Portrait. Made to order and shipped free within the US. A meaningful gift for parents, grandparents or a new home.',
    images: ['/images/products/family-definition/framed-natural-wood.jpg', '/images/products/family-definition/design-detail.jpg'],
    itemGroupId: 'family-definition-framed',
    size,
    productType: 'Home Decor > Wall Art > Framed Quote Prints',
    googleProductCategory: 'Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork',
  };
}

/**
 * Products that may appear in the feed, by shop slug. A slug not listed here is never exported.
 *
 * Opted-in physical calendars. The personalized poster is exported per variant from POSTER_FEED (below).
 * Before adding:
 *   - calendar-52-week: first sell it on the website (CALENDAR_OPTIONS.websiteProduct in src/config.ts),
 *     or /calendar won't let anyone buy it. tests/pinterest-feed.test.ts enforces this.
 *   - the downloads (weekly-reset-system, take-back-control, …): Pinterest catalogs are built for
 *     physical retail goods; confirm digital products are allowed for your merchant account first.
 */
export const FEED_PRODUCTS: Record<string, FeedProductCopy> = {
  'family-schedule-calendar-2027': {
    path: '/family-schedule-calendar-2027',
    title: '2027 Family Wall Calendar, Large Monthly Family Schedule Planner, 11 × 16.5 Inches, Five Color-Coded Rows & Weekly To-Do Lists',
    description: 'See the whole family’s schedule at a glance. This printed January–December 2027 calendar includes a cover and twelve monthly pages, five color-coded planning rows, a Monday–Sunday layout and a to-do checklist beside each week. Printed on cardstock, with top wire binding and a hanging loop. Ideal for a kitchen or family command center.',
    images: [
      '/images/products/family-schedule-calendar-2027/family-wall-calendar-web-cover.webp',
      '/images/products/family-schedule-calendar-2027/il_1588xN.8645640127_9asb.webp',
      '/images/products/family-schedule-calendar-2027/il_1588xN.8597798536_syjp.webp',
      '/images/products/family-schedule-calendar-2027/il_1588xN.8597798306_6xvw.webp',
      '/images/pinterest/family-wall-calendar-2027/OMC-061-family-command-center.jpg',
      '/images/products/family-schedule-calendar-2027/il_1588xN.8623822104_7h6f.webp',
    ],
    size: '11 × 16.5 inches',
    productType: 'Calendars & Planners > Family Wall Calendars',
    googleProductCategory: 'Office Supplies > Filing & Organization > Calendars, Organizers & Planners',
  },
  'calendar-26-week': {
    path: '/calendar',
    title: '2027 Family Wall Calendar & Weekly Planner, January–June (26 Weeks), 11 × 17 Family Organizer with Meal Plan, Grocery List & Cleaning Schedule',
    description:
      'Get the week out of your head and onto the wall, where the whole family can see it. ' +
      'Each week of this 2027 family wall calendar has its own 11 × 17 page with room for the daily schedule, ' +
      'school and activity plans, a meal plan, grocery list, to-dos and a cleaning zone for every day, ' +
      'so everyone knows the plan and can play a part. ' +
      'January–June 2027 edition: 26 double-sided weekly pages, premium uncoated writing paper, ' +
      'Wire-O top binding with a built-in hanging hole. ' +
      'Includes free access to the cleaning companion website, which turns each day’s cleaning zone into a short checklist ' +
      '(no account, no subscription). A printed paper calendar for your kitchen or family command center.',
    images: [
      '/images/site/calendar-on-wall-1280.webp',
      '/images/site/calendar-mom-son-1254.webp',
      '/images/site/calendar-filled-in-1254.webp',
      '/images/site/calendar-held-1254.webp',
      '/images/site/calendar-specs-1280.webp',
    ],
    itemGroupId: 'family-wall-calendar-2027',
    size: '26 weeks',
    productType: 'Calendars & Planners > Family Wall Calendars',
    googleProductCategory: 'Office Supplies > Filing & Organization > Calendars, Organizers & Planners',
  },
  // Family Definition framed wall art: one item per size, grouped (natural wood is the only frame sold).
  'family-definition-wood-12x16': familyDefinitionFeed('12 × 16 in', '30 × 40 cm'),
  'family-definition-wood-16x20': familyDefinitionFeed('16 × 20 in', '40 × 50 cm'),
  'family-definition-wood-18x24': familyDefinitionFeed('18 × 24 in', '45 × 60 cm'),
  'family-definition-wood-24x32': familyDefinitionFeed('24 × 32 in', '60 × 80 cm'),
};

/** What shop_catalog() returns (supabase/migrations/…_shop_digital.sql), the fields the feed reads. */
export interface CatalogProduct {
  slug: string;
  kind: 'physical' | 'digital';
  price_cents: number;
  currency: string;
  available: boolean;
}
export interface CatalogShippingRate {
  label: string;
  amount_cents: number;
  test_only: boolean;
  min_units: number;
  max_units: number | null;
  free_over_cents: number | null;
}
export interface Catalog {
  checkout_mode: 'off' | 'preview' | 'live';
  products: CatalogProduct[];
  shipping_rates: CatalogShippingRate[];
  /** The personalized poster's variants from shop_poster_variants() (public RPC); absent if it couldn't be read. */
  poster?: PosterVariants | null;
  /** The house rules sign's variants from shop_house_rules_variants() (public RPC); absent if it couldn't be read. */
  houseRules?: HouseRulesVariants | null;
  /** Framed wall art designs from shop_wall_art_public_designs() (public RPC); absent if it couldn't be read. */
  wallArt?: WallArtFeedDesign[] | null;
}

/** What shop_wall_art_public_designs() returns, the fields the feed reads. */
export interface WallArtFeedDesign {
  slug: string; title: string; page_path: string; description: string; seo_description: string | null; legacy_page: boolean;
  images: { src: string; alt: string }[]; sizes: { size: string; product_slug: string }[];
}

/**
 * Framed wall art designs from /admin/wall-art (not the hand-built Family Definition, listed above): one item per
 * size on sale, grouped per design. Copy and photos come from the design's record; price and availability from
 * shop_catalog() like every other item. A design without photos is never exported.
 */
export const WALL_ART_FEED = {
  sizeLabel: (size: string) => size.replace('x', ' × ') + ' in',
  title: (title: string, size: string) => `${title}, Natural Wood Frame, ${size}`,
  description: (d: WallArtFeedDesign) => `${(d.seo_description || d.description).trim()} Printed on 200 gsm matte paper behind a plexiglass front, ` +
    'in a natural wood frame. Portrait. Made to order and shipped free within the US.',
  productType: 'Home Decor > Wall Art > Framed Quote Prints',
  googleProductCategory: 'Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork',
};

/** What shop_house_rules_variants() returns. */
export interface HouseRulesVariants {
  product_active: boolean;
  variants: { key: string; material: string; size: string; price_cents: number; enabled: boolean; available: boolean; purchasable: boolean }[];
}

/**
 * The personalized Family House Rules sign: one item per ENABLED material and size, grouped as one
 * product. Like the poster, it appears only once the product is active (shop_catalog lists active
 * products only), a variant the owner hasn't switched on is never exported, and an item is "in stock"
 * only while the store is Open and that variant is purchasable. Prices include US shipping.
 */
export const HOUSE_RULES_SLUG = 'family-house-rules';
export const HOUSE_RULES_FEED = {
  path: '/family-house-rules',
  sizes: { '8x24': '8 × 24 in', '12x36': '12 × 36 in' } as Record<string, string>,
  materials: { 'canvas-slim': 'Slim Canvas', 'canvas-thick': 'Thick Gallery Canvas', 'wood-10': 'Wood Print', 'wood-20': 'Thick Wood Print' } as Record<string, string>,
  title: (material: string, size: string) => `Personalized Family House Rules Sign, ${material}, ${size}, Custom Family Rules Wall Art`,
  description:
    'Design your own family house rules sign: choose a heading, add your family name and 5 to 15 rules you agree on together, ' +
    'and see it in a live preview before you order. Three designs (Modern Farmhouse, Timeless Serif, Modern Minimalist) and ' +
    'colors you choose. Tall portrait canvas for entryways, hallways and family command centers. US shipping included. Made to order.',
  image: (material: string, size: string) => `/images/shop/house-rules/mockups/house-rules-${material}-${size}-default.webp`,
  productType: 'Home Decor > Wall Art > Personalized Family Signs',
  googleProductCategory: 'Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork',
};

/** What shop_poster_variants() returns: per variant, its price and whether it can be bought right now. */
export interface PosterVariants {
  product_active: boolean;
  variants: { key: string; size: string; hanger: string; price_cents: number; available: boolean; purchasable: boolean }[];
}

/**
 * The personalized Family Values Poster: one feed item per size and hanger color, grouped as one
 * product. Each is "in stock" only while the store is Open and that variant is purchasable (switched
 * on, under the order cap and reported in stock for the US by Gelato within the last 6 hours).
 * Prices include US shipping, so the shipping attribute is $0.
 */
export const POSTER_SLUG = 'family-values-poster';
export const POSTER_FEED = {
  path: '/family-values-poster',
  sizes: { '12x16': '12 × 16 in (30 × 40 cm)', '18x24': '18 × 24 in (45 × 60 cm)' } as Record<string, string>,
  hangers: { 'natural-wood': 'Natural Wood', black: 'Black', white: 'White' } as Record<string, string>,
  title: (size: string, hanger: string) =>
    `Personalized Family Values Poster with ${hanger} Wooden Hanger, ${size}, Custom Family Name & Six Values Wall Art`,
  description:
    'Choose six values your family wants to live by, add your family name and a short meaning for each, ' +
    'and see your poster come to life in a live preview before you order. ' +
    'Printed on classic matte paper (170 gsm) and hung from a wooden hanger in natural wood, black or white. ' +
    'Four lettering styles. Portrait, 12 × 16 in (30 × 40 cm) or 18 × 24 in (45 × 60 cm). US shipping included. ' +
    'Made to order for your family.',
  image: (hanger: string) => `/images/shop/family-values/family-values-hanging-poster-${hanger}.webp`,
  hangerOrder: ['natural-wood', 'black', 'white'],
  productType: 'Home Decor > Wall Art > Personalized Family Signs',
  googleProductCategory: 'Home & Garden > Decor > Artwork > Posters, Prints, & Visual Artwork',
};

/** Pinterest's retail catalog columns, in order. Required: id, title, description, link, image_link, price, availability. */
export const FEED_COLUMNS = [
  'id',
  'title',
  'description',
  'link',
  'image_link',
  'price',
  'availability',
  'brand',
  'condition',
  'additional_image_link',
  'item_group_id',
  'size',
  'product_type',
  'google_product_category',
  'shipping',
] as const;
export type FeedRow = Record<(typeof FEED_COLUMNS)[number], string>;

/** "34.00 USD": a decimal amount and its ISO 4217 code, as Pinterest requires. */
export const feedPrice = (cents: number, currency: string) => `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;

/** Pinterest's shipping attribute, country:region:service:price, for one unit to anywhere in the US. */
function feedShipping(rates: CatalogShippingRate[], priceCents: number, currency: string): string {
  const oneUnit = rates.filter((r) => !r.test_only && (r.min_units ?? 1) <= 1 && (r.max_units == null || r.max_units >= 1));
  return oneUnit
    .map((r) => {
      const cents = r.free_over_cents != null && priceCents >= r.free_over_cents ? 0 : r.amount_cents;
      return `US::${r.label.replace(/[:,]/g, ' ')}:${feedPrice(cents, currency)}`;
    })
    .join(',');
}

const absolute = (path: string) => (/^https:\/\//.test(path) ? path : FEED_ORIGIN + path);

/** The rows Pinterest should see right now. Pure: everything comes from `catalog`. */
export function feedRows(catalog: Catalog): FeedRow[] {
  const open = catalog.checkout_mode === 'live';
  const rows: FeedRow[] = [];
  for (const p of catalog.products) {
    const copy = FEED_PRODUCTS[p.slug];
    if (!copy) continue;
    if (!Number.isInteger(p.price_cents) || p.price_cents <= 0 || !/^[a-z]{3}$/i.test(p.currency)) continue;
    rows.push({
      id: p.slug,
      title: copy.title,
      description: copy.description,
      link: absolute(copy.path),
      image_link: absolute(copy.images[0]),
      price: feedPrice(p.price_cents, p.currency),
      availability: open && p.available ? 'in stock' : 'out of stock',
      brand: BRAND,
      condition: 'new',
      additional_image_link: copy.images.slice(1, 11).map(absolute).join(','),
      item_group_id: copy.itemGroupId ?? '',
      size: copy.size ?? '',
      product_type: copy.productType,
      google_product_category: copy.googleProductCategory,
      shipping: p.kind === 'physical' ? feedShipping(catalog.shipping_rates ?? [], p.price_cents, p.currency) : '',
    });
  }
  const poster = catalog.products.find((p) => p.slug === POSTER_SLUG);
  if (poster && catalog.poster && /^[a-z]{3}$/i.test(poster.currency)) {
    for (const v of catalog.poster.variants) {
      const size = POSTER_FEED.sizes[v.size];
      const hanger = POSTER_FEED.hangers[v.hanger];
      if (!size || !hanger || !Number.isInteger(v.price_cents) || v.price_cents <= 0) continue;
      rows.push({
        id: `${POSTER_SLUG}-${v.key}`,
        title: POSTER_FEED.title(size, hanger),
        description: POSTER_FEED.description,
        link: absolute(POSTER_FEED.path),
        image_link: absolute(POSTER_FEED.image(v.hanger)),
        price: feedPrice(v.price_cents, poster.currency),
        availability: open && catalog.poster.product_active && v.purchasable ? 'in stock' : 'out of stock',
        brand: BRAND,
        condition: 'new',
        additional_image_link: POSTER_FEED.hangerOrder.filter((h) => h !== v.hanger).map((h) => absolute(POSTER_FEED.image(h))).join(','),
        item_group_id: POSTER_SLUG,
        size,
        product_type: POSTER_FEED.productType,
        google_product_category: POSTER_FEED.googleProductCategory,
        shipping: `US::US shipping included:${feedPrice(0, poster.currency)}`,
      });
    }
  }
  const houseRules = catalog.products.find((p) => p.slug === HOUSE_RULES_SLUG);
  if (houseRules && catalog.houseRules && /^[a-z]{3}$/i.test(houseRules.currency)) {
    for (const v of catalog.houseRules.variants) {
      const size = HOUSE_RULES_FEED.sizes[v.size];
      const material = HOUSE_RULES_FEED.materials[v.material];
      if (!v.enabled || !size || !material || !Number.isInteger(v.price_cents) || v.price_cents <= 0) continue;
      rows.push({
        id: `${HOUSE_RULES_SLUG}-${v.key}`,
        title: HOUSE_RULES_FEED.title(material, size),
        description: HOUSE_RULES_FEED.description,
        link: absolute(HOUSE_RULES_FEED.path),
        image_link: absolute(HOUSE_RULES_FEED.image(v.material, v.size)),
        price: feedPrice(v.price_cents, houseRules.currency),
        availability: open && catalog.houseRules.product_active && v.purchasable ? 'in stock' : 'out of stock',
        brand: BRAND,
        condition: 'new',
        additional_image_link: '',
        item_group_id: HOUSE_RULES_SLUG,
        size,
        product_type: HOUSE_RULES_FEED.productType,
        google_product_category: HOUSE_RULES_FEED.googleProductCategory,
        shipping: `US::US shipping included:${feedPrice(0, houseRules.currency)}`,
      });
    }
  }
  for (const d of catalog.wallArt ?? []) {
    if (d.legacy_page || !d.images.length || !/^\/[a-z0-9-]+-wall-art$/.test(d.page_path)) continue;
    for (const s of d.sizes) {
      const p = catalog.products.find((x) => x.slug === s.product_slug);
      if (!p || FEED_PRODUCTS[p.slug] || !Number.isInteger(p.price_cents) || p.price_cents <= 0 || !/^[a-z]{3}$/i.test(p.currency)) continue;
      const size = WALL_ART_FEED.sizeLabel(s.size);
      rows.push({
        id: p.slug,
        title: WALL_ART_FEED.title(d.title, size),
        description: WALL_ART_FEED.description(d),
        link: absolute(d.page_path),
        image_link: absolute(d.images[0].src),
        price: feedPrice(p.price_cents, p.currency),
        availability: open && p.available ? 'in stock' : 'out of stock',
        brand: BRAND,
        condition: 'new',
        additional_image_link: d.images.slice(1, 11).map((i) => absolute(i.src)).join(','),
        item_group_id: `${d.slug}-framed`,
        size,
        product_type: WALL_ART_FEED.productType,
        google_product_category: WALL_ART_FEED.googleProductCategory,
        shipping: feedShipping(catalog.shipping_rates ?? [], p.price_cents, p.currency),
      });
    }
  }
  return rows;
}

/** RFC 4180 cell: quoted when it holds a comma, quote or line break; quotes doubled. */
export const feedCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** UTF-8 CSV text with a header row and CRLF line endings. */
export const feedCsv = (rows: FeedRow[]) =>
  [FEED_COLUMNS.join(','), ...rows.map((r) => FEED_COLUMNS.map((c) => feedCell(r[c])).join(','))].join('\r\n') + '\r\n';

/** Reads the live catalog through the public RPC. Throws on any failure (the handler answers 503). */
export async function loadCatalog(supabaseUrl: string, anonKey: string): Promise<Catalog> {
  const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/shop_catalog`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`shop_catalog ${res.status}`);
  const catalog = (await res.json()) as Catalog;
  if (!catalog || !Array.isArray(catalog.products) || typeof catalog.checkout_mode !== 'string') throw new Error('shop_catalog: unexpected shape');
  if (catalog.products.some((p) => p.slug === POSTER_SLUG)) {
    try {
      const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/shop_poster_variants`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000),
      });
      const poster = r.ok ? ((await r.json()) as PosterVariants | null) : null;
      catalog.poster = poster && Array.isArray(poster.variants) ? poster : null;
    } catch {
      catalog.poster = null;
    }
  }
  if (catalog.products.some((p) => /-wood-\d{2}x\d{2}$/.test(p.slug) && !FEED_PRODUCTS[p.slug])) {
    try {
      const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/shop_wall_art_public_designs`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000),
      });
      const designs = r.ok ? await r.json() : null;
      catalog.wallArt = Array.isArray(designs) ? (designs as WallArtFeedDesign[]) : null;
    } catch {
      catalog.wallArt = null;
    }
  }
  if (catalog.products.some((p) => p.slug === HOUSE_RULES_SLUG)) {
    try {
      const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/shop_house_rules_variants`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(8000),
      });
      const hr = r.ok ? ((await r.json()) as HouseRulesVariants | null) : null;
      catalog.houseRules = hr && Array.isArray(hr.variants) ? hr : null;
    } catch {
      catalog.houseRules = null;
    }
  }
  return catalog;
}

/**
 * The handler. A database outage answers 503 rather than an empty feed, so Pinterest keeps the
 * last good catalog and retries instead of removing every product.
 */
export async function handleFeed(request: Request, env: Record<string, string | undefined> = process.env): Promise<Response> {
  const head = request.method === 'HEAD';
  if (request.method !== 'GET' && !head) return new Response('Method not allowed\n', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const url = env.PUBLIC_SUPABASE_URL;
  const key = env.PUBLIC_SUPABASE_ANON_KEY;
  const noStore = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600' };
  if (!url || !key) return new Response('Feed not configured\n', { status: 503, headers: noStore });
  let body: string;
  try {
    body = feedCsv(feedRows(await loadCatalog(url, key)));
  } catch {
    return new Response('Catalog temporarily unavailable\n', { status: 503, headers: noStore });
  }
  return new Response(head ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'inline; filename="pinterest-feed.csv"',
      'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=600',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export const GET = (request: Request) => handleFeed(request);
export const HEAD = (request: Request) => handleFeed(request);
