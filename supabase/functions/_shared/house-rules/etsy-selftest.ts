/**
 * Synthetic Etsy transactions for checking that an Etsy order produces exactly the artwork the website builder
 * would for the same choices. Used by the tests (locally) and by the admin `etsy-render-check` action (in
 * production, with the live fonts), so the two can be compared hash for hash. No database, Etsy or Gelato.
 *
 * Coverage: all 14 color combinations × 3 styles (on slim 12 × 36), the 4 canvas variants, custom headings,
 * family names, multiline rules and blank optional fields.
 */
import { DEFAULT_RULES, type Personalization } from './design.ts';
import { ETSY_COLOR_COMBINATIONS, ETSY_DEPTHS, ETSY_SIZES, ETSY_STYLES, etsyColorOption, type EtsyTransaction } from './etsy.ts';

type Answers = Partial<Record<'color' | 'style' | 'heading' | 'family' | 'rules' | 'size' | 'depth', string | null>>;
const NAMES: [keyof Answers, string, number][] = [
  ['size', 'Size', 513], ['depth', 'Canvas Depth', 514], ['color', 'Color Combination', 54], ['style', 'Design Style', 54],
  ['heading', 'Custom Heading', 54], ['family', 'Family Name', 54], ['rules', 'Family Rules', 54],
];

/** One Etsy transaction in Etsy's documented format (personalization answers as property_id 54 entries). */
export function syntheticTransaction(id: number, over: Answers = {}): EtsyTransaction {
  const v: Answers = {
    color: etsyColorOption(ETSY_COLOR_COMBINATIONS[0]), style: ETSY_STYLES[0].name, heading: 'Our House Rules', family: 'Anderson',
    rules: DEFAULT_RULES.join('\n'), size: ETSY_SIZES[1].name, depth: ETSY_DEPTHS[0].name, ...over,
  };
  return {
    transaction_id: id, receipt_id: 3900000000 + id, listing_id: 1800000001, quantity: 1,
    variations: NAMES.filter(([k]) => v[k] != null).map(([k, name, pid]) => ({ property_id: pid, value_id: null, formatted_name: name, formatted_value: v[k]! })),
  };
}

export interface SelfTestCase { name: string; tx: EtsyTransaction; builder: Personalization }

/** Each case pairs an Etsy transaction with the configuration a customer would make in the website builder. */
export function etsySelfTestCases(): SelfTestCase[] {
  const cases: SelfTestCase[] = [];
  let id = 1;
  for (const c of ETSY_COLOR_COMBINATIONS) {
    for (const s of ETSY_STYLES) {
      cases.push({
        name: `${c.id}-${s.template}`, tx: syntheticTransaction(id++, { color: etsyColorOption(c), style: s.name }),
        builder: { template: s.template, family: 'Anderson', heading: 'our-house-rules', customHeading: '', rules: [...DEFAULT_RULES], background: c.background, text: c.text, material: 'canvas-slim', size: '12x36' },
      });
    }
  }
  const rules = ['Be kind.', 'Tell the truth.', 'Say “please” & “thank you.”', 'Don’t give up!', 'We do hard things.', 'Hug every day.'];
  for (const d of ETSY_DEPTHS) {
    for (const z of ETSY_SIZES) {
      cases.push({
        name: `variant-${d.material}-${z.size}`,
        tx: syntheticTransaction(id++, { size: z.name, depth: d.name, style: 'Timeless Serif', color: etsyColorOption(ETSY_COLOR_COMBINATIONS[12]), heading: 'Rules of the Nest', family: 'O’Brien-Núñez', rules: rules.join('\n') }),
        builder: { template: 'serif', family: 'O’Brien-Núñez', heading: 'custom', customHeading: 'Rules of the Nest', rules, background: 'espresso', text: 'white', material: d.material, size: z.size },
      });
    }
  }
  // Optional fields blank: default heading, no family line.
  cases.push({
    name: 'blank-optional', tx: syntheticTransaction(id++, { heading: null, family: null, style: 'Modern Minimalist', color: etsyColorOption(ETSY_COLOR_COMBINATIONS[7]) }),
    builder: { template: 'minimal', family: '', heading: 'our-house-rules', customHeading: '', rules: [...DEFAULT_RULES], background: 'linen', text: 'charcoal', material: 'canvas-slim', size: '12x36' },
  });
  return cases;
}
