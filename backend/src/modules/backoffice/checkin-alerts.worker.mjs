import supabase from '../../integrations/supabase/supabase.client.mjs';
import {normalizeCheckinSegments} from './checkin-alerts.normalizer.mjs';

const check=(result,label)=>{
 if(result.error)throw new Error(label+': '+(result.error.code||'database'));
 return result.data;
};
const byBooking=(rows,key='booking_id')=>{
 const map=new Map();
 for(const row of rows||[]) {
  const id=row[key];if(!map.has(id))map.set(id,[]);
  map.get(id).push(row);
 }
 return map;
};

// Process durable dirty-booking entries, not the entire bookings table on every cron tick.
// The database requeues changes while this worker is running, and acknowledgements
// delete only the exact version we reconciled.
export async function reconcileCheckinBookings({limit=75,now=Date.now()}={}) {
 const queue=check(await supabase.from('crm_checkin_dirty_bookings')
  .select('booking_id,touched_at').order('touched_at',{ascending:true})
  .limit(Math.min(150,Math.max(1,limit))),'Read check-in reconciliation queue')||[];
 if(!queue.length)return {queued:0,processed:0,failed:0,review:0};
 const ids=queue.map(row=>row.booking_id);
 const [bookings,canonical,flights,reservations,links,policies]=await Promise.all([
  supabase.from('bookings').select(
   'id,status,deleted_at,passenger_name,confirmation_code,airline_name,airline_code,'+
   'airline_confirmation_number,airline_confirmation_code,supplier_confirmation_code,'+
   'supplier_confirmation,assigned_agent_id,team_id').in('id',ids),
  supabase.from('booking_itinerary_segments').select(
   'id,booking_id,journey_index,journey_direction,direction,segment_sequence,segment_order,'+
   'carrier_name,carrier_code,marketing_carrier_code,flight_number,origin_airport,'+
   'destination_airport,departure_date,departure_time').in('booking_id',ids),
  supabase.from('flights').select(
   'id,booking_id,leg,airline_name,carrier_code,flight_number,departure_airport,'+
   'arrival_airport,departure_date,departure_time_str').in('booking_id',ids),
  supabase.from('booking_airline_reservations').select(
   'id,booking_id,airline_code,confirmation_code,reservation_status').in('booking_id',ids),
  supabase.from('reservation_segments').select(
   'booking_id,reservation_id,flight_id,segment_id').in('booking_id',ids),
  supabase.from('crm_checkin_airline_policies').select('airline_code,window_hours').eq('enabled',true)
 ]);
 const bookingRows=check(bookings,'Read current bookings');
 const segments=byBooking(check(canonical,'Read canonical itinerary'));
 const oldFlights=byBooking(check(flights,'Read legacy flights'));
 const reservationRows=byBooking(check(reservations,'Read airline reservations'));
 const linked=byBooking(check(links,'Read segment-to-reservation mapping'));
 const policyHours=Object.fromEntries((check(policies,'Read airline check-in policies')||[]).map(p=>[p.airline_code,p.window_hours]));
 const bookingById=new Map((bookingRows||[]).map(b=>[b.id,b]));
 let processed=0,failed=0,review=0;
 for(const row of queue){
  try {
   const booking=bookingById.get(row.booking_id);
   const normalized=normalizeCheckinSegments({
    booking,canonical:segments.get(row.booking_id)||[],
    legacy:oldFlights.get(row.booking_id)||[],
    reservations:reservationRows.get(row.booking_id)||[],
    links:linked.get(row.booking_id)||[],policies:policyHours,now
   });
   if(booking?.status==='TICKETED' && !booking.deleted_at && !normalized.length){
    normalized.push({
     segment_slot:'unresolved',source_kind:'unresolved',status:'review',
     passenger_name:booking.passenger_name,booking_reference:booking.confirmation_code,
     assigned_agent_id:booking.assigned_agent_id,team_id:booking.team_id,
     checkin_window_hours:24,review_reason:'No flight segments are available',
     fingerprint:'missing-flight-segments'
    });
   }
   review+=normalized.filter(s=>s.status==='review').length;
   check(await supabase.rpc('ft_reconcile_crm_checkin_booking',{
    p_booking_id:row.booking_id,p_segments:normalized
   }),'Save check-in schedule');
   check(await supabase.rpc('ft_ack_crm_checkin_dirty',{
    p_booking_id:row.booking_id,p_touched_at:row.touched_at
   }),'Acknowledge check-in reconciliation');
   processed++;
  }catch(error){
   failed++;
   console.error('[crm-checkin] Booking reconciliation failed',row.booking_id,error.message);
  }
 }
 return {queued:queue.length,processed,failed,review};
}

export async function runCheckinAlerts() {
 const reconciliation=await reconcileCheckinBookings();
 const emitted=check(await supabase.rpc('ft_emit_due_crm_checkin_notifications',{p_limit:500}),
  'Emit due CRM check-in notifications');
 return {...reconciliation,emitted};
}
