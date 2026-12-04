import { useEffect, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import { layout, layoutSvg } from '../../lib/our-children';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase-config';
import { normalizePersonalization, type Personalization } from '../../../supabase/functions/_shared/our-children/design';
import type { VariationMapping } from '../../../supabase/functions/_shared/our-children/etsy';

interface EtsyOrder {
  transaction_id: string;
  receipt_id: string;
  quantity: number;
  revision: string;
  payment_status: string;
  status: string;
  variant: VariationMapping | null;
  personalization: Personalization | null;
  answers: string[];
  recipient: Record<string, string>;
  problems: string[];
  gelato_order_id?: string;
  error_code?: string;
}
interface Queue {
  orders: EtsyOrder[];
  listing?: { last_check?: { ok: boolean; problems: string[]; warnings?: string[]; matrix: VariationMapping[]; listing: { state: string; title: string } } };
}
type Call = <T>(action: string, fields?: Record<string, unknown>) => Promise<T>;
const button = 'rounded border border-rule px-3 py-2 font-semibold disabled:opacity-50';

function Order({ order, run }: { order: EtsyOrder; run: Call }) {
  const [count, setCount] = useState(String(order.personalization?.count ?? order.answers[0]));
  const [names, setNames] = useState(order.personalization?.names.join(', ') ?? order.answers[1]);
  const [surname, setSurname] = useState(order.personalization?.surname ?? order.answers[2]);
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const saved = order.personalization;
  const candidate = { ...order.variant, count, names: names.split(/,|\r?\n/), surname };
  const dirty = !saved || count !== String(saved.count) || names !== saved.names.join(', ') || surname !== saved.surname;
  useEffect(() => {
    let current = true;
    setPreview('');
    setPreviewError('');
    setProof('');
    const parsed = normalizePersonalization({ ...order.variant, count, names: names.split(/,|\r?\n/), surname });
    if (parsed.ok) void layout(parsed.value).then((result) => {
      if (current) {
        setPreview(layoutSvg(result.layout));
        if (!result.ok) setPreviewError('The design has a print layout issue.');
      }
    }).catch(() => { if (current) setPreviewError('Preview unavailable.'); });
    return () => { current = false; };
  }, [order.variant, count, names, surname]);
  const act = async (action: string) => {
    setMessage('');
    setBusy(true);
    try {
      const result = await run<{ proof_url?: string }>(action, {
        transaction_id: order.transaction_id, revision: order.revision, personalization: candidate,
      });
      if (result.proof_url) setProof(result.proof_url);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  const r = order.recipient;
  return <article className="space-y-3 rounded border border-rule p-4">
    <h2 className="text-lg font-semibold">Etsy order {order.receipt_id} · Transaction {order.transaction_id}</h2>
    <p>{order.payment_status} · {order.status} · Qty {order.quantity} · {order.variant ? `${order.variant.size} · ${order.variant.ink} / ${order.variant.paper}` : 'Unknown size or color'}</p>
    <p>{[r.firstName, r.lastName, r.addressLine1, r.addressLine2, r.city, r.state, r.postCode, r.country, r.email].filter(Boolean).join(' · ')}</p>
    {!!order.problems.length && <ul className="list-disc pl-5">{order.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
      <fieldset disabled={order.status !== 'review' || busy} className="space-y-2">
        <label className="block">Number of children<input className={adminInput} value={count} onChange={(e) => setCount(e.target.value)} /></label>
        <label className="block">Children’s names, left to right and comma separated<textarea className={adminInput} value={names} onChange={(e) => setNames(e.target.value)} /></label>
        <label className="block">Family surname<input className={adminInput} value={surname} onChange={(e) => setSurname(e.target.value)} /></label>
      </fieldset>
      <div>
        {preview && <div className="[&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: preview }} />}
        {previewError && <p role="status">{previewError}</p>}
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={busy || !order.variant || order.status !== 'review' || !dirty} onClick={() => void act('etsy-update')}>Save corrections</button>
      <button className={button} disabled={busy || !preview || !!previewError} onClick={() => void act('etsy-proof')}>Generate production proof</button>
      {proof && <a className={button} href={proof} target="_blank" rel="noreferrer">Download proof PDF</a>}
      <button className={button} disabled={busy || dirty || order.status !== 'review' || order.payment_status !== 'paid' || !!order.problems.length} onClick={() => {
        if (window.confirm('Create one unpaid Gelato draft for this Etsy transaction?')) void act('etsy-approve');
      }}>Approve unpaid draft</button>
    </div>
    {order.gelato_order_id && <p>Gelato draft {order.gelato_order_id}</p>}
    {order.error_code && <p>Gelato error {order.error_code}</p>}
    {['submitting', 'uncertain', 'failed'].includes(order.status) && <p>Check Gelato for reference omc-etsy-our-children-{order.transaction_id}. This transaction is locked against a second draft.</p>}
    {message && <p role="alert">{message}</p>}
  </article>;
}

function QueueTools({ ctx }: { ctx: AdminContext }) {
  const [queue, setQueue] = useState<Queue>({ orders: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const token = ctx.session.access_token;
  const call: Call = async <T,>(action: string, fields = {}) => {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/shop-our-children-admin`, {
      method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...fields }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error([data.error, data.detail, data.details?.map?.((field: { field: string; code: string }) => `${field.field} ${field.code}`).join(', ')].filter(Boolean).join(' · '));
    return data as T;
  };
  const load = async () => setQueue(await call<Queue>('etsy-orders'));
  useEffect(() => { void load().catch((error) => setMessage(error.message)); }, [token]);
  const run: Call = async <T,>(action: string, fields = {}) => {
    try { return await call<T>(action, fields); }
    finally { if (action !== 'etsy-proof') await load().catch((error) => setMessage(error.message)); }
  };
  const act = async (action: string) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await run<{ imported?: number }>(action);
      if (result.imported != null) setMessage(`Imported ${result.imported} new transactions.`);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  const check = queue.listing?.last_check;
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={busy} onClick={() => void act('etsy-listing-register')}>Verify and register Etsy listing 4631935819</button>
      <button className={button} disabled={busy || !check?.ok} onClick={() => void act('etsy-import')}>Import Etsy orders</button>
    </div>
    {check && <div className="rounded border border-rule p-4">
      <p>{check.listing.title} · {check.listing.state} · {check.matrix.length} mapped combinations</p>
      <p>{check.ok ? 'Listing mapping verified' : 'Listing corrections required'}</p>
      {check.problems.map((problem, i) => <p key={i}>{problem}</p>)}
      {check.warnings?.map((warning) => <p key={warning}>{warning}</p>)}
    </div>}
    {message && <p role="status">{message}</p>}
    {queue.orders.map((order) => <Order key={`${order.transaction_id}-${order.revision}-${order.status}`} order={order} run={run} />)}
  </div>;
}

export default function OurChildrenEtsyAdmin() {
  return <AdminGate>{(ctx) => <QueueTools ctx={ctx} />}</AdminGate>;
}
