/**
 * Shared vector geometry for every artwork engine: cubic path commands, affine transforms, font glyph
 * outlines and bounds. Moved verbatim from our-children/layout.ts (2026-12-04) so the Product Studio engines and
 * Our Children draw with the same code; tests/fixtures/our-children-print-golden.json proves the move changed no
 * printed byte. Runtime-neutral: no Deno or Node APIs.
 */
/** Absolute path commands. Every curve is cubic; quadratic glyph curves are converted exactly. */
export type Cmd = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

/** The parts of @pdf-lib/fontkit used here. */
export interface GlyphFont {
  unitsPerEm: number;
  xHeight: number;
  hasGlyphForCodePoint(cp: number): boolean;
  /** features: OpenType feature tags to enable (e.g. ['ss02']); the font's default features always apply. */
  layout(text: string, features?: string[]): {
    glyphs: { id?: number; name?: string; codePoints: number[]; path: { commands: { command: string; args: number[] }[] } }[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
    advanceWidth: number;
  };
}

/** 2-D affine transform [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f. */
export type M = [number, number, number, number, number, number];
export const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];
export const translate = (x: number, y: number): M => [1, 0, 0, 1, x, y];
export const scale = (sx: number, sy = sx): M => [sx, 0, 0, sy, 0, 0];
export const rotate = (deg: number): M => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
export const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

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
export function glyphContours(commands: { command: string; args: number[] }[], k: number, ox: number, oy: number): Cmd[][] {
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
export type Box = ReturnType<typeof bounds>;
export const union = (a: Box, b: Box): Box => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });
