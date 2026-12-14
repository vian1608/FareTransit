import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifiedManualFacts} from '../src/modules/authorizations/manual-authorization-link.mjs';
const token='fta_'+'a'.repeat(32),now=Date.parse('2026-12-14T00:00:00Z'),expiry='2026-12-15T00:00:00Z';
const b={id:'booking',status:'AWAITING_AUTHORIZATION',email:'sample@example.test',booking_revision:2,authorization_token:token,authorization_status:'AWAITING_PASSENGER',authorization_expires_at:expiry};
const a={booking_id:b.id,token,status:'pending',authorization_revision:2,expires_at:expiry,request_snapshot_hash:'hash',request_snapshot:{bookingId:b.id,bookingRevision:2,passenger:{email:b.email},paymentAuthorization:{splits:[{amount:10}]}}};
test('manual authorization is bound to live token, revision, recipient and expiry',()=>{
 assert.equal(verifiedManualFacts(b,a,token,{now}).recipient,b.email);
 for(const patch of [{authorization_token:null},{booking_revision:3},{email:'other@example.test'},{deleted_at:expiry},{status:'CANCELLED'},{authorization_status:'REAUTHORIZATION_REQUIRED'}])assert.equal(verifiedManualFacts({...b,...patch},a,token,{now}),null);
 assert.equal(verifiedManualFacts(b,a,token,{now:Date.parse(expiry)}),null);
 assert.equal(verifiedManualFacts(b,a,'pending',{now}),null);
 assert.equal(verifiedManualFacts(b,{...a,status:'revoked'},token,{now}),null);
});
test('preview contains no fake authorization URL and preparation is an explicit write endpoint',()=>{
 const renderer=readFileSync(new URL('../src/modules/emails/email-renderer.service.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(renderer,/SECURE-LINK-GENERATED-ON-SEND|\/authorize\/pending/);
 assert.match(renderer,/const token=previewOnly\?null:authContext.token/);
 const routes=readFileSync(new URL('../src/modules/admin/admin.routes.mjs',import.meta.url),'utf8');
 assert.match(routes,/prepare-authorization-email', adminWriteRateLimiter/);
});

test('manual issuance and sent audit use booking-first atomic service-only RPCs',()=>{
 const migration=readFileSync(new URL('../migrations/165_atomic_manual_authorization_email.sql',import.meta.url),'utf8');
 assert.match(migration,/ft_prepare_manual_authorization\(p_record jsonb\)/);
 assert.match(migration,/where id=candidate.booking_id for update/);
 assert.match(migration,/where id=p_booking for update/);
 assert.match(migration,/on conflict\(booking_id,email_type\) do update/);
 assert.match(migration,/AUTHORIZATION_EMAIL_MANUALLY_SENT/);
 assert.match(migration,/grant execute on function public.ft_mark_manual_authorization_sent\(uuid,text,text,text\) to service_role/);
 const controller=readFileSync(new URL('../src/modules/admin/admin.email-manual.controller.mjs',import.meta.url),'utf8');
 assert.match(controller,/rpc\('ft_mark_manual_authorization_sent'/);
});
