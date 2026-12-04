import { decodeEtsyText, type EtsyReceipt, type EtsyTransaction } from '../house-rules/etsy.ts';
import { isSizeKey, normalizePersonalization, type InkKey, type PaperKey } from './design.ts';

export const ETSY_LISTING_ID = '4631935819';
const QUESTIONS = [
  ['How many children?', 'Number of children'],
  ["Children's names (left to right)", "Children's names"],
  ['Family surname'],
] as const;

const labelKey = (label: string) => decodeEtsyText(label).replaceAll('’', "'").trim().toLowerCase();
const childCount = (label: string) => {
  const value = labelKey(label);
  if (value === 'one child') return 1;
  if (value === 'two children') return 2;
  if (value === 'three children') return 3;
  return /^[123](?: child(?:ren)?)?$/.test(value) ? Number(value[0]) : null;
};

export function etsySize(label: string) {
  const key = label.trim().toLowerCase().replace(/(?:inches|in\.?|["″])/g, '').replace(/\s/g, '').replace('×', 'x');
  return isSizeKey(key) ? key : null;
}

export function etsyColors(label: string) {
  const match = /^(black|charcoal|brown)\s*\/\s*(white|ivory)$/i.exec(label.trim());
  return match ? { ink: match[1].toLowerCase() as InkKey, paper: match[2].toLowerCase() as PaperKey } : null;
}

export interface VariationMapping {
  sizeId: number;
  sizeValueId: number;
  colorId: number;
  colorValueId: number;
  size: NonNullable<ReturnType<typeof etsySize>>;
  ink: InkKey;
  paper: PaperKey;
}

export function parseEtsyDesign(tx: EtsyTransaction, matrix: VariationMapping[]) {
  const variations = tx.variations ?? [];
  const singleVariation = (id: number) => {
    const matching = variations.filter((v) => v.property_id === id);
    return matching.length === 1 ? matching[0] : null;
  };
  const matches = matrix.filter((entry) => {
    const size = singleVariation(entry.sizeId);
    const color = singleVariation(entry.colorId);
    const colors = etsyColors(color?.formatted_value ?? '');
    return size?.value_id === entry.sizeValueId && etsySize(size.formatted_value ?? '') === entry.size &&
      color?.value_id === entry.colorValueId && colors?.ink === entry.ink && colors.paper === entry.paper;
  });
  const variant = matches.length === 1 ? matches[0] : null;
  const answers = QUESTIONS.map((labels) => {
    const matches = variations.filter((v) => labels.some((label) => labelKey(v.formatted_name ?? '') === labelKey(label)));
    return matches.length === 1 ? decodeEtsyText(matches[0].formatted_value ?? '').trim() : '';
  });
  const count = childCount(answers[0]);
  const names = answers[1] ? answers[1].split(/,|\r?\n/) : [];
  const parsed = normalizePersonalization({ ...variant, count, names, surname: answers[2] });
  const problems = variant ? [] : ['unmapped_variation'];
  if (!parsed.ok) problems.push(...parsed.errors.map(({field, code}) => field + '_' + code));
  return { variant, answers, problems, personalization: parsed.ok && variant ? parsed.value : null };
}

export function paymentStatus(receipt: EtsyReceipt & { refunds?: unknown[] }) {
  const status = receipt.status?.toLowerCase() ?? '';
  if (status.includes('refund') || receipt.refunds?.length) return 'refunded';
  if (status.includes('cancel')) return 'canceled';
  if (receipt.is_shipped || status.includes('shipped') || status.includes('completed')) return 'shipped';
  return receipt.is_paid === true ? 'paid' : 'unpaid';
}

interface Property { property_id?: number; property_name?: string; value_ids?: number[]; values?: string[] }
interface InventoryProduct { property_values?: Property[]; offerings?: { is_enabled?: boolean; is_deleted?: boolean }[]; is_deleted?: boolean }
interface Question { question_text: string; question_type: string; required: boolean; max_allowed_characters?: number; options?: { label: string }[] }

export function checkListing(questions: Question[], products: InventoryProduct[]) {
  const problems: string[] = [];
  const matrix: VariationMapping[] = [];
  const warnings: string[] = [];
  for (const [index, labels] of QUESTIONS.entries()) {
    const label = labels[0];
    const fields = questions.filter((q) => labels.some((name) => labelKey(q.question_text) === labelKey(name)));
    const field = fields[0];
    if (fields.length !== 1 || !field.required || field.question_type !== (index === 0 ? 'dropdown' : 'text_input')) {
      problems.push(`Use one required ${index === 0 ? 'dropdown' : 'text field'} named "${label}".`);
    } else if (index === 0) {
      const counts = (field.options ?? []).map((o) => childCount(o.label));
      if (counts.length !== 3 || new Set(counts).size !== 3 || counts.includes(null)) problems.push('Use one dropdown option for each of one, two and three children.');
    } else {
      const limit = index === 1 ? 76 : 32;
      if (field.max_allowed_characters !== limit) {
        warnings.push(`Set "${label}" to ${limit} characters to match the print form. Names that exceed the print limits are held for review.`);
      }
    }
  }
  if (questions.length !== 3) problems.push('Use only the three Our Children personalization questions.');
  for (const product of products.filter((p) => !p.is_deleted && p.offerings?.some((offer) => offer.is_enabled && !offer.is_deleted))) {
    const props = product.property_values ?? [];
    const size = props.find((p) => labelKey(p.property_name ?? '') === 'size');
    const color = props.find((p) => ['primary color', 'color combination', 'color'].includes(labelKey(p.property_name ?? '')));
    const sizeKey = etsySize(size?.values?.[0] ?? '');
    const colors = etsyColors(color?.values?.[0] ?? '');
    if (!size || !color || !sizeKey || !colors || props.length !== 2 || size.values?.length !== 1 || color.values?.length !== 1 ||
        size.value_ids?.length !== 1 || color.value_ids?.length !== 1 || !size.property_id || !color.property_id ||
        !size.value_ids[0] || !color.value_ids[0]) {
      problems.push(`Unmapped enabled variation: ${props.map((p) => p.values?.join(', ')).join(' / ')}.`);
      continue;
    }
    matrix.push({ size: sizeKey, ...colors, sizeId: size.property_id, sizeValueId: size.value_ids[0], colorId: color.property_id, colorValueId: color.value_ids[0] });
  }
  if (matrix.length !== 24 || new Set(matrix.map((v) => [v.size, v.ink, v.paper].join('/'))).size !== 24 ||
      new Set(matrix.map((v) => [v.sizeId, v.sizeValueId, v.colorId, v.colorValueId].join('/'))).size !== 24) {
    problems.push('Enable exactly one variation for each of the four sizes and six color combinations.');
  }
  return { ok: !problems.length, matrix, problems, warnings, questions, products };
}
