/**
 * Personalized Family House Rules: page copy, launch switch and lifestyle mockup slots.
 * Product data (variants, prices, Gelato UIDs, fonts, layout) lives in
 * supabase/functions/_shared/house-rules/design.ts and is shared with checkout and print.
 */
import type { MaterialKey, SizeKey } from '../../supabase/functions/_shared/house-rules/design';

/**
 * Off until the owner approves samples and activates the product (supabase/GELATO.md → Family House
 * Rules → Launch). While off: the page is noindex, out of the sitemap and the shop grid, carries no
 * Product offers in structured data, and shows "Preview mode" instead of an order button. Purchasing
 * additionally needs the product active and variants enabled in the database, whatever this says.
 */
export const HOUSE_RULES_LAUNCHED = false;

export const houseRulesPage = {
  title: 'Personalized Family House Rules Sign',
  seoTitle: 'Personalized Family House Rules Sign | Custom Family Rules Canvas',
  description:
    'Create a personalized family house rules sign: your heading, your family name and the rules you agree on together, printed on a tall 8 × 24 or 12 × 36 in canvas. Live preview, three designs, US shipping included.',
  headline: 'Your Family. Your Values. Your House Rules.',
  intro:
    'Turn the things that matter most to your family into a beautiful, personalized piece of wall art. Create your own family house rules, choose your favorite design, and make them a lasting part of your home.',
};

export const houseRulesBenefits = [
  { title: 'Words you chose together', body: 'Edit every rule, change the order, add your own. Five to fifteen rules, set so each one is easy to read from across the room.' },
  { title: 'Made for narrow walls', body: 'Tall and slim for the spots families pass every day: beside the front door, down the hallway, next to the kitchen calendar.' },
  { title: 'Designed, not templated', body: 'The type adjusts to your words, keeping rules on one line where it can and spacing them evenly. What you see is what we print.' },
];

export const houseRulesFaq = [
  {
    q: 'How many rules can I include?',
    a: 'Between 5 and 15. Each rule can be up to 44 characters. If a combination of rules would have to print too small to read, the preview tells you which rule to shorten before you can order.',
  },
  {
    q: 'Will my sign look exactly like the preview?',
    a: 'The preview uses the same fonts, spacing and layout rules as your print file, in the exact 1:3 proportion of the canvas. Colors on screens vary a little, and canvas has a soft woven texture.',
  },
  {
    q: 'What happens at the edges of the canvas?',
    a: 'Your background color wraps around the sides of the frame. All lettering stays on the front, well inside the edge.',
  },
  {
    q: 'Does it come framed?',
    a: 'No. It’s a gallery-wrapped canvas on a wooden stretcher frame, ready to hang without a separate frame. Our print partner doesn’t offer a framed version in this tall size in the US, so we don’t show one.',
  },
  {
    q: 'Can I change my design after I order?',
    a: 'Your sign is printed from the design you approve at checkout. If you spot something right away, contact us as soon as possible and we’ll do our best before it goes to print.',
  },
  {
    q: 'Do I need an account or the Family Meeting Club?',
    a: 'No. Anyone can design and order a house rules sign. Your design is saved in this browser so you can come back to it.',
  },
  {
    q: 'How long does shipping take?',
    a: 'Each sign is printed to order in the US and shipped by UPS Ground. Delivery usually takes 7 to 16 days from ordering, depending on where you live, and you’ll get an email when it ships. US shipping is included in the price.',
  },
];

/**
 * Lifestyle mockups: the owner's approved room scenes (2026-12-01), one per canvas variant, used
 * exactly as uploaded (never resized or regenerated). Their canvas faces and visible side edges were
 * measured by scripts/house-rules-mockup-shades.py, which also writes a shade map per scene: the
 * page fills the face and side with the chosen background, draws the design on the face (1:3, never
 * stretched), then multiplies the shade map over it so the scene's light and the darker wrapped edge
 * stay. The scenes are illustrative and not to scale (the page captions them so). Wood has no scene
 * yet: its tab falls back to the labeled temporary scene in dev builds or with ?mockups=temp only.
 */
import measured from './house-rules-mockups.json';

export interface MockupSlot {
  material: MaterialKey; size: SizeKey;
  src: string; shade: string | null; ready: boolean; alt: string;
  image: { w: number; h: number };
  /** The whole visible canvas (face, 1 px rim, side edge, lit bottom edge), % of the image. */
  box: { left: number; top: number; width: number; height: number };
  /** The face (where the design goes) inside the box, % of the box. */
  face: { left: number; top: number; width: number; height: number };
}
export const MOCKUP_DIR = '/images/shop/house-rules/mockups';
export const MOCKUP_SIZE = { width: 1122, height: 1402 } as const;
export const ROOM_CAPTION = 'Illustrative room preview. Not to scale.';
const MATERIAL_ALT: Record<MaterialKey, string> = {
  'canvas-slim': 'slim canvas', 'canvas-thick': 'thick gallery canvas', 'wood-10': '10 mm wood print', 'wood-20': '20 mm wood print',
};
export const MOCKUPS: MockupSlot[] = (['canvas-slim', 'canvas-thick', 'wood-10', 'wood-20'] as MaterialKey[]).flatMap((material) =>
  (['8x24', '12x36'] as SizeKey[]).map((size): MockupSlot => {
    const m = measured.slots.find((x) => x.material === material && x.size === size);
    const alt = `Illustrative room with a personalized family house rules ${MATERIAL_ALT[material]} (${size.replace('x', ' × ')} in)${m ? `: ${m.scene.toLowerCase()}` : ''}`;
    return m
      ? { material, size, src: m.src, shade: m.shade, ready: true, alt, image: m.image, box: m.box, face: m.faceInBox }
      : { material, size, src: '', shade: null, ready: false, alt, image: { w: MOCKUP_SIZE.width, h: MOCKUP_SIZE.height }, box: { left: 40.625, top: 18, width: 18.75, height: 45 }, face: { left: 0, top: 0, width: 100, height: 100 } };
  }),
);
export const mockupFor = (material: MaterialKey, size: SizeKey) => MOCKUPS.find((m) => m.material === material && m.size === size)!;
/** Shown instead of a photo while no mockup is ready, in dev or with ?mockups=temp only. */
export const TEMPORARY_SCENE_LABEL = 'Temporary development mockup: not a product photo';
