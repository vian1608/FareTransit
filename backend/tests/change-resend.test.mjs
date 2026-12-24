import test from 'node:test';
import assert from 'node:assert/strict';
import {delivery,resendBody} from '../src/modules/emails/change-resend.mjs';
const q={code:'TEST',summary:['Hi','Deadline','Fare Transit'],passengers:[{name:'Test & Co'}],changes:[{previous:'old',proposed:'new'}],cents:[123,0,0,0],total:123,method:'link',checkout:'PRIVATE',terms:'Sample'};
const r={state:'pending',expires_at:'2099-01-01',quote:q};
const to='client@example.com',alt='second@example.com';
test('pending original and verified alternate',()=>{
 assert.deepEqual(delivery(r,to),{to,approval:true});
 assert.deepEqual(delivery(r,to,alt,true),{to:alt,approval:true});
 assert.throws(()=>delivery(r,to,alt,false));
 for(const email of ['bad',to+','+alt,to+'\nBcc:'+alt])assert.throws(()=>delivery(r,to,email,true));
});
test('only billing recipient gets saved card link',()=>{
 const saved={...r,quote:{...q,method:'saved'}};
 assert.ok(delivery(saved,to).approval);
 assert.equal(delivery(saved,to,alt,true).approval,false);
});
test('copies cannot expose payment or approval links',()=>{
 for(const state of ['review','approved','recorded','paid','declined','void']){
 const row={...r,state};
 assert.equal(delivery(row,to,alt,true).approval,false);
 const body=resendBody(row,null);
 assert.doesNotMatch(JSON.stringify(body),/PRIVATE|change-review|Authorize Changes/);
 assert.match(body.html,/Test &amp; Co/);
 }
 assert.equal(delivery({...r,expires_at:'2020-01-01'},to).approval,false);
});
test('fresh link in both versions with existing expiry',()=>{
 const body=resendBody(r,'https://www.faretransit.com/change-review.html#test');
 for(const part of [body.html,body.text])assert.match(part,/change-review.html#test/);
 assert.doesNotMatch(JSON.stringify(body),/PRIVATE/);
});
test('structured copy keeps itinerary with no CTA',()=>{
 const leg={from:'BOS',to:'ATL',carrier_code:'DL',flight_number:'1'};
 const body=resendBody({...r,state:'review',quote:{...q,mailJourneys:[{group:'Outbound',current:[leg],proposed:[leg]}]}},null,()=>null,{});
 assert.match(body.html,/Needs review/);assert.match(body.html,/Flight DL 1/);assert.doesNotMatch(body.html,/Review &amp; Authorize|Total payable|Payment pending/);
});
