import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSource,planMilestones,daysLeft,departureIdentity,summarizeRoute,isCurrentBookingSource,isTicketedReminderEligible} from '../src/modules/travel-reminders/reminder.scheduler.mjs';
const now=Date.parse('2026-12-07T12:00:00Z');
const base={id:'fixture',reference:'TEST',status:'TICKETED',customer_name:'Sample Test',customer_email:'test@example.test',pnr:'ABC123',created_at:'2026-11-01T00:00:00Z',ticketed_at:'2026-11-01T00:00:00Z',segments:[{from:'JFK',to:'ATL',carrier:'DL',flight:'123',direction:'outbound',departureDate:'2026-12-11',departureTime:'10:00'},{from:'ATL',to:'LAS',carrier:'DL',flight:'456',direction:'outbound',departureDate:'2026-12-11',departureTime:'14:00'},{from:'LAS',to:'JFK',direction:'inbound',departureDate:'2026-12-15',departureTime:'10:00'}]};
const normalize=(data=base,type='booking')=>normalizeSource(data,type,now).record;
const config={local_send_time:'09:00',allow_late:true};
test('late booking skips expired stages and uses exact 24-hour departure',()=>{
 const j=normalize({...base,ticketed_at:new Date(now).toISOString()});const plan=planMilestones(j,config,now);
 assert.deepEqual(plan.map(x=>x.status),['skipped','skipped','scheduled','scheduled']);
 assert.equal(j.route,'JFK ↔ LAS');assert.equal(j.departure_at,'2026-12-11T15:00:00.000Z');
 assert.equal(plan[3].scheduled_at,'2026-12-10T15:00:00.000Z');
 assert.equal(daysLeft(j,now),4);assert.equal(departureIdentity({...j,departure_at:'2026-12-11T15:00:00+00:00'}),j.departure_at);
});
test('exclusion, cancellation, pending and unknown timezone do not dispatch',()=>{
 const j=normalize();assert.ok(planMilestones({...j,excluded:true},config,now).every(x=>x.status==='excluded'));
 assert.equal(normalize({...base,status:'CANCELLED'}).status,'cancelled');
 assert.equal(normalize({...base,status:'PENDING'}).status,'pending');
 assert.equal(normalize({...base,segments:[{...base.segments[0],from:'XXX'}]}).status,'needs_review');
});
test('direct ticket uses sent snapshot; newer unsent revision is held',()=>{
 const row={...base,revision:1,current_revision:2,sent_at:new Date(now).toISOString(),refs:[{carrier:'DL',pnr:'ABC123'}]};
 assert.equal(normalize(row,'direct').status,'needs_review');
 assert.equal(normalize({...row,current_revision:1},'direct').status,'active');
});
test('last minute cooldown and two-hour cutoff',()=>{
 const row={...base,segments:[{...base.segments[0],departureDate:'2026-12-08',departureTime:'01:00'}],ticketed_at:new Date(now).toISOString(),last_communication_at:new Date(now).toISOString()};
 const plan=planMilestones(normalize(row),config,now);
 assert.deepEqual(plan.slice(0,3).map(x=>x.status),['skipped','skipped','skipped']);
 assert.equal(plan[3].status,'scheduled');assert.equal(plan[3].scheduled_at,'2026-12-07T18:00:00.000Z');
 const cutoff={...normalize(row),departure_at:'2026-12-07T13:00:00.000Z'};assert.ok(planMilestones(cutoff,config,now).every(x=>x.status==='skipped'));
});
test('DST ambiguity is not guessed',()=>{
 const j=normalizeSource({...base,segments:[{...base.segments[0],departureDate:'2026-11-01',departureTime:'01:30'}]},'booking',Date.parse('2026-10-01')).record;
 assert.equal(j.status,'needs_review');
});
test('worker backlog retains the latest due stage only',()=>{
 const j=normalize();
 const plan=planMilestones(j,config,Date.parse('2026-12-10T16:00:00Z'));
 assert.deepEqual(plan.map(x=>x.status),['skipped','skipped','skipped','scheduled']);
});

test('reminder workspace excludes cancelled, refunded, voided and deleted CRM records',()=>{
 for(const status of ['CANCELLED','CANCELED','REFUNDED','VOID','VOIDED',' cancelled ']){
  assert.equal(isCurrentBookingSource({...base,status}),false);
  assert.equal(normalize({...base,status}).status,'cancelled');
 }
 assert.equal(isCurrentBookingSource({...base,deleted_at:'2026-12-01'}),false);
 for(const status of ['PENDING','TICKETED','CONFIRMED','BOOKED'])assert.equal(isCurrentBookingSource({...base,status}),true);
 assert.ok(planMilestones(normalize({...base,status:'PENDING'}),config,now).every(x=>x.status==='skipped'));
});

test('accepted later milestone suppresses older milestones even after a departure edit',()=>{
 const j=normalize();
 const p=planMilestones(j,config,now,null,[{milestone:'5d',status:'accepted'}]);
 assert.equal(p[0].status,'skipped');assert.equal(p[1].status,'skipped');
 assert.equal(p[2].status,'scheduled');assert.equal(p[3].status,'scheduled');
});
test('confirmed but unticketed stays pending; reversed return date is held',()=>{
 for(const status of ['CONFIRMED','BOOKED'])assert.equal(normalize({...base,status}).status,'pending');
 const j=normalize({...base,segments:[...base.segments.slice(0,2),{...base.segments[2],departureDate:'2026-01-01'}]});
 assert.equal(j.status,'needs_review');assert.match(j.issue,/precedes outbound/);
});


test('only ticketed CRM sources can schedule, including stale and direct journeys',()=>{
 for(const status of ['CONFIRMED','BOOKED','PENDING','AWAITING_AUTHORIZATION','CANCELLED','REFUNDED','VOIDED']) {
  assert.ok(planMilestones(normalize({...base,status}),config,now).every(x=>x.status==='skipped'));
  assert.ok(planMilestones({...normalize(),source_status:status},config,now).every(x=>x.status==='skipped'));
 }
 const direct=normalize({...base,revision:1,current_revision:1,sent_at:new Date(now).toISOString()},'direct');
 assert.ok(planMilestones(direct,config,now).every(x=>x.status==='skipped'));
 assert.ok(planMilestones(normalize(),config,now).some(x=>x.status==='scheduled'));
});
test('live dispatch rejects stale status, recipient changes, disabled delivery and exclusions',()=>{
 const j=normalize(), b={id:base.id,status:'TICKETED',email:base.customer_email,deleted_at:null};
 const cfg={dry_run:false,allow_booking:true,enabled:true};
 const eligible=(journey=j,booking=b,settings=cfg,recipient=base.customer_email,trigger='automatic')=>isTicketedReminderEligible(journey,booking,settings,recipient,trigger,now);
 assert.equal(eligible(),true);
 for(const status of ['CONFIRMED','BOOKED','PENDING','CANCELLED','REFUNDED','VOIDED'])assert.equal(eligible(j,{...b,status}),false);
 for(const patch of [{excluded:true},{opted_out:true},{cancelled_by_admin:true},{source_type:'direct'},{source_status:'PENDING'},{status:'needs_review'}])assert.equal(eligible({...j,...patch}),false);
 for(const patch of [{deleted_at:'2026-12-06'},{email:'changed@example.test'},{id:'other'}])assert.equal(eligible(j,{...b,...patch}),false);
 assert.equal(eligible(j,null),false);
 assert.equal(eligible(j,b,{...cfg,dry_run:true}),false);
 assert.equal(eligible(j,b,{...cfg,allow_booking:false}),false);
 assert.equal(eligible(j,b,{...cfg,enabled:false}),false);
 assert.equal(eligible(j,b,{...cfg,enabled:false},base.customer_email,'manual'),true);
 assert.equal(eligible(j,b,cfg,'wrong@example.test','manual'),false);
 assert.equal(eligible({...j,departure_at:new Date(now+3600000).toISOString()}),false);
 assert.equal(eligible({...j,departure_at:new Date(now-1).toISOString()},b,cfg,base.customer_email,'manual'),false);
});
