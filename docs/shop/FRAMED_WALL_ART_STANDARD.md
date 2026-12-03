# OMC framed wall art standard

Research consolidated 2026-12-03. This is a reusable design and launch reference, not a live catalog or authorization to enable sales. Existing implementation and verified product mappings remain authoritative.

## Product family
Reuse the existing Family Definition natural wood framed poster: 12 mm wide × 22 mm deep, plexiglass, 200 gsm uncoated matte paper, portrait, no mat. Do not substitute the distinct premium oak frame (20 × 20 mm). Preserve existing assembly configuration; verify actual assembly with the product UID and draft before promising ready-to-hang. Gelato distinguishes mounted and unmounted products.

## Standard candidate size ladder
Prefer existing variants rather than new SKU research for every artwork.

| US label | Metric trim mm | Existing website price USD | Evidence |
|---|---|---:|---|
| 12 × 16 | 300 × 400 | 79.99 | Family Definition, API verified Dec 1 |
| 12 × 18 | 300 × 450 | 84.99 | Heaven listing code; exact UID, cost and availability require verification |
| 16 × 20 | 400 × 500 | 99.99 | Family Definition, API verified Dec 1 |
| 18 × 24 | 450 × 600 | 119.99 | Family Definition, API verified Dec 1 |
| 24 × 32 | 600 × 800 | 159.99 | Family Definition, API verified Dec 1 |
| 24 × 36 | 600 × 900 | 189.99 | Heaven listing code; exact UID, cost and availability require verification |

Default recommendation: 12 × 16 for accessible starting price; 18 × 24 for lifestyle hero. These are hypotheses, not sales rankings. Gelato identifies 12 × 16, 20 × 28 and 28 × 40 as popular formats. Consider 8 × 12 or 20 × 28 only after exact product/stock/landed-cost verification and demand testing.

## Verified historical economics
From supabase/GELATO.md, Dec 1 US catalog and residential quotes. USD; shipping included in site price. Landed cost includes $0.40 surcharge. Contribution after Stripe 2.9% + $0.30 and Stripe Tax 0.5%, before advertising, returns, overhead.

| Size | Product | Ground | Landed | Site | Contribution |
|---|---:|---:|---:|---:|---:|
| 12x16 | 36.54 | 13.90 | 50.84 | 79.99 | 26.13 |
| 16x20 | 44.15 | 21.90 | 66.45 | 99.99 | 29.84 |
| 18x24 | 51.77 | 21.90 | 74.07 | 119.99 | 41.54 |
| 24x32 | 75.54 | 29.90 | 105.84 | 159.99 | 48.41 |

Ground commercial quotes may not be usable for residential addresses; verify actual draft shipping. Refresh catalog, stock, residential shipping and surcharges before launch or repricing. Do not treat historic costs as live. Target roughly 30% contribution before marketing; owner approval for exceptions.

## Product mapping
Canonical existing mapping: supabase/functions/_shared/wall-art/products.ts. Four Family Definition UIDs use the verified pattern `framed_poster_{metric-first-size}_natural-wood_wood_w12xt22-mm_plexiglass_{metric-first-size}_200-gsm-80lb-uncoated_4-0_ver`. Do not infer new UIDs or swap metric-first and inch-first variants: inch-first twins were unsupported in US. Verify exact UID, activation, US support, US-CA stock, quote and assembly. Existing admin mapping and size-only lookup are Family Definition-specific; multi-design expansion needs explicit product-group scoping, unique SKUs and tests to prevent cross-design fulfillment.

## Artwork
- Use licensed real fonts and retain license provenance. Check phrase rights before sale.
- Editable vector master per aspect ratio; optical layout per size, no stretching.
- Exact verified metric trim; 4 mm bleed each side, minimum 4 mm trim safe area; frame hides about 4–5 mm. Prefer generous design margins.
- PDF/X-4 with GRACoL 2006 output intent per Gelato; embedded or outlined fonts; raster elements 150–300 dpi at actual size (target 300); no crop marks. Verify conformance rather than assuming an SVG export is PDF/X-4.
- Reuse existing buildProductionPdf and private storage workflow only after checking it handles new masters and backgrounds correctly. Verify full bleed, boxes, outlines, file hashes and rendered previews. Never overwrite approved masters.
- Mockups must use exact artwork, accurate frame profile, physical scale, no mat. Website shop square preview, Etsy 3000×2400, Pinterest 1000×1500 are proposed marketing formats, not print dimensions.

## Listing and fulfillment
Reuse ProductListing and ProductGallery, generic checkout, existing availability safeguards and manual unpaid Gelato draft approval. See src/pages/family-definition-print.astro, src/pages/heaven-is-our-home-print.astro, src/data/family-definition.ts, supabase/GELATO.md and tests/wall-art.test.ts. New products require unique group-aware mappings, database/catalog agreement, private approved production files, price/stock verification, shop placement, mobile checkout tests and draft preview checks. No automatic order conversion. Do not activate before checks pass.

## Sources
- https://support.gelato.com/en/articles/8996196-premium-wood-frames
- https://www.gelato.com/custom/bestsellers/premium-matte-paper-wooden-framed-poster
- https://support.gelato.com/en/articles/8996200-start-selling-posters-and-framed-posters
- https://support.gelato.com/en/articles/9820203-how-do-i-assign-products-to-gelato-shipping-profiles
- https://support.gelato.com/en/articles/8996362-what-product-formats-and-dimensions-do-you-support
- https://support.gelato.com/en/articles/8996349-what-are-the-design-requirements-for-pdf-uploads
- https://support.gelato.com/en/articles/8996102-how-can-i-map-my-skus-to-gelato-product-uids
