/**
 * The stack composer: the layout core shared by the family-names, quote, values/rules, milestones,
 * botanical and line-art engines. A design is a vertical stack of elements (text blocks, repeated text
 * from a list or entries field, rules, vector artwork) centred on the trim with an optical lift.
 *
 * Fitting rules (identical in preview and print):
 *  - Sizes are proportional to the trim WIDTH, so a design keeps its proportions at every frame size.
 *  - A block that doesn't fit shrinks uniformly (never stretched) down to its minScale, else it is refused.
 *  - If the whole stack is taller than the safe box, every element shrinks together, down to STACK_MIN.
 *  - Nothing is ever cropped; ink outside the safe box is an error, not a clip.
 * Runtime-neutral.
 */
import { transformCmds, mul, scale, translate, bounds, type Cmd } from './geometry.ts';
import { isFontKey, type FontKey, type FontSet } from './fonts.ts';
import type { FieldSpec, Values } from './personalization.ts';
import {
  applyCase, capHeightMm, fitTextBlock, sceneInk, type Case, type EngineResult, type Issue, type PlacedBlock, type Scene, type Shape, type TextRecord,
} from './scene.ts';

export interface Palette { paper: string; ink: string; accent?: string }
export interface TextStyle {
  font: FontKey;
  /** Font size (em) as a share of the trim width, e.g. 0.08 = 8 %. */
  em: number;
  tracking?: number;
  case?: Case;
  lineHeight?: number;
  maxLines?: number;
  minScale?: number;
  /** Max line width as a share of the safe width (default 1). */
  width?: number;
  color?: 'ink' | 'accent';
  /** Script swash length for fonts with swash stylistic sets (monogram v3): auto picks the shortest that reaches the edges. */
  swash?: SwashLength;
}
export type SwashLength = 'auto' | 'short' | 'long' | 'extra-long';
export type Element =
  | { type: 'text'; text: string; style: TextStyle; gapAfter?: number }
  /** One block per list item / entry row; `text` is a template over the item ({item}) or the entry's columns ({year}). */
  | { type: 'repeat'; field: string; text: string; style: TextStyle; gapAfter?: number; itemGap?: number; prefix?: 'none' | 'number' | 'bullet';
      /** Optional second line per item (e.g. the label under a milestone year), kept with its item. */
      sub?: { text: string; style: TextStyle; gap?: number } }
  | { type: 'rule'; width: number; weightMm: number; gapAfter?: number; color?: 'ink' | 'accent' }
  /** Vector artwork from the asset library; `asset` may be a template over a choice field ("birth-flower/{month}"). */
  | { type: 'art'; asset: string; height: number; gapAfter?: number; color?: 'ink' | 'accent' };

export interface StackConfig {
  palette: Palette;
  /** Margin as a share of the trim width (at least the frame clearance is always kept). */
  margin: number;
  align: 'center' | 'upper';
  elements: Element[];
  fields: FieldSpec[];
}

export interface VectorAsset { key: string; viewBox: { w: number; h: number }; cmds: Cmd[]; rule: 'evenodd' | 'nonzero'; sha256: string; license: string }
export type AssetLibrary = Record<string, VectorAsset>;

export interface ComposeContext { trimMm: { w: number; h: number }; fonts: FontSet; assets: AssetLibrary; clearanceMm: number; minCapHeightMm: number }

export const STACK_MIN = 0.6;
export const OPTICAL_LIFT = 0.015;
const HEX = /^#[0-9a-f]{6}$/i;

// ------------------------------------------------------------------------------------- validation

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

export function stackConfigProblems(c: StackConfig): string[] {
  const p: string[] = [];
  if (!HEX.test(c.palette?.paper ?? '') || !HEX.test(c.palette?.ink ?? '') || (c.palette.accent && !HEX.test(c.palette.accent))) return ['palette colors must be #rrggbb'];
  if (contrast(c.palette.paper, c.palette.ink) < 4.5) p.push('ink on paper contrast is below 4.5:1');
  if (c.palette.accent && contrast(c.palette.paper, c.palette.accent) < 3) p.push('accent on paper contrast is below 3:1');
  if (!(c.margin >= 0.04 && c.margin <= 0.25)) p.push('margin must be 4–25 % of the width');
  if (!Array.isArray(c.elements) || !c.elements.length || c.elements.length > 24) p.push('1–24 elements required');
  const fieldIds = new Set(c.fields.map((f) => f.id));
  for (const [i, e] of (c.elements ?? []).entries()) {
    if (e.type === 'text' || e.type === 'repeat') {
      if (!isFontKey(e.style?.font)) p.push(`element ${i}: unknown font`);
      if (!(e.style?.em > 0.005 && e.style.em <= 0.3)) p.push(`element ${i}: em must be 0.5–30 % of the width`);
      if (e.style?.color === 'accent' && !c.palette.accent) p.push(`element ${i}: accent color used but the palette has none`);
      for (const m of e.text.matchAll(/\{([a-z0-9_]+)\}/g)) if (e.type === 'text' && !fieldIds.has(m[1])) p.push(`element ${i}: {${m[1]}} is not a field`);
    }
    if (e.type === 'repeat') {
      const f = c.fields.find((x) => x.id === e.field);
      if (!f || (f.type !== 'list' && f.type !== 'entries')) p.push(`element ${i}: repeat needs a list or entries field`);
      else if (f.type === 'entries') for (const m of `${e.text} ${e.sub?.text ?? ''}`.matchAll(/\{([a-z0-9_]+)\}/g)) if (!f.columns.some((col) => col.key === m[1])) p.push(`element ${i}: {${m[1]}} is not a column of ${f.id}`);
      if (e.sub && !isFontKey(e.sub.style?.font)) p.push(`element ${i}: unknown sub font`);
    }
    if (e.type === 'rule' && !(e.width > 0 && e.width <= 1 && e.weightMm >= 0.15 && e.weightMm <= 3)) p.push(`element ${i}: rule width 0–100 %, weight 0.15–3 mm`);
    if (e.type === 'art' && !(e.height > 0.02 && e.height <= 0.8)) p.push(`element ${i}: art height 2–80 % of the trim height`);
  }
  return p;
}

// ------------------------------------------------------------------------------------- layout

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{([a-z0-9_]+)\}/g, (_, k) => vars[k] ?? '');

type Laid =
  | { kind: 'text'; block: PlacedBlock; color: string; field: string | null; text: string; gapAfter: number; style: TextStyle }
  | { kind: 'rule'; width: number; weight: number; color: string; gapAfter: number }
  | { kind: 'art'; asset: VectorAsset; height: number; color: string; gapAfter: number };

export function composeStack(c: StackConfig, values: Values, ctx: ComposeContext): EngineResult {
  const { w, h } = ctx.trimMm;
  const margin = Math.max(ctx.clearanceMm, c.margin * w);
  const safe = { l: margin, t: margin, r: w - margin, b: h - margin };
  const safeW = safe.r - safe.l, safeH = safe.b - safe.t;
  const colorOf = (k: 'ink' | 'accent' | undefined) => (k === 'accent' && c.palette.accent ? c.palette.accent : c.palette.ink);
  const scalars: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (typeof v === 'string') scalars[k] = v;

  const attempt = (g: number): { laid: Laid[]; issues: Issue[] } => {
    const laid: Laid[] = [];
    const issues: Issue[] = [];
    const text = (raw: string, style: TextStyle, field: string | null, gapAfter: number) => {
      const font = ctx.fonts[style.font];
      if (!font) { issues.push({ code: 'asset_missing', detail: `font ${style.font}` }); return; }
      const t = applyCase(raw, style.case ?? 'none');
      const r = fitTextBlock({
        field, text: t, font, emMm: style.em * w * g, minScale: style.minScale ?? 0.7, tracking: style.tracking ?? 0,
        lineHeight: style.lineHeight ?? 1.25, maxLines: style.maxLines ?? 1, maxWidthMm: safeW * (style.width ?? 1), align: 'center',
      });
      if (!r.ok) issues.push(r.issue);
      else laid.push({ kind: 'text', block: r.block, color: colorOf(style.color), field, text: t, gapAfter: gapAfter * w * g, style });
    };
    for (const e of c.elements) {
      if (e.type === 'text') {
        const field = e.text.match(/\{([a-z0-9_]+)\}/)?.[1] ?? null;
        text(fill(e.text, scalars), e.style, field, e.gapAfter ?? 0.02);
      } else if (e.type === 'repeat') {
        const items = values[e.field];
        const rows = Array.isArray(items) ? items : [];
        rows.forEach((row, i) => {
          const vars = typeof row === 'string' ? { item: row } : row;
          const prefix = e.prefix === 'number' ? `${i + 1}. ` : e.prefix === 'bullet' ? '• ' : '';
          const after = i === rows.length - 1 ? (e.gapAfter ?? 0.02) : (e.itemGap ?? 0.012);
          if (!e.sub) { text(prefix + fill(e.text, { ...scalars, ...vars }), e.style, `${e.field}.${i}`, after); return; }
          text(prefix + fill(e.text, { ...scalars, ...vars }), e.style, `${e.field}.${i}`, e.sub.gap ?? 0.004);
          text(fill(e.sub.text, { ...scalars, ...vars }), e.sub.style, `${e.field}.${i}`, after);
        });
      } else if (e.type === 'rule') {
        laid.push({ kind: 'rule', width: e.width * safeW, weight: e.weightMm, color: colorOf(e.color), gapAfter: (e.gapAfter ?? 0.02) * w * g });
      } else {
        const key = fill(e.asset, scalars);
        const asset = ctx.assets[key];
        if (!asset) issues.push({ code: 'asset_missing', detail: key });
        else laid.push({ kind: 'art', asset, height: e.height * h * g, color: colorOf(e.color), gapAfter: (e.gapAfter ?? 0.02) * w * g });
      }
    }
    return { laid, issues };
  };

  const heightOf = (l: Laid) => (l.kind === 'text' ? l.block.heightMm : l.kind === 'rule' ? l.weight : l.height);
  const total = (laid: Laid[]) => laid.reduce((s, l, i) => s + heightOf(l) + (i < laid.length - 1 ? l.gapAfter : 0), 0);

  let g = 1;
  let { laid, issues } = attempt(g);
  if (issues.length) return { ok: false, issues };
  while (total(laid) > safeH && g > STACK_MIN) {
    g = Math.round((g - 0.02) * 100) / 100;
    ({ laid, issues } = attempt(g));
    if (issues.length) return { ok: false, issues };
  }
  if (total(laid) > safeH) return { ok: false, issues: [{ code: 'text_too_long', detail: 'the design is taller than the safe area' }] };

  // Vertical placement: centred (with optical lift) or in the upper part of the safe box.
  const H = total(laid);
  let y = c.align === 'upper' ? safe.t + (safeH - H) * 0.3 : safe.t + (safeH - H) / 2 - OPTICAL_LIFT * h;
  y = Math.max(safe.t, y);
  const cx = w / 2;
  const shapes: Shape[] = [];
  const texts: TextRecord[] = [];
  for (const l of laid) {
    if (l.kind === 'text') {
      const lh = l.block.emMm * (l.block.spec.lineHeight);
      const font = l.block.spec.font;
      const cap = capHeightMm(font, l.block.emMm);
      const cmds: Cmd[] = [];
      l.block.lines.forEach((line, i) => {
        if (!line.ink) return;
        const baseline = y + lh * i + (lh + cap) / 2;
        const dx = cx - (line.ink.l + line.ink.r) / 2;
        cmds.push(...transformCmds(line.cmds, translate(dx, baseline)));
      });
      shapes.push({ kind: 'fill', cmds, rule: 'nonzero', color: l.color, role: 'text', field: l.field ?? undefined });
      texts.push({ field: l.field, text: l.text, emMm: l.block.emMm, capHeightMm: cap, box: cmds.length ? bounds(cmds) : { l: cx, r: cx, t: y, b: y }, scale: l.block.scale });
    } else if (l.kind === 'rule') {
      const x0 = cx - l.width / 2, y0 = y, x1 = cx + l.width / 2, y1 = y + l.weight;
      shapes.push({ kind: 'fill', cmds: [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']], rule: 'nonzero', color: l.color, role: 'rule' });
    } else {
      const k = l.height / l.asset.viewBox.h;
      const m = mul(translate(cx - (l.asset.viewBox.w * k) / 2, y), scale(k));
      shapes.push({ kind: 'fill', cmds: transformCmds(l.asset.cmds, m), rule: l.asset.rule, color: l.color, role: 'art' });
    }
    y += heightOf(l) + l.gapAfter;
  }

  const scene: Scene = { trimMm: { w, h }, paper: c.palette.paper, shapes, texts };
  const post: Issue[] = [];
  const ink = sceneInk(scene);
  if (!ink) post.push({ code: 'empty' });
  else if (ink.l < ctx.clearanceMm || ink.t < ctx.clearanceMm || ink.r > w - ctx.clearanceMm || ink.b > h - ctx.clearanceMm) post.push({ code: 'ink_outside_safe_area' });
  for (const t of texts) if (t.capHeightMm < ctx.minCapHeightMm) post.push({ code: 'text_too_small', field: t.field ?? undefined, detail: `${t.capHeightMm.toFixed(2)} mm cap height` });
  return post.length ? { ok: false, issues: post, scene } : { ok: true, scene };
}
