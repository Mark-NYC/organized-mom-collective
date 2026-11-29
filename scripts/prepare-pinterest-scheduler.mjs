// Convert original listing photography to Pinterest-compatible JPEGs without altering artwork.
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
const source = new URL('../public/images/products/family-schedule-calendar-2027/', import.meta.url);
const dest = new URL('../public/images/pinterest/catalog/', import.meta.url);
await mkdir(dest, { recursive: true });
for (const [input, output] of [
  ['il_1588xN.8645639709_cqeg.webp', 'family-schedule-2027-cover.jpg'],
  ['il_1588xN.8645639919_d7tz.webp', 'family-schedule-2027-photo-2.jpg'],
  ['il_1588xN.8645639937_c62w.webp', 'family-schedule-2027-photo-3.jpg'],
]) {
  const { fileURLToPath } = await import('node:url');
  await sharp(fileURLToPath(new URL(input, source))).flatten({ background: '#ffffff' }).jpeg({ quality: 94 }).toFile(fileURLToPath(new URL(output, dest)));
}
