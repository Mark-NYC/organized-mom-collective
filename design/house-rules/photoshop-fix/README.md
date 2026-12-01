# Photoshop fix: canvas mockups to true scale

Your four scenes (originals in `../mockups-source/`, renamed by slot) show the blank canvas **1.4–1.8× larger than the real product**. The scale comes from a standard-height object in each scene.

Each `*-overlay.png` is a transparent layer at your file size (1122 × 1402). Drop it on top in Photoshop:

* **Blue:** the current canvas. Remove it, with its shadow and halo, and fill with wall (Content-Aware Fill works well here).
* **Magenta outline:** the true-scale canvas FRONT. Fill it with flat `#E6E6E6`, no texture or gradient, square-on, with straight edges.
* **Magenta tint:** the visible side edge to keep, right of the front. Use a slightly darker gray.
* **Green line:** the floor line used for hanging height (centre 57 in above the floor).
* **Shadow:** re-add the scene's soft shadow (down and right, with a faint halo on all sides) around the new size.

| Slot | Current front (x, y, w × h) | ≈ real size shown | Target front (x, y, w × h) | Visible side edge | Scale reference |
| --- | --- | --- | --- | --- | --- |
| slim 8 × 24 | 468, 358, 181 × 550 | 12.8 × 39 in | **502, 339, 113 × 338** | ≈2 px | 14.1 px/in (door knob, 36 in) |
| thick 8 × 24 | 464, 231, 183 × 555 | 13.4 × 40.5 in | **500, 390, 110 × 329** | ≈10 px | 13.7 px/in (knob and counter, 36 in) |
| slim 12 × 36 | 438, 76, 246 × 751 | 18.9 × 58 in | **483, 278, 156 × 468** | ≈1 px | 13.0 px/in (bench seat 18 in, wall plane) |
| thick 12 × 36 | 428, 58, 262 × 785 | 23.8 × 71 in | **493, 450, 132 × 396** | ≈6 px | 11.0 px/in (console top 30 in, wall plane) |

Scale estimates are good to about ±10%. Exact pixels don't matter: when you upload, I measure the real front and calibrate the overlay to it. Keep the front exactly 1:3, and keep the 1122 × 1402 size or any 4:5 size.

Upload to `public/images/shop/house-rules/mockups/` with any names; I'll rename them by slot. `targets.json` has the same numbers in machine-readable form.
