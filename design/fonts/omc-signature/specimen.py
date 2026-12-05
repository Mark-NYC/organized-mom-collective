"""
Real-font specimen renderer: HarfBuzz shaping (the OpenType features as any engine applies them) + FreeType
rasterization of the compiled font. Used for the design loop; the production engine check is
scripts/omc-signature/sheets.mjs (fontkit, the same code path as the print PDF).

    python3 specimen.py out.png "goering|ss01" "hanson|ss02" ...
"""
from __future__ import annotations

import os
import sys

import freetype
import numpy as np
import uharfbuzz as hb
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, '..', '..', '..', 'public', 'fonts', 'omc-signature', 'omc-signature.otf')


def shape(blob_font, text: str, feats: dict[str, bool]):
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(blob_font, buf, feats)
    return buf.glyph_infos, buf.glyph_positions


def render_line(face, hbfont, text, feats, px, pad=40):
    infos, poss = shape(hbfont, text, feats)
    upm = face.units_per_EM
    k = px / upm
    face.set_char_size(int(px * 64))
    # measure
    x = 0
    items = []
    for info, pos in zip(infos, poss):
        items.append((info.codepoint, x + pos.x_offset, pos.y_offset))
        x += pos.x_advance
    # rasterize each glyph and composite with max (ink is opaque black)
    bitmaps = []
    minx = miny = 10 ** 9
    maxx = maxy = -10 ** 9
    for gid, gx, gy in items:
        face.load_glyph(gid, freetype.FT_LOAD_DEFAULT | freetype.FT_LOAD_NO_HINTING)
        face.glyph.render(freetype.FT_RENDER_MODE_NORMAL)
        bm = face.glyph.bitmap
        arr = np.array(bm.buffer, dtype=np.uint8).reshape(bm.rows, bm.width) if bm.rows else np.zeros((0, 0), np.uint8)
        ox = gx * k + face.glyph.bitmap_left
        oy = -gy * k - face.glyph.bitmap_top
        bitmaps.append((arr, ox, oy))
        if arr.size:
            minx, miny = min(minx, ox), min(miny, oy)
            maxx, maxy = max(maxx, ox + arr.shape[1]), max(maxy, oy + arr.shape[0])
    if minx > maxx:
        return Image.new('L', (10, 10), 255), []
    W, H = int(maxx - minx) + 2 * pad, int(maxy - miny) + 2 * pad
    canvas = np.zeros((H, W), np.uint8)
    for arr, ox, oy in bitmaps:
        if not arr.size:
            continue
        X, Y = int(round(ox - minx)) + pad, int(round(oy - miny)) + pad
        sub = canvas[Y:Y + arr.shape[0], X:X + arr.shape[1]]
        np.maximum(sub, arr[:sub.shape[0], :sub.shape[1]], out=sub)
    names = [face.get_glyph_name(gid).decode() for gid, _, _ in items]
    return Image.fromarray(255 - canvas), names


def sheet(out: str, lines: list[tuple[str, dict]], px: int = 220, width: int = 2400, label=True, font=FONT):
    face = freetype.Face(font)
    blob = hb.Blob.from_file_path(font)
    hbfont = hb.Font(hb.Face(blob))
    rows = []
    for text, feats in lines:
        img, names = render_line(face, hbfont, text, feats, px)
        if img.width > width - 40:
            s = (width - 40) / img.width
            img = img.resize((int(img.width * s), max(1, int(img.height * s))), Image.LANCZOS)
        rows.append((text, feats, img, names))
    lab = 30 if label else 0
    H = sum(r[2].height + lab for r in rows) + 20
    page = Image.new('RGB', (width, H), (250, 248, 242))
    d = ImageDraw.Draw(page)
    try:
        f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 18)
    except Exception:
        f = ImageFont.load_default()
    y = 10
    for text, feats, img, names in rows:
        if label:
            d.text((20, y + 4), f'{text}   {" ".join(k for k, v in feats.items() if v)}   [{" ".join(names)}]'[:200], fill=(150, 140, 130), font=f)
            y += lab
        page.paste(Image.merge('RGB', [img] * 3), (20, y))
        y += img.height
    page.save(out)
    return out


if __name__ == '__main__':
    out = sys.argv[1]
    lines = []
    for a in sys.argv[2:]:
        text, _, feats = a.partition('|')
        lines.append((text, {f: True for f in feats.split(',') if f}))
    print(sheet(out, lines))
