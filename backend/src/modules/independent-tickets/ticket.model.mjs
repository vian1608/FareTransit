import {inbound,resolvePair} from '../../shared/utils/journey-type.mjs';
import {merchantFields} from '../bookings/entity.mjs';
import { resolveAirlineName } from '../../shared/utils/airline-lookup.mjs';

import {validateReservationGroups,reservationContext} from './reservation-groups.mjs';
import {normalizePassengerSeats,seatErrors} from './ticket.seats.mjs';
const str=(v,n=160)=>String(v??'').trim().slice(0,n);
const upper=(v,n)=>str(v,n).toUpperCase();
// Reject overlong input rather than slicing it into an apparently valid number.
const ticketNumber=v=>{const raw=String(v??'').trim();return raw.length>256?'INVALID_OVERLONG_TICKET_NUMBER':raw;};
const rows=(v,n=30)=>Array.isArray(v)?v.slice(0,n):[];
const digits=(v)=>/^\d{4}$/.test(str(v))?str(v):'';
const date=(v)=>str(v,10);
const time=(v)=>str(v,5);
export function cents(v) {
  const s=String(v??'').trim();
  if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(s)) return null;
  const [a,b='']=s.split('.');
  return Number(a)*100+Number(b.padEnd(2,'0'));
}
export function normalizeTicket(raw={}) {
  const grouped=Array.isArray(raw.reservationGroups)&&raw.reservationGroups.length>0;
  const seatEnabled=raw.seatAssignmentsEnabled===true;
  const passengers=rows(raw.passengers).map(p=>{const seats=normalizePassengerSeats(p,seatEnabled);return {name:str(p.name),ticketNumber:grouped?'':ticketNumber(p.ticketNumber),...(grouped?{id:str(p.id,40)}:{}),...(seats.length?{seats}:{})};});
  return {
    customer:{name:str(raw.customer?.name),email:str(raw.customer?.email,254),phone:str(raw.customer?.phone,40)},
    passengers,
    ...(seatEnabled&&passengers.some(p=>p.seats?.length)?{seatAssignmentsEnabled:true}:{}),
    references:grouped?raw.reservationGroups.slice(0,31).map(r=>({carrier:upper(r?.carrier,3),pnr:upper(r?.pnr,12)})).filter(r=>r.pnr):rows(raw.references).map(r=>({carrier:upper(r.carrier,3),pnr:upper(r.pnr,12)})).filter(r=>r.carrier||r.pnr),
    ...(grouped?{reservationGroups:raw.reservationGroups.slice(0,31).map(r=>({carrier:str(r?.carrier,10).toUpperCase(),pnr:str(r?.pnr,20).toUpperCase(),segments:rows(r?.segments,61).map(x=>({id:str(x?.id,40),source:str(x?.source,10)})),tickets:rows(r?.tickets,31).map(t=>({passengerId:str(t?.passengerId,40),ticketNumber:ticketNumber(t?.ticketNumber).replace(/[- ]/g,''),issuingCarrier:str(t?.issuingCarrier,10).toUpperCase()}))}))}:{}),
    segments:rows(raw.segments,60).map(s=>({...(grouped?{id:str(s.id,40),source:str(s.source,10)}:{}),direction:s.direction==='inbound'?'inbound':'outbound',carrier:upper(s.carrier,3),flight:upper(s.flight,8),from:upper(s.from,3),to:upper(s.to,3),departureDate:date(s.departureDate),arrivalDate:date(s.arrivalDate),departureTime:time(s.departureTime),arrivalTime:time(s.arrivalTime),cabin:str(s.cabin,60),operatingCarrier:upper(s.operatingCarrier,3),baggage:str(s.baggage,100)})),
    gds:{outbound:str(raw.gds?.outbound,10000),inbound:str(raw.gds?.inbound,10000)},
    payment:{show:raw.payment?.show===true,merchants:rows(raw.payment?.merchants).map(m=>({...merchantFields(str(m.merchant)),amount:str(m.amount,16),currency:upper(m.currency,3)||'USD',cardBrand:str(m.cardBrand,40),cardLast4:digits(m.cardLast4),status:['charged','authorized','pending'].includes(m.status)?m.status:'pending',...(m.status==='charged'&&(m.externalReference||m.externalVerified===true)?{externalReference:str(m.externalReference,100),externalVerified:m.externalVerified===true}:{})}))},
    notes:str(raw.notes,4000),
    verified:raw.verified===true,
    documentType:raw.documentType==='ticket'?'ticket':'itinerary'
  };
}
function calendar(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
const clock=s=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export function validateTicket(d,{sending=false}={}){
  const errors=[];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.customer.email)) errors.push('Valid recipient email required.');
  if(!d.passengers.length||d.passengers.some(p=>!p.name)) errors.push('Enter every passenger name.');
  if(!d.segments.length) errors.push('At least one flight segment is required.');
  d.segments.forEach((s,i)=>{
    const invalid=[];
    if(!/^[A-Z0-9]{2,3}$/.test(s.carrier))invalid.push('carrier code');
    if(!/^\d{1,4}[A-Z]?$/.test(s.flight))invalid.push('flight number');
    if(!/^[A-Z]{3}$/.test(s.from))invalid.push('origin airport');
    if(!/^[A-Z]{3}$/.test(s.to))invalid.push('destination airport');
    if(s.from&&s.from===s.to)invalid.push('different origin and destination airports');
    if(!calendar(s.departureDate))invalid.push('departure date');
    if(!calendar(s.arrivalDate))invalid.push('arrival date');
    if(!clock(s.departureTime))invalid.push('departure local time');
    if(!clock(s.arrivalTime))invalid.push('arrival local time');
    if(invalid.length)errors.push('Segment '+(i+1)+' ('+s.direction+'): check '+invalid.join(', ')+'.');
  });
  for(const direction of ['outbound','inbound']){
    const journey=d.segments.filter(s=>s.direction===direction);
    journey.forEach((s,i)=>{if(i&&journey[i-1].to!==s.from) errors.push('Disconnected '+direction+' itinerary at segment '+(i+1)+'.');});
  }
  if(d.references.some(r=>!/^[A-Z0-9]{6}$/.test(r.pnr)||!/^[A-Z0-9]{2,3}$/.test(r.carrier)))errors.push('Complete valid airline reference rows or remove empty rows.');
  if(d.documentType==='ticket'){
    if(!d.references.length)errors.push('An actual airline PNR is required.');

  }
  if(d.reservationGroups?.length){
    try{validateReservationGroups(d.reservationGroups,{segments:d.segments,passengers:d.passengers},{issued:d.documentType==='ticket'});}catch(e){errors.push(e.message);}
  }else d.passengers.forEach((p,i)=>{
    const number=String(p.ticketNumber??'').replace(/[- ]/g,'');
    if(d.documentType==='ticket'&&!number)errors.push('Passenger '+(i+1)+': enter the issued 13-digit ticket number, or select Flight itinerary for ticketless travel.');
    else if(number&&!/^\d{13}$/.test(number))errors.push('Passenger '+(i+1)+': ticket number has '+number.replace(/\D/g,'').length+' digits; expected exactly 13 digits. Check the original airline receipt.');
  });
  errors.push(...seatErrors(d));
  if(sending&&!d.verified)errors.push('Verify the reservation, recipient and any payment information included on the document against genuine records.');
  return errors;
}
// Optional payment details must never block the reservation delivery.
// Use exactly this projection for preview, email, PDF and delivery deduplication.
export function prepareCustomerDocument(d){
  const warnings=[];
  if(!d.payment.show)return {document:{...d,payment:{show:false,merchants:[]}},warnings};
  const merchants=[];
  d.payment.merchants.forEach((m,i)=>{
    if(!m.merchant||cents(m.amount)===null||m.currency!=='USD'){
      warnings.push('Merchant '+(i+1)+': omitted from this ticket because a merchant name or valid USD amount is missing.');
      return;
    }
    const {externalReference,externalVerified,...publicMerchant}=m;
    merchants.push(publicMerchant);
  });
  // Avoid a misleading partial total when an entered row is incomplete.
  if(warnings.length&&merchants.length){
    warnings.push('The entire payment section is hidden to avoid showing an incomplete payment total.');
    return {document:{...d,payment:{show:false,merchants:[]}},warnings};
  }
  if(!merchants.length&&!warnings.length)warnings.push('No merchant details entered; the optional payment section is hidden.');
  return {document:{...d,payment:{show:merchants.length>0,merchants}},warnings};
}
export const carrierName=code=>resolveAirlineName(code)||code;
// Legacy itinerary rows can encode explicit local calendar-day offsets in
// compact clock strings (e.g. 0135+1). Normalize before ticket comparison.
// Never infer a day offset from clock chronology or timezone differences.
function importedFlightClocks(s){
  const departureDate=date(s.departure_date||s.departureDate);
  const storedArrivalDate=date(s.arrival_date||s.arrivalDate);
  const parseClock=value=>{
    const raw=String(value??'').trim();
    const match=raw.match(/^([01]\d|2[0-3]):?([0-5]\d)(?::[0-5]\d)?(?:\s*([+-]\d{1,2}))?$/);
    return match?{clock:match[1]+':'+match[2],offset:match[3]===undefined?null:Number(match[3])}:{clock:raw,offset:null};
  };
  const departure=parseClock(s.departure_time||s.departure_time_str||s.departureTime);
  const arrival=parseClock(s.arrival_time||s.arrival_time_str||s.arrivalTime);
  let arrivalDate=storedArrivalDate;
  if(arrival.offset!==null&&calendar(departureDate)){
    const expected=new Date(departureDate+'T00:00:00Z');
    expected.setUTCDate(expected.getUTCDate()+arrival.offset);
    const offsetDate=expected.toISOString().slice(0,10);
    // The legacy stored date may be the departure date or already corrected.
    // A different explicit stored date is not silently replaced.
    if(!storedArrivalDate||storedArrivalDate===departureDate||storedArrivalDate===offsetDate)arrivalDate=offsetDate;
    else return {departureDate,arrivalDate:storedArrivalDate,departureTime:departure.clock,arrivalTime:arrival.clock};
  }
  return {departureDate,arrivalDate,departureTime:departure.clock,arrivalTime:arrival.clock};
}
// Sort imported source flights, never the editor's existing draft or seat assignments.
export function orderImportedSegments(segments){
 const compare=(a,b)=>String(a.departureDate||'').localeCompare(String(b.departureDate||''))||String(a.departureTime||'').localeCompare(String(b.departureTime||''))||String(a.carrier||'').localeCompare(String(b.carrier||''))||String(a.flight||'').localeCompare(String(b.flight||''));
 return ['outbound','inbound'].flatMap(direction=>{
  const journey=segments.filter(s=>s.direction===direction).sort(compare);
  if(journey.every((s,i)=>!i||journey[i-1].to===s.from))return journey;
  // A date-line crossing may make local calendar order misleading. Only use
  // an unambiguous connected chain; leave ambiguous/disconnected data to validation.
  const starts=journey.filter(s=>!journey.some(other=>other!==s&&other.to===s.from));
  if(starts.length!==1)return journey;
  const chain=[starts[0]],remaining=journey.filter(s=>s!==starts[0]);
  while(remaining.length){
   const next=remaining.filter(s=>s.from===chain[chain.length-1].to);
   if(next.length!==1)return journey;
   chain.push(next[0]);remaining.splice(remaining.indexOf(next[0]),1);
  }
  return chain;
 });
}
export function mapBooking(b){
  const pp=rows(b.travellers||b.passengers);
  const seg=resolvePair(rows(b.itinerary_segments?.length?b.itinerary_segments:b.flights,60),b.itinerary_type);
  const pm=b.payment_method||b.paymentMethod||{};
  const sourcePnr=b.airline_confirmation_number||b.airline_pnr||b.pnr;
  const grouped=Array.isArray(b.reservationGroups)&&b.reservationGroups.length>0;
  const context=grouped?reservationContext(b):null;
  const sourceById=new Map((context?.segments||[]).map(s=>[s.id,s.source]));
  const mappedSegments=orderImportedSegments(seg.map(s=>({...(grouped?{id:s.id,source:sourceById.get(s.id)}:{}),direction:inbound(s)?'inbound':'outbound',carrier:s.carrier_code||s.marketing_carrier_code||s.carrierCode,flight:s.flight_number||s.flightNumber,from:s.origin_airport||s.departure_airport||s.originCode,to:s.destination_airport||s.arrival_airport||s.destinationCode,...importedFlightClocks(s),cabin:s.cabin||s.cabin_class,operatingCarrier:s.operating_carrier_code})));
  const first=mappedSegments[0]||{};
  return normalizeTicket({
    ...(grouped?{reservationGroups:b.reservationGroups}:{}),
    customer:{name:b.passenger_name,email:b.email||b.contacts?.[0]?.email,phone:b.phone},
    passengers:pp.length?pp.map((p,i)=>({...(grouped?{id:p.id}:{}),name:[p.first_name||p.firstName,p.middle_name||p.middleName,p.last_name||p.lastName].filter(Boolean).join(' '),ticketNumber:p.ticket_number||(pp.length===1?b.ticket_number:'')})):[{name:b.passenger_name,ticketNumber:b.ticket_number}],
    references:sourcePnr?[{carrier:first.carrier||b.airline_code,pnr:sourcePnr}]:[],
    segments:mappedSegments,

    payment:{show:Boolean(b.payment_splits?.length),merchants:rows(b.payment_splits).map(s=>({merchant:s.merchant_name||s.merchantName,amount:s.amount,currency:s.currency||b.currency,cardBrand:pm.card_brand,cardLast4:pm.card_last4,status:'pending'}))},
    documentType:'itinerary'
  });
}
export function paymentTotal(d,status){return d.payment.merchants.filter(m=>m.status===status).reduce((a,m)=>a+(cents(m.amount)||0),0);}
export const money=n=>'$'+(n/100).toFixed(2);
