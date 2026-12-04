/**
 * Product Studio: one workspace for every new design (docs/shop/PRODUCT_STUDIO.md).
 *
 * A design is a config record for a versioned engine. The preview below is drawn by the SAME engine and
 * fonts (checksum-pinned) that write the print file, so what the owner approves is what Gelato prints.
 * Margins, listing copy and checks run here for speed; the studio-admin function re-runs every check
 * before it stores anything. Nothing on this page enables sales, writes to Etsy or pays Gelato:
 * provisioning creates INACTIVE products with disabled variant mappings, and Gelato orders are drafts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import AdminGate, { adminInput, type AdminContext } from './AdminGate';
import StudioOps, { type OpsCatalog } from './StudioOps';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase-config';
import { ENGINES, LEGACY_ENGINES, engineByRef } from '../../../supabase/functions/_shared/studio/engines';
import { PRODUCT_LINES, lineById } from '../../../supabase/functions/_shared/studio/products';
import { loadStudioFonts, type FontKey, type FontSet } from '../../../supabase/functions/_shared/studio/fonts';
import { exampleValues, normalizeValues, errorMessage, etsyInstructions, type Values } from '../../../supabase/functions/_shared/studio/personalization';
import { renderSceneSvg } from '../../../supabase/functions/_shared/studio/render';
import { frontMockup } from '../../../supabase/functions/_shared/studio/mockups';
import { libraryFromRows } from '../../../supabase/functions/_shared/studio/registry';
import { generateListing } from '../../../supabase/functions/_shared/studio/listing';
import { etsyMargin, suggestPrice, websiteMargin } from '../../../supabase/functions/_shared/studio/pricing';
import { recordProblems, stressValues, type DesignRecord } from '../../../supabase/functions/_shared/studio/design';
import type { Issue } from '../../../supabase/functions/_shared/studio/scene';

const SEEDS = Object.values(import.meta.glob<DesignRecord>('../../../design/studio/designs/*.json', { eager: true, import: 'default' }));

async function studio<T = Record<string, unknown>>(token: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/studio-admin`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(data.error ?? data.state ?? `http_${res.status}`)), { data });
  return data as T;
}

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

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const pct = (m: number) => `${(m * 100).toFixed(1)}%`;
const issueText = (i: Issue) => `${i.code.replace(/_/g, ' ')}${i.field ? ` (${i.field})` : ''}${i.detail ? `: ${i.detail}` : ''}`;
const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-paper disabled:opacity-40';
const quiet = 'min-h-11 rounded-[3px] border border-rule-strong px-4 disabled:opacity-40';

export default function ProductStudio() {
  return <AdminGate>{(ctx) => <Studio ctx={ctx} />}</AdminGate>;
}

interface CatalogDesign { slug: string; title: string; status: string; live_version: number | null; versions: { version: number; config_sha256: string; approved_at: string | null }[] }

function Studio({ ctx }: { ctx: AdminContext }) {
  const owner = ctx.role === 'owner';
  const token = ctx.session.access_token;
  const [record, setRecord] = useState<DesignRecord>(() => structuredClone(SEEDS[0]));
  const [configText, setConfigText] = useState(() => JSON.stringify(SEEDS[0].config, null, 1));
  const [configError, setConfigError] = useState('');
  const [valuesText, setValuesText] = useState('');
  const [mode, setMode] = useState<'example' | 'stress' | 'custom'>('example');
  const [sizeKey, setSizeKey] = useState('16x20');
  const [framed, setFramed] = useState(true);
  const [preview, setPreview] = useState<{ svg?: string; issues: Issue[]; error?: string }>({ issues: [] });
  const [catalog, setCatalog] = useState<CatalogDesign[] | null>(null);
  const [ops, setOps] = useState<OpsCatalog | null>(null);
  const [server, setServer] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [offsite, setOffsite] = useState(false);
  const [orderRef, setOrderRef] = useState({ channel: 'website', ref: '' });
  const [proof, setProof] = useState<{ path: string; sha256: string; link: string; texts?: { field: string | null; text: string; scale: number }[] } | null>(null);

  const engine = engineByRef(record.engine);
  const line = lineById(record.line);
  const schema = useMemo(() => (engine ? engine.schema(record.config) : []), [engine, record.config]);

  function load(seed: DesignRecord) {
    setRecord(structuredClone(seed));
    setConfigText(JSON.stringify(seed.config, null, 1));
    setConfigError(''); setMode('example'); setProof(null); setServer('');
  }

  function editConfig(text: string) {
    setConfigText(text);
    try { setRecord((r) => ({ ...r, config: JSON.parse(text) })); setConfigError(''); } catch (e) { setConfigError((e as Error).message); }
  }

  const values: { ok: true; value: Values } | { ok: false; text: string } = useMemo(() => {
    if (mode === 'example') return { ok: true, value: exampleValues(schema) };
    if (mode === 'stress') return engine ? { ok: true, value: stressValues(record) } : { ok: false, text: 'unknown engine' };
    try {
      const n = normalizeValues(schema, JSON.parse(valuesText || '{}'));
      return n.ok ? n : { ok: false, text: n.errors.map((e) => errorMessage(schema, e)).join(' · ') };
    } catch (e) { return { ok: false, text: (e as Error).message }; }
  }, [mode, schema, valuesText, record, engine]);

  // Live preview: same engine, same fonts, same Scene the print PDF is written from.
  useEffect(() => {
    let live = true;
    (async () => {
      if (!engine || !line) return setPreview({ issues: [], error: 'Choose a known engine and product line.' });
      const size = line.sizes.find((s) => s.size === sizeKey) ?? line.sizes[0];
      if (!values.ok) return setPreview({ issues: [], error: values.text });
      const fonts = await fontsFor(engine.fonts(record.config));
      const r = engine.render(record.config, values.value, { trimMm: size.trimMm, fonts, assets: libraryFromRows(ops?.assets as never), clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
      if (!live) return;
      const scene = r.ok ? r.scene : r.scene;
      setPreview({ svg: scene ? (framed ? frontMockup(scene, { w: 1000, h: 800 }) : renderSceneSvg(scene)) : undefined, issues: r.ok ? [] : r.issues });
    })().catch((e) => live && setPreview({ issues: [], error: `Preview unavailable: ${(e as Error).message}` }));
    return () => { live = false; };
  }, [engine, line, record.config, values, sizeKey, framed, ops?.assets]);

  const problems = useMemo(() => {
    try { return engine && line ? recordProblems(record, {}, { slugs: new Set(catalog?.filter((d) => d.slug !== record.slug).map((d) => d.slug)) }) : ['unknown engine or product line']; } catch (e) { return [(e as Error).message]; }
  }, [record, engine, line, catalog]);
  const listing = useMemo(() => {
    if (!engine || !line) return null;
    try { return generateListing({ title: record.title, brief: record.listing, fields: schema, line, offeredSizes: record.offers.filter((o) => o.offered).map((o) => o.size) }); } catch { return null; }
  }, [engine, line, record, schema]);

  async function refresh() {
    try { const c = await studio<{ designs: CatalogDesign[] } & OpsCatalog>(token, { action: 'catalog' }); setCatalog(c.designs); setOps(c); } catch (e) { setServer(`Catalog unavailable (${(e as Error).message}). Is studio-admin deployed?`); }
  }
  useEffect(() => { void refresh(); }, []);

  const call = useCallback((body: Record<string, unknown>) => studio(token, body), [token]);
  async function act(body: Record<string, unknown>, done: (r: Record<string, unknown>) => string) {
    setBusy(true); setServer('');
    try { setServer(done(await studio(token, body))); await refresh(); } catch (e) {
      const data = (e as { data?: Record<string, unknown> }).data;
      setServer(`Refused: ${(e as Error).message}${data?.code ? ` (${String(data.code)})` : ''}${data?.problems ? ` · ${JSON.stringify(data.problems)}` : ''}`);
    } finally { setBusy(false); }
  }

  const saved = catalog?.find((d) => d.slug === record.slug);
  const latest = saved?.versions.at(-1);
  const setOffer = (i: number, patch: Partial<DesignRecord['offers'][number]>) => setRecord((r) => ({ ...r, offers: r.offers.map((o, j) => (j === i ? { ...o, ...patch } : o)) }));

  return (
    <div className="mt-6 space-y-8">
      <p className="max-w-3xl text-soft">
        Pick an engine, configure the design, check the preview and margins, then save, approve and provision. New products start
        inactive with Gelato mappings disabled. Etsy listings are created as drafts only, after you approve each batch (docs/shop/PRODUCT_STUDIO.md).
        {!owner && ' You have read-only access: saving and approving need the owner role.'}
      </p>

      <section className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Start from
          <select className={adminInput} value={record.slug} onChange={(e) => { const s = SEEDS.find((x) => x.slug === e.target.value); if (s) load(s); }}>
            {!SEEDS.some((s) => s.slug === record.slug) && <option value={record.slug}>{record.slug} (editing)</option>}
            {SEEDS.map((s) => <option key={s.slug} value={s.slug}>{s.title}</option>)}
          </select>
        </label>
        <label className="text-sm">Engine
          <select className={adminInput} value={record.engine} onChange={(e) => setRecord({ ...record, engine: e.target.value })}>
            {ENGINES.map((e) => <option key={e.ref} value={e.ref}>{e.label} ({e.ref})</option>)}
          </select>
        </label>
        <label className="text-sm">Product line
          <select className={adminInput} value={record.line} onChange={(e) => setRecord({ ...record, line: e.target.value })}>
            {PRODUCT_LINES.filter((l) => l.forNewDesigns || l.id === record.line).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <label className="text-sm">Title<input className={adminInput} value={record.title} onChange={(e) => setRecord({ ...record, title: e.target.value })} /></label>
        <label className="text-sm">Slug (permanent once saved)<input className={adminInput} value={record.slug} onChange={(e) => setRecord({ ...record, slug: e.target.value.toLowerCase() })} /></label>
        <label className="text-sm">SKU code (permanent)<input className={adminInput} maxLength={8} value={record.skuCode} onChange={(e) => setRecord({ ...record, skuCode: e.target.value.toUpperCase() })} /></label>
      </section>
      {engine && <p className="text-sm text-soft">{engine.summary}</p>}

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-xl font-semibold">Design config</h2>
          <p className="text-sm text-soft">Fields, typography (licensed fonts only), palette and composition. Changing it creates a new version on save; approved versions never change.</p>
          <textarea aria-label="Design config JSON" className={`${adminInput} h-[28rem] font-mono text-[0.8rem]`} value={configText} onChange={(e) => editConfig(e.target.value)} spellCheck={false} />
          {configError && <p role="alert" className="text-sm">JSON error: {configError}</p>}
        </div>
        <div className="space-y-3">
          <h2 className="text-xl font-semibold">Live preview</h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <select aria-label="Preview size" className={adminInput + ' w-auto'} value={sizeKey} onChange={(e) => setSizeKey(e.target.value)}>
              {line?.sizes.map((s) => <option key={s.size} value={s.size}>{s.label}</option>)}
            </select>
            <select aria-label="Preview values" className={adminInput + ' w-auto'} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="example">Example values</option>
              <option value="stress">Longest allowed input</option>
              <option value="custom">Custom values</option>
            </select>
            <label className="flex items-center gap-2"><input type="checkbox" checked={framed} onChange={(e) => setFramed(e.target.checked)} /> In frame</label>
          </div>
          {mode === 'custom' && <textarea aria-label="Custom values JSON" className={`${adminInput} h-28 font-mono text-[0.8rem]`} placeholder={JSON.stringify(exampleValues(schema))} value={valuesText} onChange={(e) => setValuesText(e.target.value)} />}
          {preview.svg && <div className="border border-rule bg-paper [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: preview.svg }} />}
          {preview.error && <p role="status" className="text-sm">{preview.error}</p>}
          {!!preview.issues.length && <ul className="list-disc pl-5 text-sm" role="alert">{preview.issues.map((i, k) => <li key={k}>{issueText(i)}</li>)}</ul>}
          {!preview.issues.length && preview.svg && <p className="text-sm text-soft">Renders cleanly at this size. Approval re-checks every offered size, the long-input stress case and the PDF itself.</p>}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Sizes and margins</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offsite} onChange={(e) => setOffsite(e.target.checked)} /> Etsy with Offsite Ads (15%)</label>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>Offer</th><th>Size</th><th>Cost + ship</th><th>Website</th><th>Margin</th><th>Etsy</th><th>Margin</th></tr></thead>
            <tbody>
              {record.offers.map((o, i) => {
                const s = line?.sizes.find((x) => x.size === o.size);
                if (!s) return <tr key={o.size}><td colSpan={7}>Unknown size {o.size}</td></tr>;
                const w = websiteMargin(o.priceCents, s), e = etsyMargin(o.etsyPriceCents, s, offsite);
                const flag = (m: number) => (m < 0.15 ? ' below floor' : m < 0.3 ? ' under target' : '');
                return (
                  <tr key={o.size} className="border-t border-rule">
                    <td><input type="checkbox" aria-label={`Offer ${s.label}`} checked={o.offered} onChange={(ev) => setOffer(i, { offered: ev.target.checked })} /></td>
                    <td>{s.label}</td>
                    <td>{money(s.productCents + s.shippingCents)}</td>
                    <td><input aria-label={`Website price ${s.label}`} className="w-24 border border-rule px-1" type="number" step="1" value={o.priceCents / 100} onChange={(ev) => setOffer(i, { priceCents: Math.round(Number(ev.target.value) * 100) })} />
                      <button className="ml-1 underline" onClick={() => setOffer(i, { priceCents: suggestPrice(s, 'website') })}>suggest</button></td>
                    <td>{pct(w.margin)}{flag(w.margin)}</td>
                    <td><input aria-label={`Etsy price ${s.label}`} className="w-24 border border-rule px-1" type="number" step="1" value={o.etsyPriceCents / 100} onChange={(ev) => setOffer(i, { etsyPriceCents: Math.round(Number(ev.target.value) * 100) })} />
                      <button className="ml-1 underline" onClick={() => setOffer(i, { etsyPriceCents: suggestPrice(s, 'etsy') })}>suggest</button></td>
                    <td>{pct(e.margin)}{flag(e.margin)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-soft">Costs: {line?.verified}. Refresh Gelato quotes before launch; saving refuses any offered price below the 15% floor on either channel.</p>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Listing copy</h2>
          {listing ? <>
            <p className="text-sm"><strong>Etsy title</strong> ({listing.etsyTitle.length}/140): {listing.etsyTitle}</p>
            <p className="text-sm"><strong>Tags</strong> ({listing.tags.length}/13): {listing.tags.join(' · ')}</p>
            <p className="text-sm"><strong>SEO title</strong>: {listing.seoTitle}</p>
            <details><summary className="cursor-pointer text-sm">Description</summary><pre className="whitespace-pre-wrap text-sm">{listing.description}</pre></details>
            {schema.length > 0 && <details><summary className="cursor-pointer text-sm">Etsy personalization box</summary><pre className="whitespace-pre-wrap text-sm">{etsyInstructions(schema)}</pre></details>}
          </> : <p className="text-sm">Listing copy unavailable for this config.</p>}
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Checks</h2>
          {[...problems, ...(listing?.problems ?? [])].length
            ? <ul className="list-disc pl-5 text-sm">{[...problems, ...(listing?.problems ?? [])].map((p) => <li key={p}>{p}</li>)}</ul>
            : <p className="text-sm">No problems found. The server re-checks on save and approval.</p>}
        </div>
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Save, approve, provision</h2>
        <p className="text-sm text-soft">
          {saved ? `Saved: ${saved.status}, ${saved.versions.length} version(s), live version ${saved.live_version ?? 'none'}.` : 'Not saved yet.'}
        </p>
        <div className="flex flex-wrap gap-3">
          <button className={button} disabled={!owner || busy || !!configError} onClick={() => act({ action: 'save', design: record }, (r) => `Saved version ${String(r.version ?? '')}${r.created === false ? ' (config unchanged, same version)' : ''}.`)}>Save draft</button>
          <button className={quiet} disabled={!owner || busy || !latest || !!latest.approved_at} onClick={() => act({ action: 'approve', slug: record.slug, version: latest!.version }, () => `Version ${latest!.version} approved; print files stored privately.`)}>Approve v{latest?.version ?? '–'}</button>
          <button className={quiet} disabled={!owner || busy || !latest?.approved_at || saved?.live_version === latest?.version} onClick={() => act({ action: 'go-live', slug: record.slug, version: latest!.version }, () => 'Live version set. Sales are still off.')}>Make v{latest?.version ?? '–'} live</button>
          <button className={quiet} disabled={!owner || busy || saved?.live_version == null} onClick={() => act({ action: 'provision', slug: record.slug }, () => 'Inactive product and disabled variants created. Enable sales in Products & stock after a test draft.')}>Provision (inactive)</button>
        </div>
        {server && <p role="status" className="rounded-[3px] bg-band p-3 text-sm">{server}</p>}
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Personalized order: proof and Gelato draft</h2>
        <p className="text-sm text-soft">Renders the buyer's file from the order's design version, for you to read and approve. A Gelato order is only ever a draft, created once per order line.</p>
        <div className="flex flex-wrap gap-3">
          <select aria-label="Channel" className={adminInput + ' w-auto'} value={orderRef.channel} onChange={(e) => setOrderRef({ ...orderRef, channel: e.target.value })}>
            <option value="website">Website order line</option><option value="etsy">Etsy receipt line</option><option value="sample">Sample</option>
          </select>
          <input aria-label="Order line reference" className={adminInput + ' w-64'} placeholder="order line id" value={orderRef.ref} onChange={(e) => setOrderRef({ ...orderRef, ref: e.target.value.trim().toLowerCase() })} />
          <button className={quiet} disabled={!owner || busy || !orderRef.ref} onClick={() => act({ action: 'proof', channel: orderRef.channel, externalRef: orderRef.ref }, (r) => { setProof(r as never); return 'Proof rendered. Read every name before approving.'; })}>Render proof</button>
        </div>
        {proof && <div className="space-y-2 text-sm">
          <p><a className="text-link" href={proof.link} target="_blank" rel="noopener">Open proof PDF</a> (link expires in 10 minutes) · sha {proof.sha256.slice(0, 12)}</p>
          {proof.texts && <ul className="list-disc pl-5">{proof.texts.filter((t) => t.field).map((t, i) => <li key={i}><strong>{t.text}</strong> ({t.field}{t.scale < 1 ? `, shrunk to ${Math.round(t.scale * 100)}%` : ''})</li>)}</ul>}
          <div className="flex flex-wrap gap-3">
            <button className={quiet} disabled={!owner || busy} onClick={() => act({ action: 'approve-proof', path: proof.path, sha256: proof.sha256 }, () => 'Proof approved.')}>Approve proof</button>
            <button className={button} disabled={!owner || busy} onClick={() => act({ action: 'draft', channel: orderRef.channel, externalRef: orderRef.ref }, (r) => `Gelato: ${String(r.state)}${r.gelatoOrderId ? ` (${String(r.gelatoOrderId)})` : ''}. Drafts are unpaid until confirmed in Gelato.`)}>Create Gelato draft</button>
          </div>
        </div>}
      </section>

      <StudioOps owner={owner} busy={busy} record={record} liveVersion={saved?.live_version ?? null} versions={saved?.versions ?? []} catalog={ops} act={act} call={call} refresh={refresh} say={setServer} />

      <section className="space-y-2 border-t border-rule pt-6 text-sm">
        <h2 className="text-xl font-semibold">Existing products (unchanged)</h2>
        <p className="text-soft">These keep their own tools and order flows until each is migrated onto a studio engine.</p>
        <ul className="list-disc pl-5">
          {LEGACY_ENGINES.map((l) => <li key={l.id}>{l.label}{l.admin && <> · <a className="text-link" href={l.admin}>open</a></>}</li>)}
        </ul>
        <p><a className="text-link" href="/admin/etsy">Etsy connection</a> · Existing Etsy listings are never touched by the Studio.</p>
      </section>
    </div>
  );
}
