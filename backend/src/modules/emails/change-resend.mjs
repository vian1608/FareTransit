import {requireThat as check} from '../backoffice/flight-quote.mjs';
import {renderChangeProposal} from './flight-change-proposal.mjs';

export function delivery(r,email,alternate,confirmed,now=Date.now()){
 const active=r.state==='pending'&&Date.parse(r.expires_at)>now&&(!r.quote.deadline||r.quote.deadline>now);
 check(!alternate||confirmed===true,'Verify that the recipient is authorized to receive this itinerary.');
 const to=String(alternate||email||'').trim();
 check(to.length<=254&&/^[a-z0-9_+'%-]+(?:\.[a-z0-9_+'%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to),'Enter one valid email address.');
 const approval=active&&!(alternate&&r.quote.method==='saved');
 return {to,approval};
}
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function resendBody(r,link,lookup,env){
 const q=r.quote;
 const state={review:'Needs review',paid:'Payment completed',recorded:'Changes completed',approved:'Authorized',pending:'Pending approval',void:'Closed',declined:'Declined'}[r.state];
 const label=link?'Flight Change Proposal':'Flight Change • '+(r.state==='pending'&&Date.parse(r.expires_at)<=Date.now()?'Expired':state);
 const notice=link?'Please review by '+new Date(r.expires_at).toUTCString()+'. This link replaces the previous link.':'For your records only. This copy does not request approval or payment.';
 const summary=[label,notice,'Booking '+q.code,...q.passengers.map(p=>p.name),q.pnr?'Proposed PNR '+q.pnr:'',
 'Current itinerary at time of request',...(q.original||q.changes.map(c=>c.previous)),
 'Proposed itinerary',...(q.revised||q.changes.map(c=>c.proposed)),
 ...q.cents.map((n,i)=>['Fare and taxes','Airline penalty','Agency fee','Additional taxes'][i]+' · USD '+(n/100).toFixed(2)),
 'Quoted total · USD '+(q.total/100).toFixed(2),q.methodLabel,q.merchant,q.terms,q.note].filter(Boolean);
 const text=summary.join('\n\n')+(link?'\n\nReview & Authorize Changes: '+link:'')+'\n\nFareTransit · support@faretransit.com';
 const subject=link?q.subject||'Review your flight change':label+' · '+q.code;
 if(q.mailJourneys?.length){
  const lines=[...q.summary];lines[lines.length-2]=notice;
  return {subject,text,html:renderChangeProposal({...q,summary:lines},q.mailJourneys,link,lookup,env,link?null:label)};
 }
 const html='<div style="max-width:640px;margin:auto;font:15px/1.5 Arial;color:#172b46"><h2 style="color:#8b1236"><img src="https://www.faretransit.com/favicon.png" width="32" alt=""> FareTransit</h2>'+
 summary.map((v,i)=>'<div style="padding:12px;border-bottom:1px solid #dce4ec;'+(i<2||v.startsWith('Quoted total')?'background:#eef4fa;font-weight:bold':'')+'">'+escape(v)+'</div>').join('')+
 (link?'<a style="display:block;background:#8b1236;padding:15px;color:white;text-align:center" href="'+link+'">Review &amp; Authorize Changes</a>':'')+'<p>FareTransit · support@faretransit.com</p></div>';
 return {subject,text,html};
}
