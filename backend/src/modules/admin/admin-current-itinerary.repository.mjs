import {readSegments} from '../itineraries/current.mjs';
import supabase from '../../integrations/supabase/supabase.client.mjs';

const COLUMNS = 'id,booking_id,trip_type,direction,journey_direction,journey_index,journey_role,segment_sequence,segment_order,carrier_name,carrier_code,marketing_carrier_code,operating_carrier,flight_number,origin_airport,origin_city,destination_airport,destination_city,departure_date,departure_time,arrival_date,arrival_time,arrival_next_day,cabin,booking_class,terminal,baggage_allowance,aircraft,layover_duration,duration,stop_count,created_at,updated_at';

export const adminCurrentItineraryRepository = {
  getByBookingId: async bookingId => {
    if (!bookingId) return [];
    return readSegments(() => supabase.from('booking_itinerary_segments'),bookingId,COLUMNS);
  }
};

export default adminCurrentItineraryRepository;
