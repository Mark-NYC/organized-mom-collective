/**
 * Personalized Family Values Poster: one design definition shared by the customer preview
 * (src/pages/family-values-poster.astro) and the print-ready PDF (./pdf.ts).
 *
 * Runtime-neutral (browser, Node, Deno): no imports, no platform APIs. Text is measured
 * through a `Measurer`, so the browser (canvas) and the print renderer (fontkit) run the same
 * fitting rules on the same font files and agree on every size and position.
 *
 * Gelato data below was read from the Gelato Product Catalog API on 2026-11-30
 * (catalog `poster-hangers`, product details, US prices, region stock, US order quotes).
 * Details and caveats: supabase/GELATO.md → Family Values Poster.
 */

/** Bump when anything that changes printed output changes (layout, fonts, page geometry). */
export const DESIGN_VERSION = 'family-values-poster-v2';

// ---------------------------------------------------------------------------------- fonts

export type FontKey =
  | 'great-vibes' | 'allura' | 'parisienne' | 'dancing-script'
  | 'libre-baskerville' | 'cormorant-garamond' | 'lora';

/**
 * Self-hosted, Latin-subset static instances (wght 400) of the Google Fonts OFL originals,
 * served from /fonts/family-values/<key>.ttf (print) and .woff2 (browser): the same outlines
 * and metrics in both. `sha256` pins the .ttf so the print renderer never uses a different file.
 * Vertical metrics: hhea = OS/2 typo for every font, so all browsers agree with these numbers.
 */
export const FONTS: Record<FontKey, { family: string; cssFamily: string; unitsPerEm: number; ascent: number; descent: number; sha256: string }> = {
  'great-vibes': { family: 'Great Vibes', cssFamily: 'OMC Great Vibes', unitsPerEm: 1000, ascent: 851, descent: -401, sha256: 'ca6ffa226e541d586ac032a7542c27b4d45522681dce1790fc4789b68801f6c5' },
  allura: { family: 'Allura', cssFamily: 'OMC Allura', unitsPerEm: 1000, ascent: 800, descent: -450, sha256: 'a6c6ffbf526617868b9f7e2562a0ea0ba247e1147be27fdefc016e52b29d8e78' },
  parisienne: { family: 'Parisienne', cssFamily: 'OMC Parisienne', unitsPerEm: 2048, ascent: 1875, descent: -915, sha256: '2f4c57926bf3f23dad5319487ed5f553451e8a1772b212f0736231f52124053b' },
  'dancing-script': { family: 'Dancing Script', cssFamily: 'OMC Dancing Script', unitsPerEm: 1000, ascent: 920, descent: -280, sha256: 'db13ec3bebb50fc671937cfcf77060ea06d6526186a0910791243e89989c7eeb' },
  'libre-baskerville': { family: 'Libre Baskerville', cssFamily: 'OMC Libre Baskerville', unitsPerEm: 1000, ascent: 970, descent: -270, sha256: '85e2c6177bc9398b028923413204ff26c1425ff6959d29bd2655fbbd5f3ae24b' },
  'cormorant-garamond': { family: 'Cormorant Garamond', cssFamily: 'OMC Cormorant Garamond', unitsPerEm: 1000, ascent: 924, descent: -287, sha256: 'f36955bf684bc3e46d70a609fa59fec9bcac68994aa43761f15b1174d7b53ed6' },
  lora: { family: 'Lora', cssFamily: 'OMC Lora', unitsPerEm: 1000, ascent: 1006, descent: -274, sha256: '74adec77a9b5faa774c8b227ca2833659af72ecb782e8e855aabc53c370695f6' },
};
export const FONT_PATH = '/fonts/family-values/';

/** The four approved pairings, unchanged from the canvas page. */
export const PAIRINGS = [
  { id: 'heirloom', name: 'Heirloom', script: 'great-vibes', secondary: 'libre-baskerville' },
  { id: 'airy', name: 'Airy', script: 'allura', secondary: 'cormorant-garamond' },
  { id: 'romantic', name: 'Romantic', script: 'parisienne', secondary: 'lora' },
  { id: 'welcoming', name: 'Welcoming', script: 'dancing-script', secondary: 'libre-baskerville' },
] as const satisfies readonly { id: string; name: string; script: FontKey; secondary: FontKey }[];
export type PairingId = (typeof PAIRINGS)[number]['id'];

/** Every character all seven subset fonts contain. Input outside it is refused, so print never falls back. */
export const SUPPORTED_CHARACTERS =
  " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~" +
  '¡¢£¤¥¦§¨©ª«¬®¯°±²³´¶·¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ' +
  'ĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĹĺĻļĽľĿŀŁłŃńŅņŇňŊŋŌōŎŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽž–—‘’“”•…';
const SUPPORTED = new Set(SUPPORTED_CHARACTERS);

// ------------------------------------------------------------------------------- products

export type SizeKey = '12x16' | '18x24';
export type HangerColor = 'natural-wood' | 'black' | 'white';

/**
 * Gelato's US-fulfillable variants are the metric-paper ones (`300x400-mm-12x16-inch`,
 * `450x600-mm-18x24-inch`): the true-inch twins (`12x16-inch-300x400-mm`, ...) list the US
 * as not supported. So the printed sheet is 30 × 40 cm or 45 × 60 cm, sold as 12 × 16 / 18 × 24 in.
 */
export const SIZES: Record<SizeKey, { label: string; metricLabel: string; trimMm: { w: number; h: number }; priceCents: number }> = {
  '12x16': { label: '12 × 16 in', metricLabel: '30 × 40 cm', trimMm: { w: 300, h: 400 }, priceCents: 4499 },
  '18x24': { label: '18 × 24 in', metricLabel: '45 × 60 cm', trimMm: { w: 450, h: 600 }, priceCents: 5499 },
};
export const HANGER_COLORS: { key: HangerColor; label: string; swatch: string }[] = [
  { key: 'natural-wood', label: 'Natural wood', swatch: '#c9a878' },
  { key: 'black', label: 'Black', swatch: '#2b2b2b' },
  { key: 'white', label: 'White', swatch: '#f4f2ee' },
];
export const DEFAULT_SIZE: SizeKey = '12x16';
export const DEFAULT_HANGER: HangerColor = 'natural-wood';

/** Classic Matte Paper Poster with Hanger: 170 gsm / 65 lb uncoated, portrait, wooden hanger. */
export function gelatoProductUid(size: SizeKey, hanger: HangerColor): string {
  const rail = size === '12x16' ? '310-mm' : '450-mm';
  const format = size === '12x16' ? '300x400-mm-12x16-inch' : '450x600-mm-18x24-inch';
  return `wall_hanging_poster_${rail}_${hanger}_wood_w14xt20-mm_${format}_170-gsm-65lb-uncoated_4-0_ver`;
}
export const VARIANTS = (Object.keys(SIZES) as SizeKey[]).flatMap((size) =>
  HANGER_COLORS.map(({ key: hanger }) => ({
    key: `${size}-${hanger}`, size, hanger, productUid: gelatoProductUid(size, hanger), priceCents: SIZES[size].priceCents,
  })),
);

// -------------------------------------------------------------------------- personalization

export const LIMITS = { family: 40, value: 22, description: 52, count: 6 } as const;
export const DEFAULT_VALUES: [string, string][] = [
  ['Love', 'We make room for each other'],
  ['Honesty', 'We tell the truth, even when it’s hard'],
  ['Gratitude', 'We notice the good and say thank you'],
  ['Kindness', 'We look for ways to help'],
  ['Grace', 'We forgive and try again'],
  ['Joy', 'We make time to laugh together'],
];
export const CLOSING_LINE = 'THIS IS WHO WE ARE';

export interface Personalization {
  family: string;
  values: string[];
  descriptions: string[];
  established: string;
  pairing: PairingId;
  size: SizeKey;
  hanger: HangerColor;
}

const clean = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');

/** Strict validation for print. Returns the cleaned design or the list of problems. */
export function normalizePersonalization(input: unknown): { ok: true; value: Personalization } | { ok: false; errors: string[] } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const text = (label: string, v: unknown, max: number) => {
    const s = clean(v);
    if (!s) errors.push(`${label} is required`);
    else if ([...s].length > max) errors.push(`${label} is longer than ${max} characters`);
    else if ([...s].some((c) => !SUPPORTED.has(c))) errors.push(`${label} has characters the fonts can't print`);
    return s;
  };
  const family = text('Family name', raw.family, LIMITS.family);
  const list = (label: string, v: unknown, max: number) => {
    if (!Array.isArray(v) || v.length !== LIMITS.count) { errors.push(`${label} must have ${LIMITS.count} entries`); return []; }
    return v.map((x, i) => text(`${label} ${i + 1}`, x, max));
  };
  const values = list('Value', raw.values, LIMITS.value);
  const descriptions = list('Meaning', raw.descriptions, LIMITS.description);
  const established = clean(raw.established);
  if (established && !/^(18|19|20|21)\d\d$/.test(established)) errors.push('Year established must be a four-digit year');
  const pairing = PAIRINGS.find((p) => p.id === raw.pairing)?.id;
  if (!pairing) errors.push('Unknown font pairing');
  const size = (Object.keys(SIZES) as SizeKey[]).find((s) => s === raw.size);
  if (!size) errors.push('Unknown size');
  const hanger = HANGER_COLORS.find((h) => h.key === raw.hanger)?.key;
  if (!hanger) errors.push('Unknown hanger color');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { family, values, descriptions, established, pairing: pairing!, size: size!, hanger: hanger! } };
}

// ----------------------------------------------------------------------------------- layout

/** Width of `text` at `size` design units, letter spacing excluded. */
export interface Measurer { width(font: FontKey, text: string, size: number): number }

export interface TextRun {
  id: string; text: string; font: FontKey; size: number;
  /** Left edge and baseline, design units. */
  x: number; baseline: number;
  /** Extra space after every character but the last, in em. */
  letterSpacing: number;
  width: number;
}
export interface Layout {
  width: number; height: number; color: string;
  rule: { x1: number; x2: number; y: number; color: string; strokeWidth: number };
  runs: TextRun[];
}

/** The design box: the approved preview's 480 × 640 coordinate system (3:4, like both poster sizes). */
export const DESIGN = { width: 480, height: 640, centerX: 240, color: '#545454' } as const;
/**
 * Print ink. Gray text prints as black ink only (K): a four-color gray would put fine script
 * strokes at the mercy of plate registration. K values approximate the screen grays on uncoated
 * matte paper; the physical sample is the judge (supabase/GELATO.md → Family Values Poster).
 */
export const PRINT_INK = { text: { c: 0, m: 0, y: 0, k: 0.72 }, rule: { c: 0, m: 0, y: 0, k: 0.62 } } as const;
const CAPS_SPACING = 0.18;
const ROW_STEP = (DESIGN.height - 299) / 5;

const emHeight = (font: FontKey, size: number) => ((FONTS[font].ascent - FONTS[font].descent) / FONTS[font].unitsPerEm) * size;
const ascentAt = (font: FontKey, size: number) => (FONTS[font].ascent / FONTS[font].unitsPerEm) * size;
const graphemes = (s: string) => [...s].length;

function spacedWidth(m: Measurer, font: FontKey, text: string, size: number, spacing: number) {
  return m.width(font, text, size) + Math.max(0, graphemes(text) - 1) * spacing * size;
}
/** Shrinks from `size` to fit maxWidth, then maxHeight (font em box): the preview's original rule. */
function fitSize(m: Measurer, font: FontKey, text: string, size: number, maxWidth: number, maxHeight: number, spacing = 0) {
  let s = size;
  const w = spacedWidth(m, font, text, s, spacing);
  if (w > maxWidth) s = (s * maxWidth) / w;
  const h = emHeight(font, s);
  if (h > maxHeight) s = (s * maxHeight) / h;
  return s;
}
function place(m: Measurer, id: string, font: FontKey, text: string, size: number, spacing: number, at: { center: number } | { baseline: number }): TextRun {
  const width = spacedWidth(m, font, text, size, spacing);
  const baseline = 'baseline' in at ? at.baseline : at.center - emHeight(font, size) / 2 + ascentAt(font, size);
  return { id, text, font, size, x: DESIGN.centerX - width / 2, baseline, letterSpacing: spacing, width };
}

/** Lays out the poster. Empty fields show the preview placeholders (print input is validated first). */
export function layoutDesign(p: Pick<Personalization, 'family' | 'values' | 'descriptions' | 'established' | 'pairing'>, m: Measurer): Layout {
  const pairing = PAIRINGS.find((x) => x.id === p.pairing) ?? PAIRINGS[0];
  const script: FontKey = pairing.script;
  const serif: FontKey = pairing.secondary;
  const runs: TextRun[] = [];

  const family = clean(p.family) || 'Your Family';
  runs.push(place(m, 'family', script, family, fitSize(m, script, family, 80, 388, 80), 0, { center: 65 }));
  const heading = 'FAMILY VALUES';
  runs.push(place(m, 'heading', serif, heading, fitSize(m, serif, heading, 14, 360, 22, CAPS_SPACING), CAPS_SPACING, { center: 120 }));

  const titles = Array.from({ length: LIMITS.count }, (_, i) => clean(p.values[i]) || 'Your value');
  // One shared title size keeps short and long values visually balanced.
  const titleSize = Math.min(...titles.map((t) => fitSize(m, serif, t, 36, 374, 41)));
  titles.forEach((t, i) => {
    runs.push(place(m, `value-${i}`, serif, t, titleSize, 0, { center: 184 + i * ROW_STEP }));
    const d = clean(p.descriptions[i]) || 'Your family meaning';
    runs.push(place(m, `meaning-${i}`, serif, d, fitSize(m, serif, d, 15, 374, 21), 0, { center: 214 + i * ROW_STEP }));
  });

  const closing = clean(p.established) ? `ESTABLISHED ${clean(p.established)}` : CLOSING_LINE;
  runs.push(place(m, 'closing', serif, closing, fitSize(m, serif, closing, 10, 350, 40, CAPS_SPACING), CAPS_SPACING, { baseline: DESIGN.height - 47 }));

  return { width: DESIGN.width, height: DESIGN.height, color: DESIGN.color, rule: { x1: 215, x2: 265, y: 143, color: '#666666', strokeWidth: 1 }, runs };
}

// ------------------------------------------------------------------------------ print sheet

/**
 * Print geometry, per Gelato's official help center (checked 2026-11-30, see supabase/GELATO.md):
 * 4 mm bleed on every side ("a 300x400 mm print ... 308x408 mm including 4mm bleed"), keep content
 * at least 4 mm inside the trim, fonts embedded or outlined. Gelato documents the hanger rails as
 * 21 mm wide (2 × 9 mm thick) but not how much paper they cover, so text keeps a conservative 15 mm
 * from the top and bottom edges (about 10 mm covered, inferred from the API dimensions, plus margin).
 * The design box is scaled uniformly into the trim (never stretched) and centered.
 */
export const BLEED_MM = 4;
export const GELATO_SAFE_MM = 4;
export const HANGER_COVER_MM = 10;
export const SAFE_MARGIN_MM = HANGER_COVER_MM + 5;

export function sheetGeometry(size: SizeKey) {
  const { w, h } = SIZES[size].trimMm;
  const scale = Math.min(w / DESIGN.width, h / DESIGN.height); // mm per design unit
  const art = { w: DESIGN.width * scale, h: DESIGN.height * scale };
  return {
    trimMm: { w, h }, bleedMm: BLEED_MM,
    pageMm: { w: w + 2 * BLEED_MM, h: h + 2 * BLEED_MM },
    scale,
    /** Design box origin inside the trim, mm from the trim's top-left corner. */
    artOffsetMm: { x: (w - art.w) / 2, y: (h - art.h) / 2 },
    artMm: art,
  };
}

/** Vertical extent of the printed text, mm from the trim top, for the hanger safe-zone check. */
export function inkExtentMm(layout: Layout, size: SizeKey) {
  const g = sheetGeometry(size);
  let top = Infinity, bottom = -Infinity;
  for (const r of layout.runs) {
    const f = FONTS[r.font];
    top = Math.min(top, r.baseline - (f.ascent / f.unitsPerEm) * r.size);
    bottom = Math.max(bottom, r.baseline - (f.descent / f.unitsPerEm) * r.size);
  }
  return { top: g.artOffsetMm.y + top * g.scale, bottom: g.artOffsetMm.y + bottom * g.scale, trimHeight: g.trimMm.h };
}

/** Plain-language summary for orders, admin and support (no file links). */
export function describe(p: Personalization) {
  const pairing = PAIRINGS.find((x) => x.id === p.pairing)!;
  const hanger = HANGER_COLORS.find((x) => x.key === p.hanger)!;
  return [
    `Family: ${p.family}`,
    ...p.values.map((v, i) => `${i + 1}. ${v}: ${p.descriptions[i]}`),
    `Closing line: ${p.established ? `ESTABLISHED ${p.established}` : CLOSING_LINE}`,
    `Size: ${SIZES[p.size].label} (${SIZES[p.size].metricLabel})`,
    `Hanger: ${hanger.label}`,
    `Style: ${pairing.name} (${FONTS[pairing.script].family} + ${FONTS[pairing.secondary].family})`,
  ].join('\n');
}
