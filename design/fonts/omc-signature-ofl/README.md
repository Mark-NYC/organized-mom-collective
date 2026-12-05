# OMC Signature (modified WindSong)

OMC Signature is WindSong by Robert Leuschke (Copyright 2013 The WindSong Project Authors) with beginning and ending swash glyphs added. It is licensed under the SIL Open Font License 1.1: `source/OFL.txt`, which is also copied beside the built font. WindSong has no Reserved Font Name. The modified font is renamed, as the OFL requires, and its name table keeps the original copyright notice.

- **Source:** `source/WindSong-Regular.ttf`, from google/fonts `ofl/windsong`, upstream commit 08da686. SHA-256 `44bea4f8…aac2`.
- **Build:** `python3 design/fonts/omc-signature-ofl/build.py` writes `public/fonts/omc-signature-ofl/OMCSignature-Regular.ttf`. The output is deterministic. After a rebuild, re-pin the checksum in `supabase/functions/_shared/studio/fonts.ts`.
- **Dependencies:** `fonttools`, `skia-pathops` and `uharfbuzz`. The build reuses the curve fitter in `../omc-signature/pen.py`.

## What changed

WindSong's own glyphs, joins and contextual forms are untouched; `tests/omc-signature-ofl.test.ts` checks that running text shapes identically. The build adds new glyphs for each lowercase letter, at three swash lengths: 1 = short, 2 = long, 3 = extra long.

| Glyph | Built from | Used for |
| --- | --- | --- |
| `x.ini{n}` | WindSong's `x.begin`. For q and s, the default joining form. | First letter of the surname |
| `x.fin{n}` | WindSong's default joining form of x | Last letter of the surname |
| `x.iso{n}` | `x.ini{n}`, with its exit extended too | One-letter surname |

Each swash continues the letter's own entry or exit stroke:
1. The native stroke is traced back from its tip to a cross-section, and the tip is cut there.
2. A new pointed-pen stroke continues from that cut with the same direction and width: a hairline that swells where the pen moves down, fading to a fine point.

For g, j, o, r, t, x and z, the native entry curl is unrolled at a chosen point (`tuning.json`) so the swash comes in from the left instead of crossing the letter.

They are reached with the stylistic sets `ss01`, `ss02` and `ss03`. Only the first and last letter of the whole text get swashes. WindSong's own `ss01`–`ss03` alternates are replaced; its other features are kept.

## Known limitations

- **Accented letters:** a surname that ends or begins with an accented letter (zoë) gets no swash on that letter.
- **Standalone forms:** `y.iso` takes its tail from the descender return, which only matters for a one-letter surname.
- **Weight:** WindSong Regular is a light, high-contrast script. The hairlines need print checks at 8x10, and WindSong Medium is the fallback if they print too thin.
