import { useEffect, useState } from 'react';
import AdminGate, { type AdminContext } from './AdminGate';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../lib/supabase-config';
export default function EtsyAdmin(){return <AdminGate>{ctx => ctx.role === 'owner' ? <Tools ctx={ctx}/> : <p>Owner access required.</p>}</AdminGate>}
function Tools({ctx}:{ctx:AdminContext}){
 const [status,setStatus]=useState('Checking connection…');
 const [connected,setConnected]=useState(false);
 const [busy,setBusy]=useState(false);
 const [data,setData]=useState<Record<string,unknown>|null>(null);
 async function call(body:Record<string,unknown>){
  const r=await fetch(SUPABASE_URL+'/functions/v1/shop-etsy-admin',{method:'POST',headers:{apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+ctx.session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json(); if(!r.ok)throw new Error(d.error||'Request failed');return d;
 }
 async function run(action:string,body:Record<string,unknown>={}){
  setBusy(true);try{const d=await call({action,...body});if(action==='start'){location.assign(d.url);return;}setConnected(!!d.connected);setStatus(d.connected?'Connected to OrgMomCollective':'Not connected');if(action==='sync'||action==='inventory-preview'||action==='perfect-blend-inventory')setData(d.snapshot);}catch(e){setStatus((e as Error).message);}finally{setBusy(false);}
 }
 useEffect(()=>{const p=new URLSearchParams(location.search);const code=p.get('code'),state=p.get('state');if(code&&state){history.replaceState(null,'','/admin/etsy/');void run('complete',{code,state});}else if(p.has('error')){history.replaceState(null,'','/admin/etsy/');setStatus('Etsy authorization was declined or failed.');}else void run('status');},[]);
 return <section className="mt-6 space-y-4"><p>Inventory preview for the Family Values Poster. No listings, stock or fulfillment changes are made yet. Reconnect Etsy to grant listing-edit permission.</p><p role="status">{status}</p><button className="btn-primary" disabled={busy} onClick={()=>void run('start')}>{connected?'Reconnect Etsy (inventory permission)':'Connect Etsy'}</button>{connected&&<button className="ml-3 btn-primary" disabled={busy} onClick={()=>void run('sync')}>Read latest listings and orders</button>}{connected&&<button className="ml-3 btn-primary" disabled={busy} onClick={()=>void run('inventory-preview')}>Preview poster inventory</button>}{connected&&<button className="ml-3 btn-primary" disabled={busy} onClick={()=>void run('perfect-blend-inventory')}>Read Perfect Blend inventory</button>}{data&&<pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap text-sm">{JSON.stringify(data,null,2)}</pre>}</section>;
}