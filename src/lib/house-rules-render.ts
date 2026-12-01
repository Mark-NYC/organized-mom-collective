/**
 * Draws a Family House Rules layout as SVG in the browser: the same Layout the print PDF draws
 * (supabase/functions/_shared/house-rules/pdf.ts), measured with canvas on the same font files.
 */
import { FONTS, type FontKey, type Layout, type Measurer } from '../../supabase/functions/_shared/house-rules/design';

const svgNS = 'http://www.w3.org/2000/svg';

/** @font-face rules for every house-rules font (woff2 beside each pinned .ttf). */
export const fontFaceCss = () =>
  (Object.keys(FONTS) as FontKey[])
    .map((k) => `@font-face{font-family:'${FONTS[k].cssFamily}';src:url('${FONTS[k].path}${k}.woff2') format('woff2');font-weight:400;font-style:normal;font-display:block}`)
    .join('\n');

/** Canvas measurement, letter spacing included, with ligatures off when spaced (as browsers and the PDF do). */
export function canvasMeasurer(): Measurer {
  const ctx = document.createElement('canvas').getContext('2d')!;
  return {
    width(font, text, size, spacing) {
      ctx.font = `${size}px '${FONTS[font].cssFamily}'`;
      (ctx as unknown as { fontKerning: string }).fontKerning = 'normal';
      return ctx.measureText(text).width + Math.max(0, [...text].length - 1) * spacing * size;
    },
  };
}

export async function fontsReady(keys: FontKey[]) {
  await Promise.all(keys.map((k) => document.fonts.load(`16px '${FONTS[k].cssFamily}'`))).catch(() => {});
}

/** Replaces the children of `group` with the layout (background rect, shapes, text). */
export function drawLayout(group: SVGGElement, layout: Layout) {
  const el = (name: string, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(svgNS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const nodes: Element[] = [el('rect', { x: 0, y: 0, width: layout.width, height: layout.height, fill: layout.background })];
  for (const s of layout.shapes) {
    if (s.kind === 'line') nodes.push(el('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, stroke: s.color, 'stroke-width': s.width }));
    else if (s.kind === 'rect') nodes.push(el('rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: 'none', stroke: s.color, 'stroke-width': s.width }));
    else nodes.push(el('path', { d: `M${s.cx} ${s.cy - s.r}L${s.cx + s.r} ${s.cy}L${s.cx} ${s.cy + s.r}L${s.cx - s.r} ${s.cy}Z`, fill: s.color }));
  }
  for (const r of layout.runs) {
    const t = el('text', {
      x: r.x, y: r.baseline, fill: r.color,
      style: `font-family:'${FONTS[r.font].cssFamily}';font-size:${r.size}px;letter-spacing:${r.letterSpacing}em;font-kerning:normal${r.letterSpacing ? ';font-variant-ligatures:none' : ''}`,
    });
    t.textContent = r.text;
    nodes.push(t);
  }
  group.replaceChildren(...nodes);
}
