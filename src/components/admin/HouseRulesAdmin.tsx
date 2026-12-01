import { useEffect, useRef, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import {
  BACKGROUNDS, DEFAULT_DESIGN, describe, DESIGN, fitDesign, HEADINGS, normalizePersonalization, LIMITS, MATERIAL_ORDER, MATERIALS, SIZE_ORDER, SIZES, TEMPLATES, TEXT_COLORS,
  type HeadingId, type MaterialKey, type Personalization, type SizeKey, type TemplateId,
} from '../../../supabase/functions/_shared/house-rules/design';
import { ETSY_QUESTIONS } from '../../../supabase/functions/_shared/house-rules/etsy';
import { houseRulesAdmin } from '../../lib/house-rules-shop';
import { canvasMeasurer, drawLayout, fontFaceCss, fontsReady } from '../../lib/house-rules-render';

/** Owner tools for the Family House Rules sign: availability, proofs, samples and order drafts. */
export default function HouseRulesAdmin() {
  return <AdminGate>{(ctx) => <Tools ctx={ctx} />}</AdminGate>;
}

interface Overview {
  variants: { variant_key: string; label: string | null; price_cents: number; enabled: boolean; gelato_stock_status: string | null; gelato_us_supported: boolean | null; availability_checked_at: string | null; availability_error: string | null; shop_products: { active: boolean; stock: number } }[];
  samples: { id: string; status: string; gelato_order_id: string | null; error_code: string | null; created_at: string; channel: string; external_reference: string | null; shop_product_variants: { variant_key: string } | null }[];
  orders: { order_id: string; product_name: string; artwork_id: string | null; personalization: unknown; shop_orders: { order_number: number | null; fulfillment_status: string; paid_at: string | null } }[];
  claims: { order_id: string; status: string; gelato_order_id: string | null; error_code: string | null }[];
}
interface EtsyOrder {
  transaction_id: string; receipt_id: string; listing_id: string | null; quantity: number; etsy_created_at: string | null; imported_at: string;
  status: 'needs_review' | 'ready' | 'approved' | 'drafted' | 'failed' | 'cancelled';
  answers: Record<string, string | null>; personalization: Personalization | null; variant_key: string | null;
  problems: string[]; notes: string[]; recipient: Record<string, string> | null;
  edited_at: string | null; approved_at: string | null; gelato_order_id: string | null; error_code: string | null; sample_id: string | null;
}
const ETSY_STATUS: Record<EtsyOrder['status'], string> = {
  needs_review: 'Held for review', ready: 'Ready for your approval', approved: 'Approved, creating draft…', drafted: 'Gelato draft created',
  failed: 'Gelato refused: check Gelato', cancelled: 'Set aside',
};
interface EtsyListingRow {
  listing_id: string; registered_at: string; last_checked_at: string | null;
  last_check: { ok: boolean; problems: string[]; warnings: string[]; listing?: { state: string; title: string; url: string | null };
    variants: { variant_key: string; website_price_cents: number; etsy_price_cents: number | null; sku: string | null }[] } | null;
}
const ANSWER_ROWS: [string, string][] = [...ETSY_QUESTIONS.map((q) => [q.key, q.name] as [string, string]), ['size', 'Size'], ['depth', 'Canvas Depth']];

/** Live preview with the builder's own layout engine (the print PDF draws the same layout). */
function SignPreview({ p }: { p: Personalization }) {
  const group = useRef<SVGGElement>(null);
  const [fits, setFits] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void fontsReady(TEMPLATES.find((t) => t.id === p.template)!.fonts).then(() => {
      if (!live || !group.current) return;
      const fit = fitDesign(p, canvasMeasurer(), 1.04);
      drawLayout(group.current, fit.layout);
      setFits(fit.ok);
    });
    return () => { live = false; };
  }, [JSON.stringify(p)]);
  return <figure className="w-[150px] shrink-0">
    <svg viewBox={`0 0 ${DESIGN.width} ${DESIGN.height}`} className="block w-full border border-rule" role="img" aria-label="Preview of the sign"><g ref={group} /></svg>
    <figcaption className="mt-1 text-[0.8rem] text-soft">{fits === false ? 'Doesn’t fit at a readable size' : 'Preview (front only)'}</figcaption>
  </figure>;
}

interface Artwork { page_mm: { w: number; h: number }; front_mm: { w: number; h: number }; extra_mm: number; ink_clearance_mm: { left: number; top: number; right: number; bottom: number } }

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : 'never');
const available = (v: Overview['variants'][number]) =>
  (v.gelato_stock_status === 'in-stock' || v.gelato_stock_status === 'non-stockable') && v.gelato_us_supported && v.availability_checked_at && Date.now() - Date.parse(v.availability_checked_at) < 6 * 3600 * 1000;
const label = 'block text-[0.85rem] font-semibold';
const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-[0.95rem] font-semibold text-paper disabled:opacity-50';
const ghost = 'min-h-11 rounded-[3px] border border-rule-strong px-4 text-[0.95rem] font-semibold disabled:opacity-50';

function Tools({ ctx }: { ctx: AdminContext }) {
  const token = () => ctx.session.access_token;
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [design, setDesign] = useState<Personalization>({ ...DEFAULT_DESIGN });
  const [rulesText, setRulesText] = useState(DEFAULT_DESIGN.rules.join('\n'));
  const [to, setTo] = useState({ firstName: '', lastName: '', addressLine1: '', addressLine2: '', city: '', state: '', postCode: '', email: '', phone: '' });
  const [specsChecked, setSpecsChecked] = useState(false);
  const [etsyOrder, setEtsyOrder] = useState('');
  const [etsy, setEtsy] = useState<{ etsy_connected: boolean; orders: EtsyOrder[] } | null>(null);
  const [correcting, setCorrecting] = useState<EtsyOrder | null>(null);
  const [listingId, setListingId] = useState('');
  const [listings, setListings] = useState<EtsyListingRow[]>([]);
  const [auth, setAuth] = useState<{ scopes: string[]; order_import_ready: boolean; token_expires_at: string } | null>(null);
  const loadListings = async () => setListings((await houseRulesAdmin<{ listings: EtsyListingRow[] }>(token(), { action: 'etsy-listings' })).listings);
  const loadEtsy = async () => setEtsy(await houseRulesAdmin<{ etsy_connected: boolean; orders: EtsyOrder[] }>(token(), { action: 'etsy-orders' }));
  const set = <K extends keyof Personalization>(k: K, v: Personalization[K]) => setDesign({ ...design, [k]: v });
  const personalization = (): Personalization => ({ ...design, rules: rulesText.split('\n').map((r) => r.trim()).filter(Boolean) });

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setMessage('');
    try { await fn(); } catch (e) {
      const err = e as Error & { data?: { code?: string; details?: string[]; stock_status?: string; detail?: string } };
      setMessage(`Didn’t work: ${err.message}${err.data?.code ? ` (${err.data.code})` : ''}${err.data?.stock_status ? ` — Gelato US: ${err.data.stock_status}` : ''}${err.data?.details ? ` — ${err.data.details.join('; ')}` : ''}${err.data?.detail ? ` — ${err.data.detail}` : ''}`);
    } finally { setBusy(''); }
  };
  const load = () => run('load', async () => setData(await houseRulesAdmin<Overview>(token(), { action: 'overview' })));
  useEffect(() => { void load(); void run('etsy', async () => { await loadEtsy(); await loadListings(); }); }, []);
  const correct = (o: EtsyOrder) => {
    const p = o.personalization ?? { ...DEFAULT_DESIGN, family: o.answers.family ?? '', rules: (o.answers.rules ?? '').split('\n').map((r) => r.trim()).filter(Boolean) };
    setDesign({ ...p }); setRulesText(p.rules.join('\n'));
    const r = o.recipient ?? {};
    setTo({ firstName: r.firstName ?? '', lastName: r.lastName ?? '', addressLine1: r.addressLine1 ?? '', addressLine2: r.addressLine2 ?? '', city: r.city ?? '', state: r.state ?? '', postCode: r.postCode ?? '', email: r.email ?? '', phone: r.phone ?? '' });
    setEtsyOrder(''); setCorrecting(o);
    document.getElementById('sample-h')?.scrollIntoView({ behavior: 'smooth' });
  };
  const artworkNote = (a: Artwork) => `${a.page_mm.w} × ${a.page_mm.h} mm page (front ${a.front_mm.w} × ${a.front_mm.h} mm + ${a.extra_mm} mm per side); closest ink ${Math.min(...Object.values(a.ink_clearance_mm)).toFixed(1)} mm from the front edge`;

  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-serif text-[2rem]">Family House Rules</h1>
        <p className="mt-2 max-w-3xl text-soft">Not on sale: the product is inactive and every variant is off until you approve samples (supabase/GELATO.md → Family House Rules → Launch). Everything here sends Gelato <strong>draft</strong> orders only: nothing is printed or charged until you open the draft in the Gelato dashboard and convert it.</p>
        {message && <p role="alert" className="mt-4 rounded-[3px] border border-rule-strong bg-paper p-3">{message}</p>}
      </section>

      <section aria-labelledby="avail-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="avail-h" className="text-[1.3rem] font-semibold">Gelato availability (US)</h2>
          <button className={ghost} disabled={!!busy} onClick={() => run('refresh', async () => { await houseRulesAdmin(token(), { action: 'refresh-availability' }); setData(await houseRulesAdmin<Overview>(token(), { action: 'overview' })); })}>{busy === 'refresh' ? 'Checking…' : 'Check Gelato now'}</button>
        </div>
        <p className="mt-1 text-[0.9rem] text-soft">Checked every 3 hours. Canvas and wood are made to order, so Gelato reports them “non-stockable”; available = that (or in stock) and the product ships to the US, checked within 6 hours.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[0.92rem]">
            <thead><tr className="border-b border-rule"><th className="py-2">Variant</th><th>Price</th><th>Gelato US</th><th>Ships to US</th><th>Checked</th><th>Available</th><th>On sale</th></tr></thead>
            <tbody>{data?.variants.map((v) => (
              <tr key={v.variant_key} className="border-b border-rule">
                <td className="py-2">{v.label ?? v.variant_key}</td><td>{money(v.price_cents)}</td><td>{v.gelato_stock_status ?? '—'}{v.availability_error ? ` (${v.availability_error})` : ''}</td>
                <td>{v.gelato_us_supported == null ? '—' : v.gelato_us_supported ? 'yes' : 'no'}</td><td>{when(v.availability_checked_at)}</td>
                <td>{available(v) ? 'yes' : 'no'}</td><td>{v.enabled && v.shop_products.active ? 'yes' : 'no'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="specs-h" className="max-w-3xl">
        <h2 id="specs-h" className="text-[1.3rem] font-semibold">Print specifications</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem]">
          <li>Canvas: one-page vector PDF the size of Gelato’s wrap template: front + 49 mm (slim) or 55 mm (thick) per side, per Gelato’s canvas article (wrap 34/40 mm + 15 mm). The background color fills it all; lettering stays at least 12 mm inside the front.</li>
          <li>Wood: front + 4 mm bleed per side (Gelato’s general PDF rule; the wood article states none), TrimBox and BleedBox set; lettering at least 6 mm inside.</li>
          <li>Text as vector outlines in sRGB. Not PDF/X-4 (Gelato recommends it, accepts plain PDF). Check the file preview in the Gelato draft before converting it.</li>
        </ul>
        <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={specsChecked} onChange={(e) => setSpecsChecked(e.target.checked)} className="mt-1" /><span>I’ve read these and will check the file preview in the Gelato draft before converting it.</span></label>
      </section>

      <section aria-labelledby="sample-h" className="max-w-3xl">
        <h2 id="sample-h" className="text-[1.3rem] font-semibold">Proof, sample or Etsy order (as a Gelato draft)</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Uses the same print-file generator paid orders use. Easiest: design it on the product page, then copy the words here. For an Etsy order, enter the buyer’s design and address and the Etsy order number: each Etsy order number can create one draft only.</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={label}>Design<select className={adminInput} value={design.template} onChange={(e) => { const t = TEMPLATES.find((x) => x.id === e.target.value)!; setDesign({ ...design, template: t.id as TemplateId, background: t.background, text: t.text }); }}>{TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label className={label}>Heading<select className={adminInput} value={design.heading} onChange={(e) => set('heading', e.target.value as HeadingId)}>{HEADINGS.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select></label>
            <label className={label}>Family name<input className={adminInput} maxLength={LIMITS.family} value={design.family} onChange={(e) => set('family', e.target.value)} /></label>
          </div>
          {design.heading === 'custom' && <label className={label}>Custom heading<input className={adminInput} maxLength={LIMITS.heading} value={design.customHeading} onChange={(e) => set('customHeading', e.target.value)} /></label>}
          <label className={label}>Rules (one per line, {LIMITS.minRules}–{LIMITS.maxRules})<textarea className={adminInput} rows={8} value={rulesText} onChange={(e) => setRulesText(e.target.value)} /></label>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className={label}>Background<select className={adminInput} value={design.background} onChange={(e) => set('background', e.target.value)}>{BACKGROUNDS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
            <label className={label}>Lettering<select className={adminInput} value={design.text} onChange={(e) => set('text', e.target.value)}>{TEXT_COLORS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
            <label className={label}>Material<select className={adminInput} value={design.material} onChange={(e) => set('material', e.target.value as MaterialKey)}>{MATERIAL_ORDER.map((m) => <option key={m} value={m}>{MATERIALS[m].label}</option>)}</select></label>
            <label className={label}>Size<select className={adminInput} value={design.size} onChange={(e) => set('size', e.target.value as SizeKey)}>{SIZE_ORDER.map((s) => <option key={s} value={s}>{SIZES[s].label}</option>)}</select></label>
          </div>
          <label className={label}>Etsy order number (only for Etsy orders)<input className={adminInput} maxLength={40} value={etsyOrder} onChange={(e) => setEtsyOrder(e.target.value)} placeholder="e.g. 3412345678" /></label>
          <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-1 font-semibold">Ship to (US)</legend>
            {(['firstName', 'lastName', 'addressLine1', 'addressLine2', 'city', 'state', 'postCode', 'email', 'phone'] as const).map((k) => (
              <label key={k} className={label}>{({ firstName: 'First name', lastName: 'Last name', addressLine1: 'Address', addressLine2: 'Apt / suite (optional)', city: 'City', state: 'State (2 letters)', postCode: 'ZIP', email: 'Email', phone: 'Phone (optional)' })[k]}
                <input className={adminInput} value={to[k]} onChange={(e) => setTo({ ...to, [k]: e.target.value })} /></label>))}
          </fieldset>
          {correcting && <div className="rounded-[3px] border border-rule-strong bg-paper p-3">
            <p>Correcting Etsy order {correcting.receipt_id} (transaction {correcting.transaction_id}). Saving re-checks everything; it doesn’t create a draft.</p>
            <div className="mt-2 flex flex-wrap gap-3">
              <button className={button} disabled={!!busy} onClick={() => run('etsy-save', async () => {
                const r = await houseRulesAdmin<{ status: string; problems: string[] }>(token(), { action: 'etsy-update', transaction_id: correcting.transaction_id, personalization: personalization(), recipient: { ...to, country: 'US' } });
                setMessage(r.status === 'ready' ? 'Saved. The order is ready for your approval in Etsy orders below.' : `Saved, still held: ${r.problems.join('; ')}`);
                setCorrecting(null); await loadEtsy();
              })}>Save correction</button>
              <button className={ghost} disabled={!!busy} onClick={() => setCorrecting(null)}>Stop correcting</button>
            </div>
          </div>}
          <div className="flex flex-wrap gap-3">
            <button className={ghost} disabled={!!busy} onClick={() => run('proof', async () => {
              const r = await houseRulesAdmin<{ proof_url: string; artwork: Artwork }>(token(), { action: 'render-proof', personalization: personalization() });
              window.open(r.proof_url, '_blank', 'noopener');
              setMessage(`Proof PDF ready: ${artworkNote(r.artwork)}. The link works for 10 minutes.`);
            })}>{busy === 'proof' ? 'Rendering…' : 'Download proof PDF'}</button>
            <button className={button} disabled={!!busy || !specsChecked || !!correcting} onClick={() => run('sample', async () => {
              if (!confirm(etsyOrder ? `Create the Gelato DRAFT for Etsy order ${etsyOrder}? Nothing is printed or charged until you convert it in Gelato.` : 'Create a Gelato DRAFT for this sample? Nothing is printed or charged until you convert it in Gelato.')) return;
              const r = await houseRulesAdmin<{ gelato_order_id: string }>(token(), { action: 'sample-draft', personalization: personalization(), recipient: to, ...(etsyOrder ? { etsy_order: etsyOrder.trim() } : {}) });
              setMessage(`Gelato draft created: ${r.gelato_order_id}. Open Gelato → Orders → Drafts, check the file preview, then convert it to order the sample.`);
              setData(await houseRulesAdmin<Overview>(token(), { action: 'overview' }));
            })}>{busy === 'sample' ? 'Creating draft…' : etsyOrder ? 'Create Etsy order draft in Gelato' : 'Create sample draft in Gelato'}</button>
          </div>
        </div>
      </section>

      <section aria-labelledby="etsy-h">
        <style>{fontFaceCss()}</style>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="etsy-h" className="text-[1.3rem] font-semibold">Etsy orders</h2>
          <button className={ghost} disabled={!!busy} onClick={() => run('etsy-import', async () => {
            const r = await houseRulesAdmin<{ receipts: number; queued: number; ready: number; held: number; already_imported: number }>(token(), { action: 'etsy-import' });
            setMessage(`Read ${r.receipts} paid, unshipped Etsy receipts: ${r.queued} new house rules orders (${r.ready} ready, ${r.held} held), ${r.already_imported} already here.`);
            await loadEtsy();
          })}>{busy === 'etsy-import' ? 'Reading Etsy…' : 'Import paid Etsy orders'}</button>
        </div>
        <p className="mt-1 max-w-3xl text-[0.9rem] text-soft">Reads Etsy (nothing is changed there) and checks each order’s five personalization answers, size and canvas depth against the website builder. Orders with anything missing, unrecognized or too long are held. Nothing goes to Gelato until you approve an order, and then only as an unpaid <strong>draft</strong>, once per Etsy transaction.</p>
        {etsy && !etsy.etsy_connected && <p className="mt-2">Etsy isn’t connected to this tool.</p>}
        <div className="mt-4 max-w-3xl rounded-[3px] border border-rule p-4">
          <h3 className="font-semibold">Your Etsy listing</h3>
          <p className="mt-1 text-[0.9rem] text-soft">Register the listing you created in Etsy. This reads it (nothing changes on Etsy) and checks its five personalization questions and four variations against the color chart and the builder. Orders from a registered listing are always queued, even with answers missing.</p>
          {listings.map((l) => <div key={l.listing_id} className="mt-3 text-[0.92rem]">
            <p><strong>Listing {l.listing_id}</strong>{l.last_check?.listing ? ` · ${l.last_check.listing.state} · ${l.last_check.listing.title}` : ''} · checked {when(l.last_checked_at)}: {l.last_check?.ok ? 'matches the mapping' : 'needs changes'}</p>
            {!!l.last_check?.problems.length && <ul className="list-disc pl-5">{l.last_check.problems.map((x) => <li key={x}>{x}</li>)}</ul>}
            {!!l.last_check?.warnings.length && <ul className="list-disc pl-5 text-soft">{l.last_check.warnings.map((x) => <li key={x}>{x}</li>)}</ul>}
            {l.last_check && <p className="text-soft">Prices on Etsy: {l.last_check.variants.map((v) => `${v.variant_key} ${v.etsy_price_cents == null ? '—' : money(v.etsy_price_cents)}`).join(' · ')}</p>}
          </div>)}
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className={label}>Etsy listing ID<input className={adminInput} inputMode="numeric" maxLength={20} value={listingId} onChange={(e) => setListingId(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 4629213982" /></label>
            <button className={ghost} disabled={!!busy || !listingId} onClick={() => run('etsy-register', async () => {
              const r = await houseRulesAdmin<{ check: { ok: boolean; problems: string[] } }>(token(), { action: 'etsy-listing-register', listing_id: listingId });
              setMessage(r.check.ok ? `Listing ${listingId} registered and matches the mapping.` : `Listing ${listingId} registered. Fix: ${r.check.problems.join('; ')}`);
              setListingId(''); await loadListings();
            })}>{busy === 'etsy-register' ? 'Checking…' : 'Register and check'}</button>
            {listings.map((l) => <button key={l.listing_id} className={ghost} disabled={!!busy} onClick={() => run('etsy-recheck', async () => { await houseRulesAdmin(token(), { action: 'etsy-listing-register', listing_id: l.listing_id }); await loadListings(); })}>Re-check {l.listing_id}</button>)}
            <button className={ghost} disabled={!!busy} onClick={() => run('etsy-auth', async () => setAuth(await houseRulesAdmin(token(), { action: 'etsy-auth' })))}>Check Etsy connection</button>
          </div>
          {auth && <p className="mt-2 text-[0.9rem]">Etsy connection: {auth.order_import_ready ? 'ready to read orders' : 'missing order permissions'} · scopes {auth.scopes.join(', ')} · token valid until {when(auth.token_expires_at)} (renews itself)</p>}
        </div>
        {etsy?.orders.length ? <ul className="mt-4 space-y-6">{etsy.orders.map((o) => {
          const p = o.personalization ? normalizePersonalization(o.personalization) : null;
          return <li key={o.transaction_id} className="rounded-[3px] border border-rule p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">Etsy order {o.receipt_id} <span className="font-normal text-soft">· transaction {o.transaction_id}{o.quantity > 1 ? ` · quantity ${o.quantity}` : ''}</span></h3>
              <span className="text-[0.9rem] font-semibold">{ETSY_STATUS[o.status]}{o.gelato_order_id ? ` · Gelato ${o.gelato_order_id}` : ''}{o.error_code ? ` (${o.error_code})` : ''}</span>
            </div>
            <p className="text-[0.85rem] text-soft">Ordered {when(o.etsy_created_at)} · imported {when(o.imported_at)}{o.edited_at ? ` · corrected ${when(o.edited_at)}` : ''}{o.approved_at ? ` · approved ${when(o.approved_at)}` : ''}</p>
            <div className="mt-3 flex flex-wrap gap-5">
              {p?.ok && <SignPreview p={p.value} />}
              <div className="min-w-[260px] flex-1 space-y-3">
                <table className="w-full text-left text-[0.9rem]"><caption className="text-left font-semibold">What the buyer chose on Etsy</caption><tbody>
                  {ANSWER_ROWS.map(([k, name]) => <tr key={k} className="border-b border-rule align-top"><th className="w-40 py-1 pr-3 font-normal text-soft">{name}</th><td className="whitespace-pre-wrap py-1">{o.answers[k] ?? <em>not answered</em>}</td></tr>)}
                </tbody></table>
                {o.problems.length > 0 && <div role="note"><p className="font-semibold">Held because:</p><ul className="list-disc pl-5">{o.problems.map((x) => <li key={x}>{x}</li>)}</ul></div>}
                {o.notes.length > 0 && <div><p className="font-semibold">Check:</p><ul className="list-disc pl-5">{o.notes.map((x) => <li key={x}>{x}</li>)}</ul></div>}
                {p?.ok && <details><summary className="cursor-pointer">Builder configuration ({o.variant_key})</summary><pre className="whitespace-pre-wrap text-[0.85rem]">{describe(p.value)}</pre></details>}
                {o.recipient && <p className="text-[0.9rem]">Ship to: {o.recipient.firstName} {o.recipient.lastName}, {o.recipient.addressLine1}{o.recipient.addressLine2 ? `, ${o.recipient.addressLine2}` : ''}, {o.recipient.city}, {o.recipient.state} {o.recipient.postCode} {o.recipient.country}</p>}
                <div className="flex flex-wrap gap-3">
                  {p?.ok && <button className={ghost} disabled={!!busy} onClick={() => run('etsy-proof', async () => {
                    const r = await houseRulesAdmin<{ proof_url: string; artwork: Artwork }>(token(), { action: 'etsy-proof', transaction_id: o.transaction_id });
                    window.open(r.proof_url, '_blank', 'noopener');
                    setMessage(`Print-ready PDF: ${artworkNote(r.artwork)}. The link works for 10 minutes.`);
                  })}>Print-ready PDF</button>}
                  {['needs_review', 'ready', 'failed'].includes(o.status) && !o.sample_id && <button className={ghost} disabled={!!busy} onClick={() => correct(o)}>Correct in the editor</button>}
                  {o.status === 'ready' && <button className={button} disabled={!!busy || !specsChecked} title={specsChecked ? '' : 'Tick the print specifications box first'} onClick={() => run('etsy-approve', async () => {
                    if (!confirm(`Approve Etsy order ${o.receipt_id} and create its Gelato DRAFT? Nothing is printed or charged until you convert the draft in Gelato.`)) return;
                    const r = await houseRulesAdmin<{ gelato_order_id: string }>(token(), { action: 'etsy-approve', transaction_id: o.transaction_id });
                    setMessage(`Gelato draft ${r.gelato_order_id} created for Etsy order ${o.receipt_id}. Check the file preview in Gelato → Orders → Drafts, then convert it.`);
                    await loadEtsy(); setData(await houseRulesAdmin<Overview>(token(), { action: 'overview' }));
                  })}>Approve: create Gelato draft</button>}
                  {['needs_review', 'ready', 'failed'].includes(o.status) && !o.sample_id && <button className={ghost} disabled={!!busy} onClick={() => run('etsy-cancel', async () => {
                    if (!confirm(`Set Etsy order ${o.receipt_id} aside? It won't be sent to Gelato from here.`)) return;
                    await houseRulesAdmin(token(), { action: 'etsy-cancel', transaction_id: o.transaction_id }); await loadEtsy();
                  })}>Set aside</button>}
                </div>
              </div>
            </div>
          </li>;
        })}</ul> : <p className="mt-2 text-soft">{etsy ? 'No Etsy house rules orders imported yet.' : 'Loading…'}</p>}
      </section>

      <section aria-labelledby="samples-h">
        <h2 id="samples-h" className="text-[1.3rem] font-semibold">Samples and Etsy orders</h2>
        {data?.samples.length ? <ul className="mt-2 space-y-1">{data.samples.map((s) => <li key={s.id}>{when(s.created_at)} · {s.channel === 'etsy' ? `Etsy #${s.external_reference}` : 'sample'} · {s.shop_product_variants?.variant_key} · {s.status}{s.gelato_order_id ? ` · Gelato ${s.gelato_order_id}` : ''}{s.error_code ? ` · ${s.error_code}` : ''}</li>)}</ul> : <p className="mt-2 text-soft">None yet.</p>}
      </section>

      <section aria-labelledby="orders-h">
        <h2 id="orders-h" className="text-[1.3rem] font-semibold">Paid house rules orders</h2>
        <p className="mt-1 text-[0.9rem] text-soft">Renders the order’s print file from the design saved at checkout and creates a Gelato draft to the customer’s address. Once per order (a second click is refused); if the result is uncertain, check Gelato before anything else.</p>
        {data?.orders.length ? <ul className="mt-2 space-y-2">{data.orders.map((o) => {
          const claim = data.claims.find((c) => c.order_id === o.order_id);
          return <li key={o.order_id + o.product_name} className="flex flex-wrap items-center gap-3">
            <span>#{o.shop_orders.order_number} · {o.product_name} · {o.shop_orders.fulfillment_status}</span>
            {(() => { const d = normalizePersonalization(o.personalization); return d.ok ? <details className="w-full"><summary className="cursor-pointer text-[0.9rem]">Design</summary><pre className="whitespace-pre-wrap text-[0.85rem]">{describe(d.value)}</pre></details> : null; })()}
            {claim ? <span>Gelato: {claim.status}{claim.gelato_order_id ? ` ${claim.gelato_order_id}` : ''}{claim.error_code ? ` (${claim.error_code})` : ''}</span>
              : <button className={ghost} disabled={!!busy || !specsChecked} onClick={() => run('order', async () => {
                if (!confirm('Create the Gelato DRAFT for this paid order?')) return;
                const r = await houseRulesAdmin<{ gelato_order_id: string; availability_warning: string | null }>(token(), { action: 'order-draft', order_id: o.order_id });
                setMessage(`Gelato draft ${r.gelato_order_id} created.${r.availability_warning ? ` ${r.availability_warning}` : ''}`);
                setData(await houseRulesAdmin<Overview>(token(), { action: 'overview' }));
              })}>Create Gelato draft</button>}
          </li>;
        })}</ul> : <p className="mt-2 text-soft">None.</p>}
      </section>
    </div>
  );
}
