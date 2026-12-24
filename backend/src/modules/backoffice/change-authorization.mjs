import crypto from 'node:crypto';
import {isIP} from 'node:net';
import {field, requireThat as check} from './flight-quote.mjs';

export const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'}).format(n/100);
import {version,policy,acceptance,retention} from './change-policy.mjs';
export {version};
export const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
export function available(q){
 if(q.total===0)return q.method==='waiver';
 if(q.method==='link')return typeof q.checkout==='string'&&/^https:\/\/collectcheckout\.com\/r\/[a-zA-Z0-9_-]{6,100}$/.test(q.checkout);
 return q.method==='saved'&&!!q.holder&&!!q.card?.match(/ending \d{4}\b/);
}
export function conditions(q){
 if(q.policyText)return q.policyText;
 return [...(q.total?policy.map(([title,text])=>title+' — '+text):[
 'No additional payment is required. Check names, flights and dates. Only confirmed airline reissue completes the change. A different itinerary or amount requires new approval.',retention]),
 q.terms].filter(Boolean);
}
// Presentation only: keep the quoted/accepted conditions and their digest intact.
// The disclosure is one of the existing terms, not an additional copy of it.
export function changeConditionSections(values=[]){
 const disclosures=[],terms=[];
 for(const value of values.filter(Boolean)){
  (/^Important payment (?:and|&) refund disclosure\s+—\s+/i.test(value)?disclosures:terms).push(value);
 }
 return {disclosures,terms};
}
export function declarations(q){
 return [q.total?acceptance:'I confirm the proposed flights and passenger details for booking '+q.code+'.',
 q.total?'I am the cardholder and authorize FareTransit LLC to charge '+money(q.total)+' '+(q.method==='saved'?'to '+q.card:'through secure checkout')+' once for this flight change.':'I acknowledge there is no additional collection.',
 'I accept the displayed terms for booking '+q.code+' and agree to sign electronically.'];
}
export const reviewDigest=q=>digest(JSON.stringify([q.code,q.revision,q.passengers,q.original,q.revised,q.changes,q.cents,q.total,q.method,q.methodRef,q.card,q.pnr,q.merchant,q.note,conditions(q),declarations(q),version]));
export function evidence(r,body,meta={}){
 const q=r.quote,yes=body.action==='approve',statements=declarations(q);
 check(['approve','decline'].includes(body.action));
 if(yes){
  check((!q.termsVersion||q.termsVersion===version)&&(!q.policyText||body.reviewDigest===reviewDigest(q)),'The quote or terms have changed. Request a fresh review.');
  check(available(q),'Please contact FareTransit for a secure payment option.');
  check(body.accepted===true&&Array.isArray(body.ack)&&body.ack.length===statements.length&&statements.every((v,i)=>body.ack[i]===v)&&body.version===version,'Review the current terms and accept each declaration.');
  check(field(body.signature,100).length>=2&&(!q.holder||q.holder.trim().toLowerCase()===body.signature.trim().toLowerCase()),'Type the cardholder’s full name.');
 }
 return {action:body.action,at:new Date().toISOString(),timezone:'UTC',reference:r.id,booking:q.code,
 recipient:r.recipient||q.billingRecipient||null,method:q.method,methodRef:q.methodRef||(q.checkout?digest(q.checkout):null),last4:q.last4||null,
 ...(yes?{signature:body.signature.trim(),statements,termsVersion:version,conditions:conditions(q),amountCents:q.total,currency:'USD',
 reviewDigest:reviewDigest(q),snapshotHash:digest(JSON.stringify(q))}:{}),
 ...(meta.enabled?{ip:isIP(meta.ip||'')?meta.ip:null,browser:String(meta.ua||'').slice(0,256)}:{})};
}
export function paymentStatus(r){
 if(!r.quote.total)return 'No balance';
 if(r.settlement?.cents===r.quote.total)return 'Payment Successful';
 const last=r.events?.filter(e=>['failed','processing'].includes(e.state)).at(-1);
 if(last)return last.state==='failed'?'Payment Failed':'Payment Processing';
 return r.consent?.action==='approve'?'Authorized':'Quoted';
}
export function status(r){
 if(r.state==='pending'&&(Date.parse(r.expires_at)<=Date.now()||r.quote.deadline<=Date.now()))return 'Expired';
 if(r.state==='pending'&&r.quote.method==='contact')return 'Quote only';
 return ({pending:'Awaiting Customer Authorization',approved:'Authorized',paid:'Payment Successful',recorded:'Changes completed',review:'Needs review',void:'Closed',declined:'Authorization Declined'})[r.state];
}
