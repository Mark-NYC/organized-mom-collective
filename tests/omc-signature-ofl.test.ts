// OMC Signature (WindSong + swash glyphs, SIL OFL 1.1) and the three-font review switch of family-names@3.
// Technical gates only: look at the review sheets before approving a change to the lettering.
import { beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { STUDIO_FONTS, loadStudioFonts, type FontSet } from '../supabase/functions/_shared/studio/fonts';
import { engineByRef } from '../supabase/functions/_shared/studio/engines';
import { lineById } from '../supabase/functions/_shared/studio/products';
import { monogramInitial, scriptText } from '../supabase/functions/_shared/studio/monogram-v3';
import type { DesignRecord } from '../supabase/functions/_shared/studio/design';
import type { StackConfig } from '../supabase/functions/_shared/studio/compose';

type FkGlyph = { name: string; path: { commands: { command: string; args: number[] }[] }; bbox: { minX: number; minY: number; maxX: number; maxY: number } };
type FkFont = {
  layout(t: string, f?: string[]): { glyphs: FkGlyph[] };
  getName(k: string): string | null;
  directory: { tables: Record<string, unknown> };
  'OS/2': { winAscent?: number; winDescent?: number; usWinAscent?: number; usWinDescent?: number };
  numGlyphs: number;
  getGlyph(id: number): FkGlyph;
};

const FILE = 'public/fonts/omc-signature-ofl/OMCSignature-Regular.ttf';
const WS = 'public/fonts/windsong/WindSong-Regular.ttf';
const AZ = [...'abcdefghijklmnopqrstuvwxyz'];
const SETS = ['ss01', 'ss02', 'ss03'];
let font: FkFont, windsong: FkFont, fonts: FontSet;
const names = (f: FkFont, t: string, feats?: string[]) => f.layout(t, feats).glyphs.map((g) => g.name);
const seed = () => JSON.parse(readFileSync('design/studio/designs/family-monogram.json', 'utf8')) as DesignRecord;

beforeAll(async () => {
  font = fontkit.create(new Uint8Array(readFileSync(FILE))) as unknown as FkFont;
  windsong = fontkit.create(new Uint8Array(readFileSync(WS))) as unknown as FkFont;
  fonts = await loadStudioFonts(fontkit, async (f) => new Uint8Array(readFileSync(`public${f}`)),
    ['omc-signature', 'omc-signature-original', 'windsong', 'libre-baskerville', 'cormorant-garamond']);
});

describe('OMC Signature font file (modified WindSong, OFL)', () => {
  it('is registered with pinned checksums and the OFL beside both fonts', () => {
    for (const [key, file] of [['omc-signature', FILE], ['windsong', WS]] as const) {
      const spec = STUDIO_FONTS[key];
      expect(`public${spec.file}`).toBe(file);
      expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(spec.sha256);
      expect(readFileSync(`public${spec.license}`, 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    }
  });
  it('is renamed and keeps the WindSong copyright, as the OFL requires for a modified version', () => {
    expect(font.getName('fontFamily')).toBe('OMC Signature');
    expect(font.getName('postscriptName')).toBe('OMCSignature-Regular');
    expect(font.getName('copyright')).toContain('The WindSong Project Authors');
    expect(font.getName('copyright')).toContain('Organized Mom Collective');
  });
  it('has the required tables and ink inside its line metrics (no clipping)', () => {
    for (const t of ['glyf', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'GSUB']) expect(font.directory.tables, t).toHaveProperty(t);
    const os2 = font['OS/2'];
    const asc = os2.winAscent ?? os2.usWinAscent!, desc = os2.winDescent ?? os2.usWinDescent!;
    for (let i = 0; i < font.numGlyphs; i++) {
      const g = font.getGlyph(i);
      if (!g.path.commands.length) continue;
      expect(g.bbox.maxY, g.name).toBeLessThanOrEqual(asc);
      expect(-g.bbox.minY, g.name).toBeLessThanOrEqual(desc);
    }
  });
  it('keeps WindSong’s own lettering and joins unchanged in running text', () => {
    for (const t of ['goering hanson anderson bennett', 'montgomery smith williams ng', 'o’brien rodriguez', 'abcdefghijklmnopqrstuvwxyz']) {
      expect(names(font, t)).toEqual(names(windsong, t));
    }
  });
  it('has non-empty beginning, ending and standalone swash glyphs for every letter at three lengths', () => {
    for (const set of SETS) {
      const n = set.slice(-1);
      for (const c of AZ) {
        const ini = font.layout(`${c}nn`, [set]).glyphs[0];
        const fin = font.layout(`nn${c}`, [set]).glyphs[2];
        const iso = font.layout(c, [set]).glyphs[0];
        expect([ini.name, fin.name, iso.name]).toEqual([`${c}.ini${n}`, `${c}.fin${n}`, `${c}.iso${n}`]);
        for (const g of [ini, fin, iso]) expect(g.path.commands.length, g.name).toBeGreaterThan(8);
      }
    }
  });
  it('the swash glyphs really are longer at each set', () => {
    for (const c of AZ) {
      const span = (set: string, t: string, i: number) => { const b = font.layout(t, [set]).glyphs[i].bbox; return b.maxX - b.minX; };
      expect(span('ss02', `${c}n`, 0), c).toBeGreaterThan(span('ss01', `${c}n`, 0));
      expect(span('ss03', `${c}n`, 0), c).toBeGreaterThan(span('ss02', `${c}n`, 0));
      expect(span('ss03', `n${c}`, 1), c).toBeGreaterThan(span('ss01', `n${c}`, 1));
    }
  });
  it('puts swashes only on the outside of the whole surname', () => {
    expect(names(font, 'o’brien', ['ss02'])).toEqual(['o.ini2', 'quoteright', 'b.002', 'r.002', 'i.001', 'e.001', 'n.fin2']);
    expect(names(font, 'smith-jones', ['ss02']).filter((g) => /\.(ini|fin|iso)\d$/.test(g))).toEqual(['s.ini2', 's.fin2']);
    expect(names(font, 'van der berg', ['ss02']).filter((g) => /\.(ini|fin|iso)\d$/.test(g))).toEqual(['v.ini2', 'g.fin2']);
    expect(names(font, 'ng', ['ss01'])).toEqual(['n.ini1', 'g.fin1']);
  });
});

describe('family-names@3 with the three review fonts', () => {
  const SURNAMES = ['Goering', 'Hanson', 'Anderson', 'Bennett', 'Montgomery', 'Smith', 'Williams', 'Ng', 'O’Brien', 'Rodriguez', 'Hollingsworth', 'Smith-Jones'];
  const withFont = (cfg: StackConfig, font: string, swash?: string): StackConfig =>
    ({ ...cfg, elements: cfg.elements.map((e, i) => (i === 1 && e.type === 'text' ? { ...e, style: { ...e.style, font, ...(swash ? { swash } : {}) } } : e)) }) as StackConfig;

  it('renders every review font and swash length at every size, inside the safe area', () => {
    const d = seed();
    const engine = engineByRef(d.engine)!;
    const line = lineById(d.line)!;
    for (const [key, lengths] of [['omc-signature', ['auto', 'short', 'long', 'extra-long']], ['omc-signature-original', ['auto', 'extra-long']], ['windsong', ['auto']]] as const) {
      for (const swash of lengths) {
        const cfg = withFont(d.config as StackConfig, key, swash);
        expect(engine.problems(cfg, {})).toEqual([]);
        for (const size of line.sizes) for (const surname of SURNAMES) {
          const r = engine.render(cfg, { surname, established: '2025-04-27' }, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
          expect(r.ok, `${key} ${swash} ${size.size} ${surname} ${JSON.stringify(r.ok ? '' : r.issues)}`).toBe(true);
          if (r.ok) expect(r.scene.texts.map((t) => t.text)).toEqual([monogramInitial(surname), scriptText(surname), 'Est. April 27, 2025']);
        }
      }
    }
  });
  it('a fixed swash length uses that stylistic set; auto gives short names longer swashes', () => {
    const d = seed();
    const line = lineById(d.line)!;
    const size = line.sizes.find((s) => s.size === '16x20')!;
    const width = (surname: string, swash: string) => {
      const r = engineByRef(d.engine)!.render(withFont(d.config as StackConfig, 'omc-signature', swash), { surname, established: '2025' }, { trimMm: size.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      return r.scene!.texts[1].emMm;
    };
    // longer swashes on the same name leave less room for the letters
    expect(width('Hanson', 'short')).toBeGreaterThan(width('Hanson', 'extra-long'));
    const xh = (surname: string) => width(surname, 'auto');
    expect(xh('Ng')).toBeLessThanOrEqual(size.trimMm.h * 0.05 / 0.268 + 1e-6);
  });
});
