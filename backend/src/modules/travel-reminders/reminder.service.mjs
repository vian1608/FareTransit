import supabase from '../../integrations/supabase/supabase.client.mjs';
import env from '../../config/env.mjs';
import {normalizeSource,planMilestones,daysLeft,departureIdentity,currentTemplate,validEmail,STAGES,isCurrentBookingSource,isTicketedReminderEligible} from './reminder.scheduler.mjs';
import {renderReminder} from './reminder.templates.mjs';
import {normalizeEmailAttachments} from '../admin/admin.email-attachments.mjs';
const check=({data,error})=>{if(error)throw Error('Travel reminder storage operation failed: '+(error.code||'database'));return data;};
const H=3600000;
const CURRENT='ft_current_booking_reminder_journeys',ATTEMPTS='ft_current_booking_reminder_attempts',SCHEDULE='ft_current_booking_reminder_schedule';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validId=v=>UUID.test(String(v||''));
export async function settings(){return check(await supabase.from('travel_reminder_settings').select('*').eq('id',true).single());}
async function all(table,columns='*'){
 const results=[];
 for(let offset=0;offset<100000;offset+=500){
  const rows=check(await supabase.from(table).select(columns).order('id',{ascending:true}).range(offset,offset+499))||[];
  results.push(...rows);if(rows.length<500)return results;
 }
 throw Error('Travel source scan exceeded safety limit');
}
export async function syncJourneys(now=Date.now()){
 const config=await settings();
 const [bookings,directs,existing,history]=await Promise.all([all('ft_travel_booking_sources'),all('ft_travel_direct_sources'),all('travel_journeys'),all('travel_reminders','id,journey_id,milestone,status')]);
 const histories=new Map();for(const r of history){if(!histories.has(r.journey_id))histories.set(r.journey_id,[]);histories.get(r.journey_id).push(r);}

 const previous=new Map(existing.map(j=>[j.source_type+':'+j.source_id,j]));
 // The current reminder engine schedules outbound journeys only. Until it can
 // verify a reservation-specific flight association, do not use a legacy PNR.
 let reservationRows=[];
 try{reservationRows=await all('booking_airline_reservations','id,booking_id');}
 catch(e){if(!/42P01|PGRST205|PGRST204/.test(e.message))throw e;}
 const grouped=new Set(reservationRows.map(r=>r.booking_id));
 const normalized=bookings.filter(isCurrentBookingSource).map(b=>normalizeSource({...b,multi_reservation:grouped.has(b.id)},'booking',now));
 const bookingMap=new Map(normalized.map(x=>[x.record.source_id,x]));
 const directRows=directs.map(t=>normalizeSource(t,'direct',now));
 // Explicitly linked tickets never form an independent schedule. The CRM lifecycle
 // governs these tickets even when the linked booking is cancelled or trashed.
 for(const d of directRows.filter(x=>x.linkedBooking)){
  const b=bookingMap.get(d.linkedBooking);
  if(b&&d.record.last_communication_at&&(!b.record.last_communication_at||d.record.last_communication_at>b.record.last_communication_at))b.record.last_communication_at=d.record.last_communication_at;
 }
 // Standalone e-tickets are historical only. Linked ticket communications still inform their CRM booking.
 const groups=new Map();
 for(const x of normalized){
  if(!x.weak||x.record.status==='cancelled'||x.record.status==='completed')continue;
  if(!groups.has(x.weak))groups.set(x.weak,[]);
  groups.get(x.weak).push(x);
 }
 // A potential unlinked duplicate is held, not silently merged: different passengers,
 // ticket revisions or reused PNRs must never be assumed to be the same reservation.
 for(const group of groups.values()){
  if(group.length<2)continue;
  for(const x of group){
   x.record.status='needs_review';x.record.issue='Possible duplicate journey; verify and link sources before sending';
  }
 }
 const seen=new Set();
 const ids=new Map();
 for(const {record} of normalized){
  const key=record.source_type+':'+record.source_id;seen.add(key);
  const old=previous.get(key);
  if(old?.cancelled_by_admin)record.status='cancelled';
  const merged={...record,excluded:Boolean(old?.excluded||old?.opted_out)};
  const plan=planMilestones(merged,config,now,old?.resume_at,histories.get(old?.id)||[]);
  const id=check(await supabase.rpc('ft_reconcile_travel_journey',{p_record:record,p_plan:plan}));
  ids.set(key,id);
 }
 // Explicit linkage remains visible and is not used to create another schedule.
 for(const d of directRows.filter(x=>x.linkedBooking)){
  const jid=ids.get('booking:'+d.linkedBooking);
  if(jid&&!previous.has('direct:'+d.record.source_id))check(await supabase.from('travel_journey_sources').upsert({source_type:'direct',source_id:d.record.source_id,journey_id:jid,source_revision:d.record.source_revision},{onConflict:'source_type,source_id'}));
 }
 // Do not delete historical journeys; a disappearing source (including permanent
 // deletion, lost verification or newly linked ticket) must suppress pending jobs.
 for(const old of existing){
  if(seen.has(old.source_type+':'+old.source_id))continue;
  const record={...old,status:'cancelled',issue:'Source no longer independently eligible'};
  check(await supabase.rpc('ft_reconcile_travel_journey',{p_record:record,p_plan:planMilestones(record,config,now,old.resume_at)}));
 }
 return {scanned:normalized.length,active:normalized.filter(x=>x.record.status==='active').length,review:normalized.filter(x=>x.record.status==='needs_review').length};
}
export async function journey(id){if(!validId(id))return null;return check(await supabase.from(CURRENT).select('*').eq('id',id).maybeSingle());}
export async function journeyDetail(id){
 const j=await journey(id);if(!j)return null;
 const [reminders,attempts,sources]=await Promise.all([
  supabase.from('travel_reminders').select('*').eq('journey_id',id).order('scheduled_at',{ascending:true}),
  supabase.from('travel_reminder_attempts').select('id,reminder_id,trigger_type,recipient_email,subject,status,provider_message_id,delivery_status,open_count,delivered_at,reason,last_error,requested_by,created_at,accepted_at,resend_of_id').eq('journey_id',id).order('created_at',{ascending:false}).limit(100),
  supabase.from('travel_journey_sources').select('source_type,source_id').eq('journey_id',id)
 ]);
 return {...j,days_left:daysLeft(j),reminders:check(reminders),attempts:check(attempts),sources:check(sources)};
}
export async function listJourneys({source='',status='',search='',offset=0,limit=25}={}){
 let q=supabase.from(CURRENT).select('*',{count:'exact'});
 if(source==='direct'||status==='cancelled')return {data:[],total:0,settings:await settings()};
 if(status==='excluded')q=q.eq('excluded',true);
 else if(status==='active')q=q.eq('status','active').eq('excluded',false);
 else if(status==='upcoming')q=q.eq('status','active').eq('excluded',false).lte('departure_at',new Date(Date.now()+7*24*H).toISOString());
 else if(status==='issues'){
  const issues=await supabase.from(ATTEMPTS).select('journey_id').or('status.in.(failed,uncertain),delivery_status.in.(bounced,complained,suppressed,failed)').limit(1000);
  const ids=[...new Set(check(issues).map(x=>x.journey_id))];
  if(!ids.length)return {data:[],total:0,settings:await settings()};
  q=q.in('id',ids);
 }
 else if(['needs_review','completed','pending','cancelled'].includes(status))q=q.eq('status',status);
 const term=String(search).trim().replace(/[%_,()\\]/g,' ').slice(0,100);
 if(term)q=q.or(['reference','customer_name','customer_email','customer_phone','route'].map(c=>c+'.ilike.%'+term+'%').join(','));
 const result=await q.order('departure_at',{ascending:true,nullsFirst:false}).order('id',{ascending:true}).range(offset,offset+limit-1);
 const rows=check(result)||[];
 const ids=rows.map(j=>j.id);
 const reminders=ids.length?check(await supabase.from('travel_reminders').select('journey_id,milestone,departure_identity,scheduled_at,status,skip_reason').in('journey_id',ids)):[]; 
 return {data:rows.map(j=>({...j,days_left:daysLeft(j),reminders:reminders.filter(r=>r.journey_id===j.id&&r.departure_identity===departureIdentity(j))})),total:result.count||0,settings:await settings()};
}
export async function metrics(){
 const statuses=['active','needs_review','pending','completed'];
 const counts=await Promise.all(statuses.map(s=>supabase.from(CURRENT).select('id',{count:'exact',head:true}).eq('status',s).eq('excluded',false)));
 for(const r of counts)check(r);
 const excluded=await supabase.from(CURRENT).select('id',{count:'exact',head:true}).eq('excluded',true);
 const accepted=await supabase.from(ATTEMPTS).select('id',{count:'exact',head:true}).eq('status','accepted');
 const issues=await supabase.from(ATTEMPTS).select('id',{count:'exact',head:true}).or('status.in.(failed,uncertain),delivery_status.in.(bounced,complained,suppressed,failed)');
 const scheduled=await supabase.from(SCHEDULE).select('id',{count:'exact',head:true}).in('status',['scheduled','queued']);
 const [delivered,unconfirmed,lastRun]=await Promise.all([supabase.from(ATTEMPTS).select('id',{count:'exact',head:true}).not('delivered_at','is',null),supabase.from(ATTEMPTS).select('id',{count:'exact',head:true}).eq('status','accepted').is('delivery_status',null),supabase.from('travel_reminder_worker_runs').select('scheduled_at,completed_at,status,summary').order('scheduled_at',{ascending:false}).limit(1).maybeSingle()]);
 for(const r of [delivered,unconfirmed,lastRun])check(r);
 const upcoming=await supabase.from(CURRENT).select('id',{count:'exact',head:true}).eq('status','active').eq('excluded',false).lte('departure_at',new Date(Date.now()+168*H).toISOString());
 for(const r of [excluded,accepted,issues,scheduled,upcoming])check(r);
 return {...Object.fromEntries(statuses.map((s,i)=>[s,counts[i].count||0])),excluded:excluded.count||0,accepted:accepted.count||0,issues:issues.count||0,scheduled:scheduled.count||0,upcoming:upcoming.count||0,delivered:delivered.count||0,unconfirmed:unconfirmed.count||0,lastRun:lastRun.data||null};
}
export async function reconcileProviderStatus(id){
 if(!validId(id))throw Error('Invalid attempt reference');
 const a=check(await supabase.from(ATTEMPTS).select('id,provider_message_id').eq('id',id).maybeSingle());
 if(!a?.provider_message_id)throw Error('No provider message ID available. Do not resend until reconciled.');
 if(!env.resendApiKey)throw Error('Email provider is not configured.');
 check(await supabase.rpc('ft_replay_reminder_events',{p_provider_id:a.provider_message_id}));
 const response=await fetch('https://api.resend.com/emails/'+encodeURIComponent(a.provider_message_id),{headers:{Authorization:'Bearer '+env.resendApiKey},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Provider status unavailable (HTTP '+response.status+'). Verify Resend read permissions.');
 const data=await response.json(),kind=String(data.last_event||'').replace(/^email\./,'');
 if(!['sent','delivered','delivery_delayed','bounced','failed','complained','suppressed','opened','clicked'].includes(kind))throw Error('Provider returned no recognized delivery event.');
 const observed=new Date().toISOString();
 check(await supabase.rpc('ft_record_travel_reminder_event',{p_provider_id:a.provider_message_id,p_kind:kind,p_occurred_at:observed,p_event_id:'status:'+a.id+':'+kind}));
 return {kind,observed_at:observed};
}
export async function setPreference(id,action,actor,reason){
 if(!validId(id)||!['exclude','restore','opt_out'].includes(action))throw Error('Invalid journey or action');
 if(!await journey(id))throw Error('Current CRM booking not found');
 const ok=check(await supabase.rpc('ft_set_travel_preference',{p_id:id,p_action:action,p_actor:actor,p_reason:String(reason||'').slice(0,500)||null}));
 if(!ok)throw Error('Preference could not be changed');
 if(action==='restore')await syncJourneys();
 return journeyDetail(id);
}
export async function updateSettings(body){
 const patch={updated_at:new Date().toISOString(),allow_direct:false};
 for(const k of ['enabled','dry_run','allow_booking','allow_late'])if(typeof body[k]==='boolean')patch[k]=body[k];
 if(Array.isArray(body.stages))patch.stages=STAGES.filter(s=>body.stages.includes(s));
 if(/^(08|09|10|12):00$/.test(body.local_send_time||''))patch.local_send_time=body.local_send_time;
 // Independent deployment-level kill switch: never activate delivery from an
 // unreviewed build, even if an admin accidentally changes a UI setting.
 if((patch.enabled===true||patch.dry_run===false)&&process.env.TRAVEL_REMINDER_SEND_ENABLED!=='true')throw Error('Delivery activation requires deployment approval');
 return check(await supabase.from('travel_reminder_settings').update(patch).eq('id',true).select('*').single());
}
export function sendConfigured(){return process.env.TRAVEL_REMINDER_SEND_ENABLED==='true'&&Boolean(env.resendApiKey);}
async function blockedRecipient(email){
 const rows=check(await supabase.from('travel_reminder_attempts').select('id').eq('recipient_email',email).in('delivery_status',['bounced','complained','suppressed']).limit(1));
 return rows.length>0;
}
async function currentTicketedBooking(j){
 if(!j||j.source_type!=='booking')return null;
 return check(await supabase.from('bookings').select('id,status,deleted_at,email').eq('id',j.source_id).maybeSingle());
}
async function submitAttempt(attempt,attachments=[]){
 // Recheck configuration, suppression, the current journey and live booking
 // just before provider submission. Never send on a stale CRM snapshot.
 const [live,config]=await Promise.all([journey(attempt.journey_id),settings()]);
 const blocked=await blockedRecipient(attempt.recipient_email);
 const booking=await currentTicketedBooking(live);
 if(!sendConfigured()||blocked||!isTicketedReminderEligible(live,booking,config,attempt.recipient_email,attempt.trigger_type)){
  return check(await supabase.from('travel_reminder_attempts').update({status:'failed',last_error:'Booking or recipient no longer eligible for travel reminders'}).eq('id',attempt.id).eq('status','processing').select('id,status,provider_message_id,accepted_at,last_error').single());
 }

 // Never automatically retry an uncertain network response. The persisted request
 // ID is also used as the provider idempotency key; provider acceptance is not delivery.
 let outcome;
 try{
  const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.resendApiKey,'Content-Type':'application/json','Idempotency-Key':'ft-reminder-'+attempt.id},body:JSON.stringify({from:env.resendFrom||'FareTransit <support@faretransit.com>',to:[attempt.recipient_email],reply_to:'support@faretransit.com',tags:[{name:'category',value:'travel-reminder'},{name:'ft_delivery',value:attempt.id}],subject:attempt.subject,html:attempt.html,text:attempt.plain_text,...(attachments.length?{attachments}:{})})});
  const data=await response.json().catch(()=>({}));
  outcome=response.ok&&data.id?{status:'accepted',provider_message_id:data.id,accepted_at:new Date().toISOString(),last_error:null}:response.status>=400&&response.status<500?{status:'failed',last_error:'Provider rejected request (HTTP '+response.status+')'}:{status:'uncertain',last_error:'Provider outcome requires reconciliation'};
 }catch{outcome={status:'uncertain',last_error:'Provider outcome requires reconciliation'};}
 const saved=check(await supabase.from('travel_reminder_attempts').update(outcome).eq('id',attempt.id).select('id,status,provider_message_id,accepted_at,last_error').single());
 if(saved.provider_message_id){try{check(await supabase.rpc('ft_replay_reminder_events',{p_provider_id:saved.provider_message_id}));}catch{/* Preserve accepted submission; reconciliation can replay the durable inbox. */}}
 return saved;
}
export async function preview(id,stage){
 const j=await journey(id);if(!j)throw Error('Journey not found');
 const chosen=stage==='general'||STAGES.includes(stage)?stage:currentTemplate(j);
 return {...renderReminder(j,chosen),stage:chosen,recipient:j.customer_email};
}
async function insertAttempt(j,stage,requestId,trigger,actor,reason,recipient,reminder=null,resendOf=null,attachmentInfo=null){
 const email=String(recipient||j.customer_email||'').trim().toLowerCase();
 // Restrict to the verified primary contact. Alternate addresses need a separate
 // recipient authorization workflow; a text field is not proof of authorization.
 if(!validEmail(email)||email!==j.customer_email||await blockedRecipient(email))throw Error('Primary recipient is unavailable or suppressed');
 const [live,config]=await Promise.all([journey(j.id),settings()]);
 if(!isTicketedReminderEligible(live,await currentTicketedBooking(live),config,email,trigger))throw Error('Journey is not eligible');
 const content=renderReminder(live,stage);
 const r=await supabase.from('travel_reminder_attempts').insert({journey_id:j.id,reminder_id:reminder,request_id:requestId,trigger_type:trigger,recipient_email:email,subject:content.subject,html:content.html,plain_text:content.text,status:'processing',requested_by:actor||null,reason:String(reason||'').slice(0,500)||null,resend_of_id:resendOf,...(attachmentInfo?{attachment_manifest:attachmentInfo.metadata,attachment_fingerprint:attachmentInfo.fingerprint}:{})}).select('*').single();
 if(r.error?.code==='23505'){
  const existing=check(await supabase.from('travel_reminder_attempts').select('id,status,journey_id,attachment_fingerprint').eq('request_id',requestId).single());
  if(existing.journey_id!==j.id||((existing.attachment_fingerprint||'none')!==(attachmentInfo?.fingerprint||'none')))throw Error('Request ID already used with different attachments or journey');
  return {duplicate:true,id:existing.id,status:existing.status};
 }
 return check(r);
}
export async function manualSend(id,body,actor){
 if(!sendConfigured())throw Error('Email delivery is not activated');
 const config=await settings();if(config.dry_run||!config.allow_booking)throw Error('CRM reminder delivery is disabled');
 if(body.confirm!==true||!validId(body.requestId))throw Error('Explicit recipient confirmation and request ID required');
 await syncJourneys();
 const j=await journey(id);if(!j)throw Error('Journey not found');
 let original=null;
 if(body.resendOf){
  if(!validId(body.resendOf))throw Error('Invalid original reminder');
  original=check(await supabase.from('travel_reminder_attempts').select('id,status,journey_id').eq('id',body.resendOf).eq('journey_id',id).maybeSingle());
  if(!original||original.status==='processing'||original.status==='uncertain')throw Error('Reconcile previous delivery before resending');
 }
 const attachments=normalizeEmailAttachments(body.attachments);
 const stage=STAGES.includes(body.stage)||body.stage==='general'?body.stage:currentTemplate(j);
 const a=await insertAttempt(j,stage,'manual:'+body.requestId,'manual',actor,body.reason,body.recipient,null,original?.id,attachments);
 if(a.duplicate)return a;
 return submitAttempt(a,attachments.attachments);
}
export async function runWorker({max=5,now=Date.now()}={}){
 const scan=await syncJourneys(now);
 const config=await settings();
 if(!sendConfigured()||!config.enabled||config.dry_run||!config.allow_booking)return {...scan,sent:0,dryRun:true};
 // Any expired processing lease is an unknown send outcome, not a safe retry.
 check(await supabase.from('travel_reminders').update({status:'uncertain',skip_reason:'Expired processing lease; reconcile before retry'}).eq('status','processing').lt('lease_until',new Date(now).toISOString()));
 let sent=0;
 for(let i=0;i<Math.min(10,max);i++){
  const rows=check(await supabase.rpc('ft_claim_travel_reminder'))||[];
  const r=rows[0];if(!r)break;if(r.status!=='processing')continue;
  try{
   // Refresh source facts immediately before sending, preserving exclusion/opt-out.
   await syncJourneys(Date.now());
   const [j,current,claimed]=await Promise.all([journey(r.journey_id),settings(),supabase.from('travel_reminders').select('status').eq('id',r.id).single().then(check)]);
   if(claimed?.status!=='processing'||!j||j.source_type!=='booking'||j.source_status!=='TICKETED'||j.excluded||j.opted_out||j.status!=='active'||departureIdentity(j)!==r.departure_identity||!current.enabled||current.dry_run||!current.stages.includes(r.milestone)||(j.source_type==='booking'?!current.allow_booking:!current.allow_direct)||Date.parse(j.departure_at)<=Date.now()+2*H||await blockedRecipient(j.customer_email)){
    check(await supabase.from('travel_reminders').update({status:'skipped',skip_reason:'Eligibility changed before send'}).eq('id',r.id).eq('status','processing'));continue;
   }
   const a=await insertAttempt(j,r.milestone,'auto:'+r.id,'automatic',null,null,j.customer_email,r.id);
   const outcome=a.duplicate?a:await submitAttempt(a);
   check(await supabase.from('travel_reminders').update({status:outcome.status==='accepted'?'accepted':outcome.status==='failed'?'failed':'uncertain',accepted_at:outcome.accepted_at||null,lease_until:null,skip_reason:outcome.last_error||null}).eq('id',r.id).eq('status','processing'));
   if(outcome.status==='accepted')sent++;
  }catch{
   check(await supabase.from('travel_reminders').update({status:'uncertain',skip_reason:'Worker stopped before outcome was established',lease_until:null}).eq('id',r.id).eq('status','processing'));
  }
 }
 return {...scan,sent,dryRun:false};
}
