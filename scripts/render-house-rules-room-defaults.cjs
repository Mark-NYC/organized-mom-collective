/**
 * Renders each canvas room mockup with the DEFAULT design (as the live page shows it) at the photos'
 * native 1122 × 1402, for places that need a still image: the shop card, Product structured data,
 * the Pinterest feed (one per variant) and the order email.
 *
 *   npx astro dev --port 4321 &   then   node scripts/render-house-rules-room-defaults.cjs
 *
 * Writes public/images/shop/house-rules/mockups/house-rules-<slot>-default.webp and
 * public/email/family-house-rules.jpg (600 px wide, from the slim 12 × 36 scene).
 * The mockups themselves are never modified.
 */
const { chromium } = require('playwright');
const path = require('path');
const sharp = require(require.resolve('sharp', { paths: [path.join(__dirname, '..')] }));

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'public/images/shop/house-rules/mockups');
const BASE = process.env.HOUSE_RULES_BASE || 'http://localhost:4321';
const SLOTS = [['canvas-slim', '8x24'], ['canvas-thick', '8x24'], ['canvas-slim', '12x36'], ['canvas-thick', '12x36']];

(async () => {
  const browser = await chromium.launch();
  // First pass: how wide is the room frame at this viewport, so the screenshot comes out 1122 px wide.
  const probe = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
  await probe.goto(`${BASE}/family-house-rules`, { waitUntil: 'networkidle' });
  await probe.click('[data-tab=room]');
  const cssWidth = await probe.evaluate(() => document.querySelector('#room-frame').getBoundingClientRect().width);
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1122 / cssWidth })).newPage();
  await page.goto(`${BASE}/family-house-rules`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'astro-dev-toolbar{display:none!important}' });
  await page.click('[data-tab=room]');
  for (const [material, size] of SLOTS) {
    await page.click(`input[name=material][value="${material}"] >> xpath=..`);
    await page.click(`input[name=size][value="${size}"] >> xpath=..`);
    await page.waitForTimeout(600);
    const png = await (await page.$('#room-frame')).screenshot();
    const img = sharp(png).resize(1122, 1402, { fit: 'fill' });
    await img.clone().webp({ quality: 86 }).toFile(path.join(OUT, `house-rules-${material}-${size}-default.webp`));
    if (material === 'canvas-slim' && size === '12x36') {
      await sharp(png).resize(600, 750, { fit: 'fill' }).jpeg({ quality: 84, mozjpeg: true }).toFile(path.join(ROOT, 'public/email/family-house-rules.jpg'));
    }
    console.log(`✓ house-rules-${material}-${size}-default.webp`);
  }
  await browser.close();
})();
