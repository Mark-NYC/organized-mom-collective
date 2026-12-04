/**
 * Our Children: personalized framed family line art (The Belonging Collection).
 *
 * The single source of truth for what a customer can choose, how it is validated, and where every
 * element sits. The browser preview (src/pages/our-children.astro), the checkout function and the
 * print renderer all import this file and ./layout.ts, so the preview IS the print geometry.
 *
 * Coordinates: the approved composition is a 928 × 1160 (4:5) "core". It was approved in the browser
 * editor (commit 0c98f7b). Every position, angle, size and limit below is copied from that editor.
 * Physical sizes place the whole core at one uniform scale on the paper (never stretched or cropped);
 * only the paper around it changes per size (PLACEMENTS).
 *
 * Frames: the standard natural wood framed poster (docs/shop/FRAMED_WALL_ART_STANDARD.md), UIDs from
 * ../wall-art/catalog.ts. Runtime-neutral: no Deno or Node APIs.
 */
import { BLEED_MM, frameBySize, frameUid, type FrameSize } from '../wall-art/catalog.ts';

export const PRODUCT_SLUG = 'our-children';
/** Bump when anything that changes printed geometry changes. Orders store it; fulfillment refuses a mismatch. */
export const DESIGN_VERSION = 'our-children-v1';

export const CORE = { w: 928, h: 1160 } as const;
/** Artwork master viewBox (public/images/shop/our-children/<n>.svg). */
export const ART_VIEWBOX = { w: 928, h: 1152 } as const;

export type ChildCount = 1 | 2 | 3;
export const CHILD_COUNTS: readonly ChildCount[] = [1, 2, 3];

export const INKS = {
  black: { label: 'Black', hex: '#171717' },
  charcoal: { label: 'Charcoal', hex: '#454545' },
  brown: { label: 'Warm brown', hex: '#514035' },
} as const;
export type InkKey = keyof typeof INKS;
export const PAPERS = {
  white: { label: 'White', hex: '#ffffff' },
  ivory: { label: 'Ivory', hex: '#f8f3e8' },
} as const;
export type PaperKey = keyof typeof PAPERS;

// ------------------------------------------------------------------------------------- lettering

export const FONT = {
  family: 'Allison',
  /** Served to the browser from here; embedded in the Edge Functions by ./assets/allison.ts. */
  path: '/fonts/our-children/allison.ttf',
  /** SHA-256 of Allison-Regular.ttf (google/fonts ofl/allison, SIL OFL 1.1). Checked on every load. */
  sha256: '990750bc970472808cef2fceaed3424c922e781aee99e57907a68a9932d3a066',
} as const;

/** Child names: "our <name>", 69 core units, starting 12 units along a short lead-in stroke. */
export const NAME_SIZE = 69;
export const LEAD_IN = 12;
export const LEAD_STROKE = 2;
/** The reversed (left-hand) name ends this far before its anchor. */
export const REVERSED_GAP = 7;
/**
 * A long name shrinks the whole "our <name>" run uniformly to fit its line (the approved editor
 * squeezed only the name horizontally, down to 12%: that distorts the lettering). Below this the
 * lettering gets too small to read, so the name is refused with a clear message instead.
 */
export const MIN_NAME_SCALE = 0.5;

/** Signature: "<surname> family", 76 units, centered, at most 690 units wide. */
export const SIGNATURE_SIZE = 76;
export const SIGNATURE_MAX_WIDTH = 690;
export const SIGNATURE_CENTER_X = CORE.w / 2;
/**
 * The hand-drawn heart that replaces the dot over the i in "family", in signature units relative to
 * the dot's center (y down), stroked 1.7 units with round ends. Copied from the approved editor.
 */
export const HEART = {
  width: 1.7,
  path: [
    ['M', 0, 5],
    ['C', -12, -2, -7, -10, 0, -4],
    ['C', 8, -12, 12, -2, 0, 5],
  ] as const,
};

export interface NameLine {
  /** Anchor in artwork units (the end of the illustration's line). */
  x: number; y: number;
  /** Rotation, degrees, clockwise. */
  angle: number;
  /** Room along the line, core units. */
  max: number;
  /** Text runs leftward and ends at the anchor (the three-child design's left-hand name). */
  reversed: boolean;
}
export interface Arrangement {
  /** Artwork scale and offset inside the core. */
  s: number; dx: number; dy: number;
  names: NameLine[];
  signatureBaseline: number;
}

/** Copied from the approved editor's `cfg` (scale, offset, [x, y, angle, max]) and signature baselines. */
export const ARRANGEMENTS: Record<ChildCount, Arrangement> = {
  1: { s: 0.76, dx: 35, dy: 50, signatureBaseline: 1000, names: [{ x: 643, y: 725, angle: -48, max: 260, reversed: false }] },
  2: {
    s: 0.85, dx: 5, dy: 35, signatureBaseline: 1000, names: [
      { x: 171, y: 537, angle: -100, max: 285, reversed: false },
      { x: 755, y: 477, angle: -78, max: 285, reversed: false },
    ],
  },
  3: {
    s: 0.65, dx: 100, dy: 5, signatureBaseline: 1110, names: [
      { x: 111, y: 1012, angle: -53, max: 185, reversed: true },
      { x: 465, y: 1060, angle: 90, max: 185, reversed: false },
      { x: 798, y: 1017, angle: 54, max: 185, reversed: false },
    ],
  },
};

// ------------------------------------------------------------------------------------- sizes

export const SIZE_KEYS = ['12x16', '16x20', '18x24', '24x32'] as const satisfies readonly FrameSize[];
export type SizeKey = typeof SIZE_KEYS[number];

/**
 * Where the 4:5 core sits on each paper. The core keeps its 4:5 shape and one uniform scale; only
 * the paper around it changes.
 *
 * The approved editor composition keeps a lot of empty paper above the hands and puts the signature
 * low: printed edge to edge, the three-child signature would sit ~10 mm above the frame's lip while
 * 75 mm stays empty at the top. So every size is placed by its INK, like a print hung in a mat:
 *   width:   the core's width as a share of the trim width;
 *   optical: the share of the spare height that goes ABOVE the ink (the rest goes below), so the
 *            drawing sits a little above the paper's center and the signature has room to breathe.
 * The ink being centered is the design's own extent (REFERENCE_INK), not the customer's names, so
 * the drawing never jumps while a name is typed. Horizontal placement is the approved one. One rule
 * for all four sizes: 16 × 20 (4:5) gets less spare paper, the 3:4 sizes more. Values set by eye on
 * framed renders of all three families at every size (docs/shop/OUR_CHILDREN.md).
 */
export const PLACEMENTS: Record<SizeKey, { width: number; optical: number }> = {
  '12x16': { width: 0.94, optical: 0.42 },
  '16x20': { width: 0.94, optical: 0.42 },
  '18x24': { width: 0.94, optical: 0.42 },
  '24x32': { width: 0.94, optical: 0.42 },
};

/**
 * Each design's ink, top to bottom, in core units: the artwork (and, for two children, the names at
 * their full line length) down to the signature's descenders. Measured from the masters with the
 * default names; tests/our-children.test.ts re-measures them.
 */
export const REFERENCE_INK: Record<ChildCount, { top: number; bottom: number }> = {
  1: { top: 294, bottom: 1016 },
  2: { top: 214, bottom: 1016 },
  3: { top: 176, bottom: 1126 },
};

/**
 * Frame rebate (~5 mm, FRAME_COVER_MM) plus room so nothing looks pinched against the moulding.
 * The renderer refuses any file with ink closer than this to the trim.
 */
export const INK_CLEARANCE_MM = 8;

export interface SizeSpec {
  key: SizeKey; label: string; variantKey: string; productUid: string;
  trimMm: { w: number; h: number };
  /** Default website price, US shipping included (the wall art ladder). Live prices come from the database. */
  defaultPriceCents: number;
}
export const SIZES: readonly SizeSpec[] = SIZE_KEYS.map((key) => {
  const f = frameBySize(key)!;
  return { key, label: f.label, variantKey: `wood-${key}`, productUid: frameUid(f), trimMm: f.trimMm, defaultPriceCents: f.defaultPriceCents };
});
export const sizeSpec = (key: SizeKey) => SIZES.find((s) => s.key === key)!;
export const isSizeKey = (v: unknown): v is SizeKey => typeof v === 'string' && (SIZE_KEYS as readonly string[]).includes(v);

/** mm per core unit and the core's top-left corner on the trim, mm. */
export interface Placement { k: number; x0: number; y0: number; trimMm: { w: number; h: number }; bleedMm: number }
export function placement(size: SizeKey, count: ChildCount): Placement {
  const { trimMm } = sizeSpec(size);
  const p = PLACEMENTS[size];
  const k = (trimMm.w * p.width) / CORE.w;
  const x0 = (trimMm.w - CORE.w * k) / 2;
  const ink = REFERENCE_INK[count];
  const spare = trimMm.h - (ink.bottom - ink.top) * k;
  return { k, x0, y0: spare * p.optical - ink.top * k, trimMm, bleedMm: BLEED_MM };
}

// ------------------------------------------------------------------------------------- personalization

export interface Personalization {
  count: ChildCount;
  /** Exactly `count` names, in the design's order (left to right). */
  names: string[];
  surname: string;
  ink: InkKey;
  paper: PaperKey;
  size: SizeKey;
}

export const NAME_MAX = 24;
export const SURNAME_MAX = 32;
/** Letters in any script, combining accents, spaces, hyphens, apostrophes and periods. */
const NAME_CHARS = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

export const DEFAULT_NAMES: Record<ChildCount, string[]> = { 1: ['Philip'], 2: ['Philip', 'Andrew'], 3: ['Philip', 'Andrew', 'Anna'] };
export const DEFAULT_DESIGN: Personalization = { count: 2, names: DEFAULT_NAMES[2], surname: 'Smith', ink: 'black', paper: 'white', size: '16x20' };

/** One clean spelling: Unicode NFC, straight apostrophes curled, runs of spaces collapsed. */
export const cleanText = (s: string) => s.normalize('NFC').replace(/'/g, '’').replace(/\s+/g, ' ').trim();

export type FieldError = { field: string; code: 'required' | 'too_long' | 'characters' | 'invalid' };

export function normalizePersonalization(raw: unknown): { ok: true; value: Personalization } | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const count = Number(r.count) as ChildCount;
  if (!CHILD_COUNTS.includes(count)) return { ok: false, errors: [{ field: 'count', code: 'invalid' }] };
  const namesRaw = Array.isArray(r.names) ? r.names : [];
  if (namesRaw.length !== count) errors.push({ field: 'names', code: 'invalid' });
  const text = (field: string, v: unknown, max: number) => {
    const s = typeof v === 'string' ? cleanText(v) : '';
    if (!s) errors.push({ field, code: 'required' });
    else if ([...s].length > max) errors.push({ field, code: 'too_long' });
    else if (!NAME_CHARS.test(s)) errors.push({ field, code: 'characters' });
    return s;
  };
  const names = namesRaw.slice(0, count).map((n, i) => text(`name${i}`, n, NAME_MAX));
  const surname = text('surname', r.surname, SURNAME_MAX);
  const ink = r.ink as InkKey, paper = r.paper as PaperKey, size = r.size as SizeKey;
  if (!(typeof ink === 'string' && ink in INKS)) errors.push({ field: 'ink', code: 'invalid' });
  if (!(typeof paper === 'string' && paper in PAPERS)) errors.push({ field: 'paper', code: 'invalid' });
  if (!isSizeKey(size)) errors.push({ field: 'size', code: 'invalid' });
  return errors.length ? { ok: false, errors } : { ok: true, value: { count, names, surname, ink, paper, size } };
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
