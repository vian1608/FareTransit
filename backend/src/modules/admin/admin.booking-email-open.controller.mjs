import supabase from '../../integrations/supabase/supabase.client.mjs';
import bookingRepository from '../bookings/booking.repository.mjs';

// Admin-only. Never expose the opaque tracking token or customer behavior metadata.
export async function getBookingEmailOpenStatus(req,res,next) {
  try {
    res.set('Cache-Control','no-store');
    const booking=await bookingRepository.getCompleteBookingById(req.params.id);
    if (!booking?.id) return res.status(404).json({success:false,error:{message:'Booking not found.'}});
    const {data,error}=await supabase.from('booking_email_open_tracking')
      .select('id,email_type,provider_message_id,status,created_at,sent_at,delivered_at,first_open_at,last_open_at,open_count,last_delivery_event')
      .eq('booking_id',booking.id).order('created_at',{ascending:false}).limit(100);
    if (error) {
      return res.status(503).json({success:false,error:{message:'Email open tracking is unavailable. Apply migration 166.'}});
    }
    const result={};
    for (const row of data || []) {
      if (result[row.email_type]) continue; // Most recent resend of each type wins.
      result[row.email_type]={
        id:row.id,
        providerId:row.provider_message_id,
        status:row.status,
        sentAt:row.sent_at,
        deliveredAt:row.delivered_at,
        firstOpenAt:row.first_open_at,
        lastOpenAt:row.last_open_at,
        openCount:row.open_count,
        deliveryEvent:row.last_delivery_event
      };
    }
    return res.json({success:true,data:result});
  } catch(error) {next(error);}
}
