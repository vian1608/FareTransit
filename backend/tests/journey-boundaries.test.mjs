import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCanonicalItinerary} from '../src/shared/utils/airline-lookup.mjs';
import {renderEmailItineraryText,renderEmailItineraryHtml} from '../src/modules/emails/email-itinerary-renderer.mjs';
const leg=(from,to,date,start,end,leg='outbound')=>({origin_airport:from,destination_airport:to,departure_date:date,arrival_date:date,departure_time:start,arrival_time:end,leg,carrier_code:'DL',flight_number:'1994'});
const a=leg('JFK','PUJ','2026-12-28','08:35','13:42'),b=leg('PUJ','JFK','2027-01-01','18:10','21:26','inbound');
for(const [name,segments,type,n] of [['legacy',[a,b],'ROUND_TRIP',2],['reverse',[a,{...b,leg:'outbound'}],'ROUND_TRIP',2],['single',[a],'ONE_WAY',1],['connection',[a,{...b,leg:'outbound',destination_airport:'BOS',departure_date:a.departure_date,arrival_date:a.arrival_date}],'ONE_WAY',1],['multi',[a,{...b,journey_index:2}],'MULTI_CITY',2]]){
 test(name,()=>{
 const it=buildCanonicalItinerary({itinerary_type:name==='multi'?type:'ONE_WAY',itinerary_segments:segments});
 assert.equal(it.tripType,type);assert.equal(it.journeys.length,n);
 for(const render of [renderEmailItineraryText,renderEmailItineraryHtml]){
 const output=render(it);assert.match(output,/JFK/);assert.doesNotMatch(output,/100h 28m|108h 51m/);
 if(n===2)assert.match(output,/return journey|trip 2/i);
 }
 });
}
