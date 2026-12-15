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
    // Final tickets created in the separate E-Ticket Generator have their own
    // first-party delivery activity. Show it here without duplicating tracking.
    if (process.env.INDEPENDENT_TICKETS_ENABLED === 'true' && process.env.INDEPENDENT_TICKET_PERSISTENCE_ENABLED === 'true') {
      try {
        const linked=await supabase.from('independent_tickets').select('id')
          .eq('source_booking_id',booking.id).order('updated_at',{ascending:false}).limit(25);
        if (!linked.error && linked.data?.length) {
          const ids=linked.data.map(item=>item.id);
          const activity=await supabase.from('independent_ticket_activity')
            .select('id,ticket_id,status,provider_id,recipient,created_at,sent_at,delivered_at,first_open_at,last_open_at,open_count,open_tracking_available,provider_status')
            .in('ticket_id',ids).order('created_at',{ascending:false}).limit(100);
          if (!activity.error && activity.data?.length) {
            const latest=activity.data.find(row=>String(row.recipient||'').toLowerCase()===String(booking.email||'').toLowerCase()) || activity.data[0];
            const prior=data?.find(row=>row.email_type==='final_ticket');
            if (!prior || new Date(latest.created_at)>new Date(prior.created_at)) {
              result.final_ticket={
                id:latest.id,source:'independent',providerId:latest.provider_id,recipient:latest.recipient,
                status:latest.status,sentAt:latest.sent_at,deliveredAt:latest.delivered_at,
                firstOpenAt:latest.first_open_at,lastOpenAt:latest.last_open_at,
                openCount:latest.open_count,trackingEnabled:latest.open_tracking_available,
                deliveryEvent:latest.provider_status
              };
            }
          }
        }
      } catch { /* Preserve legacy booking email tracking when ticket history is unavailable. */ }
    }
    return res.json({success:true,data:result});
  } catch(error) {next(error);}
}
