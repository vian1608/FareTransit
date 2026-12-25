// Actual PDFKit output, inspected via Poppler; no live booking or payment calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {evidencePDF,evidenceFilename} from '../src/modules/backoffice/change-record.mjs';
import {captureCustomerDeviceEvidence} from '../src/modules/authorizations/customer-device-evidence.mjs';
import {evidence,declarations,reviewDigest,agreementVersion as version,legacyVersion,conditions,buildPaymentAgreement,money} from '../src/modules/backoffice/change-authorization.mjs';

const when='2026-12-24T17:23:01.474Z';
const original={carrier_code:'DL',flight_number:'1001',from:'BOS',to:'ATL',departure_date:'2027-12-10',arrival_date:'2027-12-10',departure_time:'09:00',arrival_time:'11:50',cabin:'Economy'};
const connect={...original,flight_number:'1002',from:'ATL',to:'MCO',departure_time:'13:05',arrival_time:'14:40'};
const inbound={...original,flight_number:'1003',from:'MCO',to:'BOS',departure_date:'2027-12-17',arrival_date:'2027-12-17'};
const q=(total=0)=>{const quote={code:'FT-TEST-20261224',passengers:[{name:'Alicia García',role:'adult',primary:true},{name:'Mateo García',role:'CHD'},{name:'Mia García',role:'infant'}],original:[],revised:[],changes:[],mailJourneys:[{group:'Outbound',chosen:true,current:[original,connect],proposed:[{...original,flight_number:'2001',departure_date:'2027-12-11',arrival_date:'2027-12-11'},{...connect,flight_number:'2002',departure_date:'2027-12-11',arrival_date:'2027-12-11'}]},{group:'Inbound',chosen:false,current:[inbound],proposed:[inbound]}],cents:total?[150000,3000,4378,0]:[0,0,0,0],total,method:total?'link':'waiver',methodLabel:total?'Payment link':'No payment required',merchant:total?'FareTransit LLC':'No charge',checkout:total?'https://collectcheckout.com/r/SECRET123':null,termsVersion:version,policyText:['Important payment & refund disclosure — Frozen disclosure.','Frozen terms v1 (including lawful dispute rights).'],terms:'Frozen terms v1',note:'Airport local times.',subject:'Review your flight change',deadline:Date.parse('2027-12-10')};quote.policyText=conditions({...quote,policyText:undefined});quote.paymentAgreement=buildPaymentAgreement(quote);return quote;};
const record=(total=0)=>({id:'00000000-0000-4000-8000-000000000001',quote:q(total),state:'pending',expires_at:'2020-12-24T17:50:00Z',created_at:when,actor:'staff@example.invalid',recipient:'qa@example.invalid',events:[]});
const dispatch={provider_id:'MAIL-REF-001',accepted_at:when,attempts:1};
const support=[{kind:'sent',reference:'MAIL-REF-001 · SHA-256 '+ 'a'.repeat(64),actor:'staff@example.invalid',created_at:when},{kind:'communication',reference:'CASE-01',actor:'staff@example.invalid',created_at:when}];
const lookup=code=>code==='DL'?'Delta Air Lines':code;
const render=async(r,rows=support,m=dispatch)=>{
 const before=JSON.stringify(r);
 const pdf=await evidencePDF(r,rows,[],m,lookup,when);
 assert.equal(JSON.stringify(r),before,'PDF generation mutated the historic record');
 const info=execFileSync('pdfinfo',['-'],{input:pdf}).toString();
 assert.match(info,/Page size:\s+595\.28 x 841\.89 pts \(A4\)/);
 const bbox=execFileSync('pdftotext',['-bbox','-','-'],{input:pdf}).toString();
 for(const m of bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)){
  const [,x1,y1,x2,y2]=m.map(Number);
  assert.ok(x1>=20&&x2<=575.28&&y1>=5&&y2<=836.89,'PDF word outside safe margins');
 }
 const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf}).toString();
 const pages=text.split('\f').filter(v=>v.trim());
 pages.forEach((page,i)=>{
  assert.match(page,/FLIGHT CHANGE AUTHORIZATION EVIDENCE/);
  assert.match(page,new RegExp('Page '+(i+1)+' of '+pages.length));
  assert.match(page,/support@faretransit\.com/);
  assert.ok(page.trim().length>250,'Blank page');
 });
 return {pdf,text,pages};
};
const approve=r=>({...r,state:'approved',consent:evidence(r,{action:'approve',accepted:true,signature:'Alicia García',version,reviewDigest:reviewDigest(r.quote),ack:declarations(r.quote),reviewAck:r.quote.paymentAgreement.reviewConfirmations})});

test('expired zero-payment record: categories, both journeys, connecting segments, submission not delivery',async()=>{
 const r=record();
 const {pdf,text}=await render(r);
 for(const value of ['Expired','No payment required','Alicia García','Mateo García','Mia García','Adult','Child','Infant','Delta Air Lines','DL 1001','DL 1002','DL 2001','DL 2002','DL 1003','Connection in ATL','Unchanged','New flight','MAIL-REF-001','CASE-01','Quoted terms only','No decision recorded','No confirmed reissue recorded'])assert.ok(text.includes(value),value);
 assert.doesNotMatch(text,/Electronic authorization recorded|Authorized amount|Payment Successful|collectcheckout/);
 assert.match(text,/TOTAL PAYABLE \(original quote\)\s+0\.00\s+USD/);
 assert.equal(evidenceFilename(r),'FareTransit_FlightChange_Evidence_FT-TEST-20261224.pdf');
 if(process.env.FT_PDF_SAMPLE)writeFileSync(process.env.FT_PDF_SAMPLE,pdf);
});

test('paid, authorized, and failed records keep exact quoted amounts, frozen terms and distinct payment state',async()=>{
 const r=approve(record(157378));
 r.events=[{at:when,state:'failed',reference:'FAIL-01',actor:'system'}];
 const {text:failed}=await render(r);
 assert.match(failed,/Payment Failed/);assert.match(failed,/Electronic authorization recorded/);
 assert.match(failed,/TOTAL PAYABLE \(original quote\)\s+1,573\.78\s+USD/);
 assert.match(failed,/FareTransit service fee\s+43\.78\s+USD/);
 assert.match(failed,/Exact accepted terms/);assert.match(failed,/Frozen terms v1/);
 assert.match(failed,/No verified payment recorded/);
 const normalized=failed.replace(/\s+/g,' ');for(const text of r.consent.statements[0].split('\n\n'))assert.ok(normalized.includes(text.replace(/\s+/g,' ')),text);
 assert.match(failed,/NON-REFUNDABLE PAYMENT & TRANSACTION DISPUTE TERMS/);assert.match(failed,/Merchant of record\s+FareTransit LLC/);assert.doesNotMatch(failed,/SECRET123|Payment Successful/);
 const paid={...r,state:'paid',settlement:{cents:157378,reference:'TX-01',source:'Verified gateway',at:when}};
 const {text}=await render(paid);
 assert.match(text,/Payment Successful/);assert.match(text,/TX-01/);
 assert.match(text,/No confirmed reissue recorded/);
});

test('long itineraries, archived terms, and independent historic authorizations paginate without clipping',async()=>{
 const r=approve(record(157378));
 r.quote={...r.quote,passengers:Array.from({length:35},(_,i)=>({name:'Passenger '+String(i).padStart(2,'0'),role:i%2?'child':'adult'})),mailJourneys:[{group:'Outbound',current:Array.from({length:16},(_,i)=>({...original,flight_number:String(3000+i)})),proposed:Array.from({length:16},(_,i)=>({...original,flight_number:String(4000+i)})),chosen:true}]};
 r.consent={...r.consent,conditions:Array.from({length:70},(_,i)=>'Clause '+String(i).padStart(2,'0')+' '+('Long archived evidence conditions must be faithfully preserved. ').repeat(6)+'ENDCLAUSE'+i)};
 const {text,pages}=await render(r);
 assert.ok(pages.length>=5);
 for(const i of [0,15,34])assert.ok(text.includes('Passenger '+String(i).padStart(2,'0')));
 for(const v of ['DL 3015','DL 4015','ENDCLAUSE0','ENDCLAUSE69'])assert.ok(text.includes(v),v);
 const other={...record(),id:'00000000-0000-4000-8000-000000000002',quote:{...q(),passengers:[{name:'Other Test Traveler',role:'adult'}],mailJourneys:undefined,original:['Outbound · OUTBOUND ZZ 9001 BOS → ATL 2027-12-10 09:00 to 2027-12-10 11:50 Economy'],revised:['Outbound · ZZ 9003 · BOS 2027-12-11 10:00 → ATL 2027-12-11 12:50 · 2h 50m · ECONOMY']}};
 const {text:legacy}=await render(other,[],null);
 assert.match(legacy,/Other Test Traveler/);assert.match(legacy,/ZZ 9001/);assert.match(legacy,/ZZ 9003/);assert.match(legacy,/Submission not confirmed/);
 assert.doesNotMatch(legacy,/MAIL-REF-001|Alicia García|ENDCLAUSE/);
 assert.ok(!text.includes(other.id));
});

test('declined and incomplete dispatch records do not invent consent, payment or delivery',async()=>{
 const r=record(157378);
 r.state='declined';r.consent={action:'decline',at:when,method:'link'};
 const {text}=await render(r,[],{provider_id:null,accepted_at:null,attempts:2});
 assert.match(text,/Authorization Declined/);
 assert.match(text,/Submission not confirmed/);
 assert.match(text,/Quoted terms only/);
 assert.match(text,/Dispatch attempts\s+2/);
 assert.doesNotMatch(text,/Electronic signature|Electronic authorization recorded|Payment Successful|Provider submission recorded/);
});

test('historical v3 and pre-version consent never gain new accepted wording; unsigned v4 remains quoted',async()=>{
 const r=record(157378);r.quote.termsVersion=legacyVersion;delete r.quote.paymentAgreement;r.quote.policyText=['Archived terms v3 only.'];
 r.consent=evidence(r,{action:'approve',accepted:true,signature:'Alicia García',version:legacyVersion,reviewDigest:reviewDigest(r.quote),ack:declarations(r.quote)});r.state='approved';
 const {text}=await render(r);assert.match(text,/Archived terms v3 only/);assert.match(text,/Legacy authorization/);assert.doesNotMatch(text,/I expressly authorize|NON-REFUNDABLE PAYMENT & TRANSACTION DISPUTE TERMS/);
 const old={...r,consent:{...r.consent,conditions:undefined,termsVersion:undefined},quote:{...r.quote,termsVersion:undefined}};
 const {text:incomplete}=await render(old);assert.match(incomplete,/Accepted terms were not stored/);assert.doesNotMatch(incomplete,/Exact accepted terms from the archived authorization/);
 const unsigned=record(157378);const {text:unaccepted}=await render(unsigned);
 assert.match(unaccepted,/Quoted customer declarations/);assert.match(unaccepted,/Quoted terms only/);assert.doesNotMatch(unaccepted,/^\s*CUSTOMER AUTHORIZATION RECORDED|AMOUNT AUTHORIZED:|Electronic signature/m);
});


test('new flight-change device evidence appears in PDF, historical evidence remains explicitly unknown',async()=>{
  const old=approve(record(157378));
  const historical=await render(old);
  assert.match(historical.text,/Customer Authorization & Device Evidence/);
  assert.match(historical.text,/Not captured at the time of authorization/);
  const newer=record(157378);
  const ua='Mozilla/5.0 (X11; Linux x86_64; rv:129.0) Gecko/20100101 Firefox/129.0';
  const device=captureCustomerDeviceEvidence({headers:{'user-agent':ua},socket:{remoteAddress:'2606:4700:4700::1111'}},true);
  newer.consent=evidence(newer,{
    action:'approve',accepted:true,signature:'Alicia García',version,
    reviewDigest:reviewDigest(newer.quote),ack:declarations(newer.quote),
    reviewAck:newer.quote.paymentAgreement.reviewConfirmations
  },{enabled:true,deviceEvidence:device});
  newer.state='approved';
  assert.equal(newer.consent.deviceEvidence.ip,'2606:4700:4700::1111');
  assert.equal(newer.consent.deviceEvidence.capturedAt,newer.consent.at);
  const snapshot=JSON.stringify(newer);
  const {text}=await render(newer);
  assert.equal(JSON.stringify(newer),snapshot,'No historical mutation during PDF generation');
  for(const v of ['2606:4700:4700::1111','Firefox 129.0','Linux (version unknown)','Desktop','Electronic authorization recorded'])assert.ok(text.includes(v),v);
  assert.match(text,/Authorization\s+[^\n]+\n\s*timestamp/);
  assert.match(text,/Authorization\s+reference/);
});
