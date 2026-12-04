/**
 * Our Children geometry: turns a personalization into vector shapes in core units (928 × 1160).
 * The browser draws these shapes as SVG for the live preview; the print renderer (./pdf.ts) writes
 * the same shapes into the PDF. Lettering comes from Allison's own glyph outlines (fontkit), so the
 * preview and the print file contain identical curves: nothing is rasterized, nothing is guessed.
 *
 * Runtime-neutral: fontkit and the artwork path data are passed in.
 */
import {
  bounds, glyphContours, mul, rotate, scale, transformCmds, translate, union,
  type Box, type Cmd, type GlyphFont,
} from '../studio/geometry.ts';
export { artPathFromSvg, bounds, parseArtPath, transformCmds, type Cmd, type GlyphFont } from '../studio/geometry.ts';
import {
  ARRANGEMENTS, ART_VIEWBOX, COMPOSITION, CORE, HEART, INK_CLEARANCE_MM, INKS, LEAD_IN, LEAD_STROKE, MIN_NAME_SCALE, NAME_SIZE,
  PAPERS, placement, REVERSED_GAP, SIGNATURE_MAX_WIDTH, SIGNATURE_SIZE,
  type ChildCount, type Personalization, type Placement,
} from './design.ts';

// ------------------------------------------------------------------------------------- paths

export type Shape =
  | { kind: 'fill'; cmds: Cmd[]; rule: 'evenodd' | 'nonzero'; color: string; role: 'art' | 'name' | 'signature' }
  | { kind: 'stroke'; cmds: Cmd[]; width: number; color: string; role: 'lead' | 'heart' };

// ------------------------------------------------------------------------------------- text

interface ShapedRun { cmds: Cmd[]; advance: number; inkLeft: number; inkRight: number }

/** Shapes `text` at `size` (core units) with its origin at (0, 0) on the baseline. */
function shapeRun(font: GlyphFont, text: string, size: number, dropDotOfLastI = false): ShapedRun & { dot: Box | null } {
  const k = size / font.unitsPerEm;
  const run = font.layout(text);
  const cmds: Cmd[] = [];
  let pen = 0, dot: Box | null = null;
  const lastI = dropDotOfLastI ? run.glyphs.map((g) => g.codePoints.includes(0x69)).lastIndexOf(true) : -1;
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i];
    const contours = glyphContours(g.path.commands, k, (pen + pos.xOffset) * k, -pos.yOffset * k);
    for (const c of contours) {
      // The i's dot is its own closed contour sitting wholly above the x-height. It gives way to the heart.
      if (i === lastI && !dot) {
        const bb = bounds(c);
        if (-bb.b >= font.xHeight * k * 0.85) { dot = bb; continue; }
      }
      cmds.push(...c);
    }
    pen += pos.xAdvance;
  });
  const b = cmds.length ? bounds(cmds) : { l: 0, r: 0, t: 0, b: 0 };
  return { cmds, advance: run.advanceWidth * k, inkLeft: b.l, inkRight: b.r, dot };
}

/** Characters Allison can't draw (they would print as empty boxes). */
export function missingGlyphs(font: GlyphFont, text: string): string[] {
  return [...new Set([...text].filter((ch) => ch !== ' ' && !font.hasGlyphForCodePoint(ch.codePointAt(0)!)))];
}

// ------------------------------------------------------------------------------------- layout

export type Issue =
  | { code: 'missing_glyphs'; field: string; chars: string[] }
  | { code: 'name_too_long'; field: string; scale: number }
  | { code: 'heart_not_found' }
  | { code: 'ink_too_close_to_edge'; side: 'left' | 'top' | 'right' | 'bottom'; mm: number };

export interface Layout {
  shapes: Shape[];
  paper: string;
  ink: string;
  /** Per name: the uniform scale applied to "our <name>" (1 = the approved size). */
  nameScales: number[];
  signatureScale: number;
  /** Ink extent, core units. */
  inkBox: Box;
  placement: Placement;
  /** Distance from the ink to each trim edge, mm. */
  clearanceMm: { left: number; top: number; right: number; bottom: number };
}
export type LayoutResult = { ok: true; layout: Layout } | { ok: false; issues: Issue[]; layout: Layout };

/** Artwork path data per family size (the three masters). */
export type ArtPaths = Record<ChildCount, Cmd[]>;

export function layoutDesign(p: Personalization, font: GlyphFont, art: ArtPaths): LayoutResult {
  const a = ARRANGEMENTS[p.count];
  const ink = INKS[p.ink].hex, paper = PAPERS[p.paper].hex;
  const issues: Issue[] = [];
  const shapes: Shape[] = [];

  // Artwork: one uniform scale, never stretched (the editor drew 928 × 1152 at s × s).
  const artM = mul(translate(a.dx, a.dy), scale(a.s));
  shapes.push({ kind: 'fill', cmds: transformCmds(art[p.count], artM), rule: 'evenodd', color: ink, role: 'art' });

  // Names along the illustration's lines.
  const nameScales: number[] = [];
  a.names.forEach((line, i) => {
    const name = p.names[i];
    const missing = missingGlyphs(font, name);
    if (missing.length) issues.push({ code: 'missing_glyphs', field: `name${i}`, chars: missing });
    const run = shapeRun(font, `our ${name}`, NAME_SIZE);
    const s = Math.min(1, (line.max - LEAD_IN) / Math.max(1, run.advance));
    nameScales.push(s);
    if (s < MIN_NAME_SCALE) issues.push({ code: 'name_too_long', field: `name${i}`, scale: s });
    const anchor = mul(translate(a.dx + line.x * a.s, a.dy + line.y * a.s), rotate(line.angle));
    if (line.reversed) {
      // Reads left to right and ends REVERSED_GAP before the anchor (approved three-child left name).
      const m = mul(anchor, mul(translate(-REVERSED_GAP - run.inkRight * s, 0), scale(s)));
      shapes.push({ kind: 'fill', cmds: transformCmds(run.cmds, m), rule: 'nonzero', color: ink, role: 'name' });
    } else {
      // A short lead-in stroke continues the drawn line, then the lettering.
      shapes.push({ kind: 'stroke', cmds: transformCmds([['M', 0, 0], ['C', 4, 0, 7, 0, LEAD_IN, 0]], anchor), width: LEAD_STROKE, color: ink, role: 'lead' });
      const m = mul(anchor, mul(translate(LEAD_IN, 0), scale(s)));
      shapes.push({ kind: 'fill', cmds: transformCmds(run.cmds, m), rule: 'nonzero', color: ink, role: 'name' });
    }
  });

  // Signature: "<surname> family", its ink centered on the drawing's optical axis, the i's dot replaced by the heart.
  const sigText = `${p.surname} family`;
  const missing = missingGlyphs(font, p.surname);
  if (missing.length) issues.push({ code: 'missing_glyphs', field: 'surname', chars: missing });
  const sig = shapeRun(font, sigText, SIGNATURE_SIZE, true);
  const heartUnits = HEART.path.map((c) => [c[0], ...c.slice(1).map(Number)] as Cmd);
  let sigCmds = sig.cmds;
  let heartCmds: Cmd[] = [];
  if (!sig.dot) issues.push({ code: 'heart_not_found' });
  else {
    const d = sig.dot as Box;
    heartCmds = transformCmds(heartUnits, translate((d.l + d.r) / 2, (d.t + d.b) / 2));
  }
  const inkL = Math.min(sig.inkLeft, heartCmds.length ? bounds(heartCmds).l : Infinity);
  const inkR = Math.max(sig.inkRight, heartCmds.length ? bounds(heartCmds).r : -Infinity);
  const sigScale = Math.min(1, SIGNATURE_MAX_WIDTH / Math.max(1, inkR - inkL));
  const sigM = mul(translate(COMPOSITION[p.count].axisX - ((inkL + inkR) / 2) * sigScale, a.signatureBaseline), scale(sigScale));
  sigCmds = transformCmds(sigCmds, sigM);
  shapes.push({ kind: 'fill', cmds: sigCmds, rule: 'nonzero', color: ink, role: 'signature' });
  if (heartCmds.length) shapes.push({ kind: 'stroke', cmds: transformCmds(heartCmds, sigM), width: HEART.width * sigScale, color: ink, role: 'heart' });

  // Ink extent and distance to the trim (the frame hides ~5 mm of it).
  let box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (const s of shapes) box = union(box, bounds(s.cmds, s.kind === 'stroke' ? s.width / 2 : 0));
  const pl = placement(p.size, p.count);
  const clearanceMm = {
    left: pl.x0 + box.l * pl.k, top: pl.y0 + box.t * pl.k,
    right: pl.trimMm.w - (pl.x0 + box.r * pl.k), bottom: pl.trimMm.h - (pl.y0 + box.b * pl.k),
  };
  for (const side of ['left', 'top', 'right', 'bottom'] as const) {
    if (clearanceMm[side] < INK_CLEARANCE_MM) issues.push({ code: 'ink_too_close_to_edge', side, mm: Math.round(clearanceMm[side] * 10) / 10 });
  }

  const layout: Layout = { shapes, paper, ink, nameScales, signatureScale: sigScale, inkBox: box, placement: pl, clearanceMm };
  return issues.length ? { ok: false, issues, layout } : { ok: true, layout };
}

/** Customer-facing wording for a layout issue. */
export function issueMessage(i: Issue): string {
  const who = (field: string) => (field === 'surname' ? 'Your family name' : `Child ${Number(field.slice(4)) + 1}’s name`);
  if (i.code === 'missing_glyphs') return `${who(i.field)} uses a character our lettering can’t print: ${i.chars.join(' ')}`;
  if (i.code === 'name_too_long') return `${who(i.field)} is too long for its place in the drawing. Try a shorter version or a nickname.`;
  if (i.code === 'heart_not_found') return 'The family signature could not be drawn. Please contact us.';
  return 'This design doesn’t fit the print safely. Please contact us.';
}

// ------------------------------------------------------------------------------------- SVG

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
export function pathData(cmds: Cmd[]): string {
  let s = '';
  for (const c of cmds) s += c[0] === 'Z' ? 'Z' : c[0] + c.slice(1).map((v) => fmt(v as number)).join(' ');
  return s;
}

/**
 * The print, as SVG, in trim millimetres (viewBox = the trim, what shows inside the frame), or with
 * the bleed when `withBleed`. Used by the live preview, the checkout summary and the tests.
 */
export function layoutSvg(layout: Layout, opts: { withBleed?: boolean; title?: string } = {}): string {
  const { k, x0, y0, trimMm, bleedMm } = layout.placement;
  const b = opts.withBleed ? bleedMm : 0;
  const vb = `${fmt(-b)} ${fmt(-b)} ${fmt(trimMm.w + 2 * b)} ${fmt(trimMm.h + 2 * b)}`;
  const body = layout.shapes.map((s) => s.kind === 'fill'
    ? `<path d="${pathData(s.cmds)}" fill="${s.color}"${s.rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}/>`
    : `<path d="${pathData(s.cmds)}" fill="none" stroke="${s.color}" stroke-width="${fmt(s.width)}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${fmt(trimMm.w + 2 * b)}mm" height="${fmt(trimMm.h + 2 * b)}mm">`
    + (opts.title ? `<title>${opts.title.replace(/[<&>]/g, '')}</title>` : '')
    + `<rect x="${fmt(-b)}" y="${fmt(-b)}" width="${fmt(trimMm.w + 2 * b)}" height="${fmt(trimMm.h + 2 * b)}" fill="${layout.paper}"/>`
    + `<g transform="matrix(${k} 0 0 ${k} ${x0} ${y0})">${body}</g></svg>`;
}

export { CORE, ART_VIEWBOX };
