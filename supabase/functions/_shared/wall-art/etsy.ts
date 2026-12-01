/**
 * Etsy order shapes and the shipping-address mapping for wall art. The address mapping is the house-rules
 * one (../house-rules/etsy.ts → etsyRecipient), repeated here so this function doesn't bundle the
 * house-rules design engine. tests/wall-art.test.ts checks both give the same result.
 */
export interface EtsyVariation { property_id?: number; value_id?: number | null; formatted_name?: string; formatted_value?: string }
export interface EtsyTransaction {
  transaction_id: number | string; receipt_id?: number | string; listing_id?: number | string; title?: string;
  quantity?: number; sku?: string | null; product_id?: number | string; variations?: EtsyVariation[];
}
export interface EtsyReceipt {
  receipt_id: number | string; name?: string; first_line?: string; second_line?: string | null; city?: string; state?: string | null;
  zip?: string; country_iso?: string; buyer_email?: string | null; is_paid?: boolean; is_shipped?: boolean; status?: string;
  create_timestamp?: number; transactions?: EtsyTransaction[]; refunds?: unknown[];
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
export function decodeEtsyText(s: string) {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\r\n?/g, '\n');
}
const one = (s: string) => decodeEtsyText(s).replace(/\s+/g, ' ').trim();

export function etsyRecipient(r: EtsyReceipt, fallbackEmail: string) {
  const parts = one(r.name ?? '').split(' ').filter(Boolean);
  return {
    firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') || parts[0] || '',
    addressLine1: one(r.first_line ?? ''), addressLine2: one(r.second_line ?? ''), city: one(r.city ?? ''),
    state: one(r.state ?? '').toUpperCase(), postCode: one(r.zip ?? ''), country: one(r.country_iso ?? '').toUpperCase(),
    email: r.buyer_email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.buyer_email) ? r.buyer_email : fallbackEmail,
  };
}
