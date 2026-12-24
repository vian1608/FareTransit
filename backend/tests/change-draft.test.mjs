import test from 'node:test';
import assert from 'node:assert/strict';
import {draftIdentity,draftInput,publicDraft,changeError,submissionResult} from '../src/modules/backoffice/change-draft.mjs';
const id='12345678-1234-1234-1234-123456789abc',fingerprint='a'.repeat(64);
test('draft ID and revision are mandatory and validated',()=>{
 assert.deepEqual(draftIdentity({draftId:id,draftRevision:2,fingerprint}),{id,revision:2,fingerprint});
 assert.throws(()=>draftIdentity({draftId:id,draftRevision:0,fingerprint}));
 assert.throws(()=>draftIdentity({draftId:'other',draftRevision:2,fingerprint}));
});
test('draft returns only reviewed workflow fields, not raw provider credentials',()=>{
 const input=draftInput({amount:'1573.78',terms:'conditions',mode:'send',cardNumber:'secret',providerHash:'secret'});
 assert.deepEqual(input,{terms:'conditions',amount:'1573.78'});
 const d=publicDraft({id,revision:2,fingerprint,state:'draft',snapshot:{input,mail:{to:'qa@example.com'},plan:{},quote:{providerHash:'secret'}}});
 assert.equal(d.mail.draftId,id);assert.equal(d.mail.draftRevision,2);assert.equal(d.step,3);
 assert.ok(!JSON.stringify(d).includes('secret'));
});
test('checkout conflict maps to an actionable error without leaking checkout URL',()=>{
 const e=changeError({code:'23505',message:'duplicate key value violates unique constraint "ft_change_checkout"',details:'https://private-link'});
 assert.equal(e.code,'CHECKOUT_ALREADY_RESERVED');assert.match(e.message,/single-use/);assert.ok(!JSON.stringify(e).includes('private-link'));
});
test('draft conflict and expired dispatch stay distinct',()=>{
 assert.equal(changeError(Error('FT_DRAFT_CHANGED')).code,'DRAFT_CONFLICT');
 assert.equal(changeError(Error('FT_DISPATCH_EXPIRED')).code,'DISPATCH_EXPIRED');
 assert.equal(changeError(Error('Booking changed')).code,'BOOKING_CHANGED');
});
test('duplicate success uses persisted provider ID and timestamp',()=>{
 assert.deepEqual(submissionResult({request_id:id,provider_id:'provider-id',accepted_at:'2026-12-24T00:00:00Z'}),{requestId:id,providerId:'provider-id',sentAt:'2026-12-24T00:00:00Z'});
});
