import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {agreementVersion as version,evidence,declarations,conditions,buildPaymentAgreement,reviewDigest,paymentStatus,status} from '../src/modules/backoffice/change-authorization.mjs';
import {gatewayPatch,verifiedEvent} from '../src/modules/backoffice/change-gateway.mjs';
import {resendBody,delivery} from '../src/modules/emails/change-resend.mjs';
const q={code:'DEMO',passengers:[{name:'A',role:'adult'},{name:'B',role:'CHD'},{name:'C',role:'infant'},{name:'D'}],
 changes:[],termsVersion:version,terms:'Sample fare terms',total:120001,cents:[120000,1,0,0],method:'link',checkout:'https://collectcheckout.com/r/example',order:'FT-'+randomUUID()};
q.policyText=conditions(q);q.paymentAgreement=buildPaymentAgreement(q);
const r={quote:q,id:randomUUID(),recipient:'example@example.invalid',state:'pending',expires_at:'2099-01-01',events:[]};
const link='https://www.faretransit.com/change-review.html#sample';
const body={action:'approve',accepted:true,signature:'A Smith',ack:declarations(q),reviewAck:q.paymentAgreement.reviewConfirmations,reviewDigest:reviewDigest(q),version};
const approved={...r,state:'approved',consent:evidence(r,body)};
test('approval captures exact terms, amount and recipient, no checkout secret',()=>{
 const c=approved.consent;
 assert.equal(c.amountCents,q.total);
 assert.equal(c.recipient,r.recipient);
 assert.deepEqual(c.statements,body.ack);
 assert.ok(c.conditions.includes(q.terms));
 assert.equal(c.ip,undefined);
 assert.ok(!JSON.stringify(c).includes(q.checkout));
 for(const bad of [{version:'old'},{ack:[]},{accepted:false},{signature:''}])assert.throws(()=>evidence(r,{...body,...bad}));
 assert.throws(()=>evidence({...r,quote:{...q,total:500}},body));
 assert.equal(evidence(r,{action:'decline'}).action,'decline');
 assert.equal(paymentStatus(approved),'Authorized');
});
test('categorized manifest, quote-only or expired requests never provide checkout',()=>{
 const html=resendBody(r,link).html;
 for(const word of ['Adults (1)','Children (1)','Infants (1)','Category not recorded','Pay and authorize','tel:+18009523332','favicon.png'])assert.ok(html.includes(word),word);
 assert.ok(!html.includes(q.checkout));
 const missing={...r,quote:{...q,method:'contact',checkout:null}};
 assert.equal(delivery(missing,r.recipient).approval,false);
 assert.match(resendBody(missing,link).html,/Contact FareTransit/);
 const expired={...r,expires_at:'2020-01-01'};
 assert.equal(status(expired),'Expired');
 for(const row of [missing,expired,approved])assert.doesNotMatch(JSON.stringify(resendBody(row,link)),/change-review|collectcheckout/);
});
test('stored method bound to holder and masked on email',()=>{
 const card={...q,method:'saved',checkout:null,card:'Visa ending 1234',last4:'1234',holder:'A Smith',billing:'••••, Rome, Italy',methodRef:randomUUID()};
 card.paymentAgreement=buildPaymentAgreement(card);
 const row={...r,quote:card};
 const html=resendBody(row,link).html;
 assert.match(html,/Authorize payment of USD/);assert.match(html,/Rome, Italy/);
 assert.ok(!html.includes(card.methodRef));
 const ok={...body,ack:declarations(card),reviewAck:card.paymentAgreement.reviewConfirmations,reviewDigest:reviewDigest(card)};
 assert.equal(evidence(row,ok).methodRef,card.methodRef);
 assert.throws(()=>evidence(row,{...ok,signature:'Other Person'}));
 assert.doesNotMatch(resendBody(row,null).html,/Visa ending|A Smith|Rome, Italy/);
});
function event(type='sale',result='success',override={}){
 const raw=Buffer.from(JSON.stringify({event_id:randomUUID(),event_type:'transaction.'+type+'.'+result,event_body:{
 merchant:{id:'42'},features:{is_test_mode:false},order_id:q.order,transaction_id:'123',transaction_type:'cc',currency:'USD',
 action:{amount:'1200.01',action_type:type,success:result==='success'?'1':'0',response_code:'100'},...override}}));
 const sig='t=1,s='+createHmac('sha256','test').update('1.').update(raw).digest('hex');
 assert.throws(()=>verifiedEvent(raw,sig,'other','42'));
 return verifiedEvent(raw,sig,'test','42');
}
test('signed response transitions, exact amount, duplicate delivery and late failure',()=>{
 const success=event();
 assert.equal(gatewayPatch(r,success),null);
 for(const bad of [{cents:1},{order:'other'}])assert.equal(gatewayPatch(approved,{...success,...bad}),null);
 assert.equal(event('sale','success',{features:{is_test_mode:true}}),null);
 assert.equal(event('sale','success',{currency:'EUR'}),null);
 const processing={...approved,...gatewayPatch(approved,event('auth'))};
 assert.equal(paymentStatus(processing),'Payment Processing');
 const failure=event('capture','failure');
 const failed={...processing,...gatewayPatch(processing,failure)};
 assert.equal(paymentStatus(failed),'Payment Failed');
 assert.equal(gatewayPatch(failed,failure),null);
 assert.match(resendBody(failed,null).html,/Payment Failed/);
 const paid={...failed,...gatewayPatch(failed,success)};
 assert.equal(paymentStatus(paid),'Payment Successful');
 assert.match(resendBody(paid,null).html,/Amount paid/);
 assert.equal(gatewayPatch(paid,success),null);
 assert.equal(gatewayPatch(paid,failure),null);
});
