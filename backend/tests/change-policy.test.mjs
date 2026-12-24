import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {acceptance,version,policy} from '../src/modules/backoffice/change-policy.mjs';
import {conditions,declarations,evidence,reviewDigest,paymentStatus} from '../src/modules/backoffice/change-authorization.mjs';
import {activity,sections} from '../src/modules/backoffice/change-record.mjs';
import {resendBody} from '../src/modules/emails/change-resend.mjs';
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const request=(cents=[12345,0,0,0])=>{
 const total=cents.reduce((a,b)=>a+b);
 const q={code:'DEMO',passengers:[{name:'Sample Traveler'}],terms:'Specific fare terms',changes:[],original:['Original flight'],revised:['Proposed flight'],total,cents,method:total?'link':'waiver',checkout:total?'https://collectcheckout.com/r/sample':null,termsVersion:version};
 q.policyText=conditions(q);
 return {id:'sample',recipient:'test@example.invalid',state:'pending',expires_at:'2099-01-01',quote:q,events:[]};
};
const approve=q=>({action:'approve',accepted:true,signature:'Sample Traveler',version,ack:declarations(q),reviewDigest:reviewDigest(q)});
const url='https://www.faretransit.com/change-review.html#example';
test('fare only and fare plus penalty hide absent service fees and preserve exact total',()=>{
 for(const cents of [[12345,0,0,0],[12000,345,0,0]]){
  const r=request(cents),{html,text}=resendBody(r,url);
  assert.match(html,/USD\s123\.45/);
  assert.doesNotMatch(html,/FareTransit service fee<\/td>/);
  assert.doesNotMatch(text,/FareTransit service fee · USD/);
  assert.equal(evidence(r,approve(r.quote)).amountCents,12345);
 }
 assert.match(resendBody(request([12000,245,100,0]),url).html,/FareTransit service fee<\/td>/);
});
test('waiver is never payment authority',()=>{
 const r=request([0,0,0,0]);
 assert.doesNotMatch(declarations(r.quote).join(' '),/authorize FareTransit LLC to charge/);
 assert.equal(paymentStatus(r),'No balance');
 assert.doesNotMatch(resendBody(r,url).html,/Pay and authorize|Your payment will be collected/);
});
test('changed quote, itinerary or terms cannot use previous acceptance',()=>{
 const r=request(),body=approve(r.quote);
 for(const change of [{total:20000},{revised:['different']},{policyText:['different']},{termsVersion:'old'}]){
  assert.throws(()=>evidence({...r,quote:{...r.quote,...change}},body));
 }
 assert.throws(()=>evidence(r,{...body,accepted:false}));
});
test('payment, remittance, failed reissue, completed ticket, cancellation and disputes remain separate',()=>{
 const r=request();
 r.consent=evidence(r,approve(r.quote));r.state='approved';
 assert.throws(()=>activity(r,'remittance','SUP-1'));
 r.state='paid';r.settlement={cents:12345,reference:'TXN-1',source:'Staff',at:'2026-12-24'};
 const rows=['remittance','reissue_failed'].map(k=>activity(r,k,'SUP-1'));
 assert.equal(paymentStatus(r),'Payment Successful');
 assert.match(JSON.stringify(sections(r,rows)),/No confirmed reissue/);
 r.reissue={reference:'TICKET-1',pnr:'DEMO',at:'2026-12-24'};r.state='recorded';
 const before=JSON.stringify(r);
 for(const kind of ['cancellation','dispute','unauthorized','communication'])rows.push(activity(r,kind,'CASE-1'));
 assert.equal(JSON.stringify(r),before);
 assert.throws(()=>activity(r,'reissue_failed','ERR-1'));
 assert.throws(()=>activity(r,'communication','CVV 123'));
 const pdf=JSON.stringify(sections(r,rows));
 for(const word of ['Airline remittance','TICKET-1','TXN-1','Cancellation requested','Payment disputed','Unauthorized payment reported',acceptance])assert.ok(pdf.includes(word),word);
 assert.doesNotMatch(pdf,/collectcheckout/);
});
test('public policy, email, CRM, page and PDF use matching version and archived records retain prior wording',()=>{
 assert.equal(read('../src/modules/backoffice/change-policy.mjs'),read('../../frontend/src/shared/change-policy.mjs'));
 for(const name of ['RefundPolicyPage','TermsAndConditionsPage'])assert.match(read('../../frontend/src/shared/pages/'+name+'.js'),/policy.map/);
 const r=request(),mail=resendBody(r,url);
 r.consent=evidence(r,approve(r.quote));
 const pdf=JSON.stringify(sections(r));
 for(const [,v] of policy)for(const output of [mail.text,pdf,r.consent.conditions.join(' ')])assert.ok(output.includes(v));
 assert.ok(mail.html.includes(version));
 assert.match(read('../../frontend/public/change-review.html'),/AUTHORIZE PAYMENT OF/);
 assert.match(read('../../frontend/src/features/admin/components/FlightChanges.js'),/r.consent.conditions/);
 r.state='approved';r.consent.conditions=['Frozen older conditions'];
 assert.match(resendBody(r,null).html,/Frozen older conditions/);
 assert.match(JSON.stringify(sections(r)),/Frozen older conditions/);
});
