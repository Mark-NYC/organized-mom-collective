import { useEffect, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import {
  DEFAULT_VALUES, HANGER_COLORS, LIMITS, PAIRINGS, SIZES, type HangerColor, type PairingId, type SizeKey,
} from '../../../supabase/functions/_shared/family-values/design';
import { posterAdmin } from '../../lib/poster-shop';

/** Owner tools for the Family Values Poster: availability, proofs, samples and order drafts. */
export default function PosterAdmin() {
  return <AdminGate>{(ctx) => <Tools ctx={ctx} />}</AdminGate>;
}

interface Overview {
  variants: { variant_key: string; price_cents: number; enabled: boolean; gelato_stock_status: string | null; gelato_us_supported: boolean | null; availability_checked_at: string | null; availability_error: string | null; shop_products: { active: boolean; stock: number } }[];
  samples: { id: string; status: string; gelato_order_id: string | null; error_code: string | null; created_at: string; shop_product_variants: { variant_key: string } | null }[];
  orders: { order_id: string; product_name: string; artwork_id: string | null; shop_orders: { order_number: number | null; fulfillment_status: string; paid_at: string | null } }[];
  claims: { order_id: string; status: string; gelato_order_id: string | null; error_code: string | null }[];
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : 'never');
const available = (v: Overview['variants'][number]) =>
  v.gelato_stock_status === 'in-stock' && v.gelato_us_supported && v.availability_checked_at && Date.now() - Date.parse(v.availability_checked_at) < 6 * 3600 * 1000;
const label = 'block text-[0.85rem] font-semibold';
const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-[0.95rem] font-semibold text-paper disabled:opacity-50';
const ghost = 'min-h-11 rounded-[3px] border border-rule-strong px-4 text-[0.95rem] font-semibold disabled:opacity-50';

function Tools({ ctx }: { ctx: AdminContext }) {
  const token = () => ctx.session.access_token;
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [family, setFamily] = useState('Anderson');
  const [values, setValues] = useState(DEFAULT_VALUES.map((v) => v[0]));
  const [meanings, setMeanings] = useState(DEFAULT_VALUES.map((v) => v[1]));
  const [established, setEstablished] = useState('');
  const [pairing, setPairing] = useState<PairingId>('heirloom');
  const [size, setSize] = useState<SizeKey>('12x16');
  const [hanger, setHanger] = useState<HangerColor>('natural-wood');
  const [to, setTo] = useState({ firstName: '', lastName: '', addressLine1: '', addressLine2: '', city: '', state: '', postCode: '', email: '', phone: '' });
  const [specsChecked, setSpecsChecked] = useState(false);

  const personalization = () => ({ family, values, descriptions: meanings, established, pairing, size, hanger });
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setMessage('');
    try { await fn(); } catch (e) {
      const err = e as Error & { data?: { code?: string; details?: string[]; stock_status?: string } };
      setMessage(`Didn’t work: ${err.message}${err.data?.code ? ` (${err.data.code})` : ''}${err.data?.stock_status ? ` — Gelato US stock: ${err.data.stock_status}` : ''}${err.data?.details ? ` — ${err.data.details.join('; ')}` : ''}`);
    } finally { setBusy(''); }
  };
  const load = () => run('load', async () => setData(await posterAdmin<Overview>(token(), { action: 'overview' })));
  useEffect(() => { void load(); }, []);

  const current = data?.variants.find((v) => v.variant_key === `${size}-${hanger}`);

  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-serif text-[2rem]">Family Values Poster</h1>
        <p className="mt-2 max-w-3xl text-soft">Public ordering stays off until you approve the printed samples. Everything here sends Gelato <strong>draft</strong> orders only: nothing is printed or charged until you open the draft in the Gelato dashboard and convert it to an order.</p>
        {message && <p role="alert" className="mt-4 rounded-[3px] border border-rule-strong bg-paper p-3">{message}</p>}
      </section>

      <section aria-labelledby="avail-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="avail-h" className="text-[1.3rem] font-semibold">Gelato availability (US)</h2>
          <button className={ghost} disabled={!!busy} onClick={() => run('refresh', async () => { await posterAdmin(token(), { action: 'refresh-availability' }); setData(await posterAdmin<Overview>(token(), { action: 'overview' })); })}>{busy === 'refresh' ? 'Checking…' : 'Check Gelato now'}</button>
        </div>
        <p className="mt-1 text-[0.9rem] text-soft">Checked automatically every 3 hours. Available = Gelato’s US stock region says in stock and the product ships to the US, checked within 6 hours. A shipping quote alone never counts.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[0.92rem]">
            <thead><tr className="border-b border-rule"><th className="py-2">Variant</th><th>Price</th><th>Gelato US stock</th><th>Ships to US</th><th>Checked</th><th>Available</th><th>On sale</th></tr></thead>
            <tbody>{data?.variants.map((v) => (
              <tr key={v.variant_key} className="border-b border-rule">
                <td className="py-2">{v.variant_key}</td><td>{money(v.price_cents)}</td><td>{v.gelato_stock_status ?? '—'}{v.availability_error ? ` (${v.availability_error})` : ''}</td>
                <td>{v.gelato_us_supported == null ? '—' : v.gelato_us_supported ? 'yes' : 'no'}</td><td>{when(v.availability_checked_at)}</td>
                <td>{available(v) ? 'yes' : 'no'}</td><td>{v.enabled && v.shop_products.active ? 'yes' : 'no'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="specs-h" className="max-w-3xl">
        <h2 id="specs-h" className="text-[1.3rem] font-semibold">Print specifications</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem]">
          <li>One-page vector PDF: trim + 4 mm bleed on every side (308 × 408 mm for 12 × 16, 458 × 608 mm for 18 × 24), TrimBox and BleedBox set.</li>
          <li>Text drawn as outlines in black ink (K) only; nothing within 15 mm of the top or bottom edge (Gelato asks for 4 mm; the hanger rails cover part of each end).</li>
          <li>Not PDF/X-4 with a GRACoL output intent, which Gelato recommends; it accepts PDF files. The draft’s preview in Gelato and the sample are the check.</li>
        </ul>
        <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={specsChecked} onChange={(e) => setSpecsChecked(e.target.checked)} className="mt-1" /><span>I’ve read these and will check the file preview in the Gelato draft before converting it.</span></label>
      </section>

      <section aria-labelledby="sample-h" className="max-w-3xl">
        <h2 id="sample-h" className="text-[1.3rem] font-semibold">Order a sample (as a Gelato draft)</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Uses the website’s own print-file generator, the same one paid orders use.</p>
        <div className="mt-4 grid gap-3">
          <label className={label}>Family name<input className={adminInput} maxLength={LIMITS.family} value={family} onChange={(e) => setFamily(e.target.value)} /></label>
          {values.map((v, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr]">
              <label className={label}>Value {i + 1}<input className={adminInput} maxLength={LIMITS.value} value={v} onChange={(e) => setValues(values.map((x, j) => (j === i ? e.target.value : x)))} /></label>
              <label className={label}>Meaning<input className={adminInput} maxLength={LIMITS.description} value={meanings[i]} onChange={(e) => setMeanings(meanings.map((x, j) => (j === i ? e.target.value : x)))} /></label>
            </div>))}
          <div className="grid gap-3 sm:grid-cols-4">
            <label className={label}>Year (optional)<input className={adminInput} maxLength={4} value={established} onChange={(e) => setEstablished(e.target.value)} /></label>
            <label className={label}>Style<select className={adminInput} value={pairing} onChange={(e) => setPairing(e.target.value as PairingId)}>{PAIRINGS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className={label}>Size<select className={adminInput} value={size} onChange={(e) => setSize(e.target.value as SizeKey)}>{(Object.keys(SIZES) as SizeKey[]).map((s) => <option key={s} value={s}>{SIZES[s].label}</option>)}</select></label>
            <label className={label}>Hanger<select className={adminInput} value={hanger} onChange={(e) => setHanger(e.target.value as HangerColor)}>{HANGER_COLORS.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}</select></label>
          </div>
          {current && !available(current) && <p className="text-[0.9rem]">This variant isn’t in stock for the US right now ({current.gelato_stock_status ?? 'not checked'}), so a sample draft will be refused.</p>}
          <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-1 font-semibold">Ship the sample to (US)</legend>
            {(['firstName', 'lastName', 'addressLine1', 'addressLine2', 'city', 'state', 'postCode', 'email', 'phone'] as const).map((k) => (
              <label key={k} className={label}>{({ firstName: 'First name', lastName: 'Last name', addressLine1: 'Address', addressLine2: 'Apt / suite (optional)', city: 'City', state: 'State (2 letters)', postCode: 'ZIP', email: 'Email', phone: 'Phone (optional)' })[k]}
                <input className={adminInput} value={to[k]} onChange={(e) => setTo({ ...to, [k]: e.target.value })} /></label>))}
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <button className={ghost} disabled={!!busy} onClick={() => run('proof', async () => {
              const r = await posterAdmin<{ proof_url: string; artwork: { page_mm: { w: number; h: number } } }>(token(), { action: 'render-proof', personalization: personalization() });
              window.open(r.proof_url, '_blank', 'noopener');
              setMessage(`Proof PDF ready (${r.artwork.page_mm.w} × ${r.artwork.page_mm.h} mm page). The link works for 10 minutes.`);
            })}>{busy === 'proof' ? 'Rendering…' : 'Download proof PDF'}</button>
            <button className={button} disabled={!!busy || !specsChecked} onClick={() => run('sample', async () => {
              if (!confirm('Create a Gelato DRAFT for this sample? Nothing is printed or charged until you convert it in Gelato.')) return;
              const r = await posterAdmin<{ gelato_order_id: string; proof_url: string }>(token(), { action: 'sample-draft', personalization: personalization(), recipient: to });
              setMessage(`Gelato draft created: ${r.gelato_order_id}. Open Gelato → Orders → Drafts, check the file preview, then convert it to order the sample.`);
              setData(await posterAdmin<Overview>(token(), { action: 'overview' }));
            })}>{busy === 'sample' ? 'Creating draft…' : 'Create sample draft in Gelato'}</button>
          </div>
        </div>
      </section>

      <section aria-labelledby="samples-h">
        <h2 id="samples-h" className="text-[1.3rem] font-semibold">Samples</h2>
        {data?.samples.length ? <ul className="mt-2 space-y-1">{data.samples.map((s) => <li key={s.id}>{when(s.created_at)} · {s.shop_product_variants?.variant_key} · {s.status}{s.gelato_order_id ? ` · Gelato ${s.gelato_order_id}` : ''}{s.error_code ? ` · ${s.error_code}` : ''}</li>)}</ul> : <p className="mt-2 text-soft">None yet.</p>}
      </section>

      <section aria-labelledby="orders-h">
        <h2 id="orders-h" className="text-[1.3rem] font-semibold">Paid poster orders</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Creates the order’s print file and a Gelato draft to the customer’s address. Once per order; if the result is uncertain, check Gelato before trying again.</p>
        {data?.orders.length ? <ul className="mt-2 space-y-2">{data.orders.map((o) => {
          const claim = data.claims.find((c) => c.order_id === o.order_id);
          return <li key={o.order_id + o.product_name} className="flex flex-wrap items-center gap-3">
            <span>#{o.shop_orders.order_number} · {o.product_name} · {o.shop_orders.fulfillment_status}</span>
            {claim ? <span>Gelato: {claim.status}{claim.gelato_order_id ? ` ${claim.gelato_order_id}` : ''}{claim.error_code ? ` (${claim.error_code})` : ''}</span>
              : <button className={ghost} disabled={!!busy || !specsChecked} onClick={() => run('order', async () => {
                if (!confirm('Create the Gelato DRAFT for this paid order?')) return;
                const r = await posterAdmin<{ gelato_order_id: string; availability_warning: string | null }>(token(), { action: 'order-draft', order_id: o.order_id });
                setMessage(`Gelato draft ${r.gelato_order_id} created.${r.availability_warning ? ` ${r.availability_warning}` : ''}`);
                setData(await posterAdmin<Overview>(token(), { action: 'overview' }));
              })}>Create Gelato draft</button>}
          </li>;
        })}</ul> : <p className="mt-2 text-soft">None.</p>}
      </section>
    </div>
  );
}
