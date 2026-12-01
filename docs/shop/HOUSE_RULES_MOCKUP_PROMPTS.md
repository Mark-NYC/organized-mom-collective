# Family House Rules: Gemini prompts for the four canvas lifestyle mockups

Owner decision 2026-12-01: launch with the four canvas variants. These prompts make the **room scenes only**. The canvas front in each image is a **blank, flat, light gray placeholder** (`#E6E6E6`). The website draws the customer's real, live design into that rectangle. Never ask Gemini to paint house rules, words or a design onto the canvas: that would show a product we don't print.

Upload specs, file names and the overlay system are in [HOUSE_RULES_MOCKUPS.md](HOUSE_RULES_MOCKUPS.md).

## How to use

1. In Gemini (image generation), **attach the matching placement guide** as a layout reference:
   * `design/house-rules/mockup-guides/house-rules-8x24-guide.png`
   * `design/house-rules/mockup-guides/house-rules-12x36-guide.png`

   Each is 1600 × 2000 with the front rectangle drawn in magenta.
2. Paste the prompt for that slot. Ask for a **4:5 portrait** image, then export or resize to **exactly 1600 × 2000 px**.
3. Check it:

   ```bash
   node scripts/check-house-rules-mockup.mjs path/to/image.png 12x36
   ```

   The script finds the gray front, confirms it is flat and 1:3, and prints the `front` line for `src/data/house-rules.ts`. Generators rarely land the rectangle to the pixel. That's fine: the measured line replaces the planned one.
4. Convert to WebP (quality about 82, under 350 KB) and save as the file name below in `public/images/shop/house-rules/mockups/`. Then paste the `front` line and set `ready: true` for that slot.
5. Regenerate if anything is off: a frame, perspective, text or pattern on the front, a cut-off sign, or furniture that makes the sign look bigger than it is.

**Physical depth to show (side and shadow only; the front stays square-on):**

| Slot | Front on image | Scale | Canvas depth | Depth on image |
| --- | --- | --- | --- | --- |
| Slim 8 × 24 | x 650, y 360, 300 × 900 px | 37.5 px per inch | 0.8 in (2 cm) | ≈ 30 px |
| Thick 8 × 24 | x 650, y 360, 300 × 900 px | 37.5 px per inch | 1.6 in (4 cm) | ≈ 60 px |
| Slim 12 × 36 | x 600, y 240, 400 × 1200 px | 33.3 px per inch | 0.8 in (2 cm) | ≈ 27 px |
| Thick 12 × 36 | x 600, y 240, 400 × 1200 px | 33.3 px per inch | 1.6 in (4 cm) | ≈ 53 px |

With a square-on camera, the side of the canvas barely shows. Depth reads through the **shadow** (offset to the right and below by about the depth) and a **thin sliver of the right side edge**, lit by window light from the left. On a real canvas the side shows the background color wrapped around, so keep the edge the same light gray, slightly darker in shade.

---

## 1. Slim canvas, 8 × 24 in → `house-rules-canvas-slim-8x24.webp`

> Photorealistic interior photograph, 4:5 portrait, 1600 × 2000 pixels. A bright, narrow entryway hallway in a family home: warm white painted wall, white oak floor, a plain white door frame partly visible at the far left edge, a small row of three brass coat hooks to the right of the canvas holding one child's denim jacket, a low woven basket on the floor. Soft natural daylight from a window on the left.
>
> On the wall hangs ONE blank, tall, narrow stretched canvas, portrait, exactly 1:3 (8 inches wide × 24 inches tall), with NO frame. Its front face is a perfectly flat, uniform light gray (#E6E6E6): no texture, no text, no letters, no pattern, no logo, no reflections, no shading gradient across the face. The camera is perfectly straight-on and level, centered on the canvas, with no perspective, so the front is an exact upright rectangle with straight vertical and horizontal edges.
>
> Place the canvas front so it occupies exactly the rectangle from x = 650 to x = 950 and from y = 360 to y = 1260 pixels (300 × 900 px), the magenta rectangle in the attached guide image. The canvas is a slim gallery wrap 0.8 inches (2 cm) deep: show only a hairline sliver of its right side edge in a slightly darker gray, and a soft, realistic shadow on the wall offset about 30 pixels to the right and below.
>
> Keep everything to true scale: the canvas is the size of a narrow mirror, about a third as wide as the door. Calm, uncluttered, modern farmhouse styling with neutral colors. No people, no faces, no text or signage anywhere, no other wall art, no frames, no watermark.

## 2. Thick canvas, 8 × 24 in → `house-rules-canvas-thick-8x24.webp`

> Photorealistic interior photograph, 4:5 portrait, 1600 × 2000 pixels. A warm, light kitchen corner beside a pantry door: soft greige wall, a slice of white shaker cabinetry and a butcher-block counter edge at the lower left, a small ceramic crock of wooden spoons on the counter, a woven runner on light wood flooring. Gentle daylight from the left.
>
> On the wall hangs ONE blank, tall, narrow stretched canvas, portrait, exactly 1:3 (8 inches wide × 24 inches tall), with NO frame. Its front face is a perfectly flat, uniform light gray (#E6E6E6): no texture, no text, no letters, no pattern, no logo, no reflections, no gradient across the face. The camera is perfectly straight-on and level, centered on the canvas, with no perspective, so the front is an exact upright rectangle.
>
> Place the canvas front exactly in the rectangle from x = 650 to x = 950 and from y = 360 to y = 1260 pixels (300 × 900 px), as in the attached guide image. The canvas is a deep, thick gallery wrap 1.6 inches (4 cm) deep: show a narrow sliver of its right side edge in a slightly darker gray, and a soft but clearly deeper shadow on the wall offset about 60 pixels to the right and below, so it reads as a substantial piece.
>
> True scale: the canvas is about as wide as a cutting board and as tall as a small child's torso. Calm, warm, modern-traditional styling. No people, no text or signage anywhere, no other wall art, no frames, no watermark.

## 3. Slim canvas, 12 × 36 in → `house-rules-canvas-slim-12x36.webp`

This one is also the hero, the shop card, the Pinterest feed image and the source of the order email photo.

> Photorealistic interior photograph, 4:5 portrait, 1600 × 2000 pixels. A welcoming family entryway: warm white wall, a light oak entry bench along the bottom of the frame with two linen cushions and a pair of small children's sneakers beneath it, a woven basket at one end, a white oak floor. Soft morning daylight from a window on the left.
>
> Above the bench, centered, hangs ONE blank, tall stretched canvas, portrait, exactly 1:3 (12 inches wide × 36 inches tall), with NO frame. Its front face is a perfectly flat, uniform light gray (#E6E6E6): no texture, no text, no letters, no pattern, no logo, no reflections, no gradient. The camera is perfectly straight-on and level, centered on the canvas, with no perspective, so the front is an exact upright rectangle with straight edges.
>
> Place the canvas front exactly in the rectangle from x = 600 to x = 1000 and from y = 240 to y = 1440 pixels (400 × 1200 px), the magenta rectangle in the attached guide image. It is a slim gallery wrap 0.8 inches (2 cm) deep: only a hairline sliver of the right side edge shows, slightly darker gray, with a soft natural shadow offset about 27 pixels right and down.
>
> True scale: the bench is about 48 inches wide, so the canvas is roughly a quarter of the bench's width and its bottom edge sits about 10 inches above the cushions. Airy, modern farmhouse, neutral palette. No people, no text or signage anywhere, no other wall art, no frames, no watermark.

## 4. Thick canvas, 12 × 36 in → `house-rules-canvas-thick-12x36.webp`

> Photorealistic interior photograph, 4:5 portrait, 1600 × 2000 pixels. A calm family hallway with a slim console table: warm linen-colored wall, a narrow walnut-toned console along the bottom of the frame holding a small ceramic bowl for keys and a short stack of two books, a round woven basket underneath, a light wood floor. Soft daylight from the left.
>
> Above the console, centered, hangs ONE blank, tall stretched canvas, portrait, exactly 1:3 (12 inches wide × 36 inches tall), with NO frame. Its front face is a perfectly flat, uniform light gray (#E6E6E6): no texture, no text, no letters, no pattern, no logo, no reflections, no gradient. The camera is perfectly straight-on and level, centered on the canvas, with no perspective, so the front is an exact upright rectangle.
>
> Place the canvas front exactly in the rectangle from x = 600 to x = 1000 and from y = 240 to y = 1440 pixels (400 × 1200 px), as in the attached guide image. It is a thick gallery wrap 1.6 inches (4 cm) deep: show a narrow sliver of the right side edge in a slightly darker gray, and a deeper, soft shadow on the wall offset about 53 pixels right and down, so it reads as a substantial gallery piece.
>
> True scale: the console is about 42 inches wide, so the canvas is a little under a third of its width. Quiet, contemporary, Scandinavian-leaning styling, warm neutrals. No people, no text or signage anywhere, no other wall art, no frames, no watermark.

---

## Honesty notes

* These are **illustrated room scenes**, not photos of a delivered product. When a slot is ready, the page's caption reads: "Illustrated room. Your sign shows your live design, to scale."
* Ordering a physical sample remains the check of color and texture. The canvas weave won't show in the overlay.
* If you photograph a real sample later, replace the generated scene in the same slot with the same file name and placement.
