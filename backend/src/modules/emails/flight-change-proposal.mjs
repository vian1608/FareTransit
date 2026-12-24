import {emailAirlineLogoUrl} from '../../shared/utils/email-airline-logo.mjs';
import {durationLabel} from '../../shared/utils/flight-schedule-details.mjs';

const ink='#172b46', wine='#8b1236', muted='#52657b', line='#dce4ec';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const table=(rows,style='')=>'<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;border-spacing:0;font-family:Arial,sans-serif;'+style+'">'+rows+'</table>';
const row=(html,style='')=>'<tr><td style="'+style+'">'+html+'</td></tr>';
const hint=t=>'<span style="font-size:12px;color:'+muted+'">'+t+'</span>';
const tag=t=>'<span style="display:inline-block;color:#405670;background:#edf3f8;padding:4px 9px;border-radius:16px;font-size:12px;font-weight:bold;margin:2px 3px 2px 0">'+esc(t)+'</span>';
const count=n=>n+' flight segment'+(n===1?'':'s');
const origin=s=>s.from||s.origin_airport;
const dest=s=>s.to||s.destination_airport;
const date=v=>{
 if(!v)return 'Date pending';
 const d=new Date(v+'T00:00:00Z');
 return Number.isFinite(+d)?d.toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}):esc(v);
};
function clock(v){
 const m=String(v||'').trim().match(/^(\d\d?):?(\d\d)(?::\d\d)?$/);
 return m?(Number(m[1])%12||12)+':'+m[2]+(+m[1]<12?' AM':' PM'):esc(v||'Pending');
}
function elapsed(a,b){
 return Number.isFinite(a)&&Number.isFinite(b)&&b>a?durationLabel(Math.round((b-a)/60000)):'';
}
function segment(s,lookup){
 const code=String(s.carrier_code||'').trim().toUpperCase();
 const logo=emailAirlineLogoUrl(code);
 const carrier=esc(lookup(code)||s.airline_name||code||'Airline pending');
 const number=String(s.flight_number||'').trim();
 const flight=number.toUpperCase().startsWith(code)?number:[code.length<=3?code:'',number].filter(Boolean).join(' ');
 const dep=clock(s.departure_time),arr=clock(s.arrival_time);
 const endpoint=(label,airport,t,d,align)=>`<td width="36%" align="${align}">${hint(label)}<br><strong style="font-size:25px;line-height:34px">${esc(airport)}</strong><br><b>${t}</b><br>${hint(date(d))}</td>`;
 const head=table(`<tr>${logo?`<td width="40"><img src="${logo}" alt="${esc(code)}" width="32" style="display:block;width:32px;border:0"></td>`:''}
 <td style="font-size:14px;overflow-wrap:anywhere"><b>${esc(origin(s))} <span style="color:${wine}">→</span> ${esc(dest(s))}</b><br>${hint(carrier+' · '+esc(flight))}</td>
 <td align="right" style="font-size:13px;padding-left:5px"><b>${dep} – ${arr}</b><br>${hint(date(s.departure_date))}</td></tr>`);
 const route=table(`<tr>${endpoint('Departure',origin(s),dep,s.departure_date,'left')}
 <td align="center" style="color:${wine};font-size:19px">${table('<tr><td style="border-bottom:1px solid #abb9ca"></td><td rowspan="2" align="center" width="26">✈</td><td style="border-bottom:1px solid #abb9ca"></td></tr><tr><td></td><td></td></tr>')}${hint(elapsed(s.start,s.end))}</td>
 ${endpoint('Arrival',dest(s),arr,s.arrival_date,'right')}</tr>`);
 const badges=[s.cabin||'Cabin pending',flight&&'Flight '+flight,s.baggage_allowance&&'Baggage · '+s.baggage_allowance].filter(Boolean).map(tag).join('');
 return table(row(head,'padding:12px;background:#f6f9fc;border-bottom:1px solid '+line)+row(route,'padding:14px 12px')+row(badges,'padding:9px 12px;border-top:1px dashed '+line),'border:1px solid '+line+';border-radius:12px;background:white');
}
function journey(j,key,lookup){
 const list=j[key],n=list.length,dir=j.group==='Inbound'?'RETURN':j.group.toUpperCase();
 const stops=n-1+list.reduce((a,s)=>a+(Number.parseInt(s.stop_count??s.stops,10)||0),0);
 const header=table(`<tr><td><b style="color:${wine};font-size:11px;letter-spacing:1px">${esc(dir)}</b><br><strong style="font-size:17px">${esc(origin(list[0]))} → ${esc(dest(list[n-1]))}</strong></td>
 <td align="right">${hint(count(n)+' · '+(stops?stops+' stop'+(stops>1?'s':''):'Nonstop'))}${key==='proposed'?'<br><b style="font-size:12px;color:'+wine+'">'+(j.chosen?'Proposed change':'Unchanged')+'</b>':''}</td></tr>`);
 return row(header,'padding:18px 0 9px')+list.map((s,i)=>{
  const prev=list[i-1];
  const gap=prev&&elapsed(prev.end,s.start);
  const at=!prev?'':dest(prev)===origin(s)?'Layover in '+esc(origin(s)):'Transfer from '+esc(dest(prev))+' to '+esc(origin(s));
  return (i?row(hint(at+(gap?' · '+gap:'')),'padding:10px;text-align:center'):'')+row(segment(s,lookup));
 }).join('');
}
function itinerary(journeys,key,lookup){
 const n=journeys.reduce((a,j)=>a+j[key].length,0);
 const title=key==='current'?'Current':'Proposed';
 return table(row(`<strong style="font-size:18px"><span style="color:${wine}">✈</span> ${title} Flight Itinerary</strong> &nbsp; ${hint(count(n))}`,'padding:13px 10px;background:#eef4fa;border-radius:8px')+
 journeys.map(j=>journey(j,key,lookup)).join(''));
}
function fare(q,copy){
 const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:q.currency||'USD',currencyDisplay:'code'}).format(n/100);
 const items=[['Additional fare and taxes',q.cents[0]+q.cents[3]],['Airline change penalty',q.cents[1]],['Agency service fee',q.cents[2]],[copy?'Quoted total':'Total payable',q.total]];
 return table(items.map(([label,value],i)=>{
  const style='padding:12px;border-top:1px solid '+line+(i===3?';background:#12345b;color:white;font-weight:bold;font-size:16px':'');
  return `<tr><td style="${style}">${label}</td><td align="right" style="${style};white-space:nowrap">${money(value)}</td></tr>`;
 }).join(''),'border:1px solid '+line+';border-radius:10px');
}

export function renderChangeProposal(q,journeys,link,lookup,env,copy=null){
 const names=q.passengers.map(p=>esc(p.name));
 const block=(html,padding='0 5% 22px')=>row(html,'padding:'+padding);
 const heading=t=>'<h2 style="margin:0 0 8px;font-size:17px;color:'+ink+'">'+t+'</h2>';
 const header=`<img src="https://www.faretransit.com/favicon.png" alt="" width="36" height="36" style="vertical-align:middle;border:0"> <strong style="font-size:26px;color:${wine};vertical-align:middle">FareTransit</strong>`;
 const info=table(row(hint('Booking reference')+'<br><b style="font-size:18px">'+esc(q.code)+'</b>'+(q.pnr?'<br>'+hint('Proposed airline PNR')+' <b>'+esc(q.pnr)+'</b>':''),'padding:14px 16px')+
 row(hint('Passengers · '+names.length)+'<br>'+names.join('<br>'),'border-top:1px solid '+line+';padding:12px 16px'),'background:#f7f9fc;border-radius:10px;border:1px solid '+line);
 const button=copy?'':table(`<tr><td bgcolor="${wine}" align="center" style="border-radius:9px;mso-padding-alt:16px 12px"><a href="${esc(link)}" style="display:block;padding:16px 12px;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none">Review &amp; Authorize Changes</a></td></tr>`);
 const body=block(header,'25px 5% 16px')+
 block('<h1 style="margin:0 0 17px;font-size:27px;line-height:34px">'+esc(copy||'Flight Change Proposal')+'</h1>Hello '+(names[0]||'traveler')+',<br>'+esc(copy?'Here is a copy of the proposed changes for your records.':q.summary[0]))+
 block(info)+block(hint('All times are local to the departure or arrival airport.'),'0 5% 10px')+
 block(itinerary(journeys,'current',lookup))+block(itinerary(journeys,'proposed',lookup))+
 block(heading('Fare breakdown')+fare(q,copy)+'<div style="margin-top:9px">'+hint(esc(q.methodLabel)+' · '+(copy?esc(copy):q.total?'Payment pending':'No balance')+'<br>'+esc(q.merchant))+'</div>')+
 block(heading('Change and cancellation terms')+esc(q.terms))+
 block(heading('Important travel information')+esc(q.note))+
 block(esc(q.summary.at(-2)),'0 5% 14px')+block(button,'0 5% 28px')+
 row(`<b>FareTransit Customer Care</b><br><a style="color:white" href="${esc(env.supportPhoneHref)}">${esc(env.supportPhoneDisplay)}</a> · <a style="color:white" href="mailto:support@faretransit.com">support@faretransit.com</a><br>Fare Transit LLC · <a style="color:white" href="https://www.faretransit.com">faretransit.com</a>`,'background:'+ink+';color:white;text-align:center;padding:22px 12px;font-size:13px;border-radius:0 0 14px 14px');
 const inner=table(body,'max-width:660px;background:white;border:1px solid '+line+';border-top:4px solid '+wine+';border-radius:14px;text-align:left;word-break:normal;overflow-wrap:anywhere');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flight Change Proposal</title></head><body style="margin:0;background:#f2f5f8;font:15px/1.5 Arial,sans-serif;color:${ink}">${table('<tr><td align="center" style="padding:18px 6px"><!--[if mso]><table width="660" role="presentation"><tr><td><![endif]-->'+inner+'<!--[if mso]></td></tr></table><![endif]--></td></tr>')}</body></html>`;
}
