import {requireThat as check} from './flight-quote.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const activeStates=['draft','sending','failed','uncertain'];
const keys=['groups','ids','commands','method','merchant','subject','intro','terms','note','order','amount','pnr','link','reuse','penalty','agency','verified'];
export const draftInput=x=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]));
export function draftIdentity(x){
 check(typeof x.draftId==='string'&&uuid.test(x.draftId)&&Number.isInteger(x.draftRevision)&&x.draftRevision>0&&/^[a-f0-9]{64}$/.test(x.fingerprint),'Review the proposal again before saving or sending.');
 return {id:x.draftId,revision:x.draftRevision,fingerprint:x.fingerprint};
}
export function publicDraft(d){
 if(!d)return null;
 return {id:d.id,revision:d.revision,state:d.state,requestId:d.request_id,savedAt:d.saved_at,step:3,input:d.snapshot.input,plan:d.snapshot.plan,mail:{...d.snapshot.mail,draftId:d.id,draftRevision:d.revision,fingerprint:d.fingerprint}};
}
export function changeError(e){
 if(e.safe)return {code:'VALIDATION',message:e.message};
 const m=String(e.message||'');
 if(e.code==='23505'&&m.includes('ft_change_checkout'))return {code:'CHECKOUT_ALREADY_RESERVED',message:'This single-use payment link is already associated with an earlier flight-change request, including closed requests. Your draft is preserved. Verify the earlier payment status and use a fresh amount-matched link, or choose another authorized payment method.'};
 if(e.code==='23505'&&m.includes('ft_one_open_change'))return {code:'OPEN_CHANGE_EXISTS',message:'Another flight change is already open for this booking. Your draft is preserved. Review request history before proceeding.'};
 if(e.code==='23505'&&m.includes('ft_one_active_change_draft')||m.includes('FT_DRAFT_CHANGED'))return {code:'DRAFT_CONFLICT',message:'The saved draft was changed in another session. Resume the most recent draft and review its details before sending.'};
 if(m.includes('FT_DRAFT_NOT_FOUND'))return {code:'DRAFT_NOT_FOUND',message:'The reviewed draft is unavailable for this booking. Resume the saved draft before sending.'};
 if(m.includes('FT_DISPATCH_EXPIRED'))return {code:'DISPATCH_EXPIRED',message:'The existing authorization has expired or closed. Do not resend until the email provider result and request history have been reconciled.'};
 if(m.includes('Booking changed')||m.includes('Itinerary changed'))return {code:'BOOKING_CHANGED',message:'Booking or itinerary information changed after review. Your draft is preserved. Review the current booking and generate a new preview.'};
 return {code:'CHANGE_UNAVAILABLE',message:'Unable to complete the request. Your saved draft remains available; check request history before retrying.'};
}
export function submissionResult(d){return {requestId:d.request_id,providerId:d.provider_id,sentAt:d.accepted_at};}
