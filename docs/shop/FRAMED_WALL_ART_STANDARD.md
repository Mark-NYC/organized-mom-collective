# OMC framed wall art standard

Research consolidated 2026-12-03; the multi-design product system was built the same day. This is the reusable design, pricing and launch reference. It doesn't authorize enabling sales. Live mappings in the database and `supabase/functions/_shared/wall-art/catalog.ts` are authoritative.

## Product family
Every design reuses the Family Definition natural wood framed poster:
- 12 mm wide × 22 mm deep frame
- plexiglass front
- 200 gsm uncoated matte paper
- portrait, no mat

Do not substitute the premium oak frame (20 × 20 mm). The standard is the **unmounted** product line; every new design uses it. Heaven Is Our Home stays on the `_mounted_` twins it has always sold (design `frame_line = 'mounted'`), about $4–5 more per print. Gelato reports assembly `fixed_one_stack` for both lines; check the first real draft before promising ready-to-hang.

## Verified size ladder (live Gelato APIs, 2026-12-03)
The single source of truth is `FRAMES` in `catalog.ts`. The UID pattern is `framed_poster_{trim}-mm-{size}-inch_natural-wood_wood_w12xt22-mm_plexiglass_{same}_200-gsm-80lb-uncoated_4-0_ver`. All six UIDs:
- are `activated`
- are US-supported
- are `in-stock` in US-CA
- returned quotes fulfilled in the US

Don't swap in the inch-first twins: Gelato lists the US as unsupported for them.

| Size | Trim mm | Gelato product | Cheapest ground (quote 2026-12-03) | Landed (+$0.40) | Default site price | Contribution | Default Etsy |
|---|---|---:|---:|---:|---:|---:|---:|
| 12×16 | 300×400 | 36.54 | 13.90 USPS Ground Advantage | 50.84 | 79.99 | 26.13 (32.7 %) | 89.99 |
| 12×18 | 300×450 | 34.82 | 18.90 UPS Ground Commercial | 54.12 | 84.99 | 27.68 (32.6 %) | 94.99 |
| 16×20 | 400×500 | 44.15 | 21.90 USPS Ground Advantage | 66.45 | 99.99 | 29.84 (29.8 %) | 114.99 |
| 18×24 | 450×600 | 51.77 | 21.90 UPS Ground Commercial | 74.07 | 119.99 | 41.54 (34.6 %) | 134.99 |
| 24×32 | 600×800 | 75.54 | 29.90 UPS Ground Commercial | 105.84 | 159.99 | 48.41 (30.3 %) | 179.99 |
| 24×36 | 600×900 | 88.19 | 39.90 UPS Ground Residential | 128.49 | **199.99** | 64.40 (32.2 %) | 214.99 |

Contribution is price minus landed cost, Stripe (2.9 % + $0.30) and Stripe Tax (0.5 %). It is before ads, returns and overhead.

The target is 30 %. `/admin/wall-art` refuses any price under 15 % and flags anything below target.

**24×36 standard price is $199.99** (owner decision 2026-12-03, after the real $39.90 shipping put $189.99 at 28.8 %). It's the default for every new design and was applied to You Belong Here's 24 × 36.

**Mounted line (Heaven only)**, same shipping: product 40.30 / 38.32 / 48.91 / 56.87 / 80.31 / 93.30. Heaven keeps its customer prices (owner decision): 12×18 at $84.99 earns 28.5 % and 24×36 at $189.99 earns 26.1 %, both below target. Repricing it, or moving it to the unmounted line with new production files, is an owner decision.

All quotes went to one sample address (Springfield, IL), and Gelato labels some lanes commercial. Check the shipping on the first real draft, and refresh costs before launch or any repricing.

Start with 12 × 16 for the price and 18 × 24 for the lifestyle hero. These are hypotheses, not sales data.

## Architecture
Artwork identity is separate from the physical frame.

| Layer | Where | Holds |
|---|---|---|
| Frame | `catalog.ts` | Sizes, trims, UIDs, costs, default prices, margin. Shared by every design. |
| Design | `shop_wall_art_designs` | Slug, SKU code, title, collection, copy, SEO, images (public bucket `wall-art-images`), paper background (`white` / `full-bleed`), status (`draft` / `active` / `paused` / `retired`) |
| Variant | `shop_wall_art_variants` | One per design × size, i.e. one `shop_products` row `<design>-wood-<size>` with SKU `OMC-<CODE>-WOOD-<SIZE>`; offered flag, master, approved production file, Etsy price |
| Master | `shop_wall_art_masters` | Every upload with its validation report. Stored privately at `gelato-print-files/wall-art/<design>/masters/<size>-<sha12>.<pdf\|svg>`; never overwritten. |
| Production file | `gelato-print-files` (private) | `wall-art/<design>/production/<slug>-v<N>.pdf`. A new version never replaces an approved one until it is itself approved. |

**Fulfillment.**
- Orders resolve **product slug → variant → design → that variant's approved file**.
- Designs share UIDs, so nothing looks up by UID or size alone.
- Etsy imports are scoped to the design the listing is registered to; a SKU from another design is held for review.
- Availability is checked once per UID and the result is applied to every design that uses it.
- Approved private files, unpaid drafts, manual conversion, one draft per order and read-only Etsy are all unchanged.
- The generic `shop-gelato-draft` refuses wall art.

Tests in `tests/wall-art.test.ts` cover shared UIDs, artwork isolation, Etsy scoping, inventory, ingestion, draft generation and sales gating.

**Website.** One template, `src/pages/[wallArt].astro`, builds `/<design>-wall-art` for every active or paused design that has photos.
- Data comes from `shop_wall_art_public_designs()` at build time. The fallback is `src/data/wall-art-designs.json`; refresh it with `npm run wall-art:snapshot`.
- The same records feed `/shop`, the sitemap, the Pinterest feed, JSON-LD, the generic Stripe checkout `/checkout?product=<slug>`, confirmation emails (thumbnail `/email/wall-art/<design>.jpg`) and the order list in `/admin/wall-art`.

**Legacy designs** (hand-built pages; sizes and prices changed in Products & stock, not the design editor).
- **Family Definition**: the first design; its `products.ts` mapping is unchanged.
- **Heaven Is Our Home** (`heaven-home`, SKU code HEAVEN, mounted line, 12×18 and 24×36), registered 2026-12-03:
  - Availability is monitored with every other design.
  - Its two pre-system production files were adopted live on 2026-12-03: byte-identical copies at `wall-art/heaven-home/production/heaven-home-wood-<size>-v1.pdf`, 4 mm bleed, recorded unapproved. The originals are kept.
  - Until the owner approves the copies (Sizes → Check & approve), Gelato drafts for Heaven are refused. Approval points the mapping at the copy.

## New design workflow (owner, `/admin/wall-art`)

New designs built from engines (names, quotes, values, milestones) go through the Product Studio instead: [PRODUCT_STUDIO.md](PRODUCT_STUDIO.md). It reuses this standard's frames, UIDs, costs and price ladder. The flow below is for vector-master designs.
1. **New design.** Enter the slug, SKU code, title and collection. This creates six inactive products (sales cap 0) at the default prices, each with a disabled Gelato mapping.
2. **Details.** Description (40+ characters), SEO title and description, story, paper background.
3. **Photos.** Real mockups of this exact artwork only, each with alt text. The first photo becomes the main listing image and the Pinterest image.
   - Upload them in the admin, **or** commit processed copies to `design/wall-art/<folder>/` and run `import-repo-images` (owner, or a lookup token while the design is a draft). It copies them, content-addressed, into the public `wall-art-images` bucket and sets the gallery in the order given.
   - Give the first photo a square `thumb` (a crop that keeps the whole framed artwork). It becomes the /shop card, the order-email thumbnail and the checkout image of every size.
   - Designs in the same collection link to each other on their pages ("Also in …"), oldest first, so the first one created is the primary edition.
4. **Sizes.** Untick sizes you won't sell, then set prices (margin shows live), Etsy prices and sales caps.
5. **Masters.** Upload one vector PDF per size, plus an optional SVG as the editable source. Originals are kept.
   - **PDF checks:** single page, portrait; exact metric trim or trim + 4 mm bleed (a TrimBox is respected); aspect within 0.5 % and size within 5 %; fonts embedded or outlined; raster images refused under 150 dpi, warned under 300; no encryption or actions. A missing PDF/X output intent is a warning.
   - **SVG checks:** no scripts, entities or external references; text outlined; physical size or viewBox present; portrait aspect.
   - A white-background design can use a trim-only master; it gets a 4 mm white bleed. A full-bleed design must supply its own bleed.
6. **Build production file, then Check & approve.**
   - The browser renders the file with pdf.js and overlays the trim, the 4 mm safe area and the roughly 5 mm the frame covers. It measures how far the ink sits from the trim.
   - Create a Gelato preview draft (DO NOT SHIP) and check it.
   - Approve. A note is required if any ink sits inside the safe area.
7. **Preview, then Sales → Switch sales on.**
   - Switching on re-checks launch problems, mappings and Gelato stock, and lists only offered sizes that have an approved file.
   - The website rebuilds automatically. The **Wall art site sync** workflow sees the change within about 15 minutes and commits the snapshot; Cloudflare Pages builds `main`. It is instant if the function has `CLOUDFLARE_DEPLOY_HOOK_URL` or `GITHUB_DISPATCH_TOKEN` (supabase/DEPLOYMENT.md).
   - Switching off stops sales at once, and the page and shop update on the same sync.
8. **Check live:** the page at `/<design>-wall-art`, its /shop card, one checkout session per size (then leave it), and the next scheduled availability check in the Sizes table.

**Personalized framed art:** Our Children (personalized names, rendered per order) reuses these frames but not the static-master design system: [OUR_CHILDREN.md](OUR_CHILDREN.md). Together Since does the same in landscape: [TOGETHER_SINCE.md](TOGETHER_SINCE.md).

**Landscape (`_hor`) variants, verified 2026-12-06** for Together Since: the same frame, paper and costs as the portrait rows above, with the UID ending `_hor` instead of `_ver` (Gelato Orientation `hor`, activated, US-supported, in stock in US-CA). Verified: 12×16 (sold as 16 × 12, product $36.54) and 18×24 (sold as 24 × 18, product $51.77). The trim is the same millimetres turned sideways (400 × 300 and 600 × 450 mm). Portrait UIDs do not print landscape artwork. Check the other sizes before using their `_hor` twins.

**Current designs in progress:** You Belong Here, Literary and Editorial editions (drafts). Launch record and open asset problems: [YOU_BELONG_HERE_LAUNCH.md](YOU_BELONG_HERE_LAUNCH.md).

## Artwork
- **Masters from the repository:** commit the files under `artwork/wall-art/<folder>/` (size in each file name), then run `import-repo-masters` at that commit (owner, or a lookup token while the design is a draft). Each file goes to the private print-file bucket under its own hash, through the same checks as an admin upload. Verify the copies, then remove the PDFs from the tree; they stay readable in Git history.
- A master with its own 4 mm bleed (page = trim + 8 mm) is placed 1:1 and nothing is added. A coloured or ivory background needs `background: full-bleed` and such a master.
- A font declared in the PDF but never used to draw text (ReportLab adds one) is a warning, not a refusal. Any font that draws text must be embedded.
- Use licensed real fonts and keep the license provenance. Check phrase rights before sale.
- Keep an editable vector master per aspect ratio, laid out optically per size, never stretched.
- Use the exact metric trim, a 4 mm bleed on each side and at least a 4 mm safe area inside the trim. The frame hides about 4–5 mm, so prefer generous margins.
- Gelato recommends PDF/X-4 with a GRACoL 2006 output intent, embedded or outlined fonts, and raster at 300 dpi at actual size. No crop marks.
- Never overwrite an approved master or production file.
- No AI substitutes or placeholder artwork.
- Mockups must show the exact artwork in an accurate frame profile at physical scale, with no mat.
- Marketing formats (not print dimensions):
  - website shop: square
  - Etsy: 3000×2400
  - Pinterest: 1000×1500

## Sources
- https://support.gelato.com/en/articles/8996196-premium-wood-frames
- https://www.gelato.com/custom/bestsellers/premium-matte-paper-wooden-framed-poster
- https://support.gelato.com/en/articles/8996200-start-selling-posters-and-framed-posters
- https://support.gelato.com/en/articles/9820203-how-do-i-assign-products-to-gelato-shipping-profiles
- https://support.gelato.com/en/articles/8996362-what-product-formats-and-dimensions-do-you-support
- https://support.gelato.com/en/articles/8996349-what-are-the-design-requirements-for-pdf-uploads
- https://support.gelato.com/en/articles/8996102-how-can-i-map-my-skus-to-gelato-product-uids
