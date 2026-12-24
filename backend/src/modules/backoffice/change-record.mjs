import {money,paymentStatus,status,changeConditionSections} from './change-authorization.mjs';
import {field,requireThat as check} from './flight-quote.mjs';

export const labels={sent:'Initial email submitted',remittance:'Airline remittance',reissue_failed:'Reissue failed',cancellation:'Cancellation requested',dispute:'Payment disputed',unauthorized:'Unauthorized payment reported',communication:'Customer communication',resolution:'Resolution'};
export function activity(r,kind,reference){
 check(Object.hasOwn(labels,kind)&&kind!=='sent','Unknown event');
 if(kind==='remittance')check(r.quote.total>0&&r.settlement?.cents===r.quote.total,'Verify payment collection first.');
 if(kind==='reissue_failed')check(r.consent?.action==='approve'&&!r.reissue,'Check current reissue status.');
 const value=field(reference,180);
 check(!/^\d{3,4}$/.test(value)&&!/https?:|\b(cvv|cvc|pan|card number|security code)\b/i.test(value),'Use a reference only. Do not include credentials or links.');
 return {change_id:r.id,kind,reference:value};
}
export function sections(r,activityRows=[],mail=[]){
 const q=r.quote,c=r.consent,p=r.settlement;
 const {disclosures,terms}=changeConditionSections(c?.conditions||q.policyText||[q.terms]);
 const block=(heading,...lines)=>({heading,lines:lines.filter(Boolean)});
 return [
 block('Flight change record',q.code+' · '+r.id,'Created '+r.created_at+' by '+r.actor,status(r)+' · '+paymentStatus(r),q.pnr&&'Proposed PNR '+q.pnr),
 block('Passengers',...q.passengers.map(v=>v.name+(v.role?' · '+v.role:''))),
 block('Original itinerary',...(q.original||q.changes.map(v=>v.previous))),
 block('Proposed itinerary',...(q.revised||q.changes.map(v=>v.proposed))),
 block('Flight change payment summary','Additional fare and taxes · '+money(q.cents[0]+q.cents[3]),'Airline change penalty · '+money(q.cents[1]),q.cents[2]?'FareTransit service fee · '+money(q.cents[2]):'','Total payable (original quote) · '+money(q.total)),
 block('Payment authorization / customer decision',q.merchant,q.methodLabel||q.method,q.card?.match(/^.*?ending \d{4}/)?.[0],c?.action||'No decision recorded',c?.signature,c?.recipient,c?.at,c?.timezone,c?.currency&&'Authorized · '+money(c.amountCents),c?.methodRef&&'Method reference · '+c.methodRef,c?.last4&&'Ending '+c.last4,c?.ip,c?.browser,...(c?.statements||[])),
 block('Important payment & refund disclosure',...disclosures),
 block('Change and cancellation terms · '+(c?.conditions?'Accepted terms':'Quoted conditions only'),c?.termsVersion||q.termsVersion,...terms),
 block('Important travel information',q.note),
 block('Evidence references',c?.reviewDigest&&'Review SHA-256 · '+c.reviewDigest,c?.snapshotHash&&'Quote SHA-256 · '+c.snapshotHash),
 block('Payment and ticketing',q.order,p?'Payment · '+money(p.cents)+' · '+p.reference+' · '+p.source+' · '+p.at:'No verified payment recorded',p?.last4&&'Ending '+p.last4,r.reissue?'Reissue · '+r.reissue.reference+' · PNR '+r.reissue.pnr+' · '+r.reissue.at:'No confirmed reissue recorded',...r.events.map(e=>[e.at,e.state,e.actor,e.reference,e.type,e.response,e.eventId].filter(Boolean).join(' · '))),
 block('Communications and supporting references',q.subject,r.recipient&&'Latest approval recipient · '+r.recipient,...mail.map(m=>[m.created_at,m.kind,m.recipient,m.outcome,m.provider_id,m.actor].filter(Boolean).join(' · ')),...activityRows.map(a=>[a.created_at,labels[a.kind],a.reference,a.actor].join(' · '))),
 block('FareTransit LLC · Customer support','+1 (800) 952-3332 · support@faretransit.com · www.faretransit.com')
 ].filter(b=>b.lines.length);
}
export async function evidencePDF(blocks){
 const [{default:PDFDocument},{default:fonts}]=await Promise.all([import('pdfkit'),import('../authorizations/evidence-fonts.generated.mjs')]);
 const doc=new PDFDocument({size:'LETTER',margin:44,bufferPages:true});
 const data=[];
 const result=new Promise((resolve,reject)=>{
  doc.on('data',b=>data.push(b));doc.on('end',()=>resolve(Buffer.concat(data)));doc.on('error',reject);
 });
 doc.registerFont('body',fonts[0]).registerFont('bold',fonts[1]);
 doc.font('bold').fillColor('#89143a').fontSize(20).text('FareTransit LLC   /   Flight change');
 for(const {heading,lines} of blocks){
  if(doc.y>670)doc.addPage();
  doc.moveDown(.6).font('bold').fontSize(12).fillColor('#89143a').text(heading);
  doc.font('body').fillColor('#162e47').fontSize(10);
  for(const line of lines)doc.moveDown(.3).text(String(line),{lineGap:2});
 }
 const {count}=doc.bufferedPageRange();
 for(let i=0;i<count;i++){
  doc.switchToPage(i);doc.page.margins.bottom=0;
  doc.font('body').fontSize(8).text('FareTransit LLC   /   Confidential    ·    '+(i+1)+' of '+count,44,760,{lineBreak:false});
 }
 doc.end();
 return result;
}
