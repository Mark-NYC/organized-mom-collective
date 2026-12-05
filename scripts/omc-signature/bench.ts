/**
 * OMC Signature typography bench: renders the real font through the production code path (fontkit shaping with
 * OpenType features -> glyph outlines -> Scene/SVG, the same outlines the print PDF draws) into review sheets.
 *
 *   node scripts/omc-signature/bench.mjs [--only=surnames,monograms] [--out=design/fonts/omc-signature/sheets]
 *
 * Sheets: lowercase, beginning / ending / standalone alternates for every swash set, all 676 letter pairs,
 * surnames (short, long, ascenders, descenders, accents, punctuation) and complete monogram artwork at every
 * framed size. Passing tests is not the same as good typography: open the sheets and look.
 */
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { loadStudioFonts, type FontKey, type FontSet } from '../../supabase/functions/_shared/studio/fonts';
import { shapeLine } from '../../supabase/functions/_shared/studio/scene';
import { cmdsToD, renderSceneSvg } from '../../supabase/functions/_shared/studio/render';
import { translate, transformCmds, type GlyphFont } from '../../supabase/functions/_shared/studio/geometry';
import { engineByRef } from '../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../supabase/functions/_shared/studio/products';
import { frontMockup } from '../../supabase/functions/_shared/studio/mockups';
import type { DesignRecord } from '../../supabase/functions/_shared/studio/design';

export const SURNAMES = ['goering', 'hanson', 'anderson', 'bennett', 'montgomery', 'smith', 'williams', 'ng', 'o’brien', 'rodriguez'];
export const EXTRA_NAMES = {
  short: ['li', 'ox', 'yu', 'day', 'fox', 'ray'],
  long: ['christensen', 'vanderbilt', 'kowalczyk', 'fitzgerald', 'hollingsworth', 'zimmerman'],
  ascenders: ['hellbeck', 'fields', 'tidwell', 'blackwell', 'kittle'],
  descenders: ['quigley', 'pugh', 'yazzie', 'jaggers', 'gyllenhaal', 'pappas'],
  accents: ['muñoz', 'gonzález', 'müller', 'françois', 'peña', 'zoë', 'ångström', 'dvořák', 'renée'],
  punctuation: ['o’neil', 'd’angelo', 'smith-jones', 'st. james', 'van der berg', 'mc’kay'],
};

export type Cell = { text: string; features?: string[]; caption?: string };
export interface Sheet { name: string; title: string; cells: Cell[]; cols: number; cellW: number; cellH: number; em: number }

export async function loadFonts(keys: FontKey[]): Promise<FontSet> {
  return loadStudioFonts(fontkit as never, async (f) => new Uint8Array(readFileSync(`public${f}`)), keys);
}

/** One sheet as an SVG: every cell drawn with the real outlines, fitted (never stretched) into its box. */
export function sheetSvg(s: Sheet, script: GlyphFont, label: GlyphFont): string {
  const rows = Math.ceil(s.cells.length / s.cols);
  const W = s.cols * s.cellW + 80, H = rows * s.cellH + 140;
  const parts: string[] = [`<rect width="${W}" height="${H}" fill="#faf8f2"/>`];
  const title = shapeLine(label, s.title, 28);
  parts.push(`<path fill="#3a342d" d="${cmdsToD(transformCmds(title.cmds, translate(40, 70)))}"/>`);
  s.cells.forEach((c, i) => {
    const x = 40 + (i % s.cols) * s.cellW, y = 110 + Math.floor(i / s.cols) * s.cellH;
    parts.push(`<rect x="${x + 4}" y="${y + 4}" width="${s.cellW - 8}" height="${s.cellH - 8}" fill="#fff" stroke="#e6e0d6"/>`);
    const run = shapeLine(script, c.text, s.em, 0, c.features);
    if (run.ink) {
      const iw = run.ink.r - run.ink.l, ih = run.ink.b - run.ink.t;
      const k = Math.min(1, (s.cellW - 40) / iw, (s.cellH - 50) / ih);
      const run2 = k < 1 ? shapeLine(script, c.text, s.em * k, 0, c.features) : run;
      const ink = run2.ink!;
      const cmds = transformCmds(run2.cmds, translate(x + s.cellW / 2 - (ink.l + ink.r) / 2, y + (s.cellH - 22) / 2 - (ink.t + ink.b) / 2));
      parts.push(`<path fill="#171513" d="${cmdsToD(cmds)}"/>`);
    }
    const cap = shapeLine(label, c.caption ?? `${c.text}${c.features?.length ? ' · ' + c.features.join(' ') : ''}`, 13);
    parts.push(`<path fill="#9a8f82" d="${cmdsToD(transformCmds(cap.cmds, translate(x + 12, y + s.cellH - 14)))}"/>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${parts.join('')}</svg>`;
}

const AZ = [...'abcdefghijklmnopqrstuvwxyz'];

export function sheets(): Sheet[] {
  const out: Sheet[] = [];
  out.push({ name: '01-lowercase', title: 'OMC Signature · lowercase (default features: calt)', cols: 6, cellW: 380, cellH: 380, em: 300,
    cells: AZ.map((c) => ({ text: c })) });
  out.push({ name: '02-alphabet-runs', title: 'Running text: every letter joined', cols: 1, cellW: 2600, cellH: 420, em: 300,
    cells: ['abcdefghijklm', 'nopqrstuvwxyz', 'oaobocodoeofogohoiojokolomon', 'ooopoqorosotouovowoxoyoz', 'bavawabebvewe'].map((t) => ({ text: t })) });
  for (const [set, label] of [['ss01', 'medium'], ['ss02', 'long'], ['ss03', 'extra-long']] as const) {
    out.push({ name: `03-beginning-${set}`, title: `Beginning swashes (${set}, ${label}): first letter of a word`, cols: 4, cellW: 640, cellH: 300, em: 160,
      cells: AZ.map((c) => ({ text: c + 'an', features: [set], caption: `${c}.init · ${set}` })) });
    out.push({ name: `04-ending-${set}`, title: `Ending swashes (${set}, ${label}): last letter of a word`, cols: 4, cellW: 640, cellH: 300, em: 160,
      cells: AZ.map((c) => ({ text: 'an' + c, features: [set], caption: `${c}.fina · ${set}` })) });
    out.push({ name: `05-standalone-${set}`, title: `Standalone letters (${set}): beginning and ending swash on one letter`, cols: 4, cellW: 640, cellH: 300, em: 160,
      cells: AZ.map((c) => ({ text: c, features: [set], caption: `${c}.isol · ${set}` })) });
  }
  out.push({ name: '06-pairs', title: 'All 676 lowercase pairs (calt)', cols: 26, cellW: 150, cellH: 190, em: 90,
    cells: AZ.flatMap((a) => AZ.map((b) => ({ text: a + b, caption: a + b }))) });
  out.push({ name: '07-surnames', title: 'Surnames: medium, long and extra-long swashes', cols: 3, cellW: 900, cellH: 330, em: 130,
    cells: ['goering', 'hanson', 'anderson', 'bennett', 'montgomery', 'smith', 'williams', 'ng', 'o’brien', 'rodriguez'].flatMap((n) => ['ss01', 'ss02', 'ss03'].map((f) => ({ text: n, features: [f] }))) });
  out.push({ name: '08-name-stress', title: 'Short, long, ascender, descender, accent and punctuation names (ss01)', cols: 3, cellW: 900, cellH: 330, em: 130,
    cells: Object.entries(EXTRA_NAMES).flatMap(([k, names]) => names.map((n) => ({ text: n, features: ['ss01'], caption: `${k}: ${n}` }))) });
  out.push({ name: '09-accents', title: 'Accented letters and punctuation', cols: 1, cellW: 2600, cellH: 380, em: 260,
    cells: ['áàâäãåçéèêëíìîïñóòôöõúùûüýÿ', 'čšžřńśźć', 'o’brien-smith st. james'].map((t) => ({ text: t })) });
  return out;
}

/** Complete monogram artwork for every framed size, from the design seed and the registered engine. */
export function monogramSvgs(fonts: FontSet, names: string[], established: string[]) {
  const d = JSON.parse(readFileSync('design/studio/designs/family-monogram.json', 'utf8')) as DesignRecord;
  const engine = engineByRef(d.engine)!;
  const line = lineById(d.line)!;
  const out: { name: string; svg: string; ok: boolean; issues: string }[] = [];
  for (const size of line.sizes) {
    names.forEach((surname, i) => {
      const r = engine.render(d.config, { surname, established: established[i % established.length] }, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      if (!r.scene) { out.push({ name: `${size.size}-${surname}`, svg: '', ok: false, issues: JSON.stringify(r.ok ? [] : r.issues) }); return; }
      out.push({ name: `${size.size}-${surname}`, svg: frontMockup(r.scene, { w: 1400, h: 1400 }, 0.9, '#efe9e0'), ok: r.ok, issues: r.ok ? '' : JSON.stringify(r.issues) });
    });
  }
  return { out, trimSvg: (surname: string, size: string, est: string) => {
    const s = line.sizes.find((x) => x.size === size)!;
    const r = engine.render(d.config, { surname, established: est }, { trimMm: s.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
    return r.scene ? renderSceneSvg(r.scene, { widthPx: 1800 }) : '';
  } };
}
