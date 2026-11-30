/**
 * Generates a Family Values Poster print file and stores it privately. Runtime-neutral: every
 * outside effect is a dependency, so tests run it with fakes (tests/family-values-poster.test.ts)
 * and supabase/functions/shop-family-values-artwork/index.ts wires the real ones.
 *
 * Never returns or logs a file URL or the customer's words; the response carries ids, checksums
 * and dimensions only. Never contacts Gelato: submission stays with the draft-only flow.
 */
import { DESIGN_VERSION, normalizePersonalization, PAIRINGS, type FontKey, type Personalization } from './design.ts';
import { loadFonts, renderPosterPdf, type Fontkit, type PdfLib } from './pdf.ts';

export const ARTWORK_BUCKET = 'gelato-print-files';
export const artworkPath = (id: string) => `personalized/family-values/${id}.pdf`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface Variant { id: string; product_id: string; variant_key: string; gelato_product_uid: string; enabled: boolean }
export interface ArtworkDeps {
  authorized(req: Request): Promise<boolean>;
  pdfLib: PdfLib;
  fontkit: Fontkit;
  fontBytes(key: FontKey): Promise<Uint8Array>;
  findVariant(variantKey: string): Promise<Variant | null>;
  /** Uploads to the private bucket; must refuse to overwrite. */
  upload(path: string, bytes: Uint8Array): Promise<void>;
  insertArtwork(row: Record<string, unknown>): Promise<void>;
  newId(): string;
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function createArtworkHandler(deps: ArtworkDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    try {
      if (!(await deps.authorized(req))) return json({ error: 'unauthorized_or_forbidden' }, 403);
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || body.action !== 'render') return json({ error: 'invalid_action' }, 400);
      const orderItemId = body.order_item_id;
      if (orderItemId !== undefined && (typeof orderItemId !== 'string' || !UUID.test(orderItemId)))
        return json({ error: 'invalid_order_item_id' }, 400);
      const parsed = normalizePersonalization(body.personalization);
      if (!parsed.ok) return json({ error: 'invalid_personalization', details: parsed.errors }, 422);
      const p: Personalization = parsed.value;

      const variant = await deps.findVariant(`${p.size}-${p.hanger}`);
      if (!variant) return json({ error: 'unmapped_variant' }, 422);

      const pairing = PAIRINGS.find((x) => x.id === p.pairing)!;
      const fonts = await loadFonts(deps.fontkit, deps.fontBytes, [pairing.script, pairing.secondary]);
      const rendered = await renderPosterPdf(deps.pdfLib, fonts, p);

      const id = deps.newId();
      if (!UUID.test(id)) throw new Error('bad_artwork_id');
      const path = artworkPath(id);
      await deps.upload(path, rendered.bytes);
      await deps.insertArtwork({
        id, product_id: variant.product_id, variant_id: variant.id, order_item_id: orderItemId ?? null,
        personalization: p, design_version: DESIGN_VERSION, storage_object_path: path,
        sha256: rendered.sha256, byte_size: rendered.bytes.length, page_mm: rendered.pageMm,
      });
      return json({
        ok: true, artwork_id: id, design_version: DESIGN_VERSION, sha256: rendered.sha256, byte_size: rendered.bytes.length,
        page_mm: rendered.pageMm, trim_mm: rendered.trimMm, bleed_mm: rendered.bleedMm,
        variant_key: variant.variant_key, variant_enabled: variant.enabled,
        // What a draft order line would carry. The file URL is signed only at submission time.
        gelato_item_preview: { productUid: variant.gelato_product_uid, quantity: 1, files: [{ type: 'default', url: '<signed at draft submission>' }] },
      });
    } catch (e) {
      console.error('family values artwork failed', (e as Error).message);
      return json({ error: 'server_error' }, 500);
    }
  };
}
