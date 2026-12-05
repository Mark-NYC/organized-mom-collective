/**
 * Owner review switch for the monogram preview page: the same generator and benchmark grid, with the surname
 * lettering switchable between the candidate script fonts and a fixed or automatic swash length.
 * It only swaps the script font and swash setting in the design config; the composition, the engine and the
 * print path are unchanged. Preview only: ordering stays off.
 */
import { useMemo, useState } from 'react';
import StudioProduct from './StudioProduct';
import MonogramReviewGrid from './MonogramReviewGrid';
import type { StudioPublicDesign } from '../../data/studio';
import type { StackConfig, SwashLength } from '../../../supabase/functions/_shared/studio/compose';

const FONTS = [
  { key: 'barokah', label: 'Barokah Signature', swashes: false },
  { key: 'omc-signature', label: 'OMC Signature (WindSong with extended swashes)', swashes: true },
  { key: 'windsong', label: 'WindSong, unmodified', swashes: false },
  { key: 'omc-signature-original', label: 'Original OMC Signature (pen-drawn)', swashes: true },
] as const;
const LENGTHS: { value: SwashLength; label: string }[] = [
  { value: 'auto', label: 'Automatic (fits the name)' },
  { value: 'short', label: 'Short' },
  { value: 'long', label: 'Long' },
  { value: 'extra-long', label: 'Extra long' },
];

export default function MonogramFontLab({ design }: { design: StudioPublicDesign }) {
  const [font, setFont] = useState<(typeof FONTS)[number]['key']>('barokah');
  const [swash, setSwash] = useState<SwashLength>('auto');
  const current = FONTS.find((f) => f.key === font)!;
  const variant = useMemo<StudioPublicDesign>(() => {
    const cfg = design.config as StackConfig;
    const elements = cfg.elements.map((e, i) => (i === 1 && e.type === 'text' ? { ...e, style: { ...e.style, font, swash } } : e));
    return { ...design, config: { ...cfg, elements } as typeof design.config };
  }, [design, font, swash]);
  const select = 'mt-1 block w-full rounded-[3px] border border-rule-strong bg-white px-3 py-2';
  return (
    <>
      <section aria-labelledby="font-lab" className="mb-8 border border-rule bg-white p-5">
        <h2 id="font-lab" className="text-lg font-bold">Compare lettering</h2>
        <p className="mt-1 text-sm">Switch the surname lettering and the swash length. The initial, the date and the layout stay the same.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-bold">
            Script font
            <select className={select} value={font} onChange={(e) => setFont(e.target.value as typeof font)} data-testid="font-select">
              {FONTS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-bold">
            Swash length
            <select className={select} value={current.swashes ? swash : 'auto'} disabled={!current.swashes} onChange={(e) => setSwash(e.target.value as SwashLength)} data-testid="swash-select">
              {LENGTHS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
            {!current.swashes && <span className="mt-1 block text-xs font-normal">{font === 'barokah' ? 'Barokah uses its built-in swash length.' : 'Unmodified WindSong has no long swashes.'}</span>}
          </label>
        </div>
      </section>
      <StudioProduct design={variant} checkout={false} />
      <MonogramReviewGrid design={variant} />
    </>
  );
}
