/**
 * Etsy DRAFT listings for studio designs, and reading studio orders back from Etsy receipts.
 *
 * Verified 2026-12-04 against Etsy's official Open API v3 specification (OpenAPI 3.0.2, info.version 3.0.0,
 * https://www.etsy.com/openapi/generated/oas/3.0.0.json) and the personalization migration guide
 * (developers.etsy.com/documentation/tutorials/personalization-migration). Facts relied on:
 *   createDraftListing  POST shops/{shop_id}/listings, form-encoded, scope listings_w. Required: quantity, title,
 *                       description, price, who_made, when_made, taxonomy_id; shipping_profile_id for physical.
 *                       Title: letters, numbers, punctuation, math symbols, whitespace, ™©®; %, :, & and + at
 *                       most once each. Tags: letters, numbers, whitespace, - ' ™©® only. Styles: ≤ 2, ≤ 45 chars.
 *                       The legacy personalization_* fields now return an ERROR: never sent.
 *   uploadListingImage  POST shops/{shop_id}/listings/{listing_id}/images, multipart: image, rank, alt_text ≤ 500.
 *   updateListingInventory PUT listings/{listing_id}/inventory, JSON {products[{sku, property_values[{property_id,
 *                       value_ids, values, scale_id?}], offerings[{price, quantity, is_enabled, readiness_state_id}]}],
 *                       price_on_property, sku_on_property, quantity_on_property, readiness_state_on_property}.
 *                       Property values may not contain ( or ).
 *   updateListingPersonalization POST shops/{shop_id}/listings/{listing_id}/personalization, JSON
 *                       {personalization_questions: 1–5}. question_text 1–45 chars, starts with a letter or number,
 *                       at most one word starting with 3+ capitals; instructions ≤ 120 (not for dropdowns);
 *                       max_allowed_characters 1–1024 (text_input only); dropdown option labels ≤ 20. More than one
 *                       question or a non-text type needs ?supports_multiple_personalization_questions=true.
 *   Receipts            transaction.variations[] entries with property_id 54 carry personalization; there may be
 *                       several, and formatted_name is the seller's question text (not necessarily "Personalization").
 *   Publishing          updateListing state=active publishes (and is billed). THIS MODULE NEVER SENDS state.
 *
 * Shop-level fields (who_made, when_made, taxonomy, shipping and return policies, processing profile, production
 * partner, the size property) are COPIED from a live listing the owner names as the template: nothing is guessed.
 * Runtime-neutral.
 */
import type { ListingCopy } from './listing.ts';
import type { ProductLine } from './products.ts';
import type { Offer } from './design.ts';
import { normalizeValues, type FieldSpec, type Values } from './personalization.ts';

export const ETSY_SPEC = { version: '3.0.0', checked: '2026-12-04', source: 'https://www.etsy.com/openapi/generated/oas/3.0.0.json' } as const;
export const ETSY_WRITE_SPEC_VERIFIED = true;
export const PERSONALIZATION_PROPERTY_ID = 54;

// ------------------------------------------------------------------------------------ text rules

const TITLE_CHARS = /[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u;
const TAG_CHARS = /[^\p{L}\p{Nd}\p{Zs}\-'™©®]/u;
const STYLE_CHARS = /[^\p{L}\p{Nd}\p{Zs}]/u;
const MATERIAL_CHARS = /[^\p{L}\p{Nd}\p{Zs}]/u;

export function titleProblems(t: string): string[] {
  const p: string[] = [];
  if (!t.trim() || t.length > 140) p.push('title must be 1–140 characters');
  if (TITLE_CHARS.test(t)) p.push('title has characters Etsy refuses');
  for (const ch of ['%', ':', '&', '+']) if (t.split(ch).length - 1 > 1) p.push(`title may use "${ch}" only once`);
  return p;
}
export function tagProblems(tags: string[]): string[] {
  const p: string[] = [];
  if (tags.length > 13) p.push('at most 13 tags');
  for (const t of tags) {
    if (!t.trim() || t.length > 20) p.push(`tag "${t}" must be 1–20 characters`);
    if (TAG_CHARS.test(t)) p.push(`tag "${t}" has characters Etsy refuses`);
  }
  if (new Set(tags.map((t) => t.toLowerCase())).size !== tags.length) p.push('duplicate tags');
  return p;
}
function questionTextProblems(t: string, what: string): string[] {
  const p: string[] = [];
  if (!/^[\p{L}\p{Nd}]/u.test(t)) p.push(`${what} must begin with a letter or number`);
  if (t.split(/\s+/).filter((w) => /^\p{Lu}{3}/u.test(w)).length > 1) p.push(`${what} may have only one word starting with 3+ capitals`);
  return p;
}

// ------------------------------------------------------------------------------------ personalization

export interface EtsyQuestion {
  question_type: 'text_input' | 'dropdown';
  question_text: string;
  instructions?: string | null;
  required: boolean;
  max_allowed_characters?: number;
  options?: { label: string }[];
}

/** One Etsy question per schema field (Etsy allows 1–5). Answers come back keyed by the question text. */
export function personalizationQuestions(schema: readonly FieldSpec[]): { questions: EtsyQuestion[]; problems: string[] } {
  const problems: string[] = [];
  if (schema.length > 5) problems.push(`Etsy allows at most 5 personalization questions; this design has ${schema.length} fields`);
  const questions = schema.slice(0, 5).map((f): EtsyQuestion => {
    const required = f.required !== false;
    if (f.type === 'choice') return { question_type: 'dropdown', question_text: f.label, required, options: f.options.map((o) => ({ label: o.label })) };
    if (f.type === 'text') return { question_type: 'text_input', question_text: f.label, required, max_allowed_characters: f.maxLength, instructions: f.help ?? (f.example ? `For example: ${f.example}` : null) };
    if (f.type === 'list') return { question_type: 'text_input', question_text: f.label, required, max_allowed_characters: Math.min(1024, f.max * (f.item.maxLength + 1)),
      instructions: `One per line, ${f.min}–${f.max} lines, up to ${f.item.maxLength} characters each` };
    const cols = f.columns.map((c) => c.label.toLowerCase()).join(' then ');
    return { question_type: 'text_input', question_text: f.label, required, max_allowed_characters: Math.min(1024, f.max * (f.columns.reduce((n, c) => n + c.maxLength + 1, 0))),
      instructions: `One per line, ${cols}${f.example?.[0] ? `, e.g. ${f.columns.map((c) => f.example![0][c.key]).join(' ')}` : ''}` };
  });
  const seen = new Set<string>();
  for (const q of questions) {
    if (!q.question_text || q.question_text.length > 45) problems.push(`question "${q.question_text}" must be 1–45 characters`);
    problems.push(...questionTextProblems(q.question_text, `question "${q.question_text}"`));
    if (seen.has(q.question_text.toLowerCase())) problems.push(`two questions are both "${q.question_text}": answers couldn't be told apart`);
    seen.add(q.question_text.toLowerCase());
    if (q.instructions && q.instructions.length > 120) problems.push(`instructions for "${q.question_text}" exceed 120 characters`);
    if (q.instructions) problems.push(...questionTextProblems(q.instructions, `instructions for "${q.question_text}"`));
    if (q.max_allowed_characters !== undefined && !(q.max_allowed_characters >= 1 && q.max_allowed_characters <= 1024)) problems.push(`"${q.question_text}" character limit must be 1–1024`);
    for (const o of q.options ?? []) if (!o.label || o.label.length > 20) problems.push(`dropdown option "${o.label}" must be 1–20 characters`);
  }
  return { questions, problems };
}

export const needsMultipleQuestionsFlag = (qs: EtsyQuestion[]) => qs.length > 1 || qs.some((q) => q.question_type !== 'text_input');

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
export const decodeEtsy = (s: string) => s.replace(/<br\s*\/?>/gi, '\n').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m).replace(/\r\n?/g, '\n');

export interface EtsyVariation { property_id?: number; value_id?: number | null; formatted_name?: string; formatted_value?: string }

/**
 * A transaction's answers → design values. Matches each property-54 variation to its question by text (as
 * Etsy now requires), then runs the design's own validation. Never guesses: anything unmatched is a problem.
 */
export function parseTransactionPersonalization(schema: readonly FieldSpec[], variations: EtsyVariation[] | undefined) {
  const answers = new Map<string, string>();
  const problems: string[] = [];
  for (const v of variations ?? []) {
    if (v.property_id !== PERSONALIZATION_PROPERTY_ID) continue;
    const name = decodeEtsy(v.formatted_name ?? '').trim().toLowerCase();
    if (answers.has(name)) problems.push(`two answers for "${name}"`);
    answers.set(name, decodeEtsy(v.formatted_value ?? '').trim());
  }
  if (schema.length === 1 && answers.size === 1 && !answers.has(schema[0].label.toLowerCase())) {
    // One question: Etsy may report it as "Personalization"; there is nothing to confuse it with.
    const [only] = answers.values(); answers.clear(); answers.set(schema[0].label.toLowerCase(), only);
  }
  const raw: Record<string, unknown> = {};
  for (const f of schema) {
    const a = answers.get(f.label.toLowerCase());
    if (a === undefined) continue;
    const lines = a.split('\n').map((l) => l.trim()).filter(Boolean);
    if (f.type === 'text') raw[f.id] = a.replace(/\s+/g, ' ');
    else if (f.type === 'choice') raw[f.id] = f.options.find((o) => o.label.toLowerCase() === a.toLowerCase())?.value ?? a;
    else if (f.type === 'list') raw[f.id] = lines;
    else raw[f.id] = lines.map((l) => {
      const [first, ...rest] = l.split(/\s+/);
      return f.columns.length > 1 ? { [f.columns[0].key]: first, [f.columns[1].key]: rest.join(' ') } : { [f.columns[0].key]: l };
    });
  }
  const known = new Set(schema.map((f) => f.label.toLowerCase()));
  for (const k of answers.keys()) if (!known.has(k)) problems.push(`unexpected answer "${k}"`);
  const n = normalizeValues(schema, raw);
  return n.ok && !problems.length ? { ok: true as const, value: n.value as Values } : { ok: false as const, problems: [...problems, ...(n.ok ? [] : n.errors.map((e) => `${e.field}: ${e.code}`))], raw };
}

// ------------------------------------------------------------------------------------ template + draft

/**
 * The recommended template (checked 2026-12-04 from the stored listing checks): the framed, Gelato-made, personalized
 * Our Children listing. Shop-wide ids it shares with House Rules: shipping profile 188295645248 ("Gelato: Free shipping
 * 2026"), return policy 1361129187531, processing profile 1538534445575 (made to order), production partner Gelato 4953108.
 */
export const SUGGESTED_TEMPLATE_LISTING = '4631935819';

/** What a live listing tells us about the shop, read with getListing + getListingInventory. */
export interface EtsyTemplate {
  listingId: string;
  who_made: string; when_made: string; is_supply: boolean; taxonomy_id: number; shipping_profile_id: number;
  return_policy_id: number | null; production_partner_ids: number[]; is_taxable: boolean | null;
  readiness_state_id: number;
  /** The listing's size property as Etsy stores it (property_id, scale) and any value ids it already uses. */
  size: { property_id: number; scale_id: number | null; property_name: string; valueIds: Record<string, number[]> };
}

/** Reads the template fields from a getListing + getListingInventory response. Problems if anything is missing. */
export function templateFrom(listingId: string, listing: Record<string, unknown>, inventory: { products?: { property_values?: { property_id: number; property_name?: string; scale_id?: number | null; value_ids?: number[]; values?: string[] }[]; offerings?: { readiness_state_id?: number | null }[] }[] }): { ok: true; template: EtsyTemplate } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const num = (k: string) => (Number.isSafeInteger(Number(listing[k])) && Number(listing[k]) > 0 ? Number(listing[k]) : null);
  if (listing.type !== undefined && listing.type !== 'physical') problems.push('template listing is not physical');
  const products = inventory.products ?? [];
  const sizeProps = products.map((p) => (p.property_values ?? []).find((v) => /size/i.test(v.property_name ?? ''))).filter(Boolean) as NonNullable<typeof products[number]['property_values']>[number][];
  if (!sizeProps.length) problems.push('template listing has no Size variation');
  const readiness = Number(listing.readiness_state_id ?? products[0]?.offerings?.[0]?.readiness_state_id);
  for (const k of ['taxonomy_id', 'shipping_profile_id']) if (!num(k)) problems.push(`template listing has no ${k}`);
  if (!Number.isSafeInteger(readiness) || readiness < 1) problems.push('template listing has no processing profile (readiness_state_id)');
  if (typeof listing.who_made !== 'string' || typeof listing.when_made !== 'string') problems.push('template listing has no who_made/when_made');
  const partnerCount = Array.isArray(listing.production_partners) ? listing.production_partners.length : 0;
  if (listing.who_made !== 'i_did' && !partnerCount) problems.push('template listing is made by someone else but names no production partner (Etsy requires one; ours is Gelato)');
  if (problems.length) return { ok: false, problems };
  const valueIds: Record<string, number[]> = {};
  for (const v of sizeProps) for (const [i, label] of (v.values ?? []).entries()) if (v.value_ids?.[i]) valueIds[sizeKey(label)] = [v.value_ids[i]];
  const partners = Array.isArray(listing.production_partners) ? (listing.production_partners as { production_partner_id?: number }[]).map((x) => Number(x.production_partner_id)).filter((n) => n > 0) : [];
  return { ok: true, template: {
    listingId, who_made: String(listing.who_made), when_made: String(listing.when_made), is_supply: listing.is_supply === true,
    taxonomy_id: num('taxonomy_id')!, shipping_profile_id: num('shipping_profile_id')!, return_policy_id: num('return_policy_id'),
    production_partner_ids: partners, is_taxable: typeof listing.is_taxable === 'boolean' ? listing.is_taxable : null, readiness_state_id: readiness,
    size: { property_id: sizeProps[0].property_id, scale_id: sizeProps[0].scale_id ?? null, property_name: sizeProps[0].property_name ?? 'Size', valueIds },
  } };
}

/** "12 × 16 in", "12x16", "12 x 16 inches" → "12x16". */
export const sizeKey = (label: string) => { const m = label.match(/(\d{1,2})\s*(?:x|×|by)\s*(\d{1,2})(?!\d)/i); return m ? `${m[1]}x${m[2]}` : label.trim().toLowerCase(); };
const sizeValue = (label: string) => label.replace(/×/g, 'x').replace(/[()]/g, '').trim();

export interface EtsyDraftPlan {
  listing: Record<string, string>;
  inventory: { products: unknown[]; price_on_property: number[]; sku_on_property: number[]; quantity_on_property: number[]; readiness_state_on_property: number[] };
  personalization: { questions: EtsyQuestion[]; multiple: boolean } | null;
  problems: string[];
}

/** The three requests that make a complete DRAFT (never active). Quantity per size is the template's made-to-order stock. */
export function buildEtsyDraft(copy: ListingCopy, line: ProductLine, offers: Offer[], skuOf: (size: string) => string, schema: readonly FieldSpec[], t: EtsyTemplate, quantityPerSize = 999): EtsyDraftPlan {
  const offered = offers.filter((o) => o.offered);
  const problems = [...titleProblems(copy.etsyTitle), ...tagProblems(copy.tags)];
  if (!offered.length) problems.push('no offered sizes');
  const pers = schema.length ? personalizationQuestions(schema) : null;
  if (pers) problems.push(...pers.problems);
  const minPrice = Math.min(...offered.map((o) => o.etsyPriceCents));
  const form: Record<string, string> = {
    quantity: String(quantityPerSize), title: copy.etsyTitle, description: copy.description, price: (minPrice / 100).toFixed(2),
    who_made: t.who_made, when_made: t.when_made, is_supply: String(t.is_supply), taxonomy_id: String(t.taxonomy_id),
    shipping_profile_id: String(t.shipping_profile_id), type: 'physical', should_auto_renew: 'false', tags: copy.tags.join(','),
    readiness_state_id: String(t.readiness_state_id),
  };
  if (t.return_policy_id) form.return_policy_id = String(t.return_policy_id);
  if (t.production_partner_ids.length) form.production_partner_ids = t.production_partner_ids.join(',');
  if (t.is_taxable !== null) form.is_taxable = String(t.is_taxable);
  const products = offered.map((o) => {
    const s = line.sizes.find((x) => x.size === o.size)!;
    return {
      sku: skuOf(o.size),
      property_values: [{ property_id: t.size.property_id, property_name: t.size.property_name, scale_id: t.size.scale_id, value_ids: t.size.valueIds[o.size] ?? [], values: [sizeValue(s.label)] }],
      offerings: [{ price: o.etsyPriceCents / 100, quantity: quantityPerSize, is_enabled: true, readiness_state_id: t.readiness_state_id }],
    };
  });
  return {
    listing: form,
    inventory: { products, price_on_property: [t.size.property_id], sku_on_property: [t.size.property_id], quantity_on_property: [], readiness_state_on_property: [] },
    personalization: pers ? { questions: pers.questions, multiple: needsMultipleQuestionsFlag(pers.questions) } : null,
    problems,
  };
}

// ------------------------------------------------------------------------------------ gate

export interface GateInput {
  grantedScopes: string[];
  batchApproved: boolean;
  designLiveAndApproved: boolean;
  template: boolean;
  images: number;
  planProblems: string[];
  alreadyCreated: boolean;
}

/** Every reason a draft can't be created now. Empty = go. */
export function etsyWriteGate(g: GateInput): string[] {
  const p: string[] = [];
  if (!ETSY_WRITE_SPEC_VERIFIED) p.push('Etsy write API not verified');
  if (!g.grantedScopes.includes('listings_w')) p.push('the stored Etsy token lacks listings_w: reconnect Etsy in /admin/etsy');
  if (!g.batchApproved) p.push('the owner has not approved this batch');
  if (!g.designLiveAndApproved) p.push('the design version is not approved and live');
  if (!g.template) p.push('no template listing configured');
  if (g.images < 1) p.push('no listing images stored (Etsy needs at least one image before it can be published)');
  if (g.alreadyCreated) p.push('an Etsy draft already exists for this design version');
  p.push(...g.planProblems.map((x) => `listing: ${x}`));
  return p;
}
