#!/usr/bin/env node
/**
 * The Household Intelligence Lab, end to end on the isolated test backend: owner authorization (a helper admin and a
 * signed-out visitor see nothing of the Lab), then the owner reviews saved AI answers on the actual V21 Today and
 * Family Meeting, pair by pair. Screenshots for review. Never touches production; never calls a model (replay only).
 *
 *   PGHOST=localhost PGUSER=postgres bash scripts/e2e/family-db.sh
 *   E2E_DB=omc_family_e2e node scripts/e2e/test-backend.mjs &
 *   PUBLIC_INTEL_LAB=true PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 PUBLIC_SUPABASE_ANON_KEY=e2e-anon npx astro build
 *   node scripts/e2e/intel-lab-e2e.mjs <dist> [out=e2e-intel-lab]
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [SITE = 'dist', OUT = 'e2e-intel-lab'] = process.argv.slice(2);
const API = 'http://127.0.0.1:54321';
const PASSWORD = 'e2e-test-password';
mkdirSync(OUT, { recursive: true });
// The real Content-Security-Policy for the Lab (public/_headers), pointed at the local test backend instead of the project.
const LAB_CSP = readFileSync('public/_headers', 'utf8').split(/\n(?=\/)/).find((b) => b.startsWith('/preview/intelligence-lab/*'))
  .match(/Content-Security-Policy: (.+)/)[1].replaceAll('https://uvqhmlqwmgnohhduttip.supabase.co', API);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = [join(SITE, p), join(SITE, p, 'index.html'), join(SITE, `${p}.html`)].find((f) => existsSync(f) && statSync(f).isFile());
  if (!file) { res.writeHead(404); return res.end(); }
  const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' };
  if (p.startsWith('/preview/intelligence-lab')) headers['Content-Security-Policy'] = LAB_CSP;
  res.writeHead(200, headers); res.end(readFileSync(file));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://localhost:${srv.address().port}/preview/intelligence-lab`;
const sql = async (q) => (await (await fetch(`${API}/__test/sql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql: q }) })).json()).out;
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };

// Idempotent: the test backend may be reused between runs (each user exactly once).
await sql(`insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), e, now() from unnest(array['lab-owner@e2e.test', 'lab-helper@e2e.test']) as e where not exists (select 1 from auth.users u where u.email = e);
insert into public.admin_users (user_id, role) select id, 'owner' from auth.users where email = 'lab-owner@e2e.test' on conflict do nothing;
insert into public.admin_users (user_id, role) select id, 'helper' from auth.users where email = 'lab-helper@e2e.test' on conflict do nothing;`);

const browser = await chromium.launch();
const errors = [];
const signIn = async (page, email) => {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
};
console.log('Household Intelligence Lab: owner authorization and saved AI answers on the real screens');

// Signed out: the sign-in form, nothing of the Lab
let ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
let page = await ctx.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
check('signed out: only the sign-in form, no Lab', (await page.locator('input[type="password"]').count()) === 1 && (await page.locator('[data-lab]').count()) === 0);
await ctx.close();

// A helper admin: denied
ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
page = await ctx.newPage();
await signIn(page, 'lab-helper@e2e.test');
await page.waitForSelector('[data-lab-denied], [data-lab]', { timeout: 20000 }).catch(() => {});
check('a helper admin: "Owner only", no Lab', (await page.locator('[data-lab-denied]').count()) === 1 && (await page.locator('[data-lab]').count()) === 0);
await ctx.close();

// The owner: the Lab, saved AI answers, the pairs
ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
// Every request the owner's Lab makes to the backend: only sign-in and the owner check may ever leave the page.
const api = [];
page.on('request', (rq) => { if (rq.url().startsWith(API)) api.push(`${rq.method()} ${new URL(rq.url()).pathname}`); });
const blocked = [];
page.on('console', (m) => { if (/Content Security Policy|Refused to connect/i.test(m.text())) blocked.push(m.text().slice(0, 160)); });
await signIn(page, 'lab-owner@e2e.test');
await page.waitForSelector('[data-lab]', { timeout: 30000 }).catch(() => {});
check('the owner: the Lab opens', (await page.locator('[data-lab]').count()) === 1);
// Once the owner is confirmed, the session is revoked and cleared: the Lab holds no production credential.
await page.waitForTimeout(1500);
const kept = await page.evaluate(() => [localStorage.getItem('omc:v1:admin'), sessionStorage.getItem('omc:v1:admin')].filter(Boolean).length);
check('after the owner check the Lab holds no session (revoked and cleared)', kept === 0 && api.some((x) => /\/auth\/v1\/logout/.test(x)), [...new Set(api)].join(', '));
await page.selectOption('[data-lab-source]', 'replay');
const pairs = [['twin-a', 'twin-b', 'twins'], ['twin-b', 'twin-b-changed', 'gomez-change'], ['twin-a', 'twin-a-changed', 'parkers-change'], ['twin-b@1w', 'twin-b', 'gomez-history'], ['twin-a-quiet', 'twin-a', 'quiet']];
for (const [l, r, name] of pairs) {
  await page.selectOption('[data-lab-left]', l);
  await page.selectOption('[data-lab-right]', r);
  const seen = {};
  for (const route of ['today', 'meeting']) {
    await page.click(`[data-lab-route="${route}"]`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(OUT, `${name}-${route}.png`), fullPage: true });
    seen[route] = await page.evaluate((r) => [...document.querySelectorAll('[data-lab-world]')].map((c) => (r === 'today'
      ? [...c.querySelectorAll('[data-matter="suggestion"] .v21-card-title')].map((x) => x.textContent)
      : [...c.querySelectorAll('[data-carry]')].map((x) => `${x.getAttribute('data-carry-kind')}: ${x.querySelector('.v18-heads-title')?.textContent ?? ''}`))), route);
  }
  console.log(`  ${name}: today ${JSON.stringify(seen.today)} · meeting ${JSON.stringify(seen.meeting)}`);
}
// Advance simulated time: the same pairs on each checkpoint day (held items surface when their window opens).
const timed = [['twin-a', 'twin-b', 'twins'], ['twin-b', 'twin-b-changed', 'gomez-change'], ['twin-b@1w', 'twin-b', 'gomez-history'], ['twin-a-quiet', 'twin-a', 'quiet'], ['held-okafor', 'held-lindqvist', 'heldout']];
for (const [l, r, name] of timed) {
  await page.selectOption('[data-lab-left]', l);
  await page.selectOption('[data-lab-right]', r);
  const days = await page.$$eval('[data-lab-day] option', (os) => os.map((o) => o.value));
  for (const day of days) {
    await page.selectOption('[data-lab-day]', day);
    for (const route of ['today', 'meeting']) {
      await page.click(`[data-lab-route="${route}"]`);
      await page.waitForTimeout(2000);
      await page.screenshot({ path: join(OUT, `${name}-day${day}-${route}.png`), fullPage: true });
      const seen = await page.evaluate((rt) => [...document.querySelectorAll('[data-lab-world]')].map((c) => (rt === 'today'
        ? [...c.querySelectorAll('[data-matter="suggestion"] .v21-card-title')].map((x) => x.textContent)
        : [...c.querySelectorAll('[data-carry]')].map((x) => `${x.getAttribute('data-carry-kind')}: ${x.querySelector('.v18-heads-title')?.textContent ?? ''}`))), route);
      console.log(`  ${name} day ${day} ${route}: ${JSON.stringify(seen)}`);
    }
  }
  await page.selectOption('[data-lab-day]', days[0]);
}
check('the owner\'s Lab reached the backend only for sign-in and the owner check', api.length > 0 && api.every((x) => /^(POST|GET) \/auth\/v1\/|^POST \/rest\/v1\/rpc\/admin_whoami$/.test(x)), [...new Set(api)].join(', '));
// The policy really blocks a table read with the owner's session (as if Lab code tried to read households).
const probe = await page.evaluate(async (base) => { try { await fetch(`${base}/rest/v1/households?select=id`); return 'reached'; } catch { return 'blocked'; } }, API);
check('a household table read from the Lab page is blocked by the browser', probe === 'blocked');
check('the day control advances simulated time', (await page.locator('[data-lab-advance]').count()) === 1);
check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close(); srv.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall Lab checks passed');
process.exit(failures ? 1 : 0);
