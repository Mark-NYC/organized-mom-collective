# Family House Rules: Etsy listing pack (not published)

Prepared 2026-12-01. **Do not publish until the owner approves samples.** Prices include US shipping, like the website. Etsy fees are higher than Stripe, so Etsy prices run about $10 to $25 above the website (margin table: `supabase/GELATO.md` → Family House Rules).

## Recommended variants (launch with canvas only)

Two Etsy variations, named exactly **Size** and **Canvas Depth** (the order import reads them by name):

* **Size** options: `8 × 24 in` and `12 × 36 in`.
* **Canvas Depth** options: `Slim (0.8 in)` and `Thick (1.6 in)`.

The import also accepts `8" x 24"`-style sizes and depths containing "slim" or "thick". Anything else is held for review.

| Canvas Depth | 8 × 24 in | 12 × 36 in |
| --- | --- | --- |
| Slim canvas (0.8 in) | $79 | $124 |
| Thick gallery canvas (1.6 in) | $99 | $154 |

Website prices (owner decision 2026-12-01): slim $69 / $109, thick $89 / $139, US shipping included. Etsy runs about $10–15 higher to cover Etsy's fees.

Wood prints stay disabled for future expansion (owner decision 2026-12-01).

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
> Choose your size and canvas depth, then fill in the five personalization boxes:
> 1. Color Combination: pick a number from the color chart photo (01 to 14)
> 2. Design Style: Modern Farmhouse, Timeless Serif or Modern Minimalist
> 3. Custom Heading: for example Our House Rules, In This Home or your own words (up to 28 characters). Leave it blank for "Our House Rules"
> 4. Family Name: just the name, for example Anderson. We add "The … Family"
> 5. Family Rules: one rule per line, 5 to 15 rules, up to 44 characters each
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
**Attributes:** Orientation: Vertical · Room: Entryway, Living room, Kitchen · Personalization: Yes (five questions, below) · Made to order · Materials: canvas, wood
**Processing time:** 3–5 business days. Shipping: 7–16 days total by UPS Ground, depending on the destination (Gelato residential quotes to six US regions, 2026-12-01). Set Etsy's delivery estimate to 2–3 weeks.

**Photos (10):** the eight lifestyle mockups (canvas first), a flat render of each design, and a detail of the canvas edge with the background wrap. Use real mockups only (docs/shop/HOUSE_RULES_MOCKUPS.md), never a generated "photo".

## Search terms covered (naturally, without stuffing)

personalized family house rules sign · custom family rules canvas · family rules wall art · personalized family values sign · family agreements wall art · family command center decor · custom family name wall art · family mission statement sign

## Personalization questions (Etsy multi-question personalization)

Set up exactly these five questions, in this order. The order import matches them **by question name**, so keep the names as written; changing one sends its orders to manual review.

| # | Question name | Type | Required | Options / limit |
| --- | --- | --- | --- | --- |
| 1 | `Color Combination` | Dropdown | Yes | The 14 options below, text exactly as shown |
| 2 | `Design Style` | Dropdown | Yes | `Modern Farmhouse`, `Timeless Serif`, `Modern Minimalist` |
| 3 | `Custom Heading` | Text | No | 28 characters (the builder's limit). Blank = "Our House Rules" |
| 4 | `Family Name` | Text | No | 22 characters. Blank = no family line |
| 5 | `Family Rules` | Text (multi-line) | Yes | One rule per line, 5–15 rules, 44 characters each. Set the largest character limit Etsy allows; 15 × 44 + line breaks is 674 |

Etsy limits I could not verify from here, because developers.etsy.com is blocked from the build environment: the exact per-question character maximum, whether a text answer keeps line breaks, and the dropdown option length. The import copes with each case. It decodes `<br>` and HTML entities, and holds rules typed on one line for review. **Place one test order before launch** and check the queue shows the answers exactly.

### Color combinations (central mapping: `supabase/functions/_shared/house-rules/etsy.ts`)

Each option maps to an existing builder color key. No new hex values exist anywhere in the Etsy code. Contrast is the builder's WCAG rule (≥ 4.5 : 1).

| Etsy option | Builder background (key, hex) | Builder lettering (key, hex) | Contrast |
| --- | --- | --- | --- |
| 01 Warm White + Soft Black | Warm white (`warm-white`, #F6F2EA) | Soft black (`black`, #1E1D1B) | 15.08 |
| 02 Warm White + Charcoal Gray | Warm white (`warm-white`, #F6F2EA) | Charcoal (`charcoal`, #3B3936) | 10.31 |
| 03 Warm White + Warm Brown | Warm white (`warm-white`, #F6F2EA) | Espresso (`espresso`, #4A3B30) | 9.60 |
| 04 Warm White + Olive Green | Warm white (`warm-white`, #F6F2EA) | Olive (`olive`, #4D5843) | 6.74 |
| 05 Warm White + Navy Blue | Warm white (`warm-white`, #F6F2EA) | Navy (`navy`, #2D394A) | 10.47 |
| 06 Soft Beige + Soft Black | Ivory (`ivory`, #F0E7D6) | Soft black (`black`, #1E1D1B) | 13.72 |
| 07 Soft Beige + Warm Brown | Ivory (`ivory`, #F0E7D6) | Espresso (`espresso`, #4A3B30) | 8.73 |
| 08 Light Linen + Charcoal Gray | Linen (`linen`, #E5DDD0) | Charcoal (`charcoal`, #3B3936) | 8.54 |
| 09 Soft Sage + Olive Green | Soft sage (`sage`, #D7DDCD) | Olive (`olive`, #4D5843) | 5.41 |
| 10 Warm Taupe + Soft Black | Greige (`greige`, #CDC4B6) | Soft black (`black`, #1E1D1B) | 9.76 |
| 11 Warm Taupe + Warm Brown | Greige (`greige`, #CDC4B6) | Espresso (`espresso`, #4A3B30) | 6.21 |
| 12 Charcoal + Warm White | Charcoal (`charcoal`, #302F2C) | Warm white (`white`, #FAF7F1) | 12.52 |
| 13 Espresso + Warm White | Espresso (`espresso`, #3A2F28) | Warm white (`white`, #FAF7F1) | 12.14 |
| 14 Charcoal + Soft Beige | Charcoal (`charcoal`, #302F2C) | Cream (`cream`, #F1E8D8) | 11.01 |

Owner decisions 2026-12-01, where Etsy's names differ from the builder's: **Soft Beige** background = Ivory, **Warm Taupe** = Greige, **Warm Brown** lettering = Espresso, **Soft Beige** lettering = Cream. The other Etsy names are the builder's colors with a fuller name: Light Linen = Linen, Charcoal Gray = Charcoal (lettering), Olive Green = Olive, Navy Blue = Navy.

**Color chart photo:** `design/etsy/house-rules/etsy-color-combinations-3000x2400.png` (JPG beside it), 3000 × 2400 px. Regenerate it with `node --experimental-strip-types scripts/render-house-rules-etsy-colors.mjs`. The script draws each tile with the builder's layout engine and fonts. It fails if any label differs from the Etsy option text, a font doesn't load, or the mapping fails the contrast check.

## Fulfilling Etsy orders: the review queue (owner approval required)

On `/admin/house-rules` → **Etsy orders**:

1. **Import paid Etsy orders.** Reads paid, unshipped receipts through the shop connection on `/admin/etsy` (read-only; nothing changes on Etsy). Each house-rules transaction is queued **once**: the Etsy transaction id is the primary key, so re-importing never duplicates.
   * **Ready**: every answer maps to the builder, passes its limits, fits on the sign with the real fonts, and ships to a complete US address.
   * **Held for review**: anything missing, invalid or unrecognized, with the reasons listed. That covers an unknown color or style, a size or depth that isn't offered, fewer than 5 or more than 15 rules, text over the limits or with characters the fonts can't print, a design that doesn't fit, a non-US address, or an old single-box personalization.
2. **Review.** Each order shows what the buyer chose on Etsy, the problems, a "Check" list of any changes to their text (typed list numbers removed, "The Smith Family" shortened to "Smith", blank heading), the builder configuration, a live preview drawn by the builder's own layout engine, and **Print-ready PDF**, which renders the exact file Gelato will get.
3. **Correct** a held order with **Correct in the editor**. The design and address load into the editor above. **Save correction** re-runs every check; nothing is sent.
4. **Approve: create Gelato draft.** You must tick the print-spec box. This renders the file, claims the order atomically and creates **one unpaid Gelato draft**, referenced `omc-etsy-tx-<transaction id>`. A second click, a second tab or a re-import is refused, and so is an Etsy order already entered by hand (by order number). The reverse also holds: manual entry refuses a receipt the queue already drafted.
5. Convert the draft in Gelato after checking its file preview. Gelato's contact email on the draft is the shop's support address, because Etsy doesn't share buyers' emails.

**Set aside** removes an order from the queue without sending anything.

## Fulfilling Etsy orders by hand (fallback, e.g. old single-box personalization)

For each Etsy order:

1. Open `/admin/house-rules` → **Proof, sample or Etsy order**.
2. Enter the buyer's design: design, heading, family name, rules one per line, colors, material and size.
3. **Download proof PDF** and check it. If the listing promises a proof, send the PDF to the buyer through Etsy messages.
4. Enter the **Etsy order number** and the buyer's US shipping address, tick the print-spec box, and choose **Create Etsy order draft in Gelato**.
5. Open the draft in Gelato, check the file preview and convert it to an order.

Guards:

* Each Etsy order number can create **one** Gelato draft only. A second attempt is refused (`duplicate_etsy_order`), and a unique database index backs this up, even for simultaneous clicks.
* The Gelato reference is `omc-etsy-<order number>`, so you can find it in Gelato.
* Etsy orders are listed under "Samples and Etsy orders" with their number and status.

The file is produced by the same renderer and checks as website orders. Etsy collects the payment; nothing on the website charges the buyer.
