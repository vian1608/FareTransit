import {createHash} from 'node:crypto';
import {scheduledInstant} from '../../shared/utils/flight-schedule-details.mjs';

const journey = s => Number(s.journey_index || (['return','inbound'].includes(String(s.leg || s.journey_direction || s.direction).toLowerCase()) ? 2 : 1));
const instant = s => scheduledInstant(s.departure_date,s.departure_time || s.departure_time_str,s.origin_airport || s.departure_airport);
export function ordered(rows, legacy=false) {
  const groups = new Map();
  for (const row of rows) {
    const key = journey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.keys()].sort((a,b)=>a-b).flatMap(key=>{
    const group = groups.get(key);
    const times = group.map(instant);
    const chronological = times.every(Number.isFinite) && new Set(times).size===group.length;
    const positions = group.map(s=>Number(s.segment_sequence));
    const usable = !legacy && positions.every(n=>Number.isInteger(n)&&n>0) && new Set(positions).size===group.length;
    const sorted = group.map((s,i)=>({s,rank:usable?positions[i]:chronological?times[i]:Number(s.segment_order||0)}))
      .sort((a,b)=>a.rank-b.rank || String(a.s.id).localeCompare(String(b.s.id))).map(x=>x.s);
    return sorted;
  });
}
export function itineraryHash(rows) {
  const fields=['journey_index','journey_direction','segment_sequence','carrier_code','flight_number','origin_airport','destination_airport','departure_date','departure_time','arrival_date','arrival_time','operating_carrier','cabin','booking_class'];
  return createHash('sha256').update(JSON.stringify(ordered(rows).map(s=>fields.map(k=>String(s[k]??'').trim().toUpperCase())))).digest('hex');
}

// Keep admin and email reads on the same projection, even on older installations.
export async function readSegments(client,bookingId,columns) {
  const query = fields => client().select(fields).eq('booking_id',bookingId);
  let result = await query(columns).order('journey_index').order('segment_sequence').order('id');
  if (['42703','PGRST204'].includes(result.error?.code)) {
    const minimal = columns.split(',').filter(k=>!['operating_carrier','marketing_carrier_code','duration','layover_duration','aircraft','arrival_next_day'].includes(k));
    result = await query(minimal.join(',')).order('journey_index').order('segment_sequence').order('id');
  }
  if(result.error) {
    console.error('itinerary.read.failed',result.error.code);
    throw new Error('Current itinerary unavailable. Please retry.');
  }
  return ordered(result.data || []);
}
