// Gemini Listing Image Studio: the plan is generated from the product itself, every prompt stands alone, and no
// prompt ever advertises a size, frame or option that isn't on sale.
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import fontkit from '@pdf-lib/fontkit';
import { loadStudioFonts, FONT_KEYS, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import { lineById } from '../supabase/functions/_shared/studio/products';
import { exampleValues, normalizeValues } from '../supabase/functions/_shared/studio/personalization';
import type { DesignRecord } from '../supabase/functions/_shared/studio/design';
import { CANVAS, GEMINI_SLOTS, imageInfo, imagePlan, mediaStatus, reviewComplete, sceneTexts, type MediaRow } from '../supabase/functions/_shared/studio/image-plan';

let fonts: FontSet;
beforeAll(async () => { fonts = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)), FONT_KEYS); });
const seeds = readdirSync('design/studio/designs').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`design/studio/designs/${f}`, 'utf8')) as DesignRecord);

function planFor(d: DesignRecord) {
  const engine = engineByRef(d.engine)!, line = lineById(d.line)!;
  const schema = engine.schema(d.config);
  const examples = exampleValues(schema);
  const sizes = d.offers.filter((o) => o.offered).map((o) => o.size);
  const size = line.sizes.find((s) => s.size === (['18x24', '16x20'].find((x) => sizes.includes(x)) ?? sizes[Math.floor((sizes.length - 1) / 2)]))!;
  const r = engine.render(d.config, examples, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
  return { plan: r.scene ? imagePlan(d, schema, r.scene, examples) : null, scene: r.scene, schema, examples, line };
}

describe('image plan', () => {
  it('covers real designs: every seed without licensed artwork renders a plan', () => {
    const rendered = seeds.filter((d) => planFor(d).plan);
    expect(rendered.length).toBeGreaterThanOrEqual(4);
    for (const d of seeds.filter((x) => !rendered.includes(x))) expect(JSON.stringify(d.config), d.slug).toMatch(/"asset"|"artwork"|"art"/);
  });
  for (const d of seeds) {
    it(`${d.slug}: ten self-contained prompts that only show what is on sale`, () => {
      const { plan, scene, schema, line } = planFor(d);
      if (!plan || !scene) return; // seeds that need licensed artwork can't render without it; covered by the engine tests
      expect(plan.slots.map((s) => s.slot)).toEqual(GEMINI_SLOTS);
      const offered = line.sizes.filter((s) => d.offers.some((o) => o.offered && o.size === s.size));
      const notOffered = line.sizes.filter((s) => !offered.includes(s));
      for (const s of plan.slots) {
        // Self-contained: product, frame spec, the files to attach, exact text, colours, canvas and safe square.
        expect(s.prompt, s.slot).toMatch(/natural light wood/);
        expect(s.prompt, s.slot).toMatch(/12 mm \(1\/2 in\) face/);
        expect(s.prompt, s.slot).toMatch(/No mat/);
        expect(s.prompt, s.slot).toContain(`${CANVAS.w} × ${CANVAS.h} px`);
        expect(s.prompt, s.slot).toContain('2400 × 2400 px square');
        for (const id of s.references) expect(s.prompt, `${s.slot} names ${id}`).toContain(plan.references.find((r) => r.id === id)!.file);
        if (!s.references.some((r) => r.startsWith('option-'))) for (const t of sceneTexts(scene)) expect(s.prompt, s.slot).toContain(`"${t}"`);
        expect(s.prompt, s.slot).toContain(scene.paper.toLowerCase());
        expect(s.prompt, s.slot).toMatch(/hanging wire, hooks/);
        // Never a size that isn't on sale.
        for (const n of notOffered) expect(s.prompt, `${s.slot} must not mention ${n.label}`).not.toContain(n.label);
        expect(s.alt.length).toBeGreaterThan(10);
        expect(s.alt.length).toBeLessThanOrEqual(250);
      }
      // Personalization: the labels buyers type, or a plain "made to order" image when nothing is personal.
      const personal = schema.filter((f) => f.type !== 'choice');
      const p = plan.slots.find((s) => s.slot === 'personalization')!;
      for (const f of personal) expect(p.prompt).toContain(`"${f.label}"`);
      // Option references are real, valid personalizations of the same design.
      for (const ref of plan.references.filter((r) => r.values)) expect(normalizeValues(schema, ref.values).ok, ref.id).toBe(true);
      // Size comparison names exactly the sizes on sale.
      const sc = plan.slots.find((s) => s.slot === 'size-comparison')!;
      for (const s of offered) expect(sc.prompt).toContain(s.label);
    });
  }
});

describe('image measurement and readiness', () => {
  it('reads PNG, JPEG and WebP headers', () => {
    const png = new Uint8Array(32); png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); new DataView(png.buffer).setUint32(16, 3000); new DataView(png.buffer).setUint32(20, 2400);
    expect(imageInfo(png)).toEqual({ type: 'image/png', w: 3000, h: 2400 });
    const jpg = new Uint8Array(40); jpg.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 0x09, 0x60, 0x0b, 0xb8]);
    expect(imageInfo(jpg)).toEqual({ type: 'image/jpeg', w: 3000, h: 2400 });
    const webp = new Uint8Array(40); webp.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0); webp.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    webp.set([(3000 - 1) & 255, (3000 - 1) >> 8, 0, (2400 - 1) & 255, (2400 - 1) >> 8, 0], 24);
    expect(imageInfo(webp)).toEqual({ type: 'image/webp', w: 3000, h: 2400 });
    expect(imageInfo(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('a review is complete only with every item of the slot’s own checklist', () => {
    expect(reviewComplete('hero', { real_unedited: true, matches_product: true, crop_safe: true, quality: true })).toBe(false);
    expect(reviewComplete('real-photo', { real_unedited: true, matches_product: true, crop_safe: true, quality: true })).toBe(true);
    expect(reviewComplete('real-photo', { real_unedited: 'yes', matches_product: true, crop_safe: true, quality: true })).toBe(false);
  });

  it('an Etsy draft needs the hero and five images; publishing needs a real photo and six', () => {
    const row = (slot: MediaRow['slot'], status: MediaRow['status'] = 'approved', rank: number | null = null): MediaRow => ({ id: slot, slot, source: slot === 'real-photo' ? 'real_photo' : 'gemini', status, rank });
    const five = [row('hero', 'approved', 1), row('entryway', 'approved', 2), row('closeup', 'approved', 3), row('gifting', 'approved', 4), row('options', 'approved', 5)];
    const draft = mediaStatus(five);
    expect(draft.draftReady).toBe(true);
    expect(draft.etsyReady).toBe(false);
    expect(draft.publishBlockers).toEqual(['no approved real photo of the actual print (Etsy requires one unedited photo before publishing)', 'only 5 approved images (at least 6, including hero and real photo, to publish)']);
    expect(mediaStatus(five.slice(1)).problems).toEqual(['hero image not approved', 'only 4 approved images (at least 5 for a draft)']);
    const ready = mediaStatus([...five, row('real-photo', 'approved', 6), row('frame-detail', 'pending')]);
    expect(ready.etsyReady).toBe(true);
    expect(ready.bySlot['frame-detail']).toEqual({ approved: false, pending: 1, uploaded: 1 });
    expect(ready.ordered).toEqual(['hero', 'entryway', 'closeup', 'gifting', 'options', 'real-photo']);
  });
});
