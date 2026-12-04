/**
 * One fulfillment path for every studio product, website or Etsy, static or personalized.
 *
 * Safety gates, all enforced here and again in SQL (20261228000000_product_studio.sql):
 *  1. Artwork identity comes from the ORDER LINE's product slug → offer → design version. Never from a
 *     Gelato UID or a size: many designs share one UID (no cross-product contamination).
 *  2. The design version's config hash must match the one recorded at checkout / import. A design edited
 *     after purchase can't change what is printed.
 *  3. Personalization is re-validated against that version's schema and re-rendered; the file's SHA-256
 *     must equal the hash the owner approved in the proof. Any difference blocks the draft.
 *  4. The owner must have approved: the proof (personalized) or the production file (static).
 *  5. The offer's Gelato mapping must be enabled and its UID the product line's verified UID.
 *  6. The price paid must clear the margin floor at current costs.
 *  7. One ledger row per (channel, external reference): a unique key, claimed atomically BEFORE Gelato is
 *     called. A second click, tab, cron or re-import gets `already_claimed` (no duplicate Gelato orders).
 *  8. Gelato gets orderType "draft" only. A timeout or unreadable reply is `uncertain`: never retried
 *     automatically; the owner reconciles in Gelato first (no silent failures, no double orders).
 * Nothing here converts a draft into a paid production order.
 */
import { draftPayload, createDraft, type DraftResult, type Recipient } from '../family-values/gelato.ts';
import { engineByRef } from './engines.ts';
import { configHash, isPersonalized, productSlug, renderSize, type BuildDeps, type DesignRecord } from './design.ts';
import { lineById } from './products.ts';
import { normalizeValues } from './personalization.ts';
import { websiteMargin, etsyMargin } from './pricing.ts';

export type Channel = 'website' | 'etsy' | 'sample';

export interface OrderLine {
  channel: Channel;
  /** Website order item id, Etsy transaction id, or sample id. Unique per channel. */
  externalRef: string;
  productSlug: string;
  quantity: number;
  /** Recorded at checkout/import: which version was sold. */
  designSlug: string;
  designVersion: number;
  configSha256: string;
  personalization: unknown;
  paid: boolean;
  unitPriceCents: number;
  recipient: Recipient | null;
}

export interface VersionRecord { design: DesignRecord; version: number; configSha256: string }
export interface Approval {
  /** Personalized: the SHA-256 of the proof the owner approved for THIS order line. Static: approved production file. */
  fileSha256: string;
  approvedBy: string;
}
export interface MappingState { productSlug: string; productUid: string; enabled: boolean }

export interface DraftPlan {
  ok: boolean;
  problems: string[];
  productUid?: string;
  fileSha256?: string;
  file?: Uint8Array;
}

export const MAX_QUANTITY = 5;

/** Everything that must hold before a draft may be created. Pure apart from rendering. */
export async function planDraft(line: OrderLine, ctx: {
  version: VersionRecord | null; approval: Approval | null; mapping: MappingState | null; build: BuildDeps;
  /** For static designs: the approved production file bytes from private storage. */
  staticFile?: Uint8Array | null;
  sha256(bytes: Uint8Array): Promise<string>;
}): Promise<DraftPlan> {
  const p: string[] = [];
  const v = ctx.version;
  if (!line.paid) p.push('order line is not paid');
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) p.push('quantity out of range');
  if (!line.recipient) p.push('no shipping address');
  if (!v) return { ok: false, problems: [...p, `design version ${line.designSlug}@${line.designVersion} not found`] };
  if (v.design.slug !== line.designSlug || v.version !== line.designVersion) p.push('version record does not belong to this order line');
  if ((await configHash(v.design)) !== v.configSha256 || v.configSha256 !== line.configSha256) p.push('design version changed since purchase');
  const pl = lineById(v.design.line);
  const offer = pl ? v.design.offers.find((o) => o.offered && productSlug(v.design, pl, o.size) === line.productSlug) : undefined;
  if (!pl || !offer) return { ok: false, problems: [...p, `${line.productSlug} is not an offered size of ${v.design.slug}`] };
  const size = pl.sizes.find((s) => s.size === offer.size)!;
  if (!ctx.mapping || ctx.mapping.productSlug !== line.productSlug) p.push('no Gelato mapping for this product');
  else {
    if (!ctx.mapping.enabled) p.push('Gelato mapping disabled');
    if (ctx.mapping.productUid !== size.productUid) p.push('Gelato UID differs from the verified product line UID');
  }
  const m = line.channel === 'etsy' ? etsyMargin(line.unitPriceCents, size) : websiteMargin(line.unitPriceCents, size);
  if (line.channel !== 'sample' && m.status === 'refused') p.push(`margin ${(m.margin * 100).toFixed(1)} % is below the floor at current costs`);
  if (!ctx.approval) p.push(isPersonalized(v.design) ? 'proof not approved by the owner' : 'production file not approved');

  let file: Uint8Array | undefined;
  let sha: string | undefined;
  if (isPersonalized(v.design)) {
    const schema = engineByRef(v.design.engine)?.schema(v.design.config) ?? [];
    const norm = normalizeValues(schema, line.personalization);
    if (!norm.ok) p.push(`personalization invalid: ${norm.errors.map((e) => `${e.field}:${e.code}`).join(', ')}`);
    else {
      const b = await renderSize(v.design, offer.size, norm.value, ctx.build);
      if (!b.ok || !b.pdf) p.push(`render failed: ${b.issues.map((i) => i.code).join(', ') || b.fileCheck?.problems.join(', ')}`);
      else { file = b.pdf.bytes; sha = b.pdf.sha256; }
    }
  } else if (!ctx.staticFile) p.push('approved production file missing from storage');
  else { file = ctx.staticFile; sha = await ctx.sha256(ctx.staticFile); }
  if (sha && ctx.approval && sha !== ctx.approval.fileSha256) p.push('print file differs from the approved file');
  return p.length ? { ok: false, problems: p } : { ok: true, problems: [], productUid: size.productUid, fileSha256: sha, file };
}

export interface Ledger {
  /** Atomically inserts (channel, externalRef) in state 'claimed'. false = someone already did. */
  claim(line: OrderLine, fileSha256: string, by: string): Promise<boolean>;
  finish(line: OrderLine, result: { state: 'drafted' | 'failed' | 'uncertain'; gelatoOrderId?: string; code?: string }): Promise<void>;
}
export interface SubmitDeps {
  ledger: Ledger;
  /** Stores the file privately and returns a short-lived signed URL for Gelato only (never logged). */
  storeAndSign(line: OrderLine, bytes: Uint8Array, sha256: string): Promise<string>;
  fetch: typeof fetch;
  gelatoKey: string;
}

export type SubmitResult = { state: 'drafted'; gelatoOrderId: string } | { state: 'refused'; problems: string[] } | { state: 'already_claimed' } | { state: 'failed' | 'uncertain'; code: string };

export async function submitDraft(line: OrderLine, plan: DraftPlan, by: string, deps: SubmitDeps): Promise<SubmitResult> {
  if (!plan.ok || !plan.file || !plan.fileSha256 || !plan.productUid || !line.recipient) return { state: 'refused', problems: plan.problems.length ? plan.problems : ['plan incomplete'] };
  // Sign BEFORE the claim: a storage error must not leave a claimed-but-never-sent row.
  const url = await deps.storeAndSign(line, plan.file, plan.fileSha256);
  if (!(await deps.ledger.claim(line, plan.fileSha256, by))) return { state: 'already_claimed' };
  const payload = draftPayload(`omc-${line.channel}-${line.externalRef}`, line.channel, [
    { itemReferenceId: line.externalRef, productUid: plan.productUid, quantity: line.quantity, fileUrl: url },
  ], line.recipient);
  let r: DraftResult;
  try { r = await createDraft(deps.fetch, deps.gelatoKey, payload); } catch { r = { ok: false, uncertain: true, code: 'exception_uncertain' }; }
  if (r.ok) { await deps.ledger.finish(line, { state: 'drafted', gelatoOrderId: r.id }); return { state: 'drafted', gelatoOrderId: r.id }; }
  const state = r.uncertain ? 'uncertain' : 'failed';
  await deps.ledger.finish(line, { state, code: r.code });
  return { state, code: r.code };
}

/** In-memory ledger with the same uniqueness rule as the SQL table (tests, dry runs). */
export function memoryLedger() {
  const rows = new Map<string, { state: string; sha: string; by: string; gelatoOrderId?: string; code?: string }>();
  const key = (l: OrderLine) => `${l.channel}:${l.externalRef}`;
  const ledger: Ledger = {
    async claim(l, sha, by) { if (rows.has(key(l))) return false; rows.set(key(l), { state: 'claimed', sha, by }); return true; },
    async finish(l, r) { const row = rows.get(key(l)); if (!row || row.state !== 'claimed') throw new Error('ledger_not_claimed'); Object.assign(row, r); },
  };
  return { ledger, rows };
}
