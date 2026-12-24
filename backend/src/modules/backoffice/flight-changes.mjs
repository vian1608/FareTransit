import {activity,labels,sections,evidencePDF} from './change-record.mjs';
import {installFlightChangeDraftRoutes} from './flight-change-drafts.mjs';
import {version,reviewDigest,conditions,declarations,evidence,available,paymentStatus,status,changeConditionSections} from './change-authorization.mjs';
import {delivery,resendBody} from '../emails/change-resend.mjs';
import {renderChangeProposal,renderChangeProposalText} from '../emails/flight-change-proposal.mjs';
import env from '../../config/env.mjs';
import {getAirlineName} from '../../shared/utils/airline-lookup.mjs';
import {normalize,plan,build} from './change-plan.mjs';
import express from 'express';
import crypto from 'node:crypto';
import {Resend} from 'resend';
import db from '../../integrations/supabase/supabase.client.mjs';
import {applyScope,requirePermission} from './backoffice.middleware.mjs';
import staff from './backoffice.service.mjs';
import {field,describe,requireThat as check} from './flight-quote.mjs';
const table=()=>db.from('ft_flight_changes');
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
const stamp=()=>new Date().toISOString();
const read=async q=>{const {data,error}=await q;if(error)throw error;return data};
const run=fn=>async(req,res)=>{
 res.set('Cache-Control','no-store');
 try{res.json({success:true,data:await fn(req)})}
 catch(e){
  const operation=req.body?.mode==='send'?'send':req.body?.mode==='preview'?'preview':req.method;
  const code=typeof e?.code==='string'?e.code:'UNEXPECTED';
  // Server-side evidence only. Never return database/SMTP details or stack traces to customers.
  console.error('[FlightChanges] request failed',{
   operation,bookingId:req.params.id,requestId:req.params.request||null,
   code,dbMessage:String(e?.message||'Unknown failure').slice(0,500),
   dbHint:String(e?.hint||'').slice(0,300)
  });
  const checkoutReused=code==='23505'&&/ft_change_checkout/.test(String(e?.message)+' '+String(e?.details||''));
  const orderReused=code==='23505'&&/ft_change_order/.test(String(e?.message)+' '+String(e?.details||''));
  const conflict=/(Booking changed|Itinerary changed|Invalid evidence update)/i.test(String(e?.message||''));
  const message=checkoutReused
    ?'This payment checkout link was used on a previous flight-change request. Use a new, unique payment link.'
    :orderReused?'This payment order reference was used before. Generate a new order reference.'
    :e?.safe?e.message:conflict
    ?'This flight-change request has been updated since your last review. Please review the latest itinerary and charges before submitting again.'
    :'The flight-change request could not be submitted. No successful email dispatch has been confirmed. Check request history before retrying.';
  const publicCode=checkoutReused?'PAYMENT_LINK_ALREADY_USED':orderReused?'ORDER_ALREADY_USED'
    :e?.code&&e?.safe?e.code:conflict?'CHANGE_CONFLICT':e?.safe?'CHANGE_VALIDATION':'CHANGE_SUBMISSION_FAILED';
  res.status(checkoutReused||orderReused||conflict?409:e?.safe?422:500)
    .json({success:false,error:{code:publicCode,message}});
 }
};
const person=p=>({id:p.id,role:p.role,primary:p.is_primary,name:[p.first_name,p.middle_name,p.last_name].filter(Boolean).join(' ')});
const edit='bookings.flights.edit',manage='payments.authorization.manage';
export const changes=express.Router();
changes.use(requirePermission('bookings.flights.view'),requirePermission(edit));
async function context(req){
 let q=db.from('bookings').select('id,status,confirmation_code,updated_at,email').eq('id',req.params.id).is('deleted_at',null);
 for(const permission of ['bookings.flights.view',edit,...(req.method==='POST'||req.params.request?[manage]:[])])q=applyScope(q,req.staff,staff.scopeFor(req.staff,permission));
 const b=await read(q.single());
 const [people,legs,history]=await Promise.all([
 read(db.from('travellers').select('id,first_name,middle_name,last_name,role,is_primary,passenger_sequence').eq('booking_id',b.id).order('passenger_sequence').order('id')),
 read(db.from('booking_itinerary_segments').select('id,journey_index,journey_direction,trip_type,arrival_at_utc,journey_role,direction,carrier_code,flight_number,origin_airport,destination_airport,departure_date,departure_time,arrival_date,arrival_time,cabin,baggage_allowance,stop_count,departure_at_utc').eq('booking_id',b.id).order('segment_order')),
 read(table().select('id,state,recipient,quote,actor,created_at,expires_at,consent,settlement,reissue,events').eq('booking_id',b.id).order('created_at',{ascending:false}))]);
 const source=legs.length?legs:await read(db.from('flights').select('id,leg,trip_type,airline_name,carrier_code,flight_number,departure_airport,arrival_airport,departure_date,arrival_date,departure_time_str,arrival_time_str,cabin_class,stops').eq('booking_id',b.id));
 return {b,people:people.map(person),legs:normalize(source),history};
}
installFlightChangeDraftRoutes(changes,{context,run});
changes.get('/:id',run(async req=>{
 const {b,people,legs,history}=await context(req);
 const logs=history.length?await read(db.from('ft_change_mail_log').select('id,change_id,created_at,actor,recipient,kind,outcome').eq('booking_id',b.id).order('created_at',{ascending:false})):[];
 const evidence=history.length?await read(db.from('ft_change_activity').select('id,change_id,kind,reference,actor,created_at').in('change_id',history.map(h=>h.id)).order('created_at')):[];
 const dispatches=history.length?await read(db.from('ft_change_dispatches')
  .select('request_id,state,sent_at,provider_id,attempts').eq('booking_id',b.id)):[];
 return {evidenceLabels:labels,code:b.confirmation_code,people,email:b.email,legs:legs.map(s=>({id:s.id,group:s.group,label:describe(s),locked:!(Date.parse(s.departure_at_utc)>Date.now())})),history:history.map(r=>({...r,recipient:undefined,activity:evidence.filter(a=>a.change_id===r.id),requestStatus:status(r),paymentStatus:paymentStatus(r),delivery:dispatches.find(d=>d.request_id===r.id)||null,mailLog:logs.filter(l=>l.change_id===r.id),quote:{...r.quote,billingRecipient:undefined,providerHash:undefined,mailJourneys:undefined,checkout:undefined}}))};
}));
const actor=req=>req.staff.email||req.staff.id||req.user.id;
changes.post('/:id',requirePermission(manage),run(async req=>{
 const {b,people,legs,history}=await context(req);
 const x=req.body;
 if(x.mode==='parse')return {...plan(legs,x,getAirlineName),order:'FT-'+crypto.randomUUID()};
 const journeys=[];
 const q=build(b,people,legs,x,getAirlineName,j=>journeys.push(j));
 check(!history.some(h=>h.state==='recorded'&&h.quote.changes.some(c=>q.changes.some(d=>c.id===d.id))&&h.quote.passengers.some(p=>q.passengers.some(v=>v.id===p.id))),'Reconcile previously reissued segments with current airline records before quoting again.');
 check(process.env.RESEND_API_KEY&&b.email,'Email delivery unavailable');
 q.termsVersion=version;
 q.policyText=conditions(q);
 if(x.order){check(/^FT-[a-f0-9-]{36}$/.test(x.order));q.order=x.order}
 q.summary.splice(-2,0,'Terms '+version,...q.policyText.slice(0,-1));
 let to=b.email;
 if(q.method==='saved'){
 const card=await read(db.from('booking_payment_methods').select('id,provider_payment_method_id,billing_address_line1,card_brand,card_last4,card_exp_month,card_exp_year,billing_city,billing_country,billing_email,cardholder_name').eq('booking_id',b.id).eq('tokenization_status','TOKENIZED').is('removed_at',null).not('provider_payment_method_id','is',null).single());
 check(x.reuse===true&&card.billing_email&&card.cardholder_name&&/^\d{4}$/.test(card.card_last4)&&card.card_brand&&Number(card.card_exp_month)>=1&&Number(card.card_exp_month)<=12&&Date.UTC(Number(card.card_exp_year),Number(card.card_exp_month),1)>Date.now(),'Valid saved card and verified reuse consent required. Use hosted checkout instead.');
 q.card=field(card.card_brand,30)+' ending '+card.card_last4;
 q.methodRef=card.id;
 q.providerHash=hash(card.provider_payment_method_id);
 q.last4=card.card_last4;
 q.billing=[card.billing_address_line1?'••••':'',card.billing_city,card.billing_country].filter(Boolean).join(', ');
 q.holder=field(card.cardholder_name,100); to=card.billing_email;
 }
 check(/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to),'Verify recipient');
 const fingerprint=hash(JSON.stringify([q,to,journeys]));
 if(x.mode==='preview'){
  const preview={...q,previewOnly:true,requestStatus:available(q)?undefined:'Quote only'};
  return {html:renderChangeProposal(preview,journeys,null,getAirlineName,env),text:renderChangeProposalText(preview,null),canAuthorize:available(q),fingerprint,to,summary:q.summary,subject:q.subject,card:q.card};
 }
 check(x.mode==='send'&&x.fingerprint===fingerprint,'Details changed. Review the updated proposal.');
 const token=crypto.randomBytes(32).toString('hex');
 const until=new Date(Math.min(q.deadline,Date.now()+30*60000)).toISOString();
 const link=available(q)?'https://www.faretransit.com/change-review.html#'+token:null;
 if(!link)q.requestStatus='Quote only';
 const html=renderChangeProposal(q,journeys,link,getAirlineName,env);
 const row=await read(table().insert({booking_id:b.id,recipient:to,quote:{...q,mailJourneys:journeys,billingRecipient:q.method==='saved'?to:undefined},actor:actor(req),expires_at:until,token_hash:link?hash(token):null}).select('id').single());
 const result=await new Resend(process.env.RESEND_API_KEY).emails.send({from:process.env.RESEND_FROM||'FareTransit LLC <support@faretransit.com>',to:[to],subject:q.subject,
 text:renderChangeProposalText(q,link),
 html});
 check(result.data?.id,'Email delivery unconfirmed. Void the pending request before retrying.');
 const log=await db.from('ft_change_activity').insert({change_id:row.id,kind:'sent',actor:actor(req),reference:result.data.id+' · SHA-256 '+hash(html)});
 check(!log.error,'Email submitted. Delivery reference logging failed. Do not send again.');
 return row.id;
}));
changes.get('/:id/:request/evidence.pdf',requirePermission(manage),async(req,res)=>{
 res.set('Cache-Control','private, no-store');
 try{
  const {b,history}=await context(req);
  const r=history.find(v=>v.id===req.params.request);
  check(r);
  const rows=await read(db.from('ft_change_activity').select('*').eq('change_id',r.id).order('created_at'));
  const mail=await read(db.from('ft_change_mail_log').select('*').eq('booking_id',b.id).eq('change_id',r.id).order('created_at'));
  const pdf=await evidencePDF(sections(r,rows,mail));
  res.attachment('flight-change-'+r.id+'.pdf').type('application/pdf').send(pdf);
 }catch{res.status(409).json({success:false,error:{message:'Unable to prepare flight change evidence.'}})}
});
changes.post('/:id/:request/activity',requirePermission(manage),run(async req=>{
 const {history}=await context(req);
 const r=history.find(v=>v.id===req.params.request);
 check(r);
 const entry=activity(r,req.body.kind,req.body.reference);
 return read(db.from('ft_change_activity').insert({...entry,actor:actor(req)}).select('id').single());
}));
changes.post('/:id/:request/resend',requirePermission(manage),run(async req=>{
 const {b,people,history}=await context(req);
 const r=history.find(h=>h.id===req.params.request);
 check(r&&r.state===req.body.state&&process.env.RESEND_API_KEY,'Refresh the request and try again.');
 const initialDispatch=await read(db.from('ft_change_dispatches')
   .select('state').eq('request_id',r.id).maybeSingle());
 check(!initialDispatch||initialDispatch.state==='sent',
   'Initial authorization email has not been confirmed. Check dispatch status rather than resending a separate email.');
 const alternate=req.body.alternate===true;
 r.quote.passengers=r.quote.passengers.map(p=>({...p,role:p.role||people.find(v=>v.id===p.id&&v.name===p.name)?.role}));
 let recipient=b.email;
 if(!alternate&&r.quote.method==='saved'){
  const saved=await read(db.from('booking_payment_methods').select('id,provider_payment_method_id,cardholder_name,billing_email,card_last4').eq('booking_id',b.id).is('removed_at',null).eq('tokenization_status','TOKENIZED').not('provider_payment_method_id','is',null).single());
  check(saved.billing_email&&saved.cardholder_name===r.quote.holder&&r.quote.card?.includes('ending '+saved.card_last4)&&(!r.quote.methodRef||r.quote.methodRef===saved.id&&r.quote.providerHash===hash(saved.provider_payment_method_id))&&(!r.quote.billingRecipient||saved.billing_email===r.quote.billingRecipient),'Saved billing contact changed. Verify the cardholder before proceeding.');
  recipient=saved.billing_email;
 }
 check(!alternate||typeof req.body.email==='string'&&req.body.email.trim(),'Enter the alternate address.');
 const {to,approval}=delivery(r,recipient,alternate?req.body.email:null,req.body.confirmed);
 check(!approval||r.quote.termsVersion===version,'Close and replace the outdated proposal.');
 check(req.body.approval===approval,'Request status changed. Refresh before sending.');
 const token=approval?crypto.randomBytes(32).toString('hex'):null;
 const body=resendBody(r,token?'https://www.faretransit.com/change-review.html#'+token:null,getAirlineName,env);
 const log=()=>db.from('ft_change_mail_log');
 const entry=await log().insert({change_id:r.id,booking_id:b.id,actor:actor(req),recipient:to,kind:approval?'approval':'copy'}).select('id').single();
 check(entry.data?.id,'Cannot start resend. Wait 30 seconds and refresh history.');
 if(approval){
  await read(table().update({recipient:to,token_hash:hash(token)}).eq('id',r.id).eq('booking_id',b.id).eq('state','pending').gt('expires_at',stamp()).select('id').single());
 }
 try{
  const result=await new Resend(process.env.RESEND_API_KEY).emails.send({from:process.env.RESEND_FROM||'FareTransit LLC <support@faretransit.com>',to:[to],...body});
  check(result.data?.id);
  await read(log().update({outcome:'submitted',provider_id:result.data.id}).eq('id',entry.data.id).select('id').single());
 }catch{
  check(false,'Delivery unconfirmed. Check email history before retrying.'+(approval?' The old approval link has been replaced.':''));
 }
 return {to};
}));
changes.post('/:id/:request',requirePermission(manage),run(async req=>{
 const {b,legs,history}=await context(req),r=history.find(h=>h.id===req.params.request);
 check(r);
 const initialDispatch=await read(db.from('ft_change_dispatches')
   .select('state').eq('request_id',r.id).maybeSingle());
 check(!initialDispatch||!['sending','uncertain'].includes(initialDispatch.state),
   'Email dispatch is in progress or uncertain. Reconcile the email before changing request status.');
 const {state,reference}=req.body;
 const event={state,actor:actor(req),at:stamp(),reference:field(reference,120)};
 const patch={state,events:[...r.events,event]};
 if(['processing','failed'].includes(state)){
  check(['approved','review'].includes(r.state)&&r.consent?.action==='approve'&&r.quote.total>0&&!r.settlement&&req.body.confirmed===true,'Verify the payment status first.');
  check(!r.events.some(e=>e.state===state&&e.reference===event.reference),'This result was already recorded.');
  event.source='Staff verified externally';
  patch.state=r.state;
 }else{check(['review','void','paid','recorded'].includes(state))}
 if(state==='paid'){
 check(r.consent?.action==='approve'&&r.quote.total>0&&!r.settlement&&req.body.confirmed===true,'Verify the full external payment first');
 patch.settlement={...event,cents:r.quote.total,source:'Staff verified externally'};
 }
 if(state==='recorded'){
 check(r.consent?.action==='approve'&&(!r.quote.total||r.settlement?.cents===r.quote.total)&&req.body.confirmed===true&&r.quote.changes.every(c=>legsFuture(c)),'Verify the new airline documents and flight times');
 patch.reissue={...event,pnr:field(req.body.pnr,12),source:'Staff verified externally'};
 }
 if(state==='void'&&r.state==='review')check(req.body.confirmed===true,'Reconcile payment and airline status first');
 return read(table().update(patch).eq('booking_id',b.id).eq('id',r.id).eq('state',r.state).is('events->'+r.events.length,null).select('state').single());
 function legsFuture(c){return Date.parse(legs.find(s=>s.id===c.id)?.departure_at_utc)>Date.now()}
}));
export const respond=run(async req=>{
 const {token,action}=req.body;
 check(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token));
 const r=await read(table().select('id,booking_id,quote,expires_at,recipient,source_digest').eq('token_hash',hash(token)).eq('state','pending').gt('expires_at',stamp()).single());
 const q=r.quote;
 check(!q.deadline||q.deadline>Date.now(),'This proposal expired. Please contact Fare Transit.');
 let bookingCheck=db.from('bookings').select('id').eq('id',r.booking_id)
   .is('deleted_at',null).eq('status','TICKETED');
 if(!r.source_digest)bookingCheck=bookingCheck.eq('updated_at',q.revision);
 await read(bookingCheck.single());
 if(r.source_digest){
   const current=await read(db.rpc('ft_current_change_source_digest',{p_booking_id:r.booking_id}));
   check(current===r.source_digest,
    'Passenger or original itinerary details changed. Request a new, reviewed authorization.');
 }
 if(q.method==='saved'&&action!=='decline'){
  const card=await read(db.from('booking_payment_methods').select('id,provider_payment_method_id,card_last4,cardholder_name,billing_email,card_exp_year,card_exp_month').eq('booking_id',r.booking_id).eq('tokenization_status','TOKENIZED').is('removed_at',null).not('provider_payment_method_id','is',null).single());
  check(card.id===q.methodRef&&hash(card.provider_payment_method_id)===q.providerHash&&card.card_last4===q.last4&&card.cardholder_name.trim()===q.holder&&card.billing_email===r.recipient&&Date.UTC(Number(card.card_exp_year),Number(card.card_exp_month),1)>Date.now(),'The saved method needs a new proposal. Please contact FareTransit.');
 }
 check(q.termsVersion===version,'This quote needs refreshed terms. Please contact FareTransit.');
 const statements=declarations(q);
 if(action==='view')return {...q,conditions:conditions(q),conditionSections:changeConditionSections(conditions(q)),reviewDigest:reviewDigest(q),version,available:available(q),methodRef:undefined,mailJourneys:undefined,billingRecipient:undefined,providerHash:undefined,reference:r.id,checkout:undefined,eligibility:undefined,passengers:q.passengers.map(p=>p.name),changes:q.changes.map(({previous,proposed})=>({previous,proposed})),statements,until:r.expires_at};
 check(['approve','decline'].includes(action));
 const yes=action==='approve';
 const consent=evidence(r,req.body,{enabled:process.env.FT_CHANGE_DEVICE_EVIDENCE==='true',ip:req.get('x-vercel-forwarded-for'),ua:req.get('user-agent')});
 await read(table().update({state:yes?'approved':'declined',consent}).eq('id',r.id).eq('token_hash',hash(token)).eq('state','pending').select('id').single());
 return {reference:r.id,at:consent.at,checkout:yes&&q.method==='link'?q.checkout:null};
});
