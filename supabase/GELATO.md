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

**Resolved 2026-12-03:** `stripe-webhook` v52 and `shop-admin` v51 are built from the repo (`main@6c70c19`), so the drift below no longer applies; calendar emails now carry the repo's Help & Support footer. *History:* **Deployed webhook differed from this repo.** The live `stripe-webhook` (v47 before this change) was an older build than `supabase/dashboard/stripe-webhook.ts`: no Help & Support footer line, no starter-kit or mailer send options. To avoid changing calendar emails, v48 was deployed as that live source plus only the poster changes, with calendar, mug, mixed and digital emails checked byte-identical before deploy. The same drift applies to `shop-admin` (v48), whose manual "resend confirmation" still uses the old calendar wording for posters. Deploying the repo bundles later will also ship the newer calendar footer; review that change on purpose.

### Database

* `20261217000000_shop_family_values_poster.sql`: product, six disabled variants, `shop_personalized_artwork`.
* `20261218000000_shop_family_values_poster_checkout.sql`: $54.99 for 18×24, availability columns and functions, `shop_poster_variants()`, `shop_create_poster_order()`, order-line columns (`variant_id`, `personalization`, `artwork_id`), `shop_poster_samples`, the cron job.

Both were applied to the live project on 2026-11-30. Deployed functions: `shop-gelato-catalog`, `shop-poster-admin`, `shop-poster-checkout`. The calendar's functions and mappings are unchanged.

### Running it

1. Watch `/admin/poster` for paid poster orders. For each one, click **Create Gelato draft**, then open the draft in Gelato, check the file preview and convert it to an order.
2. Raise the order cap in Products & stock when you're ready for more than 10.
3. Physical samples remain the best check of the open print-spec gaps above. Order them from `/admin/poster` whenever you like.


## Family House Rules (personalized tall canvas): BUILT, NOT ON SALE

Status 2026-12-01: everything is built and tested. **Nothing is switched on.**

* Product `family-house-rules`: inactive, with an order cap of 0.
* All eight variants: disabled.
* `HOUSE_RULES_LAUNCHED = false`: the page is noindex, out of the sitemap and the shop grid, and has no order button.
* Fulfillment: Gelato **drafts** only, from `/admin/house-rules`.

Page `/family-house-rules`, checkout `/checkout/house-rules`, owner tools `/admin/house-rules`. Code:

* `supabase/functions/_shared/house-rules/`: design engine, PDF, checkout and admin handlers.
* Edge Functions `shop-house-rules-checkout` (public) and `shop-house-rules-admin` (owner or lookup token). Both have Verify JWT off and authenticate the caller themselves.
* Migration `20261220000000_shop_family_house_rules.sql`.

The pipeline is the Family Values Poster's, reused as is:

* the same private bucket, signed links, `shop_personalized_artwork`, `shop_poster_samples`, and `shop_gelato_claim` / `shop_gelato_record`, so each paid order gets exactly one Gelato order, ever;
* the same Stripe session builder, webhook, emails and refunds;
* the same lookup tokens and availability columns.

### Verified Gelato products (Product Catalog + Order Quote APIs, 2026-12-01)

Read through the deployed read-only `shop-gelato-catalog` function, via `pg_net` with a lookup token. Catalogs searched: `canvas`, `framed-canvas`, `wood-prints`, `framed-posters`. Portrait formats only.

* **Every candidate reports US-CA stock status `non-stockable`.** They are made to order from raw stock, so there is nothing to run out of. For variants with `made_to_order = true`, `shop_variant_available` therefore accepts `non-stockable`. The poster's variants keep requiring `in-stock`.
* **US support verified per UID.** The product record lists the US as supported, and a US quote returned `fulfillmentCountry: "US"`.

| Variant | Product UID | US | Gelato product (US$) | Cheapest US ground shipping (quote) | Weight |
| --- | --- | --- | --- | --- | --- |
| Slim canvas 8 × 24 in | `canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver` | yes | 24.39 | 15.08 UPS Ground Residential, 9–11 d (11.89 commercial) | 482 g |
| Slim canvas 12 × 36 in | `canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver` | yes | 42.19 | 18.29 UPS Ground Commercial, 9–10 d* | 771 g |
| Thick canvas 8 × 24 in | `canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver` | yes | 32.69 | 15.08 UPS Ground Residential, 9–11 d | 1527 g |
| Thick canvas 12 × 36 in | `canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver` | yes | 52.49 | 18.29 UPS Ground Commercial, 9–10 d* | 2505 g |
| Wood 10 mm 20 × 60 cm | `wood_200x600-mm-8x24-inch_lined-plywood_10-mm_hor-grain_4-0_ver` | yes | 39.67 | 29.46 UPS Ground Residential, 7–9 d | 720 g |
| Wood 10 mm 30 × 90 cm | `wood_300x900-mm-12x36-inch_lined-plywood_10-mm_hor-grain_4-0_ver` | yes | 55.38 | 35.21 UPS Ground Residential, 7–9 d | 1620 g |
| Wood 20 mm 20 × 60 cm | `wood_200x600-mm-8x24-inch_lined-plywood_20-mm_hor-grain_4-0_ver` | yes | 59.51 | 33.86 UPS Ground Residential, 7–9 d | 1440 g |
| Wood 20 mm 30 × 90 cm | `wood_300x900-mm-12x36-inch_lined-plywood_20-mm_hor-grain_4-0_ver` | yes | 83.07 | 40.54 UPS Ground Residential, 7–9 d | 3240 g |

\* The quote used the shared function's fixed test address in Springfield, IL. For the 12 × 36 canvas, Gelato returned only a commercial ground rate. Expect residential delivery to cost a few dollars more, and check the first draft's shipping charge.

Found **not** US-fulfillable or not 1:3. These are deliberately not offered:

* **Framed canvas, every 1:3 UID** (8 × 24, 12 × 36 and their metric twins; black, dark wood or natural frames; 32 or 42 mm deep). All 24 UIDs list the US as not supported. So **no frame is offered or drawn**.
* **Framed posters:** no 1:3 size exists. The tallest are 8 × 20 in (2:5) and 10 × 24 in (5:12).
* **Canvas 12 × 40 in / 30 × 100 cm:** the US is not supported.
* **Wood in inch formats** (`wood_8x24-inch-200x600-mm_…`, `wood_12x36-inch-300x900-mm_…`): the US is not supported. The metric wood UIDs are used instead (20 × 60 cm and 30 × 90 cm, still exactly 1:3).
* The `canvas_product_cf_…_cfrm_wood-fsc-2-cm/4-cm` family duplicates the slim and thick canvas. Its 300 × 900 mm 4 cm UID is not US-supported. Not used.

Canvas thickness: Gelato's help center says slim = 2 cm (0.8 in) and thick = 4 cm (1.6 in). The API's dimension fields read 32 and 38 mm (likely the packed depth). Hanging: "Each canvas comes with a mounting kit." Wood: 10 mm ships with a metal hook and double-sided tape; 20 mm has a groove or milled slots and mounting hangers, with screws or nails not included.

### Prices and margins (owner decision 2026-12-01: canvas only, prices below, wood disabled)

Retail includes US shipping. Payment fee: Stripe 2.9% + $0.30. Sales tax is collected on top and passed through. Etsy fees: 6.5% transaction + 3% + $0.25 processing + $0.20 listing, with no offsite ads.

| Variant | Landed cost | Site price | Site gross margin | Etsy price | Etsy margin |
| --- | --- | --- | --- | --- | --- |
| Slim canvas 8 × 24 | 39.47 | **$69** | 27.23 (39.5%) | $79 | 31.58 (40.0%) |
| Slim canvas 12 × 36 | 60.48 | **$109** | 45.06 (41.3%) | $124 | 51.29 (41.4%) |
| Thick canvas 8 × 24 | 47.77 | **$89** | 38.35 (43.1%) | $99 | 41.37 (41.8%) |
| Thick canvas 12 × 36 | 70.78 | **$139** | 63.89 (46.0%) | $154 | 68.14 (44.2%) |
| Wood 10 mm 8 × 24 | 69.13 | $119 | 46.12 (38.8%) | $134 | 51.69 (38.6%) |
| Wood 10 mm 12 × 36 | 90.59 | $159 | 63.50 (39.9%) | $179 | 70.96 (39.6%) |
| Wood 20 mm 8 × 24 | 93.37 | $149 | 51.01 (34.2%) | $169 | 59.12 (35.0%) |
| Wood 20 mm 12 × 36 | 123.61 | $199 | 69.32 (34.8%) | $224 | 78.66 (35.1%) |

**Decided 2026-12-01:** launch with the four canvas variants at $69 / $109 (slim) and $89 / $139 (thick), US shipping included. Wood stays seeded and disabled for future expansion (hidden on the page until enabled). The product stays inactive until the owner approves designs and samples. Migration `20261220010000_shop_house_rules_canvas_prices.sql` sets the thick prices (applied live 2026-12-01).

### Print file (`renderSignPdf`, checked for every UID in tests/family-house-rules.test.ts)

* **Canvas.** Per Gelato's [canvas upload article](https://support.gelato.com/en/articles/8996347-how-do-i-upload-my-design-for-a-canvas):
  * page = front + (34 mm × 2) + (15 mm × 2) for slim, 40 mm instead of 34 for thick. That gives 301.2 × 707.6 mm (slim 8 × 24), 402.8 × 1012.4 mm (slim 12 × 36), 313.2 × 719.6 mm (thick 8 × 24) and 414.8 × 1024.4 mm (thick 12 × 36);
  * the chosen background color fills the whole page, so the edges wrap in color;
  * no TrimBox: the page is Gelato's wrap template;
  * every letter and line stays at least 12 mm inside the front. The serif border is the closest element, at 14.7–22 mm.
* **Wood.** Gelato's general PDF rule (the wood article gives no figure):
  * page = front + 4 mm bleed on every side (208 × 608 or 308 × 908 mm), with TrimBox and BleedBox set;
  * lettering at least 6 mm inside.
* **Common to both.** One page, vector text as outlines (fontkit shaping, no embedded fonts), sRGB fills, deterministic bytes, SHA-256 recorded.
* **Fit is re-checked when rendering.** A design that doesn't fit, or ink outside the safe area, raises `PrintCheckError`, so no file is produced.

Open spec questions, to settle with the first draft preview and sample:

1. ~~Whether Gelato's API ingests the canvas PDF at the full wrap size.~~ **Settled 2026-12-01 by the four unpaid draft previews** (see "Draft preview results" below): the front is not scaled, and the color reaches every edge.
2. The extra 15 mm per side: Gelato's flat preview hides it, which fits a production margin. The documented formula stays. Confirm on the first physical sample.
3. Not PDF/X-4 and no GRACoL intent (same as the poster).
4. Wood: whether 4 mm bleed is right, and how the grain shows through light backgrounds.

### Customization rules (shared by browser, checkout and print)

* **Content:** three templates (Modern Farmhouse, Timeless Serif, Modern Minimalist); 6 heading presets plus custom (28 characters); optional family name (22); 5–15 rules (44 characters each).
* **Colors:** 7 backgrounds × 7 lettering colors. Pairs under WCAG 4.5:1 contrast are refused.
* **Fonts:** all SIL OFL 1.1, so printed merchandise is allowed. Dancing Script, Cormorant Garamond and Libre Baskerville are the poster's approved files, byte for byte. Montserrat is the worksheet font. Barlow Condensed is new, in `public/fonts/house-rules/` with its license.
* **Character set:** Latin-1 plus typographic quotes and dashes. Every character, and its capital, is verified in every font.
* **Layout:**
  * balanced line breaks, and a break after a hyphen in long names;
  * one line per rule unless wrapping buys over 30% larger type;
  * the space between rules gives way before the type shrinks;
  * a readable floor of 8 design units (≈15 pt on 8 × 24, ≈23 pt on 12 × 36);
  * anything that can't meet it is refused, with a message naming the rule.
* **The browser fits with 4% extra margin,** so the server (`fitDesign` with the print fonts, in `shop-house-rules-checkout`) always accepts what the page allowed.
* **Checkout stores the design plus `design_version`.** The line's personalization and variant are then frozen by a trigger (`personalization_immutable`). Fulfillment refuses an order whose `design_version` differs from the renderer's (`design_version_changed`), so it never prints a reinterpreted design.

### Launch (owner only, in this order)

1. **Deploy.**
   * Merge, so the fonts are live at `https://www.organizedmomcollective.com/fonts/…`. The renderer fetches them and checks their checksums.
   * Apply the migration.
   * Deploy `shop-house-rules-checkout` and `shop-house-rules-admin` with Verify JWT off. `GELATO_API_KEY` is already set.
2. **Test the pipeline.** On `/admin/house-rules`:
   * press **Check Gelato now**;
   * call `self-test` (renders 24 files, round-trips storage);
   * download proofs.
3. **Order samples.** Create sample drafts (at least slim and thick 12 × 36, and one 8 × 24), check each file preview in Gelato, convert them, and inspect the prints: edges, color, type size and hanging.
4. **Mockups.** Upload them (docs/shop/HOUSE_RULES_MOCKUPS.md), then set `ready: true` per slot and add `public/email/family-house-rules.jpg`.
5. **Switch it on.**
   * Confirm the prices.
   * In SQL, enable the canvas variants: `update shop_product_variants set enabled = true where variant_key like 'canvas-%' and product_id = (select id from shop_products where slug = 'family-house-rules');`.
   * Set `active = true` and an order cap (`stock`) on the product.
   * Set `HOUSE_RULES_LAUNCHED = true`.
6. **Pinterest and Etsy.** The Pinterest feed then exports the enabled variants automatically. Publish the Etsy listing from docs/shop/HOUSE_RULES_ETSY.md when ready.


### Status update 2026-12-01 (second pass)

* **Applied live:** `20261220010000_shop_house_rules_canvas_prices.sql` (thick $89 / $139) and `20261220020000_shop_house_rules_manual_orders.sql` (manual Etsy entry: `shop_poster_samples.channel` and `external_reference`, unique per Etsy order). Product inactive, all variants disabled. Verified with SQL after each step.
* **Deployed:** `shop-house-rules-admin` (Verify JWT off), from `supabase/dashboard/shop-house-rules-admin.ts`, byte-for-byte (SHA-256 checked against the deployed source).
  * This fixes the scheduled availability job (`omc-house-rules-availability`), which had been calling a missing function.
  * Availability, `quote-shipping` and `overview` work now.
  * `render-proof`, `sample-draft`, `order-draft` and `self-test` also need the fonts at `https://www.organizedmomcollective.com/fonts/house-rules/`, which exist only after this branch is merged.
* **Not deployed yet: `shop-house-rules-checkout`.** It lays out every design with the print fonts, so it can't work until they're live on the production site. Deploy it after merge (paste `supabase/dashboard/shop-house-rules-checkout.ts`, Verify JWT off). Until then nothing can call it: the page has no order button while `HOUSE_RULES_LAUNCHED` is false.
* **CORS bug found in the live poster admin.** The Supabase logs show every browser preflight (`OPTIONS`) to `shop-poster-admin` answered **405**. So the owner buttons on `/admin/poster` (Check Gelato now, proofs, sample and order drafts) fail in the browser. Only the server-side scheduled job reaches the function.
  * Both admin handlers now answer preflights for the website's origins (`SHOP_SITE_URL`, its www twin and `SHOP_ALLOWED_ORIGINS`) and refuse others. Tests cover it.
  * The house-rules admin is deployed with the fix. **Redeploying `shop-poster-admin` with the fix is the owner's call.** It's a live function, so it was left untouched. Its source is in `supabase/functions/shop-poster-admin/index.ts`. Unlike the shop functions, it has no paste-ready bundle, so deploy it with the Supabase CLI or the MCP.

### Canvas wrap: verification before approving samples

What's verified, from Gelato's [canvas upload article](https://support.gelato.com/en/articles/8996347-how-do-i-upload-my-design-for-a-canvas), read 2026-12-01:

* The formula: file = front + (34 mm × 2) + (15 mm × 2) for slim (2 cm), 40 mm instead of 34 for thick (4 cm).
* Artwork should "cover the entire template area, including the edges" for a wrapped canvas.
* A size mismatch is treated as an error the uploader must fix by resizing ([product fit check](https://support.gelato.com/en/articles/8996341-product-fit-check)).

Our files follow the formula exactly. Tests assert these page sizes for every UID:

| UID | Front (mm) | Our page (mm) |
| --- | --- | --- |
| slim 8 × 24 | 203.2 × 609.6 | 301.2 × 707.6 |
| slim 12 × 36 | 304.8 × 914.4 | 402.8 × 1012.4 |
| thick 8 × 24 | 203.2 × 609.6 | 313.2 × 719.6 |
| thick 12 × 36 | 304.8 × 914.4 | 414.8 × 1024.4 |

**Not verifiable from public sources:**

* the per-size templates (only downloadable inside the Gelato dashboard);
* what the 34 / 40 mm and the extra 15 mm represent;
* how the **API** treats a PDF of another size (Gelato's API docs refuse automated reads).

Two checks settle it, both free and neither creating a paid order:

1. **Templates (2 minutes, owner).** In the Gelato dashboard, go to Product Catalog → Canvas, then Slim, portrait, 8 × 24 in. Click the arrow next to "Add to store" and choose **Download template**. Repeat for slim 12 × 36 and thick 8 × 24 / 12 × 36, and save the files to `design/house-rules/gelato-templates/`. Each template's page size must equal "Our page" above. If one differs, the per-side numbers change in one place (`MATERIALS[*].wrapMm` in `supabase/functions/_shared/house-rules/design.ts`), and the tests and sample PDFs regenerate from it.
2. **Draft file preview (after merge).** On `/admin/house-rules`, create one sample **draft** per canvas size, and don't convert it. In Gelato → Orders → Drafts, open the file preview and check four things:
   * the front shows the design unscaled;
   * the background color reaches all four wrapped edges;
   * no lettering sits on an edge;
   * nothing is reported as a size mismatch.

   Delete the drafts if you don't want the samples.

### Draft preview results (2026-12-01)

Four unpaid drafts (`orderType: draft`, never converted) were created with the admin `preview-drafts` action. Their placeholder recipient is "OMC Print Preview / DO NOT SHIP".

| Variant | Design | Gelato draft id | Flat preview (px) |
| --- | --- | --- | --- |
| slim 8 × 24 | farmhouse, warm white | `d2d82a8a-225c-4908-9ef1-68e7ab3e4f2b` | 600 × 1500 |
| thick 8 × 24 | serif, ivory / espresso | `8251bac0-4df9-40fa-af26-f6592aacf9ec` | 616 × 1500 |
| slim 12 × 36 | minimal, linen / charcoal | `38a3d7fd-d810-4e79-8ee1-1bade4bab874` | 569 × 1500 |
| thick 12 × 36 | farmhouse, charcoal / cream | `9f0c977a-ee12-410a-ac31-13b533314399` | 580 × 1500 |

Gelato's previews are in `design/house-rules/gelato-draft-previews/`: per-variant `preview_flat` and `preview_default` (3D), plus `all-four-*` side-by-side sheets.

* **Accepted.** Gelato accepted every file (byte sizes match ours) and reported no size mismatch.
* **What the flat preview shows.** Its aspect ratio is front + 34 mm per side (slim) or front + 40 mm (thick). Gelato's formula adds 15 mm more per side, and the flat view leaves that out.
* **Centre crop, not a rescale.** The same designs were rendered locally and their ink boxes measured. Ink height ÷ page height is larger in Gelato's preview by exactly our page height ÷ the preview template's height:

  | Variant | Measured | Expected for a centre crop |
  | --- | --- | --- |
  | slim 8 × 24 | 1.0446 | 707.6 / 677.6 = 1.0443 |
  | thick 8 × 24 | 1.0448 | 719.6 / 689.6 = 1.0435 |
  | slim 12 × 36 | 1.0305 | 1012.4 / 982.4 = 1.0305 |
  | thick 12 × 36 | 1.0306 | 1024.4 / 994.4 = 1.0302 |

  So the design is printed at its true physical size, and only plain background sits in the hidden 15 mm.
* **Wrap.** In the 3D previews, the background color covers the front and the wrapped edges (most visible on charcoal). Thick canvases show the deeper profile. No lettering reaches an edge.
* **Decision.** Keep the documented formula (`wrapMm` 34 + 15 / 40 + 15). Shrinking the file to the preview's template would risk Gelato enlarging the art to fill a margin we can't see. Recheck on the first physical sample: measure the front design's margins and look at the back fold.

### Residential shipping, verified 2026-12-01 (`quote-shipping`, read-only, no orders)

Gelato `orders:quote` was run through the deployed `shop-house-rules-admin` for the four canvas UIDs to six ordinary residential addresses: Scarsdale NY, Marietta GA, Naperville IL, Plano TX, Gilbert AZ and Roseville CA. Every quote was fulfilled in the US. Product prices matched the catalog.

| Size | UPS Ground Residential | Other ground options | Delivery |
| --- | --- | --- | --- |
| 8 × 24 (slim and thick) | **$15.08** NY, GA, IL, TX · **$17.69** AZ, CA | UPS Ground Commercial $11.89 | 7–8 d NY · 9–11 GA/IL · 10–14 TX · 11–16 AZ/CA |
| 12 × 36 (slim and thick) | **$21.91** AZ, CA (the only regions where Gelato offers a residential rate) | NY, GA, IL, TX: only UPS Ground Commercial at **$18.29** | 7–8 d NY · 9–10 GA/IL · 10–11 TX · 11–16 AZ/CA |

For 12 × 36 to the East, Midwest and Texas, Gelato's quote has no residential ground method; the cheapest ground option is "UPS Ground Commercial" at $18.29. The first draft to a home address will show which one Gelato applies. Margins below use the **worst ground case**: $17.69 for 8 × 24 and $21.91 for 12 × 36.

| Variant | Product + worst ground | Site price | Stripe fee | Gross margin |
| --- | --- | --- | --- | --- |
| Slim 8 × 24 | 24.39 + 17.69 = 42.08 | $69 | 2.30 | 24.62 (35.7%) |
| Slim 12 × 36 | 42.19 + 21.91 = 64.10 | $109 | 3.46 | 41.44 (38.0%) |
| Thick 8 × 24 | 32.69 + 17.69 = 50.38 | $89 | 2.88 | 35.74 (40.2%) |
| Thick 12 × 36 | 52.49 + 21.91 = 74.40 | $139 | 4.33 | 60.27 (43.4%) |

The page's shipping answer now says "7 to 16 days, depending on where you live", from these quotes.


## Family Definition framed wall art (fixed design): ON SALE, drafts approved by hand

Status 2026-12-01. Page `/family-definition-print`, listed on `/shop` and in the Pinterest feed. Owner tools: `/admin/wall-art` (Edge Function `shop-wall-art-admin`, Verify JWT off). Etsy pack: `docs/shop/FAMILY_DEFINITION_ETSY.md`. Mapping (the one source of truth): `supabase/functions/_shared/wall-art/products.ts`. Migration: `20261221000000_shop_family_definition_wall_art.sql` (applied live 2026-12-01).

* One shop product per size (`family-definition-wood-<size>`), sold through the **generic** `/checkout?product=<slug>` (shop-checkout unchanged). Free US shipping comes from the shop's existing $0 "Free US Shipping" rate. `includes_companion = false`; the companion is never granted by these products (access is by calendar slug, `src/lib/companion.ts`).
* **Sales cap:** `shop_products.stock` (2 per size at launch; each paid order uses one; abandoned checkouts give theirs back). `max_per_order = 1`.
* **Availability:** `shop-wall-art-admin` `refresh-availability` (pg_cron `omc-wall-art-availability`, `37 */3 * * *`, 15-minute lookup token) checks US-CA stock + US support. A size Gelato can't fulfill is set inactive (`shop_wall_art_status.auto_paused`) and resumed when it's back; a size the owner switched off is never resumed.
* **Fulfillment:** paid order → **Create Gelato draft** on `/admin/wall-art` (`order-draft`): mapping must equal products.ts, the production file must be approved, then `shop_gelato_claim` (once per order, ever), then an unpaid draft with a 7-day signed link. Refunded / canceled / shipped orders are refused. Convert in Gelato by hand. Since 2026-12-03 the generic `shop-gelato-draft` refuses any wall art order (409 `use_wall_art_admin`).

### Verified Gelato products (Product Catalog + Quote APIs, 2026-12-01)

Framed poster, natural wood frame 12 mm wide × 22 mm deep, plexiglass, 200 gsm (80 lb) uncoated paper, 4-0, portrait. All four: `ProductStatus: activated`, US in `supportedCountries`, US-CA `in-stock`, quotes fulfilled in the US.

| Size (trim) | Product UID | Weight | Gelato product | Cheapest ground to 6 US homes | Landed (+$0.40) | Site price | Site net after Stripe 2.9 % + $0.30 + Stripe Tax 0.5 % |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 300 × 400 mm (12 × 16) | `framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_ver` | 524 g | 36.54 | 13.90 USPS Ground Advantage (UPS Residential 15.08) | 50.84 | $79.99 | 26.13 (32.7 %) |
| 400 × 500 mm (16 × 20) | `framed_poster_400x500-mm-16x20-inch_natural-wood_wood_w12xt22-mm_plexiglass_400x500-mm-16x20-inch_200-gsm-80lb-uncoated_4-0_ver` | 870 g | 44.15 | 21.90 (Ground Commercial / Ground Advantage / SurePost by region) | 66.45 | $99.99 | 29.84 (29.8 %) |
| 450 × 600 mm (18 × 24) | `framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver` | 1054 g | 51.77 | 21.90 (Ground Commercial / SurePost) | 74.07 | $119.99 | 41.54 (34.6 %) |
| 600 × 800 mm (24 × 32) | `framed_poster_600x800-mm-24x32-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x800-mm-24x32-inch_200-gsm-80lb-uncoated_4-0_ver` | 2713 g | 75.54 | 29.90 UPS Ground Commercial (only ground option offered) | 105.84 | $159.99 | 48.41 (30.3 %) |

* The owner's earlier quoted costs ($50.84 / $66.45 / $74.07 / $105.84) are exactly product + cheapest shipping + $0.40, confirmed.
* With a 10 % promotion code (checkout allows codes): net 18.40 / 20.18 / 29.95 / 32.96. If Gelato adds US sales tax to our invoice (not verifiable from the API; it depends on whether a resale certificate is on file), an 8.5 % rate lowers net by 4.32 / 5.65 / 6.30 / 9.00. Every size stays profitable in both cases.
* Delivery estimates in the quotes: 6–14 days from order to delivery. 24 × 32 offered only "UPS Ground Commercial" to homes; the next option is $37.87–$50.63. Check the first real draft.
* The inch-first twins (`framed_poster_12x16-inch-300x400-mm_…`, also 11 × 14 in ChatGPT's first page version) list the US as unsupported. Not used.

### Print files

Masters (owner's vector traces, never changed): `gelato-print-files/family-definition/Family-<size>.pdf`. They are true-inch pages (e.g. 864 × 1152 pt = 12 × 16 in) with no bleed, white background, outlined text, no fonts or images. Checked against the original artwork at 300–400 dpi: lettering, phonetic line (with ə), quotes and periods all present.

Production files: `family-definition/production/family-definition-wood-<size>-v1.pdf`, built by `buildProductionPdf` (`_shared/wall-art/print-file.ts`) through the `prepare-print-files` action:

* the master page embedded as a vector form, scaled **uniformly** (0.98425 for all four: 304.8 → 300 mm etc.; aspect ratios are identical, so no crop or stretch) onto Gelato's exact metric trim;
* 4 mm white bleed on every side (page 308 × 408 / 408 × 508 / 458 × 608 / 608 × 808 mm), TrimBox and BleedBox set;
* deterministic bytes; the Deno build and a local Node build produced identical SHA-256s (12 × 16 `22d887e6…`, 16 × 20 `8894885d…`, 18 × 24 `0490b539…`, 24 × 32 `670541d4…`);
* render check: mean difference from the master < 1/255; ink ≥ 71 mm inside the trim on every side (the frame rebate covers a few mm), bleed pure white;
* stored privately (anonymous and public URLs answer 400), round-trip hash match; `shop_wall_art_print_files.approved = true` after these checks. Drafts refuse unapproved files.
* Known gap (same as the poster): not PDF/X-4, no output intent. Gelato accepted the files.

### Draft preview results (2026-12-01)

Four unpaid drafts (`preview-drafts`, placeholder recipient "OMC Print Preview / DO NOT SHIP", never converted): 12 × 16 `808116c3-8eb8-4e89-9286-de994815c4fe`, 16 × 20 `a5c5dca5-9e7a-410f-aba2-60960e4566d6`, 18 × 24 `cbbea2ab-9e5f-4875-8a98-be312fd36855`, 24 × 32 `d6a326da-53e6-4cb1-9264-529f03cd1cf7`.

* Gelato's flat previews have exactly the trim's aspect ratio (0.75 / 0.80 / 0.75 / 0.75), so Gelato read the TrimBox; the bleed isn't shown.
* Ink position in Gelato's flat preview matches our own render of the trim within 0.1 % on every side: no rescale, no crop.
* The 3D previews show the natural wood frame with white paper and the full design, nothing clipped.
* Previews were inspected but not committed: they show the paid artwork at full size, and this repository is public. **Delete the four preview drafts in Gelato** when you no longer need them.

### Etsy

Read-only (scopes `shops_r listings_r transactions_r`). `etsy-listing-register` refuses the digital listing 1045453719 and any listing whose products don't all map to a size. `etsy-import` queues each transaction once (`shop_etsy_wall_art_orders`), sets aside receipts canceled/refunded/shipped on Etsy, `etsy-approve` re-reads the receipt and creates one draft per transaction (`shop_wall_art_drafts.reference` unique `etsy-tx-<id>`).

## Framed wall art system (every design): built 2026-12-03

The architecture, verified size ladder and owner workflow are in `docs/shop/FRAMED_WALL_ART_STANDARD.md`.

**Migration** `20261222000000_shop_wall_art_designs.sql`, applied live 2026-12-03 and additive only:
- Tables: `shop_wall_art_designs`, `shop_wall_art_variants`, `shop_wall_art_masters`.
- RPCs: `shop_wall_art_create_design`, `shop_wall_art_approve_file`, `shop_wall_art_set_sales`, `shop_wall_art_public_designs` (anon; returns no UIDs, files or stock).
- `shop_wall_art_record_availability` is now generic.
- Public bucket `wall-art-images`.

**Verified after the migration:**
- **Family Definition**, recorded as a legacy design, is unchanged: 4 active sizes, stock 2, v1 files approved and enabled.
- **Heaven** is untouched.
- **You Belong Here** (`/you-belong-here-wall-art`, The Belonging Collection, SKU code YBH) was added as a draft:
  - six inactive products, stock 0, standard prices
  - Gelato mappings disabled, with the verified UIDs and no file
  - no artwork, no images, status `draft`

**Deployments:**
- `shop-gelato-draft` v21 (2026-12-03) refuses orders that contain registered wall art (Family Definition, Heaven, every new design). Before this, it would have drafted them from the shared mapping without the approved-file check.
- Functions deploy from `main` through the **Deploy Edge Functions** workflow (supabase/DEPLOYMENT.md). `supabase/dashboard/*.ts` stays as the paste-in fallback.
- Website rebuilds on sales changes: the **Wall art site sync** workflow. Optional instant trigger: the `CLOUDFLARE_DEPLOY_HOOK_URL` or `GITHUB_DISPATCH_TOKEN` secret on `shop-wall-art-admin`.
- **2026-12-03, from `main@6c70c19`:** `shop-wall-art-admin` v3, `stripe-webhook` v52 and `shop-admin` v51 deployed with the pinned-commit method (supabase/DEPLOYMENT.md → Until the token is added), because the workflow has no `SUPABASE_ACCESS_TOKEN` yet. Live checks passed (listed there). `adopt-file` created unapproved managed copies of both Heaven production files: `wall-art/heaven-home/production/heaven-home-wood-{12x18,24x36}-v1.pdf`, 4 mm bleed, byte-identical. The mapping still points at the originals until the owner approves.

### Verified 2026-12-03 (Product Catalog, stock and Quote APIs, read-only)
All six unmounted natural wood UIDs are activated, US-supported and in stock in US-CA.

| Size | Gelato product | Cheapest ground |
|---|---:|---:|
| 12×16 | 36.54 | 13.90 |
| 12×18 | 34.82 | 18.90 |
| 16×20 | 44.15 | 21.90 |
| 18×24 | 51.77 | 21.90 |
| 24×32 | 75.54 | 29.90 |
| 24×36 | 88.19 | 39.90 |

Shipping was quoted by the deployed read-only `shop-gelato-catalog` to the Springfield, IL sample address. At $189.99, 24×36 earns 28.8 %, below the 30 % target.

### Second pass, 2026-12-03 (migration `20261223000000_shop_wall_art_heaven_and_ladder.sql`, applied live)
- **24 × 36 standard is $199.99.** Applied to You Belong Here's inactive 24 × 36 (was $189.99); the catalog default is the same for new designs.
- **Frame line per design** (`shop_wall_art_designs.frame_line`). Mounted product costs, quote 2026-12-03, are in `catalog.ts` `mountedProductCents`.
- **Heaven Is Our Home registered** (`heaven-home`, legacy page, mounted).
  - Unchanged: prices $84.99 / $189.99, stock, mapping UIDs, page.
  - Now monitored: auto-pause and resume, verified with a rolled-back dry run.
  - Now approval-gated: its files are adopted into managed copies and must be approved before any draft.
  - Heaven orders are drafted from `/admin/wall-art` (the generic function refuses them).
  - Margins at current prices: 28.5 % and 26.1 % (mounted costs), below target. Owner decision: keep the prices.

### Findings
- **Mounted vs unmounted.** Heaven sells the `_mounted_` UIDs, about $4–5 more. The standard and every new design use unmounted.
- **Heaven gaps (closed 2026-12-03 except the cap).** It now has availability monitoring and the approval gate. Stock is still 500000, so there is no real sales cap. Gelato availability now pauses it automatically; set a cap in Products & stock if you want one.
- **Generic-function bypass.** Fixed, as above.
- **Size-only lookups (audit).** `variantBySizeText` in `products.ts` serves only Family Definition's own Etsy listings. Every new path is design-scoped.


## Heaven in four sizes: 8 × 12 and 18 × 24 added (2026-12-04)

Migration `20261227000000_shop_wall_art_heaven_8x12_18x24.sql` (applied live). `shop-wall-art-admin` v6, `stripe-webhook` v54, `shop-admin` v52 deployed pinned to `claude/sleepy-gauss-kf7ssi@3d90b50` (only change vs the live versions: the 8×12 additions; email.ts gains `8x12` in `FRAMED_ART`).

**Verified live (Product Catalog, stock, prices and Quote APIs, 2026-12-04).** All `activated`, US-supported, US-CA in stock, quotes fulfilled in the US.

| Size | Mounted UID | Trim | Product | Cheapest ground | Landed (+0.40) |
|---|---|---|---:|---:|---:|
| 8×12 | `framed_poster_mounted_210x297mm-8x12-inch_natural-wood_wood_w12xt22-mm_plexiglass_a4-8x12-inch_200-gsm-80lb-uncoated_4-0_ver` | 210 × 297 (A4) | 25.52 | 13.90 USPS Ground Advantage | 39.82 |
| 12×18 | `framed_poster_mounted_300x450-mm-12x18-inch_…` | 300 × 450 | 38.32 | 18.90 UPS Ground Commercial | 57.62 |
| 18×24 | `framed_poster_mounted_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver` | 450 × 600 | 56.87 | 21.90 UPS Ground Commercial | 79.17 |
| 24×36 | `framed_poster_mounted_600x900-mm-24x36-inch_…` | 600 × 900 | 93.30 | 39.90 UPS Ground Residential | 133.60 |

**Artwork.** The 8×12 and 18×24 masters are the existing 12×18 vector page (`heaven-is-our-home/heaven-wood-12x18-production.pdf`, sha `f763f371…`) embedded as a Form XObject and scaled uniformly (0.7 and 1.5, width-matched like the 24×36 = 2×), placed so the ink keeps the 12×18's proportions (54.1 % of the width, centre 54.4 % down). Nothing redrawn, stretched or cropped; only white paper margin differs. Font (TruetypewriterPolyglOTT subset) embedded; own 4 mm white bleed; TrimBox/BleedBox set. Ink sits ≥ 45 mm (8×12) and ≥ 97 mm (18×24) inside the trim.
- Masters: `wall-art/heaven-home/masters/8x12-bc5ab1944c91.pdf`, `18x24-0b2db9d0d633.pdf` (imported with `import-repo-masters` from commit `3d90b50`, then removed from the tree).
- Production v1 (unapproved): `wall-art/heaven-home/production/heaven-home-wood-8x12-v1.pdf` (sha `d06ad967…`, page 218 × 305 mm) and `…-18x24-v1.pdf` (sha `c2130497…`, 458 × 608 mm). Re-downloaded: hashes match, renders identical to the masters.

**Unpaid preview drafts** (DO NOT SHIP, never convert; delete when done): 8×12 `2cc238ea-98b3-4bb5-bd59-824ecda9b819`, 12×18 `e6f352d8-cf4b-426d-9ddf-ae9725535895`, 18×24 `78cdcec8-f2b2-423b-a712-9778fbc9ffd8`, 24×36 `62621fcc-468b-422e-8649-b5dcfd75089f`. Flat previews have exactly the trim aspect (0.7073 / 0.6667 / 0.75 / 0.6667); ink position matches our renders within 0.1 %; 3D previews show the full artwork in the natural wood frame.

**Database.** Both sizes are inactive products (stock 500000 like their siblings, max 1), disabled mounted mappings, no file, `offered` true, Etsy prices recorded on all four variants (59.99 / 64.99 / 94.99 / 159.99). Website prices of the new sizes are placeholders equal to the Etsy prices. Nothing sells until the owner approves the files (approve-file enables the mapping) and switches the sizes on in Products & stock. The Heaven page and its /shop card now read sizes and prices from the wall art records, so a size appears only once it is on.

**Etsy listing 4630740704** (read-only `etsy-listing-check`, 2026-12-04): active; four products, Size values `8 × 12 in`, `12 × 18 in`, `18 × 24 in`, `24 × 36 in`, each mapping to its own Heaven product and mounted UID; prices equal the owner's. Every Etsy SKU is empty (set them to `OMC-HEAVEN-WOOD-<SIZE>`; mapping by Size works meanwhile). Not registered (owner-only). **The listing names Gelato as production partner**: if Gelato's Etsy app is connected to it, Gelato may import these orders itself. Decide which path fulfills Heaven's Etsy orders before registering the listing here, or orders could be produced twice.

**Margins at the current prices (owner hasn't approved any change).** Etsy: 6.5 % transaction + 3 % + $0.25 processing + $0.20 listing, free shipping assumed, before Offsite Ads, returns and tax on Gelato invoices.

| Size | Price | Landed | Etsy fees | Etsy contribution | Website (Stripe 3.4 % + 0.30) |
|---|---:|---:|---:|---:|---:|
| 8×12 | 59.99 | 39.82 | 6.15 | 14.02 (23.4 %) | 17.83 (29.7 %) |
| 12×18 | 64.99 | 57.62 | 6.62 | 0.75 (1.2 %) | 4.86 (7.5 %) |
| 18×24 | 94.99 | 79.17 | 9.47 | 6.35 (6.7 %) | 12.29 (12.9 %) |
| 24×36 | 159.99 | 133.60 | 15.65 | 10.74 (6.7 %) | 20.65 (12.9 %) |

An Offsite Ads sale (15 %) loses money on 12×18, 18×24 and 24×36. Etsy prices for 30 %: 66.56 / 95.98 / 131.60 / 221.57. Website 12×18 and 24×36 are now $64.99 / $159.99 (changed outside the 2026-12-04 session; previously $84.99 / $189.99) and are below the 15 % floor.

## Our Children (personalized framed print): BUILT, NOT ON SALE (2026-12-03)

Personalized names on the standard natural wood frame (four sizes), rendered per order like the house rules sign. Functions `shop-our-children-checkout` and `shop-our-children-admin` (Verify JWT off), migration `20261226000000_shop_our_children.sql`. Everything (engine, prices, margins, preview drafts, launch steps): [docs/shop/OUR_CHILDREN.md](../docs/shop/OUR_CHILDREN.md).
