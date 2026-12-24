import test from 'node:test';
import assert from 'node:assert/strict';
import {changeReviewView} from '../src/modules/backoffice/change-review-view.mjs';
const leg=(fields={})=>({carrier_code:'DL',flight_number:'123',origin_airport:'BOS',destination_airport:'ATL',departure_date:'2027-12-10',arrival_date:'2027-12-10',departure_time:'09:00',arrival_time:'11:50',cabin:'Economy',id:'secret-leg-id',...fields});
const ret=leg({flight_number:'456',origin_airport:'ATL',destination_airport:'BOS',departure_date:'2027-12-17',arrival_date:'2027-12-17',departure_time:'17:00',arrival_time:'19:45'});
const quote=(mailJourneys,extra={})=>({mailJourneys,passengers:[{name:'Test Adult',role:'ADT',primary:true,id:'secret-person-id'},{name:'Test Child',role:'CHD'},{name:'Test Infant',role:'INF'}],cents:[150000,7000,378,400],total:157778,...extra});
const lookup=v=>v==='DL'?'Delta Air Lines':'';
test('frozen round trip: outbound date, number and time changed; return unchanged, passenger roles and payment rows exact',()=>{
 const current=leg(),next=leg({flight_number:'999',departure_date:'2027-12-11',arrival_date:'2027-12-11',departure_time:'10:00',arrival_time:'12:50',baggage_allowance:'1PC'});
 const q=quote([{group:'Outbound',chosen:true,current:[current],proposed:[next]},{group:'Inbound',chosen:false,current:[ret],proposed:[ret]}]),before=JSON.stringify(q);
 const v=changeReviewView(q,lookup);
 assert.equal(JSON.stringify(q),before);assert.equal(v.firstName,'Test');assert.deepEqual(v.passengers.map(p=>p.type),['Adult','Child','Infant']);
 assert.deepEqual(v.journeys.map(j=>j.state),['changed','unchanged']);assert.equal(v.journeys[0].proposed[0].state,'new');assert.equal(v.journeys[1].proposed[0].state,'unchanged');
 assert.match(v.journeys[0].changes.join(' '),/departure date changed/);assert.match(v.journeys[0].changes.join(' '),/flight number changed/);assert.doesNotMatch(v.journeys[0].changes.join(' '),/baggage allowance changed/);
 assert.equal(v.journeys[0].original[0].duration,'2h 50m');assert.match(v.journeys[0].original[0].logo,/dl.png/);
 assert.deepEqual(v.paymentRows.map(r=>r.cents),[150400,7000,378]);assert.doesNotMatch(JSON.stringify(v),/secret-leg-id|secret-person-id/);
});
test('connecting segments stay in order and connection duration is calculated only from recorded local schedules',()=>{
 const a=leg(),b=leg({flight_number:'234',origin_airport:'ATL',destination_airport:'MIA',departure_time:'13:20',arrival_time:'15:15'});
 const v=changeReviewView(quote([{group:'Outbound',current:[a],proposed:[a,b]}]),lookup).journeys[0];
 assert.deepEqual(v.proposed.map(s=>s.flightNumber),['DL 123','DL 234']);
 assert.deepEqual(v.proposed[1].connection,{airport:'ATL',nextAirport:'ATL',duration:'1h 30m'});
 assert.equal(v.proposed[1].state,'new');assert.match(v.changes.join(' '),/1 to 2 flight segments/);
});
test('missing data is not fabricated and no false change is claimed',()=>{
 const a=leg({carrier_code:'ZZ',departure_time:'',arrival_time:'',cabin:'',baggage_allowance:''}),v=changeReviewView(quote([{group:'Outbound',current:[a],proposed:[a]}],{cents:[0,0,0,0],passengers:[{name:'Unclassified'}]}));
 const s=v.journeys[0].proposed[0];assert.equal(s.duration,'');assert.equal(s.logo,'');assert.equal(s.cabin,'');assert.equal(s.baggage,'');assert.equal(v.journeys[0].state,'review');assert.equal(v.passengers[0].type,'Category not recorded');assert.equal(v.paymentRows.length,2);
});
test('older immutable descriptions decode without live booking data; unknown records remain intact',()=>{
 const q=quote(null,{original:['Outbound · OUTBOUND ZZ 9001 BOS → ATL 2027-12-10 09:00 to 2027-12-10 11:50 Economy','Inbound · RETURN ZZ 9002 ATL → BOS 2027-12-17 17:00 to 2027-12-17 19:45 Economy'],revised:['Outbound · ZZ 9003 · BOS 2027-12-11 10:00 → ATL 2027-12-11 12:50 · 2h 50m · ECONOMY · Baggage 1PC','Inbound · Unchanged · RETURN ZZ 9002 ATL → BOS 2027-12-17 17:00 to 2027-12-17 19:45 Economy']});
 const v=changeReviewView(q);
 assert.equal(v.journeys[0].original[0].flightNumber,'ZZ 9001');assert.equal(v.journeys[0].proposed[0].baggage,'1PC');assert.equal(v.journeys[1].state,'unchanged');
 const legacy=changeReviewView(quote(null,{original:['Archived original record'],revised:['Archived proposed record']}));
 assert.deepEqual(legacy.journeys[0].original[0].raw,'Archived original record');assert.equal(legacy.journeys[0].state,'review');
});
test('different arrival and departure airports show a transfer but no invented layover duration',()=>{
 const a=leg(),b=leg({origin_airport:'PHL',destination_airport:'MIA',departure_time:'13:20',arrival_time:'15:15'});
 const v=changeReviewView(quote([{group:'Journey 1',current:[a,b],proposed:[a,b]}]));
 assert.deepEqual(v.journeys[0].proposed[1].connection,{airport:'ATL',nextAirport:'PHL',duration:''});
});
