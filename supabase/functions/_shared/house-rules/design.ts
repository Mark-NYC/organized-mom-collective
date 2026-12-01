/**
 * Personalized Family House Rules sign: one design definition shared by the customer preview
 * (src/pages/family-house-rules.astro), the checkout's server-side validation and the print-ready
 * PDF (./pdf.ts). Runtime-neutral (browser, Node, Deno): no imports beyond types, no platform APIs.
 *
 * Text is measured through a `Measurer`, so the browser (canvas) and the print renderer (fontkit)
 * run the same fitting rules on the same font files. The browser checks fit with a small extra
 * margin (`slack`), so anything the customer can order also fits when the server re-checks it.
 *
 * Gelato data below was read from the Gelato Product Catalog and Order Quote APIs on 2026-12-01
 * (catalogs canvas, framed-canvas, wood-prints, framed-posters). Details, costs and caveats:
 * supabase/GELATO.md → Family House Rules.
 */

/** Bump when anything that changes printed output changes (layout, fonts, page geometry). */
export const DESIGN_VERSION = 'family-house-rules-v1';
export const PRODUCT_SLUG = 'family-house-rules';

// ---------------------------------------------------------------------------------- fonts

export type FontKey = 'dancing-script' | 'cormorant-garamond' | 'libre-baskerville' | 'barlow-condensed-500' | 'montserrat-400' | 'montserrat-600';

/**
 * Self-hosted static instances, all SIL Open Font License 1.1 (commercial printed merchandise is
 * allowed; licenses ship beside the files). Three are the Family Values Poster's approved files,
 * reused byte for byte; Montserrat is the worksheet font, subset; Barlow Condensed is new.
 * `path` serves <key>.ttf (print, checksum-pinned) and <key>.woff2 (browser): same outlines and
 * metrics. Vertical metrics: hhea = OS/2 typo with USE_TYPO_METRICS set, so browsers agree.
 */
export const FONTS: Record<FontKey, { family: string; cssFamily: string; path: string; unitsPerEm: number; ascent: number; descent: number; sha256: string }> = {
  'dancing-script': { family: 'Dancing Script', cssFamily: 'OMC Dancing Script', path: '/fonts/family-values/', unitsPerEm: 1000, ascent: 920, descent: -280, sha256: 'db13ec3bebb50fc671937cfcf77060ea06d6526186a0910791243e89989c7eeb' },
  'cormorant-garamond': { family: 'Cormorant Garamond', cssFamily: 'OMC Cormorant Garamond', path: '/fonts/family-values/', unitsPerEm: 1000, ascent: 924, descent: -287, sha256: 'f36955bf684bc3e46d70a609fa59fec9bcac68994aa43761f15b1174d7b53ed6' },
  'libre-baskerville': { family: 'Libre Baskerville', cssFamily: 'OMC Libre Baskerville', path: '/fonts/family-values/', unitsPerEm: 1000, ascent: 970, descent: -270, sha256: '85e2c6177bc9398b028923413204ff26c1425ff6959d29bd2655fbbd5f3ae24b' },
  'barlow-condensed-500': { family: 'Barlow Condensed Medium', cssFamily: 'OMC Barlow Condensed', path: '/fonts/house-rules/', unitsPerEm: 1000, ascent: 1000, descent: -200, sha256: '7651564020afbd72676a0350b60539ce821f7dfa425dfd87edb57dcd1c760870' },
  'montserrat-400': { family: 'Montserrat', cssFamily: 'OMC Montserrat', path: '/fonts/house-rules/', unitsPerEm: 1000, ascent: 968, descent: -251, sha256: 'ed28f8d2d423602b68b62946cff0a8a84f8cc1de09ce2da25166d3951f4c2fae' },
  'montserrat-600': { family: 'Montserrat SemiBold', cssFamily: 'OMC Montserrat SemiBold', path: '/fonts/house-rules/', unitsPerEm: 1000, ascent: 968, descent: -251, sha256: '7d45ce2a058a0d303d1ac4dbd117eb087d87bd3fa64eecad6f318f58dafd2c7e' },
};

/**
 * Characters every house-rules font can print, including the upper-case forms of each (two
 * templates set text in capitals). Input outside it is refused, so print never falls back.
 */
export const SUPPORTED_CHARACTERS =
  " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~" +
  '¡¢£¥§©«®°±·»¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþ' +
  '–—‘’“”•…';
const SUPPORTED = new Set(SUPPORTED_CHARACTERS);

// ------------------------------------------------------------------------------- products

export type MaterialKey = 'canvas-slim' | 'canvas-thick' | 'wood-10' | 'wood-20';
export type SizeKey = '8x24' | '12x36';

export interface Material {
  key: MaterialKey; label: string; short: string; kind: 'canvas' | 'wood';
  detail: string;
  /** Canvas: artwork per side that wraps around the frame and back (Gelato's formula: wrap + 15 mm). */
  wrapMm?: number;
  /** Wood: bleed per side. */
  bleedMm?: number;
  /** Keep every letter at least this far inside the visible front. */
  safeMm: number;
  /** Shown before the owner switches anything on; wood stays hidden until it is enabled (thin margins). */
  offeredAtLaunch: boolean;
  hanging: string;
}

/**
 * Canvas wrap per Gelato's help center ("How do I upload my design for a canvas", read 2026-12-01):
 * file = front + (34 mm × 2) + (15 mm × 2) for slim (2 cm) frames, 40 mm instead of 34 for thick (4 cm).
 * Wood prints: Gelato's general PDF rule, 4 mm bleed on all sides (the wood article states none).
 */
export const MATERIALS: Record<MaterialKey, Material> = {
  'canvas-slim': {
    key: 'canvas-slim', label: 'Slim canvas', short: 'Slim canvas', kind: 'canvas', wrapMm: 34 + 15, safeMm: 12, offeredAtLaunch: true,
    detail: 'Gallery-wrapped canvas on a 0.8 in (2 cm) FSC wood frame. Your background color wraps around the edges.',
    hanging: 'Arrives ready to hang with a mounting kit.',
  },
  'canvas-thick': {
    key: 'canvas-thick', label: 'Gallery canvas (thick)', short: 'Thick canvas', kind: 'canvas', wrapMm: 40 + 15, safeMm: 12, offeredAtLaunch: true,
    detail: 'Gallery-wrapped canvas on a deeper 1.6 in (4 cm) FSC wood frame for a bolder profile. Your background color wraps around the edges.',
    hanging: 'Arrives ready to hang with a mounting kit.',
  },
  'wood-10': {
    key: 'wood-10', label: 'Wood print, 10 mm', short: 'Wood 10 mm', kind: 'wood', bleedMm: 4, safeMm: 6, offeredAtLaunch: false,
    detail: 'Printed directly on 10 mm birch-faced plywood. The wood grain shows softly through the color.',
    hanging: 'Comes with a metal hook and double-sided tape.',
  },
  'wood-20': {
    key: 'wood-20', label: 'Wood print, 20 mm', short: 'Wood 20 mm', kind: 'wood', bleedMm: 4, safeMm: 6, offeredAtLaunch: false,
    detail: 'Printed directly on 20 mm birch-faced plywood. The wood grain shows softly through the color.',
    hanging: 'Mounting hangers included; screws or nails are not.',
  },
};
export const MATERIAL_ORDER: MaterialKey[] = ['canvas-slim', 'canvas-thick', 'wood-10', 'wood-20'];

export const SIZES: Record<SizeKey, { label: string; note: string }> = {
  '8x24': { label: '8 × 24 in', note: 'Fits beside a door or in a narrow hallway' },
  '12x36': { label: '12 × 36 in', note: 'A statement piece for an entry or kitchen wall' },
};
export const SIZE_ORDER: SizeKey[] = ['8x24', '12x36'];

export interface Variant {
  key: string; material: MaterialKey; size: SizeKey; productUid: string; priceCents: number;
  /** The visible front Gelato produces, mm (exactly 1:3 for every variant). */
  frontMm: { w: number; h: number };
  sizeLabel: string;
}

/**
 * Verified 2026-12-01: each UID supports the US and quoted US fulfillment ("fulfillmentCountry": "US").
 * Canvas uses the true-inch formats. Wood uses the metric formats (20 × 60 cm, 30 × 90 cm): their
 * inch-named twins list the US as not supported. Framed canvas and framed posters have no
 * US-fulfillable 1:3 size, so no frame is offered (and none is drawn in previews).
 * Retail includes US shipping, as on the poster.
 */
export const VARIANTS: Variant[] = [
  { key: 'canvas-slim-8x24', material: 'canvas-slim', size: '8x24', productUid: 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', priceCents: 6900, frontMm: { w: 203.2, h: 609.6 }, sizeLabel: '8 × 24 in' },
  { key: 'canvas-slim-12x36', material: 'canvas-slim', size: '12x36', productUid: 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-slim_cl_4-0_ver', priceCents: 10900, frontMm: { w: 304.8, h: 914.4 }, sizeLabel: '12 × 36 in' },
  { key: 'canvas-thick-8x24', material: 'canvas-thick', size: '8x24', productUid: 'canvas_s_product_cf_8x24-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', priceCents: 8900, frontMm: { w: 203.2, h: 609.6 }, sizeLabel: '8 × 24 in' },
  { key: 'canvas-thick-12x36', material: 'canvas-thick', size: '12x36', productUid: 'canvas_s_product_cf_12x36-inch_cm_canvas_cthck_wood-fsc-thick_cl_4-0_ver', priceCents: 13900, frontMm: { w: 304.8, h: 914.4 }, sizeLabel: '12 × 36 in' },
  { key: 'wood-10-8x24', material: 'wood-10', size: '8x24', productUid: 'wood_200x600-mm-8x24-inch_lined-plywood_10-mm_hor-grain_4-0_ver', priceCents: 11900, frontMm: { w: 200, h: 600 }, sizeLabel: '8 × 24 in (20 × 60 cm)' },
  { key: 'wood-10-12x36', material: 'wood-10', size: '12x36', productUid: 'wood_300x900-mm-12x36-inch_lined-plywood_10-mm_hor-grain_4-0_ver', priceCents: 15900, frontMm: { w: 300, h: 900 }, sizeLabel: '12 × 36 in (30 × 90 cm)' },
  { key: 'wood-20-8x24', material: 'wood-20', size: '8x24', productUid: 'wood_200x600-mm-8x24-inch_lined-plywood_20-mm_hor-grain_4-0_ver', priceCents: 14900, frontMm: { w: 200, h: 600 }, sizeLabel: '8 × 24 in (20 × 60 cm)' },
  { key: 'wood-20-12x36', material: 'wood-20', size: '12x36', productUid: 'wood_300x900-mm-12x36-inch_lined-plywood_20-mm_hor-grain_4-0_ver', priceCents: 19900, frontMm: { w: 300, h: 900 }, sizeLabel: '12 × 36 in (30 × 90 cm)' },
];
export const variantFor = (material: MaterialKey, size: SizeKey) => VARIANTS.find((v) => v.material === material && v.size === size)!;
export const DEFAULT_MATERIAL: MaterialKey = 'canvas-slim';
export const DEFAULT_SIZE: SizeKey = '12x36';

// ---------------------------------------------------------------------------------- colors

export interface Swatch { key: string; label: string; hex: string }
export const BACKGROUNDS: Swatch[] = [
  { key: 'warm-white', label: 'Warm white', hex: '#F6F2EA' },
  { key: 'ivory', label: 'Ivory', hex: '#F0E7D6' },
  { key: 'linen', label: 'Linen', hex: '#E5DDD0' },
  { key: 'sage', label: 'Soft sage', hex: '#D7DDCD' },
  { key: 'greige', label: 'Greige', hex: '#CDC4B6' },
  { key: 'charcoal', label: 'Charcoal', hex: '#302F2C' },
  { key: 'espresso', label: 'Espresso', hex: '#3A2F28' },
];
export const TEXT_COLORS: Swatch[] = [
  { key: 'black', label: 'Soft black', hex: '#1E1D1B' },
  { key: 'charcoal', label: 'Charcoal', hex: '#3B3936' },
  { key: 'espresso', label: 'Espresso', hex: '#4A3B30' },
  { key: 'olive', label: 'Olive', hex: '#4D5843' },
  { key: 'navy', label: 'Navy', hex: '#2D394A' },
  { key: 'cream', label: 'Cream', hex: '#F1E8D8' },
  { key: 'white', label: 'Warm white', hex: '#FAF7F1' },
];
const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => { const [r, g, b] = hexToRgb(hex).map(channel); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** WCAG contrast ratio. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Text on a wall from across a room: at least WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;
/** `t` of the way from `a` to `b`, as a hex color (accents: dividers, numbers). */
export function mix(a: string, b: string, t: number) {
  const [p, q] = [hexToRgb(a), hexToRgb(b)];
  return '#' + p.map((v, i) => Math.round((v + (q[i] - v) * t) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export { hexToRgb };

// ------------------------------------------------------------------------------ templates

export type TemplateId = 'farmhouse' | 'serif' | 'minimal';
export const TEMPLATES: { id: TemplateId; name: string; blurb: string; background: string; text: string; fonts: FontKey[] }[] = [
  { id: 'farmhouse', name: 'Modern Farmhouse', blurb: 'Condensed capitals, a thin rule and a handwritten family name.', background: 'warm-white', text: 'black', fonts: ['barlow-condensed-500', 'dancing-script'] },
  { id: 'serif', name: 'Timeless Serif', blurb: 'An editorial serif with a fine double border and small ornaments.', background: 'ivory', text: 'espresso', fonts: ['cormorant-garamond', 'libre-baskerville'] },
  { id: 'minimal', name: 'Modern Minimalist', blurb: 'Clean, left-aligned type with numbered rules. Calm and Scandinavian.', background: 'linen', text: 'charcoal', fonts: ['montserrat-600', 'montserrat-400'] },
];

// -------------------------------------------------------------------------- personalization

export const HEADINGS = [
  { id: 'our-house-rules', label: 'Our House Rules' },
  { id: 'family-name', label: 'The [Family Name] Family' },
  { id: 'in-this-home', label: 'In This Home' },
  { id: 'our-family-agreements', label: 'Our Family Agreements' },
  { id: 'our-family-values', label: 'Our Family Values' },
  { id: 'what-matters', label: 'What Matters to Us' },
  { id: 'custom', label: 'Write my own' },
] as const;
export type HeadingId = (typeof HEADINGS)[number]['id'];

export const LIMITS = { family: 22, heading: 28, rule: 44, minRules: 5, maxRules: 15 } as const;
export const DEFAULT_RULES = [
  'Be kind.', 'Tell the truth.', 'Keep your word.', 'Help each other.', 'Take responsibility.',
  'Listen with respect.', 'Say you’re sorry.', 'Forgive freely.', 'Leave things better.', 'Have fun together.',
];
/** Ideas offered as one-tap additions (not in the defaults). */
export const RULE_IDEAS = [
  'Do your best.', 'Clean up after yourself.', 'Use kind words.', 'Ask for help.', 'Try new things.',
  'Share and take turns.', 'Be grateful.', 'Laugh often.', 'Hug every day.', 'We do hard things.',
  'Everyone helps.', 'Show up for each other.', 'Put phones away at dinner.', 'Say please and thank you.',
];

export interface Personalization {
  template: TemplateId;
  family: string;
  heading: HeadingId;
  customHeading: string;
  rules: string[];
  background: string;
  text: string;
  material: MaterialKey;
  size: SizeKey;
}

export const DEFAULT_DESIGN: Personalization = {
  template: 'farmhouse', family: 'Anderson', heading: 'our-house-rules', customHeading: '', rules: [...DEFAULT_RULES],
  background: 'warm-white', text: 'black', material: DEFAULT_MATERIAL, size: DEFAULT_SIZE,
};

const clean = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const unsupported = (s: string) => [...s].some((c) => !SUPPORTED.has(c));
export const unsupportedCharacters = (s: string) => [...new Set([...s].filter((c) => !SUPPORTED.has(c)))];

/** The heading text as printed. */
export function headingText(p: Pick<Personalization, 'heading' | 'customHeading' | 'family'>) {
  if (p.heading === 'family-name') return `The ${clean(p.family) || 'Your'} Family`;
  if (p.heading === 'custom') return clean(p.customHeading) || 'Our House Rules';
  return HEADINGS.find((h) => h.id === p.heading)?.label ?? 'Our House Rules';
}
/** The family line under or after the rules, or '' (none when the heading already names the family). */
export function familyLine(p: Pick<Personalization, 'heading' | 'family'>) {
  return p.heading === 'family-name' || !clean(p.family) ? '' : `The ${clean(p.family)} Family`;
}

/** Strict validation, no fonts needed. Fit (no overflow) is checked separately by `fitDesign`. */
export function normalizePersonalization(input: unknown): { ok: true; value: Personalization } | { ok: false; errors: string[] } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const text = (label: string, v: unknown, max: number, required: boolean) => {
    const s = clean(v);
    if (!s) { if (required) errors.push(`${label} is required`); }
    else if ([...s].length > max) errors.push(`${label} is longer than ${max} characters`);
    else if (unsupported(s)) errors.push(`${label} has characters the fonts can't print`);
    return s;
  };
  const template = TEMPLATES.find((t) => t.id === raw.template)?.id;
  if (!template) errors.push('Unknown design');
  const heading = HEADINGS.find((h) => h.id === raw.heading)?.id;
  if (!heading) errors.push('Unknown heading');
  const family = text('Family name', raw.family, LIMITS.family, heading === 'family-name');
  const customHeading = heading === 'custom' ? text('Heading', raw.customHeading, LIMITS.heading, true) : '';
  let rules: string[] = [];
  if (!Array.isArray(raw.rules)) errors.push('Rules are missing');
  else {
    rules = raw.rules.map((r, i) => text(`Rule ${i + 1}`, r, LIMITS.rule, true));
    if (rules.length < LIMITS.minRules || rules.length > LIMITS.maxRules) errors.push(`Choose between ${LIMITS.minRules} and ${LIMITS.maxRules} rules`);
  }
  const background = BACKGROUNDS.find((c) => c.key === raw.background);
  const textColor = TEXT_COLORS.find((c) => c.key === raw.text);
  if (!background || !textColor) errors.push('Unknown color');
  else if (contrast(background.hex, textColor.hex) < MIN_CONTRAST) errors.push('Text color is too close to the background to read');
  const material = MATERIAL_ORDER.find((m) => m === raw.material);
  if (!material) errors.push('Unknown material');
  const size = SIZE_ORDER.find((s) => s === raw.size);
  if (!size) errors.push('Unknown size');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { template: template!, family, heading: heading!, customHeading, rules, background: background!.key, text: textColor!.key, material: material!, size: size! } };
}

// ----------------------------------------------------------------------------------- layout

/** Width of `text` at `size` design units including `spacing` em after every character but the last. */
export interface Measurer { width(font: FontKey, text: string, size: number, spacing: number): number }

export interface TextRun {
  id: string; text: string; font: FontKey; size: number;
  /** Left edge and baseline, design units. */
  x: number; baseline: number;
  letterSpacing: number; width: number; color: string;
}
export type Shape =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number; color: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; width: number; color: string }
  | { kind: 'diamond'; cx: number; cy: number; r: number; color: string };
export interface Layout { width: number; height: number; background: string; runs: TextRun[]; shapes: Shape[] }

export type FitIssue =
  | { code: 'too_much_text' }
  | { code: 'rule_too_long'; index: number }
  | { code: 'heading_too_long' }
  | { code: 'family_too_long' };
export interface Fit { ok: boolean; issues: FitIssue[]; layout: Layout; ruleSize: number; minRuleSize: number }

/** The design box: 300 × 900 units, exactly the 1:3 front of every variant. */
export const DESIGN = { width: 300, height: 900 } as const;

const em = (font: FontKey) => (FONTS[font].ascent - FONTS[font].descent) / FONTS[font].unitsPerEm;
const asc = (font: FontKey) => FONTS[font].ascent / FONTS[font].unitsPerEm;
const upper = (s: string) => s.toLocaleUpperCase('en-US');

interface TextStyle { font: FontKey; spacing: number; caps: boolean; lineHeight: number }

/**
 * Balanced wrapping: the fewest lines greedy wrapping needs, then the break points that make the
 * longest line as short as possible (no long line over a lonely last word). `null` = a single
 * word wider than the box.
 */
export function wrap(m: Measurer, st: TextStyle, raw: string, size: number, maxWidth: number): string[] | null {
  // Words, plus break points after hyphens ("Montgomery-|Fitzgerald"), joined back without a space.
  const words = (st.caps ? upper(raw) : raw).split(' ').filter(Boolean).flatMap((word) => word.split(/(?<=[-–—])(?=.)/).map((part, i, all) => (i < all.length - 1 ? part + '\u0000' : part)));
  if (!words.length) return [];
  const join = (parts: string[]) => parts.join(' ').replace(/\u0000 /g, '').replace(/\u0000$/, '');
  const w = (s: string) => m.width(st.font, s.replace(/\u0000/g, ''), size, st.spacing);
  if (words.some((x) => w(x) > maxWidth)) return null;
  let count = 1, line = '';
  for (const word of words) {
    const next = line ? join([line, word]) : word;
    if (w(next) > maxWidth && line) { count++; line = word; } else line = next;
  }
  if (count === 1) return [join(words)];
  // best[i][k]: smallest possible longest line splitting words[i..] into k lines.
  const n = words.length;
  const memo = new Map<string, { max: number; lines: string[] } | null>();
  const solve = (i: number, k: number): { max: number; lines: string[] } | null => {
    const key = `${i}:${k}`;
    if (memo.has(key)) return memo.get(key)!;
    let best: { max: number; lines: string[] } | null = null;
    if (k === 1) {
      const s = join(words.slice(i));
      best = w(s) <= maxWidth ? { max: w(s), lines: [s] } : null;
    } else {
      for (let j = i + 1; j <= n - (k - 1); j++) {
        const s = join(words.slice(i, j));
        const lw = w(s);
        if (lw > maxWidth) break;
        const rest = solve(j, k - 1);
        if (rest && (!best || Math.max(lw, rest.max) < best.max)) best = { max: Math.max(lw, rest.max), lines: [s, ...rest.lines] };
      }
    }
    memo.set(key, best);
    return best;
  };
  return solve(0, count)?.lines ?? null;
}

interface Block { lines: string[]; size: number; st: TextStyle }
const blockHeight = (b: Block) => b.lines.length * b.size * b.st.lineHeight;

/**
 * Largest size from max down to min (0.25 steps) where `raw` wraps into at most `prefer` lines inside
 * maxWidth; only if nothing fits that way, the same with up to `maxLines` lines. A name stays on one
 * line when it can, a heading keeps its intended shape, and long words still get a place to go.
 */
function fitText(m: Measurer, st: TextStyle, raw: string, max: number, min: number, maxWidth: number, maxLines: number, prefer = maxLines): Block | null {
  for (const limit of [...new Set([Math.min(prefer, maxLines), maxLines])]) {
    for (let s = max; s >= min - 1e-9; s -= 0.25) {
      const lines = wrap(m, st, raw, s, maxWidth);
      if (lines && lines.length <= limit) return { lines, size: s, st };
    }
  }
  return null;
}

interface RulesSpec {
  st: TextStyle; max: number; min: number; maxLines: number;
  /** Space between rules: as generous as fits, never below min. */
  gapMax: number; gapMin: number;
}
interface RulesFit { size: number; gap: number; blocks: string[][]; height: number; tooLong: number[] }

/**
 * Fits the rule list into `height`: the biggest type that fits, keeping each rule to `maxLines`.
 * Space between rules gives way first (down to gapMin); only then does the type get smaller, and
 * never below `min` (the readable floor). Anything that would need less is refused, not squeezed.
 */
function fitRules(m: Measurer, spec: RulesSpec, rules: string[], width: number, height: number): RulesFit {
  // One line per rule reads best; wrapping wins only when it buys clearly larger type.
  const wrapped = fitRulesAt(m, spec, rules, width, height);
  if (spec.maxLines === 1 || wrapped.tooLong.length) return wrapped;
  const single = fitRulesAt(m, { ...spec, maxLines: 1 }, rules, width, height);
  const fits = (f: RulesFit) => !f.tooLong.length && f.gap >= spec.gapMin * (f.size / spec.max) - 1e-9;
  return fits(single) && single.size >= wrapped.size * 0.7 ? single : wrapped;
}

function fitRulesAt(m: Measurer, spec: RulesSpec, rules: string[], width: number, height: number): RulesFit {
  let last: RulesFit | null = null;
  for (let s = spec.max; s >= spec.min - 1e-9; s -= 0.25) {
    const wrapped = rules.map((r) => wrap(m, spec.st, r, s, width));
    const tooLong = wrapped.flatMap((l, i) => (!l || l.length > spec.maxLines ? [i] : []));
    const lines = wrapped.reduce((a, l) => a + (l?.length ?? spec.maxLines), 0);
    const text = lines * s * spec.st.lineHeight;
    const gaps = Math.max(0, rules.length - 1);
    const gap = gaps ? Math.min(spec.gapMax * (s / spec.max), (height - text) / gaps) : 0;
    last = { size: s, gap, blocks: wrapped.map((l) => l ?? []), height: text + gap * gaps, tooLong };
    if (!tooLong.length && gap >= spec.gapMin * (s / spec.max) && text + gaps * spec.gapMin * (s / spec.max) <= height) return last;
  }
  return last!;
}

function runsFor(m: Measurer, id: string, b: Block, top: number, align: { kind: 'center'; cx: number } | { kind: 'left'; x: number }, color: string): TextRun[] {
  const lh = b.size * b.st.lineHeight;
  return b.lines.map((text, i) => {
    const width = m.width(b.st.font, text, b.size, b.st.spacing);
    const center = top + i * lh + lh / 2;
    const baseline = center - (em(b.st.font) * b.size) / 2 + asc(b.st.font) * b.size;
    const x = align.kind === 'center' ? align.cx - width / 2 : align.x;
    return { id: b.lines.length > 1 ? `${id}-${i}` : id, text, font: b.st.font, size: b.size, x, baseline, letterSpacing: b.st.spacing, width, color };
  });
}

interface Frame { m: Measurer; p: Personalization; bg: string; fg: string; accent: string; slack: number }

/** A template returns its layout plus anything that didn't fit. */
type TemplateLayout = (f: Frame) => Omit<Fit, 'ok'>;

const RULE_FLOOR = 8; // design units: ≈ 15 pt on an 8 × 24 in sign, ≈ 23 pt on 12 × 36 in

// ---- Modern Farmhouse: spaced condensed capitals, thin rules, handwritten family name (centered)
const farmhouse: TemplateLayout = ({ m, p, fg, accent, slack }) => {
  const W = DESIGN.width, cx = W / 2, mx = 38 * slack, contentW = W - 2 * mx;
  const caps: TextStyle = { font: 'barlow-condensed-500', spacing: 0.28, caps: true, lineHeight: 1.25 };
  const script: TextStyle = { font: 'dancing-script', spacing: 0, caps: false, lineHeight: 1.15 };
  const ruleSt: TextStyle = { font: 'barlow-condensed-500', spacing: 0.12, caps: true, lineHeight: 1.22 };
  const runs: TextRun[] = [], shapes: Shape[] = [], issues: FitIssue[] = [];
  let y = 74;
  const nameIsHeading = p.heading === 'family-name';
  if (nameIsHeading) {
    const b = fitText(m, script, headingText(p), 50, 22, contentW + 16, 2, 1);
    if (!b) issues.push({ code: 'heading_too_long' });
    else { runs.push(...runsFor(m, 'heading', b, y, { kind: 'center', cx }, fg)); y += blockHeight(b); }
  } else {
    const b = fitText(m, caps, headingText(p), 24, 15, contentW, 2);
    if (!b) issues.push({ code: 'heading_too_long' });
    else { runs.push(...runsFor(m, 'heading', b, y, { kind: 'center', cx }, fg)); y += blockHeight(b); }
  }
  y += 22;
  shapes.push({ kind: 'line', x1: cx - 34, y1: y, x2: cx + 34, y2: y, width: 0.9, color: accent });
  const top = y + 34;
  let bottom = DESIGN.height - 74;
  const family = familyLine(p);
  if (family) {
    const b = fitText(m, script, family, 40, 22, contentW + 16, 2, 1);
    if (!b) issues.push({ code: 'family_too_long' });
    else {
      const h = blockHeight(b);
      runs.push(...runsFor(m, 'family', b, bottom - h, { kind: 'center', cx }, fg));
      bottom -= h + 26;
      shapes.push({ kind: 'line', x1: cx - 34, y1: bottom, x2: cx + 34, y2: bottom, width: 0.9, color: accent });
      bottom -= 34;
    }
  }
  const spec: RulesSpec = { st: ruleSt, max: 26, min: RULE_FLOOR, maxLines: 2, gapMax: 62, gapMin: 9 };
  const fit = fitRules(m, spec, p.rules, contentW, bottom - top);
  let ry = top + Math.max(0, (bottom - top - fit.height) / 2);
  fit.blocks.forEach((lines, i) => {
    const b = { lines, size: fit.size, st: ruleSt };
    runs.push(...runsFor(m, `rule-${i}`, b, ry, { kind: 'center', cx }, fg));
    ry += blockHeight(b) + fit.gap;
  });
  return { issues: [...issues, ...fitIssues(fit, spec, top, bottom)], layout: { width: W, height: DESIGN.height, background: '', runs, shapes }, ruleSize: fit.size, minRuleSize: spec.min };
};

// ---- Timeless Serif: editorial serif, fine double border, diamond ornaments (centered)
const serif: TemplateLayout = ({ m, p, fg, accent, slack }) => {
  const W = DESIGN.width, cx = W / 2, mx = 46 * slack, contentW = W - 2 * mx;
  const title: TextStyle = { font: 'cormorant-garamond', spacing: 0, caps: false, lineHeight: 1.04 };
  const smallCaps: TextStyle = { font: 'cormorant-garamond', spacing: 0.24, caps: true, lineHeight: 1.3 };
  const ruleSt: TextStyle = { font: 'libre-baskerville', spacing: 0, caps: false, lineHeight: 1.3 };
  const runs: TextRun[] = [], issues: FitIssue[] = [];
  const shapes: Shape[] = [
    { kind: 'rect', x: 22, y: 22, w: W - 44, h: DESIGN.height - 44, width: 0.8, color: accent },
    { kind: 'rect', x: 27, y: 27, w: W - 54, h: DESIGN.height - 54, width: 0.4, color: accent },
  ];
  const ornament = (y: number) => {
    shapes.push({ kind: 'line', x1: cx - 40, y1: y, x2: cx - 7, y2: y, width: 0.6, color: accent });
    shapes.push({ kind: 'diamond', cx, cy: y, r: 3, color: accent });
    shapes.push({ kind: 'line', x1: cx + 7, y1: y, x2: cx + 40, y2: y, width: 0.6, color: accent });
  };
  let y = 80;
  const head = fitText(m, title, headingText(p), 44, 22, contentW, 3, 2);
  if (!head) issues.push({ code: 'heading_too_long' });
  else { runs.push(...runsFor(m, 'heading', head, y, { kind: 'center', cx }, fg)); y += blockHeight(head); }
  y += 20;
  ornament(y);
  const top = y + 34;
  let bottom = DESIGN.height - 78;
  const family = familyLine(p);
  if (family) {
    const b = fitText(m, smallCaps, family, 12, 8.5, contentW, 2, 1);
    if (!b) issues.push({ code: 'family_too_long' });
    else {
      const h = blockHeight(b);
      runs.push(...runsFor(m, 'family', b, bottom - h, { kind: 'center', cx }, fg));
      bottom -= h + 18;
      ornament(bottom);
      bottom -= 34;
    }
  }
  const spec: RulesSpec = { st: ruleSt, max: 21, min: RULE_FLOOR, maxLines: 2, gapMax: 56, gapMin: 9 };
  const fit = fitRules(m, spec, p.rules, contentW, bottom - top);
  let ry = top + Math.max(0, (bottom - top - fit.height) / 2);
  fit.blocks.forEach((lines, i) => {
    const b = { lines, size: fit.size, st: ruleSt };
    runs.push(...runsFor(m, `rule-${i}`, b, ry, { kind: 'center', cx }, fg));
    ry += blockHeight(b);
    // A small diamond between rules once there's room for it to breathe.
    if (i < fit.blocks.length - 1 && fit.gap >= 15) shapes.push({ kind: 'diamond', cx, cy: ry + fit.gap / 2, r: 1.5, color: accent });
    ry += fit.gap;
  });
  return { issues: [...issues, ...fitIssues(fit, spec, top, bottom)], layout: { width: W, height: DESIGN.height, background: '', runs, shapes }, ruleSize: fit.size, minRuleSize: spec.min };
};

// ---- Modern Minimalist: left-aligned, strong heading, numbered rules (Scandinavian)
const minimal: TemplateLayout = ({ m, p, fg, accent, slack }) => {
  const W = DESIGN.width, mx = 36 * slack, contentW = W - 2 * mx;
  const title: TextStyle = { font: 'montserrat-600', spacing: -0.01, caps: false, lineHeight: 1.08 };
  const label: TextStyle = { font: 'montserrat-600', spacing: 0.22, caps: true, lineHeight: 1.3 };
  const ruleSt: TextStyle = { font: 'montserrat-400', spacing: 0, caps: false, lineHeight: 1.32 };
  const numSt: TextStyle = { font: 'montserrat-600', spacing: 0.04, caps: false, lineHeight: 1.32 };
  const runs: TextRun[] = [], shapes: Shape[] = [], issues: FitIssue[] = [];
  let y = 66;
  const head = fitText(m, title, headingText(p), 36, 20, contentW, 3);
  if (!head) issues.push({ code: 'heading_too_long' });
  else { runs.push(...runsFor(m, 'heading', head, y, { kind: 'left', x: mx }, fg)); y += blockHeight(head); }
  y += 18;
  shapes.push({ kind: 'line', x1: mx, y1: y, x2: mx + 30, y2: y, width: 2.2, color: accent });
  const top = y + 34;
  let bottom = DESIGN.height - 62;
  const family = familyLine(p);
  if (family) {
    const b = fitText(m, label, family, 9, 7, contentW, 2, 1);
    if (!b) issues.push({ code: 'family_too_long' });
    else {
      const h = blockHeight(b);
      runs.push(...runsFor(m, 'family', b, bottom - h, { kind: 'left', x: mx }, accent));
      bottom -= h + 30;
    }
  }
  // Numbers sit in their own column so wrapped lines align with the text, not the number.
  const numCol = (s: number) => m.width('montserrat-600', '00', s, numSt.spacing) + s * 0.9;
  const spec: RulesSpec = { st: ruleSt, max: 19, min: RULE_FLOOR, maxLines: 2, gapMax: 50, gapMin: 8 };
  let fit = fitRules(m, spec, p.rules, contentW - numCol(spec.max), bottom - top);
  // The column depends on the size found; refit once against the final column width.
  fit = fitRules(m, { ...spec, max: fit.size }, p.rules, contentW - numCol(fit.size), bottom - top);
  let ry = top + Math.max(0, (bottom - top - fit.height) / 2);
  fit.blocks.forEach((lines, i) => {
    const b = { lines, size: fit.size, st: ruleSt };
    const num = { lines: [String(i + 1).padStart(2, '0')], size: fit.size, st: numSt };
    runs.push(...runsFor(m, `num-${i}`, num, ry, { kind: 'left', x: mx }, accent));
    runs.push(...runsFor(m, `rule-${i}`, b, ry, { kind: 'left', x: mx + numCol(fit.size) }, fg));
    ry += blockHeight(b) + fit.gap;
  });
  return { issues: [...issues, ...fitIssues(fit, spec, top, bottom)], layout: { width: W, height: DESIGN.height, background: '', runs, shapes }, ruleSize: fit.size, minRuleSize: spec.min };
};

function fitIssues(fit: RulesFit, spec: RulesSpec, top: number, bottom: number): FitIssue[] {
  if (fit.tooLong.length) return fit.tooLong.map((index) => ({ code: 'rule_too_long' as const, index }));
  if (fit.height > bottom - top + 0.01 || fit.gap < spec.gapMin * (fit.size / spec.max) - 0.01) return [{ code: 'too_much_text' }];
  return [];
}

const LAYOUTS: Record<TemplateId, TemplateLayout> = { farmhouse, serif, minimal };
export const colorsFor = (p: Pick<Personalization, 'background' | 'text'>) => {
  const bg = BACKGROUNDS.find((c) => c.key === p.background)?.hex ?? BACKGROUNDS[0].hex;
  const fg = TEXT_COLORS.find((c) => c.key === p.text)?.hex ?? TEXT_COLORS[0].hex;
  return { bg, fg, accent: mix(fg, bg, 0.38) };
};

/**
 * Width is linear in size (outlines scale; spacing is em-based), so each string is measured once,
 * at 100 units, and scaled. Fitting tries dozens of sizes per rule; this keeps a 15-rule layout fast
 * in the browser and the checkout function alike, with identical results in both.
 */
export function linearMeasurer(m: Measurer): Measurer {
  const cache = new Map<string, number>();
  return {
    width(font, text, size, spacing) {
      const key = `${font}|${spacing}|${text}`;
      let at100 = cache.get(key);
      if (at100 === undefined) { at100 = m.width(font, text, 100, spacing); cache.set(key, at100); }
      return (at100 * size) / 100;
    },
  };
}

/**
 * Lays out the sign and reports anything that doesn't fit. `slack` > 1 narrows the text box
 * (the browser uses 1.04) so the server, measuring with fontkit, always agrees it fits.
 * Afterwards every run is checked against the design box with the side margins, as a backstop.
 */
export function fitDesign(p: Personalization, measurer: Measurer, slack = 1): Fit {
  const m = linearMeasurer(measurer);
  const { bg, fg, accent } = colorsFor(p);
  const out = LAYOUTS[p.template]({ m, p, bg, fg, accent, slack });
  out.layout.background = bg;
  const issues = [...out.issues];
  for (const r of out.layout.runs) {
    const top = r.baseline - asc(r.font) * r.size;
    const bottom = top + em(r.font) * r.size;
    if (r.x < 20 || r.x + r.width > DESIGN.width - 20 || top < 20 || bottom > DESIGN.height - 20) {
      if (!issues.some((i) => i.code === 'too_much_text')) issues.push({ code: 'too_much_text' });
    }
  }
  return { ...out, ok: issues.length === 0, issues };
}

/** One sentence per problem, for the page and API errors. */
export function issueMessage(i: FitIssue): string {
  switch (i.code) {
    case 'too_much_text': return 'There’s more text than fits at a readable size. Remove a rule or shorten a few.';
    case 'rule_too_long': return `Rule ${i.index + 1} is too long to fit on two lines. Try a shorter wording.`;
    case 'heading_too_long': return 'The heading is too long for this design. Try a shorter one.';
    case 'family_too_long': return 'The family name is too long for this design.';
  }
}

// ------------------------------------------------------------------------------ print sheet

export interface SheetGeometry {
  /** Visible front (the trim for wood, the canvas face for canvas), mm. */
  frontMm: { w: number; h: number };
  /** Extra artwork per side: canvas wrap (+15 mm) or wood bleed. */
  extraMm: number;
  pageMm: { w: number; h: number };
  /** mm per design unit (uniform: the design box is exactly the front's 1:3 ratio). */
  scale: number;
  safeMm: number;
}

export function sheetGeometry(variant: Variant): SheetGeometry {
  const mat = MATERIALS[variant.material];
  const extra = mat.kind === 'canvas' ? mat.wrapMm! : mat.bleedMm!;
  const { w, h } = variant.frontMm;
  return {
    frontMm: { w, h }, extraMm: extra,
    pageMm: { w: round(w + 2 * extra), h: round(h + 2 * extra) },
    scale: w / DESIGN.width,
    safeMm: mat.safeMm,
  };
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Ink box of every run and shape, mm from the front's top-left. For the print safety check. */
export function inkBoxMm(layout: Layout, g: SheetGeometry) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const run of layout.runs) {
    l = Math.min(l, run.x); r = Math.max(r, run.x + run.width);
    t = Math.min(t, run.baseline - asc(run.font) * run.size); b = Math.max(b, run.baseline - asc(run.font) * run.size + em(run.font) * run.size);
  }
  for (const s of layout.shapes) {
    const [x1, y1, x2, y2] = s.kind === 'line' ? [s.x1, s.y1, s.x2, s.y2] : s.kind === 'rect' ? [s.x, s.y, s.x + s.w, s.y + s.h] : [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r];
    l = Math.min(l, x1); t = Math.min(t, y1); r = Math.max(r, x2); b = Math.max(b, y2);
  }
  return { left: l * g.scale, top: t * g.scale, right: g.frontMm.w - r * g.scale, bottom: g.frontMm.h - b * g.scale };
}

/** Plain-language summary for orders, admin and support (no file links). */
export function describe(p: Personalization) {
  const v = variantFor(p.material, p.size);
  return [
    `Design: ${TEMPLATES.find((t) => t.id === p.template)!.name}`,
    `Heading: ${headingText(p)}`,
    ...(familyLine(p) ? [`Family line: ${familyLine(p)}`] : []),
    ...p.rules.map((r, i) => `${i + 1}. ${r}`),
    `Colors: ${BACKGROUNDS.find((c) => c.key === p.background)!.label} background, ${TEXT_COLORS.find((c) => c.key === p.text)!.label.toLowerCase()} text`,
    `Product: ${MATERIALS[p.material].label}, ${v.sizeLabel}`,
  ].join('\n');
}
