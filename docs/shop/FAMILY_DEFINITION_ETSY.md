# Family Definition framed wall art: Etsy listing pack and order integration

Prepared 2026-12-01. This is a **new, separate physical listing**. The existing digital download listing
([1045453719](https://www.etsy.com/listing/1045453719/), "Quotes About Life, Family Wall Quote", $3.50) stays exactly as it is:
nothing here edits, converts or registers it, and the order tools refuse to register it (`not_a_physical_listing`).

## Why the listing is created by hand

The shop's Etsy connection (`/admin/etsy`) holds **read-only** scopes: `shops_r`, `listings_r`, `transactions_r`
(checked live on 2026-12-01 with the `etsy-auth` action). Creating or editing a listing needs `listings_w`, which
was deliberately not granted (owner decision 2026-12-01, same as Family House Rules). So our tools do everything the
read scopes allow: they **read and check** your listing against our mapping, and **import paid orders** into a review
queue that creates unpaid Gelato drafts. You create the listing in Etsy with the content below.

## Listing content

**Title** (132 of 140 characters)

Family Definition Framed Wall Art, Natural Wood Frame Family Quote Print, Black and White Typography Sign, Housewarming Gift for Mom

**Description**

> A framed reminder that the richest parts of life are the people we share it with.
>
> "I have learned that it is not 'the what' in my life that makes me rich. It's 'the who' and the memories I have with them."
>
> THIS IS A PHYSICAL FRAMED PRINT, shipped to your door. Looking for the printable file instead? That's a separate digital download listing in our shop.
>
> WHAT YOU RECEIVE
> • The family definition print on 200 gsm matte paper
> • Natural wood frame, 12 mm (about ½ in) wide, with a protective plexiglass front
> • Portrait orientation, ready to display
> • Natural wood is the only frame color available
>
> SIZES (paper size; the frame adds about ½ in on every side)
> • 12 x 16 in (30 x 40 cm)
> • 16 x 20 in (40 x 50 cm)
> • 18 x 24 in (45 x 60 cm)
> • 24 x 32 in (60 x 80 cm)
>
> MADE TO ORDER
> Each print is printed and framed to order by our US production partner and ships free within the US. Most orders arrive within 1 to 2 weeks.
>
> If your print arrives damaged, message us with a photo and we'll replace it or refund you. You won't need to send it back.
>
> Plants and decor in photos are not included.

**Tags** (13, each ≤ 20 characters)

`family quote print` · `framed family sign` · `family wall art` · `framed quote art` · `family definition` · `wood framed print` · `quote wall decor` · `family gift` · `housewarming gift` · `gift for mom` · `entryway wall decor` · `minimalist wall art` · `family room decor`

**Materials:** paper, wood, plexiglass

## Category, attributes and details

* **Category:** Art & Collectibles → Prints (choose the physical print category Etsy offers when you type "framed print"; not "Digital Prints").
* **Attributes:** Framing: Framed · Orientation: Vertical · Subject: Words & quotes (or Typography) · Primary color: Black · Secondary color: White · Room: Living room, Entryway, Bedroom.
* **Type:** Physical item. **Who made it:** I did (your design, printed by a production partner). **What is it:** A finished product. **When made:** Made to order.
* **Production partner:** Gelato (Shop Manager → Settings → Production partners; describe as "Printing and framing"). Etsy requires this for items you design and a partner produces.
* **Personalization:** off. **Quantity:** keep it low (for example 2 per size) to mirror the website's sales cap.

## Variation: Size (one variation only)

Name the variation **Size**, and set the price and SKU per option. The order import reads the **SKU first**, then the Size text, so keep both exactly as below.

| Size option | SKU | Etsy price | Gelato Product UID | Production file (private) |
| --- | --- | --- | --- | --- |
| `12 x 16 in` | `OMC-FD-WOOD-12X16` | $89.99 | `framed_poster_300x400-mm-12x16-inch_natural-wood_wood_w12xt22-mm_plexiglass_300x400-mm-12x16-inch_200-gsm-80lb-uncoated_4-0_ver` | `family-definition/production/family-definition-wood-12x16-v1.pdf` |
| `16 x 20 in` | `OMC-FD-WOOD-16X20` | $114.99 | `framed_poster_400x500-mm-16x20-inch_natural-wood_wood_w12xt22-mm_plexiglass_400x500-mm-16x20-inch_200-gsm-80lb-uncoated_4-0_ver` | `family-definition/production/family-definition-wood-16x20-v1.pdf` |
| `18 x 24 in` | `OMC-FD-WOOD-18X24` | $134.99 | `framed_poster_450x600-mm-18x24-inch_natural-wood_wood_w12xt22-mm_plexiglass_450x600-mm-18x24-inch_200-gsm-80lb-uncoated_4-0_ver` | `family-definition/production/family-definition-wood-18x24-v1.pdf` |
| `24 x 32 in` | `OMC-FD-WOOD-24X32` | $179.99 | `framed_poster_600x800-mm-24x32-inch_natural-wood_wood_w12xt22-mm_plexiglass_600x800-mm-24x32-inch_200-gsm-80lb-uncoated_4-0_ver` | `family-definition/production/family-definition-wood-24x32-v1.pdf` |

The mapping lives in one place: `supabase/functions/_shared/wall-art/products.ts`. Don't add a frame-color variation; an order whose variations mention a frame other than natural wood is held for review.

## Shipping and processing profiles

* **Shipping profile:** a new profile, e.g. "Gelato framed art, US free". Destination **United States only**, **free shipping**. Don't offer other countries: our fulfillment and pricing are US-only.
* **Processing time:** 2–5 business days. **Delivery estimate:** Gelato's quotes to six US residential regions (2026-12-01) gave 6–14 days from order to delivery; set Etsy's transit to 3–9 business days.
* **Returns:** keep your current Etsy return settings. Damaged or incorrect items get a free replacement or refund (docs/operations/CUSTOMER_SUPPORT.md).

## Photos (use only real photos of this design, natural wood only)

1. `public/images/products/il_1588xN.3248050317_849k.webp`: the natural wood frame (main photo).
2. `public/images/products/il_1588xN.3233244460_j1pz.webp`: design detail, shown unframed.

Do **not** use the black-frame, white-frame or matted-frame photos from the digital listing (`…3280924025_rlbz`, `…3233233910_czh4`, `…3229366247_hpz0`): those frames aren't sold. A size-comparison image or a real photo of a delivered sample would be the best additions; never a generated "photo".

## After you publish: register it, then run orders

1. `/admin/wall-art` → **Etsy orders** → enter the new listing's ID → **Register and check**. It reads the listing (read-only) and refuses to register unless every product maps to one of the four sizes. Warnings show SKUs or prices that differ from the table above.
2. When an order arrives: **Import paid Etsy orders**. Each Etsy transaction is queued once (the transaction id is the primary key). Ready = size recognized, quantity ≤ 5, complete US address.
3. Tick the review box and **Approve: create draft**. The tool re-reads the order on Etsy first and refuses a canceled, refunded or already-shipped order, then creates **one** unpaid Gelato draft per transaction, ever, referenced `omc-etsy-tx-<transaction id>`, with the buyer's quantity and the private production file.
4. In Gelato → Orders → Drafts: check the preview and price, then convert it. Add the tracking number to the Etsy order when it ships (the tools can't write to Etsy).

Cancellations: an Etsy order canceled **before** approval is set aside automatically on the next import (or refused at approval). Canceled **after** a draft exists: delete the draft in Gelato (or cancel the Gelato order if already converted).

## Etsy profitability (2026-12-01)

Costs verified with Gelato's API on 2026-12-01: catalog product price, plus the cheapest ground method Gelato quoted to six US residential addresses, plus a $0.40 allowance for the surcharge seen on earlier quotes. Etsy fees: 6.5 % transaction + 3 % + $0.25 processing + $0.20 listing (published fee schedule; confirm in Shop Manager → Finances). Offsite Ads: 15 % when a sale comes from one.

| Size | Gelato product | Ground shipping | Landed | Etsy price | Etsy fees | Net | Margin | Net with Offsite Ads |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12 × 16 | 36.54 | 13.90 | 50.84 | $89.99 | 9.00 | 30.15 | 33.5 % | 16.65 (18.5 %) |
| 16 × 20 | 44.15 | 21.90 | 66.45 | $114.99 | 11.37 | 37.17 | 32.3 % | 19.92 (17.3 %) |
| 18 × 24 | 51.77 | 21.90 | 74.07 | $134.99 | 13.27 | 47.65 | 35.3 % | 27.40 (20.3 %) |
| 24 × 32 | 75.54 | 29.90 | 105.84 | $179.99 | 17.55 | 56.60 | 31.4 % | 29.60 (16.4 %) |

Risk: for 24 × 32 Gelato quoted only "UPS Ground Commercial" ($29.90) to all six residential addresses. If a residential delivery ever needs the next method (UPS 3 Day Select, $37.87–$50.63), the net drops by up to $20.73. Check the first real 24 × 32 draft's shipping charge.
