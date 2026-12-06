/**
 * Together Since artwork → one vector Scene (Studio scene format, mm on the trim). The print PDF, the website
 * preview and the checkout summary all draw this Scene, so the buyer sees the curves Gelato prints.
 *
 * Fidelity to the approved generator (src/pages/together-since.astro at commit dd2a9be, owner approved):
 * the generator drew SVG <text> and fitted each line into a box with getBBox(): the box is the text's advance
 * width (letter-spacing after every character) by the font's ascent + descent (Chromium rounds each to a
 * whole unit), scaled uniformly by min(1, boxW / w, boxH / h) and centered on (800, y). This module repeats
 * that arithmetic with the same font files (fontkit shaping: kerning, ligatures and contextual alternates
 * as the browser applies them) and emits glyph OUTLINES: no font is embedded, nothing can fall back.
 * The heart is the approved EPS vector, with the same transform, fill and 13.33-unit round stroke.
 * Verified against Chromium's rendering of the original SVG (tests/together-since.test.ts and the QA record
 * in docs/shop/TOGETHER_SINCE.md). Runtime-neutral.
 */
import { capHeightMm, missingGlyphs, sceneInk, type Scene } from '../studio/scene.ts';
import { bounds, glyphContours, parseArtPath, transformCmds, type Cmd, type GlyphFont, type M } from '../studio/geometry.ts';
import {
  COLORWAYS, DESIGN, MIN_CLEARANCE_MM, printedDate, printedHeading, printedNames, sizeSpec, type Personalization,
} from './design.ts';

export type { GlyphFont };
export interface Fonts { script: GlyphFont; serif: GlyphFont }

/** Approved fitting boxes, in design units (copied from the generator's draw()). */
export const LINES = {
  heading: { font: 'serif', size: 56, letterSpacing: 12, box: { w: 1250, h: 75 }, y: 300 },
  names: { font: 'script', size: 280, letterSpacing: 0, box: { w: 1350, h: 330 }, y: 560 },
  date: { font: 'serif', size: 64, letterSpacing: 7, box: { w: 1150, h: 91 }, y: 850 },
} as const;
export type LineKey = keyof typeof LINES;

/**
 * Smallest share of the default lettering a line may shrink to before it is refused as too long to print
 * legibly. At the default names (James & Elizabeth) the script fits at 0.259 of 280 units; long names shrink
 * below that. Names are refused under 0.13 (about half the default lettering: ~5 mm script cap height on
 * 16 × 12). The serif lines are refused under 0.6 of their approved size.
 */
export const MIN_FIT = { heading: 0.6, names: 0.13, date: 0.6 } as const;

/** The approved double heart (EPS export), its transform and stroke, from the generator. */
export const HEART = {
  d: 'M1583.5 729.66 C1645.66 700.95 1592 636.4 1557.75 608.06 C1545.73 597.84 1532.91 588.55 1519.52 580.14 C1516.19 595.73 1514.23 611.65 1513.62 627.6 C1511.31 668.98 1522.86 758.07 1583.5 729.66 Z M1042.7 617.06 C995.156 657.36 967.973 721.24 996.79 780.48 C1009.55 807.25 1034.5 829.84 1064.73 832.9 C1094.12 835.84 1125.72 822.27 1142.18 797.52 C1143.22 795.93 1145.07 794.94 1147.09 795.08 C1150.07 795.3 1152.3 797.89 1152.09 800.86 C1150.43 823.78 1161.61 847.9 1180.68 860.88 C1202.72 875.82 1231.85 876.82 1256.57 868.18 C1272.54 862.67 1286.74 852.82 1298.35 840.6 C1318.03 819.9 1330.64 793.05 1337.28 765.4 C1352.14 703.8 1337.63 635.79 1299.06 585.55 C1285.73 568.22 1269.47 553.15 1251.33 540.86 C1226.66 544.95 1201.95 549.87 1177.63 555.62 C1129.22 567.25 1080.81 584.2 1042.7 617.06 Z M732.87 768.12 C700.37 799.59 667.2 831.55 645.16 871.23 C618.55 918.25 610.37 983.22 649.3 1025.8 C668.57 1047.71 699.69 1061.87 728.62 1053.37 C751.43 1046.73 771.38 1027.88 777.47 1004.78 C777.97 1002.82 779.58 1001.25 781.7 1000.9 C784.55 1000.43 787.25 1002.36 787.72 1005.22 C792.95 1035.44 818.24 1059.64 846.52 1069.67 C876.15 1080.76 908.45 1072.36 932.89 1053.44 C965.85 1027.97 985.33 986.71 987.6 945.31 C990.9 892.11 971.97 840.22 948.65 793.11 C924.02 743.34 893.28 696.59 857.44 654.14 C814.94 691.05 773.38 729.03 732.87 768.12 Z M566.04 653.27 C591.7 668.15 628.34 657.3 643.82 632.57 C660.59 604.45 639.5 573.73 612.89 561.65 C592.38 551.92 569.04 552.3 546.82 555.43 C529.55 586.86 533.76 633.41 566.04 653.27 Z M2058.68 466.82 C1989.54 550.52 1866.39 584.82 1767.63 534.56 C1739.92 521.74 1713.48 506.29 1685.58 494.02 C1664.85 484.94 1643.11 477.55 1620.45 476.43 C1605.68 475.8 1590.41 477.68 1576.78 483.5 C1544.29 498.91 1528.24 539.29 1520.05 572.77 C1520.23 573.07 1520.37 573.39 1520.46 573.74 C1550.11 592.02 1578.04 614.13 1598.99 642.21 C1619.19 669.22 1631.12 706.25 1598.57 729.06 C1590.83 734.37 1582.59 738.55 1573.46 740.9 C1546.6 747.82 1527.69 730.73 1517.83 707.29 C1501.5 666.76 1503.25 619.1 1511.93 576.83 C1493.25 565.83 1473.59 556.47 1453.2 549.23 C1410.51 533.98 1364.59 529.84 1319.46 532.09 C1300.7 533.03 1281.98 535.06 1263.35 537.83 C1349.2 599.22 1379.5 725.52 1327.44 818.32 C1309.47 850.4 1279.19 876.72 1242.07 882.65 C1217.53 886.92 1190.85 882.34 1170.86 866.87 C1154.82 854.2 1144.44 835.27 1141.81 815.15 C1121.97 835.92 1092.18 846.61 1063.59 843.86 C1029.56 840.59 1000.99 815.39 986.73 785.35 C955.6 721.28 983.86 652.23 1035.3 608.48 C1074.61 574.41 1125.18 556.43 1174.95 544.49 C1194.83 539.77 1214.73 535.66 1234.79 532.05 C1219.71 523.68 1203.63 517.08 1187 512.46 C1070.97 479.02 968.61 558.49 885.58 629.95 C878.29 636.14 871.02 642.38 863.78 648.64 C900.25 691.49 931.58 738.74 956.74 789.09 C980.98 837.57 1000.45 890.79 997.25 945.91 C994.44 1000.89 962.41 1057.11 909.76 1077.98 C888.48 1086.49 864.68 1087.19 843.12 1079.35 C816.27 1069.84 792.27 1049.23 781.78 1022.54 C778.59 1028.68 774.55 1034.35 769.94 1039.42 C743.09 1068.64 704.09 1074.59 669.4 1055.54 C599.51 1015.67 599.33 929.25 635.36 865.82 C658.03 824.86 691.91 792.09 725.02 760 C765.66 720.72 807.36 682.55 850 645.47 C825.75 617.68 799.29 591.82 770.89 568.28 C738.38 541.47 701.55 517.36 659.25 510.94 C623.43 505.71 583.52 514.33 558.3 541.54 C556.32 543.63 554.52 545.84 552.84 548.15 C566.03 546.74 579.5 546.52 592.78 548.89 C616.21 552.93 639.05 566.85 649.98 588.55 C661.99 612.57 653.71 637.96 631.86 652.78 C612.18 666.27 584.56 670.11 563.5 657.52 C529.64 636.5 524.62 588.3 542.34 554.91 C533.75 556.21 525.18 557.87 516.61 559.62 C367.36 591.52 199.54 545.37 99.15 427.63 C200.25 543.83 367.47 588.54 515.81 555.75 C524.95 553.82 534.15 551.98 543.45 550.56 C566.96 511.51 617.14 497.54 660.27 503.81 C704.07 510.19 742.36 534.79 775.9 562.18 C804.75 585.88 831.64 611.95 856.3 639.98 C863.56 633.7 870.84 627.44 878.16 621.22 C964.37 546.73 1069.41 466.58 1190.1 501.32 C1212.59 507.59 1234.11 517.28 1253.71 529.99 C1298.14 523.05 1343.53 519.98 1388.35 525.48 C1433.07 530.58 1476.24 546.16 1514.88 569.04 C1518.26 555.77 1522.65 542.72 1528.51 530.26 C1538.48 509.27 1552.85 488.65 1574.67 478.79 C1581.95 475.6 1589.58 473.86 1597.37 472.64 C1672.94 462.1 1741.11 528.35 1811.6 547.57 C1840.8 555.8 1871.75 557.23 1901.74 552.85 C1991.62 539.77 2075.88 475.22 2100.85 386.2 C2092.94 415.72 2078.15 443.26 2058.68 466.82 Z',
  /** translate(800 748) scale(0.108 -0.108) translate(-1100 -736) */
  transform: [0.108, 0, 0, -0.108, 800 - 1100 * 0.108, 748 + 736 * 0.108] as M,
  /** stroke-width 13.333333 in path units → design units */
  strokeWidth: 13.333333 * 0.108,
};

export interface PlacedLine {
  key: LineKey; text: string; fit: number; cmds: Cmd[];
  /** The generator's getBBox() at the initial size, design units (for the Chromium comparison). */
  box: { w: number; h: number; ascent: number; descent: number };
}

/** Shapes and fits one line exactly like the generator. Returns design-unit outlines (y down). */
export function placeLine(fonts: Fonts, key: LineKey, text: string): PlacedLine {
  const spec = LINES[key];
  const font = fonts[spec.font];
  const k = spec.size / font.unitsPerEm;
  const run = font.layout(text);
  const ascent = Math.round(spec.size * (font as GlyphFont & { ascent: number }).ascent / font.unitsPerEm);
  const descent = Math.round(-spec.size * (font as GlyphFont & { descent: number }).descent / font.unitsPerEm);
  // Letter-spacing follows every character, the last included (Chromium's SVG text advance).
  // Chromium's box also reaches the ink of a glyph that overhangs the end of the run (script swashes on a
  // final o or h): measured 2026-12-06, within 0.8 units at 280 px (≈0.05 mm in print after fitting).
  const glyphs: Cmd[][][] = [];
  let pen = 0, inkRight = 0;
  run.glyphs.forEach((g, i) => {
    const pos = run.positions[i];
    const contours = glyphContours(g.path.commands, k, (pen + pos.xOffset) * k, -pos.yOffset * k);
    glyphs.push(contours);
    if (contours.length) inkRight = Math.max(inkRight, bounds(contours.flat()).r);
    pen += pos.xAdvance + (spec.letterSpacing / k) * Math.max(1, g.codePoints.length);
  });
  const w = Math.max(pen * k, inkRight), h = ascent + descent;
  const fit = w > 0 ? Math.min(1, spec.box.w / w, spec.box.h / h) : 1;
  // translate(800 y) scale(fit) translate(-(box centre)): glyph origin (0, baseline) → design space.
  const m: M = [fit, 0, 0, fit, DESIGN.w / 2 - fit * (w / 2), spec.y + fit * (ascent - h / 2)];
  const cmds = glyphs.flatMap((g) => g.flat());
  return { key, text, fit, cmds: transformCmds(cmds, m), box: { w, h, ascent, descent } };
}

export interface LayoutIssue { code: 'missing_glyphs' | 'text_too_long' | 'ink_near_edge' | 'empty'; field: LineKey | 'artwork'; detail?: string }
export type LayoutResult =
  | { ok: true; scene: Scene; lines: PlacedLine[]; clearanceMm: { l: number; t: number; r: number; b: number } }
  | { ok: false; issues: LayoutIssue[] };

/** The whole artwork for one personalization, in mm on the chosen size's trim. */
export function layoutDesign(p: Personalization, fonts: Fonts): LayoutResult {
  const issues: LayoutIssue[] = [];
  const texts: Record<LineKey, string> = { heading: printedHeading(p), names: printedNames(p), date: printedDate(p.date) };
  const lines: PlacedLine[] = [];
  for (const key of Object.keys(LINES) as LineKey[]) {
    const text = texts[key];
    const missing = missingGlyphs(fonts[LINES[key].font], text);
    if (missing.length) { issues.push({ code: 'missing_glyphs', field: key, detail: missing.join('') }); continue; }
    const line = placeLine(fonts, key, text);
    if (!line.cmds.length) { issues.push({ code: 'empty', field: key }); continue; }
    if (line.fit < MIN_FIT[key]) issues.push({ code: 'text_too_long', field: key, detail: String(Math.round(line.fit * 1000) / 1000) });
    lines.push(line);
  }
  if (issues.length) return { ok: false, issues };

  const size = sizeSpec(p.size);
  const c = COLORWAYS[p.color];
  const k = size.trimMm.w / DESIGN.w; // 4:3 trim and 4:3 design: one uniform scale, never stretched
  const toMm: M = [k, 0, 0, k, 0, 0];
  const heart = transformCmds(transformCmds(parseArtPath(HEART.d), HEART.transform), toMm);
  const scene: Scene = { trimMm: { ...size.trimMm }, paper: c.paper, shapes: [], texts: [] };
  for (const line of lines) {
    const cmds = transformCmds(line.cmds, toMm);
    const font = fonts[LINES[line.key].font];
    const em = LINES[line.key].size * line.fit * k;
    scene.shapes.push({ kind: 'fill', cmds, rule: 'nonzero', color: c.ink, role: 'text', field: line.key });
    scene.texts.push({ field: line.key, text: line.text, emMm: em, capHeightMm: capHeightMm(font, em), box: bounds(cmds), scale: line.fit });
  }
  scene.shapes.push({ kind: 'fill', cmds: heart, rule: 'nonzero', color: c.ink, role: 'ornament' });
  scene.shapes.push({ kind: 'stroke', cmds: heart, width: HEART.strokeWidth * k, color: c.ink, role: 'ornament' });

  const ink = sceneInk(scene)!;
  const clearanceMm = { l: ink.l, t: ink.t, r: size.trimMm.w - ink.r, b: size.trimMm.h - ink.b };
  if (Math.min(...Object.values(clearanceMm)) < MIN_CLEARANCE_MM) return { ok: false, issues: [{ code: 'ink_near_edge', field: 'artwork' }] };
  return { ok: true, scene, lines, clearanceMm };
}

export function issueMessage(i: LayoutIssue): string {
  const field = i.field === 'names' ? 'The names' : i.field === 'heading' ? 'The heading' : i.field === 'date' ? 'The date' : 'The artwork';
  if (i.code === 'missing_glyphs') return `${field} use a character the lettering can’t print: ${i.detail}`;
  if (i.code === 'text_too_long') return `${field} are too long to print clearly. Please shorten ${i.field === 'names' ? 'one of the names' : 'it'}.`.replace('The heading are', 'The heading is').replace('The date are', 'The date is');
  if (i.code === 'empty') return `${field} can’t be empty.`;
  return 'The artwork doesn’t fit inside the frame.';
}
