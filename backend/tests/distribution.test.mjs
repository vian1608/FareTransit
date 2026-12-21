import {test} from 'node:test';
import assert from 'node:assert/strict';
import {company,canonical,cents,format,summarize} from '../../frontend/src/features/backoffice/distribution.mjs';
import {merchantFields} from '../src/modules/bookings/entity.mjs';
import {suggestReservationGroups,validateReservationGroups} from '../src/modules/independent-tickets/reservation-groups.mjs';
import {lifecycle} from '../src/modules/travel-reminders/reminder.scheduler.mjs';

for(const alias of ['Fare Transit','FareTransit','FARE TRANSIT LLC','FareTransit LLC']){
 test(alias+' resolves identically at both boundaries',()=>{
  assert.equal(canonical(alias),company.name);
  assert.deepEqual(merchantFields(alias),{entityId:company.id,merchant:company.name});
 });
}
test('no fuzzy matching of unknown businesses',()=>assert.equal(canonical('Fare Transit Plus'),'Fare Transit Plus'));
test('exact cents',()=>{
 assert.equal(format(cents('123456789123456789.99')+1n),'123,456,789,123,456,790.00');
 assert.throws(()=>cents('0.001'));
});
const data={bookings:[{id:1,confirmation_code:'FT1',currency:'USD',collected:'1000',refunded:'10',allocated:'940'},{id:2,confirmation_code:'FT2',currency:'CAD',collected:'85',refunded:'0',allocated:'0'}],
 events:[['CUSTOMER','receipt','1000'],['AIR:B6','allocation','350'],['AIR:AC','allocation','300','pending'],[company.id,'allocation','300'],[company.id,'reversal','10'],['CUSTOMER','refund','10'],['AIR:B6','allocation','18','failed'],['CUSTOMER','refund','21','failed']].map(([entity,kind,amount,state='settled'])=>({entity,kind,amount,state,currency:'USD',day:'2026-12-01',booking_id:1}))};
data.events.push({entity:'CUSTOMER',kind:'receipt',state:'settled',amount:'85',currency:'CAD',booking_id:2,day:'2026-11-30'});
test('charts, written rows, refunds, pending, failed, currency and drilldown',()=>{
 const s=summarize(data,{currency:'USD'});
 assert.equal(s.total.air,35000n);assert.equal(s.total.outstanding,30000n);
 assert.equal(s.total.company,29000n);assert.equal(s.total.refunds,1000n);
 assert.equal(s.available,5000n);assert.equal(s.total.received,100000n);
 assert.equal(s.months.get('2026-12').company,s.total.company);
 assert.equal([...s.recipients.values()].reduce((n,r)=>n+r.paid-r.reversed,0n),s.total.air+s.total.company);
 assert.equal(summarize(data,{currency:'CAD'}).total.received,8500n);
 assert.equal(summarize(data,{currency:'USD',from:'2026-12-02'}).rows.length,0);
 assert.equal(summarize(data,{currency:'USD',to:'2026-12-01',booking:'ft1',entity:'AIR:B6',state:'settled',kind:'allocation'}).rows.length,1);
});
const ctx={passengers:[1,2].map(()=>({id:crypto.randomUUID()})),segments:['B6','AC','AC'].map((carrier,i)=>({carrier,direction:i?'inbound':'outbound',source:'segment',id:crypto.randomUUID()}))};
const groups=suggestReservationGroups(ctx);
groups.forEach((g,i)=>{g.pnr='TEST0'+i;g.tickets.forEach((t,j)=>{t.ticketNumber='01400000000'+i+j;});});
test('two carriers, connections, passenger mapping and leading zeros survive edits',()=>{
 const edited=structuredClone(groups);edited[1].pnr='CHANGE';edited[1].tickets.reverse();
 const r=validateReservationGroups(edited,ctx,{issued:true});
 assert.equal(r.length,2);assert.equal(r[1].segments.length,2);
 assert.deepEqual(r[1].tickets,groups[1].tickets);
 assert.throws(()=>validateReservationGroups(r.slice(1),ctx));
 assert.throws(()=>validateReservationGroups([r[0],{...r[1],carrier:r[0].carrier,pnr:r[0].pnr}],ctx),/Combine/);
});
test('round trip remains a single group',()=>{
 const r=validateReservationGroups([{...groups[0],segments:groups.flatMap(g=>g.segments)}],{...ctx,segments:ctx.segments.map(s=>({...s,carrier:'B6'}))});
 assert.equal(r.length,1);
});
test('return in February keeps December outbound in progress',()=>{
 const segments=[['EWR','IAH','2026-12-15','12:10','15:13'],['IAH','MDE','2026-12-15','16:25','22:10'],['MDE','IAH','2027-02-03','10:40','14:39'],['IAH','EWR','2027-02-03','16:53','21:28']].map(([from,to,departureDate,departureTime,arrivalTime],i)=>({from,to,departureDate,departureTime,arrivalDate:departureDate,arrivalTime,direction:i<2?'outbound':'inbound'}));
 assert.equal(lifecycle({segments},Date.parse('2026-12-21')).status,'in_progress');
 assert.equal(lifecycle({segments},Date.parse('2027-02-05')).status,'completed');
});
