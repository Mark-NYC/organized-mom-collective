# Gelato API integration, phase 1

This is a SAFE pilot, not automatic fulfillment. The new Supabase Edge Function `shop-gelato-draft` creates **draft** orders only, and only when an existing shop administrator calls it with a paid physical shop order UUID. The existing Stripe webhook, checkout, and manual fulfillment remain unchanged. No Gelato order is automatically sent to production.

## Deployment checklist (private print files)

1. Keep `GELATO_API_KEY` in Supabase Edge Function Secrets.
2. Apply migrations in order: `20261101000000_shop_gelato.sql`, then `20261102000000_shop_gelato_private_storage.sql`. The second migration creates a **disabled** mapping for `family-schedule-calendar-2027`.
3. In Supabase Storage, confirm bucket `gelato-print-files` is PRIVATE and contains the original `2027-family-wall-calendar.pdf` object.
4. Deploy the **updated**, standalone `shop-gelato-draft` function from GitHub's `supabase/functions/shop-gelato-draft/index.ts` using the Dashboard editor. Previous live version still reads a public URL and MUST be replaced.
5. Keep gateway Verify JWT off on that function, because it independently validates the Supabase admin user and `shop_is_admin_user`.
6. Confirm `shop_gelato_products` has `enabled=false`, `storage_object_path='2027-family-wall-calendar.pdf'`, `page_count=13`, `print_file_url=null`, and the verified UID. The private bucket contains paid design artwork; NEVER expose its signed link in the UI, logs, GitHub, or browser requests.
7. After independently validating exact file dimensions, print areas, Gelato's page-count and PDF compatibility requirements, perform a controlled test. Enabling the mapping does **not** submit an order, but an owner invoking `shop-gelato-draft` for a paid unfulfilled order will create a Gelato **draft**, not a production order.
8. Confirm draft and eventual file ingestion in Gelato before approving production manually. The signing TTL is 7200 seconds (2 hours); whether this is adequate for later Gelato processing must be verified. If Gelato processes files only after converting the draft to production, generate a fresh signed URL at that later point instead of relying on this one.

### Run in Supabase SQL Editor to check mapping (read-only)

```sql
select p.slug, g.product_uid, g.storage_object_path, g.page_count, g.enabled,
       g.print_file_url
from public.shop_products p
join public.shop_gelato_products g on g.product_id=p.id
where p.slug='family-schedule-calendar-2027';
```

### Private file technical details

The function uses the Supabase Storage REST signing endpoint from the Edge Function's service-role environment. It builds a time-limited signed download URL on the server, sends it only in the Gelato create-draft request, and never stores it in database mappings or returns it to the admin client. All file signing happens **before** the duplicate-safe order claim. Errors in signing block submission entirely.

This does not restore secrecy for the old GitHub commit history. The public PDF was removed from `main`, but historical Git objects and third-party caches may retain it. Consider the old copy exposed and arrange history cleanup where feasible.

## Safety behavior

* One claim per order enforced by the `shop_gelato_orders.order_id` primary key and `shop_gelato_claim` SQL function. A repeated POST returns 409.
* Network timeouts and ambiguous Gelato responses become `needs_review`. **Never delete a claim or blindly retry**. Search Gelato by orderReferenceId (our shop UUID) and reconcile manually first.
* An unmapped item blocks the *entire* order; no split fulfillment. Digital orders and unpaid orders are ineligible. The function creates drafts, not active production orders.
* No customer-visible UI, tracking webhook, admin button, or automated production conversion has been added. Those require further work after the first successful sample and finance check.
* Fulfillment status remains controlled through existing admin workflows; the Gelato draft does not mark an order shipped.

## Gelato documentation

* https://dashboard.gelato.com/docs/orders/v4/create/
* https://dashboard.gelato.com/docs/webhooks/


## Read-only calendar product lookup

This repository includes `shop-gelato-product`, a dedicated read-only admin endpoint for the existing Gelato Manual store product. It calls Gelato's documented ecommerce Get Product endpoint server-side, using the `GELATO_API_KEY` Supabase secret.

- Store: `fc4a8fec-06f5-4823-815f-cec8937b4df4`
- Gelato product: `a3755bc5-1a7e-4690-89df-6913d6bb6074`
- The earlier UUID `d57a4f39-4bc3-40df-8e70-7e448487b38a` was identified as a template ID and is **not** the Product UID.
- Current product variant shown in dashboard: Ledger (11x16.5 in), vertical, wire hanger. Do not assume its Product UID from the size.

To activate:

1. Deploy Supabase Edge Function `shop-gelato-product` in the same project where `GELATO_API_KEY` is set.
2. Authenticate as a current shop administrator.
3. POST `{}` to `https://<PROJECT_REF>.supabase.co/functions/v1/shop-gelato-product` with the admin session Bearer token and public Supabase anon-key header.
4. The response includes `variants[].product_uid`. Verify which variant corresponds to the pictured Ledger wall calendar.
5. Only then add the Gelato product UID and a verified print PDF URL to `shop_gelato_products` using the mapping instructions above.
6. Before a paid draft submission, confirm Gelato's supported file type/page count, destination pricing, and that the shop UUID and Gelato item correspond to the same item.

This endpoint does not modify products, create orders or release production. Keep it owner-only. The API key never appears in its response.

Reference: https://dashboard.gelato.com/docs/ecommerce/products/get/


## Deploy through Supabase Dashboard (no terminal)

Both Gelato Edge Functions are now **self-contained** in their respective `index.ts` files. They do not import `../_shared/*`. This avoids the dashboard's "Module not found _shared/db.ts" bundling error.

Open the Supabase project Dashboard → Edge Functions → each named function → Code. Replace the existing code with the **full raw index.ts** content from GitHub and deploy. Use the production branch after PR merge (or the PR branch's raw file if not yet merged).

1. `shop-gelato-product`: read-only admin product lookup, no orders.
2. `shop-gelato-draft`: authenticated manual draft order submission, never auto-triggered.

Both use the existing `GELATO_API_KEY` in Supabase Secrets, plus Supabase's standard `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY` variables. Disable the gateway's legacy JWT verification for these functions: they perform their own Supabase Auth admin check and enforce `shop_is_admin_user` before accessing Gelato.

The SQL migration `20261101000000_shop_gelato.sql` must be applied separately before creating any draft orders. Pasting a function does **not** deploy its migration.

After the read-only lookup is deployed, call it with your existing authenticated admin's Supabase access token and inspect its product JSON for variant Product UIDs. Do not expose credentials in browser UI or GitHub. No production order is sent by this lookup.


## Verified calendar variant (Gelato API readback, 2026-11-01)

- Site product slug: `family-schedule-calendar-2027` (seeded in `20261028000000_shop_scheduler.sql`; seeded with zero stock, $30.99).
- Gelato store ID: `fc4a8fec-06f5-4823-815f-cec8937b4df4`
- Gelato ecommerce product ID: `a3755bc5-1a7e-4690-89df-6913d6bb6074`
- Gelato variant ID: `69683d5c-b524-49db-b41e-ed3035c3ad2f`
- Gelato variant title: Ledger (11x16.5″) - Vertical - Binding with wire hanger
- **Verified Product UID**: `wall_calendar_product_pf_xl11x16-5-inch_pt_100-lb-cover-coated-silk_cl_4-4_bt_wire-with-hook-top_ct_none_prt_none_ver`
- Variant connection status: `connected`. Product status was `created`, not published.

**Not yet verified:** print-ready artwork/PDF URL, page count, physical sample, actual order cost and shipping, `shop_gelato_products` mapping in live Supabase, whether SQL migration applied, a Gelato draft order, and website product stock/availability. Do not set a guessed file URL or turn on sales just because the variant is connected. Preview S3 URLs expire and are not print files.

## Private print-file delivery (security decision, 2026-11-01)

**Never host the paid calendar PDF in public GitHub or the website's /public folder.** The previous public file was removed from main in commit 53a2933, but GitHub commit history/caches may still contain it. Contact GitHub Support or use a carefully reviewed history rewrite to address the historical blob; deleting the current file does not erase history.

Use a **private Supabase Storage bucket** (example: `gelato-print-files`) for the print-ready calendar. Restrict reads/writes to backend service-role only. Store just the bucket/object path in the product mapping, never a permanent public URL.

When an authorized admin submits a draft order, the backend should create a limited-lifetime signed download URL server-side and pass it to Gelato. Confirm the expiry window is long enough for Gelato's file ingestion. Do not log or return the signed URL to frontend clients. Do not submit an order until the function is updated to support signed URLs and tested. Existing `shop-gelato-draft` is NOT compatible with private storage as written because it reads `print_file_url` directly.

Keep mapping disabled and site product stock zero until private bucket upload, signed URL support, sample validation, and end-to-end tests are complete.


## Family Values Poster (personalized): ON SALE since 2026-11-30, drafts approved by hand

Status 2026-11-30, **launched** (owner decision, without physical samples; migration `20261219000000_shop_family_values_poster_launch.sql`):

* The page is `/family-values-poster` (301 from `/family-values-canvas`), listed on `/shop` and in the Pinterest catalog feed. It shows the owner's three hanger mockups (`public/images/shop/family-values/family-values-hanging-poster-{natural-wood,black,white}.webp`), swapped by hanger color.
* All six variants are `enabled`, but each is **sold only while Gelato reports it in stock for the US**. The others stay visible and disabled on the page, and are "out of stock" in the feed.
* The product is active with an **initial cap of 10 orders** (`shop_products.stock`). Each paid order uses one; abandoned checkouts give theirs back. Raise or lower it in Products & stock.
* A trigger (`shop_poster_line_guard`) refuses poster lines without a variant and design, so the generic `/checkout` can't sell the poster.
* Order emails use `public/email/family-values-poster.jpg`: the owner's natural-wood lifestyle mockup with the default design on it.
* **Fulfillment stays manual:** each paid order becomes a Gelato **draft** from `/admin/poster`, converted to production by hand in Gelato. Calendar fulfillment (`shop-gelato-draft`, the calendar's `shop_gelato_products` row) is untouched.
* Not checked on paper: the print-spec gaps listed below were accepted by the owner at launch.

### Variants (verified with the Gelato Product Catalog API, 2026-11-30)

Classic Matte Paper Poster with Hanger, portrait, 170 gsm / 65 lb uncoated, 4-0, wooden hanger (rails 21 mm wide). Prices include US shipping.

| Variant | Product UID | Retail | Gelato cost (US) |
| --- | --- | --- | --- |
| 12×16 natural wood | `wall_hanging_poster_310-mm_natural-wood_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | $44.99 | 18.78 |
| 12×16 black | `wall_hanging_poster_310-mm_black_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | $44.99 | 17.84 |
| 12×16 white | `wall_hanging_poster_310-mm_white_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | $44.99 | 17.84 |
| 18×24 natural wood | `wall_hanging_poster_450-mm_natural-wood_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | $54.99 | 23.24 |
| 18×24 black | `wall_hanging_poster_450-mm_black_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | $54.99 | 22.04 |
| 18×24 white | `wall_hanging_poster_450-mm_white_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | $54.99 | 22.04 |

* Cheapest quoted US shipping was $6.97 plus a $0.40 surcharge.
* **Use these metric-paper UIDs.** The true-inch twins (`..._12x16-inch-300x400-mm_...`, `..._18x24-inch-450x600-mm_...`) list the US as not supported. The sheets are 30 × 40 cm and 45 × 60 cm (3:4), sold as 12 × 16 and 18 × 24 in; product copy names both.
* The owner chose 18×24 over 16×20 (same 3:4 ratio as 12×16) and set its price to $54.99 (2026-11-30).
* "Classic Matte" is the name Gelato-powered stores use for this 170 gsm uncoated paper; the API doesn't return it. Confirm it in the Gelato dashboard.

### Availability (automatic)

* `shop-poster-admin` `refresh-availability` checks all six variants with Gelato:
  * one call to the stock-region endpoint, reading the **US-CA** region;
  * one product call per variant, for US support.
* It records the results on `shop_product_variants` (`gelato_stock_status`, `gelato_us_supported`, `availability_checked_at`, `availability_error`).
* pg_cron job `omc-poster-availability` runs it every 3 hours (`17 */3 * * *`). It authenticates with a 15-minute lookup token minted by `shop_poster_availability_dispatch()`; that token allows nothing but the refresh.
* **Available** = US-CA `in-stock` AND the product supports the US AND the check is under 6 hours old (`shop_variant_available`).
  * A shipping quote never counts. On 2026-11-30 Gelato quoted shipping for 18×24 natural wood while reporting it out of stock.
  * If Gelato can't be reached, the result is `unknown`, which counts as unavailable.
* Public view: `shop_poster_variants()` (anon) returns size, color, price, available and purchasable. It exposes no UIDs or stock caps.
* The page shows unavailable choices but disables them, labeled "Out of stock":
  * a size is disabled only when no color is in stock for it;
  * colors are disabled per size;
  * the page starts on an in-stock pair.
* First automatic run, 2026-11-30 17:52 UTC: in stock = **12×16 white, 18×24 black**. Out of stock: 12×16 natural wood and black, 18×24 natural wood and white.

### Checkout (live since 2026-11-30)

`shop-poster-checkout` (public, Verify JWT off):

1. Validates the design server-side.
2. Asks Gelato again about **that exact variant**. Out of stock or unknown → 409 `sold_out`, recorded, nothing reserved.
3. Calls `shop_create_poster_order`. It applies the same launch gate, tax rule and rate limit as the calendar checkout, then requires:
   * the product to be active;
   * the variant to be enabled;
   * the variant to be marked available;
   * one unit of the owner's cap. For the poster, `shop_products.stock` is a cap on open orders: print on demand has no shelf stock.
4. Writes one order line carrying `variant_id` and `personalization`.
5. Opens Stripe Checkout with the shop's own session builder: the variant price plus a **$0 "US shipping (included)"** rate.

Payment, expiry, refunds and the confirmation email use the existing shop functions unchanged. Before going live, the order email still needs a real product photo at `public/email/family-values-poster.jpg` (open item in `tests/shop.test.ts`).

### Print file (Gelato's official specs, checked 2026-11-30)

Gelato's help center, read through search extracts because direct page reads were blocked from the build environment:

* [PDF requirements](https://support.gelato.com/en/articles/8996349-what-are-the-design-requirements-for-pdf-uploads): 4 mm bleed on all sides (300 × 400 mm → 308 × 408 mm file); safe area at least 4 mm inside the trim; fonts embedded or outlined; PDF/X-4 with a GRACoL 2006 output intent recommended; sRGB recommended for posters.
* [Optimizing posters](https://support.gelato.com/en/articles/9587689-optimizing-print-results-for-posters): pre-converted CMYK for the most accurate color.
* [Missing bleed](https://support.gelato.com/en/articles/8996583-document-page-dimensions-matched-the-product-size-but-did-not-include-bleeds): files without bleed get a warning.
* [Frames & hangers](https://support.gelato.com/en/articles/8996216-what-sizes-of-frames-hangers-do-you-offer): hanger rails are 21 mm wide and 2 × 9 mm thick. How much paper they cover is not stated.
* [Draft orders](https://dashboard.gelato.com/docs/orders/v3/patch/): drafts don't go into production until converted in the dashboard or by PATCH.

What the generator produces (`supabase/functions/_shared/family-values/`):

* One-page vector PDF, trim + **4 mm** bleed (308 × 408 / 458 × 608 mm), with TrimBox and BleedBox.
* The approved 480 × 640 (3:4) preview layout, filling the trim exactly.
* Text as outlines in **black ink only** (K 72%, rule K 62%), deterministic bytes, SHA-256 recorded.
* Text stays at least 15.6 mm (12×16) / 23.4 mm (18×24) from the top and bottom. Gelato asks for 4 mm; the extra margin is for the rails, whose coverage is estimated at about 10 mm from the API dimensions.

Known gaps:

* The PDF is **not PDF/X-4** and carries no GRACoL output intent: pdf-lib can't produce one, and the ICC profile isn't available here. Gelato accepts plain PDFs.
* The K ink values are a judgment for gray on uncoated paper.

The draft's file preview in Gelato and the physical sample are the check for these.

### Owner sample workflow (`/admin/poster`, signed-in admins only)

1. Check availability (the **Check Gelato now** button refreshes it).
2. Fill in a design, or keep the defaults. **Download proof PDF** renders it with the same code paid orders use and stores it privately. The link works for 10 minutes.
3. Tick the print-spec acknowledgement and enter the US address to ship to.
4. **Create sample draft in Gelato**:
   * re-checks that variant;
   * renders and stores the PDF (`shop_personalized_artwork`, purpose `sample`);
   * signs a 7-day link for Gelato only;
   * creates `orderType: "draft"`, reference `omc-sample-<id>`;
   * records it in `shop_poster_samples`.
   Out-of-stock variants are refused.
5. In Gelato: Orders → Drafts. Check the file preview and the price. **Convert the draft to an order there to buy the sample.** Nothing in this code converts drafts.

Paid customer orders appear on the same page. **Create Gelato draft** renders that order's file from the stored personalization, links it to the order line, claims the order (`shop_gelato_claim`, so it happens once) and creates a draft to the customer's address. It refuses calendar or mixed orders. Customer artwork links are never shown, only sent to Gelato.

**Deployment note:** the print renderer loads fonts from `https://www.organizedmomcollective.com/fonts/family-values/` (override with the `FAMILY_VALUES_FONT_BASE_URL` secret). Fonts are checksum-pinned. Until this branch is live on the site, availability works but proofs and drafts fail with `font_fetch_...`.

### Customer emails and returns (2026-11-30)

Poster-only orders get their own confirmation wording: printed to order, then shipped (never "packed by hand"), plus the final-sale line. Calendar, mug, mixed and digital emails are unchanged (`_shared/email.ts`, test in `tests/shop.test.ts`). Return terms: `/returns#personalized`, `src/data/support.ts` → `PERSONALIZED_POLICY`.

**Deployed webhook differs from this repo.** The live `stripe-webhook` (v47 before this change) was an older build than `supabase/dashboard/stripe-webhook.ts`: no Help & Support footer line, no starter-kit or mailer send options. To avoid changing calendar emails, v48 was deployed as that live source plus only the poster changes, with calendar, mug, mixed and digital emails checked byte-identical before deploy. The same drift applies to `shop-admin` (v48), whose manual "resend confirmation" still uses the old calendar wording for posters. Deploying the repo bundles later will also ship the newer calendar footer; review that change on purpose.

### Database

* `20261217000000_shop_family_values_poster.sql`: product, six disabled variants, `shop_personalized_artwork`.
* `20261218000000_shop_family_values_poster_checkout.sql`: $54.99 for 18×24, availability columns and functions, `shop_poster_variants()`, `shop_create_poster_order()`, order-line columns (`variant_id`, `personalization`, `artwork_id`), `shop_poster_samples`, the cron job.

Both were applied to the live project on 2026-11-30. Deployed functions: `shop-gelato-catalog`, `shop-poster-admin`, `shop-poster-checkout`. The calendar's functions and mappings are unchanged.

### Running it

1. Watch `/admin/poster` for paid poster orders. For each one, click **Create Gelato draft**, then open the draft in Gelato, check the file preview and convert it to an order.
2. Raise the order cap in Products & stock when you're ready for more than 10.
3. Physical samples remain the best check of the open print-spec gaps above. Order them from `/admin/poster` whenever you like.
