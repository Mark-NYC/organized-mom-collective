#!/usr/bin/env python3
"""
Measured canvas geometry for the owner-approved Family House Rules room mockups (2026-12-01), and the
shade maps the live preview multiplies over the customer's design.

The mockups themselves are never changed: public/images/shop/house-rules/mockups/house-rules-<slot>.webp.
For each one this writes house-rules-<slot>-shade.png: the photo's own brightness over the canvas face
and its visible side edge, divided by the face's brightness (1.0 = the face's normal light). The page
fills the face and side with the chosen background color, draws the artwork on the face, then lays this
map on top with mix-blend-mode: multiply, so the scene's light and the darker wrapped edge apply to any
design and color. Geometry goes to src/data/house-rules-mockups.json (pixels and percent of the image).

Face rectangles were measured by walking out from the face centre while pixels stay bright and neutral
gray (the wall is warm), median of 60 rows and 40 columns per edge. Visible side widths were read from
row profiles: the gray band between the face and the shadow's drop.

Run: python3 scripts/house-rules-mockup-shades.py   (Pillow + numpy)
"""
import json
import os
import numpy as np
from PIL import Image

# Every canvas also has a 1 px antialiased rim (half face, half wall/shadow) around it; it is colored
# too, or a dark design would show a light hairline where the blank canvas used to be.
RIM = 1
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'public/images/shop/house-rules/mockups')

MOCKUPS = [
    # slot,               face x, y, w, h,          visible right side px, lit bottom edge px, scene
    ('canvas-slim-8x24',   (488, 328, 162, 492), 1, 2, 'Entry hallway with a hook rail and basket'),
    ('canvas-thick-8x24',  (547, 284, 140, 434), 9, 2, 'Kitchen corner by a window and pantry door'),
    ('canvas-slim-12x36',  (454, 213, 206, 630), 1, 0, 'Entry bench under a window'),
    ('canvas-thick-12x36', (438, 280, 180, 555), 8, 0, 'Hallway console with a plant and books'),
]


def main():
    slots = []
    for slot, (x, y, w, h), side, bottom, scene in MOCKUPS:
        img = Image.open(os.path.join(DIR, f'house-rules-{slot}.webp')).convert('RGB')
        W, H = img.size
        a = np.asarray(img).astype(float)
        lum = a.mean(2)
        face_ref = float(np.percentile(lum[y + 4:y + h - 4, x + 4:x + w - 4], 90))
        # The colored canvas box: face + rim on every side + visible side edge + lit bottom edge.
        bx, by = x - RIM, y - RIM
        bw, bh = w + side + 2 * RIM, h + bottom + 2 * RIM
        shade = np.clip(lum[by:by + bh, bx:bx + bw] / face_ref, 0, 1)
        Image.fromarray((shade * 255).round().astype(np.uint8), 'L').save(os.path.join(DIR, f'house-rules-{slot}-shade.png'), optimize=True)
        pct = lambda v, of: round(v / of * 100, 4)
        material, size = slot.rsplit('-', 1)
        slots.append({
            'material': material, 'size': size, 'scene': scene,
            'src': f'/images/shop/house-rules/mockups/house-rules-{slot}.webp',
            'shade': f'/images/shop/house-rules/mockups/house-rules-{slot}-shade.png',
            'image': {'w': W, 'h': H},
            'facePx': {'x': x, 'y': y, 'w': w, 'h': h, 'ratio': round(h / w, 3)},
            'sidePx': side, 'bottomEdgePx': bottom, 'rimPx': RIM,
            'boxPx': {'x': bx, 'y': by, 'w': bw, 'h': bh},
            # Canvas box (percent of the image) and the face inside it (percent of the box).
            'box': {'left': pct(bx, W), 'top': pct(by, H), 'width': pct(bw, W), 'height': pct(bh, H)},
            'faceInBox': {'left': pct(RIM, bw), 'top': pct(RIM, bh), 'width': pct(w, bw), 'height': pct(h, bh)},
        })
        print(f'{slot}: face {w}×{h} px at ({x}, {y}), 1:{h / w:.3f}; side {side} px; bottom edge {bottom} px; face light {face_ref:.0f}')
    with open(os.path.join(ROOT, 'src/data/house-rules-mockups.json'), 'w') as f:
        json.dump({'generatedBy': 'scripts/house-rules-mockup-shades.py', 'slots': slots}, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    main()
