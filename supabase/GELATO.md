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


## Family Values Poster (personalized, phase 2: prepared, NOT selling)

Status 2026-11-30: the preview page is at `/family-values-poster` (301 from `/family-values-canvas`). The product is **inactive with zero stock** and all six variant mappings are **disabled**. Checkout is unchanged: it doesn't handle variants or personalization yet. Nothing submits to Gelato. The calendar mapping and `shop-gelato-draft` are untouched.

### Verified with the Gelato Product Catalog API (2026-11-30, via `shop-gelato-catalog`)

Product: Classic Matte Paper Poster with Hanger, portrait (`ver`), 170 gsm / 65 lb uncoated (`170-gsm-65lb-uncoated`), color 4-0, wooden hanger (rails 21 mm wide, 18 mm thick). Catalog `poster-hangers`; every variant is `activated` / `published`.

| Variant | Product UID | Product cost (US, USD) | Cheapest US shipping quote | US stock (US-CA) |
| --- | --- | --- | --- | --- |
| 12×16 natural wood | `wall_hanging_poster_310-mm_natural-wood_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | 18.78 | none: **out of stock** | out-of-stock |
| 12×16 black | `wall_hanging_poster_310-mm_black_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | 17.84 | none: **out of stock** | out-of-stock |
| 12×16 white | `wall_hanging_poster_310-mm_white_wood_w14xt20-mm_300x400-mm-12x16-inch_170-gsm-65lb-uncoated_4-0_ver` | 17.84 | USPS Ground Advantage 6.97 (+0.40 surcharge), 8–9 days | in-stock |
| 18×24 natural wood (page default) | `wall_hanging_poster_450-mm_natural-wood_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | 23.24 | USPS Ground Advantage 6.97 (+0.40), 15–16 days | out-of-stock (but a shipping quote was returned) |
| 18×24 black | `wall_hanging_poster_450-mm_black_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | 22.04 | USPS Ground Advantage 6.97 (+0.40), 8–9 days | in-stock |
| 18×24 white | `wall_hanging_poster_450-mm_white_wood_w14xt20-mm_450x600-mm-18x24-inch_170-gsm-65lb-uncoated_4-0_ver` | 22.04 | none: **out of stock** | out-of-stock |

* **Use the metric-paper UIDs above.** Each size also has a true-inch twin (`..._12x16-inch-300x400-mm_...`, `..._18x24-inch-450x600-mm_...`), but its product record lists the **US as not supported**. The metric UIDs list the US as supported, and their quotes show US production. So the printed sheets are **30 × 40 cm** and **45 × 60 cm** (3:4), sold as 12 × 16 and 18 × 24 in; product copy names both.
* Owner decision 2026-11-30: the large size is 18×24, not 16×20, because it has the same 3:4 ratio as 12×16.
* Retail prices include US shipping: $44.99 (12×16) and $49.99 (18×24). Unit cost at today's quote with the cheapest method: 12×16 $26.15, 18×24 $29.41–30.61. That's before Stripe fees and tax.
* Stock changes daily. Re-run the availability call before enabling a variant. On 2026-11-30 several colors were out of stock in the US, including the default natural wood in 12×16 and white in 18×24.
* "Classic Matte" isn't a name the API returns. Gelato-powered stores sell this 170 gsm uncoated paper as "Classic Matte Paper Poster" (third-party listing). Confirm the name in the Gelato dashboard.

### Print file (generated)

`supabase/functions/_shared/family-values/` is shared by the page preview and the PDF renderer. The output is a one-page vector PDF:

* Page = trim + 3 mm bleed on each side (306 × 406 mm / 456 × 606 mm), with TrimBox and BleedBox set.
* Text is drawn as outlines (no embedded fonts), RGB #545454 on unprinted white paper.
* Bytes are deterministic; the SHA-256 is recorded.
* The approved 480 × 630 layout is scaled uniformly into the trim and centered, never stretched.
* Text stays at least 18.7 mm (12×16) and 28.1 mm (18×24) from the top and bottom edges.

**Not verified (Gelato's help pages were unreachable from the build environment):**

* Gelato's required bleed: the 3 mm comes from a third-party summary.
* Whether Gelato reads the TrimBox or scales the whole page.
* How much paper each hanger rail covers: about 10 mm, inferred from the API (21 mm rails; the product is 22 mm taller than the sheet).
* How RGB vs CMYK is handled.

The layout's white margins are wide enough that any of these should land safely, but **check them on the first physical sample** before enabling anything.

Fonts: Latin-subset, static wght-400 instances of the Google Fonts OFL files, in `public/fonts/family-values/` with their licenses. The browser uses the `.woff2` files and print uses the `.ttf` files; both have the same outlines and metrics. The renderer checks each `.ttf` against the SHA-256 pinned in `design.ts`. Input is limited to characters all seven fonts contain.

Local proofs: `node scripts/render-family-values-samples.mts` renders every pairing × size, or one design from a JSON file, into `family-values-samples/` (git-ignored).

### Private storage

`shop-family-values-artwork` (auth: admin session or lookup token; Verify JWT off):

* Renders a validated design.
* Uploads it with `x-upsert: false` to the PRIVATE bucket `gelato-print-files` at `personalized/family-values/<uuid>.pdf`.
* Records it in `shop_personalized_artwork` (service-role only): path, checksum, size, design version, the personalization, and an optional order item.
* Returns ids, checksum and dimensions. It never returns a URL or the customer's words, and never calls Gelato.

It reads fonts from `FAMILY_VALUES_FONT_BASE_URL` (default `https://www.organizedmomcollective.com/fonts/family-values/`). **Deploy it only after the site with those fonts is live**, with `supabase functions deploy shop-family-values-artwork` (it imports `_shared/family-values/`). It has not been deployed yet.

### Database (`20261217000000_shop_family_values_poster.sql`, applied 2026-11-30)

* `shop_products` row `family-values-poster`: inactive, stock 0.
* `shop_product_variants`: six rows, `enabled=false`, `shipping_included=true`; 18×24 natural wood is `is_default`.
* `shop_personalized_artwork`.

All three are service-role only.

### Catalog lookups

`shop-gelato-catalog` (deployed) is a read-only proxy for Gelato's catalog, product, price, stock, shipment-method and **quote** endpoints. A quote creates no order. Auth: a shop admin session, or an `x-lookup-token` whose SHA-256 is in `shop_gelato_lookup_tokens` and hasn't expired (24 h max). Mint a token in the SQL editor (see the header of `20261216000000_shop_gelato_lookup_tokens.sql`) and delete it after use.

### Before selling (in order)

1. Order one physical sample per size through the Gelato dashboard, using a generated PDF. Check bleed, trim, rail coverage, color and paper.
2. Build checkout support for variants and personalization (variant key + artwork id on the order line), with $0 shipping for this product.
3. Teach `shop-gelato-draft` to use the variant UID and the artwork's private path for these lines, still draft-only. Leave the calendar path unchanged.
4. Re-check stock, then enable the variants and the product.
