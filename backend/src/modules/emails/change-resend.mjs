import {available,paymentStatus,status} from '../backoffice/change-authorization.mjs';
import {requireThat as check} from '../backoffice/flight-quote.mjs';
import {renderChangeProposal} from './flight-change-proposal.mjs';

export function delivery(r,email,alternate,confirmed,now=Date.now()){
 const active=r.state==='pending'&&Date.parse(r.expires_at)>now&&(!r.quote.deadline||r.quote.deadline>now);
 check(!alternate||confirmed===true,'Verify that the recipient is authorized to receive this itinerary.');
 const to=String(alternate||email||'').trim();
 check(to.length<=254&&/^[a-z0-9_+'%-]+(?:\.[a-z0-9_+'%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to),'Enter one valid email address.');
 const approval=active&&available(r.quote)&&!(alternate&&r.quote.method==='saved');
 return {to,approval};
}
export function resendBody(r,link,lookup,env){
 const q={...r.quote,policyText:r.consent?.conditions||r.quote.policyText,paymentStatus:paymentStatus(r),requestStatus:status(r)};
 if(!available(q)||r.state!=='pending'||q.requestStatus==='Expired')link=null;
 const label=link?'Flight Change Proposal':'Flight Change • '+q.requestStatus;
 const notice=link?'Please review by '+new Date(r.expires_at).toUTCString()+'. This link replaces the previous link.':'For your records only. This copy does not request approval or payment.';
 const summary=[label,notice,'Booking '+q.code,...q.passengers.map(p=>p.name),q.pnr?'Proposed PNR '+q.pnr:'',
 'Current itinerary at time of request',...(q.original||q.changes.map(c=>c.previous)),
 'Proposed itinerary',...(q.revised||q.changes.map(c=>c.proposed)),
 ...q.cents.map((n,i)=>i===2&&!n?'':['Fare and taxes','Airline penalty','FareTransit service fee','Additional taxes'][i]+' · USD '+(n/100).toFixed(2)),
 q.paymentStatus+' · USD '+(q.total/100).toFixed(2),q.methodLabel,q.merchant,q.termsVersion,...(q.policyText||[q.terms]),q.note].filter(Boolean);
 const text=summary.join('\n\n')+(link?'\n\nReview & Authorize Changes: '+link:'')+'\n\nFareTransit · support@faretransit.com';
 const subject=link?q.subject||'Review your flight change':label+' · '+q.code;
 const lines=[q.summary?.[0]||'Please review your proposed flight changes.',notice,'FareTransit'];
 const html=renderChangeProposal({...q,summary:lines},q.mailJourneys,link,lookup,env,link?null:label);
 return {subject,text,html};
}
