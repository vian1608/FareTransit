import {createHash} from 'node:crypto';
import {airportTimeZone,scheduledInstant} from '../../shared/utils/flight-schedule-details.mjs';

const H=3600000;
const clean=value=>String(value??'').trim();
const upper=value=>clean(value).toUpperCase();
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)?v:null;
const fingerprint=row=>createHash('sha256').update(JSON.stringify(row)).digest('hex');
const direction=v=>['return','inbound'].includes(clean(v).toLowerCase())?'inbound':'outbound';
const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v+'T00:00:00Z'));
const iso=ms=>Number.isFinite(ms)?new Date(ms).toISOString():null;
const int=(v,fallback)=>Number.isInteger(Number(v))&&Number(v)>0?Number(v):fallback;

export function checkinEligibleBooking(booking) {
 return Boolean(booking?.id && !booking.deleted_at && upper(booking.status)==='TICKETED');
}

export function normalizeCheckinSegments({
 booking,canonical=[],legacy=[],reservations=[],links=[],policies={},now=Date.now()
}={}) {
 if(!checkinEligibleBooking(booking))return [];
 const useCanonical=canonical.length>0;
 const source=(useCanonical?canonical:legacy).map((raw,index)=>{
  const dir=direction(raw.journey_direction||raw.direction||raw.leg);
  const journey=int(raw.journey_index,dir==='inbound'?2:1);
  const order=int(raw.segment_sequence||raw.segment_order,index+1);
  return {raw,index,dir,journey,order};
 }).sort((a,b)=>a.journey-b.journey||a.order-b.order||
   clean(a.raw.departure_date).localeCompare(clean(b.raw.departure_date))||
   clean(a.raw.departure_time||a.raw.departure_time_str).localeCompare(clean(b.raw.departure_time||b.raw.departure_time_str))||
   a.index-b.index);
 if(source.length>100)throw new Error('Too many flight segments to reconcile safely');
 const ranks=new Map();
 const activeReservations=reservations.filter(r=>r.reservation_status==='verified'&&r.confirmation_code);
 const isSingleCarrier=source.length>0&&source.every(({raw})=>
  upper(raw.carrier_code||raw.marketing_carrier_code||booking.airline_code)===
  upper(source[0].raw.carrier_code||source[0].raw.marketing_carrier_code||booking.airline_code));
 return source.slice(0,100).map(({raw,dir,journey})=>{
  const rank=(ranks.get(journey)||0)+1;ranks.set(journey,rank);
  const segmentSlot='journey:'+journey+':leg:'+rank;
  const origin=upper(raw.origin_airport||raw.departure_airport);
  const destination=upper(raw.destination_airport||raw.arrival_airport);
  const date=clean(raw.departure_date);
  const time=clean(raw.departure_time||raw.departure_time_str);
  const zone=airportTimeZone(origin);
  const instant=scheduledInstant(date,time,origin);
  const hours=Number(policies[upper(raw.carrier_code||raw.marketing_carrier_code||booking.airline_code)]);
  const policyHours=Number.isInteger(hours)&&hours>=1&&hours<=72?hours:24;
  const airlineCode=upper(raw.marketing_carrier_code||raw.carrier_code||booking.airline_code);
  const airlineName=clean(raw.carrier_name||raw.airline_name||booking.airline_name||airlineCode);
  const linkedIds=links.filter(l=>l.booking_id===booking.id&&(
   (useCanonical&&l.segment_id===raw.id)||(!useCanonical&&l.flight_id===raw.id)));
  const matches=activeReservations.filter(r=>
   r.booking_id===booking.id &&
   (!airlineCode||r.airline_code===airlineCode) &&
   linkedIds.some(l=>l.reservation_id===r.id));
  const matched=matches.length===1?matches[0]:null;
  const compatible=activeReservations.filter(r=>
   r.booking_id===booking.id&&r.airline_code===airlineCode);
  let pnr=matched?.confirmation_code||null;
  // Only fall back to a booking-level PNR when there is no ambiguous
  // multi-airline reservation mapping, and it belongs to this carrier.
  if(!pnr && activeReservations.length===0 && isSingleCarrier &&
     (!booking.airline_code||upper(booking.airline_code)===airlineCode)) {
   const value=upper(booking.airline_confirmation_number||
      booking.airline_confirmation_code);
   if(/^[A-Z0-9]{5,8}$/.test(value))pnr=value;
  }
  // A single verified airline PNR is safe to use only if no conflicting
  // mapping points this leg elsewhere.
  if(!pnr&&linkedIds.length===0&&activeReservations.length===1&&compatible.length===1)
   pnr=compatible[0].confirmation_code;
  const reason=!origin||!destination?'Missing departure or destination airport':
   !validDate(date)||!time?'Missing departure date or time':
   !zone?'Unknown departure airport timezone':
   instant===null?'Ambiguous or invalid local departure time':
   null;
  const status=reason?'review':instant<=now?'expired':'scheduled';
  const record={
   segment_slot:segmentSlot,source_segment_id:id(raw.id),
   source_kind:useCanonical?'canonical':'legacy',
   passenger_name:clean(booking.passenger_name)||'Passenger not specified',
   booking_reference:clean(booking.confirmation_code)||null,
   airline_name:airlineName||null,airline_code:airlineCode||null,pnr,
   origin_airport:origin||null,destination_airport:destination||null,
   flight_number:clean(raw.flight_number)||null,
   departure_local_date:date||null,departure_local_time:time||null,
   departure_timezone:zone||null,
   departure_at:iso(instant),checkin_opens_at:instant===null?null:iso(instant-policyHours*H),
   checkin_window_hours:policyHours,
   assigned_agent_id:id(booking.assigned_agent_id),team_id:id(booking.team_id),
   status,review_reason:reason
  };
  return {...record,fingerprint:fingerprint(record)};
 });
}
