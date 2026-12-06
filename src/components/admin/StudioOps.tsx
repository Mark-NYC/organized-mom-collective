/**
 * Product Studio launch steps after approval (owner): listing images, Etsy draft batches, Etsy order import,
 * sample orders, the asset registry and the price audit. Every button is one studio-admin action; the server
 * enforces every gate again. Nothing here publishes a listing, turns on sales or pays for a Gelato order.
 */
import { useState } from 'react';
import { adminInput } from './AdminGate';
import { engineByRef } from '../../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../../supabase/functions/_shared/studio/products';
import { loadStudioFonts, type FontKey, type FontSet } from '../../../supabase/functions/_shared/studio/fonts';
import { exampleValues } from '../../../supabase/functions/_shared/studio/personalization';
import { closeupMockup, finishMockup, FORMATS, frontMockup, personalizationMockup, sizeComparisonMockup } from '../../../supabase/functions/_shared/studio/mockups';
import type { DesignRecord } from '../../../supabase/functions/_shared/studio/design';
import type { Scene } from '../../../supabase/functions/_shared/studio/scene';
import StudioProduct from '../shop/StudioProduct';

export interface OpsCatalog {
  assets: { kind: string; key: string; license_kind: string; license_source: string; licensed_uses: string[]; approved_at: string | null; retired_at: string | null }[];
  etsy: { configured: boolean; settings: { template_listing_id: string | null; template_read_at: string | null } | null; listings: { design_slug: string; version: number; listing_id: string | null; state: string; step: string | null; error_code: string | null }[]; batches: { id: string; items: { slug: string; version: number }[]; approved_at: string | null }[] };
  images: { design_slug: string; version: number; rank: number; kind: string }[];
  etsyOrders: { transaction_id: string; design_slug: string; product_slug: string | null; status: string; problems: string[] }[];
  samples: { id: string; design_slug: string; size: string; created_at: string }[];
}

const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-paper disabled:opacity-40';
const quiet = 'min-h-11 rounded-[3px] border border-rule-strong px-4 disabled:opacity-40';

const fontCache: FontSet = {};
async function fonts(keys: FontKey[]) {
  const missing = keys.filter((k) => !fontCache[k]);
  if (missing.length) {
    const { default: fontkit } = await import('@pdf-lib/fontkit');
    Object.assign(fontCache, await loadStudioFonts(fontkit as never, async (f) => new Uint8Array(await (await fetch(f)).arrayBuffer()), missing));
  }
  return fontCache;
}

/** SVG (paths only, no fonts) → PNG at its own pixel size, as base64. */
async function pngBase64(svg: string, w: number, h: number): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!; g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  } finally { URL.revokeObjectURL(url); }
}

/** The listing image set for one design version: exact renders of its example values (never a customer's data). */
async function listingImages(d: DesignRecord) {
  const engine = engineByRef(d.engine)!, line = lineById(d.line)!;
  const f = await fonts([...engine.fonts(d.config), 'montserrat-400' as FontKey]);
  const label = f['montserrat-400' as FontKey]!;
  const offered = line.sizes.filter((s) => d.offers.some((o) => o.offered && o.size === s.size));
  const scenes = new Map<string, Scene>();
  for (const s of offered) {
    const r = engine.render(d.config, exampleValues(engine.schema(d.config)), { trimMm: s.trimMm, fonts: f, assets: {}, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
    if (!r.ok || !r.scene) throw new Error(`render_failed_${s.size}`);
    scenes.set(s.size, r.scene);
  }
  const hero = scenes.get('18x24') ?? scenes.get(offered.at(-1)!.size)!;
  const schema = engine.schema(d.config);
  const set: { kind: string; alt: string; svg: string }[] = [
    { kind: 'hero', alt: `${d.title} framed print in a natural wood frame, shown with example text`, svg: frontMockup(hero, FORMATS.etsy) },
    { kind: 'closeup', alt: `Close-up of the natural wood frame corner on the ${d.title} print`, svg: closeupMockup(hero, FORMATS.etsy, label) },
    { kind: 'size', alt: `${d.title} available sizes shown to scale`, svg: sizeComparisonMockup((s) => scenes.get(s.size)!, offered, label) },
    { kind: 'finish', alt: `${d.title} natural wood frame finish`, svg: finishMockup(hero, line, label) },
    ...(schema.length ? [{ kind: 'personalization', alt: `What you can personalize on the ${d.title} print`, svg: personalizationMockup(hero, schema, label) }] : []),
  ];
  return Promise.all(set.map(async (x, i) => ({ rank: i + 1, kind: x.kind, alt: x.alt, base64: await pngBase64(x.svg, FORMATS.etsy.w, FORMATS.etsy.h) })));
}

export default function StudioOps({ owner, busy, record, liveVersion, catalog, act, say }: {
  owner: boolean; busy: boolean; record: DesignRecord; liveVersion: number | null; catalog: OpsCatalog | null;
  act(body: Record<string, unknown>, done: (r: Record<string, unknown>) => string): Promise<void>;
  say(message: string): void;
}) {
  const [sample, setSample] = useState({ size: record.offers.find((o) => o.offered)?.size ?? '16x20', values: '', recipient: '{"firstName":"","lastName":"","addressLine1":"","city":"","state":"","postCode":"","country":"US","email":""}' });
  const [templateId, setTemplateId] = useState('');
  const [plans, setPlans] = useState<unknown>(null);
  const [batchId, setBatchId] = useState('');
  const [audit, setAudit] = useState<{ slug: string; label: string; status: string; website: { margin: number } | null; etsy: { margin: number; withAds: number } | null }[] | null>(null);
  const [asset, setAsset] = useState({ kind: 'artwork', key: '', mediaType: 'image/svg+xml', license: '{"kind":"licensed","source":"","proof":"","uses":["print","listing","website"]}', meta: '{"viewBox":{"w":100,"h":100},"rule":"nonzero"}' });
  const [file, setFile] = useState<File | null>(null);
  const [customer, setCustomer] = useState(false);
  const live = liveVersion != null;
  const images = catalog?.images.filter((i) => i.design_slug === record.slug && i.version === liveVersion) ?? [];
  const etsyRow = catalog?.etsy.listings.find((l) => l.design_slug === record.slug && l.version === liveVersion);
  const pct = (m: number) => `${(m * 100).toFixed(1)}%`;

  return (
    <>
      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Customer view</h2>
        <p className="text-sm text-soft">The exact page buyers get at /personalized/{record.slug} once sales are on. Checkout is off here.</p>
        <button className={quiet} onClick={() => setCustomer(!customer)}>{customer ? 'Hide' : 'Show'} customer view</button>
        {customer && <div className="rounded-[3px] border border-rule p-4"><StudioProduct checkout={false} design={{ slug: record.slug, title: record.title, collection: record.collection, engine: record.engine, line: record.line, design_version: `${record.slug}@${liveVersion ?? 0}`, config_sha256: '', config: record.config, story: record.listing.story, listing: record.listing, sizes: record.offers.filter((o) => o.offered).map((o) => ({ size: o.size, variant_key: `wood-${o.size}`, price_cents: o.priceCents })) }} /></div>}
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Sample order (your own test print)</h2>
        <p className="text-sm text-soft">Creates a sample line for the live version. Then render its proof above (channel Sample), approve it, and create the Gelato draft. Gelato drafts are unpaid; cancel it in Gelato after checking.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-sm">Size<select className={adminInput} value={sample.size} onChange={(e) => setSample({ ...sample, size: e.target.value })}>{record.offers.filter((o) => o.offered).map((o) => <option key={o.size}>{o.size}</option>)}</select></label>
          <label className="text-sm sm:col-span-2">Values (JSON; empty = example values)<input className={adminInput} value={sample.values} onChange={(e) => setSample({ ...sample, values: e.target.value })} /></label>
          <label className="text-sm sm:col-span-3">Ship to (JSON, US only)<input className={adminInput} value={sample.recipient} onChange={(e) => setSample({ ...sample, recipient: e.target.value })} /></label>
        </div>
        <button className={quiet} disabled={!owner || busy || !live} onClick={() => {
          let values: unknown, recipient: unknown;
          try { values = sample.values ? JSON.parse(sample.values) : exampleValues(engineByRef(record.engine)!.schema(record.config)); recipient = JSON.parse(sample.recipient); } catch { return; }
          void act({ action: 'sample-create', slug: record.slug, size: sample.size, values, recipient }, (r) => `Sample line ${String(r.externalRef)} created. Use it in the proof section with channel Sample.`);
        }}>Create sample line</button>
        {!!catalog?.samples.length && <p className="text-sm text-soft">Recent: {catalog.samples.filter((s) => s.design_slug === record.slug).map((s) => `${s.id} (${s.size})`).join(', ') || 'none for this design'}</p>}
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Etsy: listing images and draft</h2>
        <p className="text-sm text-soft">Drafts only. A batch is proposed (you see exactly what will be sent), then approved by you as a separate step, then run. Publishing stays a manual act in Etsy.</p>
        <div className="flex flex-wrap items-end gap-3">
          <button className={quiet} disabled={!owner || busy || !live || images.length > 0} onClick={() => void (async () => {
            try { const imgs = await listingImages(record); await act({ action: 'listing-images', slug: record.slug, version: liveVersion, images: imgs }, (r) => `Stored ${(r.stored as unknown[]).length} listing images.`); } catch (e) { say(`Listing images failed: ${(e as Error).message}`); }
          })()}>Render and store listing images{images.length ? ` (${images.length} stored)` : ''}</button>
          <label className="text-sm">Template listing id<input className={adminInput + ' w-44'} value={templateId} placeholder={catalog?.etsy.settings?.template_listing_id ?? 'an existing framed listing'} onChange={(e) => setTemplateId(e.target.value.trim())} /></label>
          <button className={quiet} disabled={!owner || busy || !/^\d+$/.test(templateId)} onClick={() => void act({ action: 'etsy-template', listingId: templateId }, () => 'Template read from Etsy.')}>Read template</button>
        </div>
        <div className="flex flex-wrap gap-3">
          <button className={quiet} disabled={!owner || busy || !live} onClick={() => void act({ action: 'etsy-batch-propose', items: [{ slug: record.slug, version: liveVersion }] }, (r) => { setPlans(r.plans); setBatchId(String(r.batchId)); return `Batch ${String(r.batchId)} proposed. Review the plan below, then approve.`; })}>Propose Etsy draft</button>
          <button className={button} disabled={!owner || busy || !batchId} onClick={() => void act({ action: 'etsy-batch-approve', batchId }, () => 'Batch approved by you.')}>Approve batch</button>
          <button className={quiet} disabled={!owner || busy || !batchId} onClick={() => void act({ action: 'etsy-batch-run', batchId }, (r) => `Etsy: ${JSON.stringify(r.items)}`)}>Create Etsy draft</button>
          <button className={quiet} disabled={!owner || busy} onClick={() => void act({ action: 'etsy-attach-monogram' }, () => 'Existing monogram Etsy listing connected.')}>Connect Etsy monogram</button>
          <button className={quiet} disabled={!owner || busy} onClick={() => void act({ action: 'etsy-import' }, (r) => `Imported ${String(r.inserted)} new line(s), ${String(r.review)} for review, ${String(r.duplicates)} already imported.`)}>Import Etsy orders</button>
        </div>
        {etsyRow && <p className="text-sm">This version on Etsy: <strong>{etsyRow.state}</strong>{etsyRow.listing_id ? ` · listing ${etsyRow.listing_id}` : ''}{etsyRow.error_code ? ` · ${etsyRow.error_code}` : ''}</p>}
        {!!plans && <pre className="max-h-80 overflow-auto rounded-[3px] bg-[#f4f4f4] p-3 text-xs">{JSON.stringify(plans, null, 1)}</pre>}
        {!!catalog?.etsyOrders.length && <ul className="list-disc pl-5 text-sm">{catalog.etsyOrders.map((o) => <li key={o.transaction_id}>{o.transaction_id}: {o.product_slug ?? o.design_slug} · {o.status}{o.problems.length ? ` · ${o.problems.join('; ')}` : ''}</li>)}</ul>}
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Asset registry</h2>
        <p className="text-sm text-soft">Licensed artwork, frame mockups and lifestyle photos, each with its license and the uses it allows. Files are pinned by SHA-256 and never overwritten; an asset is usable only after you approve it.</p>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-sm">Kind<select className={adminInput} value={asset.kind} onChange={(e) => setAsset({ ...asset, kind: e.target.value })}><option value="artwork">artwork</option><option value="frame_mockup">frame_mockup</option><option value="lifestyle_photo">lifestyle_photo</option></select></label>
          <label className="text-sm">Key<input className={adminInput} value={asset.key} placeholder="birth-flower/january" onChange={(e) => setAsset({ ...asset, key: e.target.value.trim() })} /></label>
          <label className="text-sm">Media type<input className={adminInput} value={asset.mediaType} onChange={(e) => setAsset({ ...asset, mediaType: e.target.value.trim() })} /></label>
          <label className="text-sm">File<input type="file" className={adminInput} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <label className="text-sm sm:col-span-2">License (JSON)<input className={adminInput} value={asset.license} onChange={(e) => setAsset({ ...asset, license: e.target.value })} /></label>
          <label className="text-sm sm:col-span-2">Meta (JSON)<input className={adminInput} value={asset.meta} onChange={(e) => setAsset({ ...asset, meta: e.target.value })} /></label>
        </div>
        <button className={quiet} disabled={!owner || busy || !file || !asset.key} onClick={() => void (async () => {
          const bytes = new Uint8Array(await file!.arrayBuffer());
          let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          let license: unknown, meta: unknown; try { license = JSON.parse(asset.license); meta = JSON.parse(asset.meta); } catch { return; }
          await act({ action: 'asset-register', registration: { kind: asset.kind, key: asset.key, mediaType: asset.mediaType, license, meta }, file: btoa(s) }, () => 'Registered. Approve it below once the license is checked.');
        })()}>Register asset</button>
        <ul className="space-y-1 text-sm">
          {catalog?.assets.map((a) => (
            <li key={`${a.kind}/${a.key}`}>{a.kind} · <strong>{a.key}</strong> · {a.license_kind}: {a.license_source} · {a.licensed_uses.join(', ')} · {a.retired_at ? 'retired' : a.approved_at ? 'approved' : 'pending'}
              {!a.approved_at && !a.retired_at && <button className="text-link ml-2" disabled={!owner || busy} onClick={() => void act({ action: 'asset-approve', kind: a.kind, key: a.key }, () => 'Asset approved.')}>approve</button>}
              {!a.retired_at && a.kind !== 'font' && <button className="text-link ml-2" disabled={!owner || busy} onClick={() => void act({ action: 'asset-retire', kind: a.kind, key: a.key }, () => 'Asset retired.')}>retire</button>}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 border-t border-rule pt-6">
        <h2 className="text-xl font-semibold">Price audit</h2>
        <p className="text-sm text-soft">Every framed product against the policy: 30% target, 15% floor on the website and on Etsy with Offsite Ads. Report only; no price changes.</p>
        <button className={quiet} disabled={busy} onClick={() => void act({ action: 'price-audit' }, (r) => { setAudit(r.report as never); return 'Audit done.'; })}>Run price audit</button>
        {audit && <table className="w-full text-sm"><thead><tr className="text-left"><th>Product</th><th>Variant</th><th>Status</th><th>Website</th><th>Etsy (with ads)</th></tr></thead>
          <tbody>{audit.map((a, i) => <tr key={i} className={a.status === 'below_floor' ? 'text-[#8a2f1d]' : ''}><td>{a.slug}</td><td>{a.label}</td><td>{a.status.replace('_', ' ')}</td><td>{a.website ? pct(a.website.margin) : '–'}</td><td>{a.etsy ? `${pct(a.etsy.margin)} (${pct(a.etsy.withAds)})` : '–'}</td></tr>)}</tbody></table>}
      </section>
    </>
  );
}
