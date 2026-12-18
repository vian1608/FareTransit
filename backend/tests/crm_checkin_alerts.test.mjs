import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCheckinSegments,checkinEligibleBooking} from '../src/modules/backoffice/checkin-alerts.normalizer.mjs';
const b={
 id:'11111111-1111-4111-8111-111111111111',status:'TICKETED',deleted_at:null,
 passenger_name:'Test Passenger',confirmation_code:'FT-TEST',
 airline_code:'DL',airline_name:'Delta',airline_confirmation_number:'ABC123',
 assigned_agent_id:'22222222-2222-4222-8222-222222222222',
 team_id:'33333333-3333-4333-8333-333333333333'
};
const flight=(overrides={})=>({
 id:'44444444-4444-4444-8444-444444444444',booking_id:b.id,
 leg:'outbound',carrier_code:'DL',flight_number:'123',
 departure_airport:'JFK',arrival_airport:'LAX',
 departure_date:'2026-12-28',departure_time_str:'10:00',...overrides
});
const run=(props={})=>normalizeCheckinSegments({booking:b,legacy:[flight()],now:Date.parse('2026-12-25T00:00:00Z'),...props});
test('JFK local time is converted to UTC regardless of browser timezone',()=>{
 const a=run()[0];
 assert.equal(a.departure_timezone,'America/New_York');
 assert.equal(a.departure_at,'2026-12-28T15:00:00.000Z');
 assert.equal(a.checkin_opens_at,'2026-12-27T15:00:00.000Z');
 assert.equal(a.pnr,'ABC123');
 assert.equal(a.status,'scheduled');
});
test('new booking already within 24 hours of departure becomes due',()=>{
 const a=run({now:Date.parse('2026-12-28T00:00:00Z')})[0];
 assert.equal(a.status,'scheduled');
 assert.ok(Date.parse(a.checkin_opens_at)<Date.parse('2026-12-28T00:00:00Z'));
});
test('past departure is expired and never emits new alert',()=>{
 assert.equal(run({now:Date.parse('2026-12-29T00:00:00Z')})[0].status,'expired');
});
test('DST spring forward follows elapsed 24 hours, not prior local wall clock',()=>{
 const a=run({legacy:[flight({departure_date:'2027-03-14',departure_time_str:'10:00'})]})[0];
 assert.equal(a.departure_at,'2027-03-14T14:00:00.000Z');
 assert.equal(a.checkin_opens_at,'2027-03-13T14:00:00.000Z');
});
test('nonexistent and ambiguous New York local times require review',()=>{
 for(const [date,time] of [['2027-03-14','02:30'],['2027-11-07','01:30']]){
  const a=run({legacy:[flight({departure_date:date,departure_time_str:time})]})[0];
  assert.equal(a.status,'review');
  assert.equal(a.departure_at,null);
  assert.match(a.review_reason,/Ambiguous/);
 }
});
test('Phoenix ignores DST while connecting segments use their own zones',()=>{
 const second=flight({id:'55555555-5555-4555-8555-555555555555',departure_airport:'PHX',arrival_airport:'SFO',departure_date:'2027-07-01',departure_time_str:'11:00',leg:'inbound'});
 const first=flight({departure_airport:'LAX',destination_airport:'PHX',departure_date:'2027-06-30',departure_time_str:'10:00'});
 const data=run({legacy:[second,first]});
 assert.equal(data.length,2);
 assert.equal(data[0].departure_timezone,'America/Los_Angeles');
 assert.equal(data[1].departure_timezone,'America/Phoenix');
 assert.equal(data[1].departure_at,'2027-07-01T18:00:00.000Z');
});
test('canonical segments win over legacy flight rows',()=>{
 const data=run({canonical:[{
  id:'66666666-6666-4666-8666-666666666666',
  booking_id:b.id,journey_index:1,segment_sequence:1,
  origin_airport:'LHR',destination_airport:'JFK',departure_date:'2027-01-20',
  departure_time:'08:00',carrier_code:'BA'
 }]});
 assert.equal(data.length,1);
 assert.equal(data[0].source_kind,'canonical');
 assert.equal(data[0].origin_airport,'LHR');
 assert.equal(data[0].pnr,null);
});
test('verified PNR is chosen through segment reservation link',()=>{
 const r={id:'77777777-7777-4777-8777-777777777777',booking_id:b.id,airline_code:'DL',confirmation_code:'PRQ123',reservation_status:'verified'};
 const data=run({reservations:[r],links:[{booking_id:b.id,flight_id:flight().id,reservation_id:r.id}]});
 assert.equal(data[0].pnr,'PRQ123');
});
test('unknown airport and missing time are never guessed',()=>{
 assert.equal(run({legacy:[flight({departure_airport:'ZZZ'})]})[0].status,'review');
 assert.match(run({legacy:[flight({departure_time_str:''})]})[0].review_reason,/Missing/);
});
test('cancelled, deleted and pending bookings do not generate schedules',()=>{
 for(const patch of [{status:'CANCELLED'},{status:'DONE'},{status:'PENDING'},{deleted_at:'2026-12-10T00:00:00Z'}]){
  assert.equal(checkinEligibleBooking({...b,...patch}),false);
  assert.deepEqual(run({booking:{...b,...patch}}),[]);
 }
});
test('check-in policy overrides default without changing UTC departure time',()=>{
 const a=run({policies:{DL:30}})[0];
 assert.equal(a.checkin_window_hours,30);
 assert.equal(a.checkin_opens_at,'2026-12-27T09:00:00.000Z');
});
test('stable segment slots survive flight time edits',()=>{
 const a=run()[0];
 const later=run({legacy:[flight({departure_time_str:'12:00'})]})[0];
 assert.equal(a.segment_slot,later.segment_slot);
 assert.notEqual(a.fingerprint,later.fingerprint);
});
