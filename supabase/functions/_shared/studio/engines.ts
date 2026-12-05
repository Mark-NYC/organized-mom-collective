import { palettes as familyYearsPalettes } from '../family-years/palettes.ts';
/**
 * Artwork engine registry. An engine is CODE, versioned and frozen; a design is DATA (a config record that
 * names `engine@version`). Launching a new product means writing a config, not a new codebase.
 *
 * Version rule: once an engine version has rendered an approved design, its output must never change.
 * tests/studio-engines.test.ts pins a SHA-256 of every registered version's output for fixed inputs; any
 * change to shared layout code that moves a single point fails that test. To change behaviour, add
 * `<id>@<n+1>` and leave the old version registered (previously purchased artwork re-renders identically).
 *
 * Legacy engines (Our Children, House Rules, Family Values, Family Years, static masters) keep their own
 * tested code paths and admin pages; they are registered here so the catalog, pricing, listing, mockup and
 * fulfillment layers treat every product the same way.
 */
import { composeStack, stackConfigProblems, type AssetLibrary, type ComposeContext, type StackConfig } from './compose.ts';
import { schemaProblems, type FieldSpec, type Values } from './personalization.ts';
import type { EngineResult } from './scene.ts';
import { composeMonogram } from './monogram.ts';
import { composeMonogramV3 } from './monogram-v3.ts';
import { STUDIO_FONTS } from './fonts.ts';
import type { FontKey } from './fonts.ts';

export type EngineFamily = 'family-names' | 'quote' | 'values-rules' | 'milestones' | 'botanical' | 'line-art';

export interface RightsRecord {
  /** original: our own words/artwork. public-domain: e.g. KJV scripture. licensed: a written license on file. */
  kind: 'original' | 'public-domain' | 'licensed';
  /** Where the proof lives (license file path, or the public-domain source). Required unless original. */
  proof?: string;
  reference?: string;
}

export interface StudioEngine {
  ref: string;
  id: EngineFamily;
  version: number;
  label: string;
  summary: string;
  kind: 'stack';
  /** Problems with a design config (empty = renderable). Asset problems need the library. */
  problems(config: StackConfig & { rights?: RightsRecord }, assets: AssetLibrary): string[];
  schema(config: StackConfig): FieldSpec[];
  fonts(config: StackConfig): FontKey[];
  render(config: StackConfig, values: Values, ctx: ComposeContext): EngineResult;
}

export interface LegacyEngine {
  ref: string; id: string; label: string; kind: 'legacy';
  /** The module's own DESIGN_VERSION (orders store it; fulfillment refuses a mismatch). */
  designVersion: string;
  admin: string;
  code: string;
}

const fontsOf = (c: StackConfig) => [...new Set(c.elements.flatMap((e) => (e.type === 'text' ? [e.style.font] : e.type === 'repeat' ? [e.style.font, ...(e.sub ? [e.sub.style.font] : [])] : [])))];
const hasField = (c: StackConfig, type: FieldSpec['type']) => c.fields.some((f) => f.type === type);
export const assetKeys = (c: StackConfig): string[] => c.elements.flatMap((e) => {
  if (e.type !== 'art') return [];
  const m = e.asset.match(/\{([a-z0-9_]+)\}/);
  if (!m) return [e.asset];
  const f = c.fields.find((x) => x.id === m[1]);
  return f?.type === 'choice' ? f.options.map((o) => e.asset.replace(m[0], o.value)) : [`${e.asset} (template field must be a choice)`];
});

function stackEngine(id: EngineFamily, version: number, label: string, summary: string, extra: (c: StackConfig & { rights?: RightsRecord }, assets: AssetLibrary) => string[]): StudioEngine {
  return {
    ref: `${id}@${version}`, id, version, label, summary, kind: 'stack',
    problems: (c, assets) => {
      const base = stackConfigProblems(c);
      if (base.length && base[0].startsWith('palette')) return base;
      return [...base, ...schemaProblems(c.fields), ...extra(c, assets),
        ...assetKeys(c).filter((k) => !assets[k]).map((k) => `artwork asset "${k}" is not in the licensed asset library`)];
    },
    schema: (c) => c.fields,
    fonts: fontsOf,
    render: (c, v, ctx) => composeStack(c, v, ctx),
  };
}

const rightsProblems = (r: RightsRecord | undefined) =>
  !r ? ['rights record required (original, public-domain or licensed)'] : r.kind !== 'original' && !r.proof?.trim() ? [`rights: ${r.kind} text needs proof (source or license file)`] : [];

export const ENGINES: readonly StudioEngine[] = [
  stackEngine('family-names', 1, 'Family names & typography', 'Surnames, first names, established dates set in licensed fonts.', (c) => [
    ...(c.fields.length ? [] : ['at least one personalization field']),
    ...(c.fields.some((f) => f.type === 'entries') ? ['use the milestones engine for dated entries'] : []),
  ]),
  {
    ...stackEngine('family-names', 2, 'Portrait monogram', 'Large surname initial, script name and established date.', (c) => [
      ...(c.fields.length === 2 && c.fields.some(f => f.id === 'surname' && f.type === 'text' && f.charset === 'name') && c.fields.some(f => f.id === 'established' && f.type === 'text' && f.charset === 'date') ? [] : ['monogram requires surname and established date fields']),
      ...(c.elements.length === 3 && c.elements.every(e => e.type === 'text') ? [] : ['monogram requires three text styles']),
    ]),
    render: composeMonogram,
  },
  {
    ...stackEngine('family-names', 3, 'Portrait monogram with font swashes', 'Large serif initial, script surname with the font’s own swashes, established date.', (c) => [
      ...(c.fields.filter(f => f.id !== 'layout' && f.id !== 'palette').length === 2 && c.fields.some(f => f.id === 'surname' && f.type === 'text' && f.charset === 'name') && c.fields.some(f => f.id === 'established' && f.type === 'text' && f.charset === 'date') ? [] : ['monogram requires surname and established date fields']),
      ...(c.elements.length === 3 && c.elements.every(e => e.type === 'text') ? [] : ['monogram requires three text styles']),
      ...(c.elements[1]?.type === 'text' && STUDIO_FONTS[c.elements[1].style.font]?.style === 'script' ? [] : ['monogram v3 sets the surname in a script font']),
      ...(c.fields.every(f => f.id !== 'layout' || (f.type === 'choice' && f.options.length === 2 && f.options.some(o => o.value === 'classic') && f.options.some(o => o.value === 'edge-to-edge') && ['classic', 'edge-to-edge'].includes(f.default ?? ''))) ? [] : ['monogram layout must offer Classic and Edge-to-Edge with a default']),
      ...(c.fields.every(f => f.id !== 'palette' || (f.type === 'choice' && f.options.every(o => o.value === 'black-white' || Object.hasOwn(familyYearsPalettes, o.value)))) ? [] : ['monogram colors must use the shared family timeline palettes']),
    ]),
    render: composeMonogramV3,
  },
  stackEngine('quote', 1, 'Quotes & scripture', 'Static or lightly personalized text; rights are recorded and checked.', (c) => [
    ...rightsProblems(c.rights),
    ...(c.elements.some((e) => e.type === 'repeat') ? ['quotes don’t repeat list items'] : []),
  ]),
  stackEngine('values-rules', 1, 'Family values & house rules', 'A heading and a buyer-written list of values or rules.', (c) => [
    ...(hasField(c, 'list') && c.elements.some((e) => e.type === 'repeat') ? [] : ['needs a list field and a repeat element']),
  ]),
  stackEngine('milestones', 1, 'Milestones & dates', 'Years or dates with short labels: weddings, births, homes.', (c) => [
    ...(c.fields.some((f) => f.type === 'entries' && f.columns.some((col) => col.charset === 'year' || col.charset === 'date')) ? [] : ['needs an entries field with a year or date column']),
    ...(c.elements.some((e) => e.type === 'repeat') ? [] : ['needs a repeat element for the entries']),
  ]),
  stackEngine('botanical', 1, 'Birth flowers & botanicals', 'Licensed vector florals chosen by month, with names.', (c) => [
    ...(c.elements.some((e) => e.type === 'art' && /\{[a-z0-9_]+\}/.test(e.asset)) ? [] : ['needs an art element chosen by a field, e.g. "birth-flower/{month}"']),
    ...rightsProblems(c.rights ?? { kind: 'licensed' }),
  ]),
  stackEngine('line-art', 1, 'Personalized line art', 'A licensed or original line drawing with personalized lettering.', (c) => [
    ...(c.elements.some((e) => e.type === 'art') ? [] : ['needs an art element']),
    ...rightsProblems(c.rights),
  ]),
];

export const LEGACY_ENGINES: readonly LegacyEngine[] = [
  { ref: 'our-children@our-children-v2', id: 'our-children', label: 'Our Children (anchored names on line art)', kind: 'legacy', designVersion: 'our-children-v2', admin: '/admin/our-children', code: 'supabase/functions/_shared/our-children/' },
  { ref: 'family-house-rules@family-house-rules-v1', id: 'family-house-rules', label: 'Family House Rules (canvas)', kind: 'legacy', designVersion: 'family-house-rules-v1', admin: '/admin/house-rules', code: 'supabase/functions/_shared/house-rules/' },
  { ref: 'family-values-poster@family-values-poster-v2', id: 'family-values-poster', label: 'Family Values Poster (hanging)', kind: 'legacy', designVersion: 'family-values-poster-v2', admin: '/admin/poster', code: 'supabase/functions/_shared/family-values/' },
  { ref: 'family-years@1', id: 'family-years', label: 'The Years That Made Us (family timeline)', kind: 'legacy', designVersion: 'family-years-v1', admin: '/admin/wall-art', code: 'supabase/functions/_shared/family-years/' },
  { ref: 'static-master@1', id: 'static-master', label: 'Static framed art from vector masters', kind: 'legacy', designVersion: 'print-file-builder-v1', admin: '/admin/wall-art', code: 'supabase/functions/_shared/wall-art/' },
];

export const engineByRef = (ref: string) => ENGINES.find((e) => e.ref === ref) ?? null;
export const latestEngine = (id: EngineFamily) => ENGINES.filter((e) => e.id === id).sort((a, b) => b.version - a.version)[0];
