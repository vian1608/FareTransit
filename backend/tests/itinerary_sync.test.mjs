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
