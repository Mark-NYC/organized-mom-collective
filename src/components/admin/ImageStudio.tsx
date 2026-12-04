/**
 * Gemini Listing Image Studio, inside Product Studio (docs/shop/PRODUCT_STUDIO.md → Listing images).
 *
 * For the approved version on screen: exact references from the print renderer (download), ten tailored Gemini
 * prompts (copy), single or bulk upload of what Gemini made, automatic Etsy / website / Pinterest derivatives, a
 * side-by-side review against the references with the full checklist, approval, replacement and ordering.
 * Gemini images are for listings only: print files never come from here.
 */
import { useEffect, useMemo, useState } from 'react';
import { adminInput } from './AdminGate';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase-config';
import { engineByRef } from '../../../supabase/functions/_shared/studio/engines';
import { lineById } from '../../../supabase/functions/_shared/studio/products';
import { loadStudioFonts, type FontKey, type FontSet } from '../../../supabase/functions/_shared/studio/fonts';
import { exampleValues, type Values } from '../../../supabase/functions/_shared/studio/personalization';
import { renderSceneSvg } from '../../../supabase/functions/_shared/studio/render';
import { closeupMockup, FORMATS, frontMockup, sizeComparisonMockup } from '../../../supabase/functions/_shared/studio/mockups';
import { libraryFromRows } from '../../../supabase/functions/_shared/studio/registry';
import { configHash, type DesignRecord } from '../../../supabase/functions/_shared/studio/design';
import { checklistFor, DERIVATIVES, ETSY_SOFT_MAX_BYTES, GEMINI_SLOTS, heroSizeOf, imagePlan, MASTER, MEDIA_PUBLIC_BUCKET, mediaStatus, REAL_PHOTO, SAFE_SQUARE,
  type ImagePlan, type MediaRow, type PartCheck, type SlotId } from '../../../supabase/functions/_shared/studio/image-plan';
import type { Scene } from '../../../supabase/functions/_shared/studio/scene';

export interface MediaCatalogRow extends MediaRow {
  design_slug: string; version: number; alt_text: string; prompt_sha256: string | null; plan_version: string | null;
  review_note: string | null; created_at: string; public_web?: string | null; public_pin?: string | null;
  checks: { ok?: boolean; parts?: PartCheck[] };
}
type Call = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;

const button = 'min-h-11 rounded-[3px] bg-ink px-4 text-paper disabled:opacity-40';
const quiet = 'min-h-11 rounded-[3px] border border-rule-strong px-4 disabled:opacity-40';
const chip = (s: string) => `rounded-[3px] px-2 py-0.5 text-xs ${s === 'approved' ? 'bg-[#e4eedc]' : s === 'pending' ? 'bg-[#f6ecd2]' : s === 'rejected' ? 'bg-[#f3dcd6]' : 'bg-[#eeeeee]'}`;

const fontCache: FontSet = {};
async function fonts(keys: FontKey[]) {
  const missing = keys.filter((k) => !fontCache[k]);
  if (missing.length) {
    const { default: fontkit } = await import('@pdf-lib/fontkit');
    Object.assign(fontCache, await loadStudioFonts(fontkit as never, async (f) => new Uint8Array(await (await fetch(f)).arrayBuffer()), missing));
  }
  return fontCache;
}
async function sha256(text: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function svgCanvas(svg: string, w: number, h: number, bg = '#ffffff') {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!; g.fillStyle = bg; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('encode_failed'))), type, q));
/** JPEG at the highest quality that fits the target size (never below 0.72: sharpness beats bytes). */
async function jpegUnder(c: HTMLCanvasElement, target: number) {
  let q = 0.92, b = await toBlob(c, 'image/jpeg', q);
  while (b.size > target && q > 0.72) { q -= 0.05; b = await toBlob(c, 'image/jpeg', q); }
  if (b.type !== 'image/jpeg') throw new Error('this browser cannot encode JPEG');
  return b;
}
function download(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let brandFont: Promise<void> | null = null;
const loadBrandFont = () => (brandFont ??= new FontFace('OMC Montserrat SemiBold', 'url(/fonts/house-rules/montserrat-600.ttf)').load().then((f) => { document.fonts.add(f); }));

/** The three derivatives, from a Gemini master (exact 5:4) or a real photo (centre-cropped to 5:4: crop only). */
async function derivatives(file: File, slot: SlotId, title: string) {
  const bmp = await createImageBitmap(file);
  const warnings: string[] = [];
  if (slot === 'real-photo') {
    if (bmp.width < REAL_PHOTO.minW || bmp.height < REAL_PHOTO.minH) throw new Error(`real photo must be at least ${REAL_PHOTO.minW} × ${REAL_PHOTO.minH} px`);
  } else {
    if (Math.abs(bmp.width / bmp.height - MASTER.aspect) > MASTER.aspect * MASTER.tolerance) throw new Error(`Gemini image must be landscape 5:4; this one is ${bmp.width} × ${bmp.height}. Ask Gemini for 5:4 again.`);
    if (bmp.width < MASTER.minW) throw new Error(`Gemini image must be at least ${MASTER.minW} px wide (got ${bmp.width})`);
  }
  // Source rectangle: the whole 5:4 master, or the largest centred 5:4 crop of a photo.
  let sw = bmp.width, sh = bmp.height;
  if (sw / sh > 1.25) sw = Math.round(sh * 1.25); else sh = Math.round(sw / 1.25);
  const sx = (bmp.width - sw) / 2, sy = (bmp.height - sh) / 2;
  const draw = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h); return c; };
  const etsy = await jpegUnder(draw(DERIVATIVES.etsy.w, DERIVATIVES.etsy.h), DERIVATIVES.etsy.targetBytes);
  if (etsy.size > ETSY_SOFT_MAX_BYTES) warnings.push(`Etsy file ${(etsy.size / 1e6).toFixed(2)} MB (over 1 MB)`);
  const website = await jpegUnder(draw(DERIVATIVES.website.w, DERIVATIVES.website.h), DERIVATIVES.website.targetBytes);
  // Pinterest 2:3: the safe centre square on top, a quiet cream band with the title below (PINTEREST_STRATEGY.md).
  await loadBrandFont();
  const pin = document.createElement('canvas'); pin.width = DERIVATIVES.pinterest.w; pin.height = DERIVATIVES.pinterest.h;
  const g = pin.getContext('2d')!;
  g.fillStyle = '#FBF7F1'; g.fillRect(0, 0, pin.width, pin.height);
  const k = sw / 3000;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, sx + SAFE_SQUARE.x * k, sy, SAFE_SQUARE.w * k, sh, 0, 0, 1000, 1000);
  g.fillStyle = '#D4DFC4'; g.fillRect(430, 1060, 140, 6);
  g.fillStyle = '#727272'; g.textAlign = 'center'; g.font = '32px "OMC Montserrat SemiBold"';
  g.fillText('PERSONALIZED FRAMED PRINT'.split('').join(' '), 500, 1130);
  g.fillStyle = '#545454';
  // The whole title on at most two lines: shrink the type rather than drop words.
  let size = 76, lines: string[] = [];
  for (; size >= 40; size -= 4) {
    g.font = `${size}px "OMC Montserrat SemiBold"`;
    lines = []; let cur = '';
    for (const w of title.split(' ')) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > 880 && cur) { lines.push(cur); cur = w; } else cur = t; }
    lines.push(cur);
    if (lines.length <= 2 && lines.every((l) => g.measureText(l).width <= 880)) break;
  }
  if (lines.length > 2) throw new Error('title too long for the Pinterest band; shorten the design title');
  lines.forEach((l, i) => g.fillText(l, 500, 1230 + i * Math.round(size * 1.1)));
  g.fillStyle = '#727272'; g.font = '26px "OMC Montserrat SemiBold"';
  g.fillText('ORGANIZED MOM COLLECTIVE'.split('').join(' '), 500, 1440);
  const pinterest = await jpegUnder(pin, DERIVATIVES.pinterest.targetBytes);
  return { master: file as Blob, masterType: file.type, etsy, website, pinterest, warnings };
}

/** Which slot a bulk-uploaded file belongs to: "03-…", "image 3", "hero", "real-photo"… */
export function slotFromName(name: string): SlotId | null {
  const n = name.toLowerCase();
  if (/real|photo-of|unedited/.test(n)) return 'real-photo';
  const byId = GEMINI_SLOTS.find((s) => n.includes(s)); if (byId) return byId;
  const m = n.match(/(?:^|[^0-9])(10|0?[1-9])(?:[^0-9]|$)/);
  return m ? GEMINI_SLOTS[Number(m[1]) - 1] ?? null : null;
}

interface Refs { plan: ImagePlan; files: Record<string, Blob>; urls: Record<string, string>; promptSha: Record<string, string> }

export default function ImageStudio({ owner, busy, record, versions, assets, media, call, act, refresh, say }: {
  owner: boolean; busy: boolean; record: DesignRecord;
  versions: { version: number; config_sha256: string; approved_at: string | null }[];
  assets: Parameters<typeof libraryFromRows>[0];
  media: MediaCatalogRow[];
  call: Call;
  act(body: Record<string, unknown>, done: (r: Record<string, unknown>) => string): Promise<void>;
  refresh(): Promise<void>;
  say(message: string): void;
}) {
  const [version, setVersion] = useState<number | null>(null);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [links, setLinks] = useState<Record<string, Record<string, string>>>({});
  const [reviews, setReviews] = useState<Record<string, Record<string, boolean>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<string[] | null>(null);
  const [working, setWorking] = useState('');
  const [open, setOpen] = useState<SlotId | null>('hero');

  // Images belong to the APPROVED version whose config is the one on screen.
  useEffect(() => { let live = true; configHash(record).then((h) => { if (live) setVersion(versions.find((v) => v.approved_at && v.config_sha256 === h)?.version ?? null); }); return () => { live = false; }; }, [record, versions]);
  const rows = useMemo(() => media.filter((m) => m.design_slug === record.slug && m.version === version), [media, record.slug, version]);
  const status = useMemo(() => mediaStatus(rows), [rows]);
  const approved = rows.filter((r) => r.status === 'approved').sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  useEffect(() => {
    if (version == null || !rows.length) return;
    call({ action: 'media-links', slug: record.slug, version }).then((r) => setLinks(r.links as never)).catch(() => {});
  }, [call, record.slug, version, rows.length, rows.map((r) => r.status).join()]);

  async function buildRefs() {
    setWorking('Rendering references…');
    try {
      const engine = engineByRef(record.engine)!, line = lineById(record.line)!;
      const f = await fonts([...engine.fonts(record.config), 'montserrat-400' as FontKey]);
      const library = libraryFromRows(assets);
      const schema = engine.schema(record.config);
      const examples = exampleValues(schema);
      const offered = line.sizes.filter((s) => record.offers.some((o) => o.offered && o.size === s.size));
      const render = (size: typeof offered[number], values: Values): Scene => {
        const r = engine.render(record.config, values, { trimMm: size.trimMm, fonts: f, assets: library, clearanceMm: line.clearanceMm, minCapHeightMm: line.minCapHeightMm });
        if (!r.ok || !r.scene) throw new Error(`render failed at ${size.size}: ${(r.ok ? [] : r.issues).map((i) => i.code).join(', ')}`);
        return r.scene;
      };
      const scenes = new Map(offered.map((s) => [s.size, render(s, examples)]));
      const hero = offered.find((s) => s.size === heroSizeOf(offered.map((x) => x.size)))!;
      const plan = imagePlan(record, schema, scenes.get(hero.size)!, examples);
      const heroScene = scenes.get(hero.size)!;
      const label = f['montserrat-400' as FontKey]!;
      const files: Record<string, Blob> = {};
      for (const r of plan.references) {
        const svg = r.id === 'artwork' ? renderSceneSvg(heroScene)
          : r.id === 'framed' ? frontMockup(heroScene, { w: r.px.w, h: r.px.h }, 0.82, '#ffffff')
          : r.id === 'frame-detail' ? closeupMockup(heroScene, FORMATS.etsy, label)
          : r.id === 'sizes' ? sizeComparisonMockup((s) => scenes.get(s.size)!, offered, label)
          : frontMockup(render(hero, r.values!), { w: r.px.w, h: r.px.h }, 0.82, '#ffffff');
        files[r.id] = await toBlob(await svgCanvas(svg, r.px.w, r.px.h), 'image/png');
      }
      const promptSha: Record<string, string> = {};
      for (const s of plan.slots) promptSha[s.slot] = await sha256(s.prompt);
      setRefs((old) => { Object.values(old?.urls ?? {}).forEach((u) => URL.revokeObjectURL(u)); return { plan, files, promptSha, urls: Object.fromEntries(Object.entries(files).map(([k, b]) => [k, URL.createObjectURL(b)])) }; });
      setWorking('');
    } catch (e) { setWorking(''); say(`References failed: ${(e as Error).message}`); }
  }

  async function upload(file: File, slot: SlotId) {
    if (!refs || version == null) throw new Error('render the references first');
    if (!(MASTER.types as readonly string[]).includes(file.type)) throw new Error(`${file.name}: PNG, JPEG or WebP only`);
    const parts = await derivatives(file, slot, record.title);
    const begin = await call({ action: 'media-begin', slug: record.slug, version, slot, masterType: parts.masterType });
    const uploads = begin.uploads as Record<'master' | 'etsy' | 'website' | 'pinterest', string>;
    for (const k of ['master', 'etsy', 'website', 'pinterest'] as const) {
      const res = await fetch(uploads[k], { method: 'PUT', headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'x-upsert': 'false', 'Content-Type': k === 'master' ? parts.masterType : 'image/jpeg' }, body: parts[k] });
      if (!res.ok) throw new Error(`${file.name}: upload of ${k} failed (${res.status})`);
    }
    const plan = slot === 'real-photo' ? null : refs.plan.slots.find((s) => s.slot === slot)!;
    const r = await call({ action: 'media-commit', id: begin.id, slug: record.slug, version, slot, masterType: parts.masterType, alt: plan?.alt ?? refs.plan.realPhoto.alt, promptSha256: slot === 'real-photo' ? undefined : refs.promptSha[slot] });
    return [...parts.warnings, ...((r.warnings as string[]) ?? [])];
  }

  async function uploadMany(files: File[], fixed?: SlotId) {
    const taken = new Set(rows.filter((r) => r.status === 'approved' || r.status === 'pending').map((r) => r.slot));
    const done: string[] = [];
    try {
      for (const file of files) {
        let slot = fixed ?? slotFromName(file.name);
        if (!slot) { slot = GEMINI_SLOTS.find((s) => !taken.has(s)) ?? null; }
        if (!slot) { done.push(`${file.name}: no free slot (name it 01–10, a slot name, or "real-photo")`); continue; }
        taken.add(slot);
        setWorking(`Uploading ${file.name} → ${slot}…`);
        try { const w = await upload(file, slot); done.push(`${file.name} → ${slot}${w.length ? ` (${w.join('; ')})` : ''}`); }
        catch (e) { const d = (e as { data?: { parts?: { problems: string[] }[] } }).data; done.push(`${file.name}: ${(e as Error).message}${d?.parts ? ` · ${d.parts.flatMap((p) => p.problems).join('; ')}` : ''}`); }
      }
    } finally { setWorking(''); say(done.join(' · ')); await refresh(); }
  }

  if (version == null) return (
    <section className="space-y-2 border-t border-rule pt-6">
      <h2 className="text-xl font-semibold">Listing images (Gemini)</h2>
      <p className="text-sm text-soft">Approve this exact configuration first. Listing images belong to one approved version, so the text and layout Gemini copies are the ones that print.</p>
    </section>
  );

  const slotRows = (slot: SlotId) => rows.filter((r) => r.slot === slot && r.status !== 'replaced').sort((a, b) => b.created_at.localeCompare(a.created_at));
  const publicUrl = (p?: string | null) => (p ? `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_PUBLIC_BUCKET}/${p}` : '');
  const cards: { slot: SlotId; title: string; purpose: string }[] = [
    ...(refs?.plan.slots ?? GEMINI_SLOTS.map((s) => ({ slot: s, title: s, purpose: '' }))).map((s) => ({ slot: s.slot as SlotId, title: s.title, purpose: s.purpose })),
    { slot: 'real-photo', title: 'Real photo of the actual print', purpose: 'Required by Etsy: one unedited photo of the item.' },
  ];
  const shown = order ?? approved.map((r) => r.id);

  return (
    <section className="space-y-4 border-t border-rule pt-6">
      <h2 className="text-xl font-semibold">Listing images (Gemini) · v{version}</h2>
      <p className="text-sm text-soft">Every customer-facing image comes from Gemini, checked against the exact print renders below; one real photo of your sample print is required for Etsy. Gemini images never become print files.</p>

      <div className="rounded-[3px] border border-rule p-3 text-sm">
        <p><strong>{status.approved}</strong> of {status.ofPlanned} approved · {rows.filter((r) => r.status === 'pending').length} waiting for review · Etsy draft {status.draftReady ? <strong>ready</strong> : 'not ready'} · publish {status.etsyReady ? <strong>ready</strong> : 'not ready'}</p>
        <div className="mt-2 flex flex-wrap gap-1">{[...GEMINI_SLOTS, 'real-photo' as const].map((s) => <span key={s} className={chip(status.bySlot[s].approved ? 'approved' : status.bySlot[s].pending ? 'pending' : 'missing')}>{s}</span>)}</div>
        {!!status.problems.length && <p className="mt-2 text-[#8a2f1d]">{status.problems.join(' · ')}</p>}
        {!!status.publishBlockers.length && <p className="mt-2">Before publishing in Etsy: {status.publishBlockers.join(' · ')}</p>}
        {!!status.warnings.length && <p className="mt-1 text-soft">{status.warnings.join(' · ')}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className={quiet} disabled={busy || !!working} onClick={() => void buildRefs()}>{refs ? 'Re-render references and prompts' : 'Render references and prompts'}</button>
        {refs && <button className={quiet} onClick={() => refs.plan.references.forEach((r) => download(refs.files[r.id], r.file))}>Download all references ({refs.plan.references.length})</button>}
        {refs && <label className="text-sm">Bulk upload (named 01–10 or by slot)<input type="file" multiple accept="image/png,image/jpeg,image/webp" className={adminInput} disabled={!!working} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void uploadMany(f); }} /></label>}
        {working && <span className="text-sm">{working}</span>}
      </div>

      {refs && (
        <div className="grid gap-3 sm:grid-cols-4">
          {refs.plan.references.map((r) => (
            <figure key={r.id} className="space-y-1 text-xs">
              <img src={refs.urls[r.id]} alt={r.title} className="w-full border border-rule bg-white" />
              <figcaption>{r.title}<br /><button className="text-link" onClick={() => download(refs.files[r.id], r.file)}>{r.file}</button></figcaption>
            </figure>
          ))}
        </div>
      )}

      {cards.map((c) => {
        const slotPlan = refs?.plan.slots.find((s) => s.slot === c.slot);
        const list = slotRows(c.slot);
        const st = status.bySlot[c.slot];
        return (
          <div key={c.slot} className="rounded-[3px] border border-rule">
            <button className="flex w-full items-center justify-between p-3 text-left" onClick={() => setOpen(open === c.slot ? null : c.slot)}>
              <span><strong>{slotPlan ? `${slotPlan.n}. ` : ''}{c.title}</strong> <span className="text-sm text-soft">{c.purpose}</span></span>
              <span className={chip(st.approved ? 'approved' : st.pending ? 'pending' : 'missing')}>{st.approved ? 'approved' : st.pending ? 'to review' : 'needed'}</span>
            </button>
            {open === c.slot && (
              <div className="space-y-3 border-t border-rule p-3">
                {slotPlan && <>
                  <div className="flex flex-wrap gap-2">
                    <button className={button} onClick={() => void navigator.clipboard.writeText(slotPlan.prompt).then(() => say(`Prompt ${slotPlan.n} copied. Attach: ${slotPlan.references.map((id) => refs!.plan.references.find((r) => r.id === id)!.file).join(', ')}`))}>Copy prompt</button>
                    {slotPlan.references.map((id) => { const r = refs!.plan.references.find((x) => x.id === id)!; return <button key={id} className={quiet} onClick={() => download(refs!.files[id], r.file)}>{r.title}</button>; })}
                  </div>
                  <textarea readOnly className={adminInput + ' h-40 font-mono text-xs'} value={slotPlan.prompt} />
                </>}
                {c.slot === 'real-photo' && <p className="text-sm">{refs?.plan.realPhoto.instructions ?? 'Render references first.'}</p>}
                <label className="text-sm">{list.length ? 'Upload a replacement' : 'Upload'} ({c.slot === 'real-photo' ? 'your photo' : 'Gemini 5:4 image'})
                  <input type="file" accept="image/png,image/jpeg,image/webp" className={adminInput} disabled={!refs || !!working} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void uploadMany(f, c.slot); }} /></label>
                {list.map((m) => {
                  const l = links[m.id];
                  const stale = m.prompt_sha256 && refs && refs.promptSha[m.slot] && refs.promptSha[m.slot] !== m.prompt_sha256;
                  const review = reviews[m.id] ?? {};
                  const checks = checklistFor(m.slot);
                  const warn = m.checks.parts?.flatMap((p) => p.warnings) ?? [];
                  return (
                    <div key={m.id} className="space-y-2 rounded-[3px] bg-[#f7f7f7] p-3">
                      <p className="text-sm"><span className={chip(m.status)}>{m.status}</span> {m.status === 'approved' && `#${m.rank} · `}{new Date(m.created_at).toLocaleString()}{stale ? ' · made from an older prompt' : ''}{m.review_note ? ` · ${m.review_note}` : ''}</p>
                      {!!warn.length && <p className="text-sm text-[#8a5a1d]">{warn.join(' · ')}</p>}
                      <div className="grid gap-2 sm:grid-cols-2">
                        <figure className="text-xs"><div className="relative">{l?.etsy ? <img src={l.etsy} alt={m.alt_text} className="w-full border border-rule" /> : <div className="aspect-[5/4] bg-[#eee]" />}
                          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-[10%] w-[80%] border-2 border-dashed border-white/80 mix-blend-difference" /></div>
                          <figcaption>Etsy 3000 × 2400 (dashed: thumbnail square) · <a className="text-link" href={l?.master} target="_blank" rel="noreferrer">master</a> · <a className="text-link" href={l?.pinterest} target="_blank" rel="noreferrer">Pinterest</a></figcaption></figure>
                        <figure className="text-xs">{refs ? <img src={refs.urls.framed} alt="Exact framed reference" className="w-full border border-rule bg-white" /> : <div className="aspect-square bg-[#eee]" />}
                          <figcaption>Exact reference (what prints)</figcaption></figure>
                      </div>
                      {m.status === 'pending' && owner && (
                        <div className="space-y-1">
                          {checks.map(([k, text]) => <label key={k} className="flex gap-2 text-sm"><input type="checkbox" checked={!!review[k]} onChange={(e) => setReviews({ ...reviews, [m.id]: { ...review, [k]: e.target.checked } })} />{text}</label>)}
                          <input className={adminInput} placeholder="Note (optional; shown in history)" value={notes[m.id] ?? ''} onChange={(e) => setNotes({ ...notes, [m.id]: e.target.value })} />
                          <div className="flex gap-2">
                            <button className={button} disabled={busy || !checks.every(([k]) => review[k])} onClick={() => void act({ action: 'media-review', id: m.id, decision: 'approve', review, note: notes[m.id] || null }, (r) => `Approved as image ${String(r.rank)}.`)}>Approve</button>
                            <button className={quiet} disabled={busy} onClick={() => void act({ action: 'media-review', id: m.id, decision: 'reject', review, note: notes[m.id] || null }, () => 'Rejected. Regenerate in Gemini and upload a replacement.')}>Reject</button>
                          </div>
                        </div>
                      )}
                      {m.status === 'approved' && m.public_web && <p className="text-xs">Public: <a className="text-link" href={publicUrl(m.public_web)} target="_blank" rel="noreferrer">website</a> · <a className="text-link" href={publicUrl(m.public_pin)} target="_blank" rel="noreferrer">Pinterest</a></p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {approved.length > 1 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Order (Etsy and website)</h3>
          <ol className="space-y-1 text-sm">
            {shown.map((id, i) => { const m = approved.find((x) => x.id === id); if (!m) return null; return (
              <li key={id} className="flex items-center gap-2">{i + 1}. {m.slot}
                <button className="text-link" disabled={i === 0} onClick={() => { const n = [...shown]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setOrder(n); }}>up</button>
                <button className="text-link" disabled={i === shown.length - 1} onClick={() => { const n = [...shown]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setOrder(n); }}>down</button>
              </li>); })}
          </ol>
          <button className={quiet} disabled={!owner || busy || !order} onClick={() => void act({ action: 'media-order', slug: record.slug, version, ids: shown }, () => { setOrder(null); return 'Order saved.'; })}>Save order</button>
        </div>
      )}
    </section>
  );
}
