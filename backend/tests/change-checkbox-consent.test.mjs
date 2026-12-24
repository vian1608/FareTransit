import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {version,agreementVersion,buildPaymentAgreement,supportedQuote,conditions,declarations,evidence,reviewDigest,money,paymentStatus,status,changeConditionSections} from '../src/modules/backoffice/change-authorization.mjs';
import {paymentCheckboxes,paymentDisclosures,authorizationNotice,signatureDeclaration} from '../src/modules/backoffice/change-policy.mjs';
import {renderChangeProposal,renderChangeProposalText} from '../src/modules/emails/flight-change-proposal.mjs';
import {resendBody} from '../src/modules/emails/change-resend.mjs';
import {evidencePDF,activity} from '../src/modules/backoffice/change-record.mjs';
import {gatewayPatch} from '../src/modules/backoffice/change-gateway.mjs';
import {changeReviewView} from '../src/modules/backoffice/change-review-view.mjs';
import {makeRecord,approveBody} from './fixtures/change-v5.mjs';
const url='https://www.faretransit.com/change-review.html#simulated';
const compact=t=>t.replace(/\s+/g,' ');
const visible=t=>t.replace(/<[^>]+>/g,'').replaceAll('&amp;','&');
const pdfText=async(r,rows=[])=>{const pdf=await evidencePDF(r,rows);return {pdf,text:execFileSync('pdftotext',['-layout','-','-'],{input:pdf}).toString()}};
test('v5 saves five exact independently identified checkbox acceptances with server UTC timestamp and explicit signature terms',()=>{
 const r=makeRecord(),q=r.quote,a=q.paymentAgreement,b=approveBody(q),c=evidence(r,b);
 assert.ok(supportedQuote(q));assert.equal(a.termsVersion,version);
 assert.deepEqual(a.checkboxes,paymentCheckboxes('USD 1,573.78'));
 assert.deepEqual(a.paymentDisclosures,paymentDisclosures('USD 1,573.78'));
 assert.deepEqual(a.reviewConfirmations,[]);
 assert.deepEqual(c.checkboxAcceptances,a.checkboxes.map(x=>({...x,accepted:true,acceptedAt:c.at,authorizationReference:r.id,termsVersion:version})));
 assert.equal(c.signatureDeclaration,signatureDeclaration);
 assert.equal(c.amountCents,157378);assert.equal(c.currency,'USD');assert.equal(c.recipient,r.recipient);
 assert.match(c.at,/Z$/);assert.deepEqual(c.conditions,q.policyText);
 assert.ok(!JSON.stringify(c).includes(q.checkout));assert.equal(c.paymentAgreement.merchant.legalName,'FareTransit LLC');
});
test('server refuses each skipped checkbox, no acceptance, repeated/reordered IDs, wrong signature or wrong amount',()=>{
 const r=makeRecord(),b=approveBody(r.quote);
 for(let i=0;i<5;i++){
  for(const field of ['checkboxAck','ack'])assert.throws(()=>evidence(r,{...b,[field]:b[field].filter((_,j)=>i!==j)}),/Please review and accept all required/);
 }
 for(const bad of [{ack:[],checkboxAck:[]},{accepted:false},{checkboxAck:Array(5).fill('merchant')},{checkboxAck:[...b.checkboxAck].reverse()},{signatureAck:''},{signature:''},{amountCents:1},{version:agreementVersion},{checkboxAck:undefined}])assert.throws(()=>evidence(r,{...b,...bad}));
 assert.equal(evidence(r,{action:'decline'}).checkboxAcceptances,undefined);
});
test('amount, fee, itinerary, disclosure and quote changes reject the previously reviewed agreement and expired proposals reject approval',()=>{
 const r=makeRecord(),b=approveBody(r.quote),q=r.quote;
 for(const change of [{total:157379},{cents:[1,0,0,0]},{revised:['other itinerary']},{mailJourneys:[]},{policyText:['Different terms']},{paymentAgreement:{...q.paymentAgreement,paymentDisclosures:[]}}])assert.throws(()=>evidence({...r,quote:{...q,...change}},b));
 const tampered={...q,paymentAgreement:{...q.paymentAgreement,checkboxes:q.paymentAgreement.checkboxes.map((v,i)=>i===0?{...v,text:v.text.replace('1,573.78','10.00')}:v)}};
 assert.equal(supportedQuote(tampered),false);assert.throws(()=>evidence({...r,quote:tampered},approveBody(tampered)));
 assert.throws(()=>evidence({...r,expires_at:'2020-01-01T00:00:00Z'},b),/expired/);
 assert.throws(()=>evidence({...r,quote:{...q,deadline:Date.parse('2020-01-01')}},b),/expired/);
});
test('HTML, plain text, preview and resend show five concise disclosures before secure review CTA and notice after it',()=>{
 const r=makeRecord(),q=r.quote,variants=[visible(renderChangeProposal(q,q.mailJourneys,url)),renderChangeProposalText(q,url),visible(resendBody(r,url).html),resendBody(r,url).text,visible(renderChangeProposal({...q,previewOnly:true},q.mailJourneys,null))];
 for(const raw of variants){
  const t=compact(raw);let prev=-1;
  for(const marker of ['FLIGHT CHANGE PAYMENT SUMMARY','Total payable','USD 1,573.78','IMPORTANT PAYMENT & AUTHORIZATION INFORMATION',...q.paymentAgreement.paymentDisclosures.map(d=>d.title),'REVIEW FLIGHT CHANGE & AUTHORIZE PAYMENT',authorizationNotice,'Change and cancellation terms']){
   const n=t.indexOf(marker,prev+1);assert.ok(n>prev,marker);prev=n;
  }
  for(const d of q.paymentAgreement.paymentDisclosures)assert.ok(t.includes(d.text),d.title);
  assert.ok(!t.includes(q.checkout));assert.ok(t.includes(version));assert.ok(t.includes('complete terms applicable to this quote'));
 }
 const copy=resendBody({...r,state:'approved',consent:evidence(r,approveBody(q))},null);
 assert.doesNotMatch(copy.html,/REVIEW FLIGHT CHANGE &amp; AUTHORIZE PAYMENT|collectcheckout/);
 assert.match(copy.text,/Original quoted disclosures/);
 assert.doesNotMatch(resendBody({...r,expires_at:'2020-01-01'},url).html,/REVIEW FLIGHT CHANGE &amp; AUTHORIZE PAYMENT/);
});
test('v5 PDF contains all five immutable records with timestamps, reference and version; payment and airline milestones remain separate',async()=>{
 const r=makeRecord(),c=evidence(r,approveBody(r.quote)),approved={...r,state:'approved',consent:c};
 const before=JSON.stringify(c);const {pdf,text}=await pdfText(approved);
 const t=compact(text.split('\n').filter(l=>!(/FLIGHT CHANGE AUTHORIZATION EVIDENCE|FareTransit\s+Booking reference|FareTransit(?: LLC)? \/ Confidential authorization evidence|Customer payment authorization & consent\s+\/\s+Continued|^\s*\+1 \(800\) 952-3332/.test(l))).join(' '));
 for(const [i,x] of c.checkboxAcceptances.entries()){
  assert.ok(t.includes('Checkbox '+(i+1)+' — '+x.title),x.title);assert.ok(t.includes(x.text),x.title);
 }
 assert.equal((t.match(/Accepted: Yes ·/g)||[]).length,5);
 assert.equal((t.match(new RegExp('Authorization ref\\. '+r.id+' · Terms '+version,'g'))||[]).length,5);
 assert.ok(t.includes(signatureDeclaration));assert.match(text,/AMOUNT AUTHORIZED: USD\s+1,573\.78/);
 assert.match(text,/Payment pending — authorization only/);assert.match(text,/No confirmed reissue recorded/);
 assert.doesNotMatch(text,/Payment Successful|collectcheckout/);
 if(process.env.FT_V5_PDF_SAMPLE)fs.writeFileSync(process.env.FT_V5_PDF_SAMPLE,pdf);
 const paidEvent={order:r.quote.order,eventId:'SIMULATED-EVENT',actor:'NMI',state:'paid',cents:r.quote.total,reference:'SIMULATED-TXN',at:c.at};
 assert.equal(gatewayPatch(approved,{...paidEvent,cents:1}),null);
 const paid={...approved,...gatewayPatch(approved,paidEvent)};assert.equal(paymentStatus(paid),'Payment Successful');
 const submitted=[{...activity(paid,'remittance','SIMULATED-REMIT'),created_at:c.at},{...activity(paid,'airline_submitted','SIMULATED-AIRLINE'),created_at:c.at}];
 const inProgress=(await pdfText(paid,submitted)).text;assert.match(inProgress,/Payment Successful/);assert.match(inProgress,/SIMULATED-TXN/);assert.match(inProgress,/SIMULATED-REMIT/);assert.match(inProgress,/SIMULATED-AIRLINE/);assert.match(inProgress,/No confirmed reissue recorded/);
 const completed={...paid,state:'recorded',reissue:{reference:'SIMULATED-TICKET',pnr:'DEMO',at:c.at}};
 const done=(await pdfText(completed,submitted)).text;assert.match(done,/Ticket reissuance\s+Confirmed/);assert.match(done,/SIMULATED-TICKET/);
 assert.equal(JSON.stringify(c),before);
});
test('unsigned v5 shows no acceptance; v4 and zero-payment records do not invent five paid checkboxes',async()=>{
 const fresh=makeRecord();const {text}=await pdfText(fresh);assert.match(text,/Mandatory checkboxes — quoted declarations only/);assert.doesNotMatch(text,/Accepted: Yes|AMOUNT AUTHORIZED:/);
 const old=makeRecord(157378,agreementVersion),oldConsent=evidence(old,approveBody(old.quote));
 const archived={...old,state:'approved',consent:oldConsent};
 const {text:legacy}=await pdfText(archived);assert.match(legacy,/I expressly authorize FareTransit/);assert.doesNotMatch(legacy,/Mandatory checkbox acceptance records/);
 const free=makeRecord(0),consent=evidence(free,approveBody(free.quote));assert.equal(consent.checkboxAcceptances,undefined);
 const {text:zero}=await pdfText({...free,state:'approved',consent});assert.match(zero,/No payment required/);assert.doesNotMatch(zero,/I authorize FareTransit LLC, as the merchant/);
 assert.match(status({...fresh,expires_at:'2020-01-01'}),/Expired/);
});
