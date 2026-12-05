/**
 * Listing imagery from the EXACT artwork. Every image embeds the design's own Scene (the vector shapes that
 * print), drawn at one uniform scale inside an accurate frame: 12 mm natural wood face, the ~5 mm rebate
 * covering the paper edge, no mat. Nothing is redrawn, re-typed, stretched or approximated by AI.
 *
 * Two kinds of template:
 *  - Programmatic (original, no license needed): frame front, corner close-up, to-scale size comparison,
 *    frame finish, personalization steps, square thumbnail, Pinterest pin, Etsy 3000 × 2400.
 *  - Photo scenes: a commercially licensed or original room photo with a measured, square-on frame
 *    APERTURE (docs/shop/PRODUCT_STUDIO.md → Mockup library). The framed artwork is placed in the
 *    aperture at one scale; a scene whose aperture aspect differs from the framed piece by more than
 *    APERTURE_TOLERANCE is refused rather than stretched. The photo's license is recorded per scene.
 *
 * Output is SVG (runtime-neutral); scripts/studio-build.mjs rasterizes and composites with sharp.
 */
import { renderSceneSvg, cmdsToD } from './render.ts';
import { shapeLine } from './scene.ts';
import type { Scene } from './scene.ts';
import type { GlyphFont } from './geometry.ts';
import type { FieldSpec } from './personalization.ts';
import type { ProductLine, ProductSize } from './products.ts';
import { FRAME_COVER_MM } from '../wall-art/catalog.ts';

export const FRAME_FACE_MM = 12;
export const FRAME_DEPTH_MM = 22;
export const APERTURE_TOLERANCE = 0.01;
export const WOOD = { face: '#d6b48a', light: '#e6c9a2', dark: '#b8915f', edge: '#9c7748' };

export type MockupKind = 'etsy-hero' | 'square-thumb' | 'pinterest' | 'frame-closeup' | 'size-comparison' | 'frame-finish' | 'personalization' | 'photo-scene';
export const FORMATS: Record<string, { w: number; h: number }> = {
  etsy: { w: 3000, h: 2400 },
  square: { w: 2000, h: 2000 },
  pinterest: { w: 1000, h: 1500 },
};

export interface PhotoScene {
  id: string;
  /** Repository path of the photo (design/studio/scenes/…). */
  file: string;
  widthPx: number; heightPx: number;
  /** Outer edge of the frame placeholder, measured square-on, px. */
  aperture: { x: number; y: number; w: number; h: number };
  /** Optional multiply layer with the room's light on the frame (like the house-rules shade maps). */
  shade?: string;
  license: { kind: 'original' | 'licensed'; source: string; proof: string };
  /** Sizes this scene may show (the aperture was measured for their aspect / physical scale). */
  sizes: string[];
}

/** Framed piece outer size in mm: visible paper (trim − cover) + two frame faces. */
export function framedMm(trim: { w: number; h: number }) {
  return { w: trim.w - 2 * FRAME_COVER_MM + 2 * FRAME_FACE_MM, h: trim.h - 2 * FRAME_COVER_MM + 2 * FRAME_FACE_MM };
}

/** Flag accidental clipping under the frame rebate. Intentional side bleed may cross the left and right edges. */
export function hiddenByFrame(scene: Scene): boolean {
  const c = FRAME_COVER_MM;
  return scene.shapes.some((s) => s.cmds.some((cmd) => {
    for (let i = 1; i < cmd.length; i += 2) {
      const x = cmd[i] as number, y = cmd[i + 1] as number;
      const sideBleed = s.kind === 'fill' && s.sideBleed;
      if (y < c || y > scene.trimMm.h - c || (!sideBleed && (x < c || x > scene.trimMm.w - c))) return true;
    }
    return false;
  }));
}

let uid = 0;
/** The framed artwork as an SVG group in mm, top-left at (0, 0). The art is the print scene, clipped by the rebate only. */
export function framedGroup(scene: Scene, opts: { shadow?: boolean } = {}): { svg: string; w: number; h: number } {
  const { w: tw, h: th } = scene.trimMm;
  const { w, h } = framedMm(scene.trimMm);
  const id = `f${++uid}`;
  const inner = { x: FRAME_FACE_MM, y: FRAME_FACE_MM, w: tw - 2 * FRAME_COVER_MM, h: th - 2 * FRAME_COVER_MM };
  const art = renderSceneSvg(scene).replace('<svg ', `<svg x="${inner.x - FRAME_COVER_MM}" y="${inner.y - FRAME_COVER_MM}" width="${tw}" height="${th}" `);
  const f = FRAME_FACE_MM;
  const svg = [
    `<defs><clipPath id="${id}c"><rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}"/></clipPath>`,
    `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${WOOD.light}"/><stop offset="1" stop-color="${WOOD.face}"/></linearGradient>`,
    opts.shadow ? `<filter id="${id}s" x="-10%" y="-10%" width="130%" height="130%"><feGaussianBlur stdDeviation="${(w / 120).toFixed(2)}"/></filter>` : '',
    '</defs>',
    opts.shadow ? `<rect x="${(w * 0.012).toFixed(2)}" y="${(w * 0.02).toFixed(2)}" width="${w}" height="${h}" fill="#000" opacity="0.28" filter="url(#${id}s)"/>` : '',
    `<rect width="${w}" height="${h}" fill="url(#${id}g)"/>`,
    // Mitred corners and inner/outer edges, so the moulding reads as four lengths, not a flat border.
    `<path d="M0 0L${f} ${f}M${w} 0L${w - f} ${f}M0 ${h}L${f} ${h - f}M${w} ${h}L${w - f} ${h - f}" stroke="${WOOD.dark}" stroke-width="0.25"/>`,
    `<rect x="0.2" y="0.2" width="${w - 0.4}" height="${h - 0.4}" fill="none" stroke="${WOOD.edge}" stroke-width="0.4"/>`,
    `<g clip-path="url(#${id}c)">${art}</g>`,
    `<rect x="${inner.x}" y="${inner.y}" width="${inner.w}" height="${inner.h}" fill="none" stroke="${WOOD.dark}" stroke-width="0.5"/>`,
  ].join('');
  return { svg, w, h };
}

/** Text as outlines for mockup labels (never a system font: rsvg would substitute one). */
export function label(font: GlyphFont, text: string, emMm: number, x: number, y: number, anchor: 'start' | 'middle' | 'end', color: string): string {
  const line = shapeLine(font, text, emMm);
  const dx = anchor === 'start' ? 0 : anchor === 'middle' ? -line.advance / 2 : -line.advance;
  return `<path transform="translate(${(x + dx).toFixed(3)} ${y.toFixed(3)})" d="${cmdsToD(line.cmds)}" fill="${color}"/>`;
}

const svgDoc = (wPx: number, hPx: number, vbW: number, vbH: number, body: string, bg = '#f4f1ec') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${wPx}" height="${hPx}" viewBox="0 0 ${vbW} ${vbH}"><rect width="${vbW}" height="${vbH}" fill="${bg}"/>${body}</svg>`;

/** Centres a framed piece on a plain wall in any output format, filling `fill` of the shorter side. */
export function frontMockup(scene: Scene, format: { w: number; h: number }, fill = 0.78, bg = '#f1ede6'): string {
  const g = framedGroup(scene, { shadow: true });
  const s = Math.min((format.w * fill) / g.w, (format.h * fill) / g.h);
  const x = (format.w - g.w * s) / 2, y = (format.h - g.h * s) / 2 - format.h * 0.01;
  return svgDoc(format.w, format.h, format.w, format.h, `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(5)})">${g.svg}</g>`, bg);
}

/** Corner close-up: the top-left of the framed piece, magnified (front view only: no invented perspective). */
export function closeupMockup(scene: Scene, format = FORMATS.etsy, font?: GlyphFont): string {
  const g = framedGroup(scene);
  const viewW = g.w * 0.42;
  const s = format.w / viewW;
  const pad = viewW * 0.08;
  const body = `<g transform="scale(${s.toFixed(5)}) translate(${pad.toFixed(2)} ${pad.toFixed(2)})">` +
    `${g.svg}</g>` +
    (font ? label(font, `${FRAME_FACE_MM} mm natural wood frame, ${FRAME_DEPTH_MM} mm deep · plexiglass front · no mat`, format.h * 0.032, format.w * 0.96, format.h * 0.95, 'end', '#3a342d') : '');
  return svgDoc(format.w, format.h, format.w, format.h, body, '#efe9e0');
}

/** Every offered size, to scale against each other, with inch and centimetre labels. */
export function sizeComparisonMockup(scene: (size: ProductSize) => Scene, sizes: ProductSize[], font: GlyphFont, format = FORMATS.etsy): string {
  const groups = sizes.map((s) => ({ s, g: framedGroup(scene(s)) }));
  const totalW = groups.reduce((a, x) => a + x.g.w, 0) + 60 * (groups.length - 1);
  const maxH = Math.max(...groups.map((x) => x.g.h));
  const k = Math.min((format.w * 0.9) / totalW, (format.h * 0.68) / maxH);
  let x = (format.w - totalW * k) / 2;
  const floor = format.h * 0.8;
  const parts: string[] = [];
  for (const { s, g } of groups) {
    parts.push(`<g transform="translate(${x.toFixed(2)} ${(floor - g.h * k).toFixed(2)}) scale(${k.toFixed(5)})">${g.svg}</g>`);
    parts.push(label(font, s.label, format.h * 0.035, x + (g.w * k) / 2, floor + format.h * 0.06, 'middle', '#2f2a25'));
    parts.push(label(font, `${s.trimMm.w / 10} × ${s.trimMm.h / 10} cm`, format.h * 0.024, x + (g.w * k) / 2, floor + format.h * 0.105, 'middle', '#6b6258'));
    x += (g.w + 60) * k;
  }
  parts.push(label(font, 'Shown to scale', format.h * 0.03, format.w / 2, format.h * 0.08, 'middle', '#2f2a25'));
  return svgDoc(format.w, format.h, format.w, format.h, parts.join(''));
}

/** Frame finishes the line actually offers. One finish → one swatch and an honest caption (no invented colors). */
export function finishMockup(scene: Scene, line: ProductLine, font: GlyphFont, format = FORMATS.etsy): string {
  const front = framedGroup(scene, { shadow: true });
  const k = (format.h * 0.72) / front.h;
  const body = `<g transform="translate(${(format.w * 0.08).toFixed(2)} ${(format.h * 0.14).toFixed(2)}) scale(${k.toFixed(5)})">${front.svg}</g>` +
    `<rect x="${format.w * 0.62}" y="${format.h * 0.34}" width="${format.w * 0.1}" height="${format.w * 0.1}" fill="${WOOD.face}" stroke="${WOOD.edge}" stroke-width="4"/>` +
    label(font, 'Natural wood', format.h * 0.04, format.w * 0.62, format.h * 0.34 + format.w * 0.1 + format.h * 0.07, 'start', '#2f2a25') +
    label(font, 'The only frame finish for this print', format.h * 0.026, format.w * 0.62, format.h * 0.34 + format.w * 0.1 + format.h * 0.12, 'start', '#6b6258') +
    label(font, line.label.split('(')[0].trim(), format.h * 0.026, format.w * 0.62, format.h * 0.34 + format.w * 0.1 + format.h * 0.165, 'start', '#6b6258');
  return svgDoc(format.w, format.h, format.w, format.h, body);
}

/** How to personalize: the artwork beside numbered fields taken from the schema. */
export function personalizationMockup(scene: Scene, fields: FieldSpec[], font: GlyphFont, format = FORMATS.etsy): string {
  const front = framedGroup(scene, { shadow: true });
  const k = (format.h * 0.8) / front.h;
  const parts = [`<g transform="translate(${(format.w * 0.06).toFixed(2)} ${(format.h * 0.1).toFixed(2)}) scale(${k.toFixed(5)})">${front.svg}</g>`];
  const x = format.w * 0.56;
  parts.push(label(font, 'How to personalize', format.h * 0.045, x, format.h * 0.2, 'start', '#2f2a25'));
  fields.slice(0, 6).forEach((f, i) => {
    const y = format.h * (0.32 + i * 0.1);
    parts.push(`<circle cx="${x + format.h * 0.02}" cy="${y - format.h * 0.012}" r="${format.h * 0.024}" fill="#8a9a7b"/>`);
    parts.push(label(font, String(i + 1), format.h * 0.028, x + format.h * 0.02, y, 'middle', '#ffffff'));
    const hint = f.type === 'text' ? `up to ${f.maxLength} characters` : f.type === 'list' ? `${f.min} to ${f.max} lines` : f.type === 'entries' ? `${f.min} to ${f.max} entries` : f.options.map((o) => o.label).slice(0, 3).join(', ');
    parts.push(label(font, f.label, format.h * 0.032, x + format.h * 0.06, y, 'start', '#2f2a25'));
    parts.push(label(font, hint, format.h * 0.022, x + format.h * 0.06, y + format.h * 0.035, 'start', '#6b6258'));
  });
  parts.push(label(font, 'We proof every order before it is printed', format.h * 0.024, x, format.h * 0.93, 'start', '#6b6258'));
  return svgDoc(format.w, format.h, format.w, format.h, parts.join(''));
}

/** Placement of the framed piece into a photo scene's aperture: one scale, or refused. */
export function photoPlacement(sceneDef: PhotoScene, trim: { w: number; h: number }, size: string) {
  if (!sceneDef.sizes.includes(size)) return { ok: false as const, reason: `scene ${sceneDef.id} is not measured for ${size}` };
  const f = framedMm(trim);
  const a = sceneDef.aperture;
  const diff = Math.abs(f.w / f.h - a.w / a.h) / (a.w / a.h);
  if (diff > APERTURE_TOLERANCE) return { ok: false as const, reason: `aspect differs by ${(diff * 100).toFixed(2)} % (max ${APERTURE_TOLERANCE * 100} %)` };
  const s = Math.min(a.w / f.w, a.h / f.h);
  return { ok: true as const, x: a.x + (a.w - f.w * s) / 2, y: a.y + (a.h - f.h * s) / 2, scale: s };
}

/** The photo scene as SVG: the licensed photo, the framed artwork in the aperture, the shade map multiplied on top. */
export function photoMockup(sceneDef: PhotoScene, scene: Scene, size: string, href: { photo: string; shade?: string }): string {
  const p = photoPlacement(sceneDef, scene.trimMm, size);
  if (!p.ok) throw new Error(`photo_scene_refused: ${p.reason}`);
  const g = framedGroup(scene);
  const shade = sceneDef.shade && href.shade ? `<image href="${href.shade}" width="${sceneDef.widthPx}" height="${sceneDef.heightPx}" style="mix-blend-mode:multiply"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${sceneDef.widthPx}" height="${sceneDef.heightPx}" viewBox="0 0 ${sceneDef.widthPx} ${sceneDef.heightPx}">` +
    `<image href="${href.photo}" width="${sceneDef.widthPx}" height="${sceneDef.heightPx}"/>` +
    `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) scale(${p.scale.toFixed(5)})">${g.svg}</g>${shade}</svg>`;
}

export function photoSceneProblems(s: PhotoScene): string[] {
  const p: string[] = [];
  if (!/^design\/studio\/scenes\/[a-z0-9-]+\.(jpg|png|webp)$/.test(s.file)) p.push(`${s.id}: photo must live in design/studio/scenes/`);
  if (!s.license?.proof?.trim()) p.push(`${s.id}: license proof required`);
  const a = s.aperture;
  if (!(a.x >= 0 && a.y >= 0 && a.w > 0 && a.h > 0 && a.x + a.w <= s.widthPx && a.y + a.h <= s.heightPx)) p.push(`${s.id}: aperture outside the photo`);
  if (!s.sizes.length) p.push(`${s.id}: list the sizes the aperture was measured for`);
  return p;
}
