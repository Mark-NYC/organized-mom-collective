/**
 * The one artwork representation every engine produces and every output consumes.
 *
 * A Scene is vector shapes in MILLIMETRES on the trim (origin top-left, y down) plus the paper color.
 * The print PDF (render-pdf.ts), the live preview and listing mockups (render-svg.ts) and the print checks
 * (checks.ts) all read the same Scene, so what the owner approves, what the buyer previews and what Gelato
 * prints are the same curves. Text is always glyph OUTLINES (never a font reference), so nothing can be
 * substituted, re-flowed or misspelled downstream. Runtime-neutral.
 */
import { bounds, glyphContours, type Box, type Cmd, type GlyphFont } from './geometry.ts';

export type Shape =
  | { kind: 'fill'; cmds: Cmd[]; rule: 'evenodd' | 'nonzero'; color: string; role: 'art' | 'text' | 'rule' | 'ornament'; field?: string; sideBleed?: true }
  | { kind: 'stroke'; cmds: Cmd[]; width: number; color: string; role: 'art' | 'rule' | 'ornament' };

/** Every piece of text drawn, for legibility and proof checks (what the owner reads is what was drawn). */
export interface TextRecord { field: string | null; text: string; emMm: number; capHeightMm: number; box: Box; scale: number }

export interface Scene {
  trimMm: { w: number; h: number };
  paper: string;
  shapes: Shape[];
  texts: TextRecord[];
}

export interface Issue { code: 'missing_glyphs' | 'text_too_long' | 'text_too_small' | 'ink_outside_safe_area' | 'asset_missing' | 'aspect_unsupported' | 'empty'; field?: string; detail?: string }
export type EngineResult = { ok: true; scene: Scene } | { ok: false; issues: Issue[]; scene?: Scene };

// ------------------------------------------------------------------------------------------- text

export interface ShapedLine { cmds: Cmd[]; advance: number; ink: Box | null }

/** Shapes one line at `emMm` (font size in mm), baseline at y = 0, starting at x = 0. tracking: 1/1000 em. */
export function shapeLine(font: GlyphFont, text: string, emMm: number, tracking = 0, features?: string[]): ShapedLine {
  const k = emMm / font.unitsPerEm;
  const run = features ? font.layout(text, features) : font.layout(text);
  const cmds: Cmd[] = [];
  let pen = 0;
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i];
    for (const c of glyphContours(g.path.commands, k, (pen + pos.xOffset) * k, -pos.yOffset * k)) cmds.push(...c);
    pen += pos.xAdvance + (i < run.glyphs.length - 1 ? (tracking / 1000) * font.unitsPerEm : 0);
  });
  return { cmds, advance: pen * k, ink: cmds.length ? bounds(cmds) : null };
}

/** Characters the font can't draw. They are refused, never replaced by a fallback font or a box. */
export function missingGlyphs(font: GlyphFont, text: string): string[] {
  return [...new Set([...text].filter((ch) => ch !== ' ' && !font.hasGlyphForCodePoint(ch.codePointAt(0)!)))];
}

export type Case = 'none' | 'upper' | 'lower';
export const applyCase = (s: string, c: Case) => (c === 'upper' ? s.toLocaleUpperCase('en-US') : c === 'lower' ? s.toLocaleLowerCase('en-US') : s);

/**
 * Greedy word wrap at a fixed size. Returns null when a single word is wider than the line (the caller
 * shrinks the size instead of breaking a word: names and scripture are never hyphenated).
 */
export function wrapWords(font: GlyphFont, text: string, emMm: number, tracking: number, maxWidth: number): string[] | null {
  const words = text.split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (shapeLine(font, next, emMm, tracking).advance <= maxWidth) { cur = next; continue; }
    if (!cur) return null;
    lines.push(cur);
    if (shapeLine(font, w, emMm, tracking).advance > maxWidth) return null;
    cur = w;
  }
  if (cur) lines.push(cur);
  return lines;
}

export interface TextBlockSpec {
  field: string | null;
  text: string;
  font: GlyphFont;
  /** Design size of the font, mm (em). Shrunk uniformly, never stretched, if the text needs more room. */
  emMm: number;
  /** Smallest share of emMm allowed before the text is refused (too long to print legibly). */
  minScale: number;
  tracking: number;
  lineHeight: number;
  maxLines: number;
  maxWidthMm: number;
  align: 'center' | 'left';
}

export interface PlacedBlock { lines: ShapedLine[]; emMm: number; scale: number; heightMm: number; widthMm: number; spec: TextBlockSpec }

/** Fits a text block: largest uniform scale (≤ 1) at which it wraps into maxLines within maxWidth. */
export function fitTextBlock(spec: TextBlockSpec): { ok: true; block: PlacedBlock } | { ok: false; issue: Issue } {
  const missing = missingGlyphs(spec.font, spec.text);
  if (missing.length) return { ok: false, issue: { code: 'missing_glyphs', field: spec.field ?? undefined, detail: missing.join('') } };
  if (!spec.text.trim()) return { ok: false, issue: { code: 'empty', field: spec.field ?? undefined } };
  for (let s = 1; s >= spec.minScale - 1e-9; s -= 0.01) {
    const em = spec.emMm * s;
    const wrapped = spec.maxLines === 1
      ? (shapeLine(spec.font, spec.text, em, spec.tracking).advance <= spec.maxWidthMm ? [spec.text] : null)
      : wrapWords(spec.font, spec.text, em, spec.tracking, spec.maxWidthMm);
    if (wrapped && wrapped.length <= spec.maxLines) {
      const lines = balance(spec, em, wrapped).map((l) => shapeLine(spec.font, l, em, spec.tracking));
      return { ok: true, block: { lines, emMm: em, scale: Math.round(s * 100) / 100, heightMm: em * spec.lineHeight * lines.length, widthMm: Math.max(...lines.map((l) => l.advance)), spec } };
    }
  }
  return { ok: false, issue: { code: 'text_too_long', field: spec.field ?? undefined } };
}

/**
 * Balanced breaks: keep the line count greedy wrapping found, but narrow the measure until one more step
 * would add a line, so a quote never ends on a lone word ("house,"). Names (single line) are untouched.
 */
function balance(spec: TextBlockSpec, em: number, greedy: string[]): string[] {
  if (greedy.length < 2) return greedy;
  let best = greedy;
  let lo = 0, hi = spec.maxWidthMm;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const w = wrapWords(spec.font, spec.text, em, spec.tracking, mid);
    if (w && w.length === greedy.length) { best = w; hi = mid; } else lo = mid;
  }
  return best;
}

/** Cap height in mm for a font at em size (from the 'H' outline; falls back to 0.7 em). */
export function capHeightMm(font: GlyphFont, emMm: number) {
  const h = shapeLine(font, 'H', emMm).ink;
  return h ? -h.t : emMm * 0.7;
}

/** Ink bounds of a whole scene (control points included: a safe superset). */
export function sceneInk(scene: Scene): Box | null {
  let box: Box | null = null;
  for (const s of scene.shapes) {
    if (!s.cmds.length) continue;
    const b = bounds(s.cmds, s.kind === 'stroke' ? s.width / 2 : 0);
    box = box ? { l: Math.min(box.l, b.l), t: Math.min(box.t, b.t), r: Math.max(box.r, b.r), b: Math.max(box.b, b.b) } : b;
  }
  return box;
}
