/**
 * Portrait monogram, engine family-names@3: oversized serif initial, the surname written in script with
 * the font's OWN beginning and ending swash glyphs, and a classic serif established date.
 *
 * Nothing is drawn onto the lettering: the swashes are glyph outlines chosen by the font's OpenType features
 * (the font's registered swashSets, e.g. ss01 / ss02 / ss03 = short / long / extra-long), shaped by the same
 * fontkit call in the browser preview and in the print PDF. The engine only chooses WHICH swash length to ask
 * for: the style's fixed length, or (auto) the shortest set whose swashes reach toward both frame edges at a
 * comfortable letter size. A script font without swash sets is set with its default features.
 * family-names@2 (Allura + attached curves) stays registered and unchanged. Runtime-neutral.
 */
import type { StackConfig, ComposeContext, SwashLength } from './compose.ts';
import { STUDIO_FONTS, isFontKey } from './fonts.ts';
import type { Values } from './personalization.ts';
import { translate, scale, transformCmds, bounds, type GlyphFont } from './geometry.ts';
import { shapeLine, missingGlyphs, capHeightMm, sceneInk, type Scene, type EngineResult, type Issue } from './scene.ts';

export const SWASH_SETS = ['ss01', 'ss02', 'ss03'] as const;
export type SwashSet = typeof SWASH_SETS[number];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2025-04-27" -> "April 27, 2025"; "2025-04" -> "April 2025"; "2025" -> "2025". */
export function establishedLabel(date: string): string {
  const [year, month, day] = date.split('-');
  if (!month) return year;
  return day ? `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}` : `${MONTHS[Number(month) - 1]} ${year}`;
}

/** The monogram initial: first letter of the surname, ignoring a leading apostrophe or hyphen. */
export function monogramInitial(surname: string): string {
  const first = Array.from(surname.normalize('NFC')).find((c) => /\p{L}/u.test(c)) ?? '';
  return first.toLocaleUpperCase('en-US');
}

/** Script text: lowercase, curly apostrophe, single spaces. */
export function scriptText(surname: string): string {
  return surname.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/'/g, '’').toLocaleLowerCase('en-US');
}

/** Layout plan for the surname: which swash set, at what size. Exported for the typography test bench. */
export function planSurname(font: GlyphFont, text: string, spanMm: number, maxHeightMm: number,
  sets: readonly string[] = SWASH_SETS, length: SwashLength = 'auto', maxXHeightMm = Infinity, shape = shapeLine) {
  const order = ['short', 'long', 'extra-long'];
  const candidates: (string | null)[] = !sets.length ? [null]
    : length === 'auto' ? [...sets] : [sets[Math.min(sets.length - 1, order.indexOf(length))]];
  let best: { set: string | null; em: number; reach: number } | null = null;
  for (const set of candidates) {
    const unit = shape(font, text, 1, 0, set ? [set] : undefined);
    if (!unit.ink) continue;
    const w = unit.ink.r - unit.ink.l, h = unit.ink.b - unit.ink.t;
    const em = Math.min(spanMm / w, maxHeightMm / h, maxXHeightMm / xHeightUnits(font));
    const reach = (w * em) / spanMm;          // 1 = the swashes touch both edge guides
    best = { set, em, reach };
    if (reach > 0.985) break;                  // shortest set that reaches the edges
  }
  return best;
}

/** Apply Barokah’s entry and exit alternates only to the ends of the surname. */
function shapeBarokah(font: GlyphFont, text: string, em: number) {
  const letters = Array.from(text);
  const first = letters.findIndex((letter) => /\p{L}/u.test(letter));
  const last = letters.findLastIndex((letter) => /\p{L}/u.test(letter));
  if (first < 0 || first === last) return shapeLine(font, text, em);
  const parts = [
    shapeLine(font, letters.slice(0, first).join(''), em),
    shapeLine(font, letters[first], em, 0, ['salt']),
    shapeLine(font, letters.slice(first + 1, last).join(''), em),
    shapeLine(font, letters[last], em, 0, ['swsh']),
    shapeLine(font, letters.slice(last + 1).join(''), em),
  ];
  let advance = 0;
  const cmds = parts.flatMap((part) => {
    const positioned = transformCmds(part.cmds, translate(advance, 0));
    advance += part.advance;
    return positioned;
  });
  return { cmds, advance, ink: cmds.length ? bounds(cmds) : null };
}

/** x-height as a share of the em, from the font's OS/2 table (falls back to OMC Signature's 0.29). */
function xHeightUnits(font: GlyphFont): number {
  const f = font as unknown as { xHeight?: number; unitsPerEm?: number };
  return f.xHeight && f.unitsPerEm ? f.xHeight / f.unitsPerEm : 0.29;
}

export function composeMonogramV3(c: StackConfig, values: Values, ctx: ComposeContext): EngineResult {
  const { w, h } = ctx.trimMm;
  if (w >= h) return { ok: false, issues: [{ code: 'aspect_unsupported' }] };
  const surname = typeof values.surname === 'string' ? values.surname.trim() : '';
  const date = typeof values.established === 'string' ? values.established.trim() : '';
  if (!surname || !date) return { ok: false, issues: [{ code: 'empty' }] };
  const [initialEl, scriptEl, dateEl] = c.elements;
  if (initialEl?.type !== 'text' || scriptEl?.type !== 'text' || dateEl?.type !== 'text') return { ok: false, issues: [{ code: 'empty', detail: 'missing text style' }] };
  const serif = ctx.fonts[initialEl.style.font], script = ctx.fonts[scriptEl.style.font], dateFont = ctx.fonts[dateEl.style.font];
  if (!serif || !script || !dateFont) return { ok: false, issues: [{ code: 'asset_missing' }] };

  const scene: Scene = { trimMm: { w, h }, paper: c.palette.paper, shapes: [], texts: [] };
  const issues: Issue[] = [];
  const ink = c.palette.ink;
  const initial = monogramInitial(surname);
  const name = scriptText(surname);
  const label = `Est. ${establishedLabel(date)}`;
  for (const [font, text, field] of [[serif, initial, 'surname'], [script, name, 'surname'], [dateFont, label, 'established']] as const) {
    const missing = missingGlyphs(font, text);
    if (missing.length) issues.push({ code: 'missing_glyphs', field, detail: missing.join('') });
  }
  if (!initial) issues.push({ code: 'missing_glyphs', field: 'surname' });
  if (issues.length) return { ok: false, issues };

  // Sizes first, positions second: the three parts are stacked with measured ink gaps (no ascender can touch the
  // initial, whatever the surname) and the whole group is centred with a slight optical lift.
  // ---- oversized initial (cap height ~37 % of the trim height)
  const capUnit = shapeLine(serif, initial, 1);
  const iw = capUnit.ink!.r - capUnit.ink!.l, ih = capUnit.ink!.b - capUnit.ink!.t;
  const iem = Math.min((w * 0.56) / iw, (h * 0.37) / ih);
  const irun = shapeLine(serif, initial, iem);

  // ---- surname in script: swashes run toward both frame edges
  const edge = ctx.clearanceMm + w * 0.022;
  const span = w - 2 * edge;
  const scriptKey = scriptEl.style.font;
  const sets = isFontKey(scriptKey) ? ((STUDIO_FONTS[scriptKey] as { swashSets?: readonly string[] }).swashSets ?? []) : [];
  // x-height ceiling (5 % of the trim height): wide script fonts would otherwise fill the width with short swashes
  const shape = scriptKey === 'barokah' ? shapeBarokah : shapeLine;
  const plan = planSurname(script, name, span, h * 0.2, sets, scriptEl.style.swash ?? 'auto', h * 0.05, shape);
  if (!plan) return { ok: false, issues: [{ code: 'empty', field: 'surname' }] };
  const minEm = ctx.minCapHeightMm * 1.6 / xHeightUnits(script);
  // Give very wide Barokah names a little horizontal compression before reducing their printed height.
  const nameEm = scriptKey === 'barokah' && plan.em < minEm ? Math.min(minEm, plan.em / 0.78) : plan.em;
  const shaped = shape(script, name, nameEm, 0, plan.set ? [plan.set] : undefined);
  const nameCmds = nameEm === plan.em ? shaped.cmds : transformCmds(shaped.cmds, scale(plan.em / nameEm, 1));
  const run = { cmds: nameCmds, ink: bounds(nameCmds) };
  const xh = xHeightUnits(script) * nameEm;

  // ---- established date: classic serif, lightly letterspaced
  const dateEm = Math.min(w * 0.038, (span * 0.8) / Math.max(1e-6, (shapeLine(dateFont, label, 1, 60).ink?.r ?? 1)));
  const drun = shapeLine(dateFont, label, dateEm, 60);

  // vertical stack (y down, baseline-relative boxes from shapeLine)
  const gapInitial = Math.max(h * 0.03, xh * 0.6);        // initial bottom -> highest script ink
  const gapDate = Math.max(h * 0.045, xh * 1.1);           // lowest script ink (or the x-height band) -> date caps
  const nameTop = Math.min(run.ink!.t, -xh * 1.9);         // reserve ascender room even for names without ascenders
  const nameBottom = Math.max(run.ink!.b, xh * 0.9);
  const stackH = ih * iem + gapInitial + (nameBottom - nameTop) + gapDate + (drun.ink!.b - drun.ink!.t);
  let y = h * 0.495 - stackH / 2;
  const icmds = transformCmds(irun.cmds, translate(w / 2 - (irun.ink!.l + irun.ink!.r) / 2, y - irun.ink!.t));
  y += ih * iem + gapInitial;
  const baseline = y - nameTop;
  const ncmds = transformCmds(run.cmds, translate(w / 2 - (run.ink!.l + run.ink!.r) / 2, baseline));
  y = baseline + nameBottom + gapDate;
  const dcmds = transformCmds(drun.cmds, translate(w / 2 - (drun.ink!.l + drun.ink!.r) / 2, y - drun.ink!.t));

  scene.shapes.push({ kind: 'fill', cmds: icmds, rule: 'nonzero', color: ink, role: 'text', field: 'surname' });
  scene.texts.push({ field: 'surname', text: initial, emMm: iem, capHeightMm: capHeightMm(serif, iem), box: bounds(icmds), scale: 1 });
  scene.shapes.push({ kind: 'fill', cmds: ncmds, rule: 'nonzero', color: ink, role: 'text', field: 'surname' });
  scene.texts.push({ field: 'surname', text: name, emMm: nameEm, capHeightMm: xh, box: bounds(ncmds), scale: plan.em / nameEm });
  if (xh + 1e-6 < ctx.minCapHeightMm * 1.6) issues.push({ code: 'text_too_long', field: 'surname', detail: 'surname would print too small' });
  scene.shapes.push({ kind: 'fill', cmds: dcmds, rule: 'nonzero', color: ink, role: 'text', field: 'established' });
  const dcap = capHeightMm(dateFont, dateEm);
  scene.texts.push({ field: 'established', text: label, emMm: dateEm, capHeightMm: dcap, box: bounds(dcmds), scale: 1 });
  if (dcap < ctx.minCapHeightMm) issues.push({ code: 'text_too_small', field: 'established' });

  const all = sceneInk(scene);
  if (!all || all.l < ctx.clearanceMm || all.r > w - ctx.clearanceMm || all.t < ctx.clearanceMm || all.b > h - ctx.clearanceMm) issues.push({ code: 'ink_outside_safe_area' });
  return issues.length ? { ok: false, issues, scene } : { ok: true, scene };
}
