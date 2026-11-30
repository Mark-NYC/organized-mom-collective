#!/usr/bin/env python3
"""Print-ready copies of the approved hand-drawn illustrations used by responsibility resources.

Sources are existing artwork only (never redrawn):
- public/images/club/icon-library/*.png: the published Club library. Their near-invisible alpha haze (alpha 1-15)
  prints as a faint box on tinted panels, so it is zeroed, as scripts/prepare-routine-chart-icons.py does for August.
- assets/icons/ofc/routines/*.{png,jpg}: the routine-chart originals in the same pencil style. The JPGs have a white
  background: luminance becomes alpha, the line keeps its own gray.

Every output is trimmed to its drawing and scaled to at most 480px on the long side (plenty for 1.4in at 300dpi).
Output: public/images/club/responsibility-icons/<name>.png. Re-run after a source changes:

    python3 scripts/prepare-responsibility-icons.py
"""
from pathlib import Path
from PIL import Image

OUT = Path("public/images/club/responsibility-icons")
LIBRARY = Path("public/images/club/icon-library")
ROUTINES = Path("assets/icons/ofc/routines")

# name -> source file (library PNGs keep their names)
SOURCES = {
    "backpack": LIBRARY / "backpack.png",
    "water-bottle": LIBRARY / "water-bottle.png",
    "lunch-box": LIBRARY / "lunch-box.png",
    "doing-homework": LIBRARY / "doing-homework.png",
    "putting-on-shoes": LIBRARY / "putting-on-shoes.png",
    "sneakers": LIBRARY / "sneakers.png",
    "book-stack": LIBRARY / "book-stack.png",
    "evening-reset": LIBRARY / "evening-reset.png",
    "plan-the-week": ROUTINES / "plan-the-week.png",
    "shoes-and-coat-away": ROUTINES / "shoes-and-coat-away.jpg",
    # Room Reset
    "clothes-in-hamper": Path("public/images/club/september/clothes-in-hamper.png"),
    "made-bed": Path("public/images/club/shared-icons/made-bed.png"),
    "toys-in-toy-basket": LIBRARY / "toys-in-toy-basket.png",
    "clear-floor": LIBRARY / "clear-floor.png",
    "stack-of-clothes": LIBRARY / "stack-of-clothes.png",
    # After-Dinner Kitchen Team
    "table-after-meal": LIBRARY / "table-after-meal.png",
    "washing-dishes": LIBRARY / "washing-dishes.png",
    "spray-bottle-and-cloth": LIBRARY / "spray-bottle-and-cloth.png",
    "dishes-in-sink": LIBRARY / "dishes-in-sink.png",
}
HAZE = 16
MAX = 480


def from_white(image: Image.Image) -> Image.Image:
    """A drawing on white: darkness becomes opacity, the line keeps its own gray."""
    gray = image.convert("L")
    alpha = gray.point(lambda v: 0 if v > 238 else min(255, int((255 - v) * 1.6)))
    ink = Image.new("RGBA", image.size, (63, 59, 57, 255))  # #3F3B39, the printables' ink
    ink.putalpha(alpha)
    return ink


OUT.mkdir(parents=True, exist_ok=True)
for name, src in SOURCES.items():
    image = Image.open(src)
    if image.mode != "RGBA" or src.suffix.lower() == ".jpg":
        rgba = image.convert("RGBA")
        opaque = rgba.getchannel("A").getextrema()[0] == 255
        image = from_white(rgba) if opaque else rgba
    else:
        image = image.convert("RGBA")
        image.putalpha(image.getchannel("A").point(lambda a: 0 if a < HAZE else a))
    box = image.getchannel("A").getbbox()
    if box:
        image = image.crop(box)
    image.thumbnail((MAX, MAX), Image.LANCZOS)
    image.save(OUT / f"{name}.png", optimize=True)
    print(f"{name}: {image.size[0]}x{image.size[1]}")
