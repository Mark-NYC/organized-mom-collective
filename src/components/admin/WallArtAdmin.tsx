import { useEffect, useState } from 'react';
import AdminGate, { type AdminContext } from './AdminGate';
import { wallArtAdmin } from '../../lib/poster-shop';

/** Owner tools for the Family Definition framed wall art: availability, print files, website and Etsy orders → Gelato drafts. */
export default function WallArtAdmin() {
  return <AdminGate>{(ctx) => <Tools ctx={ctx} />}</AdminGate>;
}

interface Overview {
  products: { slug: string; label: string; sku: string; active: boolean; cap_remaining: number; price_cents: number | null; problems: string[] }[];
  status: { product_slug: string; gelato_stock_status: string; gelato_us_supported: boolean; availability_error: string | null; checked_at: string | null; auto_paused: boolean }[];
  files: { storage_object_path: string; product_slug: string; sha256: string; approved: boolean; page_mm: { w: number; h: number } }[];
  drafts: { id: string; kind: string; reference: string; product_slug: string; quantity: number; status: string; gelato_order_id: string | null; error_code: string | null; created_at: string }[];
  orders: {
    id: string; order_number: number | null; created_at: string; payment_status: string; fulfillment_status: string; refunded_cents: number;
    shipping_name: string | null; shipping_address: { city?: string; state?: string } | null;
    shop_order_items: { product_slug: string; quantity: number }[];
    shop_gelato_orders: { status: string; gelato_order_id: string | null; error_code: string | null } | null;
  }[];
  etsy_orders: { transaction_id: string; receipt_id: string; product_slug: string | null; sku: string | null; quantity: number; status: string; problems: string[]; recipient: { firstName?: string; lastName?: string; city?: string; state?: string } | null; gelato_order_id: string | null; error_code: string | null }[];
  etsy_listings: { listing_id: string; last_check: { problems: string[]; warnings: string[]; listing: { title: string; state: string } } | null; last_checked_at: string | null }[];
}

const money = (c: number | null) => (c == null ? '—' : `$${(c / 100).toFixed(2)}`);
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : 'never');
const size = (slug: string | null) => slug?.replace('family-definition-wood-', '').replace('x', ' × ') ?? '—';
const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-[0.95rem] font-semibold text-paper disabled:opacity-50';
const ghost = 'min-h-11 rounded-[3px] border border-rule-strong px-4 text-[0.95rem] font-semibold disabled:opacity-50';
const table = 'w-full min-w-[640px] text-left text-[0.92rem]';

function Tools({ ctx }: { ctx: AdminContext }) {
  const token = () => ctx.session.access_token;
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [checked, setChecked] = useState(false);
  const [listingId, setListingId] = useState('');

  const call = <T,>(body: Record<string, unknown>) => wallArtAdmin<T>(token(), body);
  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what); setMessage('');
    try {
      const done = await fn();
      setData(await call<Overview>({ action: 'overview' }));
      if (done) setMessage(done);
    } catch (e) {
      const err = e as Error & { data?: { detail?: string; problems?: string[]; code?: string } };
      setMessage(`Didn’t work: ${err.message}${err.data?.code ? ` (${err.data.code})` : ''}${err.data?.detail ? ` — ${err.data.detail}` : ''}${err.data?.problems ? ` — ${err.data.problems.join('; ')}` : ''}`);
    } finally { setBusy(''); }
  };
  useEffect(() => { void run('load', async () => {}); }, []);

  const statusFor = (slug: string) => data?.status.find((s) => s.product_slug === slug);
  const fileFor = (slug: string) => data?.files.find((f) => f.product_slug === slug && f.approved);

  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-serif text-[2rem]">Family Definition framed wall art</h1>
        <p className="mt-2 max-w-3xl text-soft">Natural wood frame, four sizes, sold at <a className="underline" href="/family-definition-print">/family-definition-print</a> and (once you list it) on Etsy. Every button here sends Gelato an unpaid <strong>draft</strong>: nothing is printed or charged until you open the draft in the Gelato dashboard, check it and convert it to an order.</p>
        {message && <p role="alert" className="mt-4 rounded-[3px] border border-rule-strong bg-paper p-3">{message}</p>}
      </section>

      <section aria-labelledby="sizes-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sizes-h" className="text-[1.3rem] font-semibold">Sizes, sales cap and Gelato availability</h2>
          <button className={ghost} disabled={!!busy} onClick={() => run('refresh', async () => { await call({ action: 'refresh-availability' }); return 'Checked with Gelato.'; })}>{busy === 'refresh' ? 'Checking…' : 'Check Gelato now'}</button>
        </div>
        <p className="mt-1 text-[0.9rem] text-soft">Checked automatically every 3 hours. If Gelato can’t fulfill a size in the US, it’s paused on the website and resumed when it’s back. “Cap left” is the sales cap: each paid order uses one. Raise it in Products &amp; stock.</p>
        <div className="mt-3 overflow-x-auto"><table className={table}>
          <thead><tr className="border-b border-rule"><th className="py-2">Size</th><th>SKU</th><th>Price</th><th>On sale</th><th>Cap left</th><th>Gelato US stock</th><th>Checked</th><th>Print file</th><th>Mapping</th></tr></thead>
          <tbody>{data?.products.map((p) => { const s = statusFor(p.slug); const f = fileFor(p.slug); return (
            <tr key={p.slug} className="border-b border-rule align-top">
              <td className="py-2">{p.label}</td><td>{p.sku}</td><td>{money(p.price_cents)}</td>
              <td>{p.active ? 'yes' : s?.auto_paused ? 'paused (Gelato)' : 'no'}</td><td>{p.cap_remaining}</td>
              <td>{s ? `${s.gelato_stock_status}${s.gelato_us_supported ? '' : ', no US'}${s.availability_error ? ` (${s.availability_error})` : ''}` : '—'}</td>
              <td>{when(s?.checked_at ?? null)}</td>
              <td>{f ? `${f.page_mm.w} × ${f.page_mm.h} mm · ${f.sha256.slice(0, 10)}` : 'not approved'}</td>
              <td>{p.problems.length ? p.problems.join('; ') : 'OK'}</td>
            </tr>); })}</tbody>
        </table></div>
      </section>

      <section aria-labelledby="orders-h">
        <h2 id="orders-h" className="text-[1.3rem] font-semibold">Website orders</h2>
        <p className="mt-1 text-[0.9rem] text-soft">One Gelato draft per paid order, ever (a second click is refused). Refunded or canceled orders can’t be drafted; if you refund an order that already has a draft, delete the draft in Gelato.</p>
        <label className="mt-3 flex items-start gap-2 text-[0.95rem]"><input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I’ll check each draft’s file preview and price in Gelato before converting it.</label>
        <div className="mt-3 overflow-x-auto"><table className={table}>
          <thead><tr className="border-b border-rule"><th className="py-2">Order</th><th>Placed</th><th>Items</th><th>Ship to</th><th>Payment</th><th>Fulfillment</th><th>Gelato</th><th></th></tr></thead>
          <tbody>{data?.orders.map((o) => { const g = o.shop_gelato_orders; const warn = g && o.payment_status !== 'paid'; return (
            <tr key={o.id} className="border-b border-rule align-top">
              <td className="py-2">{o.order_number ? `#${o.order_number}` : o.id.slice(0, 8)}</td><td>{when(o.created_at)}</td>
              <td>{o.shop_order_items.map((i) => `${size(i.product_slug)} × ${i.quantity}`).join(', ')}</td>
              <td>{o.shipping_name}{o.shipping_address ? `, ${o.shipping_address.city ?? ''} ${o.shipping_address.state ?? ''}` : ''}</td>
              <td>{o.payment_status}{o.refunded_cents ? ` (${money(o.refunded_cents)} refunded)` : ''}</td><td>{o.fulfillment_status}</td>
              <td>{g ? `${g.status}${g.gelato_order_id ? ` · ${g.gelato_order_id}` : ''}${g.error_code ? ` (${g.error_code})` : ''}` : '—'}{warn ? <strong className="block">Not paid any more: delete this draft in Gelato.</strong> : null}</td>
              <td>{!g && o.payment_status === 'paid' && o.fulfillment_status === 'unfulfilled' && (
                <button className={button} disabled={!!busy || !checked} onClick={() => run(`order-${o.id}`, async () => { const r = await call<{ gelato_order_id: string; availability_warning: string | null }>({ action: 'order-draft', order_id: o.id }); return `Draft ${r.gelato_order_id} created in Gelato.${r.availability_warning ? ` ${r.availability_warning}` : ''}`; })}>{busy === `order-${o.id}` ? 'Creating…' : 'Create Gelato draft'}</button>
              )}</td>
            </tr>); })}</tbody>
        </table></div>
        {data && !data.orders.length && <p className="mt-2 text-soft">No paid orders yet.</p>}
      </section>

      <section aria-labelledby="etsy-h">
        <h2 id="etsy-h" className="text-[1.3rem] font-semibold">Etsy orders</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Reads paid, unshipped Etsy orders from your registered framed listing (read-only: nothing changes on Etsy). Each Etsy transaction is queued once. Approving re-reads the order on Etsy first and refuses a canceled, refunded or shipped one. The draft’s contact email is the shop’s support address, because Etsy doesn’t share buyers’ emails.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-[0.9rem]">Framed listing ID<input className="ml-2 min-h-11 rounded-[3px] border border-rule-strong px-2" inputMode="numeric" value={listingId} onChange={(e) => setListingId(e.target.value.trim())} /></label>
          <button className={ghost} disabled={!!busy || !/^\d+$/.test(listingId)} onClick={() => run('register', async () => { const r = await call<{ check: { warnings: string[] } }>({ action: 'etsy-listing-register', listing_id: listingId }); return `Registered.${r.check.warnings.length ? ` Warnings: ${r.check.warnings.join('; ')}` : ''}`; })}>Register and check</button>
          <button className={button} disabled={!!busy} onClick={() => run('import', async () => { const r = await call<{ queued: number; ready: number; held: number; already_imported: number; canceled_on_etsy: number }>({ action: 'etsy-import' }); return `Imported: ${r.queued} new (${r.ready} ready, ${r.held} held), ${r.already_imported} already queued, ${r.canceled_on_etsy} set aside as canceled on Etsy.`; })}>{busy === 'import' ? 'Reading Etsy…' : 'Import paid Etsy orders'}</button>
        </div>
        <ul className="mt-3 text-[0.9rem]">{data?.etsy_listings.map((l) => <li key={l.listing_id}>Listing {l.listing_id}: {l.last_check?.listing.title ?? '—'} ({l.last_check?.listing.state ?? '?'}), checked {when(l.last_checked_at)}{l.last_check?.warnings.length ? ` · ${l.last_check.warnings.join('; ')}` : ''}</li>)}</ul>
        {data && !data.etsy_listings.length && <p className="mt-2 text-soft">No framed listing registered yet. The digital download listing can’t be registered here.</p>}
        <div className="mt-3 overflow-x-auto"><table className={table}>
          <thead><tr className="border-b border-rule"><th className="py-2">Etsy order</th><th>Size</th><th>Qty</th><th>Ship to</th><th>Status</th><th>Problems</th><th></th></tr></thead>
          <tbody>{data?.etsy_orders.map((o) => (
            <tr key={o.transaction_id} className="border-b border-rule align-top">
              <td className="py-2">{o.receipt_id}<span className="block text-soft">tx {o.transaction_id}</span></td><td>{size(o.product_slug)}</td><td>{o.quantity}</td>
              <td>{o.recipient ? `${o.recipient.firstName ?? ''} ${o.recipient.lastName ?? ''}, ${o.recipient.city ?? ''} ${o.recipient.state ?? ''}` : '—'}</td>
              <td>{o.status}{o.gelato_order_id ? ` · ${o.gelato_order_id}` : ''}{o.error_code ? ` (${o.error_code})` : ''}</td>
              <td>{o.problems.join('; ') || '—'}</td>
              <td className="space-x-2 whitespace-nowrap">{o.status === 'ready' && <button className={button} disabled={!!busy || !checked} onClick={() => run(`etsy-${o.transaction_id}`, async () => { const r = await call<{ gelato_order_id: string }>({ action: 'etsy-approve', transaction_id: o.transaction_id }); return `Draft ${r.gelato_order_id} created in Gelato.`; })}>Approve: create draft</button>}
                {['ready', 'needs_review', 'failed'].includes(o.status) && <button className={ghost} disabled={!!busy} onClick={() => run(`cancel-${o.transaction_id}`, async () => { await call({ action: 'etsy-cancel', transaction_id: o.transaction_id }); return 'Set aside.'; })}>Set aside</button>}</td>
            </tr>))}</tbody>
        </table></div>
      </section>

      <section aria-labelledby="drafts-h">
        <h2 id="drafts-h" className="text-[1.3rem] font-semibold">Preview and Etsy drafts</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Preview drafts go to “OMC Print Preview / DO NOT SHIP”. Never convert them; delete them in Gelato when you no longer need them.</p>
        <ul className="mt-2 text-[0.92rem]">{data?.drafts.map((d) => <li key={d.id}>{d.reference} · {size(d.product_slug)} × {d.quantity} · {d.status}{d.gelato_order_id ? ` · ${d.gelato_order_id}` : ''}{d.error_code ? ` (${d.error_code})` : ''} · {when(d.created_at)}</li>)}</ul>
      </section>
    </div>
  );
}
