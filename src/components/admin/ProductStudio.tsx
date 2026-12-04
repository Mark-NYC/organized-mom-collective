import { useEffect, useState } from 'react';
import AdminGate, { type AdminContext } from './AdminGate';
import { wallArtAdmin } from '../../lib/poster-shop';

type Design = { slug: string; title: string; status: string; launch_problems: string[]; sizes: { offered: boolean; production_path: string | null; problems: string[] }[] };
type Draft = { slug: string; sku_code: string; title: string; collection: string };
const empty: Draft = {slug:'',sku_code:'',title:'',collection:''};
const field = 'block w-full rounded border border-rule p-2';
const button = 'rounded bg-ink px-4 py-3 text-paper disabled:opacity-50';
export default function ProductStudio() {
  return <AdminGate>{ctx => ctx.role === 'owner' ? <Studio ctx={ctx}/> : <p>Owner access required.</p>}</AdminGate>;
}
function Studio({ctx}:{ctx:AdminContext}) {
  const [designs,setDesigns]=useState<Design[]>([]);
  const [draft,setDraft]=useState<Draft>(empty);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [loaded,setLoaded]=useState(false);
  async function refresh(){
    const data=await wallArtAdmin<{designs:Design[]}>(ctx.session.access_token,{action:'overview'});
    setDesigns(data.designs);setLoaded(true);
  }
  useEffect(()=>{void refresh().catch(e=>setMessage(String(e)));},[]);
  const valid=/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug)&&/^[A-Z0-9]{1,8}$/.test(draft.sku_code)&&draft.title.trim().length>=3&&!designs.some(d=>d.slug===draft.slug);
  async function create(){
    if(!valid||busy||!loaded)return;
    setBusy(true);setMessage('');
    try{
      await wallArtAdmin(ctx.session.access_token,{action:'design-save',design:draft});
      setMessage('Inactive design created. Finish artwork, pricing and approval in Framed wall art.');
      setDraft(empty);
      await refresh();
    }catch(e){setMessage('Check the catalog before retrying: '+String(e));setLoaded(false);try{await refresh();}catch{/* keep creation disabled */}}
    finally{setBusy(false);}
  }
  return <div className="mt-6 space-y-8">
    <p className="max-w-3xl text-soft">Create original products using the existing framed art catalog and fulfillment system. All new designs start inactive. This workspace does not publish Etsy listings or send orders to production.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      <a className="rounded border border-rule p-4" href="/admin/wall-art">Static framed art<br/><small>Designs, print files, prices and Gelato drafts</small></a>
      <a className="rounded border border-rule p-4" href="/admin/our-children">Personalized names<br/><small>Existing personalization and order review</small></a>
      <a className="rounded border border-rule p-4" href="/admin/house-rules">Family rules<br/><small>Existing personalized canvas workflow</small></a>
    </div>
    <section className="rounded border border-rule p-5 space-y-3">
      <h2 className="text-xl font-semibold">New framed art draft</h2>
      <p className="text-sm text-soft">Uses the existing six-size catalog, default pricing and disabled Gelato mappings. No sales are enabled.</p>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();void create();}}>
        <label>Title<input className={field} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>Slug<input className={field} value={draft.slug} onChange={e=>setDraft({...draft,slug:e.target.value.toLowerCase()})}/></label>
        <label>Unique SKU code<input className={field} maxLength={8} value={draft.sku_code} onChange={e=>setDraft({...draft,sku_code:e.target.value.toUpperCase()})}/></label>
        <label>Collection<input className={field} value={draft.collection} onChange={e=>setDraft({...draft,collection:e.target.value})}/></label>
        <button className={button} disabled={!valid||busy||!loaded}>{busy?'Creating…':'Create inactive draft'}</button>
      </form>
      <p role="status">{message}</p>
    </section>
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Production queue ({designs.length})</h2>
      {!loaded&&<p>Catalog not loaded. <button className="underline" onClick={()=>void refresh().catch(e=>setMessage(String(e)))}>Retry</button></p>}
      {designs.map(d=>{
        const offered=d.sizes.filter(s=>s.offered);
        const built=offered.filter(s=>s.production_path).length;
        return <article key={d.slug} className="rounded border border-rule p-4">
          <h3 className="font-semibold">{d.title}</h3><p className="text-sm">{d.status} · {built}/{offered.length} offered sizes have production files (not an approval indicator)</p>
          {!!d.launch_problems.length&&<p className="text-sm text-soft">{d.launch_problems.join('; ')}</p>}
          <a className="underline text-sm" href="/admin/wall-art">Open design tools</a>
        </article>;
      })}
    </section>
    <p><a className="underline" href="/admin/etsy">Etsy connection and imports</a> · Etsy drafts and publishing remain manual.</p>
  </div>;
}
