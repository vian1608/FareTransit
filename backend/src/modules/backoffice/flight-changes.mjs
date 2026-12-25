import {changeReviewView} from './change-review-view.mjs';
import {captureCustomerDeviceEvidence} from '../authorizations/customer-device-evidence.mjs';
import {activeStates,draftInput,draftIdentity,publicDraft,changeError,submissionResult} from './change-draft.mjs';
import {activity,labels,evidenceFilename,evidencePDF} from './change-record.mjs';
import {version,legacyVersion,agreementVersion,buildPaymentAgreement,supportedQuote,reviewDigest,conditions,declarations,evidence,available,paymentStatus,status,changeConditionSections} from './change-authorization.mjs';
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
 catch(e){const error=changeError(e);if(!e.safe)console.warn('flight-change request rejected',{code:e.code||null,reason:error.code});res.status(409).json({success:false,error})}
};
const drafts=()=>db.from('ft_change_drafts');
const dispatches=()=>db.from('ft_change_dispatches');
const person=p=>({id:p.id,role:p.role,primary:p.is_primary,name:[p.first_name,p.middle_name,p.last_name].filter(Boolean).join(' ')});
const edit='bookings.flights.edit',manage='payments.authorization.manage';
export const changes=express.Router();
changes.use(requirePermission('bookings.flights.view'),requirePermission(edit));
async function scopedBooking(req){
 let q=db.from('bookings').select('id,status,confirmation_code,updated_at,email').eq('id',req.params.id).is('deleted_at',null);
 for(const permission of ['bookings.flights.view',edit,...(req.method==='POST'||req.params.request?[manage]:[])])q=applyScope(q,req.staff,staff.scopeFor(req.staff,permission));
 return read(q.single());
}
async function context(req){
 const b=await scopedBooking(req);
 const [people,legs,history]=await Promise.all([
 read(db.from('travellers').select('id,first_name,middle_name,last_name,role,is_primary,passenger_sequence').eq('booking_id',b.id).order('passenger_sequence').order('id')),
 read(db.from('booking_itinerary_segments').select('id,journey_index,journey_direction,trip_type,arrival_at_utc,journey_role,direction,carrier_code,flight_number,origin_airport,destination_airport,departure_date,departure_time,arrival_date,arrival_time,cabin,baggage_allowance,stop_count,departure_at_utc').eq('booking_id',b.id).order('segment_order')),
 read(table().select('id,state,recipient,quote,actor,created_at,expires_at,consent,settlement,reissue,events').eq('booking_id',b.id).order('created_at',{ascending:false}))]);
 const source=legs.length?legs:await read(db.from('flights').select('id,leg,trip_type,airline_name,carrier_code,flight_number,departure_airport,arrival_airport,departure_date,arrival_date,departure_time_str,arrival_time_str,cabin_class,stops').eq('booking_id',b.id));
 return {b,people:people.map(person),legs:normalize(source),history};
}
changes.get('/:id',run(async req=>{
 const {b,people,legs,history}=await context(req);
 const logs=history.length?await read(db.from('ft_change_mail_log').select('id,change_id,created_at,actor,recipient,kind,outcome').eq('booking_id',b.id).order('created_at',{ascending:false})):[];
 const evidence=history.length?await read(db.from('ft_change_activity').select('id,change_id,kind,reference,actor,created_at').in('change_id',history.map(h=>h.id)).order('created_at')):[];
 const active=await read(drafts().select('id,state,request_id').eq('booking_id',b.id).in('state',activeStates).maybeSingle());
 const dispatch=history.length?await read(dispatches().select('request_id,accepted_at,provider_id').in('request_id',history.map(h=>h.id))):[];
 return {activeDraft:!!active,evidenceLabels:labels,code:b.confirmation_code,people,email:b.email,legs:legs.map(s=>({id:s.id,group:s.group,label:describe(s),locked:!(Date.parse(s.departure_at_utc)>Date.now())})),history:history.map(r=>({...r,recipient:undefined,initialDispatch:dispatch.find(d=>d.request_id===r.id),activity:evidence.filter(a=>a.change_id===r.id),requestStatus:status(r),paymentStatus:paymentStatus(r),mailLog:logs.filter(l=>l.change_id===r.id),quote:{...r.quote,billingRecipient:undefined,providerHash:undefined,mailJourneys:undefined,checkout:undefined}}))};
}));
const actor=req=>req.staff.email||req.staff.id||req.user.id;
changes.post('/:id',requirePermission(manage),run(async req=>{
 const {b,people,legs,history}=await context(req);
 const body=req.body;
 if(body.mode==='resume'){
  return publicDraft(await read(drafts().select('*').eq('booking_id',b.id).in('state',activeStates).maybeSingle()));
 }
 let d=null;
 if(['save','send'].includes(body.mode)){
  const identity=draftIdentity(body);
  d=await read(drafts().select('*').eq('booking_id',b.id).eq('id',identity.id).maybeSingle());
  if(!d)throw Error('FT_DRAFT_NOT_FOUND');
  if(d.revision!==identity.revision||d.fingerprint!==identity.fingerprint||d.state==='archived')throw Error('FT_DRAFT_CHANGED');
  if(body.mode==='save'){
   const saved=await read(drafts().update({saved_at:stamp()}).eq('id',d.id).eq('booking_id',b.id).eq('revision',d.revision).in('state',activeStates).select('*').maybeSingle());
   if(!saved)throw Error('FT_DRAFT_CHANGED');
   return publicDraft(saved);
  }
  if(d.request_id){
   const dispatch=await read(dispatches().select('request_id,provider_id,accepted_at').eq('draft_id',d.id).single());
   if(dispatch.provider_id)return submissionResult(dispatch);
  }
 }
 const x=d?{...d.snapshot.input,mode:'send'}:body;
 if(x.mode==='parse')return {...plan(legs,x,getAirlineName),order:typeof x.order==='string'&&/^FT-[a-f0-9-]{36}$/.test(x.order)?x.order:'FT-'+crypto.randomUUID()};
 const journeys=[];
 const q=build(b,people,legs,x,getAirlineName,j=>journeys.push(j));
 check(!history.some(h=>h.state==='recorded'&&h.quote.changes.some(c=>q.changes.some(d=>c.id===d.id))&&h.quote.passengers.some(p=>q.passengers.some(v=>v.id===p.id))),'Reconcile previously reissued segments with current airline records before quoting again.');
 check(process.env.RESEND_API_KEY&&b.email,'Email delivery unavailable');
 // Already-claimed dispatches must stay bound to their archived agreement and idempotency key.
 q.termsVersion=d?.request_id&&[legacyVersion,agreementVersion].includes(d.snapshot.quote.termsVersion)?d.snapshot.quote.termsVersion:version;
 q.policyText=conditions(q);
 if(x.order){check(/^FT-[a-f0-9-]{36}$/.test(x.order));q.order=x.order}
 q.summary.splice(-2,0,'Terms '+q.termsVersion,...q.policyText.slice(0,-1));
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
 if([version,agreementVersion].includes(q.termsVersion))q.paymentAgreement=buildPaymentAgreement(q);
 check(supportedQuote(q),'The quote and payment declarations must match. Review the proposal before sending.');
 const fingerprint=hash(JSON.stringify([q,to,journeys]));
 if(x.mode==='preview'){
  const previous=await read(drafts().select('id,revision,fingerprint,state').eq('booking_id',b.id).in('state',activeStates).maybeSingle());
  if(previous&&(!body.draftId||body.draftId!==previous.id||body.draftRevision!==previous.revision||previous.state!=='draft'))throw Error('FT_DRAFT_CHANGED');
  if(!previous&&body.draftId)throw Error('FT_DRAFT_CHANGED');
  const preview={...q,previewOnly:true,requestStatus:available(q)?undefined:'Quote only'};
  const conflict=q.checkout?await read(table().select('id').eq('quote->>checkout',q.checkout).limit(1).maybeSingle()):null;
  const mail={html:renderChangeProposal(preview,journeys,null,getAirlineName,env),text:renderChangeProposalText(preview,null),canAuthorize:available(q),fingerprint,to,summary:q.summary,subject:q.subject,card:q.card,checkoutConflict:!!conflict};
  const input=draftInput(x);
  input.commands=Object.fromEntries(x.groups.map(g=>[g,x.commands[g]]));
  const snapshot={input,quote:q,journeys,mail,plan:plan(legs,x,getAirlineName)};
  if(previous&&previous.fingerprint===fingerprint){
   const same=await read(drafts().select('*').eq('id',previous.id).eq('revision',previous.revision).eq('state','draft').maybeSingle());
   if(!same)throw Error('FT_DRAFT_CHANGED');
   return publicDraft(same).mail;
  }
  const saved=previous?await read(drafts().update({snapshot,fingerprint,revision:previous.revision+1,updated_at:stamp(),actor:actor(req),saved_at:null}).eq('id',previous.id).eq('revision',previous.revision).eq('state','draft').select('*').maybeSingle()):
    await read(drafts().insert({booking_id:b.id,snapshot,fingerprint,actor:actor(req)}).select('*').single());
  if(!saved)throw Error('FT_DRAFT_CHANGED');
  return publicDraft(saved).mail;
 }
 check(x.mode==='send'&&d&&d.fingerprint===fingerprint,'Booking, itinerary, payment method or terms changed. Your draft is preserved; go Back and review the updated proposal.');
 if(q.checkout&&!d.request_id){
  const conflict=await read(table().select('id').eq('quote->>checkout',q.checkout).limit(1).maybeSingle());
  if(conflict)throw Object.assign(Error('ft_change_checkout'),{code:'23505'});
 }
 const token=crypto.randomBytes(32).toString('hex');
 const until=new Date(Math.min(q.deadline,Date.now()+30*60000)).toISOString();
 const link=available(q)?'https://www.faretransit.com/change-review.html#'+token:null;
 if(!link)q.requestStatus='Quote only';
 const html=renderChangeProposal(q,journeys,link,getAirlineName,env);
 const payload={from:process.env.RESEND_FROM||'FareTransit LLC <support@faretransit.com>',to:[to],subject:q.subject,text:renderChangeProposalText(q,link),html};
 const dispatch=await read(db.rpc('ft_claim_change_dispatch',{p_booking:b.id,p_draft:d.id,p_revision:d.revision,p_fingerprint:d.fingerprint,
  p_quote:{...q,mailJourneys:journeys,billingRecipient:q.method==='saved'?to:undefined},p_recipient:to,p_actor:actor(req),p_expires:until,p_token_hash:link?hash(token):null,p_payload:payload}));
 if(dispatch.provider_id)return submissionResult(dispatch);
 const finish=(providerId,result,reference=null)=>read(db.rpc('ft_finish_change_dispatch',{p_booking:b.id,p_draft:d.id,p_provider_id:providerId,p_result:result,p_reference:reference}));
 let result;
 try{
  result=await new Resend(process.env.RESEND_API_KEY).emails.send(dispatch.payload,{idempotencyKey:dispatch.idempotency_key});
 }catch{
  const current=await finish(null,'uncertain');
  if(current.provider_id)return submissionResult(current);
  check(false,'Email delivery is unconfirmed. Your draft is saved; retry the same request to reconcile it, without creating another email.');
 }
 if(!result.data?.id){
  const code=result.error?.name;
  const rejected=['validation_error','missing_required_field','invalid_from_address','missing_api_key','invalid_api_key','restricted_api_key','not_found','rate_limit_exceeded'].includes(code);
  const current=await finish(null,rejected?'failed':'uncertain');
  if(current.provider_id)return submissionResult(current);
  check(false,rejected?'The email provider rejected this send. Your draft is saved; retry after resolving the provider error.':'Email delivery is unconfirmed. Retry this same saved request to reconcile it.');
 }
 try{
  return submissionResult(await finish(result.data.id,'sent',result.data.id+' · SHA-256 '+hash(dispatch.payload.html)));
 }catch{
  check(false,'The provider accepted the email, but recording its result failed. Retry the same saved request to recover the provider result without a duplicate.');
 }
}));
changes.get('/:id/:request/evidence.pdf',requirePermission(manage),async(req,res)=>{
 res.set('Cache-Control','private, no-store');
 try{
  const b=await scopedBooking(req);
  const r=await read(table().select('id,state,recipient,quote,actor,created_at,expires_at,consent,settlement,reissue,events').eq('booking_id',b.id).eq('id',req.params.request).maybeSingle());
  check(r);
  const [rows,mail,dispatch]=await Promise.all([
   read(db.from('ft_change_activity').select('*').eq('change_id',r.id).order('created_at')),
   read(db.from('ft_change_mail_log').select('*').eq('booking_id',b.id).eq('change_id',r.id).order('created_at')),
   read(dispatches().select('request_id,provider_id,accepted_at,attempts').eq('request_id',r.id).maybeSingle())
  ]);
  const pdf=await evidencePDF(r,rows,mail,dispatch,getAirlineName);
  res.set('X-Content-Type-Options','nosniff');
  res.attachment(evidenceFilename(r)).type('application/pdf').send(pdf);
 }catch(e){console.warn('flight-change evidence rejected',{code:e.code||e.name});res.status(409).json({success:false,error:{message:'Unable to prepare flight change evidence.'}})}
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
 const pendingDispatch=await read(dispatches().select('provider_id').eq('request_id',r.id).maybeSingle());
 check(!pendingDispatch||pendingDispatch.provider_id,'Initial email dispatch is unconfirmed. Resume the saved draft instead of resending.');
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
 check(!approval||supportedQuote(r.quote),'Close and replace the outdated proposal.');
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
 const {state,reference}=req.body;
 const pendingDispatch=await read(dispatches().select('provider_id').eq('request_id',r.id).maybeSingle());
 check(!pendingDispatch||pendingDispatch.provider_id,'Initial email dispatch is unconfirmed. Resume the saved request or reconcile delivery before changing its status.');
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
 const r=await read(table().select('id,booking_id,quote,expires_at,recipient').eq('token_hash',hash(token)).eq('state','pending').gt('expires_at',stamp()).single());
 const q=r.quote;
 check(!q.deadline||q.deadline>Date.now(),'This proposal expired. Please contact Fare Transit.');
 await read(db.from('bookings').select('id').eq('id',r.booking_id).eq('updated_at',q.revision).is('deleted_at',null).eq('status','TICKETED').single());
 if(q.method==='saved'&&action!=='decline'){
  const card=await read(db.from('booking_payment_methods').select('id,provider_payment_method_id,card_last4,cardholder_name,billing_email,card_exp_year,card_exp_month').eq('booking_id',r.booking_id).eq('tokenization_status','TOKENIZED').is('removed_at',null).not('provider_payment_method_id','is',null).single());
  check(card.id===q.methodRef&&hash(card.provider_payment_method_id)===q.providerHash&&card.card_last4===q.last4&&card.cardholder_name.trim()===q.holder&&card.billing_email===r.recipient&&Date.UTC(Number(card.card_exp_year),Number(card.card_exp_month),1)>Date.now(),'The saved method needs a new proposal. Please contact FareTransit.');
 }
 check(supportedQuote(q),'This quote needs refreshed terms. Please contact FareTransit.');
 const statements=declarations(q);
 if(action==='view')return {...q,reviewView:changeReviewView(q,getAirlineName),conditions:conditions(q),conditionSections:changeConditionSections(conditions(q)),reviewDigest:reviewDigest(q),version:q.termsVersion,available:available(q),methodRef:undefined,mailJourneys:undefined,billingRecipient:undefined,providerHash:undefined,reference:r.id,checkout:undefined,eligibility:undefined,passengers:q.passengers.map(p=>p.name),changes:q.changes.map(({previous,proposed})=>({previous,proposed})),statements,until:r.expires_at};
 check(['approve','decline'].includes(action));
 const yes=action==='approve';
 const deviceEvidence=captureCustomerDeviceEvidence(req);
 const consent=evidence(r,req.body,{enabled:!!deviceEvidence,deviceEvidence});
 await read(table().update({state:yes?'approved':'declined',consent}).eq('id',r.id).eq('token_hash',hash(token)).eq('state','pending').gt('expires_at',stamp()).select('id').single());
 return {reference:r.id,at:consent.at,checkout:yes&&q.method==='link'?q.checkout:null};
});
