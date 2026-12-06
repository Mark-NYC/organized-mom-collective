/**
 * Print fonts for the Edge Functions: Barokah Signature and Cormorant Garamond, fetched from this site's
 * /fonts/ (the files the website preview uses) and refused unless their SHA-256 equals the pin in
 * studio/fonts.ts. Loaded once per function instance. There is no fallback font.
 */
import { loadStudioFonts } from '../studio/fonts.ts';
import type { Fonts } from './layout.ts';

export function createFontLoader(fontkit: { create(bytes: Uint8Array): unknown }, fetchFn: typeof fetch, baseUrl: string) {
  let cached: Promise<Fonts> | null = null;
  return (): Promise<Fonts> => {
    cached ??= (async () => {
      const set = await loadStudioFonts(fontkit, async (file) => {
        const r = await fetchFn(baseUrl.replace(/\/$/, '') + file, { redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(`font_fetch_${r.status}`);
        return new Uint8Array(await r.arrayBuffer());
      }, ['barokah', 'cormorant-garamond']);
      return { script: set.barokah!, serif: set['cormorant-garamond']! };
    })();
    cached.catch(() => { cached = null; });
    return cached;
  };
}
