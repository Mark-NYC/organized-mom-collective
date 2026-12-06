import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeAll } from 'vitest';
import * as PDFLib from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { loadStudioFonts, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { BLEND_VARIANTS, LISTING_ID, resolveBlendVariant } from '../supabase/functions/_shared/perfect-blend/variants';
import { parseBlendPersonalization, renderBlendPdf, buildBlendScene } from '../supabase/functions/_shared/perfect-blend/render';
import { sceneInk } from '../supabase/functions/_shared/studio/scene';
let fonts: FontSet;
beforeAll(async () => {
  fonts = await loadStudioFonts(fontkit, async f => new Uint8Array(readFileSync('public'+f)), ['barokah','cormorant-garamond']);
});
const loaded = () => ({barokah:fonts.barokah!,serif:fonts['cormorant-garamond']!});
describe('Perfect Blend canvas fulfillment', () => {
  it('has 20 unique SKUs, four catalog products, and rejects unknown listings and SKUs', () => {
    expect(BLEND_VARIANTS).toHaveLength(20);
    expect(new Set(BLEND_VARIANTS.map(v=>v.sku)).size).toBe(20);
    expect(new Set(BLEND_VARIANTS.map(v=>v.productUid)).size).toBe(4);
    expect(resolveBlendVariant('wrong','TPB-248-S-II')).toBeNull();
    expect(resolveBlendVariant(LISTING_ID,'unknown')).toBeNull();
  });
  it('parses names in order and optional year; rejects ambiguous or invalid input', () => {
    expect(parseBlendPersonalization('James, Sarah, Olivia; 2026')).toEqual({names:['James','Sarah','Olivia'],year:'2026'});
    expect(parseBlendPersonalization('James\nSarah')).toEqual({names:['James','Sarah'],year:''});
    for(const s of ['James','James, Sarah; 26','James, Sarah; 2026; extra','James, 123']) expect(()=>parseBlendPersonalization(s)).toThrow();
  });
  for(const v of BLEND_VARIANTS) {
    it('renders '+v.sku+' with correct portrait sheet, trim and color', async () => {
      const {scene,pdf,productUid}=await renderBlendPdf(PDFLib,LISTING_ID,v.sku,'James, Sarah, Olivia, Noah, Emma; 2026',loaded());
      expect(productUid).toBe(v.productUid);
      expect(scene.paper).toBe(v.color.paper);
      expect(scene.texts.map(t=>t.text)).toEqual(['ESTABLISHED 2026','the perfect blend','JAMES · SARAH · OLIVIA · NOAH · EMMA']);
      const ink=sceneInk(scene)!;
      expect(ink.l).toBeGreaterThanOrEqual(0);
      expect(ink.r).toBeLessThanOrEqual(v.frontMm.w);
      expect(ink.t).toBeGreaterThanOrEqual(0);
      expect(ink.b).toBeLessThanOrEqual(v.frontMm.h);
      const doc=await PDFLib.PDFDocument.load(pdf.bytes);
      expect(doc.getPageCount()).toBe(1);
      const page=doc.getPage(0), trim=page.getTrimBox();
      expect(page.getWidth()*25.4/72).toBeCloseTo(v.catalogSheetMm.w,3);
      expect(page.getHeight()*25.4/72).toBeCloseTo(v.catalogSheetMm.h,3);
      expect(trim.width*25.4/72).toBeCloseTo(v.frontMm.h,3);
      expect(trim.height*25.4/72).toBeCloseTo(v.frontMm.w,3);
    });
  }
  it('preserves name order with ten names and no year',()=>{
    const names=['Robert','Jessica','Jacob','Hannah','Mason','Lily','Jack','Ella','Alexander','Isabella'];
    const scene=buildBlendScene(LISTING_ID,'TPB-248-S-II',names.join(', '),loaded());
    expect(scene.texts.filter(t=>t.field==='names').map(t=>t.text).join(' · ')).toBe(names.join(' · ').toUpperCase());
    expect(scene.texts.some(t=>t.field==='year')).toBe(false);
  });
});
