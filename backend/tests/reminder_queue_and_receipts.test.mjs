import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard} from '../src/modules/travel-reminders/dashboard.mjs';
import {normalizeSource,lifecycle,planMilestones,isTicketedReminderEligible,departureIdentity} from '../src/modules/travel-reminders/reminder.scheduler.mjs';
import {acknowledge,optimisticRead} from '../../frontend/src/features/backoffice/checkinReceipt.mjs';
const now=Date.parse('2026-12-21T12:00Z');
const settings={allow_booking:true,dry_run:false,enabled:true,stages:['7d','5d','3d','24h']};
const leg=(from,to,departureDate,departureTime,arrivalTime,direction='outbound',arrivalDate=departureDate)=>({from,to,departureDate,departureTime,arrivalDate,arrivalTime,direction});
const out=leg('SYR','ATL','2026-12-25','06:00','08:40');
const onward=leg('ATL','MCO','2026-12-25','10:05','11:40');
const inbound=leg('MCO','SYR','2027-01-04','22:00','0020+1','inbound');
const booking={id:'qa',customer_name:'Test',customer_email:'qa@example.invalid',email:'qa@example.invalid',
 status:'TICKETED',itinerary_type:'ROUND_TRIP',created_at:'2026-10-01',segments:[out,onward,inbound]};
const journey=normalizeSource(booking,'booking',now).record;
const row={...journey,id:'test',segments:booking.segments,itinerary_type:'ROUND_TRIP',live_status:'TICKETED',live_email:booking.email,accepted:1,delivered:1,reminders:planMilestones(journey,settings,now)};
const eligible=(b,time=now)=>isTicketedReminderEligible(journey,b,settings,b.email,'automatic',time);
test('upcoming connected round trip, window, stage selection and pagination',()=>{
 const result=dashboard([row,{...row,id:'other',excluded:true}],settings,{},now);
 assert.equal(result.total,1);assert.equal(result.metrics.active,1);assert.equal(result.metrics.upcoming,1);
 assert.equal(result.metrics.scheduled,row.reminders.filter(r=>r.status==='scheduled').length);
 assert.equal(dashboard([row],settings,{status:'upcoming',offset:1},now).data.length,0);
 assert.ok(eligible(booking));
});
test('an outbound connection or future return is not a completed trip and never sends outbound mail',()=>{
 for(const time of ['2026-12-25T14:30Z','2026-12-31T15:00Z','2027-01-05T05:19Z']){
  const t=Date.parse(time),x=dashboard([row],settings,{},t);
  assert.equal(x.total,0);assert.equal(x.metrics.in_progress,1);assert.equal(x.metrics.scheduled,0);
  assert.ok(!eligible(booking,t));assert.equal(normalizeSource(booking,'booking',t).record.status,'in_progress');
 }
});
test('completion at exact final arrival retains activity and removes pending work before next sync',()=>{
 const t=Date.parse('2027-01-05T05:20Z');
 const x=dashboard([row],settings,{status:'completed'},t);
 assert.equal(x.total,1);assert.equal(x.metrics.delivered,1);assert.equal(x.metrics.active,0);
 assert.ok(x.data[0].reminders.every(r=>r.status==='skipped'));
 assert.ok(planMilestones(normalizeSource(booking,'booking',t).record,settings,t).every(r=>r.status==='skipped'));
 assert.ok(!eligible(booking,t));
});
test('airport-local arrival uses day offset only once across timezones',()=>{
 for(const date of ['2026-11-29','2026-11-30']){
  const trip={segments:[leg('MIA','XNA','2026-11-29','21:59','0020+1','outbound',date)]};
  assert.equal(lifecycle(trip,now).final_arrival_at,'2026-11-30T06:20:00.000Z');
 }
});
for(const patch of [{status:'CANCELLED'},{payment_status:'REFUNDED'},{ticket_status:'PARTIALLY_TICKETED'},{deleted_at:'2026-12-01'}]){
 test('no send for '+JSON.stringify(patch),()=>{
  const b={...booking,...patch};assert.ok(!eligible(b));
  assert.ok(planMilestones(normalizeSource(b,'booking',now).record,settings,now).every(r=>r.status!=='scheduled'));
 });
}
test('reschedule invalidates previous milestone identities and stale attempts',()=>{
 const b={...booking,segments:[{...out,departureTime:'05:00'},onward,inbound]};
 assert.ok(!eligible(b));assert.notEqual(departureIdentity(journey),departureIdentity(normalizeSource(b,'booking',now).record));
 const x=dashboard([{...row,segments:b.segments}],settings,{},now);
 assert.equal(x.metrics.scheduled,0);assert.equal(x.total,0);
});
test('missing return and invalid connection are held',()=>{
 for(const segments of [[out],[out,{...onward,departureTime:'07:30'},inbound]]){
  assert.equal(lifecycle({...booking,segments},now).status,'needs_review');
 }
});
const alerts=Array.from({length:8},(_,i)=>({id:String(i),generation:'2026-12-21T00:00:00Z'}));
const feed={account:'staff',unreadCount:8,snapshot:alerts,items:alerts.slice(0,2)};
test('two tabs acknowledge only the original eight, subsequent session sees one new alert',async()=>{
 const unread=new Set([...alerts.map(a=>a.id),'new']);
 const post=async(path,b)=>{assert.equal(b.account,'staff');for(const x of b.snapshot)unread.delete(x.id);};
 assert.equal(optimisticRead(feed).unreadCount,0);
 await Promise.all([acknowledge(feed,post),acknowledge(feed,post)]);
 assert.deepEqual([...unread],['new']);
 await acknowledge({...feed,unreadCount:1,snapshot:[{id:'new'}]},post);
 assert.equal(unread.size,0);
});
test('failed read leaves original count and state available for rollback, demo has no writes',async()=>{
 const fail=async()=>{throw Error('offline');};
 await assert.rejects(acknowledge(feed,fail),/offline/);
 assert.equal(feed.unreadCount,8);assert.equal(feed.items[0].read_at,undefined);
 await acknowledge({...feed,readOnly:true},fail);
 await assert.rejects(acknowledge({...feed,snapshot:[]},fail),/Refresh/);
});
