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
  assert.match(alpha,/Delta Air Lines\s+1,609\.32 +USD/);
  assert.match(alpha,/Merchant split sum +2,688\.96 +USD/);
  assert.match(alpha,/Page 1 of [2-9]/);
  assert.match(alpha,/BOOKING AUTHORIZATION EVIDENCE/);
  assert.match(alpha,/Customer payment authorization & consent/);
  assert.match(alpha,/Electronic authorization recorded/);
  assert.match(alpha,/Individual payment checkbox events/);
  assert.ok(!alpha.includes('abcdef01234567890123456789'));
  assert.equal(long.match(/García/g).length,90);
  assert.ok(long.split('\f').filter(Boolean).every(page=>page.trim().length>300));
  const bad=data();
  bad.authorization_snapshot.payment_splits[0].amount='1609.33';
  assert.match(await extract(bad),/REVIEW REQUIRED/);
  bad.authorization_snapshot.consent_text+='edited';
  await assert.rejects(render(bad),/HASH_MISMATCH/);
});

test('immutable original booking evidence and operational statuses remain distinct',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const e=data();
  const s=e.authorization_snapshot;
  s.policies={authorizationScope:'Original saved scope only.',reauthorization:'Original saved reauthorization condition.'};
  s.paymentMethod={brand:'Visa',last4:'4321'};
  e.authorization.cardLast4='9876';
  e.booking={...e.booking,status:'TICKETED',paymentStatus:'PENDING',customerEmail:'new@example.org',totalAmount:9999};
  e.consentText='REPLACEMENT TERMS MUST NEVER APPEAR';
  e.passengers=[{firstName:'Wrong',lastName:'Passenger'}];
  e.payments=[{booking_id:'unrelated',amount:9999,payment_status:'PAID'},{booking_id:e.booking.id,amount:'50.00',currency:'USD',payment_status:'PENDING',payment_provider:'TEST',provider_order_id:'fixture_txn_01'}];
  const result=await extract(e);
  assert.match(result,/AMOUNT AUTHORIZED: USD 2,688\.96/);
  assert.match(result,/Visa · Ending in 4321/);
  assert.match(result,/Original saved scope only\./);
  assert.match(result,/Original saved reauthorization condition\./);
  assert.match(result,/Payment status +PENDING/);
  assert.match(result,/Booking status +TICKETED/);
  assert.match(result,/not independent proof/);
  assert.ok(!result.includes('REPLACEMENT TERMS')&&!result.includes('9999')&&!result.includes('Wrong Passenger')&&!result.includes('9876'));
  assert.match(result,/not independently linked/);
  assert.match(result,/fixture_txn_01/);
  const changed={...e,booking:{...e.booking,id:'unrelated'}};
  await assert.rejects(render(changed),/EVIDENCE_MISMATCH/);
});

test('multi-city canonical itinerary retains all segments in saved order',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const e=data(),f=e.authorization_snapshot.itinerary_snapshot.outboundSegments[0];
  e.authorization_snapshot.itinerary={journeys:[
    {role:'OUTBOUND',label:'Trip 1',segments:[{...f,destinationCode:'ATL',flightNumber:'1001'},{...f,originCode:'ATL',flightNumber:'1002'}]},
    {role:'RETURN',label:'Trip 2',segments:[{...f,originCode:'PUJ',destinationCode:'MIA',flightNumber:'1003'}]},
    {role:'OTHER',label:'Trip 3',segments:[{...f,originCode:'MIA',destinationCode:'JFK',flightNumber:'1004'}]}
  ]};
  const text=await extract(e);
  assert.match(text,/TRIP 3/);
  assert.ok(text.indexOf('1001')<text.indexOf('1002') && text.indexOf('1002')<text.indexOf('1003') && text.indexOf('1003')<text.indexOf('1004'));
  assert.ok(!text.includes('2974'));
});

test('legacy original terms, missing consent and zero balance do not invent evidence',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const e=data();
  const s=e.authorization_snapshot;
  delete s.authorization_status;
  e.authorization.status='ACCEPTED';
  const legacy=await extract(e);
  assert.match(legacy,/RECORDED CUSTOMER CONSENT/);
  assert.match(legacy,/No separate policy text was archived/);
  delete s.consent_text; delete s.consent_hash; delete s.accepted_at;
  s.authorization_status='PENDING';
  s.authorized_amount=0;
  s.payment_splits=[];
  const pending=await extract(e);
  assert.match(pending,/CUSTOMER ACCEPTANCE NOT ESTABLISHED/);
  assert.match(pending,/No payment amount authorized/);
  assert.match(pending,/Original consent text unavailable/);
  assert.doesNotMatch(pending,/RECORDED CUSTOMER CONSENT/);
});

test('long frozen consent wraps across pages without losing content',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const e=data(),s=e.authorization_snapshot;
  s.consent_text=Array.from({length:100},(_,i)=>'Clause '+String(i).padStart(3,'0')+' — The original payment consent is preserved as recorded.').join('\n');
  s.consent_hash=createHash('sha256').update(s.consent_text).digest('hex');
  const pdf=await render(e);
  const output=execFileSync('pdftotext',['-layout','-','-'],{input:pdf}).toString();
  for(let i=0;i<100;i++)assert.equal((output.match(new RegExp('Clause '+String(i).padStart(3,'0'),'g'))||[]).length,1);
  assert.ok(output.split('\f').filter(v=>v.trim()).every(page=>page.includes('BOOKING AUTHORIZATION EVIDENCE')&&page.includes('Confidential authorization evidence')&&page.trim().length>300));
  assert.match(output,/Page 1 of [3-9]/);
});


test('new booking evidence includes captured device fields, while historical PDF leaves them unknown',async t=>{
  t.mock.method(validator,'validateBookingIntegrity',async()=>({valid:true}));
  const previous=data();
  const historical=await extract(previous);
  assert.match(historical,/Customer Authorization & Device Evidence/);
  assert.match(historical,/Not captured at the time of authorization/);
  const current=data();
  current.authorization_snapshot.device_evidence={
    ip:'8.8.8.8',browser:'Chrome 127.0.0.0',operatingSystem:'Windows 10.0',
    deviceType:'Desktop',userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome/127.0.0.0',
    capturedAt:current.authorization_snapshot.accepted_at,ipSource:'vercel-edge'
  };
  const before=JSON.stringify(current.authorization_snapshot);
  const pdf=await extract(current);
  assert.equal(JSON.stringify(current.authorization_snapshot),before,'PDF render cannot alter saved evidence');
  for(const v of ['8.8.8.8','Chrome 127.0.0.0','Windows 10.0','Desktop','Electronic authorization recorded'])assert.ok(pdf.includes(v),v);
  assert.match(pdf,/Authorization\s+[^\n]+\n\s*timestamp/);
  assert.match(pdf,/Authorization\s+reference/);
});
