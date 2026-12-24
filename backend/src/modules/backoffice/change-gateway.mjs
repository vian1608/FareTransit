import crypto from 'node:crypto';

export function verifiedEvent(raw,signature,key,merchant){
 const parts=/^t=([^,]+),s=([0-9a-f]{64})$/i.exec(signature||'');
 if(!parts||!key||!merchant||!Buffer.isBuffer(raw))throw Error('Invalid signature');
 const mac=crypto.createHmac('sha256',key).update(parts[1]+'.').update(raw).digest();
 if(!crypto.timingSafeEqual(mac,Buffer.from(parts[2],'hex')))throw Error('Invalid signature');
 const {event_id,event_type,event_body:b}=JSON.parse(raw);
 const type=/^transaction\.(sale|capture|auth)\.(success|failure|unknown)$/.exec(event_type);
 if(!type||b?.features?.is_test_mode!==false||String(b.merchant?.id)!==merchant||!/^FT-[a-f0-9-]{36}$/.test(b.order_id))return null;
 const a=b.action;
 if(!/^[a-z0-9-]{1,64}$/i.test(event_id||'')||!/^\d{1,20}$/.test(b.transaction_id)||b.currency!=='USD'||a?.action_type!==type[1]||!/^\d{1,7}(\.\d{1,2})?$/.test(a.amount)||b.transaction_type!=='cc')return null;
 if(type[2]==='success'&&String(a.success)!=='1')return null;
 const state=type[2]==='failure'?'failed':type[2]==='unknown'||type[1]==='auth'?'processing':'paid';
 return {actor:'NMI',at:new Date().toISOString(),order:b.order_id,eventId:event_id,reference:String(b.transaction_id),state,
 cents:Math.round(Number(a.amount)*100),currency:'USD',response:/^\d{1,6}$/.test(a.response_code)?String(a.response_code):null,
 type:event_type,last4:String(b.card?.cc_number||'').match(/\d{4}$/)?.[0]||null};
}
export function gatewayPatch(r,e){
 if(!r||!['approved','review'].includes(r.state)||r.consent?.action!=='approve'||r.settlement||r.quote.order!==e.order||
 !r.quote.total||e.cents!==r.quote.total||r.events.some(x=>x.eventId===e.eventId)||
 (r.quote.method==='saved'&&(!r.quote.last4||r.quote.last4!==e.last4)))return null;
 const last=r.events.filter(x=>x.reference===e.reference&&x.actor==='NMI').at(-1);
 if(last?.state==='failed'&&e.state==='processing')return null;
 const patch={events:[...r.events,e]};
 if(e.state==='paid'){
  patch.state='paid';
  patch.settlement={...e,source:'NMI signed event'};
 }
 return patch;
}
export function mountChangeGateway(app,express,db){
 app.post('/api/webhooks/flight-change',express.raw({type:'application/json',limit:'128kb'}),async(req,res)=>{
  let event;
  try{event=verifiedEvent(req.body,req.get('webhook-signature'),process.env.FT_NMI_WEBHOOK_KEY,process.env.FT_NMI_MERCHANT_ID)}
  catch{return res.sendStatus(401)}
  if(!event)return res.sendStatus(204);
  try{
   const table=()=>db.from('ft_flight_changes');
   const {data:r,error}=await table().select('id,quote,consent,events,settlement,state').eq('quote->>order',event.order).maybeSingle();
   if(error)throw error;
   const patch=gatewayPatch(r,event);
   if(patch){
    const result=await table().update(patch).eq('id',r.id).eq('state',r.state).is('events->'+r.events.length,null).select('id').single();
    if(result.error)throw result.error;
   }
   return res.sendStatus(204);
  }catch{return res.sendStatus(503)}
 });
}
