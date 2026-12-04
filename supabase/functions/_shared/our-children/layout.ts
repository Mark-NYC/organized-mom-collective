/**
 * Our Children geometry: turns a personalization into vector shapes in core units (928 × 1160).
 * The browser draws these shapes as SVG for the live preview; the print renderer (./pdf.ts) writes
 * the same shapes into the PDF. Lettering comes from Allison's own glyph outlines (fontkit), so the
 * preview and the print file contain identical curves: nothing is rasterized, nothing is guessed.
 *
 * Runtime-neutral: fontkit and the artwork path data are passed in.
 */
import {
  ARRANGEMENTS, ART_VIEWBOX, COMPOSITION, CORE, HEART, INK_CLEARANCE_MM, INKS, LEAD_IN, LEAD_STROKE, MIN_NAME_SCALE, NAME_SIZE,
  PAPERS, placement, REVERSED_GAP, SIGNATURE_MAX_WIDTH, SIGNATURE_SIZE,
  type ChildCount, type Personalization, type Placement,
} from './design.ts';

// ------------------------------------------------------------------------------------- paths

/** Absolute path commands. Every curve is cubic; quadratic glyph curves are converted exactly. */
export type Cmd = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export type Shape =
  | { kind: 'fill'; cmds: Cmd[]; rule: 'evenodd' | 'nonzero'; color: string; role: 'art' | 'name' | 'signature' }
  | { kind: 'stroke'; cmds: Cmd[]; width: number; color: string; role: 'lead' | 'heart' };

/** The parts of @pdf-lib/fontkit used here. */
export interface GlyphFont {
  unitsPerEm: number;
  xHeight: number;
  hasGlyphForCodePoint(cp: number): boolean;
  layout(text: string): {
    glyphs: { codePoints: number[]; path: { commands: { command: string; args: number[] }[] } }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
    advanceWidth: number;
  };
}

/** 2-D affine transform [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f. */
type M = [number, number, number, number, number, number];
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
const translate = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const scale = (sx: number, sy = sx): M => [sx, 0, 0, sy, 0, 0];
const rotate = (deg: number): M => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function transformCmds(cmds: Cmd[], m: M): Cmd[] {
  return cmds.map((c) => {
    if (c[0] === 'Z') return c;
    if (c[0] === 'C') { const [a, b] = apply(m, c[1], c[2]), [d, e] = apply(m, c[3], c[4]), [f, g] = apply(m, c[5], c[6]); return ['C', a, b, d, e, f, g]; }
    const [x, y] = apply(m, c[1], c[2]);
    return [c[0], x, y];
  });
}

/** Parses the artwork's path data (absolute M, L, C, Z only: what the masters contain). */
export function parseArtPath(d: string): Cmd[] {
  const out: Cmd[] = [];
  const re = /([MLCZ])([^MLCZ]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const op = m[1];
    if (op !== op.toUpperCase()) throw new Error(`artwork_relative_command_${op}`);
    const n = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [];
    if (n.some((v) => !Number.isFinite(v))) throw new Error('artwork_bad_number');
    const take = op === 'C' ? 6 : op === 'Z' ? 0 : 2;
    if (op === 'Z') { out.push(['Z']); continue; }
    if (!n.length || n.length % take) throw new Error(`artwork_bad_arity_${op}`);
    for (let i = 0; i < n.length; i += take) {
      if (op === 'C') out.push(['C', n[i], n[i + 1], n[i + 2], n[i + 3], n[i + 4], n[i + 5]]);
      else out.push([(op === 'M' && i > 0 ? 'L' : op) as 'M' | 'L', n[i], n[i + 1]]);
    }
  }
  return out;
}

/** Extracts the single path's data from an artwork master SVG. */
export function artPathFromSvg(svg: string): string {
  const paths = svg.match(/<path\b[^>]*\sd="([^"]+)"/g) ?? [];
  if (paths.length !== 1) throw new Error('artwork_expects_one_path');
  return /\sd="([^"]+)"/.exec(paths[0])![1];
}

/** Glyph outline commands (font units, y up) → cubic path in run space (y down), contour by contour. */
function glyphContours(commands: { command: string; args: number[] }[], k: number, ox: number, oy: number): Cmd[][] {
  const P = (x: number, y: number): [number, number] => [ox + x * k, oy - y * k];
  const contours: Cmd[][] = [];
  let cur: Cmd[] = [];
  let last: [number, number] = [0, 0];
  for (const { command, args } of commands) {
    if (command === 'moveTo') {
      if (cur.length) contours.push(cur);
      cur = [];
      const p = P(args[0], args[1]); cur.push(['M', ...p]); last = p;
    } else if (command === 'lineTo') {
      const p = P(args[0], args[1]); cur.push(['L', ...p]); last = p;
    } else if (command === 'quadraticCurveTo') {
      const q = P(args[0], args[1]), p = P(args[2], args[3]);
      cur.push(['C', last[0] + (2 / 3) * (q[0] - last[0]), last[1] + (2 / 3) * (q[1] - last[1]), p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1]), p[0], p[1]]);
      last = p;
    } else if (command === 'bezierCurveTo') {
      const a = P(args[0], args[1]), b = P(args[2], args[3]), p = P(args[4], args[5]);
      cur.push(['C', ...a, ...b, ...p]); last = p;
    } else if (command === 'closePath') {
      cur.push(['Z']);
    }
  }
  if (cur.length) contours.push(cur);
  return contours;
}

/** Bounding box of path points (control points included: a safe superset of the ink). */
export function bounds(cmds: Cmd[], pad = 0) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const c of cmds) for (let i = 1; i < c.length; i += 2) {
    const x = c[i] as number, y = c[i + 1] as number;
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  return { l: l - pad, t: t - pad, r: r + pad, b: b + pad };
}
type Box = ReturnType<typeof bounds>;
const union = (a: Box, b: Box): Box => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });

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
