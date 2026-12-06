// Owner-only Etsy read-only integration. No marketplace writes.
const base=Deno.env.get('SUPABASE_URL')!, key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!;
const client=Deno.env.get('ETSY_API_KEY')||'', secret=Deno.env.get('ETSY_SHARED_SECRET')||'';
const redirect='https://www.organizedmomcollective.com/admin/etsy/callback';
const origin='https://www.organizedmomcollective.com';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers});
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const digest=async(s:string)=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const dbHeaders={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
async function db(path:string,method='GET',body?:unknown,prefer='return=representation'){
 const r=await fetch(base+'/rest/v1/'+path,{method,headers:{...dbHeaders,Prefer:prefer},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error('Storage request failed');const t=await r.text();return t?JSON.parse(t):null;
}
async function token(params:Record<string,string>){
 const r=await fetch('https://openapi.etsy.com/v3/public/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','x-api-key':client+':'+secret},body:new URLSearchParams({...params,client_id:client}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error('Etsy authorization failed ('+r.status+'). Check app approval and redirect URI.');
 const t=await r.json();if(typeof t.access_token!=='string'||typeof t.refresh_token!=='string'||!Number.isFinite(t.expires_in))throw new Error('Invalid Etsy token response');return t;
}
async function etsy(path:string,access:string){
 const r=await fetch('https://openapi.etsy.com/v3/application/'+path,{headers:{'x-api-key':client+':'+secret,Authorization:'Bearer '+access},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error('Etsy read failed ('+r.status+')');return r.json();
}
Deno.serve(async req=>{
 const requestOrigin=req.headers.get('origin');
 const corsHeaders={...headers,'Access-Control-Allow-Origin':requestOrigin==='https://organizedmomcollective.com'?requestOrigin:origin,'Vary':'Origin'};
 const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:corsHeaders});
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  const bearer=req.headers.get('authorization');if(!bearer)return json({error:'Owner access required'},403);
  const u=await fetch(base+'/auth/v1/user',{headers:{apikey:anon,Authorization:bearer}});if(!u.ok)return json({error:'Owner access required'},403);
  const {id}=await u.json();if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:'Owner access required'},403);
  const role=await fetch(base+'/rest/v1/rpc/admin_whoami',{method:'POST',headers:{apikey:anon,Authorization:bearer,'Content-Type':'application/json'},body:'{}'});
  const who=role.ok?await role.json():null;if(!who?.admin||who.role!=='owner')return json({error:'Owner access required'},403);
  const body=await req.json();const filter='owner_id=eq.'+id;
  if(body.action==='status'){const rows=await db('etsy_connections?'+filter+'&select=shop_id');return json({connected:!!rows.length});}
  if(!client||!secret)return json({error:'Etsy credentials are not configured'},503);
  if(body.action==='start'){
   const state=random(), verifier=random();await db('etsy_oauth_states?'+filter,'DELETE');
   await db('etsy_oauth_states','POST',{owner_id:id,state_hash:await digest(state),verifier,expires_at:new Date(Date.now()+600000).toISOString()});
   const q=new URLSearchParams({response_type:'code',client_id:client,redirect_uri:redirect,scope:'shops_r listings_r transactions_r listings_w',state,code_challenge:await digest(verifier),code_challenge_method:'S256'});
   return json({url:'https://www.etsy.com/oauth/connect?'+q});
  }
  if(body.action==='complete'){
   if(typeof body.code!=='string'||typeof body.state!=='string'||body.code.length>4096||body.state.length>128)return json({error:'Invalid callback'},400);
   const rows=await db('etsy_oauth_states?'+filter+'&state_hash=eq.'+await digest(body.state)+'&expires_at=gt.'+encodeURIComponent(new Date().toISOString()),'DELETE');
   if(rows.length!==1)return json({error:'Expired or invalid authorization state'},400);
   const t=await token({grant_type:'authorization_code',redirect_uri:redirect,code:body.code,code_verifier:rows[0].verifier});
   const uid=t.access_token.split('.')[0];if(!/^\d+$/.test(uid))throw new Error('Invalid Etsy account');
   const response=await etsy('users/'+uid+'/shops',t.access_token);
   const shop=Array.isArray(response.results)?response.results.find((v:Record<string,unknown>)=>String(v.shop_name).toLowerCase()==='orgmomcollective'):response;
   if(!shop)throw new Error('Authorize the OrgMomCollective shop account.');
   if(String(shop.shop_name).toLowerCase()!=='orgmomcollective'||!/^\d+$/.test(String(shop.shop_id)))throw new Error('Authorize the OrgMomCollective shop account.');
   await db('etsy_connections?on_conflict=owner_id','POST',{owner_id:id,shop_id:String(shop.shop_id),access_token:t.access_token,refresh_token:t.refresh_token,expires_at:new Date(Date.now()+t.expires_in*1000).toISOString()},'resolution=merge-duplicates,return=minimal');
   return json({connected:true});
  }
  if(body.action==='sync'||body.action==='inventory-preview'||body.action==='perfect-blend-inventory'){
   const rows=await db('etsy_connections?'+filter);if(rows.length!==1)return json({error:'Connect Etsy first'},409);
   let c=rows[0];if(Date.parse(c.expires_at)<Date.now()+120000){
    const t=await token({grant_type:'refresh_token',refresh_token:c.refresh_token});
    const patch={access_token:t.access_token,refresh_token:t.refresh_token,expires_at:new Date(Date.now()+t.expires_in*1000).toISOString()};
    await db('etsy_connections?'+filter,'PATCH',patch);c={...c,...patch};
   }
   if(!/^\d+$/.test(c.shop_id))throw new Error('Invalid shop ID');
   if(body.action==='perfect-blend-inventory'){
    const listingId='4633602438';
    const listing=await etsy('listings/'+listingId,c.access_token);
    if(String(listing.shop_id)!==c.shop_id)throw new Error('Listing ownership mismatch');
    const inventory=await etsy('listings/'+listingId+'/inventory',c.access_token);
    return json({connected:true,snapshot:{listing_id:listingId,state:listing.state,etsy_inventory:inventory}});
   }
   if(body.action==='inventory-preview'){
    const listing=await etsy('listings/4629213982',c.access_token);
    if(String(listing.shop_id)!==c.shop_id)throw new Error('Listing ownership mismatch');
    const inventory=await etsy('listings/4629213982/inventory',c.access_token);
    const variants=await db('rpc/shop_poster_variants','POST',{});
    return json({connected:true,snapshot:{listing_id:4629213982,etsy_inventory:inventory,omc_availability:variants,note:'Read-only comparison. No inventory updates performed.'}});
   }
   const [listings,receipts]=await Promise.all([etsy('shops/'+c.shop_id+'/listings?limit=25',c.access_token),etsy('shops/'+c.shop_id+'/receipts?limit=25',c.access_token)]);
   return json({connected:true,snapshot:{listings,receipts:{count:receipts.count,results:(receipts.results||[]).map((v:Record<string,unknown>)=>({receipt_id:v.receipt_id,status:v.status,is_paid:v.is_paid,is_shipped:v.is_shipped,grandtotal:v.grandtotal,create_timestamp:v.create_timestamp}))},note:'First 25 results per endpoint; read-only preview, not a complete import.'}});
  }
  return json({error:'Unknown action'},400);
 }catch(e){return json({error:e instanceof Error?e.message:'Request failed'},502);}
});