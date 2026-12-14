import { isCalendarDate } from '../../shared/utils/adminBookingRules.mjs';
// Do not guess a year or modify persisted dates. A return flight cannot leave
// before the first outbound departure. Local arrival dates are intentionally
// not used here: a valid flight can cross the international date line.
export function emailReturnDateError(itinerary = {}) {
  const outbound = itinerary.outbound || [];
  const inbound = itinerary.return || [];
  const first = outbound[0]?.departureDate;
  const last = outbound[outbound.length - 1]?.departureDate;
  for (const segment of inbound) {
    const date = segment.departureDate;
    if (isCalendarDate(date) && ((isCalendarDate(first) && date < first) || (isCalendarDate(last) && date < last))) {
      return 'Return flight departs before the outbound itinerary. Verify and save the correct travel year in the booking before sending email.';
    }
  }
  return '';
}
