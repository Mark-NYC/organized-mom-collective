/**
 * Together Since listing photos, read at build time from public/images/shop/together-since/.
 * The owner uploads approved photos there as 1.webp, 2.webp, … (README in that folder); the first one is the
 * /shop thumbnail and the gallery shows them in number order. Until any exist, the product page leads with the
 * live print preview and /shop uses the Gelato framed preview of the default design (shop-card.webp), which is
 * Gelato's own render of the exact print file, not a lifestyle photo.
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

export function togetherSinceShopImage(): { src: string; alt: string } {
  const [first] = togetherSincePhotos();
  return first
    ? { src: first.src, alt: 'Together Since personalized framed print with two names and a wedding date' }
    : { src: `/${DIR}/shop-card.webp`, alt: 'Together Since framed print, James & Elizabeth, 06 . 14 . 2014, in a natural wood frame' };
}
