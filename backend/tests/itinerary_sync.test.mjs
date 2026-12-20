import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ordered,itineraryHash,readSegments} from '../src/modules/itineraries/current.mjs';
const rows=['SYR ATL','ATL MCO','MCO ATL','ATL SYR'].map((route,i)=>({
 id:String(4-i),journey_index:i<2?1:2,segment_sequence:i%2+1,segment_order:[2,1,3,4][i],
 origin_airport:route.split(' ')[0],destination_airport:route.split(' ')[1],
 departure_date:'2027-01-09',departure_time:['08:00','11:00','15:00','19:00'][i]
}));
test('disagreeing global order never reverses the Atlanta connection',()=>{
 const shuffled=[rows[1],rows[0],rows[3],rows[2]];
 assert.deepEqual(ordered(shuffled),rows);
 assert.equal(itineraryHash(shuffled),itineraryHash(rows));
 assert.notEqual(itineraryHash(rows),itineraryHash(rows.slice(1)));
 assert.deepEqual(ordered(shuffled,true),rows);
});
test('read errors do not return stale flights',async()=>{
 const client={from(){return this},select(){return this},eq(){return this},order(){return this},error:{code:'timeout'}};
 await assert.rejects(readSegments(() => client,'test','id'),/unavailable/);
});
import {prepare,replace} from '../src/modules/itineraries/replace.mjs';
const trip=rows.map((s,i)=>({...s,carrier_code:'DL',flight_number:String(100+i),arrival_date:s.departure_date,arrival_time:['10:00','12:30','17:00','21:00'][i]}));
test('round trip across two journeys uses airport time',()=>{
 assert.equal(prepare(trip,'ROUND_TRIP')[0].departure_at_utc,'2027-01-09T13:00:00.000Z');
 assert.throws(()=>prepare(trip.slice(0,2),'ROUND_TRIP'),/return/);
 assert.throws(()=>prepare(trip.slice(1),'ROUND_TRIP'),/position/);
 assert.throws(()=>prepare([trip[0],{...trip[1],origin_airport:'BOS'}],'ONE_WAY'),/Disconnected/);
 assert.throws(()=>prepare([trip[0],{...trip[1],departure_time:'09:00'}],'ONE_WAY'),/chronology/);
 assert.throws(()=>prepare([...trip,{...trip[0],journey_index:3}],'MULTI_CITY'),/Duplicate/);
});
test('retries reuse one key, conflicts and storage failures propagate',async()=>{
 const calls=[];
 const run=error=>replace({rpc:async(_,p)=>{calls.push(p);return {error,data:{revision:2}}}},{id:'fixture'},{expectedVersion:1},trip,'ROUND_TRIP','fixture');
 await run();await run();assert.equal(calls[0].p_key,calls[1].p_key);
 await assert.rejects(run({code:'40001'}),{status:409});
 await assert.rejects(run({code:'timeout'}),{status:503});
});
test('uncertain commit retries the same transaction and accepts its receipt',async()=>{
 const keys=[];
 const client={rpc:async(_,p)=>{
   keys.push(p.p_key);
   if(keys.length===1)throw new Error('response lost');
   return {data:{revision:3,replayed:true}};
 }};
 const receipt=await replace(client,{id:'test'},{expectedVersion:2},trip,'ROUND_TRIP','test');
 assert.equal(receipt.replayed,true);
 assert.equal(keys.length,2);
 assert.equal(keys[0],keys[1]);
});
