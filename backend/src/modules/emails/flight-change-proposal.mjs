import {fareRole} from '../../shared/utils/passengerManifest.mjs';
import {money,available,declarations,changeConditionSections,hasMandatoryPaymentConsent} from '../backoffice/change-authorization.mjs';
import {emailAirlineLogoUrl} from '../../shared/utils/email-airline-logo.mjs';
import {scheduledInstant,durationLabel} from '../../shared/utils/flight-schedule-details.mjs';

const ink='#172b46', wine='#8b1236', muted='#52657b', line='#dce4ec';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const table=(rows,style='')=>'<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;border-spacing:0;font-family:Arial,sans-serif;'+style+'">'+rows+'</table>';
const row=(html,style='')=>'<tr><td style="'+style+'">'+html+'</td></tr>';
const hint=t=>'<span style="font-size:12px;color:'+muted+'">'+t+'</span>';
const count=n=>n+' flight segment'+(n===1?'':'s');
const origin=s=>s.from||s.origin_airport;
const dest=s=>s.to||s.destination_airport;
// Older snapshots only retained the two itinerary descriptions. Never substitute
// today's flights for what the passenger was originally quoted.
function archivedLeg(value){
 const raw=String(value??'').trim();
 const group=raw.match(/^(Outbound|Inbound|Return|Journey \d+)\b/i)?.[1]||'Flight';
 const old=raw.match(/([A-Z0-9]{2})\s+(?:\1\s*)?(\d{1,4}[A-Z]?)\s+([A-Z]{3})\s*→\s*([A-Z]{3})\s+(\d{4}-\d\d-\d\d)\s+(\d{1,2}:\d\d(?::\d\d)?)\s+to\s+(\d{4}-\d\d-\d\d)\s+(\d{1,2}:\d\d(?::\d\d)?)\s*(.*)$/);
 const next=raw.match(/([A-Z0-9]{2})\s+(\d{1,4}[A-Z]?)\s*·\s*([A-Z]{3}) (\d{4}-\d\d-\d\d) (\d\d:\d\d) → ([A-Z]{3}) (\d{4}-\d\d-\d\d) (\d\d:\d\d)(.*)$/);
 if(!old&&!next)return {group,raw};
 const [,carrier_code,flight_number,from,to,departure_date,departure_time,arrival_date,arrival_time]=old||[null,next[1],next[2],next[3],next[6],next[4],next[5],next[7],next[8]];
 const extra=next?.[9].split('·').map(v=>v.trim()).filter(Boolean)||[];
 return {group,carrier_code,flight_number,from,to,departure_date,departure_time,arrival_date,arrival_time,
  cabin:old?.[9]||extra[1],baggage_allowance:extra.find(v=>v.startsWith('Baggage '))?.slice(8),
  start:scheduledInstant(departure_date,departure_time,from),end:scheduledInstant(arrival_date,arrival_time,to)};
}
function restore(q){
 const groups=new Map();
 for(const key of ['current','proposed']){
  const lines=key==='current'?q.original:q.revised;
  for(const v of lines?.length?lines:(q.changes||[]).map(c=>key==='current'?c.previous:c.proposed)){
   const leg=archivedLeg(v);
   if(!groups.has(leg.group))groups.set(leg.group,{group:leg.group,current:[],proposed:[]});
   groups.get(leg.group)[key].push(leg);
  }
 }
 return [...groups.values()];
}
const elapsed=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>a?durationLabel(Math.round((b-a)/60000)):'';
const clock=t=>esc(String(t||'—').replace(/^(\d\d?:\d\d):\d\d$/,'$1'));
const frame='border:1px solid #d6dce2;border-radius:12px;background:#fff';
const card=(content,style=frame,after=18)=>row(table(row(content,'padding:16px'),style),'padding:0 0 '+after+'px');
function flight(s){
 const code=String(s.carrier_code||'').trim().toUpperCase(),number=String(s.flight_number||'').trim();
 return esc(number.startsWith(code)?number:[code.length<=3?code:'',number].filter(Boolean).join(' '));
}
function localStamp(date,time){
 const d=new Date(date+'T00:00:00Z');
 const day=Number.isFinite(+d)?d.toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}):esc(date);
 const m=clock(time).match(/^(\d{1,2}):(\d{2})$/);
 return day+' '+(m?((+m[1]%12||12)+':'+m[2]+(+m[1]<12?' AM':' PM')):clock(time));
}
function point(code,time,label,color){
 return '<td align="center" width="22%"><b style="font-size:14px">'+clock(time)+'</b><br><strong style="font-size:23px;color:#121c2c">'+esc(code)+'</strong><br><b style="font-size:9px;text-transform:uppercase;color:'+color+'">'+label+'</b></td>';
}
const arrow=s=>'<td align="center" style="font-size:10px;color:#425469"><b>✈ '+flight(s)+'</b><div style="border-top:1px dashed #8494a5;height:6px"></div></td>';
function connection(a,b){
 const gap=elapsed(a.end,b.start);
 return '<td align="center" width="22%" style="font-size:11px">'+clock(a.arrival_time)+'<br><b style="font-size:15px">'+esc(dest(a))+'</b><br><b style="color:#006691;font-size:10px">LAYOVER'+(gap?' '+gap:'')+'</b></td>';
}
function diagram(legs){
 const first=legs[0],last=legs.at(-1);
 const left=s=>point(origin(s),s.departure_time,'Departure',wine);
 const right=s=>point(dest(s),s.arrival_time,'Arrival','#167945');
 if(legs.length===1||legs.length===2&&dest(first)===origin(last)){
  return table('<tr>'+left(first)+arrow(first)+(legs.length===2?connection(first,last)+arrow(last):'')+right(last)+'</tr>','table-layout:fixed');
 }
 return legs.map((s,i)=>table('<tr>'+left(s)+arrow(s)+right(s)+'</tr>')+
 (i<legs.length-1?'<div style="text-align:center;padding:7px;color:#006691;font-size:12px">'+(dest(s)===origin(legs[i+1])?'Layover in '+esc(dest(s)):'Airport transfer')+' '+elapsed(s.end,legs[i+1].start)+'</div>':'')).join('');
}
function journey(group,legs,lookup,subtitle){
 if(!legs.length)return '';
 const dir=/^(inbound|return)$/i.test(group)?'RETURN':group.toUpperCase();
 const title=dir+(dir.startsWith('JOURNEY')?'':' JOURNEY')+(legs.length>1?' (CONNECTING FLIGHTS)':'');
 const first=legs[0],last=legs.at(-1);
 const duration=elapsed(first.start,last.end);
 const day=new Date(first.departure_date+'T00:00:00Z');
 const date=Number.isFinite(+day)?day.toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',year:'numeric'}):'';
 const stops=legs.length-1+legs.reduce((n,s)=>n+(parseInt(s.stop_count??s.stops,10)||0),0);
 const logo=emailAirlineLogoUrl(first.carrier_code);
 const airline=s=>s.carrier_code&&(lookup(s.carrier_code)||s.airline_name||s.carrier_code);
 const carriers=[...new Set(legs.map(airline).filter(Boolean))].map(esc).join(' / ');
 const head=table('<tr>'+(logo?'<td width="60"><img src="'+logo+'" alt="'+esc(first.carrier_code)+'" width="46" style="display:block;border:0"></td>':'')+
 '<td><b style="font-size:14px;color:#233f5e;letter-spacing:.45px">'+esc(title)+'</b> '+(date?'<span style="display:inline-block;color:'+wine+';font-size:14px;font-weight:bold">'+date+'</span>':'')+'<br>'+hint(carriers)+
 '<br>'+hint([duration&&'Total travel time '+duration,legs.some(s=>s.raw)?'':stops?stops+' stop'+(stops===1?'':'s'):'Nonstop',subtitle].filter(Boolean).join(' · '))+'</td></tr>');
 const details=legs.map((s,i)=>{
  const details=s.raw?esc(s.raw):[esc(airline(s))+' · Flight '+flight(s),esc(origin(s))+' → '+esc(dest(s)),localStamp(s.departure_date,s.departure_time)+' → '+localStamp(s.arrival_date,s.arrival_time),esc(s.cabin),elapsed(s.start,s.end),s.baggage_allowance?'Baggage · '+esc(s.baggage_allowance):''].filter(Boolean).join(' · ');
  return row('<b>Segment '+(i+1)+'</b> · '+details,'font-size:12px;color:#425469;padding:6px 0;border-top:1px dashed #e2e6ea');
 }).join('');
 return card(head+(legs.some(s=>s.raw)?'':table(row(diagram(legs),'padding:16px 0')))+table(details),frame+(subtitle==='Updated'?';border-left:4px solid '+wine+';background-color:#fff9fb':''));
}
const fareItems=(q,copy)=>[['Additional fare and taxes',q.cents[0]+q.cents[3]],['Airline change penalty',q.cents[1]],...(q.cents[2]?[['FareTransit service fee',q.cents[2]]]:[]),[({'Payment Successful':'Amount paid',Authorized:'Amount authorized','Payment Processing':'Amount processing','Payment Failed':'Failed payment amount'})[q.paymentStatus]||(copy?'Quoted total':'Total payable'),q.total]];
const paymentContext=q=>[q.methodLabel,q.paymentStatus||(q.total?'Quoted':'No balance'),q.merchant].filter(Boolean);
const authorizationTitle=q=>!q.total?'Confirm your itinerary':q.method==='saved'?'Payment method & authorization':'Complete your payment authorization';
const authorizationAction=q=>hasMandatoryPaymentConsent(q)?'REVIEW FLIGHT CHANGE & AUTHORIZE PAYMENT':!q.total?'Review & Authorize Changes':(q.method==='saved'?'Authorize payment of ':'Pay and authorize ')+money(q.total);
const authorizationInstructions=q=>hasMandatoryPaymentConsent(q)?'Review the exact payment amount and all required declarations, then sign on the secure authorization page.':q.total?'Review the terms and sign on the secure page. You can then continue to the payment provider.':'Review the changes and sign on the secure page.';
const contactPayment='Contact FareTransit for a secure payment option. Never email your card details.';
const recordOnly='For your records only. This copy does not request approval or payment.';
const inactiveNotice=(q,copy)=>!available(q)&&q.total?contactPayment:copy?recordOnly:contactPayment;
function fare(q,copy){
 const items=fareItems(q,copy);
 return card('<b style="font-size:13px;color:'+wine+';letter-spacing:.6px">'+'FLIGHT CHANGE PAYMENT SUMMARY'+'</b>'+
 table(items.map(([label,n],i)=>{
 const style='padding:9px 0;font-size:14px;border-top:'+(i===items.length-1?'2px solid '+wine+';color:'+wine+';font-weight:bold':'1px solid '+line);
 return '<tr><td style="'+style+'">'+label+'</td><td align="right" style="'+style+';white-space:nowrap"><b>'+money(n)+'</b></td></tr>';
 }).join('')),frame+';background:#f8fafc',10);
}
export function renderChangeProposal(q,journeys,link,lookup=()=>null,env={},copy=null){
 const groups=journeys?.length?journeys:restore(q);
 const names=q.passengers;
 const heading=t=>'<b style="font-size:15px;color:'+wine+'">'+esc(t)+'</b>';
 const gradient='background-color:'+wine+';background-image:linear-gradient(120deg,#98163e,#700d2c);color:#fff;text-align:center;';
 const header=row('<table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:auto"><tr><td valign="middle" style="padding-right:9px"><img src="https://www.faretransit.com/favicon.png" width="32" height="32" alt="" style="display:block;border-radius:8px"></td><td valign="middle" style="font:bold 27px/34px Arial,sans-serif;color:#fff">FareTransit</td></tr></table><div style="font-size:11px;font-weight:bold;letter-spacing:1.6px;padding-top:6px;color:#ffe6ee">FLIGHT CHANGE SUMMARY</div>',gradient+'padding:22px 8px;border-radius:14px 14px 0 0');
 const active=!copy&&available(q)&&(link||q.previewOnly);
 const intro=row('Dear <b>'+(esc(q.passengers.find(p=>p.primary)?.name||q.passengers[0]?.name).split(' ')[0]||'traveler')+'</b>,<p style="margin:10px 0 16px">'+esc(copy?'Here is a copy of your flight change request. Compare your original and proposed flights below.':q.summary[0])+'</p>'+
 table('<tr><td style="padding:12px">Booking <b>'+esc(q.code)+'</b>'+(q.pnr?'<br>'+hint('Proposed PNR '+esc(q.pnr)):'')+'</td><td align="right" style="padding:12px;color:'+wine+';font-size:13px"><b>'+esc(q.requestStatus||'Awaiting Customer Authorization')+'</b></td></tr>','background:#faf2f5;border-radius:10px'),'padding-bottom:16px');
 const buckets=[['adult','Adults'],['child','Children'],['infant','Infants'],['unknown','Category not recorded']].map(([role,label])=>{
  const people=q.passengers.filter(p=>fareRole(p)===role);
  if(!people.length)return '';
  return row('<b>'+label+' ('+people.length+')</b>','padding:10px 0 3px;font-size:14px;color:#233f5e')+
   people.map(p=>row(esc(p.name),'padding:4px 0;font-size:14px;border-bottom:1px solid #eef1f4')).join('');
 }).join('');
 const passengers=card(heading('Passenger details')+' &nbsp; '+hint(names.length+' traveler'+(names.length===1?'':'s'))+table(buckets));
 const itinerary=['current','proposed'].map(key=>{
  const list=groups.filter(g=>g[key]?.length);
  if(!list.length)return '';
  return row(heading(key==='current'?'Original itinerary':'Proposed itinerary')+' &nbsp; '+hint(count(list.reduce((a,g)=>a+g[key].length,0))),'padding:10px 12px;background-color:'+(key==='current'?'#eff4f8':'#faedf2')+';border-radius:8px')+row('','height:8px')+
   list.map(g=>journey(g.group,g[key],lookup,key==='proposed'?(JSON.stringify(g.current)===JSON.stringify(g.proposed)?'Unchanged':'Updated'):'')).join('');
 }).join('');
 const saved=q.method==='saved',mandatory=hasMandatoryPaymentConsent(q);
 const {disclosures,terms}=changeConditionSections(q.policyText||[q.terms]);
 const prominent=!mandatory&&disclosures.length?card(heading('Important payment & refund disclosure')+disclosures.map(v=>'<p style="font-size:14px;margin:8px 0">'+esc(v.replace(/^.*? — /,''))+'</p>').join(''),frame+';background:#fff6f8;border-left:4px solid '+wine):'';
 const context=hint(paymentContext(q).map(esc).join(' · '));
 // The new disclosures are saved with the quote and displayed before the link.
 // A read-only copy labels the original language rather than soliciting payment.
 const amountText=money(q.total).replace(/\u00a0/g,' ');
 const highlighted=d=>d.title==='Payment Amount'&&d.text.includes(amountText)?esc(d.text).replace(esc(amountText),'<strong style="color:'+wine+';font-size:17px">'+esc(amountText)+'</strong>'):esc(d.text);
 const paymentInfo=mandatory?card(heading('IMPORTANT PAYMENT & AUTHORIZATION INFORMATION')+
 (active?'':'<p style="font-size:12px;color:'+muted+'">Original quoted disclosures · no payment requested by this copy.</p>')+
 (q.paymentAgreement?.paymentDisclosures||[]).map((d,i)=>'<div style="margin-top:12px"><b style="color:'+ink+';font-size:13px">'+esc(String.fromCharCode(65+i)+'. '+d.title)+'</b><p style="font-size:14px;margin:4px 0 0">'+highlighted(d)+'</p></div>').join(''),frame+';background:#fff6f8;border-left:4px solid '+wine):'';
 const termsLink='<a href="https://www.faretransit.com/refund-policy#flight-changes" style="color:'+wine+';font-weight:bold">View current flight change terms and conditions</a>';

 const button=active?card(heading(authorizationTitle(q))+
 '<p style="font-size:14px">'+(saved?esc(q.card)+'<br>'+esc(q.holder)+(q.billing?' · '+esc(q.billing):'')+'<br><br>'+esc(mandatory?authorizationInstructions(q):declarations(q)[1]):esc(authorizationInstructions(q)))+'</p>'+
 table(row('<a '+(link?'href="'+esc(link)+'"':'aria-disabled="true"')+' style="display:block;background:'+wine+';color:white;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px;padding:14px 8px">'+esc(authorizationAction(q))+'</a>','text-align:center;border-radius:8px;background-color:'+wine))+(mandatory?'<p style="font-size:13px;color:'+muted+';margin:12px 0 0">'+esc(q.paymentAgreement.authorizationNotice)+'</p>':'')+'<div style="padding-top:8px">'+context+'</div>'):
 card(heading('Payment authorization')+'<p style="font-size:14px">'+esc(inactiveNotice(q,copy))+'</p>'+context);
 const agreement=!mandatory&&q.total&&q.paymentAgreement?.declarations?.[0]?row(heading('Customer payment authorization & consent')+'<p style="margin:6px 0;font-size:12px">'+esc(copy?'Agreement wording in the saved quote or consent record; see the authorization evidence for actual acceptance.':'Review and accept this declaration on the secure authorization page.')+'</p>'+q.paymentAgreement.declarations[0].split('\n\n').map(v=>'<p style="margin:6px 0">'+esc(v)+'</p>').join(''),'padding:0 0 14px;font-size:13px'):'';
 const notes=(mandatory&&active?row(heading('Change and cancellation terms · '+q.termsVersion)+'<p style="margin:6px 0">The complete terms applicable to this quote are displayed on the secure authorization page. '+termsLink+'.</p>','padding:0 0 14px;font-size:13px'):'')+[ ['Change and cancellation terms'+(q.termsVersion?' · '+q.termsVersion:''),mandatory&&active?[]:mandatory?[...disclosures,...terms]:terms],['Important travel information',[q.note,q.summary?.at(-2)].filter(v=>v&&v!==recordOnly)] ].map(([t,values])=>values.some(Boolean)?row(heading(t)+values.map(v=>'<p style="margin:6px 0">'+esc(v)+'</p>').join(''),'padding:0 0 14px;font-size:13px'):'').join('');
 const contact=(url,title)=>'<a style="color:#fff;display:inline-block;padding:3px 5px" href="'+url+'">'+title+'</a>';
 const footer=row('<b style="font-size:17px">FareTransit LLC</b><br>Your trusted partner for a smoother travel experience.<p style="margin:12px 0"><b>Customer Support</b><br>'+
 contact('tel:+18009523332','☎ +1 (800) 952-3332')+contact('mailto:support@faretransit.com','✉ support@faretransit.com')+contact('https://www.faretransit.com/','↗ faretransit.com')+'<br>'+contact('https://www.faretransit.com/refund-policy#flight-changes','Current flight change terms')+'</p>'+
 '<div style="border-top:1px solid #bf6884;padding-top:14px;font-size:12px;color:#ffeaf1">This document summarizes the flight change details and applicable payment authorization information associated with your booking. Please retain a copy for your records.<br><br>Airline schedules and fare conditions are subject to applicable airline rules. This email is confidential and intended only for the recipient.<br>© '+new Date().getUTCFullYear()+' FareTransit LLC</div>',gradient+'padding:22px 5%;border-radius:0 0 14px 14px;font-size:13px');
 const body=header+row(table(intro+passengers+row(hint('All flight times are local to each airport.'),'padding-bottom:10px')+itinerary+fare(q,copy)+paymentInfo+button+prominent+agreement+notes),'padding:22px 4% 0')+footer;
 const inner=table(body,'max-width:660px;background:white;border:1px solid '+line+';border-radius:14px;text-align:left;table-layout:fixed;overflow-wrap:anywhere');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flight change | FareTransit</title><style>@media(max-width:480px){td[width="22%"]{overflow-wrap:normal}td[width="22%"] b{letter-spacing:-.3px}td[width="22%"] strong{font-size:18px!important}td[width="22%"] b{font-size:8px!important}}</style></head><body style="margin:0;background:#f8f5f6;font:15px/1.45 Arial,sans-serif;color:'+ink+'">'+table('<tr><td align="center" style="padding:15px 5px"><!--[if mso]><table width="660" role="presentation"><tr><td><![endif]-->'+inner+'<!--[if mso]></td></tr></table><![endif]--></td></tr>')+'</body></html>';
}

// Plain-text alternative follows the same sequence as the shared HTML renderer.
export function renderChangeProposalText(q,link,copy=null){
 const active=!copy&&available(q)&&(link||q.previewOnly),mandatory=hasMandatoryPaymentConsent(q);
 const {disclosures,terms}=changeConditionSections(q.policyText||[q.terms]);
 const first=q.passengers.find(p=>p.primary)||q.passengers[0];
 return ['FareTransit · FLIGHT CHANGE SUMMARY','Dear '+(first?.name?.split(' ')[0]||'traveler')+',',copy?'Here is a copy of your flight change request.':q.summary?.[0],
 'Booking '+q.code,...q.passengers.map(p=>p.name),q.pnr&&'Proposed PNR '+q.pnr,q.requestStatus,
 'Original itinerary',...(q.original||q.changes.map(c=>c.previous)),
 'Proposed itinerary',...(q.revised||q.changes.map(c=>c.proposed)),
 'FLIGHT CHANGE PAYMENT SUMMARY',...fareItems(q,copy).map(([label,n])=>label+' · '+money(n)),
 ...(mandatory?['IMPORTANT PAYMENT & AUTHORIZATION INFORMATION',!active?'Original quoted disclosures · no payment requested by this copy.':'',...(q.paymentAgreement?.paymentDisclosures||[]).map((d,i)=>String.fromCharCode(65+i)+'. '+d.title+' — '+d.text)]:[]),
 active?authorizationTitle(q):'Payment authorization',
 ...(active?[q.method==='saved'?[q.card,q.holder,q.billing].filter(Boolean).join(' · '):'',q.method==='saved'&&!mandatory?declarations(q)[1]:authorizationInstructions(q),authorizationAction(q)+(link?': '+link:''),mandatory?q.paymentAgreement.authorizationNotice:'']:[inactiveNotice(q,copy)]),
 paymentContext(q).join(' · '),...(!mandatory||!active?disclosures:[]),
 ...(!mandatory&&q.total&&q.paymentAgreement?.declarations?.[0]?['Customer payment authorization & consent',copy?'Agreement wording in the saved quote or consent record; see the authorization evidence for actual acceptance.':'Review and accept this declaration on the secure authorization page.',q.paymentAgreement.declarations[0]]:[]),
 'Change and cancellation terms'+(q.termsVersion?' · '+q.termsVersion:''),...(mandatory&&active?['The complete terms applicable to this quote are displayed on the secure authorization page. Current flight change terms: https://www.faretransit.com/refund-policy#flight-changes']:terms),
 'Important travel information',q.note,q.summary?.at(-2)===recordOnly?'':q.summary?.at(-2),
 'FareTransit LLC · Customer Support · +1 (800) 952-3332 · support@faretransit.com · https://www.faretransit.com/'].filter(Boolean).join('\n\n');
}
