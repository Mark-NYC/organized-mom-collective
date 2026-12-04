import { BLEED_MM, FRAMES, frameUid } from '../wall-art/catalog.ts';
import { fonts } from './glyphs.ts';

export const sizes = FRAMES.filter(({ size }) => size === '12x16' || size === '18x24');
export const styles = { e: 'Elegant Serif', v: 'Vintage Serif' };
export const palettes = {
  ivory: { label: 'Ivory & Ink', paper: '#f2eadb', ink: '#25211d' },
  rust: { label: 'Rust & Butter', paper: '#934f3b', ink: '#f9e7a3' },
  olive: { label: 'Olive & Cream', paper: '#4c5135', ink: '#f7ecd5' },
  oxblood: { label: 'Oxblood & Blush', paper: '#582832', ink: '#f7d6cc' },
};
type Glyph = { path: string; x: number; y: number; scale: number };

function line(text: string, font: string, size: number, tracking: number, center: number, y: number, maxWidth: number): Glyph[] {
  const [units, glyphs] = fonts[font];
  const characters = [...text].map(char => glyphs[char]);
  if (characters.some(glyph => !glyph)) throw new Error('Use letters, numbers, spaces, or punctuation supported by the preview.');
  const width = characters.reduce((sum, glyph) => sum + glyph[0], 0) + tracking * (characters.length - 1);
  const scale = Math.min(size / units, maxWidth / width);
  let x = center - width * scale / 2;
  return characters.map(([advance, path]) => {
    const glyph = { path, x, y, scale };
    x += (advance + tracking) * scale;
    return glyph;
  }).filter(glyph => glyph.path);
}

export function layoutDesign(design: Record<string, unknown>) {
  const frame = sizes.find(option => option.size === design.size);
  if (!frame) throw new Error('Choose a print size.');
  if (design.style !== 'e' && design.style !== 'v') throw new Error('Choose a font style.');
  if (design.palette !== 'ivory' && design.palette !== 'olive' && design.palette !== 'oxblood' && design.palette !== 'rust') throw new Error('Choose a color.');
  const name = typeof design.family === 'string' ? design.family.trim().replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').normalize().toUpperCase() : '';
  if (!name || name.length > 60) throw new Error('Enter a family name up to 60 characters.');
  const years = typeof design.years === 'string' ? design.years.trim().split(/[\s,]+/) : [];
  if (years.length < 2 || years.length > 8 || years.some(year => !/^[1-9][0-9]{3}$/.test(year))) throw new Error('Enter 2 to 8 four-digit years.');
  const { w, h } = frame.trimMm;
  const cell = h * .66 / years.length;
  const glyphs = [
    ...line(name, 's', w * .053, 145, w / 2, h * .114, w * .82),
    ...years.flatMap((year, index) => line(year, design.style as 'e' | 'v', Math.min(cell * 1.16, w * .34), 0, w / 2, h * .16 + cell * (index + .82), w * .73)),
    ...line('THE YEARS THAT MADE US', 's', w * .034, 170, w / 2, h * .914, w * .76),
  ];
  return {
    w, h, bleed: BLEED_MM, glyphs, productUid: frameUid(frame),
    ...palettes[design.palette], rule: { x: w * .19, y: h * .865, width: w * .62, height: w * .0014 },
  };
}

export function previewSvg(layout: ReturnType<typeof layoutDesign>) {
  const { w, h, paper, ink, glyphs, rule } = layout;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${paper}"/><g fill="${ink}"><rect x="${rule.x}" y="${rule.y}" width="${rule.width}" height="${rule.height}"/>${glyphs.map(({ path, x, y, scale }) => `<path d="${path}" transform="translate(${x} ${y}) scale(${scale} ${-scale})"/>`).join('')}</g></svg>`;
}
