import crypto from 'node:crypto';
import {isIP} from 'node:net';
import {field, requireThat as check} from './flight-quote.mjs';

export const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'}).format(n/100);
import {version,legacyVersion,policy,legacyPolicy,acceptance,retention,paymentDeclaration,travelConfirmation} from './change-policy.mjs';
export {version,legacyVersion};
export const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
export function available(q){
 if(q.total===0)return q.method==='waiver';
 if(q.method==='link')return typeof q.checkout==='string'&&/^https:\/\/collectcheckout\.com\/r\/[a-zA-Z0-9_-]{6,100}$/.test(q.checkout);
 return q.method==='saved'&&!!q.holder&&!!q.card?.match(/ending \d{4}\b/);
}
export function conditions(q){
 if(q.policyText)return q.policyText;
 return [...(q.total?(q.termsVersion===legacyVersion?legacyPolicy:policy).map(([title,text])=>title+' — '+text):[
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
// v3 declarations and digest are intentionally preserved, including for links issued before deployment.
const legacyDeclarations=q=>[q.total?acceptance:'I confirm the proposed flights and passenger details for booking '+q.code+'.',
 q.total?'I am the cardholder and authorize FareTransit LLC to charge '+money(q.total)+' '+(q.method==='saved'?'to '+q.card:'through secure checkout')+' once for this flight change.':'I acknowledge there is no additional collection.',
 'I accept the displayed terms for booking '+q.code+' and agree to sign electronically.'];
export function buildPaymentAgreement(q){
 const amount=money(q.total).replace(/\u00a0/g,' ');
 const declarations=legacyDeclarations(q);
 if(q.total)declarations[0]=paymentDeclaration(amount);
 return {termsVersion:version,amountCents:q.total,currency:'USD',
  merchant:q.total?{legalName:'FareTransit LLC',statementDescriptor:q.merchant||null}:null,
  declarations,
  reviewConfirmations:['I have reviewed the original itinerary.','I have reviewed the proposed itinerary.','I have reviewed the total payable of '+amount+'.'],
  travelInformation:[q.note,travelConfirmation].filter(Boolean)};
}
export function declarations(q){
 return q.paymentAgreement?.declarations||legacyDeclarations(q);
}
export function supportedQuote(q){
 if(q.termsVersion===legacyVersion)return Array.isArray(q.policyText);
 const a=q.paymentAgreement;
 return q.termsVersion===version&&a?.termsVersion===version&&a.amountCents===q.total&&a.currency==='USD'&&
  Array.isArray(q.policyText)&&q.policyText.length>0&&Array.isArray(a.declarations)&&a.declarations.length===3&&
  Array.isArray(a.reviewConfirmations)&&a.reviewConfirmations.length===3&&Array.isArray(a.travelInformation)&&
  (q.total?a.merchant?.legalName==='FareTransit LLC':a.merchant===null);
}
export const reviewDigest=q=>{
 const base=[q.code,q.revision,q.passengers,q.original,q.revised,q.changes,q.cents,q.total,q.method,q.methodRef,q.card,q.pnr,q.merchant,q.note,conditions(q),declarations(q),q.termsVersion||legacyVersion];
 // Preserve the archived v3 digest exactly; bind all v4 visible agreement fields and journey snapshots.
 if(q.termsVersion===version)base.push(q.paymentAgreement,q.mailJourneys);
 return digest(JSON.stringify(base));
};
const exact=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length&&expected.every((v,i)=>actual[i]===v);
export function evidence(r,body,meta={}){
 const q=r.quote,yes=body.action==='approve',statements=declarations(q),modern=q.termsVersion===version;
 check(['approve','decline'].includes(body.action));
 if(yes){
  check(supportedQuote(q)&&body.reviewDigest===reviewDigest(q),'The quote or terms have changed. Request a fresh review.');
  check(available(q),'Please contact FareTransit for a secure payment option.');
  check(body.accepted===true&&exact(body.ack,statements)&&body.version===q.termsVersion&&(!modern||exact(body.reviewAck,q.paymentAgreement.reviewConfirmations)),'Review the current terms and accept each declaration.');
  check(field(body.signature,100).length>=2&&(!q.holder||q.holder.trim().toLowerCase()===body.signature.trim().toLowerCase()),'Type the cardholder’s full name.');
 }
 return {action:body.action,at:new Date().toISOString(),timezone:'UTC',reference:r.id,booking:q.code,
 recipient:r.recipient||q.billingRecipient||null,method:q.method,methodRef:q.methodRef||(q.checkout?digest(q.checkout):null),last4:q.last4||null,
 ...(yes?{signature:body.signature.trim(),statements,termsVersion:q.termsVersion,conditions:conditions(q),amountCents:q.total,currency:'USD',
 reviewDigest:reviewDigest(q),snapshotHash:digest(JSON.stringify(q)),
 ...(modern?{paymentAgreement:q.paymentAgreement,reviewConfirmations:q.paymentAgreement.reviewConfirmations,
 itineraryHash:digest(JSON.stringify([q.passengers,q.original,q.revised,q.mailJourneys])),consentEvent:'customer_electronic_approval'}:{})}:{}),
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
