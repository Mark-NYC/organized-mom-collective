/**
 * Together Since listing photos, read at build time from public/images/shop/together-since/: the owner's
 * approved images, named 1.webp, 2.webp, … and shown in number order (README in that folder). Adding a file
 * there is all it takes to put it in the gallery.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'images/shop/together-since';

export function togetherSincePhotos(): { src: string; alt: string; caption: string }[] {
  let files: string[] = [];
  try { files = readdirSync(join(process.cwd(), 'public', DIR)); } catch { /* folder not there yet */ }
  return files
    .filter((f) => /^\d{1,2}\.(webp|jpe?g|png)$/i.test(f))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f, i) => ({ src: `/${DIR}/${f}`, alt: `Together Since personalized framed print, product photo ${i + 1}`, caption: `Product photo ${i + 1}` }));
}
