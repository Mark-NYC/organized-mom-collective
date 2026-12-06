# Together Since listing photos

Owner-approved listing photos for `/together-since` and its `/shop` card.

- Name them `1.webp`, `2.webp`, … in the order the gallery should show them. `1.webp` becomes the `/shop`
  thumbnail (shown square, cropped to fill), so make it work as a square crop.
- Square 1:1, about 2000 × 2000 px, WebP (JPG or PNG also work), under ~400 KB each.
- Real product photos or exact-artwork mockups of this design only. No invented or substituted lifestyle
  images (CLAUDE.md, docs/shop/FRAMED_WALL_ART_STANDARD.md).
- Nothing else to wire: the page and the shop card read this folder at build time
  (`src/data/together-since.ts`). Push, and the next Cloudflare build picks them up.

`shop-card.webp` is the fallback `/shop` thumbnail until `1.webp` exists: Gelato's own framed preview of the
default design (James & Elizabeth, Ivory & Ink, 16 × 12), from preview draft 143fba70-9ee4-4a67-9da6-795b888565b1.
