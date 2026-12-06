/**
 * Direct shop: pure logic and launch guards. Runs in `npm test` with no database.
 * The full flow (database, webhooks, concurrency, refunds, access control) is in
 * tests/shop-e2e.test.ts (`npm run test:shop`).
 */
import { describe, expect, it } from 'vitest';
import { checkoutError, paidOrderData, parseCart, sessionParams, isPaidSession, type ReservedOrder } from '../supabase/functions/_shared/checkout.ts';
import type { OrderRow as ServerOrder } from '../supabase/functions/_shared/db.ts';
import { renderEmail, trackingLink } from '../supabase/functions/_shared/email.ts';
import { readEnv, wwwTwin } from '../supabase/functions/_shared/env.ts';
import { formEncode, signStripePayload, stripeMode, verifyStripeSignature } from '../supabase/functions/_shared/stripe.ts';
import { defaultOrderMode, describeEvent, emailOutcomeText, filterOrders, heldUnits, money, ordersCsv, salesTotals, shippingQuote, soldUnits, type OrderRow, type ShippingRule } from '../src/lib/shop';
import { routes } from '../src/routes';
import { WEEKLY_RESET_SLUG, weeklyReset } from '../src/data/weekly-reset';
import { TAKE_BACK_CONTROL_SLUG, takeBackControl } from '../src/data/take-back-control';
import { ESSENTIAL_ROUTINES_SLUG, essentialRoutines } from '../src/data/essential-routines';
import { REAL_LIFE_RESET_SLUG, realLifeReset } from '../src/data/real-life-reset';
import { FAMILY_SANITY_SAVER_SLUG, familyCommandCenter } from '../src/data/family-sanity-saver';
import { MUG_SLUG, mug } from '../src/data/mug';

import envExample from '../.env.example?raw';
import { DASHBOARD_FUNCTIONS, bundle } from '../scripts/build-dashboard-functions.mjs';

// Files the emails reference (served from the site).
const emailAssets = Object.keys(import.meta.glob('../public/email/*', { query: '?url', import: 'default' }));

// Source files as text, keyed like '../src/pages/x.astro'.
const files = {
  ...import.meta.glob<string>('../src/**/*.{ts,tsx,astro}', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }),
};
const read = (p: string) => {
  if (p === '.env.example') return envExample;
  const text = files[`../${p}`];
  if (text === undefined) throw new Error(`not loaded: ${p}`);
  return text;
};

describe('Stripe client', () => {
  it('form-encodes nested params the way Stripe expects', () => {
    const body = formEncode({ a: 1, b: { c: [{ d: 'x' }, { d: 'y' }] }, skip: undefined, n: null, t: true });
    expect(decodeURIComponent(body)).toBe('a=1&b[c][0][d]=x&b[c][1][d]=y&t=true');
  });

  it('tells test keys from live keys', () => {
    expect(stripeMode('sk_test_123')).toBe('test');
    expect(stripeMode('rk_test_123')).toBe('test');
    expect(stripeMode('sk_live_123')).toBe('live');
    expect(stripeMode('rk_live_123')).toBe('live');
  });

  it('verifies webhook signatures: right secret, untampered body, fresh timestamp', async () => {
    const body = '{"id":"evt_1"}';
    const now = 1_800_000_000;
    const header = await signStripePayload(body, 'whsec_a', now);
    expect(await verifyStripeSignature(body, header, 'whsec_a', now)).toBe(true);
    expect(await verifyStripeSignature(body, header, 'whsec_b', now)).toBe(false);
    expect(await verifyStripeSignature(body + ' ', header, 'whsec_a', now)).toBe(false);
    expect(await verifyStripeSignature(body, header, 'whsec_a', now + 301)).toBe(false);
    expect(await verifyStripeSignature(body, null, 'whsec_a', now)).toBe(false);
    expect(await verifyStripeSignature(body, header, '', now)).toBe(false);
    // Stripe may send several v1 signatures while a secret is being rolled.
    const [t, v1] = header.split(',');
    expect(await verifyStripeSignature(body, `${t},v1=deadbeef,${v1}`, 'whsec_a', now)).toBe(true);
  });
});

describe('checkout logic', () => {
  const order: ReservedOrder = {
    order_id: '3f1c2a4e-0000-4000-8000-000000000001',
    digital: false,
    subtotal_cents: 6800,
    checkout_minutes: 30,
    tax_mode: 'off',
    product_tax_code: 'txcd_99999999',
    items: [
      {
        product_id: 'p',
        slug: 'calendar-26-week',
        name: '26-Week Family Wall Calendar',
        edition: null,
        unit_price_cents: 3400,
        quantity: 2,
        image: '/images/x.webp',
        kind: 'physical',
        tax_code: 'txcd_99999999',
      },
    ],
    shipping_rates: [{ id: 'r', label: 'Standard shipping', amount_cents: 600, min_days: null, max_days: null }],
    tax_rates: [],
  };

  it('builds an embedded, guest, US-shipping checkout from server prices', () => {
    const p = sessionParams(order, { siteUrl: 'https://organizedmomcollective.com', nowSeconds: 1000, taxRateIds: [] });
    expect(p).toMatchObject({
      mode: 'payment',
      ui_mode: 'embedded',
      customer_creation: 'if_required',
      allow_promotion_codes: true,
      payment_method_types: ['card'],
      shipping_address_collection: { allowed_countries: ['US'] },
      automatic_tax: { enabled: false },
      expires_at: 1000 + 1800,
      metadata: { order_id: order.order_id },
      client_reference_id: order.order_id,
    });
    expect(p.return_url).toBe('https://organizedmomcollective.com/checkout/complete?session_id={CHECKOUT_SESSION_ID}');
    expect(p.line_items[0]).toMatchObject({ quantity: 2, price_data: { unit_amount: 3400, currency: 'usd' } });
    expect(p.line_items[0].price_data.product_data.images).toEqual(['https://organizedmomcollective.com/images/x.webp']);
    expect(p.shipping_options?.[0].shipping_rate_data.delivery_estimate).toBeUndefined();
  });

  it('a download checkout collects no shipping address or option, and taxes each item by its own code', () => {
    const download: ReservedOrder = {
      ...order,
      digital: true,
      subtotal_cents: 900,
      items: [{ ...order.items[0], slug: 'weekly-reset-system', name: 'The Weekly Reset System', unit_price_cents: 900, quantity: 1, kind: 'digital', tax_code: 'txcd_10000000' }],
      shipping_rates: [],
    };
    const off = sessionParams(download, { siteUrl: 'https://organizedmomcollective.com', nowSeconds: 1000, taxRateIds: [] });
    expect(off).not.toHaveProperty('shipping_address_collection');
    expect(off).not.toHaveProperty('shipping_options');
    expect(off).toMatchObject({ billing_address_collection: 'auto', automatic_tax: { enabled: false } });
    expect(off.line_items[0].price_data.product_data.tax_code).toBeUndefined();
    // Stripe Tax needs an address to tax a download: the billing address.
    const taxed = sessionParams({ ...download, tax_mode: 'automatic' }, { siteUrl: 'https://organizedmomcollective.com', nowSeconds: 1000, taxRateIds: [] });
    expect(taxed).toMatchObject({ billing_address_collection: 'required', automatic_tax: { enabled: true } });
    expect(taxed.line_items[0].price_data.product_data.tax_code).toBe('txcd_10000000');
    // A calendar keeps the store's code and its US shipping.
    const cal = sessionParams({ ...order, tax_mode: 'automatic' }, { siteUrl: 'https://organizedmomcollective.com', nowSeconds: 1000, taxRateIds: [] });
    expect(cal).toMatchObject({ shipping_address_collection: { allowed_countries: ['US'] }, billing_address_collection: 'auto' });
    expect(checkoutError('mixed_cart')).toEqual({ status: 400, code: 'mixed_cart' });
  });

  it('reads completed sessions from both the current and older Stripe API shapes', () => {
    const base = {
      id: 'cs_test_abc',
      status: 'complete',
      payment_status: 'paid',
      metadata: { order_id: 'o1' },
      amount_subtotal: 3400,
      amount_total: 4000,
      payment_intent: 'pi_1',
      customer_details: { email: 'a@b.co', name: 'A B' },
      total_details: { amount_discount: 0, amount_shipping: 600, amount_tax: 0 },
      shipping_cost: { amount_total: 600, shipping_rate: { display_name: 'Standard shipping' } },
    };
    const address = { line1: '1 A St', city: 'X', state: 'IL', postal_code: '60601', country: 'US' };
    const newer = paidOrderData({ ...base, collected_information: { shipping_details: { name: 'A B', address } } });
    const older = paidOrderData({ ...base, shipping_details: { name: 'A B', address } });
    expect(newer).toEqual(older);
    expect(newer).toMatchObject({ order_id: 'o1', payment_intent: 'pi_1', shipping_cents: 600, total_cents: 4000, shipping_method: 'Standard shipping' });
    expect(isPaidSession({ id: 'x', status: 'complete', payment_status: 'paid' })).toBe(true);
    expect(isPaidSession({ id: 'x', status: 'complete', payment_status: 'unpaid' })).toBe(false);
    expect(isPaidSession({ id: 'x', status: 'open', payment_status: 'paid' })).toBe(false);
  });

  it('accepts only slugs and whole quantities from the browser', () => {
    expect(parseCart([{ slug: 'calendar-26-week', quantity: 2 }])).toEqual([{ slug: 'calendar-26-week', quantity: 2 }]);
    for (const bad of [null, [], [{ slug: 'x', quantity: 0 }], [{ slug: 'x', quantity: 2.5 }], [{ slug: '../x', quantity: 1 }], [{ slug: 'x' }], Array(11).fill({ slug: 'x', quantity: 1 })]) {
      expect(parseCart(bad)).toBeNull();
    }
    // Extra fields (like a price) are dropped, never passed on.
    expect(parseCart([{ slug: 'x', quantity: 1, price_cents: 1 }])).toEqual([{ slug: 'x', quantity: 1 }]);
  });

  it('maps database errors to clear HTTP answers', () => {
    expect(checkoutError('sold_out:calendar-26-week')).toEqual({ status: 409, code: 'sold_out', slug: 'calendar-26-week' });
    expect(checkoutError('checkout_closed').status).toBe(403);
    expect(checkoutError('rate_limited').status).toBe(429);
    expect(checkoutError('shipping_not_configured')).toEqual({ status: 503, code: 'shipping_not_configured' });
    expect(checkoutError('something else')).toEqual({ status: 500, code: 'server_error' });
  });

  it('defaults to the production site and test-safe settings', () => {
    const env = readEnv(() => undefined);
    expect(env.siteUrl).toBe('https://organizedmomcollective.com');
    expect(env.allowedOrigins).toEqual(['https://organizedmomcollective.com', 'https://www.organizedmomcollective.com']);
    expect(env.liveCheckoutEnabled).toBe(false);
    // Only the exact value turns it on.
    expect(readEnv((k) => (k === 'SHOP_LIVE_CHECKOUT' ? 'true' : undefined)).liveCheckoutEnabled).toBe(false);
    expect(readEnv((k) => (k === 'SHOP_LIVE_CHECKOUT' ? 'enabled' : undefined)).liveCheckoutEnabled).toBe(true);
  });

  it('always allows the site and its www twin, plus the listed origins, and nothing else', () => {
    const env = readEnv((k) => ({ SHOP_ALLOWED_ORIGINS: 'https://organizedmomcollective.com, https://organized-mom-collective.vercel.app/' })[k]);
    expect(env.allowedOrigins).toEqual([
      'https://organizedmomcollective.com',
      'https://www.organizedmomcollective.com',
      'https://organized-mom-collective.vercel.app',
    ]);
    expect(readEnv((k) => ({ SHOP_SITE_URL: 'https://www.organizedmomcollective.com' })[k]).allowedOrigins).toEqual([
      'https://www.organizedmomcollective.com',
      'https://organizedmomcollective.com',
    ]);
    // No twin for non-apex hosts, and no wildcards.
    expect(wwwTwin('https://organized-mom-collective.vercel.app')).toBeNull();
    expect(wwwTwin('http://localhost:4321')).toBeNull();
    expect(wwwTwin('http://organizedmomcollective.com')).toBeNull();
    expect(readEnv(() => undefined).allowedOrigins).not.toContain('https://evil-organizedmomcollective.com');
  });
});

describe('emails', () => {
  const order: ServerOrder = {
    id: 'o1',
    order_number: 1001,
    created_at: '2026-10-10T12:00:00Z',
    payment_status: 'paid',
    fulfillment_status: 'unfulfilled',
    reservation: 'converted',
    stripe_session_id: 'cs_test_x',
    stripe_payment_intent_id: 'pi_x',
    livemode: false,
    email: 'jamie@example.com',
    customer_name: 'Jamie Rivera',
    shipping_name: 'Jamie Rivera',
    shipping_address: { line1: '12 Maple St', city: 'Springfield', state: 'IL', postal_code: '62701', country: 'US' },
    shipping_method: 'Standard shipping',
    subtotal_cents: 3400,
    discount_cents: 0,
    shipping_cents: 600,
    tax_cents: 0,
    total_cents: 4000,
    refunded_cents: 0,
    carrier: 'USPS',
    tracking_number: '9400 1118',
    tracking_url: null,
    flags: [],
    shop_order_items: [{ id: 'i', product_id: 'p', product_slug: 'calendar-26-week', product_name: '26-Week Family Wall Calendar', unit_price_cents: 3400, quantity: 1, restocked: 0 }],
  };
  const opts = { siteUrl: 'https://organizedmomcollective.com', supportEmail: 'hello@organizedmomcollective.com' };

  it('never promises accounts, sync, future features or delivery dates', () => {
    for (const kind of ['confirmation', 'shipped', 'refund', 'access'] as const) {
      const { subject, text, html } = renderEmail(kind, order, opts);
      expect(subject.length).toBeGreaterThan(5);
      const all = `${subject}\n${text}`.toLowerCase();
      for (const banned of ['create an account', 'log in', 'login', 'sign up', 'family system', 'coming soon', 'sync', 'arrives by', 'business days to arrive', 'premium']) {
        expect(all, `${kind}: "${banned}"`).not.toContain(banned);
      }
      expect(html).toContain('/email/omc-badge-144.png');
    }
    expect(renderEmail('confirmation', order, opts).text).toContain('No account, no subscription');
  });

  it('a poster order says it is printed to order and final sale, while calendar emails keep their wording', () => {
    const posterOrder: ServerOrder = {
      ...order,
      shop_order_items: [{ id: 'f', product_id: 'pf', product_slug: 'family-values-poster', product_name: 'Personalized Family Values Poster (12 × 16 in, white hanger)', unit_price_cents: 4499, quantity: 1, restocked: 0 }],
    };
    const c = renderEmail('confirmation', posterOrder, opts);
    expect(c.text).toContain('Your poster is printed to order with your family’s words');
    expect(c.text).toContain('final sale');
    expect(c.text).toMatch(/damaged, defective or printed incorrectly.*free replacement or a refund/);
    expect(`${c.text}\n${c.html}`.toLowerCase()).not.toMatch(/by hand|companion|calendar/);
    expect(c.html).toContain('/email/family-values-poster.jpg');
    expect(renderEmail('shipped', posterOrder, opts).text).toContain('your poster has shipped');
    // Calendar orders are unchanged.
    const cal = renderEmail('confirmation', order, opts).text;
    expect(cal).toContain('We pack each order by hand and will email you the tracking number as soon as it ships.');
    expect(cal).not.toContain('final sale');
    expect(renderEmail('shipped', order, opts).text).toContain('your calendar has shipped');
  });

  it('a mug-only order never mentions the calendar or the cleaning companion', () => {
    const mugOrder: ServerOrder = {
      ...order,
      shop_order_items: [{ id: 'm', product_id: 'pm', product_slug: MUG_SLUG, product_name: mug.name, unit_price_cents: 2300, quantity: 1, restocked: 0 }],
    };
    for (const kind of ['confirmation', 'shipped'] as const) {
      const { text, html } = renderEmail(kind, mugOrder, opts);
      expect(`${text}\n${html}`.toLowerCase(), kind).not.toMatch(/calendar|companion/);
      expect(html).toContain(`/email/${MUG_SLUG}.jpg`);
    }
    expect(renderEmail('shipped', mugOrder, opts).text).toContain('your order has shipped');
    // With a calendar in the box, the companion panel stays.
    expect(renderEmail('confirmation', order, opts).text).toContain('cleaning companion');
  });

  it('a printed-to-order order (house rules, poster) says so instead of "packed by hand", and has no companion', () => {
    const sign: ServerOrder = {
      ...order,
      shop_order_items: [{ id: 'h', product_id: 'ph', product_slug: 'family-house-rules', product_name: 'Personalized Family House Rules (slim canvas, 12 × 36 in)', unit_price_cents: 10900, quantity: 1, restocked: 0 }],
    };
    const { text, html } = renderEmail('confirmation', sign, opts);
    expect(text).toContain('printed to order with your family’s words by our print partner');
    expect(text).not.toContain('pack each order by hand');
    expect(text).not.toContain('cleaning companion');
    expect(html).toContain('/email/family-house-rules.jpg');
    // A calendar order keeps its wording.
    expect(renderEmail('confirmation', order, opts).text).toContain('We pack each order by hand');
  });

  it('links carriers’ tracking pages, and only https links', () => {
    expect(trackingLink('USPS', '9400 1118', null)).toBe('https://tools.usps.com/go/TrackConfirmAction?tLabels=94001118');
    expect(trackingLink('UPS', '1Z9', null)).toBe('https://www.ups.com/track?tracknum=1Z9');
    expect(trackingLink('Other', '123', null)).toBeNull();
    expect(trackingLink('Other', '123', 'https://track.example/123')).toBe('https://track.example/123');
    expect(trackingLink('USPS', '123', 'javascript:alert(1)')).toBe('https://tools.usps.com/go/TrackConfirmAction?tLabels=123');
  });

  it('says canceled for a full refund before shipping, refund otherwise', () => {
    const live = { ...order, livemode: true };
    expect(renderEmail('refund', { ...live, payment_status: 'refunded', fulfillment_status: 'canceled', refunded_cents: 4000 }, opts).subject).toBe(
      'Order #1001 canceled and refunded',
    );
    expect(renderEmail('refund', { ...live, payment_status: 'partially_refunded', refunded_cents: 500 }, { ...opts, refundCents: 500 }).subject).toBe('Refund for order #1001');
  });

  it('is email-safe: inline styles only, no WebP, real images that exist, small enough for Gmail not to clip', () => {
    for (const kind of ['confirmation', 'shipped', 'refund', 'access'] as const) {
      const { html } = renderEmail(kind, order, opts);
      expect(html).not.toMatch(/<style|<link|class="|<script/i);
      expect(html).not.toMatch(/\.webp/);
      expect(new TextEncoder().encode(html).length).toBeLessThan(60_000); // Gmail clips at ~102 KB
      for (const [, src] of html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
        expect(src.startsWith('https://organizedmomcollective.com/')).toBe(true);
        expect(emailAssets, src).toContain(`../public${new URL(src).pathname}`);
      }
      for (const img of html.match(/<img[^>]*>/g) ?? []) expect(img).toMatch(/width="\d+"/);
      expect(html).toContain('mailto:hello@organizedmomcollective.com');
    }
  });

  it('shows the order, shipping and tracking details customers need', () => {
    const c = renderEmail('confirmation', { ...order, promotion_code: 'WELCOME10', discount_cents: 340, tax_cents: 271, total_cents: 3931 }, opts).text;
    for (const s of ['26-Week Family Wall Calendar', 'Subtotal: $34.00', 'Discount (WELCOME10): −$3.40', 'Standard shipping: $6.00', 'Sales tax: $2.71', 'Total paid: $39.31', '12 Maple St']) {
      expect(c).toContain(s);
    }
    const sh = renderEmail('shipped', { ...order, fulfillment_status: 'shipped' }, opts);
    expect(sh.text).toContain('Tracking number: 9400 1118');
    expect(sh.html).toContain('https://tools.usps.com/go/TrackConfirmAction?tLabels=94001118');
    expect(renderEmail('access', order, opts).text).toContain('https://organizedmomcollective.com/app');
  });

  it('a download order: the receipt carries the download link, with no shipping, address or companion', () => {
    const d: ServerOrder = {
      ...order,
      digital: true,
      fulfillment_status: 'delivered',
      shipping_name: null,
      shipping_address: null,
      shipping_method: null,
      shipping_cents: 0,
      subtotal_cents: 900,
      total_cents: 900,
      carrier: null,
      tracking_number: null,
      shop_order_items: [{ id: 'i', product_id: 'p', product_slug: 'weekly-reset-system', product_name: 'The Weekly Reset System', unit_price_cents: 900, quantity: 1, restocked: 0 }],
    };
    const download = { url: 'https://organizedmomcollective.com/download?t=' + 'a'.repeat(48), expiresAt: '2026-10-19T12:00:00Z' };
    const c = renderEmail('confirmation', d, { ...opts, download });
    expect(c.subject).toBe('[Test] Your Organized Mom Collective order #1001: your download is ready');
    expect(c.html).toContain(download.url);
    expect(c.text).toContain(`Download your files: ${download.url}`);
    expect(c.text).toContain('October 19, 2026');
    expect(c.text).toContain('Total paid: $9.00');
    expect(c.html).toContain('instant download');
    for (const absent of ['Shipping', 'cleaning companion', 'Maple St', 'tracking', 'ships']) expect(c.text, absent).not.toContain(absent);
    expect(c.html).toContain('/email/weekly-reset-system.jpg');
    // No link (expired, or none yet): say how to get one, never a dead button.
    const none = renderEmail('confirmation', d, { ...opts, download: null });
    expect(none.html).not.toContain('/download?t=');
    expect(none.text).toContain('fresh download link');
    // A renewed link.
    const renewed = renderEmail('download', d, { ...opts, download });
    expect(renewed.subject).toBe('[Test] Your download link for order #1001');
    expect(renewed.text).toContain('Any earlier link no longer works');
    expect(renewed.html).toContain(download.url);
    // A full refund says the link is off.
    expect(renderEmail('refund', { ...d, payment_status: 'refunded', refunded_cents: 900 }, opts).text).toContain('download link no longer works');
  });

  it('marks test-mode emails as tests', () => {
    expect(renderEmail('confirmation', order, opts).subject).toBe('[Test] Your Organized Mom Collective order #1001');
    expect(renderEmail('confirmation', { ...order, livemode: true }, opts).subject).toBe('Your Organized Mom Collective order #1001');
    expect(renderEmail('confirmation', order, opts).html).toContain('Test order');
    expect(renderEmail('confirmation', order, opts).text).toMatch(/^\[TEST ORDER/);
    expect(renderEmail('confirmation', { ...order, livemode: true }, opts).html).not.toMatch(/test/i);
  });
});

describe('dashboard logic', () => {
  // Fixed ids: the dashboard search also reads the id, and a random UUID now and then contains the letters a test
  // searches for ("bea" is valid hex), which failed CI at random (run 43892919830).
  let nextId = 0;
  const o = (over: Partial<OrderRow>): OrderRow => ({
    id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
    order_number: 1001,
    created_at: '2026-10-10T12:00:00Z',
    updated_at: '2026-10-10T12:00:00Z',
    payment_status: 'paid',
    fulfillment_status: 'unfulfilled',
    reservation: 'converted',
    stripe_session_id: 'cs_test_1',
    stripe_payment_intent_id: 'pi_1',
    livemode: false,
    email: 'a@example.com',
    customer_name: 'Ann Lee',
    phone: null,
    shipping_name: 'Ann Lee',
    shipping_address: { line1: '1 Oak', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' },
    shipping_method: 'Standard shipping',
    promotion_code: null,
    subtotal_cents: 3400,
    discount_cents: 0,
    shipping_cents: 600,
    tax_cents: 0,
    total_cents: 4000,
    refunded_cents: 0,
    carrier: null,
    tracking_number: null,
    tracking_url: null,
    paid_at: '2026-10-10T12:01:00Z',
    shipped_at: null,
    delivered_at: null,
    flags: [],
    admin_note: null,
    shop_order_items: [{ id: 'i', product_id: 'p26', product_slug: 'calendar-26-week', product_name: '26-Week Family Wall Calendar', unit_price_cents: 3400, quantity: 1, restocked: 0 }],
    ...over,
  });

  const orders = [
    o({ order_number: 1001 }),
    o({ order_number: 1002, fulfillment_status: 'shipped', customer_name: 'Bea Cruz', shipping_name: 'Bea Cruz', tracking_number: '9400XYZ' }),
    o({ order_number: 1003, payment_status: 'refunded', fulfillment_status: 'canceled', refunded_cents: 4000 }),
    o({ order_number: null, payment_status: 'expired', reservation: 'released', total_cents: null }),
    o({ order_number: null, payment_status: 'pending', reservation: 'held', total_cents: null, shop_order_items: [{ id: 'j', product_id: 'p26', product_slug: 's', product_name: 'x', unit_price_cents: 3400, quantity: 2, restocked: 0 }] }),
  ];

  it('totals count paid orders only and subtract refunds', () => {
    expect(salesTotals(orders)).toEqual({
      orders: 3,
      units: 3,
      gross_cents: 12000,
      refunded_cents: 4000,
      net_cents: 8000,
      shipping_cents: 1800,
      tax_cents: 0,
      average_cents: 4000,
      to_ship: 1,
    });
  });

  it('filters by status, shipping, search and date', () => {
    expect(filterOrders(orders, {}).map((x) => x.order_number)).toEqual([1001, 1002, 1003]);
    expect(filterOrders(orders, { payment: 'all' })).toHaveLength(5);
    expect(filterOrders(orders, { payment: 'expired' })).toHaveLength(1);
    expect(filterOrders(orders, { fulfillment: 'to_ship' }).map((x) => x.order_number)).toEqual([1001]);
    expect(filterOrders(orders, { q: '#1002' }).map((x) => x.order_number)).toEqual([1002]);
    expect(filterOrders(orders, { q: 'bea' }).map((x) => x.order_number)).toEqual([1002]);
    expect(filterOrders(orders, { q: '9400xyz' }).map((x) => x.order_number)).toEqual([1002]);
    expect(filterOrders(orders, { from: '2026-10-11' })).toHaveLength(0);
  });

  it('keeps test orders out of the numbers once real orders exist', () => {
    const real = { ...orders[0], id: 'real', livemode: true };
    const test = { ...orders[0], id: 'test', livemode: false };
    expect(defaultOrderMode([test])).toBe('all');
    expect(defaultOrderMode([test, real])).toBe('live');
    expect(filterOrders([test, real], { mode: 'live' }).map((o) => o.id)).toEqual(['real']);
    expect(filterOrders([test, real], { mode: 'test' }).map((o) => o.id)).toEqual(['test']);
  });

  it('counts units held in open checkouts and units sold', () => {
    expect(heldUnits(orders).get('p26')).toBe(2);
    expect(soldUnits(orders).get('p26')).toBe(3);
    expect(soldUnits([o({ shop_order_items: [{ id: 'i', product_id: 'p26', product_slug: 's', product_name: 'x', unit_price_cents: 1, quantity: 2, restocked: 2 }] })]).get('p26')).toBe(0);
  });

  it('exports CSV with formulas neutralized', () => {
    const csv = ordersCsv([o({ customer_name: '=HYPERLINK("http://evil")', admin_note: 'line1\nline2' })]);
    const [header, row] = csv.split('\r\n');
    expect(header.split(',')).toContain('tracking_number');
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(row).toContain('"line1\nline2"');
    expect(row).toContain('40.00');
  });

  it('formats money and timeline events', () => {
    expect(money(3400)).toBe('$34');
    expect(money(3450)).toBe('$34.50');
    expect(money(123400)).toBe('$1,234');
    expect(describeEvent({ kind: 'refunded', detail: { amount_cents: 1000, refunded_total_cents: 1000 } })).toBe('Refunded $10 (total $10)');
    expect(describeEvent({ kind: 'payment_failed', detail: { decline_code: 'insufficient_funds' } })).toBe('Card attempt declined (insufficient funds)');
    expect(describeEvent({ kind: 'fulfillment', detail: { from: 'packing', to: 'shipped', carrier: 'USPS', tracking_number: '9400' } })).toBe('Marked Shipped · USPS 9400');
    expect(describeEvent({ kind: 'fulfillment', detail: { from: 'shipped', to: 'shipped', carrier: 'USPS', tracking_number: '9401', previous_tracking_number: '9400' } })).toBe(
      'Tracking updated from 9400 · USPS 9401',
    );
  });

  it('describes what really happened to an email; only "sent" says sent', () => {
    expect(emailOutcomeText('shipped', 'sent')).toBe('Shipping email sent to the customer.');
    for (const outcome of ['skipped', 'failed', 'duplicate', 'no_email', 'pending', null]) {
      expect(emailOutcomeText('confirmation', outcome)).not.toMatch(/\bsent to the customer/);
    }
    expect(emailOutcomeText('confirmation', 'skipped')).toContain('NOT sent');
    expect(emailOutcomeText('refund', 'failed')).toContain('FAILED');
  });
});

describe('shipping quote (mirrors shop_shipping_quote)', () => {
  const rule = (r: Partial<ShippingRule>): ShippingRule => ({
    label: 'Standard', amount_cents: 700, test_only: false, per_extra_unit_cents: 0, min_units: 1, max_units: null, free_over_cents: null, ...r,
  });
  it('prices the first unit plus each extra unit, within each rate’s units range', () => {
    const rules = [rule({ label: 'One', max_units: 1 }), rule({ label: 'More', amount_cents: 900, per_extra_unit_cents: 150, min_units: 2 })];
    expect(shippingQuote(rules, 1, 3400, false)).toEqual([{ label: 'One', amount_cents: 700 }]);
    expect(shippingQuote(rules, 3, 10200, false)).toEqual([{ label: 'More', amount_cents: 1200 }]);
  });
  it('is free at or over the threshold, and hides test-only rates outside test mode', () => {
    const rules = [rule({ free_over_cents: 10000 }), rule({ label: 'Placeholder', amount_cents: 600, test_only: true })];
    expect(shippingQuote(rules, 2, 9999, false)).toEqual([{ label: 'Standard', amount_cents: 700 }]);
    expect(shippingQuote(rules, 3, 10000, false)).toEqual([{ label: 'Standard', amount_cents: 0 }]);
    expect(shippingQuote(rules, 1, 3400, true).map((r) => r.label)).toEqual(['Standard', 'Placeholder']);
  });
});

describe('launch guards', () => {
  it('only the offer pages, the calendar options and the mug page link to the website checkout, and only in shop-enabled builds', () => {
    // src/data/weekly-reset.ts builds the /weekly-reset buy link, and only when the shop is switched on.
    const allowed = new Set(['../src/routes.ts', '../src/lib/shop.ts', '../src/data/weekly-reset.ts', '../src/data/take-back-control.ts', '../src/data/essential-routines.ts', '../src/data/mug.ts', '../src/data/real-life-reset.ts', '../src/lib/reorder.ts', '../src/data/scheduler.ts', '../src/data/family-definition.ts']);
    // The scheduler product (added Oct 2026) follows the same guard.
    expect(read('src/data/scheduler.ts')).toMatch(/buyUrl: shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{SCHEDULER_SLUG\}` : null/);
    expect(read('src/data/weekly-reset.ts')).toMatch(/buyUrl: shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{WEEKLY_RESET_SLUG\}` : null/);
    expect(read('src/data/take-back-control.ts')).toMatch(/buyUrl: shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{TAKE_BACK_CONTROL_SLUG\}` : null/);
    expect(read('src/data/essential-routines.ts')).toMatch(/buyUrl: shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{ESSENTIAL_ROUTINES_SLUG\}` : null/);
    // The mug also waits for its own switch (real stock and fulfillment confirmed).
    expect(read('src/data/mug.ts')).toMatch(/buyUrl: MUG_ON_SALE && shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{MUG_SLUG\}` : null/);
    // Calendars: only options with a websiteProduct, and only in shop-enabled builds.
    expect(read('src/lib/reorder.ts')).toMatch(/const checkoutUrl = o\.websiteProduct && shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{o\.websiteProduct\}` : null;/);
    expect(read('src/data/real-life-reset.ts')).toMatch(/buyUrl: shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{REAL_LIFE_RESET_SLUG\}` : null/);
    // Family Definition framed wall art (Dec 2026): the same guard, per size.
    expect(read('src/data/family-definition.ts')).toMatch(/framedCheckoutUrl = \(slug: string\) => \(shopEnabled\(\) && shopConfigured\(\) \? `\$\{routes\.checkout\}\?product=\$\{slug\}` : null\)/);
    const src = Object.keys(files).filter((f) => f.startsWith('../src/'));
    expect(src.length).toBeGreaterThan(30);
    const offenders = src
      .filter((f) => !f.startsWith('../src/components/shop/') && !f.startsWith('../src/pages/checkout/') && !allowed.has(f))
      // The order confirmation page (routes.checkoutComplete, /checkout/complete) isn't a checkout link.
      .filter((f) => /routes\.checkout(?!Complete)|['"`]\/checkout(?!\/complete)/.test(files[f]));
    expect(offenders).toEqual([]);
    expect(routes.buy).toBe('/calendar#buy');
  });

  it('ships switched off: build flag off, database switch off, test keys only', () => {
    const env = read('.env.example');
    expect(env).toMatch(/^PUBLIC_SHOP_ENABLED=false$/m);
    expect(env).toMatch(/^PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_/m);
    expect(env).not.toMatch(/sk_(live|test)_/);
    const sql = read('supabase/migrations/20261010000000_shop.sql');
    expect(sql).toMatch(/checkout_mode text not null default 'off'/);
    expect(sql).toMatch(/tax_mode text not null default 'off'/);
    // The only seeded shipping rate is a test-only placeholder.
    expect(sql).toMatch(/insert into public\.shop_shipping_rates \(label, amount_cents, test_only, sort\) values \('[^']*placeholder\)', 600, true, 1\);/);
    expect(sql.match(/^insert into public\.shop_shipping_rates/gm)).toHaveLength(1);
  });

  it('seeds the catalog as specified', () => {
    const sql = read('supabase/migrations/20261010000000_shop.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(/'calendar-26-week',\s*'26-Week Family Wall Calendar',\s*'January–June 2027',[\s\S]*?3400, 26,[\s\S]*?true, 25, 5, 1\)/);
    expect(seed).toMatch(/'calendar-52-week',\s*'52-Week Family Wall Calendar',\s*null,[\s\S]*?5400, 52,[\s\S]*?false, 0, 5, 2\)/);
    // Only the January–June edition is listed; July–December isn't assumed to exist.
    expect(seed).not.toMatch(/July–December 2027'/);
    expect((seed.match(/^\s*\('calendar-/gm) ?? []).length).toBe(2);
  });

  it('the Weekly Reset download is seeded at the price its landing page shows, with its files', () => {
    const sql = read('supabase/migrations/20261012000000_shop_digital.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${WEEKLY_RESET_SLUG}',\\s*'${weeklyReset.name}',[\\s\\S]*?\\n\\s*${weeklyReset.price * 100},`));
    expect(seed).toMatch(/true, 0, 1, false, 1, 'digital'/);
    for (const f of ['weekly-command-center.pdf', 'weekly-command-center-editable.pdf', '30-minute-daily-tidy-system.pdf', 'weekly-reset-coaching-audio.mp3']) expect(seed).toContain(`"path":"weekly-reset/${f}"`);
  });

  it('the Take Back Control download is seeded at the price its page shows, with its files', () => {
    const sql = read('supabase/migrations/20261013000000_shop_take_back_control.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${TAKE_BACK_CONTROL_SLUG}',\\s*'${takeBackControl.name}',[\\s\\S]*?\\n\\s*${takeBackControl.price * 100},`));
    expect(seed).toMatch(/true, 0, 1, false, 1, 'digital'/);
    expect(seed.match(/"path":"take-back-control\/[a-z0-9-]+\.(mp3|m4a|pdf)"/g)).toHaveLength(11);
  });

  it('the Essential Routines download is seeded at the price its page shows, reusing the routine PDFs', () => {
    const sql = read('supabase/migrations/20261014000000_shop_essential_routines.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${ESSENTIAL_ROUTINES_SLUG}',\\s*'${essentialRoutines.name}',[\\s\\S]*?\\n\\s*${essentialRoutines.price * 100},`));
    expect(seed).toMatch(/true, 0, 1, false, 1, 'digital'/);
    const paths = seed.match(/"path":"[a-z0-9\/-]+\.(m4a|pdf)"/g) ?? [];
    expect(paths).toHaveLength(5);
    // The cheat sheet is a page on the site, linked from the download page, not a file.
    expect(seed).not.toContain('why-routines-work.pdf');
    // The routines are the same files Take Back Control delivers.
    const tbc = read('supabase/migrations/20261013000000_shop_take_back_control.sql');
    for (const r of ['morning-routine', 'after-school-routine', 'bedtime-routine', 'weekend-prep-routine']) {
      expect(seed).toContain(`"path":"take-back-control/${r}.pdf"`);
      expect(tbc).toContain(`"path":"take-back-control/${r}.pdf"`);
    }
  });

  it('the mug is seeded at the price its page shows, as a physical item without the companion', () => {
    const sql = read('supabase/migrations/20261015000000_shop_mug.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${MUG_SLUG}',\\s*'${mug.name}',[\\s\\S]*?\\n\\s*${mug.price * 100},`));
    expect(seed).toMatch(/true, 0, 5, false, 1, 'physical', 'txcd_99999999'/);
  });

  it('the Real Life Reset Kit download is seeded at the price its page shows, with its files', () => {
    const sql = read('supabase/migrations/20261016000000_shop_real_life_reset.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${REAL_LIFE_RESET_SLUG}',\\s*'${realLifeReset.name}',[\\s\\S]*?\\n\\s*${realLifeReset.price * 100},`));
    expect(seed).toMatch(/true, 0, 1, false, 1, 'digital'/);
    for (const f of ['plan-b-quick-pivot-framework.pdf', '15-minute-reset-checklist.pdf', 'its-ok-to-pivot-coaching.mp3']) expect(seed).toContain(`"path":"real-life-reset/${f}"`);
    expect(seed.match(/"path":"/g)).toHaveLength(3);
  });

  it('the Family Sanity Saver Starter Kit is seeded switched off (2025–2026 calendar) at the price its page shows, with its six files', () => {
    const sql = read('supabase/migrations/20261017000000_shop_family_sanity_saver.sql');
    const seed = sql.slice(sql.indexOf('insert into public.shop_products'));
    expect(seed).toMatch(new RegExp(`\\('${FAMILY_SANITY_SAVER_SLUG}',\\s*'${familyCommandCenter.name}',[\\s\\S]*?\\n\\s*${familyCommandCenter.price * 100},`));
    expect(seed).toMatch(/false, 0, 1, false, 1, 'digital'/);
    expect(seed.match(/"path":"family-sanity-saver\/[a-z0-9-]+\.(pdf|mp3)"/g)).toHaveLength(6);
    // Not sold until the new edition is in: no checkout link from its page.
    expect(familyCommandCenter.buyUrl).toBeNull();
  });

  it('every seeded product has its email picture (public/email/<slug>.jpg)', () => {
    const slugs = Object.entries(files)
      .filter(([f]) => f.startsWith('../supabase/migrations/'))
      // Only shop_products inserts: variant keys (shop_product_variants, `cross join (values ...)`) are not products.
      .flatMap(([, sql]) => [...sql.matchAll(/insert into (?:public\.)?shop_products\s*\([^)]*\)\s*values([\s\S]*?);/gi)].map((m) => m[1]))
      .flatMap((rows) => [...rows.matchAll(/^\s*\(?\s*'([a-z0-9-]+)',\s*'/gm)].map((m) => m[1]))
      .filter((s) => !s.startsWith('placeholder'));
    expect(slugs).toEqual(expect.arrayContaining(['calendar-26-week', 'weekly-reset-system', 'take-back-control', 'essential-routines', MUG_SLUG, REAL_LIFE_RESET_SLUG, FAMILY_SANITY_SAVER_SLUG]));
    // OPEN (owner): this seeded product has no email picture yet, so its order email would show a broken image.
    // Needs the real product photo at public/email/<slug>.jpg (never a generated one). When it's added, the last
    // line fails and this list is emptied: the gap can't stay recorded after it's closed.
    // family-values-poster uses the owner's lifestyle mockup with the default design (owner decision 2026-11-30).
    // family-house-rules uses the owner's approved slim 12x36 room scene with the default design
    // (scripts/render-house-rules-room-defaults.cjs).
    const missing = ['family-schedule-calendar-2027'];
    for (const slug of slugs.filter((s) => !missing.includes(s))) expect(emailAssets, slug).toContain(`../public/email/${slug}.jpg`);
    for (const slug of missing) expect(emailAssets, `${slug} now has its picture: remove it from the list above`).not.toContain(`../public/email/${slug}.jpg`);
  });

  it('admin and checkout pages are noindex and stay out of the sitemap', () => {
    for (const page of ['src/pages/checkout/index.astro', 'src/pages/checkout/complete.astro', 'src/pages/download.astro']) {
      expect(read(page), page).toContain('indexable={false}');
    }
    // Admin pages use AdminLayout: always noindex, no tracking scripts (check-site enforces it on the build too).
    expect(read('src/pages/admin/orders.astro')).toContain('<AdminLayout');
    expect(read('src/layouts/AdminLayout.astro')).toMatch(/robots="noindex" tracking=\{false\}/);
    expect(read('src/pages/sitemap.xml.ts')).not.toMatch(/checkout|admin|download/);
    // The download page never leaks its token to other sites.
    expect(read('src/pages/download.astro')).toContain('name="referrer" content="no-referrer"');
  });
});

describe('paste-ready dashboard function files', () => {
  const committed = import.meta.glob<string>('../supabase/dashboard/*.ts', { query: '?raw', import: 'default', eager: true });

  it('exist for every dashboard function and are up to date with the sources (run `npm run build:functions`)', async () => {
    for (const fn of DASHBOARD_FUNCTIONS as { name: string }[]) {
      const file = committed[`../supabase/dashboard/${fn.name}.ts`];
      expect(file, `${fn.name}.ts missing`).toBeDefined();
      expect(file === (await bundle(fn)), `${fn.name}.ts is out of date`).toBe(true);
    }
    expect(Object.keys(committed)).toHaveLength(DASHBOARD_FUNCTIONS.length);
  });

  it('are self-contained: no imports to resolve, no secrets baked in', () => {
    for (const [path, code] of Object.entries(committed)) {
      // The PDF functions (house rules, poster admin) keep their npm: packages (pdf-lib, fontkit) as
      // imports: Deno resolves those itself. Nothing relative is left to resolve.
      const houseRules = path.includes('shop-house-rules-') || path.includes('shop-poster-admin') || path.includes('shop-wall-art-admin');
      const imports = code.split('\n').filter((l) => /^\s*import\s|^\s*export\s.*\sfrom\s|\bimport\(/.test(l));
      expect(imports.filter((l) => !(houseRules && /^import [^;]+ from "npm:[a-z@/.\-0-9]+";$/.test(l))), path).toEqual([]);
      expect(code, path).not.toMatch(/sk_(live|test)_[A-Za-z0-9]|whsec_[A-Za-z0-9]|re_[A-Za-z0-9]{8}/);
      expect(code, path).toMatch(/Deno\.serve\(/);
      expect(code, path).toContain(path.includes('shop-house-rules-admin') || path.includes('shop-poster-admin') || path.includes('shop-wall-art-admin') ? 'Deno.env.get("GELATO_API_KEY")' : 'Deno.env.get(key)');
    }
  });
});
