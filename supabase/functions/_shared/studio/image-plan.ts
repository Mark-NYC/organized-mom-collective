/**
 * Gemini Listing Image Studio: the customer-facing image plan for one design version.
 *
 * Every listing image a buyer sees (Etsy, website, Pinterest) is generated in Gemini from prompts written here, then
 * checked by eye against the exact references the programmatic renderer makes from the approved version.
 * The renderer stays the source of truth for print files, the references, and the checks. Gemini output is NEVER
 * used for fulfillment: print files come only from render.ts.
 *
 *   slots            10 Gemini images, adapted to the product (no slot ever shows an option that isn't sold),
 *                    plus one REAL photo of the actual print (Etsy requires an unedited photo of the item).
 *   prompts          each one stands alone: product, frame spec, true dimensions, the attached references, the exact
 *                    text to keep, colours, scale, the 5:4 canvas with a safe centre square, and what never to add.
 *   derivatives      Etsy 3000 × 2400 JPEG, website 1600 × 1280 JPEG, Pinterest 1000 × 1500 JPEG (centre square +
 *                    title band), made in the browser from the uploaded master and re-measured by the server.
 *   verification     a per-image checklist the owner must tick in full before approval (enforced in SQL too).
 *
 * Runtime-neutral (browser, Deno, Node).
 */
import { lineById, type ProductLine, type ProductSize } from './products.ts';
import { framedMm, FRAME_DEPTH_MM, FRAME_FACE_MM } from './mockups.ts';
import type { DesignRecord } from './design.ts';
import type { FieldSpec, Values } from './personalization.ts';
import type { Scene } from './scene.ts';

export const IMAGE_PLAN_VERSION = 'image-plan@1';

export const SLOT_IDS = ['hero', 'entryway', 'living-room', 'alt-lifestyle', 'closeup', 'frame-detail', 'size-comparison', 'personalization', 'options', 'gifting', 'real-photo'] as const;
export type SlotId = typeof SLOT_IDS[number];
export const GEMINI_SLOTS = SLOT_IDS.filter((s) => s !== 'real-photo') as Exclude<SlotId, 'real-photo'>[];

/** Canvas every listing image is made on, and the centre square Etsy (and Pinterest) may crop to. */
export const CANVAS = { w: 3000, h: 2400 } as const;
export const SAFE_SQUARE = { x: 300, y: 0, w: 2400, h: 2400 } as const;

/** What the browser makes from a master, and what the server re-measures. JPEG everywhere: every browser encodes it. */
export const DERIVATIVES = {
  etsy: { w: 3000, h: 2400, type: 'image/jpeg', maxBytes: 5_000_000, targetBytes: 1_000_000 },
  website: { w: 1600, h: 1280, type: 'image/jpeg', maxBytes: 1_500_000, targetBytes: 400_000 },
  pinterest: { w: 1000, h: 1500, type: 'image/jpeg', maxBytes: 1_500_000, targetBytes: 400_000 },
} as const;
export type DerivativeKind = keyof typeof DERIVATIVES;
/** A Gemini master must be 5:4 (±1.5 %) and at least this wide; below 3000 px the Etsy file is upscaled (flagged). */
export const MASTER = { minW: 2000, aspect: 1.25, tolerance: 0.015, maxBytes: 30_000_000, types: ['image/png', 'image/jpeg', 'image/webp'] } as const;
/** Real photos: any landscape-ish shot at least this big; the browser crops it to 5:4 (Etsy allows crop/resize only). */
export const REAL_PHOTO = { minW: 2000, minH: 1600 } as const;
export const ALT_MAX = 250;
/** Etsy's help pages: images over 1 MB may not finish uploading (browser uploads). Flagged, not refused. */
export const ETSY_SOFT_MAX_BYTES = 1_000_000;

// ------------------------------------------------------------------------------------- checklists

export const GEMINI_CHECKS = [
  ['text_exact', 'Every word matches Reference 1 letter for letter (spelling, capitals, punctuation). No extra, missing or garbled text anywhere in the image.'],
  ['artwork_exact', 'Artwork, layout, fonts and colours match Reference 1. Nothing redrawn, restyled, recoloured or cropped inside the frame.'],
  ['proportions', 'The print keeps its true portrait proportions (nothing stretched or squashed).'],
  ['frame_spec', 'Natural light wood frame with a slim face and no mat, as in Reference 2. No other frame colour, no visible hanging hardware.'],
  ['scale', 'The size looks right against the furniture and room for the size the prompt names.'],
  ['crop_safe', 'The product and everything essential sit inside the centre square (the thumbnail crop).'],
  ['no_false_claims', 'Shows no size, colour, option, accessory or packaging we do not sell; no logos, watermarks, prices or borders.'],
  ['ai_artifacts', 'No AI artefacts: warped frame edges, melted objects, extra fingers, impossible shadows or nonsense background text.'],
  ['etsy_honest', 'Does not make the item look better, bigger or different from what the buyer receives (Etsy listing image rules).'],
] as const;
export const REAL_PHOTO_CHECKS = [
  ['real_unedited', 'A photo of the actual printed item, with no AI editing or generative fill (only crop, resize, file format).'],
  ['matches_product', 'Shows this design, in the natural wood frame, as the buyer will receive it.'],
  ['crop_safe', 'The item sits inside the centre square (the thumbnail crop).'],
  ['quality', 'Sharp, well lit, true colours, on a real background (a wall, table or backdrop).'],
] as const;
export type CheckKey = typeof GEMINI_CHECKS[number][0] | typeof REAL_PHOTO_CHECKS[number][0];
export const checklistFor = (slot: SlotId) => (slot === 'real-photo' ? REAL_PHOTO_CHECKS : GEMINI_CHECKS);
/** True when every item of the slot's checklist is ticked (the server and SQL refuse approval otherwise). */
export function reviewComplete(slot: SlotId, review: unknown): boolean {
  if (!review || typeof review !== 'object') return false;
  return checklistFor(slot).every(([k]) => (review as Record<string, unknown>)[k] === true);
}

// ------------------------------------------------------------------------------------- references

export interface ReferenceSpec {
  id: 'artwork' | 'framed' | 'frame-detail' | 'sizes' | `option-${number}`;
  /** Download file name; the prompts name it exactly so it can be attached in Gemini. */
  file: string;
  title: string;
  /** What the reference shows, in the words every prompt uses. */
  shows: string;
  /** Pixel size the renderer exports. */
  px: { w: number; h: number };
  /** For option references: the values this render uses (always real, normalizable example values). */
  values?: Values;
}

export interface SlotPlan {
  slot: Exclude<SlotId, 'real-photo'>;
  n: number;
  title: string;
  /** Why this image is in the set (shown in the studio). */
  purpose: string;
  prompt: string;
  references: ReferenceSpec['id'][];
  alt: string;
  /** Size the image depicts (true scale cues are written for it). */
  size: string;
}

export interface ImagePlan {
  version: typeof IMAGE_PLAN_VERSION;
  design: string;
  heroSize: string;
  offeredSizes: string[];
  references: ReferenceSpec[];
  slots: SlotPlan[];
  /** Real-photo instructions for the owner (photograph the sample print). */
  realPhoto: { title: string; instructions: string; alt: string };
}

const inch = (mm: number) => (mm / 25.4).toFixed(1).replace(/\.0$/, '');
const cm = (mm: number) => (mm / 10).toFixed(1).replace(/\.0$/, '');
const dims = (s: ProductSize) => { const o = framedMm(s.trimMm); return { mm: o, text: `${inch(o.w)} × ${inch(o.h)} in (${cm(o.w)} × ${cm(o.h)} cm)` }; };
const HEX = /#[0-9a-f]{6}\b/gi;

/** The colours the print actually uses, read from the rendered Scene (paper first). */
export function sceneColours(scene: Scene): string[] {
  const found = new Set<string>([scene.paper.toLowerCase()]);
  for (const m of JSON.stringify(scene.shapes).match(HEX) ?? []) found.add(m.toLowerCase());
  return [...found];
}

/** The exact text lines on the print, in reading order, as rendered (case transforms applied). */
export function sceneTexts(scene: Scene): string[] {
  return scene.texts.filter((t) => t.text.trim()).sort((a, b) => a.box.t - b.box.t || a.box.l - b.box.l).map((t) => t.text);
}

/** The size the hero and room images show: 16 × 20 or 18 × 24 when offered, else the middle offered size. */
export function heroSizeOf(sizes: string[]): string {
  return ['18x24', '16x20'].find((s) => sizes.includes(s)) ?? sizes[Math.floor((sizes.length - 1) / 2)] ?? sizes[0];
}

/** A second, clearly different but valid set of example values, so "options" shows real personalization, not new art. */
export function alternateValues(schema: readonly FieldSpec[], base: Values): Values {
  const NAMES = ['Carter', 'Morgan', 'Ellis', 'Hayes'];
  const out: Values = {};
  for (const f of schema) {
    const v = base[f.id];
    if (f.type === 'text') {
      const pick = f.charset === 'year' ? (v === '2009' ? '2021' : '2009') : f.charset === 'name' ? NAMES.find((n) => n !== v && n.length <= f.maxLength) ?? String(v ?? '') : String(v ?? '');
      out[f.id] = pick;
    } else if (f.type === 'list' && Array.isArray(v)) out[f.id] = [...(v as string[])].reverse();
    else if (f.type === 'choice') out[f.id] = f.options.find((o) => o.value !== v)?.value ?? String(v ?? '');
    else if (v !== undefined) out[f.id] = v;
  }
  return out;
}

/** Which room the "alternative lifestyle" image uses, from what is true of the design's buyers. */
export function altRoom(d: Pick<DesignRecord, 'listing' | 'collection' | 'title'>): { room: string; direction: string } {
  const words = [d.title, d.collection ?? '', d.listing.primary.search, d.listing.primary.buyer, ...d.listing.secondary.flatMap((s) => [s.search, s.buyer]), ...(d.listing.tags ?? [])].join(' ').toLowerCase();
  if (/wedding|anniversar|couple|newlywed|years together/.test(words)) return { room: 'bedroom', direction: 'Hung centred above a simple wooden dresser in a calm bedroom with linen bedding visible at the edge of the frame. The dresser top is about 30 in (76 cm) high and 60 in (152 cm) wide.' };
  if (/kid|child|baby|birth|nursery|sibling/.test(words)) return { room: 'family room or kids’ room', direction: 'Hung on a softly coloured wall in a tidy family room or child’s room, above a low wooden bench or bookshelf about 30 in (76 cm) high. Simple toys or books at a realistic scale; nothing branded.' };
  if (/faith|scripture|lord|bible|house rules|values|rules/.test(words)) return { room: 'dining room', direction: 'Hung centred above a wooden sideboard in a warm dining room, a table edge with a linen runner in the foreground. The sideboard is about 34 in (86 cm) high.' };
  return { room: 'hallway', direction: 'Hung at eye level in a bright hallway beside a doorway: the standard interior door is 80 in (203 cm) tall and 32 in (81 cm) wide, which sets the scale.' };
}

const SLOT_COPY: Record<Exclude<SlotId, 'real-photo'>, { title: string; purpose: string }> = {
  hero: { title: 'High-converting hero image', purpose: 'The thumbnail that wins the click in search: the product large, sharp and instantly readable.' },
  entryway: { title: 'Entryway lifestyle', purpose: 'Where most buyers picture a family name sign: the first thing guests see.' },
  'living-room': { title: 'Living room lifestyle', purpose: 'Shows the largest size at true scale over a sofa, the most common placement.' },
  'alt-lifestyle': { title: 'Alternative lifestyle setting', purpose: 'A second room chosen from the design’s real buyers, so it reads as made for them.' },
  closeup: { title: 'Close-up of artwork and typography', purpose: 'Proves the lettering is crisp and exactly as personalized.' },
  'frame-detail': { title: 'Frame and material detail', purpose: 'Shows the real frame, plexiglass and matte paper up close: reduces "is it cheap?" doubt.' },
  'size-comparison': { title: 'Accurate size comparison', purpose: 'Answers "how big is it?" with only the sizes on sale, at true relative scale.' },
  personalization: { title: 'Personalization instructions', purpose: 'Shows exactly what the buyer types and where it appears.' },
  options: { title: 'Available design and colour options', purpose: 'Shows only what can actually be chosen (sizes and choices on sale).' },
  gifting: { title: 'Emotional lifestyle or gifting scene', purpose: 'The gift moment: why they are buying it.' },
};

/**
 * The full plan. `scene` is the hero-size render with example values (the same Scene the print PDF would use);
 * `optionScenes` are renders for the option references, if any.
 */
export function imagePlan(d: DesignRecord, schema: readonly FieldSpec[], scene: Scene, examples: Values): ImagePlan {
  const line = lineById(d.line) as ProductLine;
  const offered = line.sizes.filter((s) => d.offers.some((o) => o.offered && o.size === s.size));
  const sizes = offered.map((s) => s.size);
  const heroSize = heroSizeOf(sizes);
  const hero = offered.find((s) => s.size === heroSize)!;
  const largest = offered[offered.length - 1];
  const smallest = offered[0];
  const texts = sceneTexts(scene);
  const colours = sceneColours(scene);
  const choices = schema.filter((f): f is Extract<FieldSpec, { type: 'choice' }> => f.type === 'choice');
  const personal = schema.filter((f) => f.type !== 'choice');
  const ratio = (scene.trimMm.w / scene.trimMm.h);

  const refs: ReferenceSpec[] = [
    { id: 'artwork', file: `ref-1-artwork-${d.slug}-${heroSize}.png`, title: 'Reference 1: exact artwork', px: { w: Math.round(2400 * ratio), h: 2400 },
      shows: `the exact flat print artwork (${hero.label}, portrait, width:height ${scene.trimMm.w}:${scene.trimMm.h}) as it will be printed, with example personalization` },
    { id: 'framed', file: `ref-2-framed-${d.slug}-${heroSize}.png`, title: 'Reference 2: framed front view', px: { w: 2400, h: 2400 },
      shows: 'the same print inside the real frame, straight-on, with the true frame-face width relative to the artwork' },
    { id: 'frame-detail', file: `ref-3-frame-detail-${d.slug}.png`, title: 'Reference 3: frame corner detail', px: { w: CANVAS.w, h: CANVAS.h },
      shows: 'a measured close-up of the frame corner: face width, depth and the edge of the print under the plexiglass' },
    { id: 'sizes', file: `ref-4-sizes-${d.slug}.png`, title: 'Reference 4: sizes on sale, to scale', px: { w: CANVAS.w, h: CANVAS.h },
      shows: `every size on sale (${offered.map((s) => s.label).join(', ')}) drawn side by side at true relative scale` },
  ];
  const optionValues = choices.length
    ? choices[0].options.slice(0, 4).map((o) => ({ ...examples, [choices[0].id]: o.value }))
    : personal.length ? [examples, alternateValues(schema, examples)] : [];
  optionValues.forEach((v, i) => refs.push({ id: `option-${i + 1}`, file: `ref-${5 + i}-option-${i + 1}-${d.slug}.png`, title: `Reference ${5 + i}: ${choices.length ? choices[0].options[i].label : `personalization example ${i + 1}`}`,
    px: { w: 2400, h: 2400 }, values: v, shows: choices.length ? `the design with "${choices[0].label}" set to "${choices[0].options[i].label}"` : `the design personalized with a ${i ? 'second' : 'first'} set of example details` }));
  const refById = (id: ReferenceSpec['id']) => refs.find((r) => r.id === id)!;
  const refNo = (id: ReferenceSpec['id']) => refs.indexOf(refById(id)) + 1;

  // -------------------------------------------------------------------- the block every prompt carries
  const product = (s: ProductSize) => [
    `PRODUCT (reproduce exactly): "${d.title}", a personalized framed wall print by Organized Mom Collective, made to order.`,
    `- Portrait orientation. Print size ${s.label}; the framed piece measures ${dims(s).text} outside, ${FRAME_DEPTH_MM} mm (7/8 in) deep.`,
    `- Frame: natural light wood (pale, warm, fine grain, matte), square profile, slim ${FRAME_FACE_MM} mm (1/2 in) face, ${FRAME_DEPTH_MM} mm deep. No mat: the print runs right to the inside edge of the frame. Clear plexiglass front with only a faint, soft reflection. This is the ONLY frame we sell: never show black, white, gold or any other frame.`,
    `- Paper: 200 gsm uncoated matte paper, no gloss, no texture pattern.`,
  ].join('\n');
  const attached = (ids: ReferenceSpec['id'][]) => [
    'ATTACHED REFERENCE IMAGES (attach these files to this prompt; they are the source of truth):',
    ...ids.map((id) => `- Reference ${refNo(id)} "${refById(id).file}": ${refById(id).shows}.`),
    `Treat the artwork in Reference ${refNo('artwork')} as a fixed photograph to place, not a design to reinterpret.`,
  ].join('\n');
  const preserve = (vals?: Values) => [
    'PRESERVE EXACTLY:',
    vals ? '- The text shown in the attached option reference(s), letter for letter.' : `- Every text line, verbatim, with this exact spelling, capitalization and punctuation: ${texts.map((t) => `"${t}"`).join(' / ')}. Do not add, remove, translate, re-letter or "correct" any word.`,
    `- The fonts, letter shapes, spacing, line breaks, alignment, artwork and margins of Reference ${refNo('artwork')}.`,
    `- The colours: ${colours.map((c, i) => `${c}${i === 0 ? ' (paper)' : ''}`).join(', ')}. No colour shift, filter or tint on the print.`,
    `- Proportions: the visible print is ${scene.trimMm.w}:${scene.trimMm.h} (width:height). Never stretch, crop or skew the artwork.`,
  ].join('\n');
  const canvas = [
    `CANVAS: landscape 5:4, ${CANVAS.w} × ${CANVAS.h} px, photorealistic, natural daylight, shot with a 50 mm lens at eye level unless stated.`,
    `- Keep the framed print and everything that matters inside the centred ${SAFE_SQUARE.w} × ${SAFE_SQUARE.h} px square (the left and right ${SAFE_SQUARE.x} px may be cropped to a square thumbnail). Leave breathing room around the frame inside that square.`,
  ].join('\n');
  const never = [
    'NEVER:',
    '- add any text, label, logo, watermark, price, border, sticker or caption that is not specified here;',
    '- show hanging wire, hooks, sawtooth hangers, nails or packaging that implies anything is included;',
    '- show any other frame colour, a mat, a canvas, a different size than stated, or a second product we do not sell;',
    '- show people’s faces (hands and arms only are fine); add branded objects, readable book titles, or screens;',
    '- beautify the print beyond what is attached: no glow, embossing, foil, texture or depth on the artwork.',
  ].join('\n');
  const scale = (s: ProductSize, cue: string) => `SCALE: the framed piece is ${dims(s).text}. ${cue} Keep every object at true real-world size relative to the frame.`;
  const build = (slot: SlotPlan["slot"], s: ProductSize, ids: ReferenceSpec["id"][], direction: string, alt: string, vals?: Values): SlotPlan => ({
    slot, n: GEMINI_SLOTS.indexOf(slot) + 1, ...SLOT_COPY[slot], size: s.size, references: ids, alt: alt.slice(0, ALT_MAX),
    prompt: [`Create image ${GEMINI_SLOTS.indexOf(slot) + 1} of 10 for an Etsy and website product listing: ${SLOT_COPY[slot].title.toLowerCase()}.`, product(s), attached(ids), preserve(vals), `SCENE:\n${direction}`, canvas, never].join('\n\n'),
  });

  const slots: SlotPlan[] = [];
  slots.push(build('hero', hero, ['artwork', 'framed'],
    `The framed print, straight-on and dominant, hung on a softly textured warm off-white wall with gentle window light from the left. A slim oak console 30 in (76 cm) high below it with one small ceramic vase and a stack of two plain linen-bound books, kept low so nothing overlaps the frame. The frame fills about 60 % of the centre square's height. Crisp focus on the artwork; the lettering is clearly readable at thumbnail size.\n${scale(hero, 'The console top sits about 10 in (25 cm) below the frame.')}`,
    `${d.title} framed print in a natural wood frame on a warm wall above a console, shown with example personalization`));
  slots.push(build('entryway', hero, ['artwork', 'framed'],
    `A welcoming entryway: the framed print hung at eye level (its centre 57 in / 145 cm above the floor) above a narrow wooden entry bench or console with a woven basket, a jute runner and a coat hook rail at the edge of the scene. Morning light through a front door sidelight. Calm, uncluttered, family home.\n${scale(hero, 'A standard 80 in (203 cm) interior door frame is partly visible for scale.')}`,
    `${d.title} framed print hung in a bright family entryway above a wooden bench`));
  slots.push(build('living-room', largest, ['artwork', 'framed', 'sizes'],
    `A light, lived-in living room: the ${largest.label} framed print hung centred above a neutral linen three-seat sofa (84 in / 213 cm wide, back 34 in / 86 cm high), its bottom edge about 9 in (23 cm) above the sofa back. Two textured cushions, a throw, a side table with a lamp. Soft afternoon light. Show the whole sofa so the size reads correctly: the frame is clearly much narrower than the sofa.\n${scale(largest, `This is our largest size; it must not look larger than ${dims(largest).text}.`)}`,
    `${d.title} in the ${largest.label} size above a sofa in a light living room`));
  const room = altRoom(d);
  slots.push(build('alt-lifestyle', hero, ['artwork', 'framed'],
    `${room.direction} Warm, natural light; styled simply, nothing that competes with the print.\n${scale(hero, '')}`,
    `${d.title} framed print in a ${room.room}`));
  slots.push(build('closeup', hero, ['artwork', 'framed'],
    `A close-up of the print behind the plexiglass at a slight 15° angle, focused on the personalized lettering (${texts.slice(0, 3).map((t) => `"${t}"`).join(', ')}). Part of the frame edge is visible on one side. Shallow depth of field but every letter of the visible text is pin-sharp and exactly as in Reference ${refNo('artwork')}. Soft daylight, a faint natural reflection on the plexiglass.`,
    `Close-up of the lettering on the ${d.title} print behind plexiglass`));
  slots.push(build('frame-detail', hero, ['artwork', 'framed', 'frame-detail'],
    `A macro photograph of one top corner of the frame at a 45° angle on a light wall, showing the ${FRAME_FACE_MM} mm natural wood face, the ${FRAME_DEPTH_MM} mm depth from the side, the clean mitred corner, the plexiglass edge and the matte paper meeting the frame with no mat. Match the proportions of Reference ${refNo('frame-detail')}. Only a small part of the artwork is visible and it must match Reference ${refNo('artwork')}.`,
    `Corner detail of the natural wood frame, plexiglass and matte paper on the ${d.title} print`));
  if (offered.length > 1) {
    slots.push(build('size-comparison', largest, ['artwork', 'sizes'],
      `Every size on sale, and only those: ${offered.map((s) => `${s.label} (framed ${dims(s).text})`).join('; ')}. Hang them side by side on one plain light wall, bottoms aligned, above a wooden sideboard 34 in (86 cm) high and 60 in (152 cm) wide for scale, spaced evenly. Their relative sizes must match Reference ${refNo('sizes')} exactly. Under each frame, small neat dark-grey labels reading exactly: ${offered.map((s) => `"${s.label}"`).join(', ')}. No other text.\n${scale(largest, 'The sideboard is the only furniture; keep it fully visible.')}`,
      `The ${offered.length} sizes of ${d.title} on a wall, to scale: ${offered.map((s) => s.label).join(', ')}`));
  } else {
    slots.push(build('size-comparison', smallest, ['artwork', 'framed', 'sizes'],
      `The ${smallest.label} framed print (the one size on sale) leaning on a wooden console 30 in (76 cm) high next to a common 11 in (28 cm) table lamp and a standard A4/letter notebook, so its true size is obvious. One small neat dark-grey label reading exactly "${smallest.label}". No other text.\n${scale(smallest, '')}`,
      `${d.title} at its true ${smallest.label} size beside everyday objects`));
  }
  if (personal.length) {
    slots.push(build('personalization', hero, ['artwork', 'framed'],
      `A clean, bright infographic-style photo: the framed print straight-on on the left half of the centre square, on a soft off-white wall. To its right, ${personal.length} short callout labels in a simple dark-grey sans serif, each with a thin line pointing to where it appears on the print: ${personal.map((f) => `"${f.label}"`).join(', ')}. Above them a short heading reading exactly "Personalize it". Below, one line reading exactly "Add your details at checkout". No other text. Keep labels outside the frame.`,
      `How to personalize ${d.title}: ${personal.map((f) => f.label).join(', ')}`));
  } else {
    slots.push(build('personalization', hero, ['artwork', 'framed'],
      `A straight-on, evenly lit studio view of the framed print on a plain light wall with a small caption below the frame reading exactly "Printed and framed to order". No other text. No props.`,
      `${d.title} framed print, printed and framed to order`));
  }
  const optionIds = refs.filter((r) => r.id.startsWith('option-')).map((r) => r.id);
  if (choices.length) {
    slots.push(build('options', hero, ['framed', ...optionIds],
      `The ${optionIds.length} options buyers can choose for "${choices[0].label}", side by side on a light wall, identical frames, same size (${hero.label}). Each print must match its own option reference exactly. Under each one a small dark-grey label reading exactly: ${choices[0].options.slice(0, optionIds.length).map((o) => `"${o.label}"`).join(', ')}. Show no option that is not listed.`,
      `${d.title} options: ${choices[0].options.slice(0, optionIds.length).map((o) => o.label).join(', ')}`, examples));
  } else if (optionIds.length) {
    slots.push(build('options', hero, ['framed', ...optionIds],
      `Two of these framed prints side by side on a light wall, same size (${hero.label}), each personalized differently: the left one must match Reference ${refNo(optionIds[0])} exactly and the right one Reference ${refNo(optionIds[1])} exactly. A small heading above, reading exactly "Your names, your dates". No other text. Same natural wood frame on both (the only frame we sell).`,
      `${d.title} shown with two different personalizations`, examples));
  } else {
    slots.push(build('options', hero, ['artwork', 'framed', 'sizes'],
      `The framed print straight-on with, below it, a neat row of the sizes on sale reading exactly: ${offered.map((s) => `"${s.label}"`).join(', ')}, and one line reading exactly "Natural wood frame". No other text, no other options.`,
      `${d.title} sizes on sale: ${offered.map((s) => s.label).join(', ')}`));
  }
  slots.push(build('gifting', hero, ['artwork', 'framed'],
    `A warm, emotional gift moment: hands (no faces) lifting the framed print out of plain unbranded kraft tissue paper on a wooden table, a loosely tied linen ribbon beside it, soft golden late-afternoon light. The print faces the camera and the text is fully readable. The tissue and ribbon are styling only: no gift box, card or branded packaging.\n${scale(hero, 'The hands are adult-sized and must look natural against the frame.')}`,
    `Unwrapping the ${d.title} framed print as a gift`));

  return {
    version: IMAGE_PLAN_VERSION, design: d.slug, heroSize, offeredSizes: sizes, references: refs, slots,
    realPhoto: {
      title: 'Real photo of the actual print (required by Etsy)',
      instructions: `Photograph your sample print of ${d.title} (Sample order section) in daylight, square-on, on a real wall or table. No AI tools or generative fill: crop, resize and format changes only. Shoot landscape, at least ${REAL_PHOTO.minW} × ${REAL_PHOTO.minH} px; the studio crops it to 5:4.`,
      alt: `Unedited photo of the actual ${d.title} framed print`,
    },
  };
}

// ------------------------------------------------------------------------------------- image measurement

/** Width/height of a PNG, JPEG or WebP from its header, with its media type. Null if not one of those. */
export function imageInfo(b: Uint8Array): { type: 'image/png' | 'image/jpeg' | 'image/webp'; w: number; h: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: 'image/png', w: v.getUint32(16), h: v.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
    return null;
  }
  if (b.length > 30 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') {
    const kind = String.fromCharCode(...b.subarray(12, 16));
    if (kind === 'VP8X') return { type: 'image/webp', w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === 'VP8 ') return { type: 'image/webp', w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    if (kind === 'VP8L') { const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { type: 'image/webp', w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

export interface PartCheck { part: 'master' | DerivativeKind; type: string | null; w: number; h: number; bytes: number; problems: string[]; warnings: string[] }

/** Server-side checks of an uploaded set. Problems refuse the upload; warnings are shown at review. */
export function checkParts(slot: SlotId, parts: Record<'master' | DerivativeKind, Uint8Array | null>): { ok: boolean; parts: PartCheck[] } {
  const out: PartCheck[] = [];
  for (const part of ['master', 'etsy', 'website', 'pinterest'] as const) {
    const b = parts[part];
    const info = b ? imageInfo(b) : null;
    const c: PartCheck = { part, type: info?.type ?? null, w: info?.w ?? 0, h: info?.h ?? 0, bytes: b?.length ?? 0, problems: [], warnings: [] };
    if (!b) c.problems.push('file missing');
    else if (!info) c.problems.push('not a PNG, JPEG or WebP');
    else if (part === 'master') {
      if (b.length > MASTER.maxBytes) c.problems.push('master over 30 MB');
      if (slot === 'real-photo') {
        if (info.w < REAL_PHOTO.minW || info.h < REAL_PHOTO.minH) c.problems.push(`real photo must be at least ${REAL_PHOTO.minW} × ${REAL_PHOTO.minH} px`);
      } else {
        if (Math.abs(info.w / info.h - MASTER.aspect) > MASTER.aspect * MASTER.tolerance) c.problems.push(`Gemini image must be landscape 5:4 (got ${info.w} × ${info.h})`);
        if (info.w < MASTER.minW) c.problems.push(`Gemini image must be at least ${MASTER.minW} px wide (got ${info.w})`);
        else if (info.w < CANVAS.w) c.warnings.push(`master is ${info.w} px wide: the Etsy file is upscaled to ${CANVAS.w}; check sharpness`);
      }
    } else {
      const spec = DERIVATIVES[part];
      if (info.type !== spec.type) c.problems.push(`${part} must be ${spec.type}`);
      if (info.w !== spec.w || info.h !== spec.h) c.problems.push(`${part} must be exactly ${spec.w} × ${spec.h} (got ${info.w} × ${info.h})`);
      if (b.length > spec.maxBytes) c.problems.push(`${part} over ${spec.maxBytes / 1e6} MB`);
      if (part === 'etsy' && b.length > ETSY_SOFT_MAX_BYTES) c.warnings.push(`Etsy file is ${(b.length / 1e6).toFixed(2)} MB; Etsy's help says files over 1 MB may not finish uploading`);
    }
    out.push(c);
  }
  return { ok: out.every((c) => !c.problems.length), parts: out };
}

/** Storage layout. Uploads land under a fresh id; nothing is ever overwritten. */
export const mediaPart = (slug: string, version: number, id: string, part: 'master' | DerivativeKind, ext: string) => `media/${slug}/v${version}/${id}/${part}.${ext}`;
export const MEDIA_PUBLIC_BUCKET = 'studio-public';

// ------------------------------------------------------------------------------------- readiness

export interface MediaRow { id: string; slot: SlotId; source: 'gemini' | 'real_photo'; status: 'pending' | 'approved' | 'rejected' | 'replaced'; rank: number | null; checks?: { parts?: PartCheck[] } }

/** Per-product status for the tracker and the Etsy/website gates. */
export function mediaStatus(rows: MediaRow[]) {
  const approved = rows.filter((r) => r.status === 'approved').sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const bySlot = Object.fromEntries(SLOT_IDS.map((s) => [s, {
    approved: approved.some((r) => r.slot === s),
    pending: rows.filter((r) => r.slot === s && r.status === 'pending').length,
    uploaded: rows.filter((r) => r.slot === s && r.status !== 'replaced').length,
  }])) as Record<SlotId, { approved: boolean; pending: number; uploaded: number }>;
  const problems: string[] = [];
  if (!bySlot.hero.approved) problems.push('hero image not approved');
  // Etsy requires one real, unedited photo to PUBLISH. A draft may be made before the sample print exists
  // (publishing is a manual act in Etsy), so this blocks publication readiness, not the draft.
  const publishBlockers: string[] = [];
  if (!bySlot['real-photo'].approved) publishBlockers.push('no approved real photo of the actual print (Etsy requires one unedited photo before publishing)');
  const missing = GEMINI_SLOTS.filter((s) => !bySlot[s].approved);
  if (approved.length < 5) problems.push(`only ${approved.length} approved images (at least 5 for a draft)`);
  if (approved.length < 6) publishBlockers.push(`only ${approved.length} approved images (at least 6, including hero and real photo, to publish)`);
  const warnings: string[] = [];
  if (missing.length) warnings.push(`not yet approved: ${missing.join(', ')}`);
  if (approved[0] && approved[0].slot !== 'hero' && approved[0].slot !== 'real-photo') warnings.push('first image is neither the hero nor the real photo');
  if (approved.length > 20) problems.push('Etsy allows at most 20 images');
  return { approved: approved.length, ofPlanned: SLOT_IDS.length, bySlot, ordered: approved.map((r) => r.id), draftReady: !problems.length, etsyReady: !problems.length && !publishBlockers.length, problems, publishBlockers, warnings };
}
