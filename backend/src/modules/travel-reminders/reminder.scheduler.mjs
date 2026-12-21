import {createHash} from 'node:crypto';
import {airportTimeZone,scheduledInstant,arrivalDateForDisplay} from '../../shared/utils/flight-schedule-details.mjs';
export const STAGES=['7d','5d','3d','24h'];
const H=3600000,D=24*H;
const str=v=>String(v??'').trim();
const upper=v=>str(v).toUpperCase();
export const isCurrentBookingSource=row=>Boolean(row?.id&&!row.deleted_at&&!['CANCELLED','CANCELED','REFUNDED','VOID','VOIDED'].includes(upper(row.status)));
// A current source is not necessarily eligible to receive customer email.
export function isTicketedReminderEligible(j,booking,config,recipient,trigger,now=Date.now()){
 if(!j||j.source_type!=='booking'||upper(j.source_status)!=='TICKETED'||j.status!=='active'||j.excluded||j.opted_out||j.cancelled_by_admin)return false;
 if(!ticketEligible(booking)||booking.id!==j.source_id||upper(booking.status)!=='TICKETED')return false;
 if(!config||config.dry_run!==false||config.allow_booking!==true)return false;
 if(trigger!=='manual'&&trigger!=='automatic')return false;
 if(trigger==='automatic'&&config.enabled!==true)return false;
 if(!validEmail(recipient)||str(recipient).toLowerCase()!==str(j.customer_email).toLowerCase()||str(recipient).toLowerCase()!==str(booking.email).toLowerCase())return false;
 if(booking.segments){
  const current=normalizeSource(booking,'booking',now).record;
  if(current.status!=='active'||departureIdentity(current)!==departureIdentity(j)||current.route!==j.route)return false;
 }
 const depart=Date.parse(j.departure_at);
 return Number.isFinite(depart)&&depart>now+(trigger==='automatic'?2*H:0);
}
const iso=n=>Number.isFinite(n)?new Date(n).toISOString():null;
const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(v))&&str(v).length<=254;
const fingerprint=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const epoch=v=>v?Date.parse(v):NaN;
const airport=v=>/^[A-Z]{3}$/.test(upper(v))?upper(v):'';
const canonicalName=v=>upper(v).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');
function firstFlight(segments){
 const out=segments.filter(s=>s.direction!=='inbound');
 return out[0]||null;
}
export function summarizeRoute(segments){
 const out=segments.filter(s=>s.direction!=='inbound'),back=segments.filter(s=>s.direction==='inbound');
 if(!out.length)return '';
 const continuous=a=>a.every((s,i)=>airport(s.from)&&airport(s.to)&&(!i||airport(a[i-1].to)===airport(s.from)));
 const a=airport(out[0].from),b=airport(out.at(-1).to);
 if(!a||!b||!continuous(out))return 'Multi-city / route needs review';
 if(!back.length)return a+' → '+b;
 if(continuous(back)&&airport(back[0].from)===b&&airport(back.at(-1).to)===a)return a+' ↔ '+b;
 return a+' → '+b+' / '+(airport(back[0].from)||'?')+' → '+(airport(back.at(-1).to)||'?');
}
export function ticketEligible(row){
 const ticket=upper(row?.ticket_status);
 return isCurrentBookingSource(row)&&upper(row.status)==='TICKETED'&&
  upper(row.payment_status)!=='REFUNDED'&&(!ticket||['TICKETED','ISSUED','FULLY_TICKETED'].includes(ticket));
}
// Use airport-local calendar dates, never the agent's timezone. Some GDS rows
// carry a day offset in the clock even when arrivalDate was already advanced.
export function lifecycle(row,now=Date.now()){
 const segments=row.segments||[];
 const review={status:'needs_review',issue:'Verify itinerary dates and airport timezones'};
 if(!segments.length||segments[0].direction==='inbound'||
   (row.itinerary_type==='ROUND_TRIP'&&!segments.some(s=>s.direction==='inbound')))return review;
 let first=null,previous=null,last=null;
 for(const leg of segments){
  const start=scheduledInstant(leg.departureDate,leg.departureTime,leg.from);
  if(!Number.isFinite(start)||(previous!==null&&start<=previous))return review;
  first??=start;
  const raw=str(leg.arrivalTime),offset=raw.match(/([+-]\d)$/);
  const days=offset?Number(offset[1]):leg.nextDay?1:0;
  let date=leg.arrivalDate||leg.departureDate;
  if(days&&date===leg.departureDate)date=iso(Date.parse(date)+days*D).slice(0,10);
  const time=offset?raw.slice(0,-offset[1].length):raw;
  if(!raw){last=null;previous=start;continue;}
  date=arrivalDateForDisplay({departureDate:leg.departureDate,departureTime:leg.departureTime,
   arrivalDate:date,arrivalTime:time,originCode:leg.from,destinationCode:leg.to});
  last=scheduledInstant(date,time,leg.to);
  if(!Number.isFinite(last)||last<=start)return review;
  previous=last;
 }
 if(first<=now&&last===null)return review;
 return {status:first>now?'active':last>now?'in_progress':'completed',final_arrival_at:iso(last)};
}
export function normalizeSource(row,type,now=Date.now()){
 const segs=Array.isArray(row.segments)?row.segments:[],first=firstFlight(segs);
 const date=str(first?.departureDate),time=str(first?.departureTime),origin=airport(first?.from);
 const zone=airportTimeZone(origin),depart=first?scheduledInstant(date,time,origin):null;
 const back=segs.find(s=>s.direction==='inbound');
 const pnr=upper(type==='booking'?(row.multi_reservation?'':row.pnr):row.refs?.find(r=>upper(r.carrier)===upper(first?.carrier)&&str(r.pnr))?.pnr||row.refs?.[0]?.pnr);
 const name=str(row.customer_name),email=str(row.customer_email).toLowerCase();
 const carrier=upper(first?.carrier),flight=upper(first?.flight).replace(/\s+/g,'');
 const route=summarizeRoute(segs);
 const status=upper(row.status),sourceStatus=type==='direct'?'SENT':status;
 const positive=type==='direct'||ticketEligible(row);
 const travel=lifecycle(row,now);
 const cancelled=type==='booking'&&!isCurrentBookingSource(row);
 const issue=type==='booking'&&row.multi_reservation?'Multiple airline reservations require reminder review':
  type==='direct'&&Number(row.current_revision)!==Number(row.revision)?'Unsent ticket revision needs review':
  type==='direct'&&['bounced','complained','suppressed','failed'].includes(str(row.provider_status))?'Primary ticket delivery needs attention':
  !first||!validDate(date)?'Missing outbound departure date':
  back&&validDate(str(back.departureDate))&&validDate(date)&&str(back.departureDate)<date?'Return departure precedes outbound departure':
  !zone?'Unknown departure airport timezone':
  depart===null?'Missing or ambiguous departure time':
  !validEmail(email)?'Missing or invalid primary email':
  !name?'Missing primary passenger':travel.issue||null;
 const eligibleAt=type==='direct'?row.sent_at:(row.ticketed_at||row.last_communication_at||row.ticket_issued_at||row.created_at);
 const identity=pnr&&canonicalName(name)&&carrier&&flight&&validDate(date)&&origin&&airport(first?.to)?
  fingerprint([pnr,canonicalName(name),carrier,flight,date,origin,airport(first?.to)]):null;
 // Weak identity is for conflict detection only; never silently merge a weak match.
 const weak=canonicalName(name)&&flight&&validDate(date)&&origin?fingerprint([canonicalName(name),carrier,flight,date,origin,airport(first?.to)]):null;
 const result={source_type:type,source_id:row.id,reference:row.reference||row.id,customer_name:name,customer_email:email,customer_phone:str(row.customer_phone),
  route,departure_date:validDate(date)?date:null,departure_at:iso(depart??NaN),departure_timezone:zone,departure_time:time||null,
  return_date:validDate(str(back?.departureDate))?str(back.departureDate):null,passenger_count:Number(row.passenger_count)||null,
  airline:str(row.airline_name)||carrier||null,pnr:pnr||null,identity_key:identity,
  eligible_at:Number.isFinite(epoch(eligibleAt))?iso(epoch(eligibleAt)):null,last_communication_at:Number.isFinite(epoch(type==='direct'?row.sent_at:row.last_communication_at))?iso(epoch(type==='direct'?row.sent_at:row.last_communication_at)):null,
  source_revision:type==='direct'?String(row.revision):String(row.updated_at||row.created_at),
  source_status:sourceStatus,status:cancelled?'cancelled':travel.status==='completed'?'completed':!positive?'pending':issue?'needs_review':travel.status,issue};
 return {record:result,weak,linkedBooking:row.source_booking_id||null};
}
export function departureIdentity(j){return Number.isFinite(epoch(j.departure_at))?iso(epoch(j.departure_at)):j.departure_date||'unknown';}
export function localDue(j,days,sendTime='09:00'){
 if(!validDate(j.departure_date)||!j.departure_timezone)return null;
 const localDate=new Date(Date.parse(j.departure_date+'T00:00:00Z')-days*D).toISOString().slice(0,10);
 // The origin is the first airport in the normalized route.
 return scheduledInstant(localDate,String(sendTime).slice(0,5),str(j.route).slice(0,3));
}
export function planMilestones(j,settings={},now=Date.now(),restoredAt=null,history=[]){
 const latestStage=Math.max(-1,...history.filter(r=>['accepted','processing','uncertain'].includes(r.status)).map(r=>STAGES.indexOf(r.milestone)));
 const dep=epoch(j.departure_at),eligible=epoch(j.eligible_at),last=epoch(j.last_communication_at);
 const ready=Math.max(Number.isFinite(eligible)?eligible:now,Number.isFinite(epoch(restoredAt))?epoch(restoredAt):0);
 const stages=Array.isArray(settings.stages)?settings.stages:STAGES;
 const items=STAGES.map(stage=>{
  let due=stage==='24h'?(Number.isFinite(dep)?dep-D:null):localDue(j,Number.parseInt(stage),settings.local_send_time);
  let state='scheduled',reason=null;
  if(j.excluded){state='excluded';reason='Excluded by administrator';}
  else if(STAGES.indexOf(stage)<=latestStage){state='skipped';reason='Earlier or repeated milestone superseded by delivery history';}
  else if(!stages.includes(stage)){state='skipped';reason='Milestone disabled';}
  else if(j.source_type!=='booking'||upper(j.source_status)!=='TICKETED'){state='skipped';reason='Only ticketed CRM bookings receive reminders';}
  else if(j.status!=='active'){state='skipped';reason=j.issue||('Journey '+j.status);}
  else if(due===null||!Number.isFinite(due)||!Number.isFinite(dep)){state='skipped';reason='Departure time unavailable';}
  else if(dep-now<=2*H){state='skipped';reason='Departure cutoff reached';}
  else if(due<ready){
   if(stage==='24h'&&settings.allow_late!==false&&dep-ready>2*H){
    due=Math.max(ready,Number.isFinite(last)?last+6*H:ready);
    if(due>=dep-2*H){state='skipped';reason='Recent communication / departure cutoff';}
   }else{state='skipped';reason='Confirmed or restored after milestone';}
  }else if(Number.isFinite(last)&&due<last+6*H){due=last+6*H;if(due>=dep-2*H){state='skipped';reason='Recent communication / departure cutoff';}}
  return {milestone:stage,departure_identity:departureIdentity(j),scheduled_at:iso(due??NaN),status:state,skip_reason:reason};
 });
 // If a later milestone is already due, never let a cooldown delay an earlier stage past it.
 for(const x of items){if(x.status!=='scheduled')continue;const later=items.find(y=>STAGES.indexOf(y.milestone)>STAGES.indexOf(x.milestone)&&y.status==='scheduled'&&epoch(y.scheduled_at)<=epoch(x.scheduled_at));if(later){x.status='skipped';x.skip_reason='Superseded by more relevant reminder';}}
 // If several due milestones have accumulated, keep only the latest relevant one.
 const due=items.filter(x=>x.status==='scheduled'&&epoch(x.scheduled_at)<=now).sort((a,b)=>STAGES.indexOf(b.milestone)-STAGES.indexOf(a.milestone));
 for(const x of due.slice(1)){x.status='skipped';x.skip_reason='Superseded by more relevant reminder';}
 return items;
}
export function currentTemplate(j,now=Date.now()){
 const hours=(epoch(j.departure_at)-now)/H;
 return hours<=24?'24h':hours<=72?'3d':hours<=120?'5d':'7d';
}
export function daysLeft(j,now=Date.now()){
 if(!j.departure_date||!j.departure_timezone)return null;
 try{
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:j.departure_timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return Math.round((Date.parse(j.departure_date)-Date.parse(p.year+'-'+p.month+'-'+p.day))/D);
 }catch{return null;}
}
