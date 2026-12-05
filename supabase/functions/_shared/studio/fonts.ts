/**
 * Fonts an artwork engine may use. Every entry is a real, self-hosted font file with its license beside it
 * (SIL Open Font License 1.1, or the original pen-drawn OMC Signature: our own, printed merchandise allowed) and a pinned SHA-256: the loader refuses a file
 * whose bytes changed, so a production file can't silently pick up different outlines.
 * Files are served from public/fonts/ (website preview) and read from the same path by Node scripts;
 * Edge Functions fetch them from the site and check the hash (like family-values/pdf.ts).
 * Add a font: commit the .ttf + its OFL text, add the entry, run the studio tests.
 */
import type { GlyphFont } from './geometry.ts';

export interface FontSpec {
  family: string; file: string; license: string; sha256: string; style: 'script' | 'serif' | 'sans';
  /** OpenType stylistic sets that select the font's beginning/ending swash glyphs, shortest first (script fonts only). */
  swashSets?: readonly string[];
}

export const STUDIO_FONTS = {
  'allura': { family: 'Allura', file: '/fonts/family-values/allura.ttf', license: '/fonts/family-values/OFL-allura.txt', sha256: 'a6c6ffbf526617868b9f7e2562a0ea0ba247e1147be27fdefc016e52b29d8e78', style: 'script' },
  'great-vibes': { family: 'Great Vibes', file: '/fonts/family-values/great-vibes.ttf', license: '/fonts/family-values/OFL-greatvibes.txt', sha256: 'ca6ffa226e541d586ac032a7542c27b4d45522681dce1790fc4789b68801f6c5', style: 'script' },
  'parisienne': { family: 'Parisienne', file: '/fonts/family-values/parisienne.ttf', license: '/fonts/family-values/OFL-parisienne.txt', sha256: '2f4c57926bf3f23dad5319487ed5f553451e8a1772b212f0736231f52124053b', style: 'script' },
  'dancing-script': { family: 'Dancing Script', file: '/fonts/family-values/dancing-script.ttf', license: '/fonts/family-values/OFL-dancingscript.txt', sha256: 'db13ec3bebb50fc671937cfcf77060ea06d6526186a0910791243e89989c7eeb', style: 'script' },
  'cormorant-garamond': { family: 'Cormorant Garamond', file: '/fonts/family-values/cormorant-garamond.ttf', license: '/fonts/family-values/OFL-cormorantgaramond.txt', sha256: 'f36955bf684bc3e46d70a609fa59fec9bcac68994aa43761f15b1174d7b53ed6', style: 'serif' },
  'libre-baskerville': { family: 'Libre Baskerville', file: '/fonts/family-values/libre-baskerville.ttf', license: '/fonts/family-values/OFL-librebaskerville.txt', sha256: '85e2c6177bc9398b028923413204ff26c1425ff6959d29bd2655fbbd5f3ae24b', style: 'serif' },
  'lora': { family: 'Lora', file: '/fonts/family-values/lora.ttf', license: '/fonts/family-values/OFL-lora.txt', sha256: '74adec77a9b5faa774c8b227ca2833659af72ecb782e8e855aabc53c370695f6', style: 'serif' },
  'montserrat-400': { family: 'Montserrat', file: '/fonts/house-rules/montserrat-400.ttf', license: '/fonts/house-rules/OFL-montserrat.txt', sha256: 'ed28f8d2d423602b68b62946cff0a8a84f8cc1de09ce2da25166d3951f4c2fae', style: 'sans' },
  'montserrat-600': { family: 'Montserrat SemiBold', file: '/fonts/house-rules/montserrat-600.ttf', license: '/fonts/house-rules/OFL-montserrat.txt', sha256: '7d45ce2a058a0d303d1ac4dbd117eb087d87bd3fa64eecad6f318f58dafd2c7e', style: 'sans' },
  'barlow-condensed-500': { family: 'Barlow Condensed Medium', file: '/fonts/house-rules/barlow-condensed-500.ttf', license: '/fonts/house-rules/OFL-barlowcondensed.txt', sha256: '7651564020afbd72676a0350b60539ce821f7dfa425dfd87edb57dcd1c760870', style: 'sans' },
  // OMC Signature: WindSong (SIL OFL 1.1) with long beginning/ending swash glyphs added. Source design/fonts/omc-signature-ofl/.
  'omc-signature': { family: 'OMC Signature', file: '/fonts/omc-signature-ofl/OMCSignature-Regular.ttf', license: '/fonts/omc-signature-ofl/OFL.txt', sha256: 'f27bd65e32de6ee53cd0abebe028ef4cf759e9e6c37177159cfe1a689fb34858', style: 'script', swashSets: ['ss01', 'ss02', 'ss03'] },
  // Unmodified WindSong, kept for side-by-side review.
  'windsong': { family: 'WindSong', file: '/fonts/windsong/WindSong-Regular.ttf', license: '/fonts/windsong/OFL.txt', sha256: '44bea4f8cdb818e9df6eef5334c63915acb7f1877b239debb373277d16b0aac2', style: 'script' },
  // The first, pen-drawn OMC Signature (original, not OFL): source design/fonts/omc-signature/, license beside the file. Kept for comparison.
  'omc-signature-original': { family: 'OMC Signature Original', file: '/fonts/omc-signature/omc-signature.otf', license: '/fonts/omc-signature/LICENSE.md', sha256: '6c1fb16ca4a8196696085ac5c4b80a5fabbe13dc2a7530b8d44330af78017036', style: 'script', swashSets: ['ss01', 'ss02', 'ss03'] },
  'barokah': { family: 'Barokah Signature', file: '/fonts/barokah/BarokahSignature.ttf', license: '/fonts/barokah/LICENSE.txt', sha256: '51129a630f62281392ee5a00d6fd106dc7f3ed4d9048fcb9817cdeeb663a6967', style: 'script' },
  'allison': { family: 'Allison', file: '/fonts/our-children/allison.ttf', license: '/fonts/our-children/OFL-allison.txt', sha256: '990750bc970472808cef2fceaed3424c922e781aee99e57907a68a9932d3a066', style: 'script' },
} as const satisfies Record<string, FontSpec>;

export type FontKey = keyof typeof STUDIO_FONTS;
export const FONT_KEYS = Object.keys(STUDIO_FONTS) as FontKey[];
export const isFontKey = (k: unknown): k is FontKey => typeof k === 'string' && k in STUDIO_FONTS;
export type FontSet = Partial<Record<FontKey, GlyphFont>>;

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Loads fonts through a runtime-specific reader, refusing any file whose hash differs from the pin. */
export async function loadStudioFonts(
  fontkit: { create(bytes: Uint8Array): unknown },
  read: (file: string) => Promise<Uint8Array>,
  keys: readonly FontKey[],
): Promise<FontSet> {
  const out: FontSet = {};
  for (const k of new Set(keys)) {
    const bytes = await read(STUDIO_FONTS[k].file);
    if ((await sha256Hex(bytes)) !== STUDIO_FONTS[k].sha256) throw new Error(`font_checksum_${k}`);
    out[k] = fontkit.create(bytes) as GlyphFont;
  }
  return out;
}

/**
 * Server loader: loads every font it can, independently. A font that can't be fetched or fails its pinned hash
 * is left out (and reported), so only the designs that use it refuse to render (asset_missing); every other
 * product keeps working. A changed file is still never used.
 */
export async function loadAvailableStudioFonts(
  fontkit: { create(bytes: Uint8Array): unknown },
  read: (file: string) => Promise<Uint8Array>,
  keys: readonly FontKey[],
): Promise<{ fonts: FontSet; unavailable: FontKey[] }> {
  const fonts: FontSet = {};
  const unavailable: FontKey[] = [];
  for (const k of new Set(keys)) {
    try { Object.assign(fonts, await loadStudioFonts(fontkit, read, [k])); } catch { unavailable.push(k); }
  }
  return { fonts, unavailable };
}
