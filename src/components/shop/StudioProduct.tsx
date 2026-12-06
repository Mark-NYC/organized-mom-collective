/**
 * The ONE buyer page for every Product Studio design (/personalized/<slug>, and the admin "customer view").
 * Nothing here knows about a product: the form comes from the design's schema, the preview is drawn by the same
 * engine, fonts and Scene as the print file, and sizes/prices come from the live record. She types, checks the
 * exact print letter for letter, confirms, and pays in Stripe's embedded checkout. The server
 * (studio-checkout) re-validates and re-lays-out everything, re-checks Gelato and charges its own price.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { engineByRef } from '../../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../../supabase/functions/_shared/studio/products';
import { loadStudioFonts, type FontKey, type FontSet } from '../../../supabase/functions/_shared/studio/fonts';
import { errorMessage, exampleValues, normalizeValues, type FieldSpec } from '../../../supabase/functions/_shared/studio/personalization';
import { frontMockup } from '../../../supabase/functions/_shared/studio/mockups';
import type { Issue } from '../../../supabase/functions/_shared/studio/scene';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase-config';
import { cancelCheckout, loadStripe, previewToken } from '../../lib/shop';
import type { StudioPublicDesign } from '../../data/studio';

const fontCache: FontSet = {};
async function fontsFor(keys: FontKey[]): Promise<FontSet> {
  const missing = keys.filter((k) => !fontCache[k]);
  if (missing.length) {
    const { default: fontkit } = await import('@pdf-lib/fontkit');
    Object.assign(fontCache, await loadStudioFonts(fontkit as never, async (file) => {
      const res = await fetch(file);
      if (!res.ok) throw new Error('font_unavailable');
      return new Uint8Array(await res.arrayBuffer());
    }, missing));
  }
  return fontCache;
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const ISSUE: Record<string, string> = {
  missing_glyphs: 'uses a letter our lettering can’t print', text_too_long: 'is too long to fit', text_too_small: 'is too long to print at a readable size',
  ink_outside_safe_area: 'doesn’t fit', asset_missing: 'can’t be shown right now', empty: 'is required',
};
const issueText = (schema: readonly FieldSpec[], i: Issue) => `${schema.find((f) => f.id === i.field)?.label ?? 'Your text'} ${ISSUE[i.code] ?? 'doesn’t fit'}${i.code === 'missing_glyphs' && i.detail ? ` (${i.detail})` : ''}.`;
const MESSAGES: Record<string, string> = {
  sold_out: 'That size just became unavailable. Please pick another size.',
  unavailable: 'This print isn’t available right now. Please check back soon.',
  checkout_closed: 'Ordering isn’t open right now. Please check back soon.',
  rate_limited: 'Too many attempts. Please wait a few minutes and try again.',
  invalid_personalization: 'Please check your text: one of the fields isn’t valid.',
  design_does_not_fit: 'Your text doesn’t fit the design. Try a shorter version.',
};

type Draft = Record<string, string | string[] | Record<string, string>[]>;

function FieldInput({ f, value, set }: { f: FieldSpec; value: Draft[string] | undefined; set: (v: Draft[string]) => void }) {
  const input = 'mt-1 block w-full rounded-[3px] border border-rule-strong bg-white px-3 py-2';
  if (f.type === 'text') return <input className={input} value={String(value ?? '')} maxLength={f.maxLength} onChange={(e) => set(e.target.value)} aria-describedby={f.help ? `${f.id}-help` : undefined} />;
  if (f.type === 'choice') return <select className={input} value={String(value ?? f.default ?? f.options[0].value)} onChange={(e) => set(e.target.value)}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  if (f.type === 'list') {
    const list = Array.isArray(value) ? (value as string[]) : [];
    return <textarea className={input} rows={Math.min(f.max, 6)} value={list.join('\n')} onChange={(e) => set(e.target.value.split('\n').slice(0, f.max))} />;
  }
  const rows = Array.isArray(value) ? (value as Record<string, string>[]) : [];
  return (
    <div className="mt-1 space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          {f.columns.map((c) => <input key={c.key} aria-label={`${c.label} ${i + 1}`} placeholder={c.label} className="min-w-0 flex-1 rounded-[3px] border border-rule-strong bg-white px-3 py-2" maxLength={c.maxLength} value={r[c.key] ?? ''} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, [c.key]: e.target.value } : x)))} />)}
          {rows.length > f.min && <button type="button" className="text-link" onClick={() => set(rows.filter((_, j) => j !== i))}>Remove</button>}
        </div>
      ))}
      {rows.length < f.max && <button type="button" className="text-link" onClick={() => set([...rows, Object.fromEntries(f.columns.map((c) => [c.key, '']))])}>Add a line</button>}
    </div>
  );
}

export default function StudioProduct({ design, checkout = true, etsyUrl }: { design: StudioPublicDesign; checkout?: boolean; etsyUrl?: string }) {
  const engine = engineByRef(design.engine);
  const line = lineById(design.line);
  const schema = useMemo(() => (engine ? engine.schema(design.config) : []), [engine, design.config]);
  const [draft, setDraft] = useState<Draft>(() => exampleValues(schema) as Draft);
  const [size, setSize] = useState(design.sizes[0]?.size ?? '');
  const [preview, setPreview] = useState<{ svg?: string; issues: Issue[]; error?: string }>({ issues: [] });
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<'edit' | 'loading' | 'paying' | 'error'>('edit');
  const [message, setMessage] = useState('');
  const mount = useRef<HTMLDivElement>(null);
  const session = useRef<{ id: string; destroy: () => void } | null>(null);

  const values = useMemo(() => normalizeValues(schema, draft), [schema, draft]);
  const offer = design.sizes.find((s) => s.size === size);
  const spec = line?.sizes.find((s) => s.size === size);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!engine || !line || !spec) return setPreview({ issues: [], error: 'This design can’t be shown right now.' });
      if (!values.ok) return setPreview((p) => ({ ...p, issues: [], error: values.errors.map((e) => errorMessage(schema, e)).join(' ') }));
      const fonts = await fontsFor(engine.fonts(design.config));
      const r = engine.render(design.config, values.value, { trimMm: spec.trimMm, fonts, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      if (!live) return;
      setPreview({ svg: r.scene ? frontMockup(r.scene, { w: 1000, h: 1000 }, 0.82, '#f1f2f2') : undefined, issues: r.ok ? [] : r.issues });
    })().catch(() => live && setPreview({ issues: [], error: 'The preview didn’t load. Please refresh the page.' }));
    return () => { live = false; };
  }, [engine, line, spec, values, schema, design.config]);

  useEffect(() => { setConfirmed(false); }, [draft, size]);
  useEffect(() => () => { if (session.current) { cancelCheckout(session.current.id); session.current.destroy(); } }, []);

  const printable = values.ok && !preview.error && !preview.issues.length && !!preview.svg;

  async function pay() {
    if (!values.ok || !offer) return;
    setState('loading');
    try {
      const preview = previewToken();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/studio-checkout`, {
        method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(preview ? { 'x-shop-preview': preview } : {}) },
        body: JSON.stringify({ action: 'create', slug: design.slug, size, values: values.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.client_secret) { setState('error'); setMessage(MESSAGES[data.error] ?? 'We couldn’t open checkout. Please try again in a moment.'); return; }
      const stripe = await loadStripe();
      const embedded = await stripe.initEmbeddedCheckout({ fetchClientSecret: async () => data.client_secret });
      session.current = { id: data.session_id, destroy: () => embedded.destroy() };
      setState('paying');
      embedded.mount(mount.current!);
    } catch {
      setState('error'); setMessage('We couldn’t load the secure payment form. Check your connection and try again.');
    }
  }
  function edit() {
    if (session.current) { cancelCheckout(session.current.id); session.current.destroy(); session.current = null; }
    setState('edit');
  }

  if (!engine || !line) return <p>This design isn’t available right now.</p>;
  return (
    <div className={etsyUrl ? "flex flex-col-reverse gap-6 [&_figure]:static" : "grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] lg:items-start"}>
      <figure className="min-w-0 lg:sticky lg:top-6">
        <div className="bg-[#f1f2f2] [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={`Preview of your ${design.title} print`} dangerouslySetInnerHTML={{ __html: preview.svg ?? '' }} />
        <figcaption className="mt-2 text-center text-sm text-soft">{etsyUrl ? 'Live artwork preview · Natural wood frame' : 'This is the print we’ll make, letter for letter. Natural wood frame.'}</figcaption>
      </figure>
      <div>
        <h1 className="page-title">{design.title}</h1>
        {design.story && <p className="mt-3 leading-relaxed">{design.story}</p>}
        {state === 'paying' ? null : (
          <form className="mt-6 space-y-5" onSubmit={(e) => { e.preventDefault(); if (confirmed && printable && checkout) void pay(); }}>
            {schema.map((f) => (
              <label key={f.id} className="block">
                <span className="font-bold">{f.label}{f.required === false ? <span className="font-normal text-soft"> (optional)</span> : null}</span>
                {f.help && <span id={`${f.id}-help`} className="block text-sm text-soft">{f.help}</span>}
                {f.type === 'list' && <span className="block text-sm text-soft">One per line, up to {f.max}.</span>}
                <FieldInput f={f} value={draft[f.id]} set={(v) => setDraft((d) => ({ ...d, [f.id]: v }))} />
              </label>
            ))}
            <fieldset>
              <legend className="font-bold">Size</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {design.sizes.map((s) => {
                  const l = line.sizes.find((x) => x.size === s.size);
                  return (
                    <label key={s.size} className={`flex cursor-pointer items-center justify-between rounded-[3px] border px-3 py-2 ${s.size === size ? 'border-ink' : 'border-rule-strong'}`}>
                      <span className="flex items-center gap-2"><input type="radio" name="size" checked={s.size === size} onChange={() => setSize(s.size)} />{l?.label ?? s.size}</span>
                      <span>{usd(s.price_cents)}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {(preview.error || preview.issues.length > 0) && (
              <div role="alert" className="rounded-[3px] border border-[#b4462f] p-3 text-[#8a2f1d]">
                {preview.error ?? preview.issues.map((i) => issueText(schema, i)).join(' ')}
              </div>
            )}
            {checkout && <label className="flex items-start gap-3 rounded-[3px] border border-rule p-4">
              <input type="checkbox" className="mt-1" checked={confirmed} disabled={!printable} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>The spelling, wording and size are correct. I understand personalized prints are made to order.</span>
            </label>}
            {checkout && <p className="text-sm text-soft">US shipping included. Sales tax, if any, is added at payment.</p>}
            {checkout
              ? <button type="submit" className="btn-primary w-full disabled:opacity-50" disabled={!confirmed || !printable || state === 'loading'}>{state === 'loading' ? 'Opening secure checkout…' : `Continue to payment${offer ? `, ${usd(offer.price_cents)}` : ''}`}</button>
              : etsyUrl ? <>
                <a href={etsyUrl} className="fd-order">Order on Etsy</a>
                <p className="text-sm text-soft">Select the same options and enter your family name and date on Etsy. Your preview choices stay on this page.</p>
              </> : <p className="text-sm text-soft">Customer view: checkout is off here.</p>}
            {state === 'error' && <p role="alert" className="text-[#8a2f1d]">{message}</p>}
          </form>
        )}
        {state === 'paying' && <button type="button" className="text-link mt-4" onClick={edit}>Change my design</button>}
        <div ref={mount} className="mt-4" />
      </div>
    </div>
  );
}
