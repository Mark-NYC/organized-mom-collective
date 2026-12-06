# Together Since: personalized framed print

Personalized wedding and anniversary print: two names in Barokah Signature, the date and an optional heading in
Cormorant Garamond, and the approved intertwined double heart. Landscape 4:3, five colorways, two sizes, natural
wood frame. Built 2026-12-06 on the same pipeline as Our Children: no separate fulfillment system.

Page `/together-since` · checkout `/checkout/together-since` · owner tools `/admin/together-since`
(Edge Function `shop-together-since-admin`) · public checkout `shop-together-since-checkout` · Etsy listing
[4633692483](https://www.etsy.com/listing/4633692483) · migration `20261230000000_shop_together_since.sql`.

## What the customer chooses
- Two names, up to 30 characters each: letters with accents, spaces, hyphens, apostrophes, periods. `&` is not
  allowed inside a name (the artwork adds it). Straight apostrophes become ’, accents are NFC-normalized.
- The date, printed `MM . DD . YYYY` (1900–2099, leap years checked).
- An optional heading up to 35 characters, printed in capitals. Blank means **Together Since**.
- Colorway and size:

| Colorway | Code | Paper | Ink |
|---|---|---|---|
| Ivory & Ink | IV | `#f2eadb` | `#25211d` |
| Black & White | BW | `#ffffff` | `#000000` |
| Rust & Butter | RU | `#934f3b` | `#f9e7a3` |
| Olive & Cream | OL | `#4c5135` | `#f7ecd5` |
| Oxblood & Blush | OX | `#582832` | `#f7d6cc` |

A character a font can't draw (Barokah lacks Ś ś Ż ż Ć ć Ń ń Ę ę Ą ą Č č Ř ř Ő ő Ű ű Þ þ) is refused with
the character named, never substituted.

## One engine for preview, proof and print
`supabase/functions/_shared/together-since/`:

| File | Holds |
|---|---|
| `design.ts` | Colorways, sizes, UIDs, prices, SKUs, validation, Etsy text parser |
| `layout.ts` | The approved generator layout (1600 × 1200 design space, the same fit boxes, letter-spacing and heart transform) turned into glyph outlines. It reproduces Chromium's SVG text measurement (≤ 0.05 mm difference). |
| `pdf.ts` | The same shapes in a vector PDF: page = trim + 4 mm bleed, TrimBox at 4 mm, no fonts, no images |
| `etsy.ts` | Listing check, label reading, transaction → variant + personalization |
| `admin-handler.ts`, `checkout-handler.ts`, `fonts.ts` | Edge Function logic; fonts are fetched from this site and checksum-verified |

The browser (`src/lib/together-since.ts`) loads the same two font files from `/fonts/` with the same checksums
and draws with `layout.ts`: the preview is the print file. No font, no preview, no ordering.

The design scales uniformly with the frame (4:3 trim, 4:3 design). Long names shrink to fit (down to 13 % of
the base size). Minimum ink clearance from the trim edge is 9 mm; the 16 × 12 default has 31 mm.

## Sizes, Gelato and prices (verified 2026-12-06)
Both are the standard natural wood framed poster's **landscape (`_hor`)** twins: activated, Orientation `hor`,
US-supported, in stock in US-CA, 200 gsm (80 lb) uncoated, plexiglass, 12 × 22 mm frame, no mat.

| Size | Variant | Product UID | Trim | Print file | Product | Ship (cheapest ground) | Landed (+$0.40) | Site & Etsy price | Site contribution |
|---|---|---|---|---|---:|---:|---:|---:|---:|
| 16 × 12 | `wood-16x12` | `framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_hor` | 400 × 300 mm | 408 × 308 mm | 36.54 | 13.90 USPS Ground Advantage | 50.84 | **69.99** | 16.47 (23.5 %) |
| 24 × 18 | `wood-24x18` | `framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_hor` | 600 × 450 mm | 608 × 458 mm | 51.77 | 21.90 UPS Ground Commercial | 74.07 | **109.99** | 31.88 (29.0 %) |

**Prices follow the live Etsy listing** so the site never charges more than Etsy for the same print. They are
below the wall art ladder ($79.99 / $119.99) and below the 30 % target, above the 15 % floor. Raising them is
an owner decision: change Etsy first, then
`update shop_product_variants set price_cents = 7999 where variant_key = 'wood-16x12' and product_id = (select id from shop_products where slug = 'together-since');`
and the same `SIZES` price in `design.ts` (tests pin it).

## Etsy listing 4633692483 (registered 2026-12-06)
One combined **Size & Color** property (513), ten offerings, quantity 999 each, required personalization text box
(question 1463215740702, 256 characters) with the instructions
"Enter both names, date (MM/DD/YYYY), and optional heading. Example: James & Elizabeth, 06/14/2014, Together Since."

| Label on Etsy | SKU | Product ID | Offering ID | Value ID | Price |
|---|---|---|---|---|---:|
| 16x12 Ivory & Ink | TS-1612-IV | 36299253363 | 36452423229 | 1539540558526 | 69.99 |
| 16x12 Black & White | TS-1612-BW | 36680019114 | 36611229884 | 1540784820277 | 69.99 |
| 16x12 Rust & Butter | TS-1612-RU | 36680019112 | 36611229882 | 1540784820351 | 69.99 |
| 16x12 Olive & Cream | TS-1612-OL | 36299253361 | 36452423019 | 1540784820421 | 69.99 |
| 16x12 Oxblood/Blush | TS-1612-OX | 36299253359 | 36611229880 | 1539540558980 | 69.99 |
| 24x18 Ivory & Ink | TS-2418-IV | 36680019110 | 36611229878 | 1540784820673 | 109.99 |
| 24x18 Black & White | TS-2418-BW | 36299253357 | 36452423017 | 1540784820739 | 109.99 |
| 24x18 Rust & Butter | TS-2418-RU | 36299253355 | 36452423015 | 1540784820817 | 109.99 |
| 24x18 Olive & Cream | TS-2418-OL | 36680019108 | 36452423013 | 1539540559246 | 109.99 |
| 24x18 Oxblood/Blush | TS-2418-OX | 36299253353 | 36611229876 | 1540784820949 | 109.99 |

Every live SKU equals the proposed SKU. The check passed with no problems or warnings, read-only (nothing on Etsy
was changed). Re-run it from `/admin/together-since` → *Verify and register Etsy listing* after any listing edit.
A transaction resolves by its variation value **and** must agree with the product ID and SKU, scoped to this
listing only; size alone is never used.

### Personalization parsing
Commas, semicolons or line breaks between parts; `&`, `and` or `+` between names (or the names as two parts);
dates as `M/D/YYYY` with `/`, `-` or `.`, ISO, or written ("June 14, 2014"); labels such as "Names:" are ignored.
Held for review, never guessed: a two-digit year, a day-first date (14/06/2014), an invalid date, more than one
date, no date, three names, not exactly two names, two possible headings, missing or duplicate answers, and any
SKU/product mismatch. A held order needs the owner's correction in `/admin/together-since` before approval.

## Orders
- **Website:** `/together-since` → `/checkout/together-since` → `shop-together-since-checkout` re-validates,
  lays it out with the print fonts, re-checks Gelato and calls `shop_create_personalized_order` with the variant
  only (the price comes from the database). The line guard refuses a Together Since line without a variant,
  personalization and `together-since-v<n>`. Paid orders appear in `/admin/together-since`; *Create unpaid
  Gelato draft* renders the PDF, claims the order once (`shop_gelato_claim`) and creates one draft.
- **Etsy:** *Import Etsy orders* stores each transaction once (primary key = transaction ID). *Approve unpaid
  draft* re-checks Gelato stock and the Etsy receipt, renders the PDF, claims the reviewed revision once
  (`shop_etsy_together_since_claim`) and creates one draft, reference `omc-etsy-together-since-<transaction>`.
- Drafts are never paid or submitted by the code. The owner confirms them in Gelato.
- Availability: `omc-together-since-availability` (pg_cron, 37 min past every third hour) refreshes Gelato
  stock; a size Gelato can't make stops selling on its own.

## Preview drafts (2026-12-06, `together-since-v1`)
Ten unpaid drafts, one per size × colorway, to the "OMC Print Preview / DO NOT SHIP" placeholder. Gelato reports
each as orderType, fulfillment and financial status `draft`. The print files Gelato received are 408 × 308 mm
and 608 × 458 mm with the TrimBox at 4 mm, vector outlines only (no font objects).

| Size | Colorway | Names · date · heading | Gelato draft |
|---|---|---|---|
| 16 × 12 | Ivory & Ink | James & Elizabeth · 2014-06-14 · Together Since | 143fba70-9ee4-4a67-9da6-795b888565b1 |
| 16 × 12 | Black & White | Mary-Elizabeth & Christopher-James · 2020-02-29 · Together Since | c946d7aa-cfe0-4c48-b06a-7678df9d094f |
| 16 × 12 | Rust & Butter | Zoë & Renée · 1999-10-02 · Forever Yours | a3a8646c-6673-472b-8f88-21f1482d36b7 |
| 16 × 12 | Olive & Cream | Siobhán & D’Angelo · 2008-08-08 · Together Since | 2a161f4f-8002-4588-afd4-df3ab354c456 |
| 16 × 12 | Oxblood & Blush | Bo & Al · 2023-12-31 · Our Story Began | bd7eb5cc-c5ad-45bd-99db-763855fb7f37 |
| 24 × 18 | Ivory & Ink | Bartholomew & Anastasia · 1987-05-23 · Together Since | 6d532ba6-827a-4344-afa2-6daf7b6f58d7 |
| 24 × 18 | Black & White | José Ramón & Ana Lucía · 2016-04-09 · Married | e20df978-ae41-443e-8ca1-ad315fa68678 |
| 24 × 18 | Rust & Butter | Wolfgang Amadeus & Anna-Sophia · 2001-09-15 · Together Since | 03dd3829-44a6-47bc-88eb-20b340a01464 |
| 24 × 18 | Olive & Cream | Michael & Sarah · 2024-02-29 · Est. | 4b20dc57-cc1c-4cfd-a2b8-63f8494bf941 |
| 24 × 18 | Oxblood & Blush | Jean-Baptiste & Marie-Claire · 1975-07-04 · Together Since | 95b86ffa-c40d-4848-8131-c0e4d996a401 |

Contact sheets: `design/together-since/contact-flat.png` (the PDFs Gelato received) and
`design/together-since/contact-framed.png` (Gelato's framed previews). To remove the drafts from Gelato:
`delete-preview-drafts` (deletes only while Gelato still reports them as drafts).

## Listing images
`public/images/shop/together-since/` (README there). The gallery shows every numbered file in order; `/shop`
uses `2.webp`. The owner removed the PNG export buttons from the public listing (2026-12-06); they live on
`/admin/together-since` → *Artwork export*.

## Switching sales on and off
On (done 2026-12-06 after the checks above):
`update shop_product_variants set enabled = true where product_id = (select id from shop_products where slug = 'together-since');`
`update shop_products set active = true, stock = 500000 where slug = 'together-since';` (no real cap, as for
the other made-to-order wall art; max 3 per order). Off: `update shop_products set active = false where slug = 'together-since';`
