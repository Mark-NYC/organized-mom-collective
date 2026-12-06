/**
 * Together Since: personalized framed wedding and anniversary print (landscape 4:3).
 *
 * The single source of truth for what a customer can choose, how it is validated, how Etsy personalization
 * text is read, and which physical product each size is. The browser preview (src/pages/together-since.astro),
 * the checkout and admin Edge Functions and the print renderer (./layout.ts) all import this file, so the
 * preview IS the print geometry.
 *
 * Artwork: the owner-approved website generator (commit dd2a9be). Its 1600 × 1200 design space, fonts, fitting
 * boxes, heart vector and the five colorways are copied here unchanged (palettes from family-years/palettes.ts).
 *
 * Frames: the standard natural wood framed poster (docs/shop/FRAMED_WALL_ART_STANDARD.md) in its LANDSCAPE
 * (`_hor`) twins. Verified with the Gelato Product, Stock, Prices and Quote APIs on 2026-12-06:
 * ProductStatus activated, Orientation hor, Width × Height 400 × 300 and 600 × 450 mm, US supported,
 * US-CA in stock, same product cost and shipping as the portrait twins. Runtime-neutral.
 */
import { palettes } from '../family-years/palettes.ts';
import { BLEED_MM, GELATO_SURCHARGE_CENTS } from '../wall-art/catalog.ts';

export const PRODUCT_SLUG = 'together-since';
/** Bump when anything that changes printed geometry changes. Orders store it; fulfillment refuses a mismatch. */
export const DESIGN_VERSION = 'together-since-v1';
export const DEFAULT_HEADING = 'Together Since';

/** The approved generator's design space (SVG viewBox), landscape 4:3. */
export const DESIGN = { w: 1600, h: 1200 } as const;

// ------------------------------------------------------------------------------------- colorways

export const COLORWAYS = {
  ivory: { code: 'IV', ...palettes.ivory },
  'black-white': { code: 'BW', label: 'Black & White', paper: '#ffffff', ink: '#000000' },
  rust: { code: 'RU', ...palettes.rust },
  olive: { code: 'OL', ...palettes.olive },
  oxblood: { code: 'OX', ...palettes.oxblood },
} as const;
export type ColorKey = keyof typeof COLORWAYS;
export const COLOR_KEYS = Object.keys(COLORWAYS) as ColorKey[];
export const isColorKey = (k: unknown): k is ColorKey => typeof k === 'string' && k in COLORWAYS;

// ------------------------------------------------------------------------------------- sizes

const UID = (trim: string, inch: string) =>
  `framed_poster_${trim}-mm-${inch}-inch_natural-wood_wood_w12xt22-mm_plexiglass_${trim}-mm-${inch}-inch_200-gsm-80lb-uncoated_4-0_hor`;

// Website price = the live Etsy price (listing 4633692483, read 2026-12-06: $69.99 / $109.99), so the site never
// charges more than Etsy for the same print. That is below the wall art ladder ($79.99 / $119.99): 16 × 12 earns
// 23.5 % and 24 × 18 earns 29.0 % on the site (target 30 %, floor 15 %). Raising both is an owner decision.
export const SIZES = [
  {
    key: '16x12', code: '1612', variantKey: 'wood-16x12', label: '16 × 12 in', trimMm: { w: 400, h: 300 },
    productUid: UID('300x400', '12x16'), productCents: 3654, shippingCents: 1390, priceCents: 6999,
  },
  {
    key: '24x18', code: '2418', variantKey: 'wood-24x18', label: '24 × 18 in', trimMm: { w: 600, h: 450 },
    productUid: UID('450x600', '18x24'), productCents: 5177, shippingCents: 2190, priceCents: 10999,
  },
] as const;
export type SizeKey = typeof SIZES[number]['key'];
export type SizeSpec = typeof SIZES[number];
export const isSizeKey = (k: unknown): k is SizeKey => SIZES.some((s) => s.key === k);
export const sizeSpec = (k: SizeKey): SizeSpec => SIZES.find((s) => s.key === k)!;
export { BLEED_MM };
/** Ink must stay this far inside the trim: Gelato's 4 mm safe area plus the ~5 mm frame lip. */
export const MIN_CLEARANCE_MM = 9;
export const landedCents = (s: SizeSpec) => s.productCents + s.shippingCents + GELATO_SURCHARGE_CENTS;

/** All ten listing variants: SKU TS-<size>-<color>. */
export const VARIANTS = SIZES.flatMap((s) => COLOR_KEYS.map((c) => ({
  sku: `TS-${s.code}-${COLORWAYS[c].code}`, size: s.key, color: c, productUid: s.productUid, variantKey: s.variantKey,
})));
export const variantBySku = (sku: string) => VARIANTS.find((v) => v.sku === sku.trim().toUpperCase()) ?? null;

// ------------------------------------------------------------------------------------- personalization

export interface Personalization {
  size: SizeKey;
  color: ColorKey;
  first: string;
  second: string;
  /** ISO calendar date YYYY-MM-DD. Printed MM . DD . YYYY. */
  date: string;
  /** As typed (printed in capitals). Never empty after normalization: the default is "Together Since". */
  heading: string;
}

export const LIMITS = { name: 30, heading: 35, minYear: 1900, maxYear: 2099 } as const;
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’\-]*$/u;
const HEADING_RE = /^[\p{L}\p{M}\p{N} .'’&!\-]*$/u;

export type FieldError = { field: 'first' | 'second' | 'date' | 'heading' | 'size' | 'color'; code: string };

/** Typographic apostrophe, NFC, single spaces. */
export const cleanText = (s: string) => s.normalize('NFC').replace(/[‘ʼ`´']/g, '’').replace(/\s+/g, ' ').trim();

export function validDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < LIMITS.minYear || y > LIMITS.maxYear || mo < 1 || mo > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= days;
}

/** The date as the artwork prints it. */
export const printedDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${m} . ${d} . ${y}`; };
export const printedNames = (p: Pick<Personalization, 'first' | 'second'>) => `${p.first} & ${p.second}`;
export const printedHeading = (p: Pick<Personalization, 'heading'>) => p.heading.toLocaleUpperCase('en-US');

export function normalizePersonalization(raw: unknown): { ok: true; value: Personalization } | { ok: false; errors: FieldError[] } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const str = (k: string) => (typeof r[k] === 'string' ? cleanText(r[k] as string) : '');
  const size = r.size, color = r.color;
  if (!isSizeKey(size)) errors.push({ field: 'size', code: 'invalid' });
  if (!isColorKey(color)) errors.push({ field: 'color', code: 'invalid' });
  const name = (field: 'first' | 'second') => {
    const v = str(field);
    if (!v) errors.push({ field, code: 'required' });
    else if ([...v].length > LIMITS.name) errors.push({ field, code: 'too_long' });
    else if (!NAME_RE.test(v) || v.includes('&')) errors.push({ field, code: 'invalid_characters' });
    return v;
  };
  const first = name('first'), second = name('second');
  const date = typeof r.date === 'string' ? r.date.trim() : '';
  if (!validDate(date)) errors.push({ field: 'date', code: 'invalid' });
  const heading = str('heading') || DEFAULT_HEADING;
  if ([...heading].length > LIMITS.heading) errors.push({ field: 'heading', code: 'too_long' });
  else if (!HEADING_RE.test(heading)) errors.push({ field: 'heading', code: 'invalid_characters' });
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { size: size as SizeKey, color: color as ColorKey, first, second, date, heading } };
}

export const DEFAULT_DESIGN: Personalization = {
  size: '16x12', color: 'ivory', first: 'James', second: 'Elizabeth', date: '2014-06-14', heading: DEFAULT_HEADING,
};

// ------------------------------------------------------------------------------------- Etsy text

/**
 * Reads the Etsy personalization box. Instructions on the listing:
 *   "Enter both names, date (MM/DD/YYYY), and optional heading. Example: James & Elizabeth, 06/14/2014, Together Since."
 * Accepts commas, semicolons or line breaks between parts, "&", "and" or "+" between the names (or the two
 * names as separate parts), M/D/YYYY with / - or ., and written dates ("June 14, 2014"). Anything that would
 * need a guess (a two-digit year, a day-first date, three names, two candidate headings, no date) is NOT
 * resolved: it returns problems and the order is held for the owner's review.
 */
export interface ParsedEtsyText { first: string; second: string; date: string; heading: string; problems: string[] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WRITTEN_DATE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i;
const NUMERIC_DATE = /^(\d{1,2})\s*([/.\-])\s*(\d{1,2})\s*\2\s*(\d{2}|\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const pad = (n: number) => String(n).padStart(2, '0');

function readDate(part: string): { date: string } | { problem: string } | null {
  const s = part.trim().replace(/\.$/, '');
  const iso = ISO_DATE.exec(s);
  if (iso) {
    const d = `${iso[1]}-${pad(+iso[2])}-${pad(+iso[3])}`;
    return validDate(d) ? { date: d } : { problem: 'date_invalid' };
  }
  const m = NUMERIC_DATE.exec(s);
  if (!m) return null;
  if (m[4].length === 2) return { problem: 'date_two_digit_year' };
  const a = +m[1], b = +m[3], y = +m[4];
  if (a > 12 && b <= 12) return { problem: 'date_day_first' };
  const d = `${y}-${pad(a)}-${pad(b)}`;
  return validDate(d) ? { date: d } : { problem: 'date_invalid' };
}

export function parseEtsyPersonalization(raw: string): ParsedEtsyText {
  const problems: string[] = [];
  let text = raw.replace(/\r\n?/g, '\n').split('\n').map(cleanText).filter(Boolean).join('\n');
  let date = '';
  const written = WRITTEN_DATE.exec(text);
  if (written) {
    const d = `${written[3]}-${pad(MONTHS.indexOf(written[1].slice(0, 3).toLowerCase()) + 1)}-${pad(+written[2])}`;
    if (validDate(d)) date = d; else problems.push('date_invalid');
    text = text.replace(written[0], '\n');
  }
  const parts = text.split(/[,;\n|]+/).map((p) => p.trim().replace(/^[-–—:]+|[-–—:.]+$/g, '').trim()).filter(Boolean);
  const rest: string[] = [];
  for (const part of parts) {
    const unlabeled = part.replace(/^(?:date|wedding date|anniversary|special date)\s*:?\s*/i, '');
    const found = readDate(unlabeled);
    if (!found) { rest.push(part); continue; }
    if ('problem' in found) problems.push(found.problem);
    else if (date) problems.push('multiple_dates');
    else date = found.date;
  }
  if (!date && !problems.some((p) => p.startsWith('date_'))) problems.push('date_missing');

  let first = '', second = '', heading = '';
  const labeled = (s: string) => s.replace(/^(?:names?|couple|heading|title)\s*:\s*/i, '');
  const pair = rest.length ? labeled(rest[0]).split(/\s+(?:&|and|\+)\s+|\s*&\s*|\s*\+\s*/i) : [];
  if (pair.length === 2 && pair.every(Boolean)) {
    [first, second] = pair;
    rest.shift();
  } else if (pair.length > 2) {
    problems.push('more_than_two_names');
    rest.shift();
  } else if (rest.length >= 2 && !/\s(?:&|and|\+)\s/i.test(rest[1])) {
    // "James, Elizabeth, 06/14/2014[, heading]": the two names as separate parts.
    first = labeled(rest[0]); second = rest[1];
    rest.splice(0, 2);
  } else {
    problems.push('names_not_two');
    if (rest.length) rest.shift();
  }
  if (rest.length > 1) problems.push('ambiguous_heading');
  else if (rest.length === 1) heading = labeled(rest[0]);
  return { first, second, date, heading, problems };
}
