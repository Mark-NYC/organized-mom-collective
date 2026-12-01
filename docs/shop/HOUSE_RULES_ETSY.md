# Family House Rules: Etsy listing pack and order integration

Prepared 2026-12-01. **The owner creates and publishes the listing by hand in Etsy (decision 2026-12-01); our tools only read Etsy.** Listing images: `assets/etsy/family-house-rules/` (owner-supplied), plus the builder-generated color chart `design/etsy/house-rules/etsy-color-combinations-3000x2400.jpg`. **Do not publish until the owner approves samples.** Prices include US shipping, like the website. Etsy fees are higher than Stripe, so Etsy prices run about $10 to $25 above the website (margin table: `supabase/GELATO.md` → Family House Rules).

## Recommended variants (launch with canvas only)

Two Etsy variations, named exactly **Size** and **Canvas Depth** (the order import reads them by name):

* **Size** options: `8 x 24 in` and `12 x 36 in`.
* **Canvas Depth** options: `Slim 0.8 in` and `Thick 1.6 in`. Etsy doesn't allow parentheses in variation values.

The import also accepts `8" x 24"` or `8 × 24`-style sizes and any depth containing "slim" or "thick". Anything else is held for review. Suggested SKUs: `OMC-HR-CANVAS-SLIM-8X24`, `OMC-HR-CANVAS-SLIM-12X36`, `OMC-HR-CANVAS-THICK-8X24`, `OMC-HR-CANVAS-THICK-12X36`.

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

| # | Question name | Type | Required | Options / character limit (the builder's own limits) |
| --- | --- | --- | --- | --- |
| 1 | `Color Combination` | Dropdown | Yes | The 14 options below, exactly as written (Etsy's dropdown limit is 20 characters) |
| 2 | `Design Style` | Dropdown | Yes | `Modern Farmhouse`, `Timeless Serif`, `Modern Minimalist` |
| 3 | `Custom Heading` | Text | No | 28. Instructions: "Optional. For example In This Home. Leave blank for Our House Rules." |
| 4 | `Family Name` | Text | No | 22. Instructions: "Optional. Just the name, for example Anderson. We add The ... Family." |
| 5 | `Family Rules` | Text | Yes | 674 (15 rules × 44 characters + 14 line breaks). Instructions: "One rule per line, 5 to 15 rules, up to 44 characters each." |

Etsy's rules (Open API personalization guide, read 2026-12-01): up to 5 questions; question text up to 45 characters; instructions up to 120 characters, starting with a letter or number, and not allowed on dropdowns; text answers 1–1024 characters; dropdowns 1–30 options of up to 20 characters. Buyers' answers reach us as one `property_id 54` entry per question, named by the question text, so **keep the question names exactly as above**.

Not verifiable from the API docs: whether Etsy's text box keeps the buyer's line breaks. The import copes either way. It decodes `<br>` and HTML entities, and holds rules typed on one line for review. **Place one test order before launch** and check the queue shows the answers exactly.

### Color combinations (central mapping: `supabase/functions/_shared/house-rules/etsy.ts`)

Each option maps to an existing builder color key. No new hex values exist anywhere in the Etsy code. Contrast is the builder's WCAG rule (≥ 4.5 : 1).

| Etsy option | Builder background (key, hex) | Builder lettering (key, hex) | Contrast |
| --- | --- | --- | --- |
| `01 White / Black` | Warm white (`warm-white`, #F6F2EA) | Soft black (`black`, #1E1D1B) | 15.08 |
| `02 White / Charcoal` | Warm white (`warm-white`, #F6F2EA) | Charcoal (`charcoal`, #3B3936) | 10.31 |
| `03 White / Brown` | Warm white (`warm-white`, #F6F2EA) | Espresso (`espresso`, #4A3B30) | 9.60 |
| `04 White / Olive` | Warm white (`warm-white`, #F6F2EA) | Olive (`olive`, #4D5843) | 6.74 |
| `05 White / Navy` | Warm white (`warm-white`, #F6F2EA) | Navy (`navy`, #2D394A) | 10.47 |
| `06 Beige / Black` | Ivory (`ivory`, #F0E7D6) | Soft black (`black`, #1E1D1B) | 13.72 |
| `07 Beige / Brown` | Ivory (`ivory`, #F0E7D6) | Espresso (`espresso`, #4A3B30) | 8.73 |
| `08 Linen / Charcoal` | Linen (`linen`, #E5DDD0) | Charcoal (`charcoal`, #3B3936) | 8.54 |
| `09 Sage / Olive` | Soft sage (`sage`, #D7DDCD) | Olive (`olive`, #4D5843) | 5.41 |
| `10 Taupe / Black` | Greige (`greige`, #CDC4B6) | Soft black (`black`, #1E1D1B) | 9.76 |
| `11 Taupe / Brown` | Greige (`greige`, #CDC4B6) | Espresso (`espresso`, #4A3B30) | 6.21 |
| `12 Charcoal / White` | Charcoal (`charcoal`, #302F2C) | Warm white (`white`, #FAF7F1) | 12.52 |
| `13 Espresso / White` | Espresso (`espresso`, #3A2F28) | Warm white (`white`, #FAF7F1) | 12.14 |
| `14 Charcoal / Beige` | Charcoal (`charcoal`, #302F2C) | Cream (`cream`, #F1E8D8) | 11.01 |

Owner decisions 2026-12-01: the 20-character names above; **Beige** background = Ivory, **Taupe** = Greige, **Brown** lettering = Espresso, **Beige** lettering (on Charcoal) = Cream. White means the Warm white background or the Warm white lettering.

**Color chart photo:** `design/etsy/house-rules/etsy-color-combinations-3000x2400.png` (JPG beside it), 3000 × 2400 px. Regenerate it with `node --experimental-strip-types scripts/render-house-rules-etsy-colors.mjs`. The script draws each tile with the builder's layout engine and fonts. It fails if any label differs from the Etsy option text, a font doesn't load, or the mapping fails the contrast check.

## Registering your Etsy listing

After creating the listing in Etsy, open `/admin/house-rules` → **Etsy orders** → **Your Etsy listing**, enter the listing ID (the number in the listing's URL) and choose **Register and check**. This only reads Etsy. It confirms the listing is in the shop, then compares the five questions, the 14 color and 3 style options, the text limits and the four variations with the mapping above:

* **Problems** would stop orders from mapping. Fix them in Etsy and choose **Re-check**.
* **Warnings** are worth fixing, but orders still map.

Every transaction from a registered listing is queued, even one with answers missing. Those are held for review rather than skipped.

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

## Etsy profitability (2026-12-01)

Costs are verified: Gelato's catalog product price and Gelato's own US ground quotes to six residential addresses, using the **worst** ground case ($17.69 for 8 × 24, $21.91 for 12 × 36; `supabase/GELATO.md`). Shipping is included in the price, so buyers pay none. Etsy's US fees: transaction 6.5 % of the order, payment processing 3 % + $0.25, listing $0.20 (charged again with each sale's auto-renewal), and Offsite Ads 15 % (12 % for shops over $10k a year, capped at $100 per order). These come from published fee guides; Etsy's own fee page refuses automated reads, so **check them in Shop Manager → Finances**. Sales tax is collected by Etsy and isn't fee-bearing in the US.

At the approved prices (the website's, US shipping included):

| Variant | Price | Gelato product | Shipping | Etsy fees (6.5 % + 3 % + $0.25 + $0.20) | Net | Margin | Net with 15 % Offsite Ads | Margin | Margin with 12 % Ads |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Slim 8 × 24 | $69 | 24.39 | 17.69 | 7.01 | **19.91** | 28.9 % | 9.56 | **13.9 %** ⚠ | 16.9 % |
| Slim 12 × 36 | $109 | 42.19 | 21.91 | 10.80 | **34.10** | 31.3 % | 17.75 | 16.3 % | 19.3 % |
| Thick 8 × 24 | $89 | 32.69 | 17.69 | 8.91 | **29.72** | 33.4 % | 16.37 | 18.4 % | 21.4 % |
| Thick 12 × 36 | $139 | 52.49 | 21.91 | 13.66 | **50.94** | 36.7 % | 30.09 | 21.7 % | 24.7 % |

With the Etsy prices suggested above ($79 / $124 / $99 / $154), margins are 36.7 / 38.4 / 39.2 / 41.9 %, or 21.7 / 23.4 / 24.2 / 26.9 % with 15 % Offsite Ads.

⚠ **Slim 8 × 24 at $69 is thin on Etsy**: $9.56 left on an Offsite Ads sale, before any refund, reprint or Etsy Ads spend. Pricing it $79 or more on Etsy is the owner's call.

## Etsy order artwork = website artwork

`etsy-selftest.ts` holds 47 synthetic Etsy orders: 14 colors × 3 styles, the 4 canvas variants with a custom heading, an accented family name and multiline rules, and blank optional fields. The tests render each one twice, from the Etsy transaction and from the same builder configuration, and require identical PDFs (SHA-256). The hashes are saved in `design/etsy/house-rules/render-check-reference.json`.

The production function's `etsy-render-check` action renders the same cases with the live fonts and must return the same hashes. It writes nothing and calls neither Etsy nor Gelato.

## Registered listing 4629785672 (read from Etsy 2026-12-01, read-only)

"Personalized Family House Rules Canvas, Custom Family Name & Rules Wall Art": **active** in the shop, taxonomy 1027, made to order, production partner Gelato.

**Matches the mapping**

* Variations: `Size & Thickness` (8" x 24" / 12" x 36", Slim / Thick), `Color Combination` (all 14 options, spelled exactly) and `Style` (the 3 styles). That makes 168 products, 42 per canvas variant, all enabled.
* Each Size & Thickness value maps to one Gelato UID: slim 8 × 24, slim 12 × 36, thick 8 × 24, thick 12 × 36.
* Etsy sends variation choices on the order as named entries, the same way as personalization answers, so orders map color, style, size and depth from these variations (supported since commit 346e543).

**Discrepancies**

1. **No personalization questions at all** (`is_personalizable: false`). Buyers can't enter Family Rules, Custom Heading or Family Name, so every order is held for review and the words have to be collected by message. Add three text questions: `Family Rules` (required, 674 characters), `Custom Heading` (optional, 28) and `Family Name` (optional, 22).
2. **Prices below the approved prices.**

   | Variant | Etsy | Approved |
   | --- | --- | --- |
   | Slim 8 × 24 | $49.99 | $69 |
   | Slim 12 × 36 | $79.99 | $109 |
   | Thick 8 × 24 | $59.99 | $89 |
   | Thick 12 × 36 | $94.99 | $139 |

   After Gelato product, worst-case US shipping and Etsy fees, the net is $2.71 / $7.84 / $3.46 / $11.12 (5.4 / 9.8 / 5.8 / 11.7 %). On an Offsite Ads sale every variant **loses** $3 to $6.
3. **Free shipping everywhere.** Profile "Gelato: Free shipping 2026" has $0 destinations for the US, Norway and "everywhere else". Our fulfillment is US-only, so non-US orders are held, and their Gelato shipping cost isn't covered.
4. **Delivery estimate 1–6 days** in transit, plus 5–7 days processing. Gelato's ground quotes run 7–16 days to US homes, so the estimate is optimistic.
5. **One SKU for all 168 products** (`OMC-HOUSE-RULES-CANVAS`). Harmless for the import, which maps by variation, but it hides the variant in Etsy reports.
6. `who_made: someone_else`. For your own designs printed by a production partner, Etsy's usual choice is "I did". Check Etsy's production-partner policy.
