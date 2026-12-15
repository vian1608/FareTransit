import supabase from '../../integrations/supabase/supabase.client.mjs';

export const BOOKING_OPEN_NOTICE = 'We use email open detection for booking follow-up. Email images may be blocked or preloaded; an open does not prove that a person read the message.';
const kinds = new Set(['booking_request','authorization','final_ticket']);
const site = 'https://www.faretransit.com';

function addTracking(html, token) {
  const notice = '<p style="font-family:Arial,sans-serif;font-size:10px;color:#64748b;line-height:1.5;margin:16px 12px;">'+BOOKING_OPEN_NOTICE+'</p>';
  const pixel = '<img src="'+site+'/api/booking-email-open/'+token+'.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;" />';
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, notice+pixel+'</body>');
  return html+notice+pixel;
}

// Tracking must never cause a previously working booking send to fail.
export async function sendTrackedBookingEmail({bookingId,emailType,recipient,subject,textBody,htmlBody,replyTo,send}) {
  if (!kinds.has(emailType)) throw new Error('Unsupported booking email tracking type');
  let id = null, outgoingHtml = htmlBody;
  try {
    const {data,error}=await supabase.from('booking_email_open_tracking')
      .insert({booking_id:bookingId,email_type:emailType,recipient,status:'pending'})
      .select('id,tracking_token').single();
    if (!error && data?.tracking_token) {
      id=data.id;
      outgoingHtml=addTracking(htmlBody,data.tracking_token);
    }
  } catch { /* Send normally when migration is not deployed. */ }
  try {
    const result=await send({recipients:[recipient],subject,textBody,htmlBody:outgoingHtml,replyTo});
    const providerId=result?.messageId || result?.id || null;
    if (id) {
      try { await supabase.from('booking_email_open_tracking').update({
        provider_message_id:providerId,status:providerId?'sent':'failed',
        sent_at:providerId?new Date().toISOString():null
      }).eq('id',id); } catch { /* Never mask provider outcome. */ }
    }
    return result;
  } catch(error) {
    if (id) {
      try { await supabase.from('booking_email_open_tracking').update({status:'failed'}).eq('id',id); } catch {}
    }
    throw error;
  }
}
