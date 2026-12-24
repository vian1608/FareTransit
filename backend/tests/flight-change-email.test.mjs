import test from 'node:test';
import assert from 'node:assert/strict';
import {build,normalize} from '../src/modules/backoffice/change-plan.mjs';
import {renderChangeProposal} from '../src/modules/emails/flight-change-proposal.mjs';
const env={supportPhoneHref:'tel:123',supportPhoneDisplay:'Support'};
const link='https://www.faretransit.com/change-review.html#test-only';
const lookup=c=>c==='DL'?'Delta Air Lines':null;
const legs=normalize([['BOS','ATL','06:45','09:53'],['ATL','MBJ','11:20','14:15'],['MBJ','BOS','16:15','20:26']].map(([departure_airport,arrival_airport,departure_time_str,arrival_time_str],id)=>({id,leg:id===2?'return':'outbound',departure_date:id===2?'2099-12-30':'2025-12-21',arrival_date:id===2?'2099-12-30':'2025-12-21',carrier_code:'DL',flight_number:'DL '+(123+id),cabin_class:'Economy',departure_airport,arrival_airport,departure_time_str,arrival_time_str})));
const x={groups:['Inbound'],commands:{Inbound:'SS DL 155 Y 29DEC2099 MBJ ATL 0900 1215 BAG=1PC\nSS ZZ 222 Y 29DEC2099 ATL BOS 1400 1645 CABIN=ECONOMY'},ids:[1],verified:true,amount:'1085.10',agency:'12.05',penalty:'50',method:'link',link:'https://collectcheckout.com/r/example',terms:'Changes are subject to availability and airline approval.',subject:'Review',intro:'Please review the proposed flight changes and charges below.',note:'Check your connections and baggage allowance.',pnr:'TEST12'};
const render=(override={})=>{
 const journeys=[];
 const args=[{status:'TICKETED',updated_at:'today',confirmation_code:'TEST'},[{id:1,name:'Morgan Lee'},{id:2,name:'Other Passenger'}],legs,{...x,...override},lookup];
 const q=build(...args,j=>journeys.push(j));
 assert.deepEqual(q,build(...args));
 return renderChangeProposal(q,journeys,link,lookup,env);
};
test('all current and replacement segments, connections, airline fallbacks and one authorization URL',()=>{
 const html=render();
 assert.equal(html.split('>Departure<').length-1,7);
 for(const item of ['1h 27m','1h 45m','Baggage · 1PC','TEST12','Morgan Lee','ZZ 222','Delta Air Lines','/airlines/dl.png','Review &amp; Authorize Changes'])assert.ok(html.includes(item),item);
 assert.equal(html.split(link).length-1,1);
 assert.doesNotMatch(html,/collectcheckout|Other Passenger|DL DL|<script|onclick|undefined/);
 assert.match(html,/USD\s1,023.05/);assert.match(html,/USD\s1,085.10/);
});
test('no-charge and escaped terms',()=>{
 const html=render({amount:0,penalty:0,agency:0,terms:'A & B',pnr:''});
 assert.match(html,/No balance/);assert.match(html,/A &amp; B/);assert.doesNotMatch(html,/Proposed airline PNR/);
});
test('saved card and overnight arrival',()=>{
 const html=render({method:'saved',commands:{Inbound:'SS DL 800 Y 29DEC2099 MBJ BOS 2300 0315 +1'}});
 assert.match(html,/Card on file/);assert.match(html,/Dec 30, 2099/);assert.match(html,/3:15 AM/);
});
