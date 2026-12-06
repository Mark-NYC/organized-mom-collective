// Vector print renderer for the existing /the-perfect-blend/ design.
// Owner proof required: outline bounds differ slightly from browser SVG text bounds.
import { resolveBlendVariant } from './variants.ts';
import { shapeLine, missingGlyphs, capHeightMm, type Scene } from '../studio/scene.ts';
import { transformCmds, bounds, type Cmd, type GlyphFont } from '../studio/geometry.ts';
import { renderScenePdf, type PdfLib } from '../studio/render.ts';

export function parseBlendPersonalization(raw: string) {
  const parts = raw.trim().split(';');
  if (parts.length > 2) throw new Error('blend_ambiguous_personalization');
  const names = parts[0].split(/[,\n]/).map(s => s.trim().normalize('NFC')).filter(Boolean);
  const year = (parts[1] ?? '').trim();
  if (names.length < 2 || names.length > 10 || names.some(n => [...n].length > 20 || !/^[\p{L}\p{M}][\p{L}\p{M} .'’&-]*$/u.test(n))) throw new Error('blend_invalid_names');
  if (year && !/^[12][0-9]{3}$/.test(year)) throw new Error('blend_invalid_year');
  return { names, year };
}

export function buildBlendScene(listingId: string, sku: string, raw: string, fonts: { barokah: GlyphFont; serif: GlyphFont }): Scene {
  const v = resolveBlendVariant(listingId, sku);
  if (!v) throw new Error('blend_unknown_variant');
  const { names, year } = parseBlendPersonalization(raw);
  const { w, h } = v.frontMm;
  const ink = v.color.ink;
  const k = w / 1800;
  const scene: Scene = { trimMm: { w, h }, paper: v.color.paper, shapes: [], texts: [] };
  function place(cmds: Cmd[], text: string, font: GlyphFont, initial: number, maxW: number, maxH: number, y: number, field: string | null, allowSideClip = false) {
    const b = bounds(cmds);
    const factor = Math.min(1, maxW / (b.r - b.l), maxH / (b.b - b.t));
    if (!Number.isFinite(factor) || !cmds.length) throw new Error('blend_empty_outline');
    const s = factor * k;
    const placed = transformCmds(cmds, [s, 0, 0, s, 900*k - (b.l+b.r)/2*s, y*k - (b.t+b.b)/2*s]);
    const box = bounds(placed);
    // Never put lettering into the wrapped sides. Swashes must fit on the front;
    // shrink them rather than reproduce the browser's intentional side clipping.
    if (box.l < 0 || box.r > w || box.t < 0 || box.b > h) throw new Error('blend_ink_outside_front');
    const cap = capHeightMm(font, initial*s);
    if (!allowSideClip && cap < 2.5) throw new Error('blend_text_too_small');
    scene.shapes.push({ kind:'fill', cmds:placed, color:ink, rule:'nonzero', role:'text', ...(field ? {field} : {}) });
    scene.texts.push({field,text,emMm:initial*s,capHeightMm:cap,box,scale:factor});
  }
  function line(font: GlyphFont, text: string, em: number, tracking: number, mw: number, mh: number, y: number, field: string) {
    if (missingGlyphs(font,text).length) throw new Error('blend_missing_glyph');
    place(shapeLine(font,text,em,tracking).cmds,text,font,em,mw,mh,y,field);
  }
  if(year) line(fonts.serif,'ESTABLISHED '+year,43,8/43*1000,1200,40,80,'year');
  const title = 'the perfect blend';
  if (missingGlyphs(fonts.barokah,title).length) throw new Error('blend_missing_glyph');
  const runs = [['t',['salt']],['he perfect blen',undefined],['d',['swsh']]] as const;
  const titleCmds: Cmd[] = [];
  let pen=0;
  for(const [part,features] of runs) {
    const shaped=shapeLine(fonts.barokah,part,1080,0,features ? [...features] : undefined);
    titleCmds.push(...transformCmds(shaped.cmds,[1,0,0,1,pen,0]));
    pen+=shaped.advance;
  }
  place(titleCmds,title,fonts.barokah,1080,1798,348,292,null,true);
  const rows:string[][]=[];
  let row:string[]=[];
  for(const name of names) {
    if(row.length && [...row.join(' · ')+' · '+name].length>74){rows.push(row);row=[];}
    row.push(name.toLocaleUpperCase('en-US'));
  }
  if(row.length) rows.push(row);
  if(rows.length>2){const upper=names.map(n=>n.toLocaleUpperCase('en-US'));const mid=Math.ceil(upper.length/2);rows.splice(0,rows.length,upper.slice(0,mid),upper.slice(mid));}
  rows.forEach((r,i)=>line(fonts.serif,r.join(' · '),55,4/55*1000,1600,44,500+(i-(rows.length-1)/2)*52,'names'));
  return scene;
}

export async function renderBlendPdf(lib: PdfLib, listingId: string, sku: string, raw: string, fonts: {barokah:GlyphFont;serif:GlyphFont}) {
  const v=resolveBlendVariant(listingId,sku);
  if(!v) throw new Error('blend_unknown_variant');
  const scene=buildBlendScene(listingId,sku,raw,fonts);
  // Rotate the entire landscape face clockwise for the existing portrait catalog UID.
  const portrait: Scene = {
    ...scene, trimMm:{w:scene.trimMm.h,h:scene.trimMm.w},
    shapes:scene.shapes.map(s=>({...s,cmds:transformCmds(s.cmds,[0,1,-1,0,scene.trimMm.h,0])})),
    texts:scene.texts.map(t=>({...t,box:{l:scene.trimMm.h-t.box.b,r:scene.trimMm.h-t.box.t,t:t.box.l,b:t.box.r}})),
  };
  const pdf=await renderScenePdf(lib,portrait,v.wrapMm,{title:'The Perfect Blend',subject:sku});
  return {scene,pdf,productUid:v.productUid};
}
