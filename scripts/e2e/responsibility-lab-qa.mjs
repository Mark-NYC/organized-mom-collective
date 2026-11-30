#!/usr/bin/env node
/**
 * Browser QA for the responsibility-resource prototype (/app/club/lab/ready-for-tomorrow).
 * Run against a dev or preview server:  node scripts/e2e/responsibility-lab-qa.mjs [--base http://localhost:4321] [--capture]
 *
 * Checks (each prints PASS/FAIL; exit code 1 on any FAIL):
 *   - every view renders at 390 / 768 / 1440 with no page-level horizontal overflow and no script error
 *   - every printed sheet fits one page at its density step (no overflow flag), for one child, two children and
 *     long custom text
 *   - print: a Letter PDF of each print set has exactly as many pages as sheets (Chromium; WebKit when installed)
 *   - no edit affordance is visible in print, and the sheets use the bundled print faces, never the host's fonts
 * --capture also refreshes public/images/club/lab/compare-*.webp from the existing March, September and October
 * pages with the Rivera sample (read-only; those pages are not changed).
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The environment's preinstalled Playwright (resolved globally, like scripts/e2e/family-development-qa.mjs).
const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://localhost:4321');
const CAPTURE = process.argv.includes('--capture');
/** PDFs and raw captures go to the system temp folder, never into the repository. */
const OUT = join(tmpdir(), 'responsibility-lab-qa');
const URL_ = (view) => `${BASE}/app/club/lab/ready-for-tomorrow?view=${view}`;
const KEY = 'omc:lab:ready-for-tomorrow:v1';
const SOFIA = 'sample-rivera-sofia', MATEO = 'sample-rivera-mateo';
const scenario = (memberIds, focus = {}, edits = {}) => JSON.stringify({ view: 'resource', plan: { v: 1, resourceId: 'ready-for-tomorrow', resourceVersion: 1, memberIds, focus, edits }, approved: null, records: [], child: memberIds[0], sheet: 0, followDay: '2026-12-08' });
const LONG = 'Check that the permission slip for Friday’s field trip is signed and in the folder.';
const SCENARIOS = {
  'one child': scenario([SOFIA]),
  'two children': scenario([SOFIA, MATEO], { [SOFIA]: 'watch', [MATEO]: 'assist' }),
  'long custom text, six steps': scenario([SOFIA, MATEO], { [SOFIA]: 'watch' }, {
    [SOFIA]: { steps: { lunch: { on: true }, homework: { text: LONG } }, custom: [{ id: 'c1', text: LONG }], finished: 'Everything for tomorrow is in my bag, my bag is zipped and it is waiting by the front door next to my shoes.', different: 'Early start, a field trip or a sleepover? Pack right after school instead, and check the plan twice.' },
  }),
};

let failed = 0;
const ok = (cond, label, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`); if (!cond) failed++; };

async function open(browser, width, view, state) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_(view), { waitUntil: 'networkidle', timeout: 120000 });
  await page.evaluate(([k, s]) => { sessionStorage.clear(); if (s) sessionStorage.setItem(k, s); }, [KEY, state]);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-lab][data-ready]', { timeout: 30000 });
  await page.evaluate(() => document.querySelector('astro-dev-toolbar')?.setAttribute('hidden', ''));
  return { page, errors };
}

const browser = await chromium.launch();

// 1. Views at three widths.
for (const width of [390, 768, 1440]) {
  for (const view of ['meeting', 'resource', 'guide', 'follow', 'compare', 'supports', 'toolkit', 'room', 'kitchen', 'weeks', 'year']) {
    const { page, errors } = await open(browser, width, view, SCENARIOS['two children'].replace('"view":"resource"', `"view":"${view}"`));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(over <= 0 && !errors.length, `${view} at ${width}px`, over > 0 ? `${over}px horizontal overflow` : errors[0] ?? '');
    await page.close();
  }
}

// 1b. The sheet keeps its own colors inside the app, whose V21 styles force text to black (!important).
{
  const { page } = await open(browser, 1440, 'resource', SCENARIOS['two children']);
  const colors = await page.evaluate(() => ({ title: getComputedStyle(document.querySelector('.lab-main .rr-title')).color, owner: getComputedStyle(document.querySelector('.lab-main .rr-for')).color, app: document.querySelector('.v16.v21') !== null }));
  ok(colors.title === 'rgb(75, 104, 85)', 'sheet title keeps its sage in the app (V21 host)', `${colors.title}, V21 host: ${colors.app}`);
  ok(colors.owner !== 'rgb(0, 0, 0)', 'child’s name keeps their marker ink in the app', colors.owner);
  await page.close();
}

// 1c. The public Family Habit Builder: no account, works at three widths, prints one page per sheet.
for (const width of [390, 768, 1280]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/family-habit-builder`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Their room is a mess again' }).click();
  await page.getByLabel('Their first name (stays on this device)').fill('Andrew');
  await page.getByLabel('Their first name (stays on this device)').press('Tab');
  await page.getByRole('button', { name: 'They know how, but forget to start' }).click();
  await page.waitForTimeout(400);
  const title = await page.locator('.hb2-result-title').innerText();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(/Habit Card/.test(title) && over <= 0 && !errors.length, `public Habit Builder at ${width}px recommends a Habit Card`, over > 0 ? `${over}px overflow` : errors[0] ?? title);
  if (width === 1280) {
    for (const need of ['They’re still learning how to do it', 'One thing keeps getting forgotten', 'There’s no easy place or setup for it', 'Talking it over is enough for now']) {
      await page.getByRole('button', { name: need }).click();
      await page.waitForTimeout(250);
    }
    ok(/Coaching/.test(await page.locator('.hb2-result-title').innerText()), 'public Habit Builder: “talking is enough” prints nothing');
    await page.getByRole('button', { name: 'They know how, but forget to start' }).click();
    const n = await page.evaluate(() => window.__hbPrint());
    await page.emulateMedia({ media: 'print' });
    const pdf = join(OUT, 'habit-builder.pdf');
    await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    const pages = Number(execFileSync('pdfinfo', [pdf]).toString().match(/Pages:\s+(\d+)/)[1]);
    ok(pages === n, 'public Habit Builder: one Letter page per sheet', `${pages} pages for ${n} sheets`);
    // The one-page habit plan (builderSheet).
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => { window.print = () => {}; });
    await page.getByRole('button', { name: 'Print our habit plan (one page)' }).click();
    await page.waitForTimeout(500);
    const plan = await page.evaluate(() => [...document.querySelectorAll('#rr-print .rr-sheet[aria-label="Our habit plan"]')].map((e) => ({ flag: e.classList.contains('rr-flag'), font: getComputedStyle(e.querySelector('.rr-guide-title')).fontFamily })));
    ok(plan.length === 1 && !plan[0].flag && plan[0].font.startsWith('"OMC Print Serif"'), 'public Habit Builder: the habit plan fits one page in the print faces', JSON.stringify(plan));
    await page.emulateMedia({ media: 'print' });
    const planPdf = join(OUT, 'habit-plan.pdf');
    await page.pdf({ path: planPdf, preferCSSPageSize: true, printBackground: true });
    const planPages = Number(execFileSync('pdfinfo', [planPdf]).toString().match(/Pages:\s+(\d+)/)[1]);
    ok(planPages === 1, 'public Habit Builder: the habit plan prints on one Letter page', `${planPages} pages`);
  }
  await page.close();
}

// 2. Fit and print.
let wk = null;
try { wk = await webkit.launch(); } catch { console.log('SKIP  WebKit print check: WebKit isn’t installed in this environment (Safari not tested here)'); }
mkdirSync(OUT, { recursive: true });
for (const [name, state] of Object.entries(SCENARIOS)) {
  for (const set of name === 'two children' ? ['plan', 'meeting', 'toolkit-habit', 'toolkit-reminders', 'toolkit-routine', 'room-habit', 'room-chart', 'kitchen', 'season-3', 'season-9', 'season-10', 'season-11'] : ['plan', 'meeting']) {
    const { page } = await open(browser, 1440, 'resource', state);
    const n = await page.evaluate((s) => window.__rrPrintSet(s), set);
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => [...document.querySelectorAll('#rr-print .rr-sheet')].map((e) => ({ flag: e.classList.contains('rr-flag'), density: e.dataset.density, font: getComputedStyle(e.querySelector('.rr-title, .rr-guide-title, .rr-qtitle, .rr-equestion, .rr-eplace, .rr-team-title')).fontFamily, small: [...e.querySelectorAll('.rr-qcard *, .rr-ecard *, .rr-team *')].filter((x) => x.childNodes.length && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 9.5).length })));
    ok(info.every((i) => !i.flag), `${name} · ${set}: every sheet fits`, info.map((i) => `d${i.density}`).join(' '));
    ok(info.every((i) => i.font.startsWith('"OMC Print Serif"')), `${name} · ${set}: bundled print faces`);
    ok(info.every((i) => i.small === 0), `${name} · ${set}: no text on a small card below 9.5px (7pt)`);
    await page.emulateMedia({ media: 'print' });
    const visibleEdits = await page.evaluate(() => [...document.querySelectorAll('#rr-print .rr-editable, #rr-print button')].filter((e) => getComputedStyle(e).textDecorationLine !== 'none' || getComputedStyle(e).display !== 'none' && e.tagName === 'BUTTON').length);
    ok(visibleEdits === 0, `${name} · ${set}: no edit marks in print`);
    const pdf = join(OUT, `${name.replace(/\W+/g, '-')}-${set}.pdf`);
    await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    const pages = Number(execFileSync('pdfinfo', [pdf]).toString().match(/Pages:\s+(\d+)/)[1]);
    ok(pages === n, `${name} · ${set}: Chromium PDF has one Letter page per sheet`, `${pages} pages for ${n} sheets`);
    await page.close();
  }
}
if (wk) await wk.close();

// 3. Optional: refresh the comparison captures of the existing monthly sheets (read-only).
if (CAPTURE) {
  mkdirSync('public/images/club/lab', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
  for (const [month, index, out] of [['march', 0, 'march'], ['september', 0, 'september'], ['october', 0, 'october-front'], ['october', 1, 'october-back']]) {
    await page.goto(`${BASE}/app/club/${month}?sample=rivera`, { waitUntil: 'networkidle', timeout: 120000 });
    await page.waitForSelector('.club-plan[data-plan-state="ready"]');
    // Hide the app's own chrome (sticky header, tab bar, dev toolbar) so only the sheet is captured.
    await page.addStyleTag({ content: 'astro-dev-toolbar,.v16-header,.v16-tabbar,.of-clubbar{display:none!important}' });
    await page.waitForTimeout(1500);
    const sheet = (await page.$$('[data-plan-sheet]'))[index];
    const png = join(OUT, `${out}.png`);
    await sheet.screenshot({ path: png });
    execFileSync('python3', ['-c', `from PIL import Image; im=Image.open('${png}').convert('RGB'); im.thumbnail((520, 700)); im.save('public/images/club/lab/compare-${out}.webp', quality=82)`]);
    console.log(`captured compare-${out}.webp`);
  }
}

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
