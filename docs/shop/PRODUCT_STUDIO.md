# Product Studio

One system for launching new framed-art products as **config records**, not code. Owner tools: `/admin/product-studio`. Servers: `supabase/functions/studio-admin` (owner tools) and `supabase/functions/studio-checkout` (public checkout). Shared code: `supabase/functions/_shared/studio/`. Migration: `supabase/migrations/20261228000000_product_studio.sql` (applied to production 2026-12-04 as `product_studio`). Buyer page: `/personalized/<slug>` (`src/pages/personalized/[slug].astro` + `src/components/shop/StudioProduct.tsx`).

Read [FRAMED_WALL_ART_STANDARD.md](FRAMED_WALL_ART_STANDARD.md) and [supabase/GELATO.md](../../supabase/GELATO.md) first. The Studio reuses their verified frame catalog, UIDs, costs and price ladder (`_shared/wall-art/catalog.ts`); it doesn't re-research them.

## Why it replaced PR #572

PR #572 added a 70-line page that called the wall-art `design-save` API and linked to the per-product admin pages. It had no engine, preview, print file, pricing, listing or fulfillment model. Every product still needed its own stack: our-children, house-rules, family-values and family-years each have their own admin handler, checkout, Etsy parser, PDF renderer, migration, Etsy order table and draft ledger. `shop_create_personalized_order` also had a hard-coded two-slug whitelist. At that rate, 5–10 products a day is impossible.

## Model

| Layer | What | Where |
| --- | --- | --- |
| Engine | Versioned renderer `id@version`, frozen by golden hashes. Never edited in place: a change is a new version. | `engines.ts`, `compose.ts`, `tests/fixtures/studio-engine-golden.json` |
| Design | slug, SKU code (both permanent), title, engine ref, config, product line, offers, listing brief | `design.ts`, table `studio_designs`, seeds `design/studio/designs/*.json` |
| Design version | Immutable `{engine, config}` snapshot identified by its SHA-256. Orders and files point at a version. | `studio_design_versions` (no update, no delete, approval can't be undone) |
| Personalization schema | Declarative fields (text/list/entries/choice) with charsets and code-point limits. The same schema drives the form, Etsy instructions, Etsy parsing and validation. | `personalization.ts` |
| Product line | Physical product: verified Gelato UIDs, costs, bleed, frame clearance, minimum cap height | `products.ts` (natural wood framed; the mounted line is Heaven-only) |
| Offer | design × size → product slug `<design>-wood-<size>`, SKU `OMC-<CODE>-WOOD-<SIZE>`, website and Etsy prices | `design.ts`, `pricing.ts` |
| Channel | Website (`studio-checkout` → registry-driven `shop_create_personalized_order`), Etsy (drafts behind owner batch approval; shared order importer) | `checkout-handler.ts`, `etsy-writer.ts`, `etsy-ops.ts` |
| Fulfillment | One ledger keyed `(channel, external_ref)`, draft-only Gelato orders | `fulfillment.ts`, `studio_fulfillment` |

Engines (all one "stack" composer with per-engine rules): `family-names@1`, `quote@1` (needs a rights record), `values-rules@1`, `milestones@1`, `botanical@1` and `line-art@1` (both need licensed vector assets in `artwork/studio/assets/manifest.json`, which is empty today). The existing products are registered as `LEGACY_ENGINES` and keep their own tools until they are migrated.

Rendering: every engine produces one `Scene`, made of vector shapes in mm, with text as glyph outlines from checksum-pinned OFL fonts (`fonts.ts`). The print PDF, the live admin preview and the listing mockups all draw that same Scene. Missing glyphs are refused, never substituted. Text shrinks uniformly down to a floor and is refused below it. Lines are balanced, with no widows.

## Workflow (owner)

1. **Pick an engine and start from a seed** in `/admin/product-studio`.
2. **Configure**: fields, fonts, palette, margins, elements (JSON). The preview redraws live at any size, with example values, the longest allowed input or custom values.
3. **Price**: see Pricing below. The "suggest" button gives the smallest .99 price that meets the 30% target; anything below the 15% floor is refused.
4. **Listing copy**: generated from the buyer-intent brief. The title leads with the primary search phrase (≤140 characters), there are 13 tags of ≤20 characters each, and the description is built from line facts only. Banned unverified claims include handmade, ready to hang, free shipping and canvas. Near-duplicate titles and primary phrases across the catalog are flagged (`catalogConflicts`).
5. **Save**: creates a new version only when the config hash changes. Asset and rights gaps are allowed in a draft.
6. **Approve vN**: builds every offered size plus the long-input stress render, checks each PDF (page = trim + bleed, TrimBox/BleedBox, one page, no fonts/images/actions), and stores static files privately at `studio/<slug>/v<n>/<size>-<sha12>.pdf`. Files are never overwritten.
7. **Make live → Provision**: creates an inactive `shop_products` row (stock 0) and variants with `enabled=false`, and registers the slug for personalized checkout. **Sales stay off.**
8. **Test**: render a proof for a sample line, approve it, and create one Gelato **draft**. Check it in Gelato, then cancel it.
9. **Owner turns sales on** in Products & stock: raise the cap, then enable variants. This step is deliberately not in the Studio.

Batch: `node --experimental-strip-types scripts/studio-build.mjs` builds every seed. It writes print PDFs, listing copy, mockups and a proof sheet to `design/studio/out/` (git-ignored), plus `report.{json,md}`. `runBatch` refuses duplicate slugs/SKUs and flags catalog conflicts.

## Safety rules and where each is enforced

| Rule | Enforced by |
| --- | --- |
| No cross-product artwork contamination | Paths embed design, version and sha12 (DB check). Files are immutable. A draft only uses a file whose design, version, size and sha match the line. Offers are scoped per design. Wall-art slug/SKU collisions are refused by trigger. |
| No duplicate Gelato orders | `studio_fulfillment` PK `(channel, external_ref)`, claimed before the API call. The claim refuses lines already in `shop_gelato_orders` or the three legacy Etsy tables. Uncertain or failed results are recorded and never retried automatically. |
| No unapproved paid production | Gelato `orderType: "draft"` only. The draft needs an approved version plus an approved file. Products are provisioned inactive with mappings disabled. |
| No incorrect personalization | Values are re-normalized and re-rendered at draft time, and the PDF sha must equal the owner-approved proof sha. The checkout trigger `studio_line_guard` requires the live version and config hash. The proof shows every rendered string and its shrink. |
| No unverified variant mappings | The mapping must be enabled and its UID must equal the product line's verified UID. |
| No silent fulfillment failures | Every outcome is stored in the ledger with a code. The handler returns a code, never a raw error or signed link. |
| No below-minimum-margin products | `checkPrices` on save and approve (website, and Etsy with and without Offsite Ads reported). `repriceAlerts` for cost changes. |
| Manual approval of personalized files | `approve-proof` (owner only, sha must match) gates every personalized draft. |
| Access | Any admin can read (`catalog`, `validate`). Every write needs the `owner` role. |

## Pricing (one policy, `pricing.ts`)

`PRICING_POLICY`: **target 30 %** contribution margin at normal fees, **floor 15 %** even in the worst case. Worst case: website = Stripe 2.9 % + $0.30 plus 0.5 % tax handling; Etsy = 6.5 % transaction + 3 % + $0.25 processing + $0.20 listing **plus 15 % Offsite Ads**. Costs are the verified Gelato product + US shipping per size (`products.ts`, from the wall-art catalog), plus the Gelato surcharge.

| Size | Suggested website | Suggested Etsy | Website floor | Etsy floor (with ads) |
| --- | --- | --- | --- | --- |
| 12 × 16 | $76.99 | $84.99 | $62.64 | $84.71 |
| 12 × 18 | $81.99 | $90.99 | $66.66 | $90.13 |
| 16 × 20 | $100.99 | $110.99 | $81.76 | $110.49 |
| 18 × 24 | $111.99 | $123.99 | $91.09 | $123.07 |
| 24 × 32 | $159.99 | $175.99 | $130.00 | $175.55 |
| 24 × 36 | $193.99 | $212.99 | $157.74 | $212.95 |

Enforced three times: `checkPrices` on save and approve; `studio_price_floors` rows written at provisioning, with trigger `studio_variant_price_guard` refusing any studio variant price below its floor from any tool; and `price-audit` (report only) for every framed product, legacy included. **No live price was changed.** Existing products stay on their own prices and paths.

## Asset registry (`registry.ts`, `studio_assets`)

One table for everything a listing or print file is made from: `font` (the 11 live OFL fonts, seeded and approved), `artwork` (single-path SVGs), `frame_mockup`, `lifestyle_photo` (needs a measured aperture and the sizes it fits). Each row has its license kind, source, proof and **allowed uses** (print / listing / website / pinterest). Files go into the private bucket `studio-assets` at `<kind>/<key>-<sha12>.<ext>`, are never overwritten, and are re-hashed on every load. Usable only after owner approval. License fields can't change after registration, approval and retirement are final, and nothing is deleted. Approving a design version records every font and artwork it prints with (`studio_asset_uses`), so a license problem traces to every listing. Engines load artwork from the registry (`libraryFromRegistry`): approved, print-licensed and sha-verified only.

## Website

`/personalized/<slug>` is one template for every design. The page exists only while `studio_public_designs()` returns the design: product active, at least one enabled size, live approved version. Read at build time, with the committed snapshot `src/data/studio-designs.json`, refreshed by the wall-art sync workflow. The form comes from the schema. The preview is the same engine, fonts and Scene as the print file. She confirms the spelling, then pays in Stripe embedded checkout. `studio-checkout` reloads the live version, re-checks its hash, normalizes and re-lays-out the values, re-checks Gelato availability and charges the database price. The `studio_line_guard` trigger refuses any line not naming the live version and hash. The /shop card is the exact render (data URI), not a photo. Admin → Customer view shows the same component with checkout off.

Limit: designs that use registry artwork can't render on the public page yet (the bucket is private). Today's engines with artwork have no licensed art, so none can be approved anyway.

## Etsy

Verified against the Etsy Open API v3 spec (OAS 3.0.0, read 2026-12-04, `ETSY_SPEC` in `etsy-writer.ts`): `createDraftListing` (form), `uploadListingImage` (multipart), `updateListingInventory` (JSON; Size values without parentheses), `updateListingPersonalization` (1–5 questions; `supports_multiple_personalization_questions=true` when needed; legacy personalization fields are refused by Etsy now). `state=active` is **never** sent: publishing stays a manual act in Etsy.

Flow (owner, `/admin/product-studio` → Etsy):
1. **Read template**: one existing framed listing's shop fields (taxonomy, shipping profile, return policy, processing profile, production partner, Size property). Stored in `studio_etsy_settings`.
2. **Render and store listing images**: exact mockups of the approved version, rendered in the browser to 3000 × 2400 PNG and stored content-addressed (`studio_listing_images`, insert-only). Lifestyle images need a registered licensed photo.
3. **Propose** a batch (1–25 versions): shows the exact form, inventory and personalization questions, and every blocking reason.
4. **Approve** the batch: a separate owner act, final.
5. **Run**: for each item, it claims `studio_etsy_listings` (one per design version) **before** calling Etsy, then createDraftListing → images → inventory → personalization → `draft`. Each step is recorded. A 4xx before a listing exists is `failed` and can be re-run. Anything after the listing exists, or with an unknown outcome, is `failed`/`uncertain` with the step, and is never retried automatically. A legacy listing id can never be claimed.

**Order importer** (`etsy-import`): paid, unshipped receipts → one `studio_etsy_orders` row per transaction on a studio listing. Size comes from SKU and Size variation; they must agree. Personalization is matched to the exact question texts. The address must be in the US and the price in USD. Rows are insert-once; anything unclear goes to `review` with reasons, never guessed. The database refuses transactions held by the three legacy Etsy tables and listings that aren't studio listings. Drafting an Etsy line then goes through the same ledger (`studio_fulfillment`, claimed before Gelato is called).

## Mockups

`mockups.ts` draws exact framed renders from the print Scene. It includes front, corner close-up, size comparison at one shared scale, finish (natural wood only, captioned honestly) and a personalization guide, in Etsy 3000×2400, square 2000 and Pinterest 1000×1500. Lifestyle and alternate-room scenes need **licensed photos with a measured frame aperture** (`PhotoScene` plus license, aspect within 1%). There are none yet, so there are no lifestyle mockups and no AI approximations.

## Deploy record (2026-12-04)

1. Verified backup: `db-backup` run 47389393808 (backup, selftest and notify all passed).
2. Compatibility: the live `shop_create_personalized_order` body matched the repo's pre-studio body byte for byte (whitespace-trimmed md5 `9411fc…`). The migration changes only its slug whitelist. All referenced legacy tables exist. Version clash: the Heaven 8 × 12 branch also used `20261227000000`, so the studio migration is `20261228000000`.
3. Dry run on production inside `begin … rollback`: registry = both legacy slugs, 11 fonts, storefront `[]`, all 18 existing variants still update. Rollback confirmed.
4. Applied as migration `product_studio`. Verified: 13 studio tables with RLS, private `studio-assets` bucket, anon can't read studio tables or call the checkout RPC, anon can read `studio_public_designs()` (returns `[]`).
5. Functions: merged to `main` (974ff31d). The Deploy Edge Functions workflow (run 47405577447) passed tests but stopped at "Access token present": the repo secret `SUPABASE_ACCESS_TOKEN` isn't set. Deployed instead with the pinned-commit method (supabase/DEPLOYMENT.md) from `main@974ff31d`: `studio-admin` v1 and `studio-checkout` v1, both Verify JWT off. Pinned entry files passed `deno check` first. No legacy function was redeployed, so existing products stay on their current code (the `email.ts` studio line goes live with the next `stripe-webhook` deploy; no studio sales until then are possible anyway, the storefront is empty).
   Verified live: `studio-admin` unauthenticated → 403; `studio-checkout` bad slug → 400 `invalid_request`, unknown slug → 409 `unavailable`; `studio_public_designs()` → `[]`; `checkout_mode` still `live`, no orders touched. Security advisors: studio tables show only the expected deny-all RLS info notices; `studio_public_designs()` executable by anon is intentional (returns live, approved designs only).
6. Secrets used: `GELATO_API_KEY`, `ETSY_API_KEY`, `ETSY_SHARED_SECRET` (already set for the legacy tools). Optional: `STUDIO_FONT_BASE_URL`.

## Acceptance test runbook (owner, timed)

Goal: one new personalized product from config only, through the website and Etsy to an approved, unpaid Gelato draft. Start a timer at step 1; stop it at step 12. Only the clicks below are hands-on.

1. `/admin/product-studio` → Start from a seed → change slug, SKU code, title, fonts/palette/fields in the config JSON; check the preview with Longest input.
2. Prices: Suggest, or set prices at or above the floors above.
3. **Save draft** → **Approve v1** (builds every size plus the stress render) → **Make v1 live** → **Provision (inactive)**.
4. Customer view: type a name, check the preview.
5. Etsy: **Read template** (an existing framed listing id) → **Render and store listing images** → **Propose Etsy draft** → read the plan → **Approve batch** → **Create Etsy draft**. Open the draft in Etsy and check it. **Don't publish.**
6. Sample: enter your address → **Create sample line**.
7. Proof: channel Sample, the sample id → **Render proof** → open the PDF, read every name → **Approve proof**.
8. Products & stock: enable the size you ordered (leave the product **inactive**, cap 0; it stays off sale).
9. **Create Gelato draft** → check it in Gelato's dashboard (unpaid draft). Cancel it there, or keep it for a paid sample with your approval.
10. Website lifecycle to sale (only when you choose to sell): activate the product and raise the cap. The page appears at `/personalized/<slug>` after the next sync (≤ 15 min).
11. Check the ledger: `select * from studio_fulfillment where channel = 'sample';` shows exactly one `drafted` row.
12. Stop the timer.

## Tests

`tests/studio.test.ts` (engines, personalization, long/unusual names, aspect ratios, bleed/safe area/cap height, PDF checks, pricing and margin changes, versioning, batch duplicates, Etsy gate, draft gates, shared UIDs, offer mapping), `tests/studio-golden.test.ts` (Our Children output byte-identical after the geometry move), `tests/studio-admin.test.ts` (access control, versioned saves, approve and provision with sales off, proof → approval → exactly one unpaid Gelato draft, missing glyph refused, Etsy batch approval → one draft per version, refusal recorded and not retried, importer dedupe and review routing, sample orders, listing images), `tests/studio-checkout.test.ts` (live version only, server price, fit and stock refusals), `tests/studio-site.test.ts` (one template, exact-render card) and `supabase/tests/product-studio.sql` (immutability, ledger dedupe across legacy tables, checkout guard, registry, price floors, asset registry, Etsy tables, storefront, samples). The full SQL regression suite (`npm run test:admin-sql`, 665 assertions) runs again: three older migrations were fixed to match production, and local `pg_net`/`pg_cron` stubs live in `supabase/tests/stub-extensions/`.
