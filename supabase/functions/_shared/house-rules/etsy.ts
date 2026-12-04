/**
 * Etsy orders for the Family House Rules canvas → the website builder's own configuration.
 *
 * One source of truth for everything Etsy shows or sends us:
 *   - ETSY_COLOR_COMBINATIONS: the 14 dropdown options ("01 White / Black"…), by number, mapped to the builder's
 *     existing background and lettering color KEYS (never hex values of their own). Owner decisions 2026-12-01:
 *     Beige background = Ivory, Taupe = Greige, Brown lettering = Espresso, Beige lettering = Cream.
 *   - ETSY_STYLES: the three design styles = the builder's TEMPLATES.
 *   - Size and Canvas Depth are Etsy product variations → the builder's material/size → VARIANTS (Gelato UID).
 *
 * parseEtsyTransaction turns one receipt transaction into a builder Personalization, or into a list of
 * problems that hold the order for manual review. It never guesses: anything missing, unrecognized or
 * outside the builder's limits is a problem, and every change to the buyer's text (other than trimming
 * spaces) is listed as a note for the review screen. Fit on the sign is checked separately with the real
 * fonts (fitDesign), the same as the website checkout.
 *
 * Etsy's transaction format (Open API v3): personalization answers and product variations both arrive in
 * transaction.variations as { property_id, value_id, formatted_name, formatted_value }. With multi-question
 * personalization (Etsy, general availability 2026) each question is its own entry named by the question
 * text, so entries are matched by NAME, never by property_id 54 or position. Variations can also appear in
 * product_data ({ property_name, values[] }), which is read as a fallback. Strings may carry HTML entities.
 * A single legacy "Personalization" blob can't be split reliably and is held for review.
 *
 * Runtime-neutral (browser, Deno, Node): no imports beyond design.ts.
 */
import {
  BACKGROUNDS, contrast, HEADINGS, LIMITS, MIN_CONTRAST, normalizePersonalization, TEMPLATES, TEXT_COLORS, VARIANTS, variantFor,
  type HeadingId, type MaterialKey, type Personalization, type SizeKey, type TemplateId,
} from './design.ts';

// ------------------------------------------------------------------------------ the mapping

export interface EtsyColorCombination {
  /** Stable two-digit number, shown on the listing image and at the start of the Etsy option. */
  id: string;
  /** Exactly as listed on Etsy after the number, e.g. "White / Black". */
  label: string;
  backgroundName: string;
  letteringName: string;
  /** Builder keys (BACKGROUNDS / TEXT_COLORS). */
  background: string;
  text: string;
}

const combo = (id: string, backgroundName: string, letteringName: string, background: string, text: string): EtsyColorCombination =>
  ({ id, label: `${backgroundName} / ${letteringName}`, backgroundName, letteringName, background, text });

/**
 * The 14 Etsy dropdown options (owner list 2026-12-01, each within Etsy's 20-character dropdown limit).
 * Short Etsy names → builder colors: White = Warm white background (or Warm white lettering on dark),
 * Black = Soft black, Charcoal = Charcoal, Brown = Espresso lettering, Olive, Navy, Beige = Ivory background
 * (or Cream lettering on Charcoal), Linen, Sage = Soft sage, Taupe = Greige, Espresso = Espresso background.
 */
export const ETSY_COLOR_COMBINATIONS: readonly EtsyColorCombination[] = [
  combo('01', 'White', 'Black', 'warm-white', 'black'),
  combo('02', 'White', 'Charcoal', 'warm-white', 'charcoal'),
  combo('03', 'White', 'Brown', 'warm-white', 'espresso'),
  combo('04', 'White', 'Olive', 'warm-white', 'olive'),
  combo('05', 'White', 'Navy', 'warm-white', 'navy'),
  combo('06', 'Beige', 'Black', 'ivory', 'black'),
  combo('07', 'Beige', 'Brown', 'ivory', 'espresso'),
  combo('08', 'Linen', 'Charcoal', 'linen', 'charcoal'),
  combo('09', 'Sage', 'Olive', 'sage', 'olive'),
  combo('10', 'Taupe', 'Black', 'greige', 'black'),
  combo('11', 'Taupe', 'Brown', 'greige', 'espresso'),
  combo('12', 'Charcoal', 'White', 'charcoal', 'white'),
  combo('13', 'Espresso', 'White', 'espresso', 'white'),
  combo('14', 'Charcoal', 'Beige', 'charcoal', 'cream'),
];
/** The Etsy dropdown option text, e.g. "01 White / Black" (at most 20 characters). */
export const etsyColorOption = (c: EtsyColorCombination) => `${c.id} ${c.label}`;
/** Etsy's dropdown option limit (Open API updateListingPersonalization, read 2026-12-01). */
export const ETSY_DROPDOWN_LABEL_MAX = 20;

/** Etsy style name → builder template, using the builder's own names. */
export const ETSY_STYLES: readonly { name: string; template: TemplateId }[] = TEMPLATES.map((t) => ({ name: t.name, template: t.id }));

/** Physical variations offered on the Etsy listing: the four canvas variants (wood is not offered). */
/** Etsy variation values allow no parentheses (updateListingInventory), so plain "x" and no brackets. */
export const ETSY_SIZES: readonly { name: string; size: SizeKey }[] = [
  { name: '8 x 24 in', size: '8x24' },
  { name: '12 x 36 in', size: '12x36' },
];
export const ETSY_DEPTHS: readonly { name: string; material: MaterialKey }[] = [
  { name: 'Slim 0.8 in', material: 'canvas-slim' },
  { name: 'Thick 1.6 in', material: 'canvas-thick' },
];

/** The five personalization questions, in listing order, with the names we match on. */
export const ETSY_QUESTIONS = [
  { key: 'color', name: 'Color Combination' },
  { key: 'style', name: 'Design Style' },
  { key: 'heading', name: 'Custom Heading' },
  { key: 'family', name: 'Family Name' },
  { key: 'rules', name: 'Family Rules' },
] as const;
export type EtsyQuestionKey = (typeof ETSY_QUESTIONS)[number]['key'];

/** Checks the mapping against the live palette: keys exist and every pair passes the contrast floor. */
export function checkEtsyMapping() {
  return ETSY_COLOR_COMBINATIONS.map((c) => {
    const bg = BACKGROUNDS.find((b) => b.key === c.background);
    const fg = TEXT_COLORS.find((t) => t.key === c.text);
    const ratio = bg && fg ? contrast(bg.hex, fg.hex) : 0;
    return { ...c, backgroundHex: bg?.hex ?? null, textHex: fg?.hex ?? null, contrast: Math.round(ratio * 100) / 100, ok: !!bg && !!fg && ratio >= MIN_CONTRAST };
  });
}

// --------------------------------------------------------------------------- Etsy input shapes

export interface EtsyVariation { property_id?: number; value_id?: number | null; formatted_name?: string; formatted_value?: string }
export interface EtsyProductData { property_id?: number; property_name?: string; values?: string[] }
export interface EtsyTransaction {
  transaction_id: number | string;
  receipt_id?: number | string;
  listing_id?: number | string;
  title?: string;
  quantity?: number;
  variations?: EtsyVariation[];
  product_data?: EtsyProductData[];
}
export interface EtsyReceipt {
  receipt_id: number | string;
  name?: string;
  first_line?: string;
  second_line?: string | null;
  city?: string;
  state?: string | null;
  zip?: string;
  country_iso?: string;
  buyer_email?: string | null;
  is_paid?: boolean;
  is_shipped?: boolean;
  status?: string;
  create_timestamp?: number;
  transactions?: EtsyTransaction[];
}

// ------------------------------------------------------------------------------------ parsing

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
/** Etsy strings can carry HTML entities and <br> line breaks. */
export function decodeEtsyText(s: string) {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\r\n?/g, '\n');
}
/** Name matching: case, spacing, punctuation and "colour"/"color" don't matter. */
const key = (s: string) => decodeEtsyText(s).toLowerCase().replace(/colour/g, 'color').replace(/[^a-z0-9]+/g, '');
const one = (s: string) => decodeEtsyText(s).replace(/\s+/g, ' ').trim();

export interface ParsedEtsy {
  /** ready: a valid builder configuration; needs_review: held, see problems. */
  status: 'ready' | 'needs_review';
  personalization: Personalization | null;
  variantKey: string | null;
  productUid: string | null;
  combination: EtsyColorCombination | null;
  /** What the buyer entered, decoded, per question (null = not answered). */
  answers: Record<EtsyQuestionKey | 'size' | 'depth', string | null>;
  quantity: number;
  /** Reasons to hold the order. */
  problems: string[];
  /** Changes made to the buyer's text, for the reviewer to confirm. */
  notes: string[];
}

function findValue(t: EtsyTransaction, names: string[]): string | null {
  const wanted = names.map(key);
  for (const v of t.variations ?? []) {
    if (v.formatted_name && wanted.includes(key(v.formatted_name)) && typeof v.formatted_value === 'string') return decodeEtsyText(v.formatted_value);
  }
  for (const p of t.product_data ?? []) {
    if (p.property_name && wanted.includes(key(p.property_name)) && p.values?.length) return decodeEtsyText(p.values.join(' '));
  }
  return null;
}

export function matchColor(value: string): { combination: EtsyColorCombination | null; problem?: string } {
  const v = one(value);
  const num = v.match(/^#?\s*(\d{1,2})\b/);
  const rest = key(v.replace(/^#?\s*\d{1,2}\s*[-–—.:)]?\s*/, ''));
  const byNumber = num ? ETSY_COLOR_COMBINATIONS.find((c) => Number(c.id) === Number(num[1])) : undefined;
  const byLabel = rest ? ETSY_COLOR_COMBINATIONS.find((c) => key(c.label) === rest) : undefined;
  if (byNumber && byLabel && byNumber !== byLabel) return { combination: null, problem: `Color combination "${v}": the number and the colors disagree` };
  const c = byNumber ?? byLabel;
  if (!c) return { combination: null, problem: `Color combination "${v}" isn't one of the 14 options` };
  if (byNumber && rest && !byLabel) return { combination: null, problem: `Color combination "${v}": number ${c.id} is "${c.label}", the colors don't match` };
  return { combination: c };
}

function matchSize(value: string): SizeKey | null {
  const n = one(value).match(/(\d+(?:\.\d+)?)\s*(?:["”″]|in(?:ch(?:es)?)?)?\s*[x×X*by]+\s*(\d+(?:\.\d+)?)/);
  if (!n) return null;
  const [a, b] = [Number(n[1]), Number(n[2])].sort((p, q) => p - q);
  return a === 8 && b === 24 ? '8x24' : a === 12 && b === 36 ? '12x36' : null;
}
function matchDepth(value: string): MaterialKey | null {
  const v = one(value).toLowerCase();
  const slim = /\bslim\b|0\.8|\b2\s*cm\b|\b0\.75/.test(v);
  const thick = /\bthick\b|\bgallery\b|\bdeep\b|1\.6|1\.5|\b4\s*cm\b/.test(v);
  return slim && !thick ? 'canvas-slim' : thick && !slim ? 'canvas-thick' : null;
}

/** Names of a single variation that carries both size and depth. */
const SIZE_AND_DEPTH = ['Size & Thickness', 'Size and Thickness', 'Size & Depth', 'Size and Depth', 'Size & Canvas Depth'];

/** Leading list markers a buyer may type ("1.", "2)", "-", "•", "*"): the Minimalist style numbers rules itself. */
const MARKER = /^\s*(?:\d{1,2}\s*[.)\-:]|[-–—•*·])\s+/;

export function parseEtsyTransaction(t: EtsyTransaction): ParsedEtsy {
  const problems: string[] = [];
  const notes: string[] = [];
  const answers = {
    color: findValue(t, ['Color Combination', 'Color']),
    style: findValue(t, ['Design Style', 'Style']),
    heading: findValue(t, ['Custom Heading', 'Heading']),
    family: findValue(t, ['Family Name']),
    rules: findValue(t, ['Family Rules', 'Rules']),
    // Separate Size / Canvas Depth variations, or one combined "Size & Thickness" (the owner's listing
    // 4629785672: values like 8" x 24" Slim).
    size: findValue(t, ['Size']) ?? findValue(t, SIZE_AND_DEPTH),
    depth: findValue(t, ['Canvas Depth', 'Depth', 'Thickness']) ?? findValue(t, SIZE_AND_DEPTH),
  };
  const quantity = Number.isInteger(t.quantity) && t.quantity! > 0 ? t.quantity! : 1;
  const out = (extra: Partial<ParsedEtsy> = {}): ParsedEtsy => ({
    status: 'needs_review', personalization: null, variantKey: null, productUid: null, combination: null,
    answers, quantity, problems, notes, ...extra,
  });

  const legacy = (t.variations ?? []).find((v) => v.property_id === 54 || key(v.formatted_name ?? '') === 'personalization');
  if (legacy && !answers.color && !answers.style && !answers.rules) {
    problems.push('Old single-box personalization: enter this order by hand from the buyer’s text');
    return out();
  }

  // Color combination
  let combination: EtsyColorCombination | null = null;
  if (!answers.color?.trim()) problems.push('Color Combination is missing');
  else {
    const m = matchColor(answers.color);
    combination = m.combination;
    if (m.problem) problems.push(m.problem);
  }
  // Style
  let template: TemplateId | null = null;
  if (!answers.style?.trim()) problems.push('Design Style is missing');
  else {
    template = ETSY_STYLES.find((s) => key(s.name) === key(answers.style!))?.template ?? null;
    if (!template) problems.push(`Design Style "${one(answers.style)}" isn't one of ${ETSY_STYLES.map((s) => s.name).join(', ')}`);
  }
  // Physical variant
  let size: SizeKey | null = null;
  let material: MaterialKey | null = null;
  if (!answers.size?.trim()) problems.push('Size is missing');
  else if (!(size = matchSize(answers.size))) problems.push(`Size "${one(answers.size)}" isn't 8 × 24 or 12 × 36 in`);
  if (!answers.depth?.trim()) problems.push('Canvas Depth is missing');
  else if (!(material = matchDepth(answers.depth))) problems.push(`Canvas Depth "${one(answers.depth)}" isn't Slim or Thick`);
  if (quantity > 1) notes.push(`Quantity ${quantity}: the Gelato draft will ask for ${quantity} identical canvases`);

  // Family name: the sign adds "The … Family" itself.
  let family = one(answers.family ?? '');
  const wrapped = family.match(/^the\s+(.+?)\s+family$/i);
  if (wrapped) { notes.push(`Family Name "${family}" shortened to "${wrapped[1]}" (the sign adds “The … Family”)`); family = wrapped[1]; }

  // Heading: a preset when the words match one exactly, otherwise the buyer's own words.
  let heading: HeadingId = 'our-house-rules';
  let customHeading = '';
  const h = one(answers.heading ?? '');
  if (!h) notes.push('Custom Heading left blank: using “Our House Rules”');
  else {
    const preset = HEADINGS.find((x) => x.id !== 'custom' && x.id !== 'family-name' && key(x.label) === key(h));
    if (preset) heading = preset.id;
    else if (family && key(h) === key(`The ${family} Family`)) heading = 'family-name';
    else { heading = 'custom'; customHeading = h; }
  }
  if (!family) notes.push('Family Name left blank: the sign will have no family line');

  // Rules: one per line, the buyer's own words.
  const lines = decodeEtsyText(answers.rules ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const rules = lines.map((l) => l.replace(MARKER, '').trim()).filter(Boolean);
  if (lines.some((l) => MARKER.test(l))) notes.push('Removed list numbers or bullets the buyer typed in front of rules');
  if (!answers.rules?.trim()) problems.push('Family Rules are missing');
  else if (rules.length < LIMITS.minRules || rules.length > LIMITS.maxRules) {
    problems.push(`Family Rules: ${rules.length} found (one per line); the sign takes ${LIMITS.minRules} to ${LIMITS.maxRules}${rules.length === 1 ? '. The buyer may have typed them on one line' : ''}`);
  }

  if (!combination || !template || !size || !material) return out({ combination });
  const candidate = { template, family, heading, customHeading, rules, background: combination.background, text: combination.text, material, size };
  const parsed = normalizePersonalization(candidate);
  if (!parsed.ok) { problems.push(...parsed.errors); return out({ combination }); }
  const variant = variantFor(material, size);
  if (!variant || !VARIANTS.includes(variant)) { problems.push('No product for this size and depth'); return out({ combination }); }
  return {
    status: problems.length ? 'needs_review' : 'ready', personalization: parsed.value, variantKey: variant.key, productUid: variant.productUid,
    combination, answers, quantity, problems, notes,
  };
}

/** Etsy shipping address → the Gelato recipient fields (US only). Gelato wants an email: the shop's
 *  support address stands in when Etsy doesn't share the buyer's. */
export function etsyRecipient(r: EtsyReceipt, fallbackEmail: string) {
  const parts = one(r.name ?? '').split(' ').filter(Boolean);
  return {
    firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || parts[0] || '',
    addressLine1: one(r.first_line ?? ''), addressLine2: one(r.second_line ?? ''), city: one(r.city ?? ''),
    state: one(r.state ?? '').toUpperCase(), postCode: one(r.zip ?? ''), country: one(r.country_iso ?? '').toUpperCase(),
    email: r.buyer_email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.buyer_email) ? r.buyer_email : fallbackEmail,
  };
}

/** True when a transaction is a house-rules order: it comes from a registered listing, or answers our questions. */
export const isHouseRulesTransaction = (t: EtsyTransaction, registeredListingIds: string[] = []) =>
  String(t.listing_id) !== '4631935819' && ((t.listing_id != null && registeredListingIds.includes(String(t.listing_id)))
  || !!(findValue(t, ['Color Combination']) || findValue(t, ['Design Style']) || findValue(t, ['Family Rules'])));

// ------------------------------------------------------------- the owner's listing (read-only check)

/** Text questions accept at most the builder's own limits (rules: 15 × 44 + line breaks). */
export const ETSY_TEXT_LIMITS = { heading: LIMITS.heading, family: LIMITS.family, rules: LIMITS.maxRules * LIMITS.rule + (LIMITS.maxRules - 1) } as const;

export interface EtsyListingQuestion { question_text: string; question_type: string; required: boolean; max_allowed_characters?: number | null; options?: { label: string }[] | null }
export interface EtsyListingProduct { sku?: string | null; property_values: { property_name?: string; values: string[] }[]; offerings: { price: { amount: number; divisor: number } | number; is_enabled?: boolean }[] }

/**
 * Compares a listing the owner built by hand in Etsy with the central mapping. Color Combination and Design
 * Style may be personalization dropdowns or variations (both reach us as named transaction entries); size
 * and depth may be two variations or one combined "Size & Thickness". Problems would make orders fail to
 * map (they'd be held); warnings are worth fixing but orders still map.
 */
export function checkEtsyListing(questions: EtsyListingQuestion[], products: EtsyListingProduct[]) {
  const problems: string[] = [];
  const warnings: string[] = [];
  const q = (names: string[]) => questions.find((x) => names.some((n) => key(x.question_text) === key(n)));
  const enabled = products.filter((p) => !p.offerings.every((o) => o.is_enabled === false));
  const prop = (p: EtsyListingProduct, names: string[]) => {
    const v = p.property_values.find((x) => names.some((n) => key(x.property_name ?? '') === key(n)));
    return v ? decodeEtsyText(v.values.join(' ')) : null;
  };
  const variationValues = (names: string[]) => [...new Set(enabled.map((p) => prop(p, names)).filter((x): x is string => x !== null))];

  // Color Combination and Design Style: a dropdown question, or a variation.
  const choice = (label: string, names: string[], want: string[]) => {
    const question = q(names);
    const values = variationValues(names);
    let have: string[];
    if (question) {
      if (question.question_type !== 'dropdown') problems.push(`"${question.question_text}" should be a dropdown`);
      if (!question.required) problems.push(`"${question.question_text}" should be required`);
      have = (question.options ?? []).map((o) => decodeEtsyText(o.label));
    } else if (values.length) have = values;
    else { problems.push(`No "${label}" question or variation`); return 'missing'; }
    const missing = want.filter((w) => !have.includes(w));
    const extra = have.filter((h) => !want.includes(h));
    if (missing.length) problems.push(`${label} options missing or spelled differently: ${missing.join(', ')}`);
    if (extra.length) problems.push(`${label} options we don't map: ${extra.join(', ')}`);
    return question ? 'personalization' : 'variation';
  };
  const colorWhere = choice('Color Combination', ['Color Combination', 'Color'], ETSY_COLOR_COMBINATIONS.map(etsyColorOption));
  const styleWhere = choice('Design Style', ['Design Style', 'Style'], ETSY_STYLES.map((s) => s.name));

  // The three text questions, with the builder's own limits.
  const text = (name: string, limit: number, required: boolean) => {
    const x = q([name]);
    if (!x) { (required ? problems : warnings).push(`No "${name}" personalization question${required ? '' : ' (orders will use the default)'}`); return null; }
    if (x.question_type !== 'text_input') problems.push(`"${name}" should be a text question`);
    if (x.required !== required) warnings.push(`"${name}" is ${x.required ? 'required' : 'optional'}; the plan was ${required ? 'required' : 'optional'}`);
    const max = x.max_allowed_characters ?? 0;
    if (max > limit) warnings.push(`"${name}" allows ${max} characters; the sign takes ${limit}, so longer answers will be held for review. Set it to ${limit}`);
    if (max && max < limit) warnings.push(`"${name}" allows only ${max} characters; the sign takes up to ${limit}`);
    return max || null;
  };
  const limits = { heading: text('Custom Heading', ETSY_TEXT_LIMITS.heading, false), family: text('Family Name', ETSY_TEXT_LIMITS.family, false), rules: text('Family Rules', ETSY_TEXT_LIMITS.rules, true) };
  const known = new Set([...ETSY_QUESTIONS.map((x) => key(x.name)), 'color', 'style']);
  for (const x of questions) if (!known.has(key(x.question_text))) warnings.push(`Personalization question "${x.question_text}" isn't read by the order import`);

  // Physical variants: every enabled product maps to one of the four canvas variants; prices per variant.
  const byVariant = new Map<string, { prices: Set<number>; skus: Set<string>; products: number }>();
  const unmapped = new Set<string>();
  for (const p of enabled) {
    const combined = prop(p, SIZE_AND_DEPTH);
    const sizeText = prop(p, ['Size']) ?? combined;
    const depthText = prop(p, ['Canvas Depth', 'Depth', 'Thickness']) ?? combined;
    const s = sizeText ? matchSize(sizeText) : null;
    const d = depthText ? matchDepth(depthText) : null;
    if (!s || !d) { unmapped.add([sizeText, depthText].filter(Boolean).join(' / ') || 'no size or depth'); continue; }
    const v = variantFor(d, s);
    const price = p.offerings[0]?.price;
    const cents = typeof price === 'number' ? Math.round(price * 100) : price ? Math.round(price.amount * 100 / price.divisor) : 0;
    const e = byVariant.get(v.key) ?? { prices: new Set<number>(), skus: new Set<string>(), products: 0 };
    e.prices.add(cents);
    if (p.sku) e.skus.add(p.sku);
    e.products++;
    byVariant.set(v.key, e);
  }
  for (const u of unmapped) problems.push(`Size/depth "${u}" doesn't map to a canvas variant`);
  const canvas = VARIANTS.filter((v) => v.material.startsWith('canvas'));
  const perVariant = (colorWhere === 'variation' ? ETSY_COLOR_COMBINATIONS.length : 1) * (styleWhere === 'variation' ? ETSY_STYLES.length : 1);
  for (const v of canvas) {
    const e = byVariant.get(v.key);
    if (!e) { problems.push(`No enabled variation for ${v.key}`); continue; }
    if (e.prices.size > 1) warnings.push(`${v.key} has ${e.prices.size} different prices across colors/styles: ${[...e.prices].map((c) => `$${(c / 100).toFixed(2)}`).join(', ')}`);
    if (e.products !== perVariant) warnings.push(`${v.key} has ${e.products} enabled products; expected ${perVariant} (every color and style)`);
  }
  return {
    ok: problems.length === 0, problems, warnings,
    structure: { color: colorWhere, style: styleWhere, text_limits: limits, enabled_products: enabled.length },
    variants: canvas.map((v) => {
      const e = byVariant.get(v.key);
      return {
        variant_key: v.key, gelato_uid: v.productUid, website_price_cents: v.priceCents,
        etsy_price_cents: e ? Math.min(...e.prices) : null, etsy_prices: e ? [...e.prices] : [], products: e?.products ?? 0, skus: e ? [...e.skus].slice(0, 3) : [],
      };
    }),
  };
}
