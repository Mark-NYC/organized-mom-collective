/**
 * Together Since on Etsy (listing 4633692483): read-only listing check and order reading.
 *
 * The listing has ONE combined "Size & Color" variation (ten values: two landscape sizes × five colorways)
 * and one personalization text box. `checkListing` reads the live inventory and records, for each enabled
 * product, the Etsy product, offering, property and value IDs, the label, SKU, price and quantity, and the
 * size and colorway the label names. Order import then accepts a transaction only when its product id,
 * SKU and variation value all agree with that verified matrix. Nothing is guessed: an unknown or
 * conflicting variation, missing or ambiguous personalization text holds the line for the owner's review.
 */
import { decodeEtsyText, type EtsyReceipt, type EtsyVariation } from '../house-rules/etsy.ts';
import {
  COLORWAYS, isColorKey, normalizePersonalization, parseEtsyPersonalization, VARIANTS,
  type ColorKey, type Personalization, type SizeKey,
} from './design.ts';

export const ETSY_LISTING_ID = '4633692483';
/** Etsy's property id for buyer personalization answers on a transaction. */
export const PERSONALIZATION_PROPERTY_ID = 54;

const norm = (s: string) => decodeEtsyText(s).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

/** "16x12 Ivory & Ink", "24 × 18 in / Oxblood/Blush" → size and colorway, or null if anything is unclear. */
export function readVariationLabel(label: string): { size: SizeKey; color: ColorKey } | null {
  const s = norm(label);
  const sizes = [...s.matchAll(/(\d{2})\s*(?:in(?:ches)?|["″])?\s*[x×]\s*(\d{2})/g)].map((m) => `${m[1]}x${m[2]}`);
  if (sizes.length !== 1 || !['16x12', '24x18'].includes(sizes[0])) return null;
  const colors = ([
    ['ivory', /\bivory\b/], ['black-white', /\bblack\b/], ['rust', /\brust\b/], ['olive', /\bolive\b/], ['oxblood', /\boxblood\b/],
  ] as const).filter(([, re]) => re.test(s)).map(([k]) => k);
  return colors.length === 1 && isColorKey(colors[0]) ? { size: sizes[0] as SizeKey, color: colors[0] } : null;
}

export interface MatrixEntry {
  size: SizeKey; color: ColorKey; label: string; sku: string; expectedSku: string;
  productId: number; offeringId: number; propertyId: number; valueId: number;
  priceCents: number; quantity: number;
}

interface Property { property_id?: number; property_name?: string; value_ids?: number[]; values?: string[] }
interface Offering { offering_id?: number; is_enabled?: boolean; is_deleted?: boolean; quantity?: number; price?: { amount: number; divisor: number; currency_code?: string } }
export interface InventoryProduct { product_id?: number; sku?: string; is_deleted?: boolean; property_values?: Property[]; offerings?: Offering[] }
export interface Question { question_id?: number; question_text: string; question_type: string; required: boolean; instructions?: string | null; max_allowed_characters?: number | null }
export interface ListingFields { is_personalizable?: boolean; personalization_is_required?: boolean; personalization_char_count_max?: number | null; personalization_instructions?: string | null }

export function checkListing(listing: ListingFields, questions: Question[], products: InventoryProduct[]) {
  const problems: string[] = [];
  const warnings: string[] = [];
  const matrix: MatrixEntry[] = [];
  const enabled = products.filter((p) => !p.is_deleted && p.offerings?.some((o) => o.is_enabled && !o.is_deleted));
  for (const product of enabled) {
    const props = product.property_values ?? [];
    const offer = product.offerings!.find((o) => o.is_enabled && !o.is_deleted)!;
    const p = props[0];
    const read = props.length === 1 && p.values?.length === 1 && p.value_ids?.length === 1 ? readVariationLabel(p.values[0]) : null;
    if (!read || !p.property_id || !p.value_ids?.[0] || !product.product_id || !offer.offering_id) {
      problems.push(`Unmapped enabled variation: ${props.map((x) => `${x.property_name}: ${x.values?.join(', ')}`).join(' / ') || '(none)'}.`);
      continue;
    }
    const expectedSku = VARIANTS.find((v) => v.size === read.size && v.color === read.color)!.sku;
    const sku = (product.sku ?? '').trim();
    if (!sku) warnings.push(`"${p.values![0]}" has no SKU on Etsy (proposed ${expectedSku}).`);
    else if (sku.toUpperCase() !== expectedSku) warnings.push(`"${p.values![0]}" uses SKU ${sku}; proposed ${expectedSku}. The live SKU is mapped.`);
    if (offer.price?.currency_code && offer.price.currency_code !== 'USD') problems.push(`"${p.values![0]}" is not priced in USD.`);
    matrix.push({
      ...read, label: decodeEtsyText(p.values![0]), sku, expectedSku, productId: product.product_id, offeringId: offer.offering_id,
      propertyId: p.property_id, valueId: p.value_ids![0],
      priceCents: offer.price ? Math.round((offer.price.amount / offer.price.divisor) * 100) : 0, quantity: offer.quantity ?? 0,
    });
  }
  const combos = new Set(matrix.map((m) => `${m.size}/${m.color}`));
  if (matrix.length !== 10 || combos.size !== 10 || new Set(matrix.map((m) => m.valueId)).size !== 10 || new Set(matrix.map((m) => m.propertyId)).size !== 1) {
    problems.push('Enable exactly one Size & Color value for each of the two sizes and five colorways.');
  }
  const skus = matrix.map((m) => m.sku).filter(Boolean);
  if (new Set(skus.map((s) => s.toUpperCase())).size !== skus.length) problems.push('Two variations share one SKU.');
  for (const m of matrix) if (m.quantity < 1) warnings.push(`"${m.label}" has quantity ${m.quantity}: Etsy shows it as sold out.`);

  const text = questions.filter((q) => q.question_type === 'text_input');
  const personalizable = text.length > 0 || listing.is_personalizable === true;
  if (!personalizable) problems.push('Turn on personalization (one text box for the names, date and heading).');
  if (text.length > 1) problems.push('Use one personalization text box: names, date and optional heading together.');
  if (questions.length > text.length) problems.push('Remove personalization questions other than the one text box.');
  const required = text.length ? text[0].required : listing.personalization_is_required;
  if (personalizable && !required) warnings.push('Make personalization required so every order has names and a date.');
  return { ok: !problems.length, matrix, problems, warnings, questions, products: enabled.length };
}

export interface EtsyTx {
  transaction_id: number | string; listing_id?: number | string; product_id?: number | string | null; sku?: string | null;
  quantity?: number; variations?: EtsyVariation[];
}

/** One transaction → its verified variant and the parsed personalization, or the reasons to review it. */
export function readTransaction(tx: EtsyTx, matrix: MatrixEntry[]) {
  const problems: string[] = [];
  const variations = tx.variations ?? [];
  const props = new Set(matrix.map((m) => m.propertyId));
  const chosen = variations.filter((v) => v.property_id != null && props.has(v.property_id));
  let entry: MatrixEntry | null = null;
  if (chosen.length !== 1) problems.push('variation_missing_or_ambiguous');
  else {
    const found = matrix.filter((m) => m.valueId === chosen[0].value_id);
    const label = readVariationLabel(chosen[0].formatted_value ?? '');
    if (found.length !== 1 || !label || label.size !== found[0].size || label.color !== found[0].color) problems.push('unmapped_variation');
    else entry = found[0];
  }
  if (entry) {
    if (tx.product_id != null && String(tx.product_id) !== String(entry.productId)) { problems.push('etsy_product_mismatch'); entry = null; }
    else if (tx.sku && entry.sku && tx.sku.trim().toUpperCase() !== entry.sku.toUpperCase()) { problems.push('sku_mismatch'); entry = null; }
  }
  const answers = variations.filter((v) => v.property_id === PERSONALIZATION_PROPERTY_ID
    || /personali[sz]ation|names?.*date/i.test(v.formatted_name ?? ''));
  const raw = answers.length === 1 ? decodeEtsyText(answers[0].formatted_value ?? '').trim() : '';
  if (answers.length > 1) problems.push('personalization_ambiguous');
  else if (!raw || /^not requested on this item\.?$/i.test(raw)) problems.push('personalization_missing');
  const text = raw ? parseEtsyPersonalization(raw) : null;
  if (text) problems.push(...text.problems);
  let personalization: Personalization | null = null;
  if (entry && text && !text.problems.length) {
    const parsed = normalizePersonalization({ ...text, size: entry.size, color: entry.color });
    if (parsed.ok) personalization = parsed.value;
    else problems.push(...parsed.errors.map((e) => `${e.field}_${e.code}`));
  }
  return { variant: entry, raw, parsed: text, personalization, problems: [...new Set(problems)] };
}

export function paymentStatus(receipt: EtsyReceipt & { refunds?: unknown[] }) {
  const status = receipt.status?.toLowerCase() ?? '';
  if (status.includes('refund') || receipt.refunds?.length) return 'refunded';
  if (status.includes('cancel')) return 'canceled';
  if (receipt.is_shipped || status.includes('shipped') || status.includes('completed')) return 'shipped';
  return receipt.is_paid === true ? 'paid' : 'unpaid';
}

export const colorLabel = (c: ColorKey) => COLORWAYS[c].label;
