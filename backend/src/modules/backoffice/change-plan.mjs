import {scheduledInstant,durationLabel} from '../../shared/utils/flight-schedule-details.mjs';
import {requireThat as check,field,describe,quote} from './flight-quote.mjs';
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const pad=n=>String(n).padStart(2,'0');
function date(raw){
 const m=raw.match(/^(\d\d)([A-Z]{3})(\d{4})$/);
 return m?m[3]+'-'+pad(months.indexOf(m[2])+1)+'-'+m[1]:raw;
}
const time=t=>t.replace(/^(\d\d)(\d\d)$/,'$1:$2');
const duration=ms=>durationLabel(ms/60000);
export function parseBlock(raw,lookup=()=>null){
 check(typeof raw==='string'&&raw.trim()&&raw.length<5000,'Paste one SS line per flight.');
 const lines=raw.toUpperCase().split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!/^(OUTBOUND|RETURN|INBOUND|JOURNEY ?\d+):?$/.test(x));
 check(lines.length&&lines.length<=16,'Enter 1–16 flights per journey.');
 const rows=[];
 for(const [i,line] of lines.entries()){
  const error='Line '+(i+1)+' — ';
  const m=line.match(/^(?:SS\s+|\d+\.?\s*)?([A-Z0-9]{2})\s*(\d{1,4}[A-Z]?)\s*([A-Z])\s+(\d{2}[A-Z]{3}\d{4}|\d{4}-\d\d-\d\d)\s+(?:\d\s+)?([A-Z]{3})\s*([A-Z]{3})\s+(?:HK\d+\s+)?(\d\d:?\d\d)\s+(?:(\d{2}[A-Z]{3}\d{4}|\d{4}-\d\d-\d\d)\s+)?(\d\d:?\d\d)(?:\s*\+([12]))?((?:\s+(?:CABIN|BAG|BAGGAGE)=[A-Z0-9_-]{1,32})*)$/);
  check(m,error+'use the example format with a four-digit year and 24-hour times.');
  const [,code,no,cls,d,from,to,t,ad,at,offset,extra]=m;
  const day=date(d),start=scheduledInstant(day,time(t),from);
  check(start>Date.now()&&!(ad&&offset)&&from!==to,error+'check departure date, airports and time zone. Departure must be in the future.');
  const arrival=ad?date(ad):new Date(Date.parse(day)+Number(offset||0)*86400000).toISOString().slice(0,10);
  const end=scheduledInstant(arrival,time(at),to);
  check(end>start&&end-start<=30*3600000,error+'check arrival date and time. Use +1 for overnight arrivals.');
  const prev=rows.at(-1);
  if(prev)check(prev.to===from&&start>prev.end,error+'check connecting airports and flight order.');
  const cabin=extra.match(/CABIN=(\S+)/)?.[1]?.replaceAll('_',' ')||'Class '+cls+' · cabin unconfirmed';
  const bag=extra.match(/BAG(?:GAGE)?=(\S+)/)?.[1];
  const layover=prev?'Connection in '+from+' · '+duration(start-prev.end):'';
  const label=[layover,lookup(code),code+' '+no,from+' '+day+' '+time(t)+' → '+to+' '+arrival+' '+time(at),duration(end-start),cabin,bag?'Baggage '+bag:''].filter(Boolean).join(' · ');
  rows.push({from,to,start,end,label,carrier_code:code,flight_number:no,
   departure_date:day,departure_time:time(t),arrival_date:arrival,arrival_time:time(at),
   cabin,baggage_allowance:bag});
 }
 return rows;
}
export function normalize(legs){
 const many=legs.some(s=>s.journey_index>2||/multi/i.test(s.trip_type||s.journey_role||''));
 return legs.map(s=>{
  const dir=s.journey_direction||s.direction||s.leg;
  const group=many?'Journey '+(s.journey_index||1):/^(inbound|return)$/i.test(dir)||s.journey_role==='RETURN'?'Inbound':'Outbound';
  const origin=s.origin_airport||s.departure_airport,dest=s.destination_airport||s.arrival_airport;
  const dep=s.departure_time||s.departure_time_str,arr=s.arrival_time||s.arrival_time_str;
  const start=Date.parse(s.departure_at_utc)||scheduledInstant(s.departure_date,dep,origin);
  const end=Date.parse(s.arrival_at_utc)||scheduledInstant(s.arrival_date,arr,dest);
  return {...s,direction:group,group,start,end,origin_airport:origin,destination_airport:dest,departure_time:dep,arrival_time:arr,cabin:s.cabin||s.cabin_class,carrier_code:s.carrier_code||s.airline_name,departure_at_utc:start?new Date(start).toISOString():null};
 }).sort((a,b)=>(a.journey_index||0)-(b.journey_index||0)||a.start-b.start);
}
export function plan(legs,x,lookup,onJourney){
 const groups=[...new Set(legs.map(s=>s.group))];
 check(Array.isArray(x.groups)&&x.groups.length&&x.groups.every(g=>groups.includes(g)),'Choose a journey.');
 const original=[],revised=[],targets=[];
 let last=null;
 for(const g of groups){
  const old=legs.filter(s=>s.group===g),chosen=x.groups.includes(g);
  original.push(...old.map(s=>g+' · '+describe(s)));
  const rows=chosen?parseBlock(x.commands?.[g],lookup):old;
  if(chosen){
   check(old.every(s=>s.start>Date.now()),'Past or unresolved journey. Verify with airline.');
   targets.push(...old.map(s=>({id:s.id,proposed:g+' replacement'})));
  }
  if(last)check(last.end&&rows[0].start>last.end,'Journeys overlap or a connection time cannot be verified.');
  last=rows.at(-1);
  onJourney?.({group:g,chosen,current:old,proposed:rows});
  revised.push(...rows.map(r=>g+(chosen?' · ':' · Unchanged · ')+(chosen?r.label:describe(r))));
 }
 return {original,revised,targets};
}
const cents=s=>{check(/^\d{1,6}(\.\d{1,2})?$/.test(String(s)),'Enter valid USD amounts with up to two decimals.');return Math.round(Number(s)*100)};
const usd=n=>'USD '+(n/100).toFixed(2);
export function build(b,people,legs,x,lookup,onJourney){
 const p=plan(legs,x,lookup,onJourney);
 const amount=cents(x.amount),penalty=cents(x.penalty||0),agency=cents(x.agency||0);
 check(amount>=penalty+agency,'Included fees exceed the total.');
 const fees=[amount-penalty-agency,penalty,agency,0].map(n=>(n/100).toFixed(2));
 const q=quote(b,people,legs,{...x,legs:p.targets,fees,method:amount?x.method:'waiver',reason:'Proposed flight change',eligibility:'Staff verified',merchant:x.merchant||'Fare Transit LLC'});
 const pnr=(x.pnr||'').trim().toUpperCase();
 check(!pnr||/^[A-Z0-9]{4,12}$/.test(pnr),'Check the airline confirmation number.');
 const method={contact:'Contact FareTransit for secure payment',link:'Payment link',saved:'Card on file',waiver:'No payment required'}[q.method];
 const intro=field(x.intro,500),note=field(x.note,600);
 for(const v of [intro,note,q.terms,q.merchant])check(!/https?:|www\.|collectcheckout/i.test(v),'Keep links out of the email. Checkout is released after approval.');
 const summary=[intro,'Booking '+q.code+' · '+q.passengers.map(p=>p.name).join(', '),pnr?'Proposed airline reference · '+pnr:'',
 'Current itinerary',...p.original,'Proposed itinerary · airport local times',...p.revised,
 'Total payable · '+usd(amount)+' · '+method+' · '+(amount?'Quoted':'No balance'),
 'Fare and taxes '+usd(q.cents[0])+' | Airline penalty '+usd(penalty)+(agency?' | FareTransit service fee '+usd(agency):''),q.merchant,
 'Change and cancellation terms',q.terms,note,q.method==='contact'?'Contact FareTransit for a secure payment option. This quote cannot be used for authorization.':'Please review and sign within 30 minutes or before departure, whichever comes first. Your flights remain subject to airline confirmation.','Fare Transit LLC'].filter(Boolean);
 return {...q,original:p.original,revised:p.revised,pnr,methodLabel:method,subject:field(x.subject,140),summary,note,deadline:Math.min(...legs.filter(l=>x.groups.includes(l.group)).map(l=>l.start),...x.groups.map(g=>parseBlock(x.commands[g])[0].start))};
}
