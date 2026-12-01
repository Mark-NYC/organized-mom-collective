# Family House Rules: Etsy listing pack (not published)

Prepared 2026-12-01. **Do not publish until the owner approves samples.** Prices include US shipping, like the website. Etsy fees are higher than Stripe, so Etsy prices run about $10 to $25 above the website (margin table: `supabase/GELATO.md` → Family House Rules).

## Recommended variants (launch with canvas only)

Etsy allows two variation axes: **Material** and **Size**.

| Material | 8 × 24 in | 12 × 36 in |
| --- | --- | --- |
| Slim canvas (0.8 in) | $79 | $124 |
| Thick gallery canvas (1.6 in) | $89 | $139 |

Hold wood prints back. With shipping, Gelato's wood costs $69 to $124, and the margin on the 20 mm board drops to about 35%. Add wood later, once canvas sells: 10 mm at $134 / $179, 20 mm at $169 / $224.

## Listing 1: main listing (canvas)

**Title (≤140 characters)**
Personalized Family House Rules Sign, Custom Family Rules Canvas, Tall Entryway Wall Art, Family Name Sign, Modern Farmhouse Decor

**Alternate titles to A/B test**
* Custom House Rules Canvas, Personalized Family Values Sign, 8x24 or 12x36 Tall Wall Art for Hallway, Family Command Center Decor
* Family Agreements Wall Art, Personalized House Rules Sign with Family Name, Minimalist or Farmhouse Canvas, Housewarming Gift

**Description**

> Your family's own house rules, designed by you and printed on a tall canvas.
>
> Choose up to 15 rules (we'll start you with ten favorites like "Be kind," "Keep your word" and "Leave things better"), add your family name, and pick one of three designs:
>
> • Modern Farmhouse: spaced capitals, a thin line and a handwritten family name
> • Timeless Serif: an elegant serif with a fine double border
> • Modern Minimalist: clean, left-aligned, numbered rules
>
> HOW TO PERSONALIZE
> In the personalization box, tell us:
> 1. Design (Farmhouse, Serif or Minimalist)
> 2. Heading (Our House Rules, The [Name] Family, In This Home, Our Family Agreements, Our Family Values, What Matters to Us, or your own)
> 3. Family name (optional)
> 4. Your rules, in order (5 to 15, up to 44 characters each)
> 5. Background and lettering color (optional)
>
> Prefer to see it first? Design yours with a live preview at organizedmomcollective.com/family-house-rules, then paste your rules here.
>
> We send a digital proof before printing if anything needs adjusting to fit.
>
> DETAILS
> • Sizes: 8 × 24 in or 12 × 36 in, portrait
> • Gallery-wrapped canvas on an FSC wood frame, slim 0.8 in or thick 1.6 in deep
> • Your background color wraps around the edges; all lettering stays on the front
> • Arrives ready to hang with a mounting kit. No frame needed.
> • Printed to order in the US. Shipping included.
>
> MAKE IT A FAMILY PROJECT
> House rules stick when everyone helps write them. Bring the list to a family meeting, ask each person for one rule, and agree on the final list together.

The "digital proof" line is a **decision for the owner**: keep it only if you will send proofs for Etsy orders. That is easy with **Download proof PDF** on `/admin/house-rules`.

**Tags (13, each 20 characters or fewer)**
`house rules sign` · `family rules sign` · `family rules canvas` · `custom house rules` · `family name sign` · `family values sign` · `entryway wall art` · `farmhouse wall decor` · `command center decor` · `tall canvas art` · `housewarming gift` · `family agreements` · `personalized canvas`

**Category:** Home & Living › Home Décor › Wall Décor › Wall Hangings (or Art & Collectibles › Prints › Giclée, whichever Etsy suggests for canvas)
**Attributes:** Orientation: Vertical · Room: Entryway, Living room, Kitchen · Personalization: Yes (character limit 1024) · Made to order · Materials: canvas, wood
**Processing time:** 3–5 business days. Shipping: about 7–11 days by UPS Ground (Gelato US quotes, 2026-12-01). Shown to buyers as 1–2 weeks.

**Photos (10):** the eight lifestyle mockups (canvas first), a flat render of each design, and a detail of the canvas edge with the background wrap. Use real mockups only (docs/shop/HOUSE_RULES_MOCKUPS.md), never a generated "photo".

## Search terms covered (naturally, without stuffing)

personalized family house rules sign · custom family rules canvas · family rules wall art · personalized family values sign · family agreements wall art · family command center decor · custom family name wall art · family mission statement sign

## Fulfilling Etsy orders

Etsy orders don't reach the website checkout. Until an Etsy integration exists, enter the buyer's design and address on `/admin/house-rules` and create the Gelato draft there. It records the draft as a sample, and the file is identical to a website order. The owner needs to decide whether this manual path is acceptable or whether to build an Etsy order import (the read-only Etsy connection is at `/admin/etsy`).
