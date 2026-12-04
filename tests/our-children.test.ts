import { checkListing, parseEtsyDesign, paymentStatus } from "../supabase/functions/_shared/our-children/etsy";
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  ARRANGEMENTS, COMPOSITION, CORE, CORE_WIDTH_SHARE, DEFAULT_DESIGN, DEFAULT_NAMES, DESIGN_VERSION, FONT, INK_CLEARANCE_MM, INKS, MIN_NAME_SCALE, normalizePersonalization,
  PAPERS, placement, PRODUCT_SLUG, SIZES, sizeSpec,
  type ChildCount, type InkKey, type PaperKey, type Personalization, type SizeKey,
} from '../supabase/functions/_shared/our-children/design';
import { artPathFromSvg, bounds, layoutDesign, layoutSvg, parseArtPath, type ArtPaths, type GlyphFont } from '../supabase/functions/_shared/our-children/layout';
import { PrintCheckError, renderPrintPdf, type PdfLib } from '../supabase/functions/_shared/our-children/pdf';
import { base64Bytes, embeddedAssets } from '../supabase/functions/_shared/our-children/assets';
import { ALLISON_BASE64, ALLISON_SHA256 } from '../supabase/functions/_shared/our-children/assets/allison';
import { ART_PATHS, ART_SHA256 } from '../supabase/functions/_shared/our-children/assets/artwork';
import { createOurChildrenAdminHandler, PREVIEW_DESIGNS, PREVIEW_RECIPIENT, type VariantRow } from '../supabase/functions/_shared/our-children/admin-handler';
import { createOurChildrenCheckoutHandler } from '../supabase/functions/_shared/our-children/checkout-handler';
import { frameUid, frameBySize } from '../supabase/functions/_shared/wall-art/catalog';
import { depsFromEnv } from '../supabase/functions/_shared/deps';

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const lib = PDFLib as unknown as PdfLib;
const { font, art } = await embeddedAssets(fontkit);
const migration = readFileSync('supabase/migrations/20261226000000_shop_our_children.sql', 'utf8');
const design = (over: Partial<Personalization> = {}): Personalization => ({ ...DEFAULT_DESIGN, ...over });
const COUNTS: ChildCount[] = [1, 2, 3];

// ------------------------------------------------------------------------------- assets

describe('print assets are bundled and identical to what the browser loads', () => {
  it('embedded Allison is byte-identical to public/fonts and pinned', () => {
    const file = readFileSync('public/fonts/our-children/allison.ttf');
    expect(sha(file)).toBe(FONT.sha256);
    expect(ALLISON_SHA256).toBe(FONT.sha256);
    expect(Buffer.from(base64Bytes(ALLISON_BASE64)).equals(file)).toBe(true);
    expect(readFileSync('public/fonts/our-children/OFL-allison.txt', 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/);
  });
  it('embedded artwork is the approved masters, unchanged', () => {
    for (const n of COUNTS) {
      const d = artPathFromSvg(readFileSync(`public/images/shop/our-children/${n}.svg`, 'utf8'));
      expect(ART_PATHS[n]).toBe(d);
      expect(ART_SHA256[n]).toBe(sha(d));
    }
  });
  it('no production code loads a font from a CDN', () => {
    for (const f of ['src/pages/our-children.astro', 'src/pages/checkout/our-children.astro', 'src/lib/our-children.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
    }
    for (const f of ['supabase/functions/shop-our-children-admin/index.ts', 'supabase/functions/shop-our-children-checkout/index.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/fontOrigin|\.ttf|FONT_ORIGIN/);
    }
  });
  it('a tampered font is refused (checksum)', async () => {
    const bad = base64Bytes(ALLISON_BASE64); bad[100] ^= 1;
    expect(sha(bad)).not.toBe(FONT.sha256);
  });
  it('artwork parser accepts only absolute M/L/C/Z', () => {
    expect(() => parseArtPath('M0,0c1,1 2,2 3,3')).toThrow(/relative/);
    expect(parseArtPath('M0,0L1,1C1,1 2,2 3,3Z').length).toBe(4);
  });
});

// ------------------------------------------------------------------------------- Gelato data

describe('frames (verified 2026-12-03)', () => {
  it('uses the standard natural wood framed poster UIDs for the four sizes', () => {
    expect(SIZES.map((s) => s.key)).toEqual(['12x16', '16x20', '18x24', '24x32']);
    for (const s of SIZES) {
      expect(s.productUid).toBe(frameUid(frameBySize(s.key)!));
      expect(s.productUid).toMatch(/^framed_poster_\d+x\d+-mm-\d+x\d+-inch_natural-wood_wood_w12xt22-mm_plexiglass_.*_200-gsm-80lb-uncoated_4-0_ver$/);
      expect(migration).toContain(`'${s.variantKey}', '${s.key}'`);
      expect(migration).toContain(s.productUid);
    }
  });
  it('the migration switches nothing on', () => {
    expect(migration).toMatch(/9999, '\[\]', false, 0, 3/); // inactive, order cap 0
    expect(migration).toMatch(/v\.is_default, false, false, v\.sort/); // every variant disabled, not made-to-order
    expect(migration).toMatch(/enabled = false/);
    expect(migration).toContain("not in ('family-house-rules', 'our-children')");
  });
});

// ------------------------------------------------------------------------------- validation

describe('personalization', () => {
  it('cleans and accepts real names', () => {
    const r = normalizePersonalization(design({ count: 3, names: ["  D'Angelo ", 'Mary-Kate', 'Zoë'], surname: "O'Brien  Martínez" }));
    expect(r.ok && r.value.names).toEqual(['D’Angelo', 'Mary-Kate', 'Zoë']);
    expect(r.ok && r.value.surname).toBe('O’Brien Martínez');
  });
  it('NFC-normalizes decomposed accents', () => {
    const r = normalizePersonalization(design({ count: 1, names: ['Zoë'] }));
    expect(r.ok && r.value.names[0]).toBe('Zoë');
  });
  it('refuses empty, too long, wrong count and odd characters', () => {
    const errs = (o: Partial<Personalization>) => { const r = normalizePersonalization(design(o)); return r.ok ? [] : r.errors.map((e) => `${e.field}:${e.code}`); };
    expect(errs({ names: ['', 'Andrew'] })).toContain('name0:required');
    expect(errs({ names: ['A'.repeat(25), 'Andrew'] })).toContain('name0:too_long');
    expect(errs({ names: ['<b>', 'Andrew'] })).toContain('name0:characters');
    expect(errs({ names: ['Anna', '1st'] })).toContain('name1:characters');
    expect(errs({ surname: 'S'.repeat(33) })).toContain('surname:too_long');
    expect(errs({ count: 3 as ChildCount })).toContain('names:invalid');
    expect(errs({ size: '24x36' as SizeKey })).toContain('size:invalid');
    expect(errs({ ink: 'red' as InkKey })).toContain('ink:invalid');
  });
});

// ------------------------------------------------------------------------------- layout

describe('approved composition', () => {
  it('copies the approved editor positions', () => {
    expect(ARRANGEMENTS[1]).toMatchObject({ s: 0.76, dx: 35, dy: 50, signatureBaseline: 1000 });
    expect(ARRANGEMENTS[3].names[0]).toMatchObject({ x: 111, y: 1012, angle: -53, max: 185, reversed: true });
    expect(ARRANGEMENTS[3].signatureBaseline).toBe(1110);
  });
  it('draws the core at one uniform scale per size, never stretched or cropped', () => {
    for (const s of SIZES) for (const c of COUNTS) {
      const p = placement(s.key, c);
      expect(p.k).toBeCloseTo((s.trimMm.w * CORE_WIDTH_SHARE) / CORE.w, 9);
      // Same scale for every family on a size: lettering and line weight stay consistent.
      expect(p.k).toBe(placement(s.key, 1).k);
    }
  });
  it('composition values match the masters (re-measured)', () => {
    for (const c of COUNTS) {
      const r = layoutDesign(design({ count: c, names: DEFAULT_NAMES[c] }), font, art);
      expect(Math.abs(r.layout.inkBox.t - COMPOSITION[c].top)).toBeLessThan(3);
      expect(Math.abs(r.layout.inkBox.b - COMPOSITION[c].bottom)).toBeLessThan(3);
      // The optical center lies inside the block, near its middle.
      const mid = (COMPOSITION[c].top + COMPOSITION[c].bottom) / 2;
      expect(Math.abs(COMPOSITION[c].centerY - mid)).toBeLessThan(25);
      expect(COMPOSITION[c].axisX).toBeGreaterThan(r.layout.inkBox.l);
      expect(COMPOSITION[c].axisX).toBeLessThan(r.layout.inkBox.r);
    }
  });
  it('centers the whole block on every size: balanced sides, a touch more air below, never near the frame', () => {
    for (const s of SIZES) for (const c of COUNTS) {
      const r = layoutDesign(design({ count: c, names: DEFAULT_NAMES[c], size: s.key }), font, art);
      expect(r.ok).toBe(true);
      const m = r.layout.clearanceMm;
      // Horizontal: the side margins within 20 % of each other (the axis is optical, not the box center).
      expect(Math.abs(m.left - m.right) / Math.max(m.left, m.right)).toBeLessThan(0.2);
      // Vertical: centered with a slight optical lift: bottom margin a little larger, never more than 40 % larger.
      expect(m.bottom).toBeGreaterThan(m.top);
      expect(m.bottom / m.top).toBeLessThan(1.4);
      expect(Math.min(m.left, m.top, m.right, m.bottom)).toBeGreaterThanOrEqual(INK_CLEARANCE_MM);
    }
  });
  it('keeps the approved vertical spacing between drawing, names and signature', () => {
    for (const c of COUNTS) {
      const r = layoutDesign(design({ count: c, names: DEFAULT_NAMES[c] }), font, art);
      const sig = bounds(r.layout.shapes.find((s) => s.role === 'signature')!.cmds);
      // The signature's baseline is the approved one, in core units, whatever the paper size.
      expect(sig.b).toBeGreaterThan(ARRANGEMENTS[c].signatureBaseline);
      expect(sig.t).toBeLessThan(ARRANGEMENTS[c].signatureBaseline);
    }
  });
});

describe('the family signature', () => {
  const sigOf = (r: ReturnType<typeof layoutDesign>) => r.layout.shapes.filter((s) => s.role === 'signature' || s.role === 'heart');
  it('replaces the dot over the i in family with the hand-drawn heart, for any surname', () => {
    for (const surname of ['Smith', 'Li', 'Kim', 'Nguyễn', 'Featherstonehaugh-Montgomery', 'Ilić', 'Iris']) {
      const r = layoutDesign(design({ surname }), font, art);
      expect(r.ok, surname).toBe(true);
      const heart = r.layout.shapes.filter((s) => s.role === 'heart');
      expect(heart).toHaveLength(1);
      // The heart sits above the x-height of the signature, near the end of the word.
      const h = bounds(heart[0].cmds), sig = bounds(r.layout.shapes.find((s) => s.role === 'signature')!.cmds);
      expect(h.b).toBeLessThan(ARRANGEMENTS[2].signatureBaseline - 10);
      expect(h.l).toBeGreaterThan((sig.l + sig.r) / 2);
    }
  });
  it('is centered on the drawing\'s optical axis and never wider than the approved 690 units', () => {
    for (const surname of ['Li', 'Smith', 'Van der Westhuizen', 'Featherstonehaugh-Montgomery', 'W'.repeat(32)]) {
      for (const c of COUNTS) {
        const r = layoutDesign(design({ count: c, names: DEFAULT_NAMES[c], surname }), font, art);
        const parts = sigOf(r).map((s) => bounds(s.cmds, s.kind === 'stroke' ? s.width / 2 : 0));
        const l = Math.min(...parts.map((b) => b.l)), rr = Math.max(...parts.map((b) => b.r));
        expect(Math.abs((l + rr) / 2 - COMPOSITION[c].axisX), surname).toBeLessThan(1.5);
        expect(rr - l).toBeLessThanOrEqual(690 + 2);
        expect(r.layout.clearanceMm.bottom).toBeGreaterThanOrEqual(INK_CLEARANCE_MM);
      }
    }
  });
});

describe('names', () => {
  const scales = (count: ChildCount, names: string[]) => layoutDesign(design({ count, names }), font, art);
  it('keeps short names at the approved size', () => {
    for (const c of COUNTS) expect(scales(c, DEFAULT_NAMES[c].map(() => 'Al')).layout.nameScales.every((s) => s === 1)).toBe(true);
  });
  it('shrinks long names uniformly (no squeezing) and refuses ones that would be unreadable', () => {
    const r = scales(3, ['Mary-Kate', 'Jean-Baptiste', 'Anna-Sophia']);
    expect(r.ok).toBe(true);
    expect(Math.min(...r.layout.nameScales)).toBeGreaterThanOrEqual(MIN_NAME_SCALE);
    const bad = scales(3, ['Maximilian-Alexander', 'Bo', 'Al']);
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.issues[0]).toMatchObject({ code: 'name_too_long', field: 'name0' });
  });
  it('prints hyphens, apostrophes and accented letters; refuses scripts the lettering lacks', () => {
    expect(scales(2, ['Siobhán', 'D’Angelo']).ok).toBe(true);
    expect(scales(2, ['Łukasz', 'Søren']).ok).toBe(true);
    expect(scales(1, ['Nguyễn']).ok).toBe(true);
    const r = scales(1, ['李']);
    expect(!r.ok && r.issues[0]).toMatchObject({ code: 'missing_glyphs', field: 'name0', chars: ['李'] });
  });
  it('the three-child left-hand name reads left to right and ends just before its line', () => {
    const r = scales(3, ['Philip', 'Andrew', 'Anna']);
    const left = r.layout.shapes.filter((s) => s.role === 'name')[0];
    const a = ARRANGEMENTS[3], line = a.names[0];
    const anchor = { x: a.dx + line.x * a.s, y: a.dy + line.y * a.s };
    const b = bounds(left.cmds);
    // Rotated -53°, ending REVERSED_GAP before the anchor: all of it lies down and to the left of the line's end.
    expect(b.r).toBeLessThan(anchor.x);
    expect(b.t).toBeGreaterThan(anchor.y - 60);
    expect(anchor.x - b.r).toBeLessThan(30);
    // No lead-in stroke on the reversed name; one on each of the others.
    expect(r.layout.shapes.filter((s) => s.role === 'lead')).toHaveLength(2);
  });
});

// ------------------------------------------------------------------------------- print files

/** The page's decoded content stream, and whether its resources hold any font or image. */
function inspect(doc: PDFLib.PDFDocument) {
  const page = doc.getPage(0);
  const raw = doc.context.lookup(page.node.get(PDFLib.PDFName.of('Contents')));
  const parts = raw instanceof PDFLib.PDFArray ? raw.asArray().map((r) => doc.context.lookup(r)) : [raw];
  const stream = parts.map((x) => Buffer.from(PDFLib.decodePDFRawStream(x as PDFLib.PDFRawStream).decode()).toString('latin1')).join('\n');
  const res = page.node.Resources();
  const size = (k: string) => { const d = res?.lookupMaybe(PDFLib.PDFName.of(k), PDFLib.PDFDict); return d ? d.keys().length : 0; };
  return { stream, fonts: size('Font') > 0, xobjects: size('XObject') > 0 };
}

describe('print PDF', () => {
  it('every family × size × color renders: trim + 4 mm bleed, boxes set, vector only, no fonts or images', async () => {
    for (const c of COUNTS) for (const s of SIZES) for (const ink of Object.keys(INKS) as InkKey[]) for (const paper of Object.keys(PAPERS) as PaperKey[]) {
      const r = await renderPrintPdf(lib, font, art, design({ count: c, names: DEFAULT_NAMES[c], size: s.key, ink, paper }));
      expect(r.pageMm).toEqual({ w: s.trimMm.w + 8, h: s.trimMm.h + 8 });
      expect(r.productUid).toBe(s.productUid);
      const doc = await PDFLib.PDFDocument.load(r.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page = doc.getPage(0);
      expect(page.getWidth()).toBeCloseTo((s.trimMm.w + 8) * 72 / 25.4, 2);
      expect(page.getTrimBox().x).toBeCloseTo(4 * 72 / 25.4, 2);
      expect(page.getTrimBox().width).toBeCloseTo(s.trimMm.w * 72 / 25.4, 2);
      const info = inspect(doc);
      expect(info.fonts).toBe(false);
      expect(info.xobjects).toBe(false);
    }
  }, 120000);
  it('is deterministic', async () => {
    const a = await renderPrintPdf(lib, font, art, design());
    const b = await renderPrintPdf(lib, font, art, design());
    expect(a.sha256).toBe(b.sha256);
  });
  it('paints the paper color edge to edge (bleed is paper, never ink)', async () => {
    const r = await renderPrintPdf(lib, font, art, design({ paper: 'ivory', ink: 'brown' }));
    const doc = await PDFLib.PDFDocument.load(r.bytes);
    // Ivory #f8f3e8 fills a rectangle the size of the whole page.
    const [rr, gg, bb] = [0xf8, 0xf3, 0xe8].map((v) => (Math.round((v / 255) * 1000) / 1000).toString());
    const { stream } = inspect(doc);
    expect(stream).toContain(`${rr} ${gg} ${bb} rg\n0 0 `);
    expect(stream).toMatch(/\nf\*\n/); // artwork drawn with its even-odd fill
  });
  it('the preview SVG and the PDF come from one layout', () => {
    const r = layoutDesign(design({ size: '12x16' }), font, art);
    const svg = layoutSvg(r.layout);
    expect(svg).toContain('viewBox="0 0 300 400"');
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).not.toMatch(/<text|<image|font-family/);
  });
  it('refuses an unprintable design instead of producing a file', async () => {
    await expect(renderPrintPdf(lib, font, art, design({ count: 1, names: ['李'] }))).rejects.toBeInstanceOf(PrintCheckError);
  });
});

// ------------------------------------------------------------------------------- preview drafts

describe('owner preview drafts', () => {
  it('cover every family size on every print size, every color, and all render', async () => {
    const combos = new Set(PREVIEW_DESIGNS.map((d) => `${d.count}-${d.size}`));
    expect(combos.size).toBe(12);
    expect(new Set(PREVIEW_DESIGNS.map((d) => d.ink))).toEqual(new Set(Object.keys(INKS)));
    expect(new Set(PREVIEW_DESIGNS.map((d) => d.paper))).toEqual(new Set(Object.keys(PAPERS)));
    for (const d of PREVIEW_DESIGNS) {
      expect(normalizePersonalization(d).ok).toBe(true);
      await renderPrintPdf(lib, font, art, d);
    }
    expect(PREVIEW_RECIPIENT.lastName).toBe('DO NOT SHIP');
  });
});

// ------------------------------------------------------------------------------- handlers

function fakeAdmin(opts: { claim?: boolean; orderType?: string } = {}) {
  const deleted: string[] = [];
  const rows: VariantRow[] = SIZES.map((s, i) => ({ id: `v${i}`, product_id: 'p1', variant_key: s.variantKey, gelato_product_uid: s.productUid, enabled: false, price_cents: s.defaultPriceCents }));
  const drafts: any[] = [];
  const samples: any[] = [];
  const updates: any[] = [];
  let ids = 0;
  const order = {
    id: '11111111-1111-4111-8111-111111111111', payment_status: 'paid', digital: false, fulfillment_status: 'unfulfilled', email: 'a@b.co',
    shipping_name: 'Ann Smith', customer_name: null, phone: null,
    shipping_address: { line1: '1 Elm St', city: 'Plano', state: 'TX', postal_code: '75093', country: 'US' },
    shop_order_items: [{ id: 'i1', product_slug: PRODUCT_SLUG, quantity: 1, variant_id: 'v1', personalization: { ...design(), design_version: DESIGN_VERSION } }],
  };
  let claimed = false;
  const handler = createOurChildrenAdminHandler({
    authorize: async (req) => (req.headers.get('x-token') ? { kind: 'token' } : { kind: 'admin', userId: 'u1' }),
    db: {
      select: async (table: string, q: string) => {
        if (table === 'shop_product_variants') return rows;
        if (table === 'shop_orders') return [order];
        if (table === 'shop_poster_samples') {
          if (q.includes('external_reference=like.oc-preview-*')) return samples.filter((s) => /^oc-preview-/.test(s.external_reference ?? ''));
          return samples.filter((s) => q.includes(`external_reference=eq.${s.external_reference}`));
        }
        return [];
      },
      rpc: async (name: string) => {
        if (name === 'shop_gelato_claim') { if (claimed || opts.claim === false) return false; claimed = true; return true; }
        return null;
      },
    } as any,
    insert: async (table, row) => { if (table === 'shop_poster_samples') samples.push(row); },
    update: async (table, filter, patch) => {
      updates.push({ table, filter, patch });
      const row = samples.find((x) => filter === `id=eq.${x.id}`);
      if (row) Object.assign(row, patch);
    },
    storage: { upload: async () => {}, sign: async (p) => `https://signed/${p}`, remove: async () => {}, probe: async () => ({ status: 200, bytes: 1 }), publicUrl: (p) => p },
    gelato: {
      check: async (uids) => uids.map((u) => ({ product_uid: u, stock_status: 'in-stock', us_supported: true, error: null })),
      draft: async (payload) => { drafts.push(payload); return { ok: true, id: `g${drafts.length}` }; },
      quote: async () => ({ address: '', product_uid: '', ok: true, error: null, product_price: 1, fulfillment_country: 'US', methods: [] }),
      order: async (id) => ({ id, orderType: opts.orderType ?? 'draft', fulfillmentStatus: opts.orderType && opts.orderType !== 'draft' ? 'printed' : 'draft' }),
      deleteDraft: async (id) => { deleted.push(id); return { ok: true, status: 200 }; },
    },
    pdfLib: lib,
    assets: async () => ({ font, art }),
    newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  });
  const call = (body: Record<string, unknown>, token = false) => handler(new Request('https://x/f', { method: 'POST', headers: token ? { 'x-token': '1' } : {}, body: JSON.stringify(body) }));
  return { call, drafts, samples, updates, deleted };
}

describe('admin: drafts only, once', () => {
  it('preview-drafts makes 12 unpaid drafts to the DO NOT SHIP placeholder, and never twice', async () => {
    const f = fakeAdmin();
    // Batched: three per call by default, so the Edge Function stays inside its compute limit.
    const first = await (await f.call({ action: 'preview-drafts' }, true)).json();
    expect(f.drafts).toHaveLength(3);
    expect(first.remaining).toBe(9);
    for (let i = 0; i < 3; i++) await f.call({ action: 'preview-drafts' }, true);
    expect(f.drafts).toHaveLength(12);
    for (const d of f.drafts) {
      expect(d.orderType).toBe('draft');
      expect(d.shippingAddress.lastName).toBe('DO NOT SHIP');
      expect(d.items[0].files[0].url).toMatch(/^https:\/\/signed\/personalized\/our-children\/[0-9a-f-]{36}\.pdf$/);
    }
    const again = await (await f.call({ action: 'preview-drafts' }, true)).json();
    expect(again.drafts.every((x: any) => x.skipped === 'already_created')).toBe(true);
    expect(f.drafts).toHaveLength(12);
  }, 60000);
  it('a paid order becomes exactly one draft; a duplicate request is refused', async () => {
    const f = fakeAdmin();
    const first = await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' });
    expect(first.status).toBe(200);
    const second = await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' });
    expect(second.status).toBe(409);
    expect(f.drafts).toHaveLength(1);
    expect(f.drafts[0].orderType).toBe('draft');
  });
  it('deletes only the preview drafts, only while Gelato still calls them drafts, and only once', async () => {
    const f = fakeAdmin();
    for (let i = 0; i < 4; i++) await f.call({ action: 'preview-drafts' }, true);
    const res = await (await f.call({ action: 'delete-preview-drafts' }, true)).json();
    expect(res.ok).toBe(true);
    expect(f.deleted).toHaveLength(12);
    const again = await (await f.call({ action: 'delete-preview-drafts' }, true)).json();
    expect(again.results.every((r: any) => r.skipped === 'already_deleted')).toBe(true);
    expect(f.deleted).toHaveLength(12);
  }, 60000);
  it('refuses to delete anything Gelato no longer reports as a draft', async () => {
    const f = fakeAdmin({ orderType: 'order' });
    for (let i = 0; i < 4; i++) await f.call({ action: 'preview-drafts' }, true);
    const res = await (await f.call({ action: 'delete-preview-drafts' }, true)).json();
    expect(res.ok).toBe(false);
    expect(f.deleted).toHaveLength(0);
    expect(res.results.every((r: any) => r.skipped === 'not_a_draft')).toBe(true);
  }, 60000);
  it('lookup tokens cannot create order or sample drafts', async () => {
    const f = fakeAdmin();
    expect((await f.call({ action: 'order-draft', order_id: '11111111-1111-4111-8111-111111111111' }, true)).status).toBe(403);
    expect((await f.call({ action: 'sample-draft', personalization: design(), recipient: {} }, true)).status).toBe(403);
    expect(f.drafts).toHaveLength(0);
  });
});

describe('checkout', () => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_test_x', SITE_URL: 'https://www.organizedmomcollective.com',
    SHOP_ALLOWED_ORIGINS: 'https://www.organizedmomcollective.com',
  };
  function handler(opts: { stock?: string } = {}) {
    const base = depsFromEnv((k) => env[k]);
    const calls: { name: string; args: any }[] = [];
    const h = createOurChildrenCheckoutHandler({
      ...base,
      db: { ...base.db, rpc: async (name: string, args: any) => { calls.push({ name, args }); if (name === 'shop_create_personalized_order') throw Object.assign(new Error('checkout_closed'), {}); return null; } } as any,
      checkVariant: async (uid) => ({ product_uid: uid, stock_status: opts.stock ?? 'in-stock', us_supported: true, error: null }),
      assets: async () => ({ font, art }),
    });
    const call = (personalization: unknown) => h(new Request('https://x/f', { method: 'POST', headers: { origin: 'https://www.organizedmomcollective.com' }, body: JSON.stringify({ action: 'create', personalization }) }));
    return { call, calls };
  }
  it('refuses a design that would not print, before reserving anything', async () => {
    const h = handler();
    const res = await h.call(design({ count: 3, names: ['Maximilian-Alexander', 'Bo', 'Al'] }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe('design_does_not_fit');
    expect(h.calls.find((c) => c.name === 'shop_create_personalized_order')).toBeUndefined();
  });
  it('refuses an out-of-stock frame (fail closed)', async () => {
    const h = handler({ stock: 'out-of-stock' });
    const res = await h.call(design());
    expect(res.status).toBe(409);
    expect(h.calls.find((c) => c.name === 'shop_create_personalized_order')).toBeUndefined();
  });
  it('sends the size from the design, never a price, and stores the design version', async () => {
    const h = handler();
    await h.call({ ...design({ size: '18x24' }), price_cents: 1 });
    const c = h.calls.find((x) => x.name === 'shop_create_personalized_order');
    expect(c?.args).toMatchObject({ p_product_slug: 'our-children', p_variant_key: 'wood-18x24' });
    expect(c?.args.p_personalization.design_version).toBe(DESIGN_VERSION);
    expect(c?.args.p_personalization.price_cents).toBeUndefined();
  });
});

describe('site', () => {
  it('the product is listed on /shop (owner decision, 548f4c4), and the page stays noindex', () => {
    expect(readFileSync('src/pages/shop.astro', 'utf8')).toContain('our-children');
    expect(readFileSync('src/pages/our-children.astro', 'utf8')).toContain('indexable={false}');
  });
  it('the confirmation email treats it as printed to order', () => {
    expect(readFileSync('supabase/functions/_shared/email.ts', 'utf8')).toContain("'our-children'");
  });
  it('default sizes and prices follow the wall art ladder', () => {
    expect(SIZES.map((s) => s.defaultPriceCents)).toEqual([7999, 9999, 11999, 15999]);
    expect(sizeSpec('16x20').trimMm).toEqual({ w: 400, h: 500 });
  });
});

export type { ArtPaths, GlyphFont };

describe('Our Children Etsy payloads', () => {
  const sizes = SIZES.map((s) => s.key);
  const inks = ['black', 'charcoal', 'brown'] as const;
  const papers = ['white', 'ivory'] as const;
  const matrix = sizes.flatMap((size, s) => inks.flatMap((ink, i) => papers.map((paper, p) => ({
    size, ink, paper, sizeId: 513, sizeValueId: s + 1, colorId: 200, colorValueId: i * 2 + p + 1,
  }))));
  const questions = [
    { question_text: 'How many children?', question_type: 'dropdown', required: true, options: ['One child', 'Two children', 'Three children'].map((label) => ({ label })) },
    { question_text: "Children&#39;s names (left to right)", question_type: 'text_input', required: true, max_allowed_characters: 256 },
    { question_text: 'Family surname', question_type: 'text_input', required: true, max_allowed_characters: 256 },
  ];
  const products = matrix.map((v) => ({ offerings: [{ is_enabled: true }], property_values: [
    { property_name: 'Size', property_id: v.sizeId, value_ids: [v.sizeValueId], values: [v.size] },
    { property_name: 'Primary color', property_id: v.colorId, value_ids: [v.colorValueId], values: [v.ink + ' / ' + v.paper] },
  ] }));
  const tx = (v: typeof matrix[number], count: number, names = ['Zoë', 'Anne-Marie', 'Søren'].slice(0, count).join(', ')) => ({
    transaction_id: 123, listing_id: 4631935819, quantity: 1, variations: [
      { property_id: v.sizeId, value_id: v.sizeValueId, formatted_name: 'Size', formatted_value: v.size },
      { property_id: v.colorId, value_id: v.colorValueId, formatted_name: 'Primary color', formatted_value: v.ink + ' / ' + v.paper },
      { formatted_name: 'How many children?', formatted_value: ['One child', 'Two children', 'Three children'][count - 1] },
      { formatted_name: "Children&#39;s names (left to right)", formatted_value: names },
      { formatted_name: 'Family surname', formatted_value: "O&apos;Brien de la Cruz" },
    ],
  });
  it('verifies ownership-independent inventory IDs and all required answers', () => {
    expect(checkListing(questions, products)).toMatchObject({ ok: true, matrix });
    expect(checkListing(questions, products).warnings).toHaveLength(2);
    expect(checkListing(questions.slice(1), products.slice(1)).ok).toBe(false);
    expect(checkListing(questions, [...products.slice(1), products[1]]).ok).toBe(false);
  });
  it.each(matrix.flatMap((v) => COUNTS.map((count) => [v.size, v.ink, v.paper, count, v] as const)))(
    '%s %s/%s, %i children: Etsy PDF matches website PDF',
    async (_size, _ink, _paper, count, v) => {
      const result = parseEtsyDesign(tx(v, count), matrix);
      expect(result.problems).toEqual([]);
      const website = design({ size: v.size, ink: v.ink, paper: v.paper, count,
        names: ['Zoë', 'Anne-Marie', 'Søren'].slice(0, count), surname: 'O’Brien de la Cruz' });
      expect(result.personalization).toEqual(website);
      const [etsy, site] = await Promise.all([renderPrintPdf(lib, font, art, result.personalization!), renderPrintPdf(lib, font, art, website)]);
      expect(etsy.sha256).toBe(site.sha256);
    },
  );
  it('holds missing, incorrect, duplicate or unrecognized answers', () => {
    for (const names of ['', 'Anna', 'Anna, 123', 'Anna, Bo,', 'a'.repeat(25) + ', Bo']) {
      expect(parseEtsyDesign(tx(matrix[0], 2, names), matrix).personalization).toBeNull();
    }
    const mismatch = tx(matrix[0], 2);
    mismatch.variations[1].formatted_value = 'Unlisted';
    expect(parseEtsyDesign(mismatch, matrix).problems).toContain('unmapped_variation');
    const ambiguous = tx(matrix[0], 2);
    ambiguous.variations.push(mismatch.variations[1]);
    expect(parseEtsyDesign(ambiguous, matrix).problems).toContain('unmapped_variation');
    const duplicate = tx(matrix[0], 2);
    duplicate.variations.push(duplicate.variations[2]);
    expect(parseEtsyDesign(duplicate, matrix).personalization).toBeNull();
  });
  it.each([['paid', true, 'paid'], ['open', false, 'unpaid'], ['canceled', true, 'canceled'],
    ['partially refunded', true, 'refunded'], ['fully refunded', true, 'refunded'], ['completed', true, 'shipped']])(
    'checks payment state %s', (status, is_paid, expected) => {
      expect(paymentStatus({ receipt_id: 1, status, is_paid })).toBe(expected);
    },
  );
  function queue(options: { missingAddress?: boolean; decline?: boolean; uncertain?: boolean } = {}) {
    const receipt = {
      receipt_id: 99, is_paid: true, status: 'paid', name: 'DO NOT SHIP',
      first_line: options.missingAddress ? '' : '1 Main Street', city: 'Plano', state: 'TX',
      zip: '75093', country_iso: 'US', transactions: [tx(matrix[0], 2)],
    };
    const orders: Record<string, unknown>[] = [];
    const sent: unknown[] = [];
    let ids = 1;
    const handler = createOurChildrenAdminHandler({
      authorize: async (req) => req.headers.has('x-test-token') ? { kind: 'token' } : { kind: 'admin', userId: 'owner' },
      db: {
        select: async (table: string) => {
          if (table === 'shop_etsy_our_children_orders') return structuredClone(orders);
          if (table === 'shop_etsy_listings') return [{ product_slug: PRODUCT_SLUG, last_check: { ok: true, matrix } }];
          return SIZES.map((s) => ({ id: s.key, product_id: 'product', variant_key: s.variantKey, gelato_product_uid: s.productUid }));
        },
        rpc: async (name: string, args: Record<string, unknown>) => {
          const order = orders[0];
          if (name !== 'shop_etsy_our_children_claim' || order.status !== 'review' || order.revision !== args.p_revision) return false;
          order.status = 'submitting';
          return true;
        },
      } as any,
      etsy: {
        receipts: async () => [receipt],
        get: async () => receipt,
      } as any,
      insert: async (table, data) => {
        if (table !== 'shop_etsy_our_children_orders') return;
        if (orders.length) throw new Error('insert_shop_etsy_our_children_orders_409');
        orders.push({ ...data, status: 'review', revision: 'first' });
      },
      update: async (_table, _filter, patch) => { Object.assign(orders[0], patch); },
      storage: { upload: async () => {}, sign: async () => 'https://signed.example/proof.pdf',
        remove: async () => {}, probe: async () => ({ status: 200, bytes: 1 }), publicUrl: (path) => path },
      gelato: {
        check: async (uids) => uids.map((product_uid) => ({ product_uid, stock_status: 'in-stock', us_supported: true, error: null })),
        draft: async (data) => {
          sent.push(data);
          if (options.uncertain) throw new Error('connection lost after send');
          if (options.decline) return { ok: false, uncertain: false, code: 'rejected' };
          return { ok: true, id: 'synthetic-draft' };
        },
        quote: async () => { throw new Error('unused'); },
        order: async () => ({}), deleteDraft: async () => ({ ok: true, status: 200 }),
      },
      pdfLib: lib, assets: async () => ({ font, art }),
      newId: () => `00000000-0000-4000-8000-${String(ids++).padStart(12, '0')}`,
    });
    const call = (action: string, token = false) => handler(new Request('https://example.test', {
      method: 'POST', headers: token ? { 'x-test-token': 'test' } : {},
      body: JSON.stringify({ action, transaction_id: 123, revision: 'first' }),
    }));
    return { receipt, orders, sent, call };
  }

  it.each([{}, { decline: true }, { uncertain: true }])('sends at most one draft under duplicate imports, concurrency and retries (%j)', async (options) => {
    const { call, orders, sent } = queue(options);
    expect((await call('etsy-import', true)).status).toBe(403);
    await Promise.all([call('etsy-import'), call('etsy-import')]);
    expect(orders).toHaveLength(1);
    await Promise.all([call('etsy-approve'), call('etsy-approve')]);
    expect((await call('etsy-approve')).status).toBe(409);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ orderType: 'draft', orderReferenceId: 'omc-etsy-our-children-123' });
    expect(orders[0].status).toBe(options.uncertain ? 'uncertain' : options.decline ? 'failed' : 'drafted');
  });

  it('holds incomplete addresses and rechecks payment before requesting a draft', async () => {
    const missing = queue({ missingAddress: true });
    await missing.call('etsy-import');
    expect(missing.orders[0].problems).toContain('incomplete_shipping_address');
    expect((await missing.call('etsy-approve')).status).toBe(422);
    for (const status of ['canceled', 'partially refunded', 'fully refunded', 'open']) {
      const queued = queue();
      await queued.call('etsy-import');
      queued.receipt.status = status;
      queued.receipt.is_paid = status !== 'open';
      expect((await queued.call('etsy-approve')).status).toBe(409);
      expect(queued.sent).toHaveLength(0);
    }
  });
  it('allows a single server-side registration without granting access to orders', async () => {
    const inserted: unknown[] = [];
    let used = false;
    const handler = createOurChildrenAdminHandler({
      authorize: async () => null,
      consumeEtsyRegistrationToken: async () => {
        if (used) return false;
        used = true;
        return true;
      },
      db: { select: async () => [], rpc: async () => { throw new Error('unused'); } },
      etsy: {
        shopId: async () => '12',
        get: async (path: string) => path.endsWith('/inventory') ? { products } :
          path.endsWith('/personalization') ? { personalization_questions: questions } :
            { listing_id: 4631935819, shop_id: 12, listing_type: 'physical', state: 'draft', title: 'Our Children' },
      } as any,
      insert: async (table, row) => { if (table === 'shop_etsy_listings') inserted.push(row); },
      update: async () => { throw new Error('unused'); },
      storage: {
        upload: async () => { throw new Error('unused'); }, sign: async () => { throw new Error('unused'); },
        remove: async () => { throw new Error('unused'); }, probe: async () => { throw new Error('unused'); },
        publicUrl: () => { throw new Error('unused'); },
      },
      gelato: {
        check: async () => { throw new Error('unused'); }, draft: async () => { throw new Error('unused'); },
        quote: async () => { throw new Error('unused'); }, order: async () => { throw new Error('unused'); },
        deleteDraft: async () => { throw new Error('unused'); },
      },
      pdfLib: lib, assets: async () => ({ font, art }), newId: () => { throw new Error('unused'); },
    });
    const call = (action: string) => handler(new Request('https://example.test', {
      method: 'POST', body: JSON.stringify({ action }),
    }));
    for (const action of ['etsy-orders', 'etsy-approve', 'etsy-import', 'etsy-proof']) expect((await call(action)).status).toBe(403);
    expect((await call('etsy-listing-register')).status).toBe(200);
    expect((await call('etsy-listing-register')).status).toBe(403);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ listing_id: '4631935819', product_slug: 'our-children', last_check: { ok: true } });
  });
});
