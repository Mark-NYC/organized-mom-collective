/**
 * Owner review aid for the monogram preview page: the benchmark surnames drawn by the real engine and fonts (the
 * same Scene the print PDF is built from), side by side at one framed size. Preview only: no ordering.
 */
import { useEffect, useState } from 'react';
import { engineByRef } from '../../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../../supabase/functions/_shared/studio/products';
import { loadStudioFonts, type FontSet } from '../../../supabase/functions/_shared/studio/fonts';
import { frontMockup } from '../../../supabase/functions/_shared/studio/mockups';
import type { StudioPublicDesign } from '../../data/studio';

const NAMES = ['Goering', 'Hanson', 'Anderson', 'Bennett', 'Montgomery', 'Smith', 'Williams', 'Ng', 'O’Brien', 'Rodriguez'];

export default function MonogramReviewGrid({ design }: { design: StudioPublicDesign }) {
  const engine = engineByRef(design.engine);
  const line = lineById(design.line);
  const [size, setSize] = useState(design.sizes.find((s) => s.size === '18x24')?.size ?? design.sizes[0]?.size);
  const [date, setDate] = useState<'full' | 'year'>('full');
  const [cards, setCards] = useState<{ name: string; svg: string; ok: boolean }[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      if (!engine || !line) return;
      const { default: fontkit } = await import('@pdf-lib/fontkit');
      const fonts: FontSet = await loadStudioFonts(fontkit as never, async (f) => new Uint8Array(await (await fetch(f)).arrayBuffer()), engine.fonts(design.config));
      const spec = line.sizes.find((s) => s.size === size)!;
      const out = NAMES.map((name) => {
        const r = engine.render(design.config, { surname: name, established: date === 'full' ? '2025-04-27' : '2025' }, { trimMm: spec.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
        return { name, ok: r.ok, svg: r.scene ? frontMockup(r.scene, { w: 600, h: 700 }, 0.9, '#f1f2f2') : '' };
      });
      if (live) setCards(out);
    })();
    return () => { live = false; };
  }, [engine, line, size, date, design.config]);
  if (!engine || !line) return null;
  return (
    <section className="mt-16" aria-labelledby="review-grid">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="review-grid" className="text-xl font-bold">Benchmark surnames</h2>
          <p className="text-sm text-soft">Drawn live with the production engine and the lettering chosen above, exactly as they would print.</p>
        </div>
        <div className="flex gap-3 text-sm">
          <label>Size <select className="ml-1 rounded-[3px] border border-rule-strong bg-white px-2 py-1" value={size} onChange={(e) => setSize(e.target.value)}>{design.sizes.map((s) => <option key={s.size} value={s.size}>{line.sizes.find((x) => x.size === s.size)?.label ?? s.size}</option>)}</select></label>
          <label>Date <select className="ml-1 rounded-[3px] border border-rule-strong bg-white px-2 py-1" value={date} onChange={(e) => setDate(e.target.value as 'full' | 'year')}><option value="full">Full date</option><option value="year">Year only</option></select></label>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <figure key={c.name} className="min-w-0">
            <div className="bg-[#f1f2f2] [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={`${c.name} monogram`} dangerouslySetInnerHTML={{ __html: c.svg }} />
            <figcaption className="mt-1 text-center text-sm">{c.name}{c.ok ? '' : ' · does not fit'}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
