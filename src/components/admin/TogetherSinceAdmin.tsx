import { useEffect, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import { layout, sceneSvg } from '../../lib/together-since';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase-config';
import { COLORWAYS, normalizePersonalization, type Personalization } from '../../../supabase/functions/_shared/together-since/design';
import { ETSY_LISTING_ID, type MatrixEntry } from '../../../supabase/functions/_shared/together-since/etsy';

/**
 * /admin/together-since: Etsy listing check and order review (proof, corrections, one unpaid Gelato draft per
 * transaction), and paid website orders (one unpaid Gelato draft per order). Gelato drafts are never paid or
 * submitted from here; the owner confirms them in Gelato.
 */
interface EtsyOrder {
  transaction_id: string; receipt_id: string; quantity: number; revision: string; payment_status: string; status: string;
  variant: MatrixEntry | null; personalization: Personalization | null; raw_text: string;
  parsed: { first: string; second: string; date: string; heading: string; problems: string[] } | null;
  recipient: Record<string, string>; problems: string[]; gelato_order_id?: string; error_code?: string;
}
interface Queue {
  orders: EtsyOrder[];
  listing?: { last_check?: { ok: boolean; problems: string[]; warnings?: string[]; matrix: MatrixEntry[]; listing: { state: string; title: string } } };
}
interface Overview {
  variants: { variant_key: string; price_cents: number; enabled: boolean; gelato_stock_status: string | null; availability_checked_at: string | null }[];
  orders: { order_id: string; personalization: Personalization; shop_orders: { order_number: string; fulfillment_status: string; paid_at: string } }[];
  claims: { order_id: string; status: string; gelato_order_id: string | null; error_code: string | null }[];
}
type Call = <T>(action: string, fields?: Record<string, unknown>) => Promise<T>;
const button = 'rounded border border-rule px-3 py-2 font-semibold disabled:opacity-50';
const PROBLEMS: Record<string, string> = {
  date_missing: 'No date found', date_day_first: 'Date looks day-first (DD/MM)', date_two_digit_year: 'Two-digit year',
  date_invalid: 'Not a real date', multiple_dates: 'More than one date', names_not_two: 'Could not find exactly two names',
  more_than_two_names: 'More than two names', ambiguous_heading: 'Unclear heading', personalization_missing: 'No personalization',
  personalization_ambiguous: 'More than one personalization answer', variation_missing_or_ambiguous: 'Size & Color missing',
  unmapped_variation: 'Size & Color not in the verified mapping', etsy_product_mismatch: 'Etsy product id differs from the mapping',
  sku_mismatch: 'SKU differs from the mapping', first_too_long: 'First name too long', second_too_long: 'Second name too long',
  first_invalid_characters: 'First name has unsupported characters', second_invalid_characters: 'Second name has unsupported characters',
  heading_too_long: 'Heading too long', heading_invalid_characters: 'Heading has unsupported characters',
  invalid_quantity: 'Unusual quantity', incomplete_shipping_address: 'Incomplete US address',
};

function Preview({ p }: { p: unknown }) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setSvg(''); setError('');
    const parsed = normalizePersonalization(p);
    if (!parsed.ok) { setError(parsed.errors.map((e) => `${e.field} ${e.code}`).join(', ')); return; }
    void layout(parsed.value).then((r) => {
      if (!current) return;
      if (r.ok) setSvg(sceneSvg(r.scene)); else setError(r.issues.map((i) => `${i.field} ${i.code}`).join(', '));
    }).catch(() => { if (current) setError('Preview unavailable.'); });
    return () => { current = false; };
  }, [JSON.stringify(p)]);
  return <div>
    {svg && <div className="border border-rule [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />}
    {error && <p role="status">Can’t print yet: {error}</p>}
  </div>;
}

function Order({ order, run }: { order: EtsyOrder; run: Call }) {
  const start = order.personalization ?? order.parsed;
  const [first, setFirst] = useState(start?.first ?? '');
  const [second, setSecond] = useState(start?.second ?? '');
  const [date, setDate] = useState(start?.date ?? '');
  const [heading, setHeading] = useState(start?.heading ?? 'Together Since');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const saved = order.personalization;
  const candidate = { size: order.variant?.size, color: order.variant?.color, first, second, date, heading };
  const dirty = !saved || first !== saved.first || second !== saved.second || date !== saved.date || heading !== saved.heading;
  const act = async (action: string) => {
    setMessage(''); setBusy(true);
    try {
      const result = await run<{ proof_url?: string }>(action, { transaction_id: order.transaction_id, revision: order.revision, personalization: candidate });
      if (result.proof_url) setProof(result.proof_url);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  const r = order.recipient;
  return <article className="space-y-3 rounded border border-rule p-4">
    <h2 className="text-lg font-semibold">Etsy order {order.receipt_id} · Transaction {order.transaction_id}</h2>
    <p>{order.payment_status} · {order.status} · Qty {order.quantity} · {order.variant ? `${order.variant.label} (${order.variant.sku || 'no SKU'})` : 'Unknown size or colorway'}</p>
    <p>{[r.firstName, r.lastName, r.addressLine1, r.addressLine2, r.city, r.state, r.postCode, r.country].filter(Boolean).join(' · ')}</p>
    <blockquote className="whitespace-pre-wrap border-l-4 border-rule pl-3 text-sm">{order.raw_text || '(no personalization text)'}</blockquote>
    {!!order.problems.length && <ul className="list-disc pl-5">{order.problems.map((p) => <li key={p}>{PROBLEMS[p] ?? p}</li>)}</ul>}
    <div className="grid gap-4 sm:grid-cols-[1fr_320px]">
      <fieldset disabled={order.status !== 'review' || busy} className="space-y-2">
        <label className="block">First name<input className={adminInput} value={first} onChange={(e) => setFirst(e.target.value)} /></label>
        <label className="block">Second name<input className={adminInput} value={second} onChange={(e) => setSecond(e.target.value)} /></label>
        <label className="block">Date (YYYY-MM-DD)<input className={adminInput} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block">Heading<input className={adminInput} value={heading} onChange={(e) => setHeading(e.target.value)} /></label>
      </fieldset>
      <Preview p={candidate} />
    </div>
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={busy || !order.variant || order.status !== 'review' || !dirty} onClick={() => void act('etsy-update')}>Save corrections</button>
      <button className={button} disabled={busy || !order.variant} onClick={() => void act('etsy-proof')}>Generate production proof</button>
      {proof && <a className={button} href={proof} target="_blank" rel="noreferrer">Download proof PDF</a>}
      <button className={button} disabled={busy || dirty || order.status !== 'review' || order.payment_status !== 'paid' || !!order.problems.length} onClick={() => {
        if (window.confirm('Create one unpaid Gelato draft for this Etsy transaction?')) void act('etsy-approve');
      }}>Approve unpaid draft</button>
    </div>
    {order.gelato_order_id && <p>Gelato draft {order.gelato_order_id}</p>}
    {order.error_code && <p>Gelato error {order.error_code}</p>}
    {['submitting', 'uncertain', 'failed'].includes(order.status) && <p>Check Gelato for reference omc-etsy-together-since-{order.transaction_id}. This transaction is locked against a second draft.</p>}
    {message && <p role="alert">{message}</p>}
  </article>;
}

/** The generator's PNG downloads, kept for the owner (removed from the public listing 2026-12-06). */
async function downloadPng(svg: string, framed: boolean, name: string) {
  const url = URL.createObjectURL(new Blob([svg.replace('<svg ', '<svg width="3200" height="2400" ')], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((ok, fail) => { image.onload = () => ok(); image.onerror = () => fail(new Error('render')); image.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = framed ? 3000 : 3200; canvas.height = 2400;
    const ctx = canvas.getContext('2d')!;
    if (framed) {
      ctx.fillStyle = '#e9e2d8'; ctx.fillRect(0, 0, 3000, 2400);
      ctx.save(); ctx.shadowColor = '#0003'; ctx.shadowBlur = 48; ctx.shadowOffsetY = 28; ctx.fillStyle = '#b28c62'; ctx.fillRect(260, 260, 2480, 1880); ctx.restore();
      const grain = ctx.createLinearGradient(260, 260, 2740, 2140); grain.addColorStop(0, '#d3b38c'); grain.addColorStop(0.5, '#ad855d'); grain.addColorStop(1, '#c6a47d');
      ctx.fillStyle = grain; ctx.fillRect(260, 260, 2480, 1880);
      ctx.fillStyle = '#806446'; ctx.fillRect(294, 294, 2412, 1812);
      ctx.drawImage(image, 300, 300, 2400, 1800);
    } else ctx.drawImage(image, 0, 0, 3200, 2400);
    const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('png'))), 'image/png'));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = name;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } finally { URL.revokeObjectURL(url); }
}

function ArtworkExport() {
  const [p, setP] = useState<Personalization>({ size: '16x12', color: 'ivory', first: 'James', second: 'Elizabeth', date: '2014-06-14', heading: 'Together Since' });
  const [svg, setSvg] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    let current = true;
    const parsed = normalizePersonalization(p);
    if (!parsed.ok) { setSvg(''); setNote(parsed.errors.map((e) => `${e.field} ${e.code}`).join(', ')); return; }
    void layout(parsed.value).then((r) => { if (!current) return; setSvg(r.ok ? sceneSvg(r.scene) : ''); setNote(r.ok ? '' : r.issues.map((i) => `${i.field} ${i.code}`).join(', ')); })
      .catch(() => { if (current) setNote('Fonts unavailable.'); });
    return () => { current = false; };
  }, [JSON.stringify(p)]);
  const set = (k: keyof Personalization) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  const save = (framed: boolean) => void downloadPng(svg, framed, `together-since-${p.color}${framed ? '-mockup' : '-artwork'}.png`).catch(() => setNote('Export failed.'));
  return <section className="space-y-2">
    <h2 className="text-lg font-semibold">Artwork export (PNG)</h2>
    <div className="grid gap-4 sm:grid-cols-[1fr_320px]">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">First name<input className={adminInput} value={p.first} onChange={set('first')} /></label>
        <label className="block">Second name<input className={adminInput} value={p.second} onChange={set('second')} /></label>
        <label className="block">Date (YYYY-MM-DD)<input className={adminInput} value={p.date} onChange={set('date')} /></label>
        <label className="block">Heading<input className={adminInput} value={p.heading} onChange={set('heading')} /></label>
        <label className="block">Colorway<select className={adminInput} value={p.color} onChange={set('color')}>{Object.entries(COLORWAYS).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select></label>
      </div>
      <div>{svg && <div className="border border-rule [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />}{note && <p role="status">{note}</p>}</div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={!svg} onClick={() => save(false)}>Download artwork PNG (3200 × 2400)</button>
      <button className={button} disabled={!svg} onClick={() => save(true)}>Download framed mockup PNG</button>
    </div>
  </section>;
}

function Tools({ ctx }: { ctx: AdminContext }) {
  const [queue, setQueue] = useState<Queue>({ orders: [] });
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const token = ctx.session.access_token;
  const call: Call = async <T,>(action: string, fields = {}) => {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/shop-together-since-admin`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...fields }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error([data.error, data.detail, data.code, data.details?.map?.((f: { field: string; code: string }) => `${f.field} ${f.code}`).join(', ')].filter(Boolean).join(' · '));
    return data as T;
  };
  const load = async () => {
    const [q, o] = await Promise.all([call<Queue>('etsy-orders'), call<Overview>('overview')]);
    setQueue(q); setOverview(o);
  };
  useEffect(() => { void load().catch((e) => setMessage(e.message)); }, [token]);
  const run: Call = async <T,>(action: string, fields = {}) => {
    try { return await call<T>(action, fields); }
    finally { if (action !== 'etsy-proof') await load().catch((e) => setMessage(e.message)); }
  };
  const act = async (action: string, fields = {}) => {
    setBusy(true); setMessage('');
    try {
      const result = await run<{ imported?: number; gelato_order_id?: string }>(action, fields);
      if (result.imported != null) setMessage(`Imported ${result.imported} new transactions.`);
      if (result.gelato_order_id) setMessage(`Unpaid Gelato draft ${result.gelato_order_id} created.`);
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  };
  const check = queue.listing?.last_check;
  const claim = (id: string) => overview?.claims.find((c) => c.order_id === id);
  return <div className="space-y-6">
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Sizes</h2>
      {overview?.variants.map((v) => <p key={v.variant_key}>{v.variant_key} · ${(v.price_cents / 100).toFixed(2)} · {v.enabled ? 'on sale' : 'off'} · Gelato {v.gelato_stock_status ?? 'unchecked'}{v.availability_checked_at ? ` (${new Date(v.availability_checked_at).toLocaleString()})` : ''}</p>)}
    </section>
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Website orders</h2>
      {!overview?.orders.length && <p>No paid website orders yet.</p>}
      {overview?.orders.map((o) => {
        const c = claim(o.order_id);
        const p = o.personalization;
        return <article key={o.order_id} className="space-y-2 rounded border border-rule p-4">
          <p className="font-semibold">Order {o.shop_orders.order_number} · {o.shop_orders.fulfillment_status} · {p.size} · {COLORWAYS[p.color]?.label}</p>
          <p>{p.first} &amp; {p.second} · {p.date} · {p.heading}</p>
          <div className="max-w-sm"><Preview p={p} /></div>
          {c ? <p>Gelato {c.status}{c.gelato_order_id ? ` · ${c.gelato_order_id}` : ''}{c.error_code ? ` · ${c.error_code}` : ''}</p>
            : <button className={button} disabled={busy} onClick={() => { if (window.confirm('Create one unpaid Gelato draft for this order?')) void act('order-draft', { order_id: o.order_id }); }}>Create unpaid Gelato draft</button>}
        </article>;
      })}
    </section>
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Etsy listing {ETSY_LISTING_ID}</h2>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={() => void act('etsy-listing-register')}>Verify and register Etsy listing</button>
        <button className={button} disabled={busy || !check?.ok} onClick={() => void act('etsy-import')}>Import Etsy orders</button>
      </div>
      {check && <div className="rounded border border-rule p-4">
        <p>{check.listing.title} · {check.listing.state} · {check.matrix.length} mapped combinations</p>
        <p>{check.ok ? 'Listing mapping verified' : 'Listing corrections required'}</p>
        {check.problems.map((p, i) => <p key={i}>{p}</p>)}
        {check.warnings?.map((w) => <p key={w}>{w}</p>)}
      </div>}
      {message && <p role="status">{message}</p>}
      {queue.orders.map((order) => <Order key={`${order.transaction_id}-${order.revision}-${order.status}`} order={order} run={run} />)}
    </section>
    <ArtworkExport />
  </div>;
}

export default function TogetherSinceAdmin() {
  return <AdminGate>{(ctx) => <Tools ctx={ctx} />}</AdminGate>;
}
