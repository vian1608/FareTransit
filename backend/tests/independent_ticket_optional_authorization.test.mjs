import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleLinkedDocument,linkedDocumentRevisionMatches} from '../src/modules/independent-tickets/ticket.source-validation.mjs';
const booking={id:'booking-1',status:'AWAITING_AUTHORIZATION',email:'passenger@example.com',booking_revision:2,deleted_at:null};
test('verified reservation document eligibility does not require payment consent',()=>{
 for(const authorization_status of [undefined,'AWAITING_AUTHORIZATION','REAUTHORIZATION_REQUIRED','AUTHORIZED']){
  assert.equal(eligibleLinkedDocument({...booking,authorization_status},'Passenger@example.com'),true);
 }
});
test('optional consent does not relax booking and recipient checks',()=>{
 for(const status of ['DRAFT','FAILED','CANCELLED','CANCELED','REFUNDED','VOID','VOIDED','']){
  assert.equal(eligibleLinkedDocument({...booking,status},booking.email),false);
 }
 assert.equal(eligibleLinkedDocument({...booking,deleted_at:'2026-01-01'},booking.email),false);
 assert.equal(eligibleLinkedDocument(booking,'other@example.com'),false);
 assert.equal(eligibleLinkedDocument({...booking,booking_revision:null},booking.email),false);
});
test('delivery must match current revision; only legacy archive paths may omit it',()=>{
 assert.equal(linkedDocumentRevisionMatches(booking,2),true);
 assert.equal(linkedDocumentRevisionMatches(booking,1),false);
 assert.equal(linkedDocumentRevisionMatches(booking,null),false);
 assert.equal(linkedDocumentRevisionMatches(booking,null,{allowMissing:true}),true);
 assert.equal(linkedDocumentRevisionMatches(booking,1,{allowMissing:true}),false);
});
