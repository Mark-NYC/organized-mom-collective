/**
 * Checks a Family House Rules lifestyle mockup before upload, and measures where its blank canvas
 * front really is (AI image tools don't place a rectangle to the pixel).
 *
 *   node scripts/check-house-rules-mockup.mjs <image> <8x24|12x36>
 *
 * The mockup's front must be a flat light gray placeholder (#E6E6E6, docs/shop/HOUSE_RULES_MOCKUP_PROMPTS.md).
 * Prints the measured rectangle, its ratio and the `front` percentages for src/data/house-rules.ts.
 * Exit code 1 when the image isn't 1600 × 2000, the placeholder isn't found, it isn't 1:3 within 2%,
 * or it isn't flat (perspective or a texture the overlay would not cover).
 */
import sharp from 'sharp';

const [file, size] = process.argv.slice(2);
const EXPECTED = { '8x24': { x: 650, y: 360, w: 300, h: 900 }, '12x36': { x: 600, y: 240, w: 400, h: 1200 } }[size];
if (!file || !EXPECTED) {
  console.error('usage: node scripts/check-house-rules-mockup.mjs <image> <8x24|12x36>');
  process.exit(2);
}
const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const problems = [];
if (info.width !== 1600 || info.height !== 2000) problems.push(`image is ${info.width} × ${info.height}, expected 1600 × 2000`);

// Pixels close to the placeholder gray, searched around the expected spot.
const target = [0xe6, 0xe6, 0xe6], tol = 14;
const near = (x, y) => {
  const i = (y * info.width + x) * 3;
  return Math.abs(data[i] - target[0]) <= tol && Math.abs(data[i + 1] - target[1]) <= tol && Math.abs(data[i + 2] - target[2]) <= tol;
};
const cx = Math.round(((EXPECTED.x + EXPECTED.w / 2) / 1600) * info.width), cy = Math.round(((EXPECTED.y + EXPECTED.h / 2) / 2000) * info.height);
if (!near(cx, cy)) problems.push(`no placeholder gray (#E6E6E6) at the expected center (${cx}, ${cy})`);
// Walk out from the center along each axis until the gray stops (several rows/columns, take the median).
const median = (a) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)];
const edge = (dx, dy) => median([-0.3, -0.15, 0, 0.15, 0.3].map((f) => {
  let x = cx + (dy ? Math.round(f * EXPECTED.w) : 0), y = cy + (dx ? Math.round(f * EXPECTED.h) : 0);
  while (x > 0 && y > 0 && x < info.width - 1 && y < info.height - 1 && near(x + dx, y + dy)) { x += dx; y += dy; }
  return dx ? x : y;
}));
const left = edge(-1, 0), right = edge(1, 0), top = edge(0, -1), bottom = edge(0, 1);
const w = right - left + 1, h = bottom - top + 1;
const ratio = h / w;
if (Math.abs(ratio - 3) / 3 > 0.02) problems.push(`front ratio is 1:${ratio.toFixed(3)}, expected 1:3 (perspective, or the rectangle isn't the canvas front)`);
// Flatness: corners should be gray too (a skewed or textured front fails here).
for (const [x, y] of [[left + 4, top + 4], [right - 4, top + 4], [left + 4, bottom - 4], [right - 4, bottom - 4]]) {
  if (!near(x, y)) problems.push(`front corner near (${x}, ${y}) isn't flat placeholder gray`);
}
const pct = (n, of) => +((n / of) * 100).toFixed(3);
console.log(`Measured front: x ${left}, y ${top}, ${w} × ${h} px (1:${ratio.toFixed(3)}); planned x ${EXPECTED.x}, y ${EXPECTED.y}, ${EXPECTED.w} × ${EXPECTED.h}`);
console.log(`front: { left: ${pct(left, info.width)}, top: ${pct(top, info.height)}, width: ${pct(w, info.width)}, height: ${pct(h, info.height)} },`);
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log('✓ usable: paste the front line into the matching MOCKUPS slot in src/data/house-rules.ts and set ready: true');
