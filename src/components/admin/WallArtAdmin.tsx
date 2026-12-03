import { useEffect, useMemo, useRef, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import { wallArtAdmin } from '../../lib/poster-shop';
import { listingModel } from '../../data/wall-art';
import '../../styles/product-listing.css';

/**
 * Owner tools for framed wall art, every design: create and edit designs, upload masters and photos, set sizes and
 * prices (with margins), build and check production files, approve them, switch sales on or off, preview the
 * listing, and turn website and Etsy orders into unpaid Gelato drafts. Server: shop-wall-art-admin.
 */
export default function WallArtAdmin() {
  return <AdminGate>{(ctx) => <Tools ctx={ctx} />}</AdminGate>;
}

interface Margin { landedCents: number; feesCents: number; contributionCents: number; margin: number; status: 'ok' | 'below_target' | 'refused' }
interface Size {
  product_slug: string; size: string; label: string; sku: string; offered: boolean; product_uid: string; frame_line: 'unmounted' | 'mounted'; trim_mm: { w: number; h: number };
  active: boolean; cap_remaining: number; price_cents: number | null; etsy_price_cents: number | null;
  master_path: string | null; production_path: string | null; margin: Margin | null; problems: string[];
}
interface Image { src: string; alt: string; caption?: string; kind?: string }
interface Design {
  slug: string; product_group: string; sku_code: string; title: string; page_path: string; collection: string | null; description: string; story: string | null;
  details: string[]; seo_title: string | null; seo_description: string | null; background: 'white' | 'full-bleed'; images: Image[]; status: string; legacy_page: boolean;
  attribution: string | null; launch_problems: string[]; naming_problems: string[]; sizes: Size[];
}
interface PrintFile { storage_object_path: string; product_slug: string; sha256: string; approved: boolean; page_mm: { w: number; h: number }; mode: string | null; scale: number; created_at: string; approved_note: string | null }
interface Master { storage_object_path: string; design_slug: string; size: string; kind: string; ok: boolean; original_name: string | null; created_at: string; report: { errors: string[]; warnings: string[]; mode?: string; pageMm?: { w: number; h: number }; fonts?: { name: string; embedded: boolean }[]; images?: { name: string; dpi: number | null }[] } }
interface Overview {
  designs: Design[];
  frames: { size: string; label: string; uid: string; productCents: number; shippingCents: number; defaultPriceCents: number; margin_at_default: Margin }[];
  status: { product_slug: string; gelato_stock_status: string; gelato_us_supported: boolean; availability_error: string | null; checked_at: string | null; auto_paused: boolean }[];
  files: PrintFile[];
  masters: Master[];
  drafts: { id: string; kind: string; reference: string; product_slug: string; quantity: number; status: string; gelato_order_id: string | null; error_code: string | null; created_at: string }[];
  orders: {
    id: string; order_number: number | null; created_at: string; payment_status: string; fulfillment_status: string; refunded_cents: number;
    shipping_name: string | null; shipping_address: { city?: string; state?: string } | null;
    shop_order_items: { product_slug: string; quantity: number }[];
    shop_gelato_orders: { status: string; gelato_order_id: string | null; error_code: string | null } | null;
  }[];
  etsy_orders: { transaction_id: string; receipt_id: string; product_slug: string | null; sku: string | null; quantity: number; status: string; problems: string[]; recipient: { firstName?: string; lastName?: string; city?: string; state?: string } | null; gelato_order_id: string | null; error_code: string | null }[];
  etsy_listings: { listing_id: string; product_slug: string; last_check: { problems: string[]; warnings: string[]; listing: { title: string; state: string } } | null; last_checked_at: string | null }[];
  publish_configured: boolean;
}
type Call = <T>(body: Record<string, unknown>) => Promise<T>;
type Run = (what: string, fn: () => Promise<string | void>) => Promise<void>;

const money = (c: number | null | undefined) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`);
const pct = (m: Margin | null) => (m ? `${(m.margin * 100).toFixed(1)} %` : '—');
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : 'never');
const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-[0.95rem] font-semibold text-paper disabled:opacity-50';
const ghost = 'min-h-11 rounded-[3px] border border-rule-strong px-3 text-[0.92rem] font-semibold disabled:opacity-50';
const table = 'w-full min-w-[760px] text-left text-[0.9rem]';
const sizeOf = (slug: string | null) => slug?.match(/-wood-(\d+x\d+)$/)?.[1].replace('x', ' × ') ?? '—';
const designOf = (slug: string | null, designs: Design[]) => designs.find((d) => slug?.startsWith(`${d.product_group}-`))?.title.replace(/ Framed Wall Art$/, '') ?? '';

async function sha256(file: Blob) {
  const d = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function putFile(url: string, file: File, type: string) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': type, 'x-upsert': 'false' }, body: file });
  if (!r.ok && r.status !== 409) throw new Error(`upload_${r.status}`);
}

function Tools({ ctx }: { ctx: AdminContext }) {
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<string>('');
  const call: Call = (body) => wallArtAdmin(ctx.session.access_token, body);
  const run: Run = async (what, fn) => {
    setBusy(what); setMessage('');
    try {
      const done = await fn();
      setData(await call<Overview>({ action: 'overview' }));
      if (done) setMessage(done);
    } catch (e) {
      const err = e as Error & { data?: { detail?: string; problems?: string[]; code?: string; margin?: Margin } };
      setMessage(`Didn’t work: ${err.message}${err.data?.code ? ` (${err.data.code})` : ''}${err.data?.detail ? ` — ${err.data.detail}` : ''}${err.data?.problems ? ` — ${err.data.problems.join('; ')}` : ''}`);
    } finally { setBusy(''); }
  };
  useEffect(() => { void run('load', async () => {}); }, []);
  useEffect(() => { if (data && !selected) setSelected(data.designs.find((d) => !d.legacy_page)?.slug ?? data.designs[0]?.slug ?? ''); }, [data]);
  const design = data?.designs.find((d) => d.slug === selected) ?? null;
  const p = { data: data!, call, run, busy };

  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-serif text-[2rem]">Framed wall art</h1>
        <p className="mt-2 max-w-3xl text-soft">Every design uses the same natural wood frame and Gelato products; each design × size is its own product, SKU and print file, so orders can never pick up another design’s artwork. Nothing here prints or charges: Gelato only ever gets unpaid <strong>drafts</strong> you convert by hand.</p>
        {message && <p role="alert" className="mt-4 rounded-[3px] border border-rule-strong bg-paper p-3">{message}</p>}
      </section>
      {data && (
        <>
          <DesignPicker {...p} selected={selected} setSelected={setSelected} />
          {design && <DesignPanel key={design.slug} {...p} design={design} />}
          <Availability {...p} />
          <Orders {...p} />
          <Etsy {...p} />
          <Drafts {...p} />
        </>
      )}
    </div>
  );
}

type P = { data: Overview; call: Call; run: Run; busy: string };

function DesignPicker({ data, call, run, busy, selected, setSelected }: P & { selected: string; setSelected: (s: string) => void }) {
  const [draft, setDraft] = useState({ slug: '', sku_code: '', title: '', collection: '' });
  return (
    <section aria-labelledby="designs-h">
      <h2 id="designs-h" className="text-[1.3rem] font-semibold">Designs</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {data.designs.map((d) => (
          <button key={d.slug} className={d.slug === selected ? button : ghost} onClick={() => setSelected(d.slug)}>
            {d.title.replace(/ Framed Wall Art$/, '')} <span className="font-normal">· {d.legacy_page ? 'own page' : d.status}</span>
          </button>
        ))}
      </div>
      <details className="mt-4 max-w-3xl rounded-[3px] border border-rule p-3">
        <summary className="cursor-pointer font-semibold">New design</summary>
        <p className="mt-2 text-[0.9rem] text-soft">Creates six sizes as inactive products (sales cap 0) at the standard prices, with the verified Gelato products and no print files. The page address will be <code>/{draft.slug || 'your-design'}-wall-art</code>. Slug and SKU code can’t change later.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-[0.9rem]">Slug<input className={adminInput} value={draft.slug} placeholder="you-belong-here" onChange={(e) => setDraft({ ...draft, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} /></label>
          <label className="text-[0.9rem]">SKU code<input className={adminInput} value={draft.sku_code} placeholder="YBH" onChange={(e) => setDraft({ ...draft, sku_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) })} /></label>
          <label className="text-[0.9rem]">Title<input className={adminInput} value={draft.title} placeholder="You Belong Here Framed Wall Art" onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
          <label className="text-[0.9rem]">Collection<input className={adminInput} value={draft.collection} onChange={(e) => setDraft({ ...draft, collection: e.target.value })} /></label>
        </div>
        <button className={`${button} mt-3`} disabled={!!busy || !draft.slug || !draft.sku_code || draft.title.length < 3}
          onClick={() => run('create', async () => { await call({ action: 'design-save', design: draft }); setSelected(draft.slug); return 'Design created (draft, not on sale).'; })}>Create draft design</button>
      </details>
    </section>
  );
}

function DesignPanel({ data, call, run, busy, design }: P & { design: Design }) {
  const [tab, setTab] = useState<'details' | 'photos' | 'sizes' | 'preview' | 'sales'>(design.legacy_page ? 'sizes' : 'details');
  const tabs = design.legacy_page ? (['sizes'] as const) : (['details', 'photos', 'sizes', 'preview', 'sales'] as const);
  return (
    <section aria-labelledby="design-h" className="rounded-[3px] border border-rule p-4">
      <h2 id="design-h" className="text-[1.4rem] font-semibold">{design.title}</h2>
      <p className="text-[0.9rem] text-soft">{design.page_path} · SKU {`OMC-${design.sku_code}-WOOD-…`} · {design.collection ?? 'no collection'} · status <strong>{design.status}</strong>{design.legacy_page ? ' · hand-built page (copy and photos are edited in code)' : ''}</p>
      {[...design.naming_problems].length > 0 && <p role="alert" className="mt-2 text-[0.9rem]"><strong>Mapping problems:</strong> {design.naming_problems.join('; ')}</p>}
      <div role="tablist" className="mt-4 flex flex-wrap gap-2">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? button : ghost} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      <div className="mt-4">
        {tab === 'details' && <Details {...{ call, run, busy, design }} />}
        {tab === 'photos' && <Photos {...{ call, run, busy, design }} />}
        {tab === 'sizes' && <Sizes {...{ data, call, run, busy, design }} />}
        {tab === 'preview' && <ListingPreview design={design} />}
        {tab === 'sales' && <Sales {...{ data, call, run, busy, design }} />}
      </div>
    </section>
  );
}

function Details({ call, run, busy, design }: Omit<P, 'data'> & { design: Design }) {
  const [f, setF] = useState({ ...design, details: design.details.join('\n') });
  const field = (k: keyof typeof f, label: string, max: number, area = false, hint = '') => (
    <label className="block text-[0.9rem]">{label} <span className="text-soft">({String(f[k] ?? '').length}/{max}){hint ? ` · ${hint}` : ''}</span>
      {area ? <textarea className={`${adminInput} min-h-24 py-2`} maxLength={max} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input className={adminInput} maxLength={max} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </label>
  );
  return (
    <div className="max-w-3xl space-y-3">
      {field('title', 'Title', 120)}
      {field('collection', 'Collection', 80)}
      {field('description', 'Description (item details, first lines of the listing)', 600, true)}
      {field('details', 'Extra detail lines (one per line)', 1600, true)}
      {field('story', 'Story section', 2000, true)}
      {field('seo_title', 'SEO title', 70, false, 'search result title')}
      {field('seo_description', 'SEO description', 170, true, 'search result snippet and Pinterest description')}
      {field('attribution', 'Attribution / credit', 200)}
      <label className="block text-[0.9rem]">Paper background
        <select className={adminInput} value={f.background} onChange={(e) => setF({ ...f, background: e.target.value as Design['background'] })}>
          <option value="white">White paper: trim-size masters get a white 4 mm bleed</option>
          <option value="full-bleed">Coloured / full-bleed: masters must include their own 4 mm bleed</option>
        </select>
      </label>
      <button className={button} disabled={!!busy} onClick={() => run('save', async () => {
        await call({ action: 'design-save', design: { ...f, details: f.details.split('\n') } });
        return 'Saved. A design on sale shows the change on the website after the next site rebuild.';
      })}>{busy === 'save' ? 'Saving…' : 'Save details'}</button>
    </div>
  );
}

function Photos({ call, run, busy, design }: Omit<P, 'data'> & { design: Design }) {
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [kind, setKind] = useState('lifestyle');
  const move = (i: number, d: number) => {
    const srcs = design.images.map((x) => x.src);
    const [x] = srcs.splice(i, 1);
    srcs.splice(i + d, 0, x);
    return run('order', async () => { await call({ action: 'image-order', design: design.slug, srcs }); });
  };
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-[0.9rem] text-soft">Only real mockups of THIS artwork in the natural wood frame (no mat, true scale). The first photo is the listing’s main image, the /shop card and the Pinterest image. JPEG, WebP or PNG, up to 8 MB, square 1588 px or larger recommended.</p>
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <label className="text-[0.9rem]">Photo<input className={adminInput} type="file" accept="image/jpeg,image/webp,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <label className="text-[0.9rem]">Kind<select className={adminInput} value={kind} onChange={(e) => setKind(e.target.value)}><option value="product">Product (front view)</option><option value="lifestyle">Lifestyle (room)</option><option value="detail">Detail</option></select></label>
        <label className="text-[0.9rem]">Alt text (required)<input className={adminInput} value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="You Belong Here print in a natural wood frame above a bench" /></label>
        <label className="text-[0.9rem]">Caption<input className={adminInput} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Entryway lifestyle mockup" /></label>
      </div>
      <button className={button} disabled={!!busy || !file || alt.trim().length < 8} onClick={() => run('photo', async () => {
        const r = await call<{ path: string; upload_url: string }>({ action: 'image-upload-url', design: design.slug, content_type: file!.type });
        await putFile(r.upload_url, file!, file!.type);
        await call({ action: 'image-add', design: design.slug, path: r.path, alt, caption, kind });
        setFile(null); setAlt(''); setCaption('');
        return 'Photo added.';
      })}>{busy === 'photo' ? 'Uploading…' : 'Upload photo'}</button>
      <ul className="grid gap-3 sm:grid-cols-3">
        {design.images.map((img, i) => (
          <li key={img.src} className="rounded-[3px] border border-rule p-2 text-[0.85rem]">
            <img src={img.src} alt={img.alt} className="aspect-square w-full object-cover" />
            <p className="mt-1"><strong>{i === 0 ? 'Main · ' : ''}{img.kind}</strong> · {img.caption}</p><p className="text-soft">{img.alt}</p>
            <div className="mt-1 flex gap-2">
              <button className={ghost} disabled={!!busy || i === 0} onClick={() => move(i, -1)} aria-label="Move earlier">↑</button>
              <button className={ghost} disabled={!!busy || i === design.images.length - 1} onClick={() => move(i, 1)} aria-label="Move later">↓</button>
              <button className={ghost} disabled={!!busy} onClick={() => run('rm', async () => { await call({ action: 'image-remove', design: design.slug, src: img.src }); })}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {!design.images.length && <p className="text-soft">No photos yet: the design can’t go on sale and gets no page until it has one.</p>}
    </div>
  );
}

function Sizes({ data, call, run, busy, design }: P & { design: Design }) {
  const [preview, setPreview] = useState<{ size: Size; file: PrintFile } | null>(null);
  const status = (slug: string) => data.status.find((s) => s.product_slug === slug);
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-[0.9rem] text-soft">Prices include US shipping. Margin = price − Gelato product, ground shipping and surcharge − Stripe and Stripe Tax fees (before ads and returns). Target 30 %; under 15 % is refused. Costs from the frame catalog (refresh before launch). Upload one vector master per size: a <strong>PDF</strong> builds the production file (exact metric trim, or trim + 4 mm bleed; fonts embedded or outlined); an <strong>SVG</strong> is checked and kept as the editable source.</p>
      <div className="overflow-x-auto"><table className={table}>
        <thead><tr className="border-b border-rule"><th className="py-2">Size</th><th>Offered</th><th>Price</th><th>Margin</th><th>Cap</th><th>Etsy</th><th>Gelato</th><th>Master</th><th>Production file</th></tr></thead>
        <tbody>{design.sizes.map((s) => {
          const st = status(s.product_slug);
          const files = data.files.filter((f) => f.product_slug === s.product_slug);
          const masters = data.masters.filter((m) => m.design_slug === design.slug && m.size === s.size);
          return (
            <tr key={s.product_slug} className="border-b border-rule align-top">
              <td className="py-2"><strong>{s.label}</strong><span className="block text-soft">{s.trim_mm.w} × {s.trim_mm.h} mm · {s.sku}</span><span className="block">{s.active ? 'On sale' : 'Not on sale'}</span>{s.frame_line === 'mounted' && <span className="block text-soft">mounted frame line</span>}</td>
              <td><input type="checkbox" aria-label={`Offer ${s.label}`} checked={s.offered} disabled={!!busy || design.legacy_page} onChange={(e) => run('offer', async () => { await call({ action: 'size-save', product_slug: s.product_slug, offered: e.target.checked }); })} /></td>
              <td><PriceInput value={s.price_cents} disabled={!!busy} onSave={(v) => run('price', async () => { const r = await call<{ warnings: string[] }>({ action: 'size-save', product_slug: s.product_slug, price_cents: v }); return r.warnings.join(' ') || 'Price saved.'; })} /></td>
              <td>{pct(s.margin)}<span className="block text-soft">{money(s.margin?.contributionCents)} · landed {money(s.margin?.landedCents)}</span>{s.margin?.status === 'below_target' && <strong className="block">below target</strong>}</td>
              <td><PriceInput value={s.cap_remaining} cents={false} disabled={!!busy} onSave={(v) => run('cap', async () => { await call({ action: 'size-save', product_slug: s.product_slug, stock: v }); })} /></td>
              <td><PriceInput value={s.etsy_price_cents} disabled={!!busy} onSave={(v) => run('etsy', async () => { await call({ action: 'size-save', product_slug: s.product_slug, etsy_price_cents: v }); })} /></td>
              <td>{st ? `${st.gelato_stock_status}${st.gelato_us_supported ? '' : ', no US'}${st.auto_paused ? ' (paused)' : ''}` : 'not checked'}<span className="block text-soft">{when(st?.checked_at ?? null)}</span></td>
              <td className="max-w-56">
                {masters.slice(0, 3).map((m) => <p key={m.storage_object_path} className="text-[0.82rem]"><strong>{m.kind.toUpperCase()} {m.ok ? '✓' : '✗'}</strong> {m.original_name ?? ''}{m.storage_object_path === s.master_path ? ' (used)' : ''}{m.report.errors.length ? <span className="block">{m.report.errors.join(', ')}</span> : null}{m.report.warnings.length ? <span className="block text-soft">{m.report.warnings.slice(0, 2).join(' · ')}</span> : null}</p>)}
                {!design.legacy_page && <MasterUpload size={s} call={call} run={run} busy={busy} />}
              </td>
              <td className="max-w-60">
                {files.map((f) => (
                  <p key={f.storage_object_path} className="text-[0.82rem]">v{f.storage_object_path.match(/-v(\d+)\.pdf$/)?.[1]} · {f.page_mm.w} × {f.page_mm.h} mm · {f.mode ?? 'trim'} · {f.sha256.slice(0, 8)}
                    {' '}{f.approved ? <strong>{f.storage_object_path === s.production_path ? 'approved, in use' : 'approved'}</strong> : 'not approved'}
                    {' '}<button className="underline" onClick={() => setPreview({ size: s, file: f })}>Check{f.approved ? '' : ' & approve'}</button></p>
                ))}
                {!design.legacy_page && s.master_path?.endsWith('.pdf') && <button className={ghost} disabled={!!busy} onClick={() => run(`build-${s.size}`, async () => {
                  const r = await call<{ files: { path?: string; error?: string; code?: string; already_stored?: boolean }[] }>({ action: 'prepare-print-files', product_slug: s.product_slug });
                  const f = r.files[0];
                  return f.error ? `${f.error} ${f.code ?? ''}` : f.already_stored ? 'This master’s production file already exists.' : `Built ${f.path}. Check it, then approve.`;
                })}>Build production file</button>}
                {design.legacy_page && s.production_path && !/^(family-definition|wall-art)\//.test(s.production_path) && !files.length && (
                  <><p className="text-[0.82rem]">Selling with a file made before approvals existed. Adopt it (an exact copy, original kept), then check and approve it; until then Gelato drafts for this size are refused.</p>
                  <button className={ghost} disabled={!!busy} onClick={() => run(`adopt-${s.size}`, async () => {
                    const r = await call<{ path: string; already_stored?: boolean; warnings?: string[] }>({ action: 'adopt-file', product_slug: s.product_slug });
                    return `${r.already_stored ? 'Already adopted' : 'Adopted'} as ${r.path}. Check it, then approve.${r.warnings?.length ? ` ${r.warnings.join(' ')}` : ''}`;
                  })}>Adopt current file</button></>
                )}
                {s.problems.length > 0 && <p className="text-[0.82rem]"><strong>{s.problems.join('; ')}</strong></p>}
              </td>
            </tr>);
        })}</tbody>
      </table></div>
      {preview && <ProductionPreview {...preview} design={design} call={call} run={run} busy={busy} onClose={() => setPreview(null)} />}
    </div>
  );
}

function PriceInput({ value, onSave, disabled, cents = true }: { value: number | null; onSave: (v: number) => void; disabled: boolean; cents?: boolean }) {
  const shown = value == null ? '' : cents ? (value / 100).toFixed(2) : String(value);
  const [v, setV] = useState(shown);
  useEffect(() => setV(shown), [shown]);
  return (
    <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const n = cents ? Math.round(Number(v) * 100) : Math.round(Number(v)); if (Number.isFinite(n)) onSave(n); }}>
      <input className="min-h-9 w-20 rounded-[3px] border border-rule-strong px-1" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} aria-label={cents ? 'Price in dollars' : 'Sales cap'} />
      {v !== shown && <button className="underline" disabled={disabled}>Save</button>}
    </form>
  );
}

function MasterUpload({ size, call, run, busy }: { size: Size; call: Call; run: Run; busy: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="application/pdf,image/svg+xml,.pdf,.svg" className="sr-only" aria-label={`Upload master for ${size.label}`} onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        void run(`master-${size.size}`, async () => {
          const kind = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml' ? 'svg' : 'pdf';
          const sha = await sha256(file);
          const u = await call<{ path: string; upload_url?: string; already_registered?: boolean }>({ action: 'master-upload-url', product_slug: size.product_slug, kind, sha256: sha });
          if (u.upload_url) await putFile(u.upload_url, file, kind === 'svg' ? 'image/svg+xml' : 'application/pdf');
          const r = await call<{ ok: boolean; report: { errors: string[]; warnings: string[] } }>({ action: 'master-register', product_slug: size.product_slug, path: u.path, original_name: file.name }).catch((err) => { throw err; });
          return r.ok ? `Master accepted for ${size.label}.${r.report.warnings.length ? ` Check: ${r.report.warnings.join(' · ')}` : ''}` : `Master refused for ${size.label}: ${r.report.errors.join(', ')}`;
        });
        e.target.value = '';
      }} />
      <button className={`${ghost} mt-1`} disabled={!!busy} onClick={() => ref.current?.click()}>{busy === `master-${size.size}` ? 'Checking…' : 'Upload master'}</button>
    </>
  );
}

/** Renders the production PDF with pdf.js, measures where the ink is, and draws trim, safe area and frame cover. */
function ProductionPreview({ size, file, design, call, run, busy, onClose }: { size: Size; file: PrintFile; design: Design; call: Call; run: Run; busy: string; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [check, setCheck] = useState<{ inkMarginsMm: { l: number; r: number; t: number; b: number }; bleedUniform: boolean; pageMm: { w: number; h: number } } | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [gelatoOk, setGelatoOk] = useState(false);
  useEffect(() => {
    let dead = false;
    (async () => {
      const { url } = await call<{ url: string }>({ action: 'print-file-links', product_slug: size.product_slug, path: file.storage_object_path });
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      const doc = await pdfjs.getDocument({ url }).promise;
      const page = await doc.getPage(1);
      const PX_PER_MM = 2;
      const vp = page.getViewport({ scale: PX_PER_MM * 25.4 / 72 });
      const c = canvas.current!;
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      await page.render({ canvasContext: g, viewport: vp }).promise;
      if (dead) return;
      const { data: px, width: W, height: H } = g.getImageData(0, 0, c.width, c.height);
      const at = (x: number, y: number) => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
      const bg = at(2, 2);
      const differs = (x: number, y: number) => { const p = at(x, y); return Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 36; };
      let minX = W, minY = H, maxX = -1, maxY = -1;
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (differs(x, y)) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      const bleed = 4 * PX_PER_MM;
      let bleedUniform = true;
      for (let i = 0; i < Math.max(W, H) && bleedUniform; i += 3) {
        for (const [x, y] of [[i, 1], [i, H - 2], [1, i], [W - 2, i]]) if (x < W && y < H && differs(x, y)) { bleedUniform = false; break; }
      }
      const mm = (n: number) => Math.round((n / PX_PER_MM - 4) * 10) / 10;
      const ink = maxX < 0 ? { l: 999, r: 999, t: 999, b: 999 } : { l: mm(minX), r: mm(W - 1 - maxX), t: mm(minY), b: mm(H - 1 - maxY) };
      // Overlays: trim (red), frame cover ~5 mm (shaded), 4 mm safe area (blue dashed).
      g.fillStyle = 'rgba(48,42,37,0.18)';
      const cover = (4 + 5) * PX_PER_MM;
      g.fillRect(0, 0, W, cover); g.fillRect(0, H - cover, W, cover); g.fillRect(0, cover, cover, H - 2 * cover); g.fillRect(W - cover, cover, cover, H - 2 * cover);
      g.strokeStyle = '#c0392b'; g.lineWidth = 2; g.strokeRect(bleed, bleed, W - 2 * bleed, H - 2 * bleed);
      g.setLineDash([8, 6]); g.strokeStyle = '#2563eb'; const safe = (4 + 4) * PX_PER_MM; g.strokeRect(safe, safe, W - 2 * safe, H - 2 * safe);
      setCheck({ inkMarginsMm: ink, bleedUniform, pageMm: { w: Math.round(W / PX_PER_MM), h: Math.round(H / PX_PER_MM) } });
    })().catch((e) => setError((e as Error).message));
    return () => { dead = true; };
  }, [file.storage_object_path]);
  const min = check ? Math.min(...Object.values(check.inkMarginsMm)) : 0;
  return (
    <div className="rounded-[3px] border border-rule-strong bg-paper p-4">
      <div className="flex items-center justify-between"><h3 className="text-[1.15rem] font-semibold">{size.label} production file v{file.storage_object_path.match(/-v(\d+)\.pdf$/)?.[1]}</h3><button className={ghost} onClick={onClose}>Close</button></div>
      <p className="text-[0.88rem] text-soft">Red: trim ({size.trim_mm.w} × {size.trim_mm.h} mm). Shaded: about 5 mm hidden by the frame. Blue dashed: 4 mm safe area. Outside the red line is the 4 mm bleed that is cut off.</p>
      {error && <p role="alert">Preview failed: {error}</p>}
      <canvas ref={canvas} className="mt-3 max-h-[70vh] max-w-full border border-rule" style={{ height: 'auto' }} />
      {check && (
        <div className="mt-3 space-y-2 text-[0.92rem]">
          <p>Page {check.pageMm.w} × {check.pageMm.h} mm (expected {size.trim_mm.w + 8} × {size.trim_mm.h + 8}). Ink from the trim: left {check.inkMarginsMm.l} mm, right {check.inkMarginsMm.r} mm, top {check.inkMarginsMm.t} mm, bottom {check.inkMarginsMm.b} mm.
            {min < 4 ? <strong> Artwork reaches into the 4 mm safe area{min < 0 ? ' and the bleed (fine only for a full-bleed background)' : ''}.</strong> : ' All artwork is inside the safe area.'}
            {check.bleedUniform ? ' Bleed is plain background.' : design.background === 'full-bleed' ? ' Bleed carries the background, as it should.' : <strong> Bleed isn’t plain: check the master.</strong>}</p>
          <div className="flex flex-wrap gap-2">
            <button className={ghost} disabled={!!busy} onClick={() => run('gelato-preview', async () => { const r = await call<{ gelato_order_id?: string; skipped?: string }>({ action: 'preview-drafts', product_slug: size.product_slug, path: file.storage_object_path }); return r.skipped ? 'A Gelato preview draft already exists for this file.' : `Gelato preview draft ${r.gelato_order_id} created (DO NOT SHIP). Open it in Gelato → Orders → Drafts, check the file preview, then delete it.`; })}>Gelato preview draft</button>
          </div>
          {!file.approved && (
            <>
              <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={gelatoOk} onChange={(e) => setGelatoOk(e.target.checked)} /> I checked this preview{' '}and Gelato’s draft preview: nothing is clipped, the size and lettering are right.</label>
              {min < 4 && <label className="block">Why is artwork inside the safe area intended? (required)<input className={adminInput} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
              <button className={button} disabled={!!busy || !gelatoOk || (min < 4 && note.trim().length < 10)} onClick={() => run('approve', async () => {
                await call({ action: 'approve-file', path: file.storage_object_path, preview_check: { ...check, gelatoPreviewOk: gelatoOk }, note });
                onClose();
                return `Approved: ${size.label} now prints this file.`;
              })}>Approve for printing</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The listing exactly as the generated page lays it out (same classes, same listingModel), with every offered size. */
function ListingPreview({ design }: { design: Design }) {
  const l = useMemo(() => listingModel({ ...design, sizes: design.sizes.filter((s) => s.offered).map((s) => ({ size: s.size, product_slug: s.product_slug, price_cents: s.price_cents ?? 0, available: true })) }), [design]);
  const [photo, setPhoto] = useState(0);
  const [sizeIdx, setSizeIdx] = useState(0);
  return (
    <div className="bg-paper text-warm-ink" style={{ border: '1px dashed #aaa39a' }}>
      <p className="p-2 text-[0.85rem] text-soft">Preview, not public. The live page is built at {design.page_path} once sales are on and the site rebuilds.</p>
      <section className="fd-listing">
        <div className="fd-gallery">
          <div className="fd-photo-wrap">{l.photos[photo] ? <img id="product-main-photo" src={l.photos[photo].src} alt={l.photos[photo].alt} /> : <div style={{ aspectRatio: '1', display: 'grid', placeItems: 'center' }}>No photos yet</div>}</div>
          <div className="fd-photo-nav">{l.photos.map((p, i) => <button key={p.src} type="button" aria-pressed={i === photo} onClick={() => setPhoto(i)} aria-label={`Photo ${i + 1}`}><img src={p.src} alt="" /></button>)}</div>
        </div>
        <div className="fd-buy-panel">
          {l.collection && <p className="fd-frame" style={{ margin: '0 0 6px' }}>{l.collection}</p>}
          <h1>{l.title}</h1>
          <p className="fd-price">{l.sizes[sizeIdx] ? money(l.sizes[sizeIdx].priceCents) : ''}</p>
          <label className="fd-label" htmlFor="pv-size">Size</label>
          <select id="pv-size" className="fd-select" value={sizeIdx} onChange={(e) => setSizeIdx(Number(e.target.value))}>{l.sizes.map((s, i) => <option key={s.slug} value={i}>{s.label} · {money(s.priceCents)}</option>)}</select>
          <p className="fd-frame">Natural wood frame included.</p>
          <span className="fd-order">Order now</span>
          <p className="fd-policy">Made to order. Final sale except for damaged or defective items.</p>
          <details className="fd-details" open><summary>Item details</summary><p>{l.description || <em>No description yet</em>}</p>{l.details.map((d) => <p key={d}>{d}</p>)}</details>
        </div>
      </section>
      <div className="p-4 text-[0.9rem]"><p><strong>Search result:</strong> {l.seoTitle} — {l.seoDescription || <em>no SEO description</em>}</p>{l.story && <p className="mt-2"><strong>Story:</strong> {l.story}</p>}</div>
    </div>
  );
}

function Sales({ data, call, run, busy, design }: P & { design: Design }) {
  const [sure, setSure] = useState(false);
  const onSale = design.sizes.filter((s) => s.active);
  return (
    <div className="max-w-3xl space-y-3">
      <p>{onSale.length ? `On sale: ${onSale.map((s) => s.label).join(', ')}.` : 'Not on sale.'} Status <strong>{design.status}</strong>.</p>
      {design.launch_problems.length > 0 ? (
        <div><p className="font-semibold">Before sales can start:</p><ul className="list-disc pl-6">{design.launch_problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
      ) : <p>Every launch check passes. Switching on also re-checks Gelato stock, prices against the margin floor and the mapping of every offered size.</p>}
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I’ve checked the listing preview, the photos and every approved file. Sales caps are set.</label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={!!busy || !sure || design.launch_problems.length > 0} onClick={() => run('sales-on', async () => {
          const r = await call<{ activated: number; site_rebuild: string; warnings: string[] }>({ action: 'set-sales', design: design.slug, on: true, confirm: true });
          return `${r.activated} size(s) on sale. Website: ${r.site_rebuild === 'started' ? 'rebuild started, the page appears in a few minutes' : 'the scheduled sync picks this up and rebuilds within about 15 minutes'}. ${r.warnings.join(' ')}`;
        })}>Switch sales on</button>
        <button className={ghost} disabled={!!busy || !onSale.length} onClick={() => run('sales-off', async () => { const r = await call<{ deactivated: number }>({ action: 'set-sales', design: design.slug, on: false }); return `${r.deactivated} size(s) taken off sale at once (checkout refuses them). The page shows sold out now and is rebuilt shortly.`; })}>Switch sales off</button>
        {data.publish_configured && <button className={ghost} disabled={!!busy} onClick={() => run('publish', async () => { await call({ action: 'publish-site' }); return 'Website rebuild started.'; })}>Rebuild website</button>}
      </div>
    </div>
  );
}

function Availability({ data, call, run, busy }: P) {
  return (
    <section aria-labelledby="frames-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="frames-h" className="text-[1.3rem] font-semibold">Frame sizes and Gelato</h2>
        <div className="flex gap-2">
          <button className={ghost} disabled={!!busy} onClick={() => run('refresh', async () => { const r = await call<{ frames: unknown[] }>({ action: 'refresh-availability' }); return `Checked ${r.frames.length} Gelato products with Gelato.`; })}>{busy === 'refresh' ? 'Checking…' : 'Check Gelato now'}</button>
        </div>
      </div>
      <p className="mt-1 text-[0.9rem] text-soft">One check per frame size, applied to every design using it; every 3 hours automatically. A size Gelato can’t fulfill in the US is paused on the website and resumed when it’s back (only if it was on sale).</p>
      <div className="mt-3 overflow-x-auto"><table className={table}>
        <thead><tr className="border-b border-rule"><th className="py-2">Size</th><th>Gelato product UID</th><th>Product</th><th>Ground shipping</th><th>Default price</th><th>Margin at default</th></tr></thead>
        <tbody>{data.frames.map((f) => <tr key={f.size} className="border-b border-rule"><td className="py-2">{f.label}</td><td className="break-all text-[0.78rem]">{f.uid}</td><td>{money(f.productCents)}</td><td>{money(f.shippingCents)}</td><td>{money(f.defaultPriceCents)}</td><td>{pct(f.margin_at_default)}</td></tr>)}</tbody>
      </table></div>
    </section>
  );
}

function Orders({ data, call, run, busy }: P) {
  const [checked, setChecked] = useState(false);
  return (
    <section aria-labelledby="orders-h">
      <h2 id="orders-h" className="text-[1.3rem] font-semibold">Website orders</h2>
      <p className="mt-1 text-[0.9rem] text-soft">One Gelato draft per paid order, ever. Each item prints its own design’s approved file. Refunded or canceled orders can’t be drafted; if you refund an order that has a draft, delete the draft in Gelato.</p>
      <label className="mt-3 flex items-start gap-2 text-[0.95rem]"><input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I’ll check each draft’s file preview and price in Gelato before converting it.</label>
      <div className="mt-3 overflow-x-auto"><table className={table}>
        <thead><tr className="border-b border-rule"><th className="py-2">Order</th><th>Placed</th><th>Items</th><th>Ship to</th><th>Payment</th><th>Fulfillment</th><th>Gelato</th><th></th></tr></thead>
        <tbody>{data.orders.map((o) => { const g = o.shop_gelato_orders; return (
          <tr key={o.id} className="border-b border-rule align-top">
            <td className="py-2">{o.order_number ? `#${o.order_number}` : o.id.slice(0, 8)}</td><td>{when(o.created_at)}</td>
            <td>{o.shop_order_items.map((i) => `${designOf(i.product_slug, data.designs)} ${sizeOf(i.product_slug)} × ${i.quantity}`).join(', ')}</td>
            <td>{o.shipping_name}{o.shipping_address ? `, ${o.shipping_address.city ?? ''} ${o.shipping_address.state ?? ''}` : ''}</td>
            <td>{o.payment_status}{o.refunded_cents ? ` (${money(o.refunded_cents)} refunded)` : ''}</td><td>{o.fulfillment_status}</td>
            <td>{g ? `${g.status}${g.gelato_order_id ? ` · ${g.gelato_order_id}` : ''}${g.error_code ? ` (${g.error_code})` : ''}` : '—'}{g && o.payment_status !== 'paid' ? <strong className="block">Not paid any more: delete this draft in Gelato.</strong> : null}</td>
            <td>{!g && o.payment_status === 'paid' && o.fulfillment_status === 'unfulfilled' && (
              <button className={button} disabled={!!busy || !checked} onClick={() => run(`order-${o.id}`, async () => { const r = await call<{ gelato_order_id: string; availability_warning: string | null }>({ action: 'order-draft', order_id: o.id }); return `Draft ${r.gelato_order_id} created in Gelato.${r.availability_warning ? ` ${r.availability_warning}` : ''}`; })}>{busy === `order-${o.id}` ? 'Creating…' : 'Create Gelato draft'}</button>
            )}</td>
          </tr>); })}</tbody>
      </table></div>
      {!data.orders.length && <p className="mt-2 text-soft">No paid orders yet.</p>}
    </section>
  );
}

function Etsy({ data, call, run, busy }: P) {
  const [listingId, setListingId] = useState('');
  const [design, setDesign] = useState('family-definition');
  const [checked, setChecked] = useState(false);
  return (
    <section aria-labelledby="etsy-h">
      <h2 id="etsy-h" className="text-[1.3rem] font-semibold">Etsy orders</h2>
      <p className="mt-1 text-[0.9rem] text-soft">Read-only: nothing changes on Etsy. Register each framed listing to its ONE design; orders from it can only become that design’s sizes (a SKU of another design is held for review). Approving re-reads the order on Etsy first and refuses a canceled, refunded or shipped one.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-[0.9rem]">Design<select className="ml-2 min-h-11 rounded-[3px] border border-rule-strong px-2" value={design} onChange={(e) => setDesign(e.target.value)}>{data.designs.map((d) => <option key={d.slug} value={d.slug}>{d.title}</option>)}</select></label>
        <label className="text-[0.9rem]">Framed listing ID<input className="ml-2 min-h-11 rounded-[3px] border border-rule-strong px-2" inputMode="numeric" value={listingId} onChange={(e) => setListingId(e.target.value.trim())} /></label>
        <button className={ghost} disabled={!!busy || !/^\d+$/.test(listingId)} onClick={() => run('register', async () => { const r = await call<{ check: { warnings: string[] } }>({ action: 'etsy-listing-register', listing_id: listingId, design }); return `Registered.${r.check.warnings.length ? ` Warnings: ${r.check.warnings.join('; ')}` : ''}`; })}>Register and check</button>
        <button className={button} disabled={!!busy} onClick={() => run('import', async () => { const r = await call<{ queued: number; ready: number; held: number; already_imported: number; canceled_on_etsy: number }>({ action: 'etsy-import' }); return `Imported: ${r.queued} new (${r.ready} ready, ${r.held} held), ${r.already_imported} already queued, ${r.canceled_on_etsy} set aside as canceled on Etsy.`; })}>{busy === 'import' ? 'Reading Etsy…' : 'Import paid Etsy orders'}</button>
      </div>
      <ul className="mt-3 text-[0.9rem]">{data.etsy_listings.map((l) => <li key={l.listing_id}>Listing {l.listing_id} → {designOf(`${l.product_slug}-x`, data.designs) || l.product_slug}: {l.last_check?.listing.title ?? '—'} ({l.last_check?.listing.state ?? '?'}), checked {when(l.last_checked_at)}{l.last_check?.warnings.length ? ` · ${l.last_check.warnings.join('; ')}` : ''}</li>)}</ul>
      <label className="mt-3 flex items-start gap-2 text-[0.95rem]"><input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I’ll check each draft in Gelato before converting it.</label>
      <div className="mt-3 overflow-x-auto"><table className={table}>
        <thead><tr className="border-b border-rule"><th className="py-2">Etsy order</th><th>Design</th><th>Size</th><th>Qty</th><th>Ship to</th><th>Status</th><th>Problems</th><th></th></tr></thead>
        <tbody>{data.etsy_orders.map((o) => (
          <tr key={o.transaction_id} className="border-b border-rule align-top">
            <td className="py-2">{o.receipt_id}<span className="block text-soft">tx {o.transaction_id}</span></td><td>{designOf(o.product_slug, data.designs)}</td><td>{sizeOf(o.product_slug)}</td><td>{o.quantity}</td>
            <td>{o.recipient ? `${o.recipient.firstName ?? ''} ${o.recipient.lastName ?? ''}, ${o.recipient.city ?? ''} ${o.recipient.state ?? ''}` : '—'}</td>
            <td>{o.status}{o.gelato_order_id ? ` · ${o.gelato_order_id}` : ''}{o.error_code ? ` (${o.error_code})` : ''}</td>
            <td>{o.problems.join('; ') || '—'}</td>
            <td className="space-x-2 whitespace-nowrap">{o.status === 'ready' && <button className={button} disabled={!!busy || !checked} onClick={() => run(`etsy-${o.transaction_id}`, async () => { const r = await call<{ gelato_order_id: string }>({ action: 'etsy-approve', transaction_id: o.transaction_id }); return `Draft ${r.gelato_order_id} created in Gelato.`; })}>Approve: create draft</button>}
              {['ready', 'needs_review', 'failed'].includes(o.status) && <button className={ghost} disabled={!!busy} onClick={() => run(`cancel-${o.transaction_id}`, async () => { await call({ action: 'etsy-cancel', transaction_id: o.transaction_id }); return 'Set aside.'; })}>Set aside</button>}</td>
          </tr>))}</tbody>
      </table></div>
    </section>
  );
}

function Drafts({ data }: P) {
  return (
    <section aria-labelledby="drafts-h">
      <h2 id="drafts-h" className="text-[1.3rem] font-semibold">Preview and Etsy drafts</h2>
      <p className="mt-1 text-[0.9rem] text-soft">Preview drafts go to “OMC Print Preview / DO NOT SHIP”. Never convert them; delete them in Gelato when you no longer need them.</p>
      <ul className="mt-2 text-[0.92rem]">{data.drafts.map((d) => <li key={d.id}>{d.reference} · {designOf(d.product_slug, data.designs)} {sizeOf(d.product_slug)} × {d.quantity} · {d.status}{d.gelato_order_id ? ` · ${d.gelato_order_id}` : ''}{d.error_code ? ` (${d.error_code})` : ''} · {when(d.created_at)}</li>)}</ul>
    </section>
  );
}
