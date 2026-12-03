# You Belong Here: launch record (The Belonging Collection)

Set up 2026-12-03. Both editions are **drafts**: not on sale, no public page, no Etsy listing. This file is the checklist from here to live. The general process is in [FRAMED_WALL_ART_STANDARD.md](FRAMED_WALL_ART_STANDARD.md).

## Products

| | Literary (primary) | Editorial |
|---|---|---|
| Design slug | `you-belong-here` (the original draft, reused) | `you-belong-here-editorial` |
| Page | `/you-belong-here-wall-art` | `/you-belong-here-editorial-wall-art` |
| SKU code / SKUs | YBH / `OMC-YBH-WOOD-<SIZE>` | YBHE / `OMC-YBHE-WOOD-<SIZE>` |
| Products | `you-belong-here-wood-<size>` | `you-belong-here-editorial-wood-<size>` |
| Artwork | “You belong” in a book serif, “here.” in italic | “You / belong / here.” stacked in a bold high-contrast serif, short rule underneath |
| Gallery | 7 photos | 8 photos |

- **Sizes and prices:** all six standard sizes at the default ladder: $79.99, $84.99, $99.99, $119.99, $159.99 and $199.99. Etsy defaults are $89.99–$214.99.
- **Gelato:** the verified unmounted natural wood UIDs (`catalog.ts`). Every mapping is disabled and has no file.
- **Products:** all inactive, stock 0.
- **Copy:** migration `20261224000000_shop_wall_art_ybh_editions.sql`. Titles, descriptions, story, details, SEO title and description, distinct per edition.
- **Ordering:** Literary was created first, so it lists first on /shop. Each page links the other edition under "Also in The Belonging Collection".

## Photos
- **Source:** `public/images/wall-art/you-belong-here-{literary,editorial}/` (owner upload).
- **Processed copies:** `design/wall-art/you-belong-here-{literary,editorial}/`.
  - Gallery photos: sRGB JPEG, quality 82, no upscaling. The kept photos total 0.75 MB (Literary) and 0.86 MB (Editorial); the uploaded sets were 5.3 MB each.
  - `00-shop-thumb-square.jpg`: a 900 × 900 crop of the entryway hero with the whole framed print inside it.
- **Import:** into the public `wall-art-images` bucket with `import-repo-images` (commit `d450ebc`).
  - Every file was verified byte-identical over its public URL.
  - The square thumbnail is the /shop card, the order-email thumbnail and the checkout image for all twelve products.
- **Primary image:** the entryway hero for both. No other photo was substantially better.

| # | Literary | Editorial | Why |
|---|---|---|---|
| 01 entryway hero | ✓ primary | ✓ primary | |
| 02 framed product | ✓ | ✓ | |
| 03 family command center | ✗ | ✗ | AI-garbled text ("Family Scalendar", unreadable calendar entries, "Bchool Exeursion Slips"). It also shows an invented wall calendar that isn't our product, next to a brand that sells calendars. |
| 04 living room | ✓ | ✓ | |
| 05 artwork detail | ✓ | ✓ | Editorial: the frame reads darker brown than natural wood under the warm light. Recheck. |
| 06 natural wood frame | ✓ | ✓ | |
| 07 size comparison | ✗ | ✗ | Not to physical scale. The 24 × 36 should stand 2.25× the 12 × 16's height; measured on the images it's about 1.85× (Literary) and 2.0× (Editorial), so the large sizes look smaller than they are. The standard requires physical scale. |
| 08 children's bedroom | ✓ | ✓ | |
| 09 family gallery wall | ✓ | ✓ | |
| 10 product features | ✗ | ✓ | Literary claims "Carefully hand-crafted to last" and "Heavyweight, gallery-quality" paper, which aren't verified for a 200 gsm Gelato print. Editorial's four claims are all verified. |

## Asset problems (must be fixed before launch)
1. **No artwork yet.** No vector master exists for either edition, so no mockup can be checked against "the exact artwork" (standard → Artwork).
2. **The mockups look AI-generated.**
   - All 20 are 1152 × 928.
   - The lettering differs between photos of the same edition, and background text is garbled.
   - They show a concept, not a verified print. Once the masters exist, check every photo against them. Expect to remake the mockups from the real files.
3. **Literary "here.":** in several photos (05 and 06 most clearly) the italic **h** closes into a loop and reads as **"bere."** Choose a licensed italic whose h stays open, and confirm on the master.
4. **Paper colour:** the mockups show warm ivory paper. The product is white matte paper (`background: white`). If ivory is intended, it must be printed as a full-bleed ivory background (`full-bleed`), not implied by mockups.
5. **Resolution:** 1152 px wide is fine on the website, but below the 3000 × 2400 Etsy and 1000 × 1500 Pinterest formats in the standard. Etsy needs new exports.
6. **Missing for a complete gallery:** a true-scale size comparison, and (Literary) a features card without the unverified claims.

## Pinterest product metadata
- **Catalog feed:** generated automatically by `/pinterest-feed.csv` once a design is on sale. There are 12 rows, one per size, grouped `you-belong-here-framed` and `you-belong-here-editorial-framed`.
  - Title pattern: "You Belong Here Framed Wall Art, Literary Edition, Natural Wood Frame, 12 × 16 in".
  - `image_link`: the entryway hero, with the other photos as additional images.
  - Preview: `design/pinterest/you-belong-here/catalog-feed-preview.csv`. Shipping is blank there only because the preview ran without the live shipping rates.
- **Keyword candidates to research** (unverified, no volume claimed): "you belong here sign", "you belong here wall art", "entryway wall art", "family quote wall art", "welcome home print". Research Google and Pinterest intent separately before writing pins (PINTEREST_STRATEGY.md).
- **Pins:** wait for the real artwork mockups. Don't pin concept images.

## Production artwork (2026-12-03)
- **Received:** `artwork/wall-art/you-belong-here-{literary,editorial}/` at commit `fca9bf2`. Per size: a trim PDF, a bleed PDF and an SVG.
- **Checked:**
  - Metric trims (300 × 400 … 600 × 900 mm). Bleed PDFs are exactly trim + 8 mm, with the TrimBox at 4 mm.
  - Lettering is outlined: no text is drawn, and the only font is an unused, unembedded Times-Roman that ReportLab adds.
  - The ink sits at least 39 mm inside the trim on every side and size.
  - Warm near-black `#28251F` lettering on an ivory `#F5F0E6` background that covers the full bleed.
- **Masters:** the 12 bleed PDFs (plus the 12 SVGs as editable sources) are in the private `gelato-print-files` bucket. Each copy matches the repo file byte for byte (SHA-256, MD5, size) and is registered as its size's master.
- **Not imported:** the 12 trim-only PDFs are the same artwork without bleed, so they can't serve as masters for an ivory design.
- **Repo:** all 24 PDFs were removed from the branch tree. They are still public in Git history at `fca9bf2`, and on `main` until the branch is merged. The SVGs were removed from the tree too (2026-12-03); both are still in Git history.
- **Design changes:** both designs set to `background: full-bleed`. Copy corrected: ivory (not white), and the Editorial lettering is regular weight (not bold). Migration `20261225000000_shop_wall_art_ybh_artwork.sql`.
- **Production files:** `wall-art/<design>/production/<product>-v1.pdf`, one per size, all twelve unapproved.
  - Each is the master's own page placed 1:1: page = trim + 8 mm, TrimBox and BleedBox set, scale 1.
  - The source content stream is embedded unchanged, so no bleed is added twice.
- **Gelato previews:** 12 unpaid drafts, reference `preview-<product>-v1`, recipient "OMC Print Preview / DO NOT SHIP". All read back as draft / draft / draft with the right frame UID per size.
  - Gelato's renders show the ivory to the frame edge with no white border, and the same layout at every size.
  - Delete them in the Gelato dashboard after approval. Never convert them.
- **Mockups vs Gelato previews:** the layout, ivory and frame match. The AI letterforms only approximate the real fonts, worst in the 05 close-ups. The owner keeps all images as they are (decision 2026-12-03).

## Approval blockers found in the artwork
1. **Literary "here.":** the italic **h** is closed in the real artwork at every size, so it reads "bere." The Gelato previews show it the same way. Only the owner can decide whether it's acceptable or the italic gets changed; it wasn't changed here.
2. **Fonts:** the font names and licences aren't recorded anywhere (lettering is outlined, no metadata). Record the font and licence for each edition before sale (standard → Artwork).
3. **No PDF/X output intent:** accepted, as for the existing wall art.

## What remains before each edition can go live
1. ~~Final artwork~~ received; masters, production files and Gelato preview drafts done (above).
2. **Owner:** decide on the Literary "h", record font licences, then `/admin/wall-art` → each size → check the production preview → **Check & approve** (12 approvals). Approval points each mapping at its file.
3. Photos: the owner keeps the current gallery (decision 2026-12-03).
4. Merge this branch to `main`. That puts the PDF removal, `import-repo-masters` and the copy changes on `main`. The first merge was done 2026-12-03 (`6a6448d`).
5. `/admin/wall-art` → Sales → **Switch sales on**. It re-checks mappings, files and Gelato stock. The site sync then publishes the page, /shop card, sitemap entry and feed rows.
6. Live check (standard step 8): both pages, the /shop cards, one checkout per size, and the next availability run.
7. Etsy: not set up. It needs 3000 × 2400 images and is a separate owner decision.
