# Product Studio

One system for launching new framed-art products as **config records**, not code. Owner tools: `/admin/product-studio`. Server: `supabase/functions/studio-admin` (not deployed yet). Shared code: `supabase/functions/_shared/studio/`. Migration: `supabase/migrations/20261228000000_product_studio.sql` (not applied yet).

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
| Channel | Website checkout (existing generic personalized-order RPC, now registry-driven), Etsy (writer gated off) | `shop_personalized_products`, `etsy-writer.ts` |
| Fulfillment | One ledger keyed `(channel, external_ref)`, draft-only Gelato orders | `fulfillment.ts`, `studio_fulfillment` |

Engines (all one "stack" composer with per-engine rules): `family-names@1`, `quote@1` (needs a rights record), `values-rules@1`, `milestones@1`, `botanical@1` and `line-art@1` (both need licensed vector assets in `artwork/studio/assets/manifest.json`, which is empty today). The existing products are registered as `LEGACY_ENGINES` and keep their own tools until they are migrated.

Rendering: every engine produces one `Scene`, made of vector shapes in mm, with text as glyph outlines from checksum-pinned OFL fonts (`fonts.ts`). The print PDF, the live admin preview and the listing mockups all draw that same Scene. Missing glyphs are refused, never substituted. Text shrinks uniformly down to a floor and is refused below it. Lines are balanced, with no widows.

## Workflow (owner)

1. **Pick an engine and start from a seed** in `/admin/product-studio`.
2. **Configure**: fields, fonts, palette, margins, elements (JSON). The preview redraws live at any size, with example values, the longest allowed input or custom values.
3. **Price**: margins per size for the website, Etsy and Etsy with Offsite Ads, with a "suggest" button for the smallest .99 price that meets the 30% target. Anything below the 15% floor on either channel is refused.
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

## Etsy

Etsy is **read-only** today and stays that way. `etsy-writer.ts` builds a draft listing payload (never `state=active`), but `etsyWriteGate` refuses every write while `ETSY_WRITE_SPEC_VERIFIED = false`. Before that flag can change, someone has to:

1. Verify the current Open API v3 contract for `createDraftListing`, listing images, inventory/variations (`updateListingInventory`), personalization fields and the publish step against developers.etsy.com. That site was unreachable from the build environment (network allowlist), so **none of the field names in the writer are verified.**
2. Confirm the existing OAuth grant (`shop-etsy-admin` already requests `listings_w`) and the shop's taxonomy, shipping profile, return policy and readiness-state ids.
3. Get owner approval per batch. Publishing stays manual.

Etsy order import for studio listings (`studio_etsy_orders`) exists as a table. The importer that fills it from receipts (`parseEtsyPersonalization`) is **not built yet**.

## Mockups

`mockups.ts` draws exact framed renders from the print Scene. It includes front, corner close-up, size comparison at one shared scale, finish (natural wood only, captioned honestly) and a personalization guide, in Etsy 3000×2400, square 2000 and Pinterest 1000×1500. Lifestyle and alternate-room scenes need **licensed photos with a measured frame aperture** (`PhotoScene` plus license, aspect within 1%). There are none yet, so there are no lifestyle mockups and no AI approximations.

## Deploy (not done; needs owner approval)

1. Apply `20261228000000_product_studio.sql`. It recreates `shop_create_personalized_order` with the slug whitelist replaced by the `shop_personalized_products` registry, seeded with exactly the two existing slugs, so current checkouts are unchanged. Test it with `npm run test:admin-sql` (22 assertions).
2. Deploy `studio-admin` with `GELATO_API_KEY`. Optional settings: `STUDIO_FONT_BASE_URL` (default: the site) and `STUDIO_ASSET_COMMIT` (pin the asset manifest).
3. Run one sample through step 8 and cancel the Gelato draft.

## Not built yet

- Studio website product page and a personalized form for studio designs. Checkout can record studio lines through the generic RPC, but no page offers them.
- Etsy receipt importer into `studio_etsy_orders`, and a scheduled draft dispatcher (drafts are created manually per line today).
- Migrating the legacy products onto engines and the single ledger.
- Licensed botanical and line-art assets; licensed lifestyle photo scenes.

## Tests

`tests/studio.test.ts` (engines, personalization, long/unusual names, aspect ratios, bleed/safe area/cap height, PDF checks, pricing and margin changes, versioning, batch duplicates, Etsy gate, draft gates, shared UIDs, offer mapping), `tests/studio-golden.test.ts` (Our Children output byte-identical after the geometry move), `tests/studio-admin.test.ts` (access control, versioned saves, approve and provision with sales off, proof → approval → exactly one unpaid Gelato draft, missing glyph refused) and `supabase/tests/product-studio.sql` (immutability, ledger dedupe across legacy tables, checkout guard, registry).
