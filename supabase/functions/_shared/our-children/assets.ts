/**
 * Loads the embedded print assets (./assets/*.ts, generated) for the Edge Functions: the Allison
 * font, checksum-verified, and the three artwork masters as parsed paths. No network access.
 */
import { FONT } from './design.ts';
import { parseArtPath, type ArtPaths, type GlyphFont } from './layout.ts';
import { sha256Hex } from './pdf.ts';
import { ALLISON_BASE64, ALLISON_SHA256 } from './assets/allison.ts';
import { ART_PATHS } from './assets/artwork.ts';

export function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cached: Promise<{ font: GlyphFont; art: ArtPaths }> | null = null;

/** fontkit is passed in (npm:@pdf-lib/fontkit in Deno, the npm package in Node). */
export function embeddedAssets(fontkit: { create(bytes: Uint8Array): unknown }) {
  cached ??= (async () => {
    const bytes = base64Bytes(ALLISON_BASE64);
    const hash = await sha256Hex(bytes);
    if (hash !== FONT.sha256 || hash !== ALLISON_SHA256) throw new Error('font_checksum_mismatch_allison');
    return {
      font: fontkit.create(bytes) as GlyphFont,
      art: { 1: parseArtPath(ART_PATHS[1]), 2: parseArtPath(ART_PATHS[2]), 3: parseArtPath(ART_PATHS[3]) },
    };
  })();
  cached.catch(() => { cached = null; });
  return cached;
}
