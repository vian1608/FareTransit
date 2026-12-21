import {lifecycle,ticketEligible,daysLeft,departureIdentity} from './reminder.scheduler.mjs';
import {scheduledInstant} from '../../shared/utils/flight-schedule-details.mjs';
const H=3600000;
const suppressed=j=>j.excluded||j.opted_out||j.cancelled_by_admin;
const fields=['customer_name','reference','customer_phone','route','customer_email'];

export function project(row,config,now){
 const {segments,live_status,live_email,multi_reservation,...j}=row;
 const trip=lifecycle(row,now);
 const first=segments?.[0];
 const eligible=ticketEligible({...row,status:live_status});
 const changed=first&&scheduledInstant(first.departureDate,first.departureTime,first.from)!==Date.parse(j.departure_at);
 if(trip.status==='completed')j.status='completed';
 else if(!eligible||j.source_status!=='TICKETED')j.status='pending';
 else if(trip.status==='needs_review'||changed||multi_reservation||live_email?.trim().toLowerCase()!==j.customer_email?.trim().toLowerCase()){
  j.status='needs_review';
  j.issue=trip.issue||j.issue||'Booking changed. Refresh journeys before sending.';
 }else if(trip.status==='in_progress')j.status='in_progress';
 else if(j.status==='completed'||j.status==='in_progress')j.status='needs_review';
 j.final_arrival_at=trip.final_arrival_at;
 j.days_left=daysLeft(j,now);
 const allowed=j.status==='active'&&!suppressed(j)&&config.allow_booking&&config.stages?.length>0;
 j.active=Boolean(allowed&&Date.parse(j.departure_at)>now);
 j.upcoming=j.active&&Date.parse(j.departure_at)<=now+168*H;
 j.reminders=(j.reminders||[]).map(r=>{
  if(!['scheduled','queued'].includes(r.status))return r;
  if(j.active&&Date.parse(j.departure_at)>now+2*H&&config.stages.includes(r.milestone)&&
   r.departure_identity===departureIdentity(j)&&Number.isFinite(Date.parse(r.scheduled_at))&&
   Date.parse(r.scheduled_at)<Date.parse(j.departure_at)-2*H)return r;
  return {...r,status:'skipped',skip_reason:'Outside the current eligible schedule'};
 });
 return j;
}
export function dashboard(rows,config,{status='active',search='',offset=0,limit=25,source='booking'}={},now=Date.now()){
 const counts={active:0,upcoming:0,scheduled:0,accepted:0,delivered:0,issues:0,unconfirmed:0,completed:0,in_progress:0,needs_review:0,pending:0,excluded:0};
 const term=String(search).trim().toLowerCase().slice(0,100);
 const list=[];
 for(const row of rows){
  const j=project(row,config,now);
  for(const k of ['accepted','delivered','issues','unconfirmed'])counts[k]+=Number(j[k]||0);
  const category=j.status==='completed'?'completed':suppressed(j)?'excluded':j.status;
  if(category!=='active'&&Object.hasOwn(counts,category))counts[category]++;
  if(j.active)counts.active++;
  if(j.upcoming)counts.upcoming++;
  if(config.enabled&&!config.dry_run&&config.sendConfigured!==false)counts.scheduled+=j.reminders.filter(r=>['scheduled','queued'].includes(r.status)).length;
  const matches=status==='all'||(status==='issues'?j.issues>0:status==='upcoming'?j.upcoming:
   !status||status==='active'?j.active:category===status);
  if(source!=='direct'&&matches&&(!term||fields.some(f=>String(j[f]||'').toLowerCase().includes(term))))list.push(j);
 }
 list.sort((a,b)=>((Date.parse(a.departure_at)||Infinity)-(Date.parse(b.departure_at)||Infinity))*(status==='completed'?-1:1)||String(a.id).localeCompare(String(b.id)));
 return {data:list.slice(offset,offset+limit),total:list.length,metrics:counts,settings:config};
}
