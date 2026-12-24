import crypto from 'node:crypto';
import { Resend } from 'resend';
import db from '../../integrations/supabase/supabase.client.mjs';
import {requirePermission} from './backoffice.middleware.mjs';
import env from '../../config/env.mjs';
import {getAirlineName} from '../../shared/utils/airline-lookup.mjs';
import {build} from './change-plan.mjs';
import {version,conditions,available} from './change-authorization.mjs';
import {renderChangeProposal,renderChangeProposalText} from '../emails/flight-change-proposal.mjs';
import {field,requireThat as check} from './flight-quote.mjs';

const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const now=()=>new Date().toISOString();
const actor=req=>req.staff.email||req.staff.id||req.user.id;
const read=async query=>{const {data,error}=await query;if(error)throw error;return data};
const crash=(code,message,status=409)=>{throw Object.assign(new Error(message),{safe:true,code,status})};
const knownStates=['draft','ready','sending','failed','uncertain'];
const approved=x=>Number(x)>=0&&Number.isInteger(Number(x));

function sourceFields({b,people,legs}){
  return {
    booking:{id:b.id,status:b.status,email:b.email},
    passengers:people.map(({id,name,role,primary})=>({id,name,role,primary})),
    flights:legs.map(s=>({
      id:s.id,group:s.group,carrier_code:s.carrier_code,flight_number:s.flight_number,
      origin:s.origin_airport,destination:s.destination_airport,
      departure_date:s.departure_date,departure_time:s.departure_time,
      arrival_date:s.arrival_date,arrival_time:s.arrival_time,
      departure_at_utc:s.departure_at_utc,cabin:s.cabin,baggage:s.baggage_allowance
    }))
  };
}
const sourceSignature=s=>hash(JSON.stringify(s));
function changesBetween(saved,current){
  if(!saved)return ['Booking source snapshot unavailable'];
  const changed=[];
  if(JSON.stringify(saved.booking)!==JSON.stringify(current.booking))changed.push('booking status or customer email');
  if(JSON.stringify(saved.passengers)!==JSON.stringify(current.passengers))changed.push('passenger details');
  if(JSON.stringify(saved.flights)!==JSON.stringify(current.flights))changed.push('original itinerary');
  return changed;
}
const safeDraft=r=>r&&({
  id:r.id,bookingId:r.booking_id,revision:r.revision,step:r.workflow_step,
  state:r.state,snapshot:r.snapshot,updatedAt:r.updated_at,requestId:r.request_id
});
const draftTable=()=>db.from('ft_change_drafts');
async function activeDraft(bookingId){
  return read(draftTable().select('*').eq('booking_id',bookingId)
    .in('state',knownStates).order('created_at',{ascending:false}).limit(1).maybeSingle());
}
function validateSnapshot(value){
  check(value&&typeof value==='object'&&!Array.isArray(value));
  check(value.x&&typeof value.x==='object'&&!Array.isArray(value.x),'Flight-change details are required.');
  const serialized=JSON.stringify(value);
  check(serialized.length<=260000,'Draft is too large to save.');
  check(!/(?:\d[ -]?){14,19}/.test(JSON.stringify(value.x)),'Do not store card numbers or payment credentials in flight-change drafts.');
  const step=Number(value.step);
  check(approved(step)&&step<=3,'Invalid workflow step.');
  if(value.mail)check(typeof value.mail.fingerprint==='string'&&typeof value.mail.html==='string'&&value.mail.html.length<=160000,'Invalid preview.');
  return {snapshot:{x:value.x,preview:value.preview||null,mail:value.mail||null},step};
}
function saveError(e){
  if(e?.code==='23505')crash('DRAFT_ALREADY_EXISTS','Another CRM session created a draft. Reload and resume the existing draft.');
  throw e;
}
export function installFlightChangeDraftRoutes(router,{context,run}){
  // Drafts include payment links and sensitive authorization content: payment-management privilege required.
  router.use('/:id/draft',requirePermission('payments.authorization.manage'));
  router.get('/:id/draft',run(async req=>{
    const c=await context(req),current=sourceFields(c);
    const d=await activeDraft(c.b.id);
    if(!d)return null;
    const changed=changesBetween(d.snapshot?.source,current);
    return {...safeDraft(d),conflict:changed.length>0,changedFields:changed};
  }));

  router.post('/:id/draft',run(async req=>{
    const c=await context(req),source=sourceFields(c),signature=sourceSignature(source);
    const {snapshot,step}=validateSnapshot(req.body);
    const data={...snapshot,source};
    const existing=await activeDraft(c.b.id);
    const nextState=step===3&&snapshot.mail?.fingerprint?'ready':'draft';
    if(existing){
      if(existing.id!==req.body.draftId || existing.revision!==req.body.revision)
        crash('DRAFT_REVISION_CONFLICT','This draft was saved in another session. Review the latest version before making changes.');
      if(existing.state==='sending'||existing.state==='uncertain'||existing.request_id)
        crash('DRAFT_SEND_LOCKED','The email has a pending or uncertain dispatch. Check delivery status before changing the draft.');
      const changed=changesBetween(existing.snapshot?.source,source);
      if(changed.length&&req.body.confirmSourceChanges!==true)
        crash('BOOKING_CHANGED','The booking changed: '+changed.join(', ')+'. Review the current booking before saving.');
      try{
        const updated=await read(draftTable().update({
          snapshot:data,workflow_step:step,source_signature:signature,
          revision:existing.revision+1,state:nextState,actor:actor(req),updated_at:now()
        }).eq('id',existing.id).eq('booking_id',c.b.id).eq('revision',existing.revision)
          .in('state',['draft','ready','failed']).select('*').maybeSingle());
        if(!updated)crash('DRAFT_REVISION_CONFLICT','Another session updated this draft. Reopen the saved copy before continuing.');
        return {...safeDraft(updated),conflict:false};
      }catch(e){saveError(e)}
    }
    if(req.body.draftId||req.body.revision)crash('DRAFT_NOT_FOUND','The original draft is no longer available. Reopen the booking.');
    try{
      const created=await read(draftTable().insert({
        booking_id:c.b.id,actor:actor(req),snapshot:data,workflow_step:step,
        state:nextState,source_signature:signature
      }).select('*').single());
      return {...safeDraft(created),conflict:false};
    }catch(e){saveError(e)}
  }));

  router.post('/:id/draft/resume',run(async req=>{
    const c=await context(req),d=await activeDraft(c.b.id);
    if(!d||d.id!==req.body.draftId)crash('DRAFT_NOT_FOUND','Saved flight-change draft unavailable.');
    await read(db.from('ft_change_draft_events').insert({
      draft_id:d.id,booking_id:c.b.id,actor:actor(req),event:'draft_resumed',revision:d.revision,
      details:{step:d.workflow_step}
    }).select('id').single());
    const changed=changesBetween(d.snapshot?.source,sourceFields(c));
    return {...safeDraft(d),conflict:changed.length>0,changedFields:changed};
  }));

  router.post('/:id/draft/reset',run(async req=>{
    const c=await context(req),d=await activeDraft(c.b.id);
    if(!d)return {archived:false};
    if(d.id!==req.body.draftId||d.revision!==req.body.revision)
      crash('DRAFT_REVISION_CONFLICT','This draft was updated in another session.');
    if(d.request_id||['sending','uncertain'].includes(d.state))
      crash('DRAFT_SEND_LOCKED','An email request has already been created. Reconcile the delivery before starting another.');
    const updated=await read(draftTable().update({state:'archived',actor:actor(req),updated_at:now()})
      .eq('id',d.id).eq('revision',d.revision).select('id').maybeSingle());
    if(!updated)crash('DRAFT_REVISION_CONFLICT','Draft changed. Refresh before starting a new one.');
    return {archived:true};
  }));

  router.get('/:id/draft/history',run(async req=>{
    const c=await context(req);
    return read(db.from('ft_change_draft_events').select('id,event,revision,actor,details,created_at,draft_id')
      .eq('booking_id',c.b.id).order('created_at',{ascending:false}).limit(150));
  }));

  router.post('/:id/draft/send',run(async req=>{
    const c=await context(req),b=c.b;
    const d=await read(draftTable().select('*').eq('booking_id',b.id)
      .eq('id',req.body.draftId).maybeSingle());
    if(!d)crash('DRAFT_NOT_FOUND','Your saved draft could not be found.');
    if(d.state==='sent'){
      const sent=await read(db.from('ft_change_dispatches')
        .select('request_id,sent_at,provider_id').eq('draft_id',d.id).maybeSingle());
      return {status:'sent',requestId:sent?.request_id,sentAt:sent?.sent_at,providerId:sent?.provider_id};
    }
    if(d.revision!==req.body.revision)crash('DRAFT_REVISION_CONFLICT','A newer draft exists. Review it before sending.');
    const changes=changesBetween(d.snapshot?.source,sourceFields(c));
    if(changes.length)crash('BOOKING_CHANGED','The booking changed: '+changes.join(', ')+'. Review the updated booking before sending.');
    if(!d.snapshot?.mail?.fingerprint||d.snapshot.mail.fingerprint!==req.body.fingerprint)
      crash('DRAFT_PREVIEW_CONFLICT','Review the latest email preview before sending.');
    check(process.env.RESEND_API_KEY&&b.email,'Email delivery unavailable.');
    const x=d.snapshot.x,journeys=[];
    const q=build(b,c.people,c.legs,x,getAirlineName,j=>journeys.push(j));
    q.termsVersion=version;q.policyText=conditions(q);
    if(x.order){check(/^FT-[a-f0-9-]{36}$/.test(x.order));q.order=x.order}
    q.summary.splice(-2,0,'Terms '+version,...q.policyText.slice(0,-1));
    let to=b.email;
    if(q.method==='saved'){
      const card=await read(db.from('booking_payment_methods')
        .select('id,provider_payment_method_id,billing_address_line1,card_brand,card_last4,card_exp_month,card_exp_year,billing_city,billing_country,billing_email,cardholder_name')
        .eq('booking_id',b.id).eq('tokenization_status','TOKENIZED')
        .is('removed_at',null).not('provider_payment_method_id','is',null).single());
      check(x.reuse===true&&card.billing_email&&card.cardholder_name&&/^\d{4}$/.test(card.card_last4)&&card.card_brand&&
       Number(card.card_exp_month)>=1&&Number(card.card_exp_month)<=12&&Date.UTC(Number(card.card_exp_year),Number(card.card_exp_month),1)>Date.now(),
       'Verify the saved card and billing contact again.');
      q.card=field(card.card_brand,30)+' ending '+card.card_last4;
      q.methodRef=card.id;q.providerHash=hash(card.provider_payment_method_id);q.last4=card.card_last4;
      q.billing=[card.billing_address_line1?'••••':'',card.billing_city,card.billing_country].filter(Boolean).join(', ');
      q.holder=field(card.cardholder_name,100);to=card.billing_email;
    }
    check(/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to),'Verify recipient.');
    const fingerprint=hash(JSON.stringify([q,to,journeys]));
    if(fingerprint!==req.body.fingerprint)
      crash('DRAFT_PREVIEW_CONFLICT','The booking or preview changed. Review and save the latest email before sending.');

    // Checkout URLs are intentionally single-use across requests, even voided ones.
    // If this draft already created a request, the same link belongs to that request.
    if(q.checkout&&!d.request_id){
      const existing=await read(db.from('ft_flight_changes').select('id')
        .eq('quote->>checkout',q.checkout).limit(1));
      if(existing?.length)crash('PAYMENT_LINK_ALREADY_USED',
        'This checkout link was used on an earlier flight-change request. Enter a new, unique payment link and save your draft.');
    }
    const token=crypto.randomBytes(32).toString('hex');
    const until=new Date(Math.min(q.deadline,Date.now()+30*60000)).toISOString();
    const link=available(q)?'https://www.faretransit.com/change-review.html#'+token:null;
    if(!link)q.requestStatus='Quote only';
    const email={
      from:process.env.RESEND_FROM||'FareTransit LLC <support@faretransit.com>',
      recipient:to,subject:q.subject,
      html:renderChangeProposal(q,journeys,link,getAirlineName,env),
      text:renderChangeProposalText(q,link)
    };
    const quote={...q,mailJourneys:journeys,billingRecipient:q.method==='saved'?to:undefined};
    const result=await db.rpc('ft_claim_change_dispatch',{
      p_draft_id:d.id,p_booking_id:b.id,p_expected_revision:d.revision,
      p_source_signature:d.source_signature,p_fingerprint:fingerprint,
      p_quote:quote,p_recipient:to,p_actor:actor(req),
      p_expires_at:until,p_token_hash:link?hash(token):null,p_email_payload:email
    });
    if(result.error){
      console.error('[FlightChangeDraft] dispatch reservation failed',{
        bookingId:b.id,draftId:d.id,dbCode:result.error.code,dbMessage:result.error.message,
        dbConstraint:result.error.details?.slice(0,200)
      });
      if(result.error.code==='23505'&&/ft_change_checkout/.test(result.error.message+' '+result.error.details))
        crash('PAYMENT_LINK_ALREADY_USED','This checkout link is already associated with a flight-change request. Enter a new payment link and save your draft.');
      if(result.error.code==='23505'&&/ft_change_order/.test(result.error.message+' '+result.error.details))
        crash('ORDER_ALREADY_USED','This payment order reference belongs to an earlier request. Generate a new order reference.');
      if(/DRAFT_REVISION_CONFLICT/.test(result.error.message))crash('DRAFT_REVISION_CONFLICT','The draft changed in another session.');
      if(/DRAFT_PREVIEW_CONFLICT|DRAFT_SOURCE_CONFLICT/.test(result.error.message))
        crash('DRAFT_PREVIEW_CONFLICT','The saved email is no longer current. Review the latest version.');
      throw result.error;
    }
    const claim=result.data;
    if(!claim.sendNow)return claim;
    const provider=new Resend(process.env.RESEND_API_KEY);
    try{
      const savedEmail=claim.email;
      const delivery=await provider.emails.send({
        from:savedEmail.from,to:[savedEmail.recipient],
        subject:savedEmail.subject,text:savedEmail.text,html:savedEmail.html
      },{idempotencyKey:claim.key});
      if(!delivery.data?.id){
        const error=delivery.error||{name:'unknown'};
        const definitelyRejected=['validation_error','invalid_api_key','missing_api_key','invalid_from_address','invalid_to_address',
          'invalid_idempotency_key','invalid_idempotent_request'].includes(error.name);
        const state=definitelyRejected?'failed':'uncertain';
        await db.rpc('ft_finish_change_dispatch',{
          p_dispatch_id:claim.dispatchId,p_state:state,
          p_error_code:String(error.name||'PROVIDER_UNCONFIRMED').slice(0,90)
        });
        crash(state==='failed'?'EMAIL_PROVIDER_REJECTED':'DELIVERY_UNCERTAIN',
          state==='failed'?'Email provider rejected the request. The draft is saved; check configuration before retrying.'
          :'Email delivery is unconfirmed. Do not start another request. Check history before retrying.');
      }
      const done=await db.rpc('ft_finish_change_dispatch',{
        p_dispatch_id:claim.dispatchId,p_state:'sent',p_provider_id:delivery.data.id
      });
      if(done.error){
        console.error('[FlightChangeDraft] confirmed provider email but failed database finalize',
          {draftId:d.id,dispatchId:claim.dispatchId,dbCode:done.error.code});
        crash('DELIVERY_UNCERTAIN','Provider accepted the email, but CRM confirmation failed. Do not resend until reconciled.');
      }
      return done.data;
    }catch(e){
      if(e.safe)throw e;
      console.error('[FlightChangeDraft] email provider exception',{draftId:d.id,name:e?.name,code:e?.code});
      // Unknown network/provider outcome. Keep the same immutable payload and
      // provider idempotency key; retry only within the provider retention window.
      await db.rpc('ft_finish_change_dispatch',{
        p_dispatch_id:claim.dispatchId,p_state:'uncertain',
        p_error_code:String(e?.name||'NETWORK_UNCERTAIN').slice(0,90)
      });
      crash('DELIVERY_UNCERTAIN','Email delivery could not be confirmed. Progress is saved; reconcile the dispatch before retrying.');
    }
  }));

  router.get('/:id/draft/dispatch',run(async req=>{
    const c=await context(req);
    const draftId=typeof req.query.draftId==='string'?req.query.draftId:null;
    if(draftId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(draftId))
      crash('INVALID_DRAFT_ID','Invalid draft reference.',400);
    const d=draftId
      ?await read(draftTable().select('id').eq('id',draftId).eq('booking_id',c.b.id).maybeSingle())
      :await activeDraft(c.b.id);
    if(!d)return null;
    return read(db.from('ft_change_dispatches')
      .select('id,request_id,state,attempts,attempted_at,sent_at,provider_id,error_code,created_at')
      .eq('draft_id',d.id).maybeSingle());
  }));
}
