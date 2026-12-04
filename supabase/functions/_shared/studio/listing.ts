/**
 * Listing copy from buyer search intent. Deterministic templates, no invented claims: every factual line
 * comes from the product line record (frame, paper, sizes) or the design's own schema (what's personalized).
 *
 * Etsy limits: verified 2026-12-04 against Etsy's Open API v3 spec (etsy-writer.ts): title ≤ 140 characters with
 * %, :, & and + at most once each; 13 tags of ≤ 20 characters (letters, numbers, spaces, - and ' only);
 * personalization question text ≤ 45 characters.
 *
 * Distinctness: each design names ONE primary search phrase. The catalog check refuses two designs that
 * target the same phrase, and flags titles that are near-duplicates, so 500 listings don't cannibalize
 * each other.
 */
import type { FieldSpec } from './personalization.ts';
import type { ProductLine } from './products.ts';
import { tagProblems, titleProblems } from './etsy-writer.ts';

export interface BuyerIntent {
  /** What the buyer types, e.g. "personalized family name sign". */
  search: string;
  /** Who is buying and why: "gift for new homeowners", "Mother's Day from the kids". */
  buyer: string;
}
export interface ListingBrief {
  primary: BuyerIntent;
  secondary: BuyerIntent[];
  /** Short style words that are TRUE of the artwork: "minimalist", "script", "botanical". */
  style: string[];
  /** One or two sentences in the brand voice about the artwork itself. */
  story: string;
  /** Extra tags (lowercase, ≤ 20 chars). */
  tags?: string[];
}

export const TITLE_MAX = 140;
export const TAG_MAX = 20;
export const TAG_COUNT = 13;
/** Claims we can't make about printed-on-demand framed art, or that break the brand voice. */
export const BANNED = [/\bhand ?made\b/i, /\bhand[- ]?painted\b/i, /\bbest ?sell(er|ing)\b/i, /\bguarantee/i, /\blimited time\b/i, /\bsale\b/i, /\bfree shipping\b/i, /\bcanvas\b/i, /\boriginal painting\b/i, /\bready to hang\b/i];

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const titleCase = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

export interface ListingCopy {
  etsyTitle: string;
  tags: string[];
  description: string;
  personalizationInstructions: string | null;
  websiteTitle: string;
  seoTitle: string;
  seoDescription: string;
  problems: string[];
}

export function generateListing(input: { title: string; brief: ListingBrief; fields: FieldSpec[]; line: ProductLine; offeredSizes: string[] }): ListingCopy {
  const { brief, line } = input;
  const sizes = line.sizes.filter((s) => input.offeredSizes.includes(s.size));
  const personalized = input.fields.length > 0;
  const sizeRange = sizes.length > 1 ? `${sizes[0].label.replace(' in', '')} to ${sizes[sizes.length - 1].label}` : sizes[0]?.label ?? '';
  const parts = [titleCase(brief.primary.search), input.title, `${personalized ? 'Personalized ' : ''}Framed Wall Art`, titleCase(brief.secondary[0]?.buyer ?? ''), `Natural Wood Frame ${sizeRange}`]
    .map(clean).filter(Boolean);
  // Add parts in order while they fit: the primary search phrase always leads.
  let etsyTitle = '';
  for (const p of parts) {
    const next = etsyTitle ? `${etsyTitle}, ${p}` : p;
    if (next.length <= TITLE_MAX) etsyTitle = next;
  }

  const tagPool = [brief.primary.search, ...brief.secondary.map((i) => i.search), ...(brief.tags ?? []), ...brief.style.map((s) => `${s} wall art`),
    personalized ? 'personalized print' : 'framed wall art', 'framed print', 'natural wood frame', 'family wall art', 'gift for family']
    .map((t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim());
  const tags: string[] = [];
  for (const t of tagPool) {
    const fit = t.length <= TAG_MAX ? t : t.split(' ').reduce((acc, w) => ((acc ? `${acc} ${w}` : w).length <= TAG_MAX ? (acc ? `${acc} ${w}` : w) : acc), '');
    if (fit && !tags.includes(fit) && tags.length < TAG_COUNT) tags.push(fit);
  }

  const fieldLines = input.fields.map((f) => `• ${f.label}${f.type === 'text' ? ` (up to ${f.maxLength} characters)` : f.type === 'list' ? ` (${f.min}–${f.max})` : f.type === 'entries' ? ` (${f.min}–${f.max} entries)` : ''}`);
  const description = [
    clean(brief.story),
    '',
    personalized ? 'WHAT YOU PERSONALIZE' : null,
    ...(personalized ? fieldLines : []),
    personalized ? 'We set your words in the design exactly as you type them and check every order by hand before it is printed.' : null,
    personalized ? '' : null,
    'THE PRINT',
    `• ${line.label}`,
    `• Sizes: ${sizes.map((s) => `${s.label} (${s.trimMm.w / 10} × ${s.trimMm.h / 10} cm)`).join(', ')}`,
    '• Printed to order by our print partner and shipped to you framed',
    '• US shipping included',
    '',
    'Colors can look slightly different on screen than on paper.',
    // Not 'ready to hang': Gelato's assembly for this line is unconfirmed until the first real draft (FRAMED_WALL_ART_STANDARD.md).
  ].filter((l) => l !== null).join('\n');

  const websiteTitle = `${input.title} ${personalized ? 'Personalized ' : ''}Framed Print`;
  const seoTitle = `${input.title}: ${titleCase(brief.primary.search)}`.slice(0, 60);
  const seoDescription = clean(`${brief.story} ${line.label}. ${sizes.length} sizes, US shipping included.`).slice(0, 155);

  const problems: string[] = [];
  if (!etsyTitle.toLowerCase().startsWith(brief.primary.search.toLowerCase())) problems.push('title does not lead with the primary search phrase');
  problems.push(...titleProblems(etsyTitle).map((x) => `Etsy ${x}`), ...tagProblems(tags).map((x) => `Etsy ${x}`));
  if (tags.length < TAG_COUNT) problems.push(`only ${tags.length} of 13 tags: add brief.tags`);
  if (brief.story.trim().length < 40) problems.push('story must be at least 40 characters');
  for (const text of [etsyTitle, description, ...tags]) for (const re of BANNED) if (re.test(text)) problems.push(`banned claim ${re} in "${text.slice(0, 40)}…"`);
  for (const f of input.fields) if (f.label.length > 45) problems.push(`${f.label}: Etsy question text is limited to 45 characters`);

  return {
    etsyTitle, tags, description,
    personalizationInstructions: personalized ? input.fields.map((f) => `${f.label}:`).join('\n').slice(0, 256) : null,
    websiteTitle, seoTitle, seoDescription, problems: [...new Set(problems)],
  };
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
export function similarity(a: string, b: string) {
  const A = words(a), B = words(b);
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / Math.max(1, A.size + B.size - inter);
}

/** Catalog-wide distinctness: no shared primary phrase; titles under 0.8 word overlap. */
export function catalogConflicts(items: { slug: string; primary: string; title: string }[]): string[] {
  const p: string[] = [];
  const seen = new Map<string, string>();
  for (const it of items) {
    const k = it.primary.toLowerCase().trim();
    if (seen.has(k)) p.push(`${it.slug} and ${seen.get(k)} target the same search phrase "${k}"`);
    else seen.set(k, it.slug);
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    if (similarity(items[i].title, items[j].title) >= 0.8) p.push(`${items[i].slug} and ${items[j].slug} have near-duplicate titles`);
  }
  return p;
}
