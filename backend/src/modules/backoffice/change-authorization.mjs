import crypto from 'node:crypto';
import {field, requireThat as check} from './flight-quote.mjs';

export const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'}).format(n/100);
import {version,legacyVersion,agreementVersion,policy,legacyPolicy,acceptance,retention,paymentDeclaration,travelConfirmation,paymentCheckboxes,paymentDisclosures,signatureDeclaration,authorizationNotice} from './change-policy.mjs';
export {version,legacyVersion,agreementVersion};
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
 const amount=money(q.total).replace(/\u00a0/g,' '),v=q.termsVersion||version;
 const paidV5=v===version&&q.total>0;
 const declarations=legacyDeclarations(q);
 if(q.total)declarations[0]=paymentDeclaration(amount);
 const checkboxes=paidV5?paymentCheckboxes(amount):null;
 return {termsVersion:v,amountCents:q.total,currency:'USD',
  merchant:q.total?{legalName:'FareTransit LLC',statementDescriptor:q.merchant||null}:null,
  declarations:paidV5?checkboxes.map(c=>c.text):declarations,
  reviewConfirmations:paidV5?[]:['I have reviewed the original itinerary.','I have reviewed the proposed itinerary.','I have reviewed the total payable of '+amount+'.'],
  travelInformation:[q.note,travelConfirmation].filter(Boolean),
  ...(paidV5?{checkboxes,paymentDisclosures:paymentDisclosures(amount),signatureDeclaration,authorizationNotice}:{})};
}
export const hasMandatoryPaymentConsent=q=>q.termsVersion===version&&q.total>0;
export function declarations(q){
 return q.paymentAgreement?.declarations||legacyDeclarations(q);
}
export function supportedQuote(q){
 if(q.termsVersion===legacyVersion)return Array.isArray(q.policyText);
 const a=q.paymentAgreement,paidV5=hasMandatoryPaymentConsent(q);
 const checkAgreement=[version,agreementVersion].includes(q.termsVersion)&&a?.termsVersion===q.termsVersion&&a.amountCents===q.total&&a.currency==='USD'&&
  Array.isArray(q.policyText)&&q.policyText.length>0&&Array.isArray(a.declarations)&&a.declarations.length===(paidV5?5:3)&&
  Array.isArray(a.reviewConfirmations)&&a.reviewConfirmations.length===(paidV5?0:3)&&Array.isArray(a.travelInformation)&&
  (q.total?a.merchant?.legalName==='FareTransit LLC':a.merchant===null);
 if(!checkAgreement||q.termsVersion!==version)return checkAgreement;
 // v5 binds the amount to each required declaration and to the email
 // disclosures. Compare known fields rather than JSON object key order.
 if(!Number.isSafeInteger(q.total)||q.total<0||!Array.isArray(q.cents)||q.cents.length!==4||q.cents.some(c=>!Number.isSafeInteger(c)||c<0)||q.cents.reduce((sum,c)=>sum+c,0)!==q.total)return false;
 if(!paidV5)return true;
 const expected=buildPaymentAgreement(q);
 const sameRows=(actual,rows,keys)=>Array.isArray(actual)&&actual.length===rows.length&&rows.every((row,i)=>actual[i]&&keys.every(k=>actual[i][k]===row[k]));
 return exact(a.declarations,expected.declarations)&&sameRows(a.checkboxes,expected.checkboxes,['id','title','text'])&&
  sameRows(a.paymentDisclosures,expected.paymentDisclosures,['title','text'])&&a.signatureDeclaration===expected.signatureDeclaration&&a.authorizationNotice===expected.authorizationNotice;
}
export const reviewDigest=q=>{
 const base=[q.code,q.revision,q.passengers,q.original,q.revised,q.changes,q.cents,q.total,q.method,q.methodRef,q.card,q.pnr,q.merchant,q.note,conditions(q),declarations(q),q.termsVersion||legacyVersion];
 // Preserve the archived v3 digest exactly; bind all v4 visible agreement fields and journey snapshots.
 if([version,agreementVersion].includes(q.termsVersion))base.push(q.paymentAgreement,q.mailJourneys);
 if(q.termsVersion===version)base.push(q.deadline,q.order,q.checkout?digest(q.checkout):null,q.holder,q.billing,q.providerHash);
 return digest(JSON.stringify(base));
};
const exact=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length&&expected.every((v,i)=>actual[i]===v);
export function evidence(r,body,meta={}){
 const q=r.quote,yes=body.action==='approve',statements=declarations(q),modern=[version,agreementVersion].includes(q.termsVersion),mandatory=hasMandatoryPaymentConsent(q);
 check(['approve','decline'].includes(body.action));
 if(yes){
  if(q.termsVersion===version)check(Date.parse(r.expires_at)>Date.now()&&(!q.deadline||q.deadline>Date.now()),'This proposal expired. Please contact FareTransit.');
  check(supportedQuote(q)&&body.reviewDigest===reviewDigest(q),'The quote or terms have changed. Request a fresh review.');
  check(available(q),'Please contact FareTransit for a secure payment option.');
  if(mandatory)check(body.accepted===true&&body.version===q.termsVersion&&exact(body.ack,statements)&&exact(body.checkboxAck,q.paymentAgreement.checkboxes.map(c=>c.id))&&body.signatureAck===q.paymentAgreement.signatureDeclaration&&body.amountCents===q.total,'Please review and accept all required payment authorization declarations before continuing.');
  else check(body.accepted===true&&exact(body.ack,statements)&&body.version===q.termsVersion&&(!modern||exact(body.reviewAck,q.paymentAgreement.reviewConfirmations)),'Review the current terms and accept each declaration.');
  check(field(body.signature,100).length>=2&&(!q.holder||q.holder.trim().toLowerCase()===body.signature.trim().toLowerCase()),'Type the cardholder’s full name.');
 }
 const at=new Date().toISOString();
 return {action:body.action,at,timezone:'UTC',reference:r.id,booking:q.code,
 recipient:r.recipient||q.billingRecipient||null,method:q.method,methodRef:q.methodRef||(q.checkout?digest(q.checkout):null),last4:q.last4||null,
 ...(yes?{signature:body.signature.trim(),statements,termsVersion:q.termsVersion,conditions:conditions(q),amountCents:q.total,currency:'USD',
 reviewDigest:reviewDigest(q),snapshotHash:digest(JSON.stringify(q)),
 ...(modern?{paymentAgreement:q.paymentAgreement,reviewConfirmations:q.paymentAgreement.reviewConfirmations,
 itineraryHash:digest(JSON.stringify([q.passengers,q.original,q.revised,q.mailJourneys])),consentEvent:'customer_electronic_approval'}:{}),
 ...(mandatory?{signatureDeclaration:q.paymentAgreement.signatureDeclaration,checkboxAcceptances:q.paymentAgreement.checkboxes.map(c=>({...c,accepted:true,acceptedAt:at,authorizationReference:r.id,termsVersion:q.termsVersion}))}:{})}:{}),
 ...(meta.enabled&&meta.deviceEvidence?{
  ip:meta.deviceEvidence.ip,
  browser:meta.deviceEvidence.userAgent,
  deviceEvidence:{...meta.deviceEvidence,capturedAt:at}
 }:{})};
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
