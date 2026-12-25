import {money,paymentStatus,status,changeConditionSections} from './change-authorization.mjs';
import {field,requireThat as check} from './flight-quote.mjs';
import {missingDeviceEvidence} from '../authorizations/customer-device-evidence.mjs';
import {changeReviewView} from './change-review-view.mjs';

export const labels={sent:'Initial email submitted',remittance:'Airline remittance',airline_submitted:'Airline change submitted',reissue_failed:'Reissue failed',cancellation:'Cancellation requested',dispute:'Payment disputed',unauthorized:'Unauthorized payment reported',communication:'Customer communication',resolution:'Resolution'};
export function activity(r,kind,reference){
 check(Object.hasOwn(labels,kind)&&kind!=='sent','Unknown event');
 if(kind==='remittance')check(r.quote.total>0&&r.settlement?.cents===r.quote.total,'Verify payment collection first.');
 if(kind==='airline_submitted')check(r.consent?.action==='approve'&&(!r.quote.total||r.settlement?.cents===r.quote.total),'Verify approval, payment if required, and the airline submission first.');
 if(kind==='reissue_failed')check(r.consent?.action==='approve'&&!r.reissue,'Check current reissue status.');
 const value=field(reference,180);
 check(!/^\d{3,4}$/.test(value)&&!/https?:|\b(cvv|cvc|pan|card number|security code)\b/i.test(value),'Use a reference only. Do not include credentials or links.');
 return {change_id:r.id,kind,reference:value};
}
export function sections(r,activityRows=[],mail=[]){
 const q=r.quote,c=r.consent,p=r.settlement;
 const accepted=c?.action==='approve'&&Array.isArray(c.conditions);
 const {disclosures,terms}=changeConditionSections(accepted?c.conditions:q.policyText||[q.terms]);
 const block=(heading,...lines)=>({heading,lines:lines.filter(Boolean)});
 return [
 block('Flight change record',q.code+' · '+r.id,'Created '+r.created_at+' by '+r.actor,status(r)+' · '+paymentStatus(r),q.pnr&&'Proposed PNR '+q.pnr),
 block('Passengers',...q.passengers.map(v=>v.name+(v.role?' · '+v.role:''))),
 block('Original itinerary',...(q.original||q.changes.map(v=>v.previous))),
 block('Proposed itinerary',...(q.revised||q.changes.map(v=>v.proposed))),
 block('Flight change payment summary','Additional fare and taxes · '+money(q.cents[0]+q.cents[3]),'Airline change penalty · '+money(q.cents[1]),q.cents[2]?'FareTransit service fee · '+money(q.cents[2]):'','Total payable (original quote) · '+money(q.total)),
 block('Payment authorization / customer decision',q.merchant,q.methodLabel||q.method,q.card?.match(/^.*?ending \d{4}/)?.[0],c?.action||'No decision recorded',c?.signature,c?.recipient,c?.at,c?.timezone,c?.currency&&'Authorized · '+money(c.amountCents),c?.methodRef&&'Method reference · '+c.methodRef,c?.last4&&'Ending '+c.last4,c?.ip,c?.browser,...(c?.statements||[]),...(c?.checkboxAcceptances||[]).map(v=>v.title+' · '+(v.accepted===true?'Accepted':'Not accepted')+' · '+v.acceptedAt+' · '+v.authorizationReference+' · '+v.termsVersion),c?.signatureDeclaration),
 block('Important payment & refund disclosure',...disclosures),
 block('Change and cancellation terms · '+(accepted?'Accepted terms':'Quoted conditions only'),c?.termsVersion||q.termsVersion,...terms),
 block('Important travel information',q.note),
 block('Evidence references',c?.reviewDigest&&'Review SHA-256 · '+c.reviewDigest,c?.snapshotHash&&'Quote SHA-256 · '+c.snapshotHash),
 block('Payment and ticketing',q.order,p?'Payment · '+money(p.cents)+' · '+p.reference+' · '+p.source+' · '+p.at:'No verified payment recorded',p?.last4&&'Ending '+p.last4,r.reissue?'Reissue · '+r.reissue.reference+' · PNR '+r.reissue.pnr+' · '+r.reissue.at:'No confirmed reissue recorded',...(r.events||[]).map(e=>[e.at,e.state,e.actor,e.reference,e.type,e.response,e.eventId].filter(Boolean).join(' · '))),
 block('Communications and supporting references',q.subject,r.recipient&&'Latest approval recipient · '+r.recipient,...mail.map(m=>[m.created_at,m.kind,m.recipient,m.outcome,m.provider_id,m.actor].filter(Boolean).join(' · ')),...activityRows.map(a=>[a.created_at,labels[a.kind],a.reference,a.actor].join(' · '))),
 block('FareTransit LLC · Customer support','+1 (800) 952-3332 · support@faretransit.com · www.faretransit.com')
 ].filter(b=>b.lines.length);
}

// This renderer consumes only the saved flight-change record and its request-scoped audit rows.
// It does not reconstruct terms from the currently published policy or consult the live booking.
export const evidenceFilename=record=>'FareTransit_FlightChange_Evidence_'+String(record.quote.code||record.id).replace(/[^A-Za-z0-9_-]/g,'_')+'.pdf';
const utc=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toISOString().replace('T',' ').replace('Z',' UTC'):v||'Not recorded';
const join=(...parts)=>parts.filter(v=>v!==null&&v!==undefined&&v!=='').join(' · ');
const displayDate=v=>v||'Date not recorded';
const displayTime=v=>v||'Time not recorded';
function itinerary(layout,journeys,key){
 const {heading,card,paragraph,muted,wine,navy}=layout;
 heading(key==='original'?'Original flight itinerary  /  Airport local times':'Proposed flight itinerary  /  Airport local times',100);
 if(!journeys.some(j=>j[key].length))paragraph('No flight details recorded in this authorization snapshot.');
 for(const journey of journeys){
  const legs=journey[key];
  if(!legs.length)continue;
  for(const [index,leg] of legs.entries()){
   const state=key==='proposed'?({changed:'Changed',unchanged:'Unchanged',review:'Comparison unavailable'})[journey.state]:'Original';
   const marker=key==='proposed'?({new:'New flight',changed:'Changed flight',unchanged:'Unchanged flight'})[leg.state]:'';
   const title=join(journey.name.toUpperCase(),leg.raw?'Archived segment':displayDate(leg.departureDate),state,legs.length>1?'Segment '+(index+1)+' of '+legs.length:'');
   const rows=[{text:title,bold:true,color:journey.state==='changed'&&key==='proposed'?wine:navy,size:9}];
   if(leg.connection)rows.push({text:join('Connection in '+leg.connection.airport,leg.connection.nextAirport!==leg.connection.airport?'Next airport '+leg.connection.nextAirport:'',leg.connection.duration),color:muted,size:8.5});
   if(leg.raw)rows.push({text:leg.raw,size:9});
   else {
    rows.push({text:(leg.origin||'Airport not recorded')+' → '+(leg.destination||'Airport not recorded'),bold:true,color:navy,size:14});
    rows.push({text:join(leg.airline===leg.flightNumber?'':leg.airline,leg.flightNumber,marker),bold:true,size:9});
    rows.push({text:'Departure: '+displayDate(leg.departureDate)+' '+displayTime(leg.departureTime)+'   |   Arrival: '+displayDate(leg.arrivalDate)+' '+displayTime(leg.arrivalTime),size:9});
    rows.push({text:join(leg.cabin,leg.duration,leg.baggage&&'Baggage '+leg.baggage),color:muted,size:8.5});
   }
   card(rows,key==='proposed'&&journey.state==='changed');
  }
 }
}
export async function evidencePDF(r,activityRows=[],mail=[],dispatch=null,lookup=()=>null,generatedAt=new Date().toISOString()){
 const q=r.quote,c=r.consent,p=r.settlement;
 const {journeys,passengers,paymentRows}=changeReviewView(q,lookup);
 // Old requests recorded the initial provider response in activity instead of the dispatch table.
 const initial=activityRows.find(a=>a.kind==='sent');
 const submittedAt=dispatch?.provider_id&&dispatch.accepted_at?dispatch.accepted_at:initial?.created_at;
 const initialReference=dispatch?.provider_id||initial?.reference?.split(' · SHA-256 ')[0];
 const approved=c?.action==='approve';
 const termsAccepted=approved&&Array.isArray(c.conditions)&&c.conditions.length>0;
 const acceptedAgreement=approved?c.paymentAgreement:null;
 const agreement=acceptedAgreement||(!approved?q.paymentAgreement:null);
 const paymentState=paymentStatus(r)==='Authorized'?'Payment pending — authorization only':paymentStatus(r);
 const {disclosures,terms}=changeConditionSections(termsAccepted?c.conditions:q.policyText||[q.terms]);
 const {createEvidenceLayout}=await import('../authorizations/evidence-layout.mjs');
 const layout=createEvidenceLayout({ref:q.code||'Not recorded',title:'FLIGHT CHANGE AUTHORIZATION EVIDENCE',size:'A4',supportFooter:true});
 const {page,heading,pair,paragraph,card,row,navy,wine,muted,finish}=layout;
 page();
 paragraph('FareTransit LLC',10,true,navy);
 paragraph('Generated '+utc(generatedAt),8.5,false,muted);
 heading('Authorization summary',105);
 card([{text:status(r)||'Status not recorded',size:13,bold:true,color:wine},{text:q.total===0?'No payment required':join(paymentState,'Quoted total '+money(q.total)),size:10,bold:true,color:navy}]);
 pair('Booking reference',q.code);
 pair('Authorization ref.',r.id);
 pair('Customer',q.passengers?.find(v=>v.primary)?.name||passengers[0]?.name);
 pair('Email submitted',submittedAt?utc(submittedAt):'Submission not confirmed');
 pair('Customer decision',approved?'Authorized':c?.action==='decline'?'Declined':'No decision recorded');
 pair('Decision timestamp',c?.at?utc(c.at):'Not recorded');
 pair('Expiry',utc(r.expires_at));
 if(q.pnr)pair('Proposed airline ref.',q.pnr);
 if(Number.isFinite(q.deadline)&&q.deadline<Date.parse(r.expires_at))pair('Travel cutoff',utc(q.deadline));
 heading('Passenger details');
 if(!passengers.length)paragraph('No passenger details recorded.');
 for(const [i,pax] of passengers.entries())card([{text:'Passenger '+(i+1)+'  /  '+pax.type,bold:true,color:muted,size:8.5},{text:pax.name||'Name not recorded',bold:true,color:navy,size:10}]);
 itinerary(layout,journeys,'original');
 itinerary(layout,journeys,'proposed');
 heading('Flight change payment summary',100);
 for(const item of paymentRows)row(item.label,money(item.cents).replace(/^USD\s*/,''),'USD');
 row('TOTAL PAYABLE (original quote)',money(q.total).replace(/^USD\s*/,''),'USD',true);
 pair('Payment status',q.total===0?'No payment required':paymentState);
 if(q.total>0){
  pair('Payment method',q.methodLabel||({saved:'Card on file',link:'Payment link',contact:'Contact FareTransit'})[q.method]);
  if(q.card?.match(/^.*?ending \d{4}\b/i))pair('Saved card',q.card.match(/^.*?ending \d{4}\b/i)[0]);
  pair('Merchant',q.merchant);
  if(p){
   pair('Recorded payment',join(money(p.cents),p.source,utc(p.at)));
   pair('Payment reference',p.reference);
  }else paragraph('No verified payment recorded.',9,false,muted);
 }
 heading('Customer payment authorization & consent',90);
 card([{text:approved?'CUSTOMER AUTHORIZATION RECORDED':c?.action==='decline'?'CUSTOMER DECLINED':'NO CUSTOMER AUTHORIZATION RECORDED',size:10,bold:true,color:wine},
  {text:approved&&Number.isInteger(c.amountCents)?'AMOUNT AUTHORIZED: '+money(c.amountCents):'QUOTED AMOUNT: '+money(q.total),size:13,bold:true,color:navy},
  {text:approved?'Authorization is not proof of payment capture or airline ticket reissue.':'The quoted wording below is not evidence of customer acceptance.',size:9,color:muted}],true);
 pair('Customer',q.passengers?.find(v=>v.primary)?.name||passengers[0]?.name);
 pair('Booking reference',q.code);
 pair('Authorization ref.',r.id);
 pair('Consent status',approved?'Electronic authorization recorded':c?.action==='decline'?'Customer declined':'No authorization recorded');
 pair('Authorization date',approved?utc(c.at):'Not recorded');
 // These fields come strictly from the saved consent event, not a later request.
 const device=c?.deviceEvidence||null;
 heading('Customer Authorization & Device Evidence',95);
 pair('Customer IP address',device?.ip||missingDeviceEvidence);
 pair('Browser',device?.browser||missingDeviceEvidence);
 pair('Operating system',device?.operatingSystem||missingDeviceEvidence);
 pair('Device type',device?.deviceType||missingDeviceEvidence);
 pair('Authorization timestamp',c?.at?utc(c.at):'Not recorded');
 pair('Authorization reference',r.id);
 pair('Consent status',approved?'Electronic authorization recorded':c?.action==='decline'?'Customer declined':'No authorization recorded');
 pair('User-agent information',device?.userAgent||missingDeviceEvidence);
 paragraph('IP and device details support the audit trail; they do not conclusively establish customer identity.',8.5,false,muted);
 pair('Amount currency',approved?c.currency||'Not recorded':agreement?.currency||'USD (quoted)');
 if(agreement?.merchant){
  pair(approved?'Merchant of record':'Merchant of record (quoted)',agreement.merchant.legalName);
  pair('Payment collector',agreement.merchant.legalName);
  if(agreement.merchant.statementDescriptor)pair('Statement descriptor',agreement.merchant.statementDescriptor+' (quoted; where applicable)');
 }else if(q.total>0){
  pair('Archived merchant / descriptor',q.merchant);
  if(approved)paragraph('A separate merchant identity snapshot was not stored for this legacy authorization.',9,false,muted);
 }
 pair('Payment status',q.total===0?'No payment required':paymentState);
 const attempt=(r.events||[]).filter(e=>['processing','failed'].includes(e.state)).at(-1);
 if(p?.reference)pair('Payment transaction ref.',p.reference);
 else if(attempt?.reference)pair('Payment attempt ref.',join(attempt.reference,attempt.state));
 else if(q.total>0)pair('Payment transaction ref.','Not recorded');
 if(approved){
  pair('Electronic signature',c.signature);
  pair('Method',q.methodLabel||c.method);
  pair('Customer email',c.recipient);
 }
 pair('Terms version',termsAccepted?c.termsVersion:q.termsVersion);
 if(approved&&!acceptedAgreement)paragraph('Legacy authorization — only declarations and conditions actually saved with this record are evidence of acceptance. The current expanded wording has not been added.',9,false,muted);
 const recordedStatements=approved?c.statements:agreement?.declarations;
 // Only the committed acceptance array is evidence of individual checkboxes;
 // never derive a positive acceptance flag from a quoted or legacy declaration.
 const checkboxRecords=approved&&Array.isArray(c.checkboxAcceptances)?c.checkboxAcceptances:null;
 if(agreement?.paymentDisclosures?.length){
  paragraph('Important payment & authorization information (original email disclosure)',10,true,wine);
  for(const d of agreement.paymentDisclosures)paragraph(d.title+' — '+d.text,9);
 }
 if(checkboxRecords?.length){
  paragraph('Mandatory checkbox acceptance records',10,true,wine);
  for(const [i,v] of checkboxRecords.entries())card([
   {text:'Checkbox '+(i+1)+' — '+v.title,bold:true,color:wine,size:10},
   {text:v.text,size:9.5},
   {text:'Accepted: '+(v.accepted===true?'Yes':'No / not recorded')+' · '+(v.accepted===true?utc(v.acceptedAt):'No acceptance timestamp'),bold:true,color:navy,size:9},
   {text:'Authorization ref. '+(v.authorizationReference||'Not recorded')+' · Terms '+(v.termsVersion||'Not recorded'),color:muted,size:8.5}
  ],true);
  if(c.signatureDeclaration){paragraph('Electronic signature declaration',9,true,wine);paragraph(c.signatureDeclaration,9.5);}
 }else if(agreement?.checkboxes?.length&&!approved){
  paragraph('Mandatory checkboxes — quoted declarations only',10,true,wine);
  for(const [i,v] of agreement.checkboxes.entries())card([{text:'Checkbox '+(i+1)+' — '+v.title,bold:true,color:wine,size:10},{text:v.text,size:9.5},{text:'Acceptance not recorded · No acceptance timestamp',color:muted,size:9}],true);
 }
 if(checkboxRecords?.length||agreement?.checkboxes?.length&&!approved){/* rendered above */}
 else if(recordedStatements?.length){
  paragraph(approved?'Exact recorded customer declarations':'Quoted customer declarations — not accepted',10,true,wine);
  for(const [i,v] of recordedStatements.entries())card([{text:v,size:i===0?10:9.5}],i===0);
 }else paragraph(approved?'No customer declarations were stored.':'No signed customer declaration.',9,false,muted);
 if(approved&&c.reviewConfirmations?.length){
  paragraph('Recorded itinerary and amount confirmations',9,true,navy);
  for(const v of c.reviewConfirmations)paragraph(v);
 }
 if(!termsAccepted)paragraph(approved?'Accepted terms were not stored in this record. Any quoted terms below are not proof of acceptance.':'Quoted terms only — no acceptance recorded.',9,true,wine);
 else paragraph('Exact accepted terms from the archived authorization.',9,true,navy);
 if(disclosures.length){
  paragraph('Important payment & refund disclosure',9,true,wine);
  for(const v of disclosures)paragraph(v);
 }
 paragraph('Change and cancellation terms',9,true,wine);
 if(!terms.length)paragraph('Terms not recorded in the saved snapshot.');
 for(const v of terms){
  if(/^Non-refundable payment & transaction dispute terms — /i.test(v)){
   paragraph('NON-REFUNDABLE PAYMENT & TRANSACTION DISPUTE TERMS',9,true,wine);
   card([{text:v.slice(v.indexOf(' — ')+3),size:9.5}],true);
  }else paragraph(v);
 }
 const travel=agreement?.travelInformation||[q.note].filter(Boolean);
 if(travel.length){paragraph('Important travel information',9,true,wine);for(const v of travel)paragraph(v);}
 heading('Payment, remittance & airline completion',75);
 pair('Customer authorization',approved?'Recorded':c?.action==='decline'?'Declined':'Not recorded');
 pair('Payment capture',q.total===0?'No payment required':paymentState);
 if(p)pair('Recorded payment',join(money(p.cents),p.source,utc(p.at),p.reference));
 const remit=activityRows.filter(a=>a.kind==='remittance'),airline=activityRows.filter(a=>a.kind==='airline_submitted');
 pair('Airline remittance',remit.length?remit.map(a=>join(a.reference,utc(a.created_at))).join(' | '):'No remittance reference recorded');
 pair('Airline change submission',airline.length?airline.map(a=>join(a.reference,utc(a.created_at))).join(' | '):'No separate airline submission recorded');
 pair('Ticket reissuance',r.reissue?join('Confirmed',r.reissue.reference,r.reissue.pnr&&'PNR '+r.reissue.pnr,utc(r.reissue.at)):activityRows.some(a=>a.kind==='reissue_failed')?'Reissue failure recorded — no confirmed ticket':'No confirmed reissue recorded');
 heading('Supporting evidence & audit trail',95);
 pair('Internal authorization',r.id);
 pair('Created',join(utc(r.created_at),r.actor));
 pair('Original email subject',q.subject);
 pair('Initial submission',submittedAt?join(utc(submittedAt),'Provider submission recorded; delivery not independently verified'):'Submission not confirmed');
 if(initial?.actor&&initial.actor!==r.actor)pair('Submitted by',initial.actor);
 pair('Email message ref.',initialReference);
 if(initial?.reference?.includes(' · SHA-256 '))pair('Email SHA-256',initial.reference.split(' · SHA-256 ')[1]);
 if(dispatch&&!dispatch.provider_id)pair('Dispatch attempts',String(dispatch.attempts??0));
 if(c?.snapshotHash)pair('Quote SHA-256',c.snapshotHash);
 if(c?.reviewDigest)pair('Review SHA-256',c.reviewDigest);
 if(c?.itineraryHash)pair('Itinerary SHA-256',c.itineraryHash);
 if(c?.consentEvent)pair('Consent event',c.consentEvent);
 if(c?.methodRef)pair('Method reference',c.methodRef);
 // Earlier raw client metadata remains preserved in the immutable consent record.
 if(q.order&&q.total>0)pair('Provider order ref.',q.order);
 if(r.recipient)pair('Latest approval email',r.recipient);
 if(r.reissue)pair('Confirmed reissue',join(r.reissue.reference,r.reissue.pnr&&'PNR '+r.reissue.pnr,utc(r.reissue.at)));
 else paragraph('No confirmed reissue recorded.',9,false,muted);
 for(const event of r.events||[])paragraph(join(utc(event.at),event.state,event.actor,event.reference,event.type,event.response,event.eventId),8.5);
 for(const m of mail)paragraph(join(utc(m.created_at),m.kind,m.recipient,m.outcome,m.provider_id,m.actor),8.5);
 for(const a of activityRows)if(a!==initial||!submittedAt||initialReference!==a.reference?.split(' · SHA-256 ')[0]||Date.parse(a.created_at)!==Date.parse(submittedAt))paragraph(join(utc(a.created_at),labels[a.kind]||a.kind,a.reference,a.actor),8.5);
 if(!initial&&!dispatch?.provider_id&&!mail.length)paragraph('No confirmed email submission recorded.',9,false,muted);
 return finish();
}
