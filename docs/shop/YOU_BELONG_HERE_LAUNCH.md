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

## What remains before each edition can go live
1. Final artwork: licensed fonts, one vector PDF master per size (or per aspect, laid out per size), white or full-bleed decided.
2. `/admin/wall-art` → Masters → upload. Then Build production file → Gelato preview draft → **Check & approve**. This is the owner's step.
3. Replace or recheck the photos against the approved artwork (problems 2–6 above) and re-import them.
4. Merge this branch to `main`, so the website template's square cards and edition links and the deployed import action are on `main`.
5. `/admin/wall-art` → Sales → **Switch sales on**. It re-checks mappings, files and Gelato stock. The site sync then publishes the page, /shop card, sitemap entry and feed rows.
6. Live check (standard step 8): both pages, the /shop cards, one checkout per size, and the next availability run.
7. Etsy: not set up. It needs 3000 × 2400 images and is a separate owner decision.
