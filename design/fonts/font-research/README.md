# Script font research (2026-12-05)

The goal: find a free, commercially usable alternative to Hello Honey with real beginning and ending swashes. Every claim below comes from the downloaded font file itself (fontTools and HarfBuzz), not from the sales page.

| Font | Package inspected | Native lowercase swashes | License for generator, POD, web embed and modification | Verdict |
| --- | --- | --- | --- | --- |
| Syarilla (Rillatype) | Tester webfont only: 112 glyphs, `liga`/`dlig`, no PUA and no alternates. The full package needs a $0 checkout with an email. | Not verifiable | Free commercial use, but web embedding needs a paid Webfont license, and use in templates or marketplaces is barred | Not usable without a paid license; swashes unverified |
| Rotters (Pixel Surplus / Monocotype) | Rotters.otf v1.000: 241 glyphs, `.alt1`/`.alt2` for all 26 lowercase letters via `aalt` and PUA, no `init`/`fina` | Yes: detached curl and spiral flourishes, monoline | Desktop commercial license forbids embedding in WebApps, web embedding and "user generated personalized products for resale" | Ruled out on both license and style |
| Veliscript 0.230 (JFFF) | OFL 1.1, 649 glyphs, init/fina/isol for 106 glyphs via `calt` | Yes, but short hairline flicks | OFL: everything allowed | Early draft: letters don't join and hairlines vanish in print |
| WindSong (OFL, Google Fonts) | 796 glyphs; `.begin`/`.end` for all 26 via `calt`; longer `.begin.1` on 5 letters and `.end1`/`.swash` on 14 | Yes, natural pointed-pen entries and exits, short | OFL with no Reserved Font Name: modification and embedding allowed | Best letterforms; swashes too short |
| Luxurious Script (OFL) | `fina` for all 26 letters | Ending only: big curls | OFL | Heavy and formal; no beginning swash |
| Waterfall (OFL) | `fina` 21, `init` 2 | Mostly ending | OFL | Light and elegant; no beginning swash |
| 32 other OFL scripts | See `01-swash-screening.png` | None or only a few | OFL | — |

Sheets: `01-swash-screening.png`, `02-windsong-alternates.png` and `03-monogram-comparison.png` (16x20 composition with OMC Signature for comparison).
