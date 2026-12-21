// Airport-local schedule times; IANA zones account for seasonal offset changes.
// Deliberately limited to known airports. Unknown zones never assume UTC.
const groups={
 'America/New_York':'ATL BWI BOS CLT CVG CLE CMH DTW FLL RSW IND JAX SDF MIA JFK LGA EWR MCO PHL PIT RDU RIC TPA DCA IAD BUF ALB ROC SYR BDL PVD PWM SAV CHS MYR PBI GSP ORF RSW DAY CAK MLB',
 'America/Chicago':'XNA CID AUS ORD MDW DFW DAL IAH HOU MCI MEM MKE MSP BNA MSY STL OKC TUL SAT ELP GRB DSM OMA LIT BHM PNS',
 'America/Denver':'DEN SLC ABQ COS BOI',
 'America/Los_Angeles':'LAS LAX SNA OAK PDX SMF SAN SFO SJC SEA BUR ONT PSP LGB RNO FAT',
 'America/Phoenix':'PHX TUS',
 'America/Anchorage':'ANC FAI',
 'Pacific/Honolulu':'HNL OGG KOA LIH',
 'America/Toronto':'YYZ YUL YOW YQB',
 'America/Vancouver':'YVR',
 'America/Edmonton':'YYC YEG',
 'America/Winnipeg':'YWG',
 'America/Halifax':'YHZ',
 'America/Mexico_City':'MEX GDL NLU',
 'America/Cancun':'CUN',
 'America/Monterrey':'MTY',
 'America/Costa_Rica':'LIR SJO',
 'America/Santo_Domingo':'SDQ PUJ',
 'America/Puerto_Rico':'SJU',
 'America/Nassau':'NAS',
 'America/Jamaica':'MBJ KIN',
 'America/Panama':'PTY',
 'America/Bogota':'BOG MDE CTG CLO',
 'America/Lima':'LIM',
 'America/Santiago':'SCL',
 'America/Argentina/Buenos_Aires':'EZE AEP',
 'America/Sao_Paulo':'GRU GIG CGH',
 'Europe/Amsterdam':'AMS',
 'Europe/Athens':'ATH',
 'Europe/Madrid':'BCN MAD',
 'Europe/Berlin':'BER FRA MUC DUS HAM',
 'Europe/Brussels':'BRU',
 'Europe/Paris':'CDG ORY NCE',
 'Europe/Dublin':'DUB',
 'Europe/London':'EDI LCY LGW LHR STN MAN BHX GLA LTN',
 'Europe/Zurich':'GVA ZRH',
 'Europe/Istanbul':'IST SAW',
 'Europe/Rome':'FCO MXP LIN',
 'Europe/Vienna':'VIE',
 'Europe/Warsaw':'WAW',
 'Europe/Lisbon':'LIS OPO',
 'Europe/Helsinki':'HEL',
 'Europe/Stockholm':'ARN',
 'Europe/Oslo':'OSL',
 'Europe/Copenhagen':'CPH',
 'Atlantic/Reykjavik':'KEF',
 'Asia/Bangkok':'BKK DMK HKT',
 'Asia/Shanghai':'PEK PKX PVG SHA CAN SZX CTU',
 'Asia/Hong_Kong':'HKG',
 'Asia/Kolkata':'DEL BOM BLR HYD MAA CCU AMD COK GOI GOX PNQ LKO ATQ JAI',
 'Asia/Jakarta':'CGK',
 'Asia/Makassar':'DPS',
 'Asia/Kuala_Lumpur':'KUL',
 'Asia/Manila':'MNL CEB',
 'Asia/Seoul':'ICN GMP',
 'Asia/Singapore':'SIN',
 'Asia/Taipei':'TPE TSA',
 'Asia/Tokyo':'NRT HND KIX ITM NGO',
 'Asia/Dubai':'DXB AUH SHJ',
 'Asia/Qatar':'DOH',
 'Asia/Jerusalem':'TLV',
 'Asia/Riyadh':'RUH JED DMM',
 'Asia/Muscat':'MCT',
 'Asia/Kuwait':'KWI',
 'Asia/Bahrain':'BAH',
 'Asia/Colombo':'CMB',
 'Asia/Kathmandu':'KTM',
 'Asia/Dhaka':'DAC',
 'Asia/Karachi':'KHI LHE ISB',
 'Asia/Ho_Chi_Minh':'SGN HAN DAD',
 'Africa/Cairo':'CAI',
 'Africa/Johannesburg':'CPT JNB DUR',
 'Africa/Addis_Ababa':'ADD',
 'Africa/Nairobi':'NBO',
 'Africa/Lagos':'LOS',
 'Africa/Casablanca':'CMN',
 'Australia/Sydney':'SYD',
 'Australia/Melbourne':'MEL',
 'Australia/Brisbane':'BNE',
 'Australia/Perth':'PER',
 'Australia/Adelaide':'ADL',
 'Pacific/Auckland':'AKL CHC',
 'Pacific/Tahiti':'PPT'
};
const zones=new Map(Object.entries(groups).flatMap(([zone,codes])=>codes.split(' ').map(code=>[code,zone])));
zones.set('ELP','America/Denver');
const formatters=new Map();
export function airportTimeZone(code){return zones.get(String(code||'').toUpperCase().trim())||null;}
function dateOnly(raw){
 const date=String(raw||'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
 const d=new Date(date+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date?date:null;
}
function clock(raw){
 const s=String(raw||'').trim();
 const match=s.match(/^(\d{1,2}):?(\d{2})(?::\d{2})?(?:\s*(AM|PM))?$/i);
 if(!match)return null;
 let hour=Number(match[1]);const minute=Number(match[2]);const ap=match[3]?.toUpperCase();
 if(minute>59||hour>23||(ap&&(hour<1||hour>12)))return null;
 if(ap)hour=hour%12+(ap==='PM'?12:0);
 return String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
}
function localParts(ms,zone){
 if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
 const p=Object.fromEntries(formatters.get(zone).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
 return Date.parse(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second+'Z');
}
export function scheduledInstant(date,time,airport){
 const d=dateOnly(date),t=clock(time),zone=airportTimeZone(airport);
 if(!d||!t||!zone)return null;
 const naive=Date.parse(d+'T'+t+':00Z');
 // Check offsets on either side of a transition, then validate local round trip.
 // Ambiguous DST fall-back times and skipped spring-forward times remain unknown.
 try{
  const candidates=new Set();
  for(const delta of [-36,0,36]){
   const sample=naive+delta*3600000,offset=localParts(sample,zone)-sample,candidate=naive-offset;
   if(localParts(candidate,zone)===naive)candidates.add(candidate);
  }
  return candidates.size===1?[...candidates][0]:null;
 }catch{return null;}
}
export function explicitDurationMinutes(value){
 if(typeof value==='number')return Number.isInteger(value)&&value>0&&value<=2880?value:null;
 if(typeof value!=='string')return null;
 const s=value.trim();
 const iso=s.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/i);
 const human=s.match(/^(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/i);
 const hhmm=s.match(/^(\d{1,2}):([0-5]\d)$/);
 const match=iso||human||hhmm;
 if(!match||(!match[1]&&!match[2]))return null;
 const n=Number(match[1]||0)*60+Number(match[2]||0);
 return n>0&&n<=2880?n:null;
}
export function durationLabel(n){
 return Number.isFinite(n)&&n>=0 ? [Math.floor(n/60)?Math.floor(n/60)+'h':'',n%60?n%60+'m':''].filter(Boolean).join(' ')||'0m' : '';
}
export function stopCount(value){
 if(value===null||value===undefined||value===''||typeof value==='boolean')return null;
 const n=Number(value);return Number.isInteger(n)&&n>=0&&n<=20?n:null;
}
export function stopLabel(count){return count===null?'Stops not confirmed':count===0?'Non-stop':count+' stop'+(count===1?'':'s');}
// Legacy imports often default arrival date to the departure date. Resolve
// impossible same-day times for display only; never edit a persisted date.
// Do not infer across explicitly different dates, unknown time zones, DST
// ambiguities, or an implausibly long flight. A conflicting supplied duration
// is a reason to require verification rather than choose a different date.
export function resolveArrivalSchedule(seg){
 const departure=dateOnly(seg.departureDate),arrival=dateOnly(seg.arrivalDate);
 const rawArrival=String(seg.arrivalDate||'').trim();
 const result={date:arrival||rawArrival,inferred:false};
 const start=scheduledInstant(departure,seg.departureTime,seg.originCode);
 if(!departure||start===null||(rawArrival&&!arrival))return result;
 const candidate=arrival||departure;
 const end=scheduledInstant(candidate,seg.arrivalTime,seg.destinationCode);
 if(end===null)return result;
 if(end>start){
  // A missing date is an inference even if same-day is plausible.
  if(!arrival && end-start<=20*3600000)return {date:candidate,inferred:true};
  return result;
 }
 if(candidate!==departure||end===start)return result;
 const next=new Date(Date.parse(departure)+86400000).toISOString().slice(0,10);
 const nextEnd=scheduledInstant(next,seg.arrivalTime,seg.destinationCode);
 if(nextEnd===null||nextEnd<=start||nextEnd-start>20*3600000)return result;
 const supplied=explicitDurationMinutes(seg.durationMinutes??seg.duration);
 if(supplied!==null&&Math.abs(supplied-(nextEnd-start)/60000)>5)return result;
 return {date:next,inferred:true};
}
export function arrivalDateForDisplay(seg){return resolveArrivalSchedule(seg).date;}
export function segmentDuration(seg){
 const start=scheduledInstant(seg.departureDate,seg.departureTime,seg.originCode);
 const end=scheduledInstant(arrivalDateForDisplay(seg),seg.arrivalTime,seg.destinationCode);
 if(start!==null&&end!==null){const n=(end-start)/60000;return n>0&&n<=2880?n:null;}
 return explicitDurationMinutes(seg.durationMinutes??seg.duration);
}
export function segmentDetails(seg){
 const minutes=segmentDuration(seg);
 return [durationLabel(minutes)||'Duration not confirmed',stopLabel(stopCount(seg.stops)),...(resolveArrivalSchedule(seg).inferred?['Arrival date inferred - verify with airline']:[])].join(' · ');
}
export function journeyDetails(segments){
 if(!segments?.length)return '';
 let count=segments.length-1,unknown=false,valid=true;
 for(let i=0;i<segments.length;i++){
  const seg=segments[i],stops=stopCount(seg.stops);
  if(stops===null)unknown=true;else count+=stops;
  if(i>0){
   const prev=segments[i-1];
   const arr=scheduledInstant(arrivalDateForDisplay(prev),prev.arrivalTime,prev.destinationCode),dep=scheduledInstant(seg.departureDate,seg.departureTime,seg.originCode);
   if(prev.destinationCode!==seg.originCode||arr===null||dep===null||dep<arr)valid=false;
  }
  if(segmentDuration(seg)===null)valid=false;
 }
 const first=segments[0],last=segments[segments.length-1];
 const start=scheduledInstant(first.departureDate,first.departureTime,first.originCode),end=scheduledInstant(arrivalDateForDisplay(last),last.arrivalTime,last.destinationCode);
 const elapsed=segments.length===1?segmentDuration(first):valid&&start!==null&&end!==null&&end>start?(end-start)/60000:null;
 return [durationLabel(elapsed)?'Total travel time: '+durationLabel(elapsed):'Total travel time not confirmed',unknown?(count?count+'+ stops (not confirmed)':'Stops not confirmed'):stopLabel(count),...(segments.some(s=>resolveArrivalSchedule(s).inferred)?['Arrival date inferred']:[])].join(' · ');
}
export function arrivalDayLabel(seg){
 const dep=dateOnly(seg.departureDate),arr=dateOnly(arrivalDateForDisplay(seg));
 if(!dep||!arr)return '';
 const days=(Date.parse(arr)-Date.parse(dep))/86400000;
 return days===0?'':days>0?'+'+days+' day'+(days===1?'':'s'):days+' day'+(days===-1?'':'s');
}
export function connectionDetails(a,b){
 if(a.destinationCode!==b.originCode)return 'Connection details not confirmed';
 const start=scheduledInstant(arrivalDateForDisplay(a),a.arrivalTime,a.destinationCode),end=scheduledInstant(b.departureDate,b.departureTime,b.originCode);
 return start!==null&&end!==null&&end>=start?'Layover '+durationLabel((end-start)/60000):'Connection';
}
// For imported GDS lines with no arrival date, infer next day only when same-day
// arrival would be impossible and next-day elapsed is plausible. Never rewrite a
// stored or explicit date. Unknown airport/time remains for agent verification.
export function inferImportedArrivalDate(seg){
 const date=dateOnly(seg.departureDate);
 if(!date)return '';
 const start=scheduledInstant(date,seg.departureTime,seg.originCode),end=scheduledInstant(date,seg.arrivalTime,seg.destinationCode);
 if(start===null||end===null)return date;
 if(end>start)return date;
 const next=new Date(Date.parse(date)+86400000).toISOString().slice(0,10);
 const nextEnd=scheduledInstant(next,seg.arrivalTime,seg.destinationCode);
 return nextEnd!==null&&nextEnd>start&&nextEnd-start<=20*3600000?next:date;
}
