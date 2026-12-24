// Presentation-only projection of the immutable flight-change quote.
// Never query current booking data or expose raw segment/passenger identifiers.
import {fareRole} from '../../shared/utils/passengerManifest.mjs';
import {emailAirlineLogoUrl} from '../../shared/utils/email-airline-logo.mjs';
import {scheduledInstant,durationLabel,explicitDurationMinutes} from '../../shared/utils/flight-schedule-details.mjs';

const str=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
const clock=v=>{const s=str(v),m=s.match(/^(\d{1,2}):(\d\d)(?::\d\d)?(?:\s*(AM|PM))?$/i);if(!m)return s;let h=+m[1];if(m[3])h=h%12+(m[3].toUpperCase()==='PM'?12:0);return String(h).padStart(2,'0')+':'+m[2]};
const groupName=v=>/^(inbound|return)$/i.test(v)?'Inbound':/^outbound$/i.test(v)?'Outbound':/^journey \d+$/i.test(v)?'Journey '+v.match(/\d+/)[0]:'Flight';
const knownDuration=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>a?Math.round((b-a)/60000):null;
const instant=(s,key,date,time,airport)=>{
 const v=s[key];
 return typeof v==='number'&&Number.isFinite(v)?v:scheduledInstant(date,time,airport);
};
function segment(s,lookup){
 if(s.raw)return {raw:str(s.raw)};
 const origin=str(s.from||s.origin_airport||s.departure_airport).toUpperCase();
 const destination=str(s.to||s.destination_airport||s.arrival_airport).toUpperCase();
 const departureDate=str(s.departure_date),arrivalDate=str(s.arrival_date);
 const departureTime=clock(s.departure_time||s.departure_time_str),arrivalTime=clock(s.arrival_time||s.arrival_time_str);
 const carrier=str(s.carrier_code).toUpperCase(),number=str(s.flight_number).toUpperCase();
 const flightNumber=number&&(number.startsWith(carrier)&&carrier?number:[carrier,number].filter(Boolean).join(' '));
 const start=instant(s,'start',departureDate,departureTime,origin),end=instant(s,'end',arrivalDate,arrivalTime,destination);
 const duration=knownDuration(start,end)??explicitDurationMinutes(s.durationMinutes??s.duration);
 return {origin,destination,originName:str(s.origin_city||s.origin_airport_name||s.departure_airport_name),destinationName:str(s.destination_city||s.destination_airport_name||s.arrival_airport_name),departureDate,arrivalDate,departureTime,arrivalTime,carrier,flightNumber,
  airline:str(s.airline_name||lookup(carrier)||carrier),logo:emailAirlineLogoUrl(carrier),
  cabin:str(s.cabin||s.cabin_class),baggage:str(s.baggage_allowance),duration:durationLabel(duration??NaN),
  start,end};
}
// Historic records can predate mailJourneys. Decode only the formats that the
// quote generator actually emitted. Unknown descriptions stay verbatim.
function archivedLeg(value){
 const raw=str(value),group=groupName(raw.match(/^(Outbound|Inbound|Return|Journey \d+)\b/i)?.[1]||'');
 const old=raw.match(/([A-Z0-9]{2})\s+(?:\1\s*)?(\d{1,4}[A-Z]?)\s+([A-Z]{3})\s*→\s*([A-Z]{3})\s+(\d{4}-\d\d-\d\d)\s+(\d{1,2}:\d\d(?::\d\d)?)\s+to\s+(\d{4}-\d\d-\d\d)\s+(\d{1,2}:\d\d(?::\d\d)?)\s*(.*)$/);
 const next=raw.match(/([A-Z0-9]{2})\s+(\d{1,4}[A-Z]?)\s*·\s*([A-Z]{3}) (\d{4}-\d\d-\d\d) (\d\d:\d\d) → ([A-Z]{3}) (\d{4}-\d\d-\d\d) (\d\d:\d\d)(.*)$/);
 if(!old&&!next)return {group,raw};
 const [,carrier_code,flight_number,from,to,departure_date,departure_time,arrival_date,arrival_time]=old||[null,next[1],next[2],next[3],next[6],next[4],next[5],next[7],next[8]];
 const extra=next?.[9].split('·').map(v=>v.trim()).filter(Boolean)||[];
 return {group,carrier_code,flight_number,from,to,departure_date,departure_time,arrival_date,arrival_time,
  duration:extra[0],cabin:old?.[9]||extra[1],baggage_allowance:extra.find(v=>v.startsWith('Baggage '))?.slice(8)};
}
function groups(q){
 if(Array.isArray(q.mailJourneys)&&q.mailJourneys.length)return q.mailJourneys;
 const map=new Map();
 for(const key of ['current','proposed']){
  const lines=key==='current'?q.original:q.revised;
  for(const raw of lines?.length?lines:(q.changes||[]).map(c=>key==='current'?c.previous:c.proposed)){
   const leg=archivedLeg(raw);
   if(!map.has(leg.group))map.set(leg.group,{group:leg.group,current:[],proposed:[]});
   map.get(leg.group)[key].push(leg);
  }
 }
 return [...map.values()];
}
const fields=['origin','destination','departureDate','arrivalDate','departureTime','arrivalTime','flightNumber'];
const same=(a,b)=>str(a).replace(/\s+/g,'').toUpperCase()===str(b).replace(/\s+/g,'').toUpperCase();
const different=(a,b,key)=>!!(a?.[key]&&b?.[key]&&!same(a[key],b[key]));
const comparable=(a,b)=>!!a&&!!b&&!a.raw&&!b.raw&&fields.every(k=>a[k]&&b[k]);
const identical=(a,b)=>comparable(a,b)&&fields.every(k=>same(a[k],b[k]))&&!['cabin','baggage'].some(k=>different(a,b,k));
const identity=s=>s.origin&&s.destination&&s.flightNumber?[s.origin,s.destination,s.flightNumber.replace(/\s/g,'')].join('|'):'';
function compare(name,old,next,chosen){
 const title=name==='Flight'?'Flight':name+' journey',changes=[];
 if(old.length!==next.length)changes.push(title+': '+old.length+' to '+next.length+' flight segment'+(next.length===1?'':'s')+'.');
 if(old.length&&next.length){
  const a=old[0],b=next[0],lastA=old.at(-1),lastB=next.at(-1);
  if(different(a,b,'departureDate'))changes.push(title+' departure date changed.');
  if(different(a,b,'departureTime'))changes.push(title+' departure time changed.');
  if(different(lastA,lastB,'arrivalDate'))changes.push(title+' arrival date changed.');
  if(different(lastA,lastB,'arrivalTime'))changes.push(title+' arrival time changed.');
  if(old.length===next.length){
   const changesByField=[
    ['flightNumber','flight number'],['origin','departure airport'],['destination','arrival airport'],
    ['departureDate','departure date'],['departureTime','departure time'],['arrivalDate','arrival date'],['arrivalTime','arrival time'],['cabin','cabin'],['baggage','baggage allowance']
   ];
   for(let i=0;i<old.length;i++){
    for(const [k,label] of changesByField){
     if(!different(old[i],next[i],k))continue;
     if((i===0&&['departureDate','departureTime'].includes(k))||(i===old.length-1&&['arrivalDate','arrivalTime'].includes(k)))continue;
     changes.push(title+(old.length>1?' · segment '+(i+1):'')+' '+label+' changed.');
    }
   }
  }
 }
 const equal=old.length>0&&old.length===next.length&&old.every((s,i)=>identical(s,next[i]));
 // The explicit chosen=false flag comes from the frozen planner and denotes
 // the exact same original segments, even if optional metadata was absent.
 const state=changes.length?'changed':equal||chosen===false?'unchanged':'review';
 return {state,changes:changes.length?changes:state==='unchanged'?[title+' unchanged.']:[title+': some details could not be compared. Review the recorded flights.']};
}
function present(legs,original,changed){
 const used=new Set();
 return legs.map((s,i)=>{
  let match=original.findIndex((a,j)=>!used.has(j)&&identical(a,s));
  let state=match>=0?'unchanged':'';
  if(match<0&&identity(s))match=original.findIndex((a,j)=>!used.has(j)&&identity(a)===identity(s));
  if(match>=0)used.add(match);
  if(!state&&changed&&identity(s)){
   // Only call a segment new if the original comparison is complete and
   // the identity is absent from the original snapshot.
   state=original.length&&original.every(a=>!!identity(a))&&!original.some(a=>identity(a)===identity(s))?'new':'changed';
  }
  const previous=legs[i-1];
  const connection=previous&&previous.destination&&s.origin?{
   airport:previous.destination, nextAirport:s.origin,
   duration:previous.destination===s.origin?durationLabel(knownDuration(previous.end,s.start)??NaN):''
  }:null;
  const {start,end,...visible}=s;
  return {...visible,state,connection};
 });
}
export function changeReviewView(q,lookup=()=>null){
 const journeys=groups(q).map(g=>{
  const name=groupName(str(g.group)),original=(g.current||[]).map(s=>segment(s,lookup)),proposed=(g.proposed||[]).map(s=>segment(s,lookup));
  const {state,changes}=compare(name,original,proposed,g.chosen);
  return {name,state,changes,original:present(original,[],false),proposed:present(proposed,original,state==='changed')};
 });
 const passengers=(q.passengers||[]).map(p=>typeof p==='string'?{name:p,type:'Category not recorded'}:{
  name:str(p.name),type:({adult:'Adult',child:'Child',infant:'Infant'})[fareRole(p)]||'Category not recorded'
 });
 const paymentRows=[{label:'Additional fare and taxes',cents:q.cents[0]+(q.cents[3]||0)},{label:'Airline change penalty',cents:q.cents[1]}];
 if(q.cents[2])paymentRows.push({label:'FareTransit service fee',cents:q.cents[2]});
 const primary=(q.passengers||[]).find(p=>p?.primary);
 return {journeys,passengers,firstName:str(primary?.name||passengers[0]?.name).split(/\s+/)[0],paymentRows};
}
