import {createHash} from 'node:crypto';
import {scheduledInstant,airportTimeZone} from '../../shared/utils/flight-schedule-details.mjs';
import {ordered} from './current.mjs';

function fail(message,status=422){
 throw Object.assign(new Error(message),{status,code:'ITINERARY_VALIDATION'});
}
function instant(s,side,airport){
 const d=String(s[side+'_date']||''),t=String(s[side+'_time']||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(t))fail('Check '+side+' date and time.');
 if(!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)fail('Invalid date.');
 const ms=scheduledInstant(d,t.slice(0,5),airport);
 if(!Number.isFinite(ms))fail('Verify the airport timezone and local time at '+airport+'.');
 return new Date(ms).toISOString();
}
export function prepare(rows,type){
 if(!rows.length||!['ROUND_TRIP','ONE_WAY','MULTI_CITY'].includes(type))fail('A complete itinerary is required.');
 const seen=new Set(),out=[];
 for(const s of ordered(rows)){
  const j=Number(s.journey_index),seq=Number(s.segment_sequence);
  const prev=out.at(-1),same=prev?.journey_index===j;
  if(!Number.isInteger(j)||j!==(same?prev.journey_index:(prev?.journey_index||0)+1)||seq!==(same?prev.segment_sequence+1:1))fail('Missing or repeated journey or segment position.');
  if(!/^[A-Z0-9]{2,3}$/.test(s.carrier_code)||!s.flight_number||!s.origin_airport||!s.destination_airport)fail('Complete carrier, flight number and airports.');
  const dep=instant(s,'departure',s.origin_airport),arr=instant(s,'arrival',s.destination_airport);
  if(same&&prev.destination_airport!==s.origin_airport)fail('Disconnected journey. Use a separate trip for a surface transfer.');
  const id=[s.carrier_code,s.flight_number,s.origin_airport,s.destination_airport,dep].join('|');
  if(seen.has(id))fail('Duplicate flight.');
  seen.add(id);
  if(dep>=arr||(prev&&prev.arrival_at_utc>=dep))fail('Check flight chronology and overnight dates.');
  const row={};
  for(const key of ['carrier_code','flight_number','origin_airport','destination_airport','origin_city','destination_city','departure_date','arrival_date','departure_time','arrival_time','cabin','booking_class','carrier_name','operating_carrier','aircraft','duration','journey_role','journey_direction','provider_segment_ref','baggage_allowance','terminal','layover_duration'])row[key]=String(s[key]??'').trim()||null;
  out.push({...row,stop_count:Number(s.stop_count||0),journey_index:j,segment_sequence:seq,segment_order:out.length+1,trip_type:type,departure_at_utc:dep,arrival_at_utc:arr,departure_timezone:airportTimeZone(s.origin_airport),arrival_timezone:airportTimeZone(s.destination_airport)});
 }
 if(type==='ROUND_TRIP'&&out.at(-1).journey_index!==2)fail('Include the return journey before replacing this itinerary.');
 return out;
}
export async function replace(client,booking,body,segments,type,actor){
 const rows=prepare(segments,type);
 const expected=Number(body.expectedVersion);
 if(!Number.isSafeInteger(expected)||expected<1)fail('Reload this booking before saving.',409);
 const hash=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
 const key=body.idempotencyKey||expected+'-'+hash;
 const commit=()=>client.rpc('ft_replace_booking_itinerary',{p_booking_id:booking.id,p_expected_version:expected,p_key:key,p_rows:rows,p_actor:actor});
 let result;
 for(let attempt=0;attempt<2;attempt++){
  try { result=await commit(); }
  catch { result={error:{code:'NETWORK'}}; }
  if(!result.error || !['NETWORK','timeout','57014','40P01','08006',''].includes(result.error.code))break;
  if(attempt===0)await new Promise(resolve=>setTimeout(resolve,150));
 }
 const {data,error}=result;
 if(error){
  console.error('itinerary.commit.failed',booking.id,error.code);
  if(error.code==='40001')fail('Booking changed. Refresh before saving.',409);
  if(error.code==='P0001')fail('Review linked reservations, duplicates and flight data before replacing.',409);
  fail('Itinerary commit could not be verified. Refresh the booking.',503);
 }
 console.info('itinerary.commit',booking.id,data.revision,hash,rows.length);
 return data;
}
