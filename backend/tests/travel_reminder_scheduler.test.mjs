import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSource,planMilestones,daysLeft,departureIdentity,summarizeRoute,isCurrentBookingSource} from '../src/modules/travel-reminders/reminder.scheduler.mjs';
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

test('only TICKETED CRM bookings can schedule reminders, never confirmed or booked alone',()=>{
 for(const status of ['CONFIRMED','BOOKED','PENDING','AWAITING_AUTHORIZATION','CANCELLED','REFUNDED','VOIDED']){
  const j=normalize({...base,status});assert.notEqual(j.status,'active');assert.ok(planMilestones(j,config,now).every(x=>x.status==='skipped'));
 }
 assert.ok(planMilestones(normalize(base),config,now).some(x=>x.status==='scheduled'));
 const direct=normalize({...base,revision:1,current_revision:1,sent_at:new Date(now).toISOString()},'direct');
 assert.ok(planMilestones(direct,config,now).every(x=>x.status==='skipped'));
 const stale={...normalize(base),source_status:'CONFIRMED'};
 assert.ok(planMilestones(stale,config,now).every(x=>x.status==='skipped'));
});
