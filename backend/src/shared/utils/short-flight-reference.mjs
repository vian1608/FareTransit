export const isShortFlightReference = value => /^FT[0-9]{4}$/i.test(String(value ?? '').trim());
export const isUuidReference = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value ?? '').trim());
export const shortFlightReferencesEnabled = () => process.env.SHORT_FLIGHT_REFERENCES_ENABLED === 'true';
// Four-digit references are display identifiers, never public access credentials.
export function publicBookingLookupUrl(booking = {}, reference = booking.confirmation_code || booking.confirmationCode) {
 const origin='https://www.faretransit.com';
 if(isShortFlightReference(reference)) {
   const id=booking.id || booking.bookingId || booking.booking_id;
   return isUuidReference(id) ? origin+'/reservation/'+encodeURIComponent(id) : origin+'/my-bookings';
 }
 return origin+'/my-bookings?code='+encodeURIComponent(String(reference || ''));
}
