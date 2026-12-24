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
const card=(content,style=frame)=>row(table(row(content,'padding:16px'),style),'padding:0 0 18px');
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
 const stops=legs.length-1+legs.reduce((n,s)=>n+(parseInt(s.stop_count??s.stops,10)||0),0);
 const logo=emailAirlineLogoUrl(first.carrier_code);
 const airline=s=>s.carrier_code&&(lookup(s.carrier_code)||s.airline_name||s.carrier_code);
 const carriers=[...new Set(legs.map(airline).filter(Boolean))].map(esc).join(' / ');
 const head=table('<tr>'+(logo?'<td width="60"><img src="'+logo+'" alt="'+esc(first.carrier_code)+'" width="46" style="display:block;border:0"></td>':'')+
 '<td><b style="font-size:14px;color:#233f5e;letter-spacing:.45px">'+esc(title)+'</b><br>'+hint(carriers)+
 '<br>'+hint([duration&&'Total travel time '+duration,legs.some(s=>s.raw)?'':stops?stops+' stop'+(stops===1?'':'s'):'Nonstop',subtitle].filter(Boolean).join(' · '))+'</td></tr>');
 const details=legs.map((s,i)=>{
  const details=s.raw?esc(s.raw):[esc(airline(s))+' · Flight '+flight(s),esc(origin(s))+' → '+esc(dest(s)),localStamp(s.departure_date,s.departure_time)+' → '+localStamp(s.arrival_date,s.arrival_time),esc(s.cabin),elapsed(s.start,s.end),s.baggage_allowance?'Baggage · '+esc(s.baggage_allowance):''].filter(Boolean).join(' · ');
  return row('<b>Segment '+(i+1)+'</b> · '+details,'font-size:12px;color:#425469;padding:6px 0;border-top:1px dashed #e2e6ea');
 }).join('');
 return card(head+(legs.some(s=>s.raw)?'':table(row(diagram(legs),'padding:16px 0')))+table(details));
}
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'}).format(n/100);
function fare(q,copy){
 const items=[['Additional fare and taxes',q.cents[0]+q.cents[3]],['Airline change penalty',q.cents[1]],['Agency service fee',q.cents[2]],[copy?'Quoted total':'Total payable',q.total]];
 return card('<b style="font-size:13px;color:'+wine+';letter-spacing:.6px">'+(copy?'FLIGHT CHANGE BREAKDOWN':'PAYMENT AUTHORIZATION BREAKDOWN')+'</b>'+
 table(items.map(([label,n],i)=>{
 const style='padding:9px 0;font-size:14px;border-top:'+(i===3?'2px solid '+wine+';color:'+wine+';font-weight:bold':'1px solid '+line);
 return '<tr><td style="'+style+'">'+label+'</td><td align="right" style="'+style+';white-space:nowrap"><b>'+money(n)+'</b></td></tr>';
 }).join(''))+hint([q.methodLabel,copy?'':q.total?'Payment pending':'No balance',q.merchant].filter(Boolean).map(esc).join(' · ')),frame+';background:#f8fafc');
}
export function renderChangeProposal(q,journeys,link,lookup=()=>null,env={},copy=null){
 const groups=journeys?.length?journeys:restore(q);
 const names=q.passengers.map(p=>esc(p.name));
 const heading=t=>'<b style="font-size:15px;color:'+wine+'">'+esc(t)+'</b>';
 const header='<tr><td bgcolor="'+wine+'" align="center" style="padding:25px 12px;color:white;border-radius:14px 14px 0 0"><strong style="font-size:26px">✈ FareTransit</strong><br><b style="font-size:11px;letter-spacing:1.5px;color:#f9e3ea">'+(copy?'FLIGHT CHANGE SUMMARY':'FLIGHT CHANGE AUTHORIZATION REQUEST')+'</b></td></tr>';
 const intro=row('<h1 style="font-size:21px;color:'+wine+';margin:0 0 14px">'+esc(copy||'Action Required: Authorize Flight Change')+'</h1>Dear <b>'+(names[0]?.split(' ')[0]||'traveler')+'</b>,<p>'+esc(copy?'Here are the flight change details for your records.':q.summary[0])+'</p>Booking <b>'+esc(q.code)+'</b>'+(q.pnr?' · Proposed PNR <b>'+esc(q.pnr)+'</b>':'')+'<br>'+(copy?'Quoted amount':'Amount to authorize')+' · <b>'+money(q.total)+'</b>','padding-bottom:17px');
 const passengers=card(heading('Passenger details')+' &nbsp; '+hint(names.length+' traveler'+(names.length===1?'':'s'))+table(names.map(n=>row(n,'padding:5px 0;font-size:14px;border-bottom:1px solid #eef1f4')).join('')));
 const itinerary=['current','proposed'].map(key=>{
  const list=groups.filter(g=>g[key]?.length);
  if(!list.length)return '';
  return row(heading(key==='current'?'Current itinerary at time of request':'Proposed itinerary')+' &nbsp; '+hint(count(list.reduce((a,g)=>a+g[key].length,0))),'padding:0 0 10px')+
   list.map(g=>journey(g.group,g[key],lookup,key==='proposed'&&g.chosen===false?'Unchanged':'')).join('');
 }).join('');
 const button=copy||!link?'':row('<a href="'+esc(link)+'" style="display:inline-block;background:'+wine+';color:white;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px;padding:15px 24px">Review &amp; Authorize Changes →</a>','text-align:center;padding:5px 0 18px');
 const notes=row(hint(esc(q.summary.at(-2))),'padding-bottom:16px')+
 [ ['Change and cancellation terms',q.terms],['Important travel information',q.note] ].map(([t,v])=>v?row(heading(t)+'<br>'+esc(v),'padding:0 0 14px;font-size:13px'):'').join('');
 const footer=row('FareTransit Customer Care<br>'+esc(env.supportPhoneDisplay)+' · <a style="color:'+wine+'" href="mailto:support@faretransit.com">support@faretransit.com</a>','padding:18px 5px;text-align:center;border-top:1px solid '+line+';font-size:13px');
 const body=header+row(table(intro+passengers+row(hint('All flight times are local to each airport.'),'padding-bottom:10px')+itinerary+fare(q,copy)+button+notes+footer),'padding:24px 4% 0');
 const inner=table(body,'max-width:660px;background:white;border:1px solid '+line+';border-radius:14px;text-align:left;table-layout:fixed;overflow-wrap:anywhere');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flight change | FareTransit</title><style>@media(max-width:480px){td[width="22%"]{overflow-wrap:anywhere}td[width="22%"] strong{font-size:18px!important}td[width="22%"] b{font-size:9px!important}}</style></head><body style="margin:0;background:#f8f5f6;font:15px/1.45 Arial,sans-serif;color:'+ink+'">'+table('<tr><td align="center" style="padding:15px 5px"><!--[if mso]><table width="660" role="presentation"><tr><td><![endif]-->'+inner+'<!--[if mso]></td></tr></table><![endif]--></td></tr>')+'</body></html>';
}
