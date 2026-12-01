# Family House Rules: lifestyle mockups

## Status 2026-12-01: canvas mockups live in the preview

* **Approved scenes.** The owner's four approved scenes are used exactly as uploaded: 1122 × 1402, never resized or regenerated. Tests pin each file's SHA-256.
  * `public/images/shop/house-rules/mockups/house-rules-canvas-slim-8x24.webp` (hallway with hook rail)
  * `house-rules-canvas-thick-8x24.webp` (kitchen corner)
  * `house-rules-canvas-slim-12x36.webp` (entry bench)
  * `house-rules-canvas-thick-12x36.webp` (hallway console)
* **Measured geometry.** `scripts/house-rules-mockup-shades.py` writes `src/data/house-rules-mockups.json` and one `-shade.png` per scene.
  * **Face (px):** slim 8 × 24 at (488, 328) 162 × 492; thick 8 × 24 at (547, 284) 140 × 434; slim 12 × 36 at (454, 213) 206 × 630; thick 12 × 36 at (438, 280) 180 × 555.
  * **Visible wrapped side:** 1 / 9 / 1 / 8 px.
  * **Lit bottom edge:** 2 / 2 / 0 / 0 px.
* **How it renders.** The whole visible canvas takes the chosen background color: the face, a 1 px rim, the side edge and the bottom edge. The design is drawn on the face at exactly 1:3, never stretched; faces measure 1:3.04–3.10, and the few extra pixels are the same background. Then the scene's own light (the shade map) is multiplied over it. Shadows and the room are untouched.
* **Caption:** "Illustrative room preview. Not to scale." The size comparison graphic (`#size-guide`) is the to-scale reference.
* **Still images.** `scripts/render-house-rules-room-defaults.cjs` renders each scene with the default design (`-default.webp`) for the shop card, Product structured data and the Pinterest feed, plus `public/email/family-house-rules.jpg`.
* **Wood.** No scenes yet; wood stays disabled. Its room tab only appears in dev builds or with `?mockups=temp`, labeled as temporary.

## Original requirements (kept for reference)

The product page draws the customer's live artwork into a room photo. Each photo needs the canvas (or wood) **front face shown square-on, with no perspective**, at an exact 1:3 rectangle. The site draws the artwork into that rectangle, so a print must never be painted into the photo.

Until a slot is marked ready, the page hides the "In a room" tab in production. In dev builds, or with `?mockups=temp`, it shows a plain placeholder scene labeled **"Temporary development mockup: not a product photo"**. Never publish the placeholder as a product image.

## Files to upload

Folder: `public/images/shop/house-rules/mockups/`

| File | Product | Front rectangle on the 1600 × 2000 image |
| --- | --- | --- |
| `house-rules-canvas-slim-8x24.webp` | Slim canvas, 8 × 24 in | x 650, y 360, 300 × 900 px |
| `house-rules-canvas-slim-12x36.webp` | Slim canvas, 12 × 36 in | x 600, y 240, 400 × 1200 px |
| `house-rules-canvas-thick-8x24.webp` | Thick canvas, 8 × 24 in | x 650, y 360, 300 × 900 px |
| `house-rules-canvas-thick-12x36.webp` | Thick canvas, 12 × 36 in | x 600, y 240, 400 × 1200 px |
| `house-rules-wood-10-8x24.webp` | Wood 10 mm, 20 × 60 cm | x 650, y 360, 300 × 900 px |
| `house-rules-wood-10-12x36.webp` | Wood 10 mm, 30 × 90 cm | x 600, y 240, 400 × 1200 px |
| `house-rules-wood-20-8x24.webp` | Wood 20 mm, 20 × 60 cm | x 650, y 360, 300 × 900 px |
| `house-rules-wood-20-12x36.webp` | Wood 20 mm, 30 × 90 cm | x 600, y 240, 400 × 1200 px |

* **Image size:** 1600 × 2000 px (4:5 portrait), WebP, quality about 82, under 350 KB each.
* **Placement guides:** `design/house-rules/mockup-guides/house-rules-8x24-guide.svg` / `.png` and `house-rules-12x36-guide.svg` / `.png`. The PNGs are for attaching to Gemini. Lay one over your mockup file and align the front of the sign with the magenta rectangle.
* **What the rectangle holds:** a blank, flat, light gray front (`#E6E6E6`); the site covers it completely with the live design. Shoot square-on. Depth shows as a hairline of the right side edge and a shadow offset by about the canvas depth: ≈30 / 60 px (slim / thick) on 8 × 24, ≈27 / 53 px on 12 × 36. Ready-to-paste Gemini prompts: [HOUSE_RULES_MOCKUP_PROMPTS.md](HOUSE_RULES_MOCKUP_PROMPTS.md).
* **Check before upload:** `node scripts/check-house-rules-mockup.mjs <image> <8x24|12x36>` measures the real front rectangle and prints the `front` line for the slot.
* **Scale:** the two sizes use different scenes on purpose. Show the 8 × 24 beside a door or in a hallway, and the 12 × 36 above an entry bench or console. Keep furniture true to scale, so the sign isn't shown bigger than it is.
* **No frame:** don't add a frame. None is sold in this size in the US.
* **Hero and shop card:** `house-rules-canvas-slim-12x36.webp` is also the shop card, the Product structured-data image and the Pinterest feed image (per variant).
* **Order email:** save a 600 px wide JPEG of the canvas-slim 12 × 36 mockup with the default design as `public/email/family-house-rules.jpg`. Then remove `family-house-rules` from the `missing` list in `tests/shop.test.ts`.

## Turning a slot on

In `src/data/house-rules.ts`, set `ready: true` for that material and size once its file is uploaded. If you change the composition, edit the slot's `front` percentages too. The formulas: left = x / 16, top = y / 20, width = w / 16, height = h / 20.

## Checks before launch

1. Open `/family-house-rules`, choose each material and size, and switch to **In a room**. The live design must line up with the front exactly, with no gaps and nothing hidden.
2. Check phone (390 px), tablet (820 px) and desktop (1440 px).
3. Make sure the alt text in `MOCKUPS` still describes the photo.
