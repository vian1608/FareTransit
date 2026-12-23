// Run with Node's test runner and Poppler pdftotext installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {generateAuthorizationPdfBuffer as render} from '../src/modules/authorizations/authorization-pdf.service.mjs';
import validator from '../src/modules/bookings/booking-validator.service.mjs';
import {createHash} from 'node:crypto';
export function data(i=0,n=4){
 const name=i?'Bravo':'Alpha',ref=i?'FT200002':'FT100001',id='00000000-0000-4000-8000-00000000000'+i;
 const consent=('This is test consent for '+name+' only. Merchant approval recorded for the amounts below. ').repeat(5).slice(0,350);
 const time='2026-12-23T01:55:59.588Z';
 const flight={carrier_code:'DL',carrier_name:'Delta Air Lines',originCode:'JFK',destinationCode:'PUJ',departureDate:'2026-12-28',arrivalDate:'2026-12-28',departureTime:'08:35',arrivalTime:'13:42',flightNumber:'1994',cabin:'Economy',stops:0};
 return {authorizationId:ref,booking:{id},generatedAt:time,evidenceId:'EVID_'+ref+'_1797992460211',authorization:{token:'abcdef01234567890123456789',cardBrand:'amex',cardLast4:'1234',expiresAt:time},emailDelivery:{messageId:id,recipient:name+'@example.org',sentAt:time,status:'SENT',provider:'Resend'},authorization_snapshot:{booking_id:id,confirmation_code:ref,passenger_name:name,customer_email:name+'@example.org',authorization_status:'AUTHORIZED',accepted_at:time,client_ip:'192.0.2.1',user_agent:'Android Chrome',passengers:Array.from({length:n},(_,j)=>({firstName:name,lastName:'García '+j,role:j<2?'adult':'child'})),consent_text:consent,consent_hash:createHash('sha256').update(consent).digest('hex'),consent_version:'v2.0',itinerary_snapshot:{outboundSegments:[flight],returnSegments:[{...flight,originCode:'PUJ',destinationCode:'JFK',flightNumber:'2974'}]},authorized_amount:'2688.96',currency:'USD',payment_splits:[{merchant_name:'Delta Air Lines',amount:'1609.32'},{merchant_name:'FareTransit LLC',amount:'1079.64'}]}};
}

const extract = async e => execFileSync('pdftotext',['-layout','-','-'],{input:await render(e)}).toString();
test('booking evidence layout and isolation',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const [alpha,bravo,long] = await Promise.all([data(),data(1),data(0,90)].map(extract));
  assert.ok(alpha.includes(data().authorization_snapshot.consent_hash));
  assert.ok(!alpha.includes('Bravo') && !bravo.includes('Alpha'));
  assert.match(alpha,/JFK → PUJ/);
  assert.match(alpha,/García/);
  assert.match(alpha,/Delta Air Lines\s+1609\.32 +USD/);
  assert.match(alpha,/Merchant split sum +2688\.96 +USD/);
  assert.match(alpha,/Page 1 of 1/);
  assert.equal(long.match(/García/g).length,90);
  assert.ok(long.split('\f').filter(Boolean).every(page=>page.trim().length>300));
  const bad=data();
  bad.authorization_snapshot.payment_splits[0].amount='1609.33';
  assert.match(await extract(bad),/REVIEW REQUIRED/);
  bad.authorization_snapshot.consent_text+='edited';
  await assert.rejects(render(bad),/HASH_MISMATCH/);
});