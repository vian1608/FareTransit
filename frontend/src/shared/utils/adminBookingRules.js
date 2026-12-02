// Calendar-only booking rules. Frontend and backend copies must remain identical.
export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function todayDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
export function passengerCategory(dob, departureDate, today = todayDate()) {
  if (!isCalendarDate(dob) || dob < '1900-01-01' || dob > today) return null;
  const reference = departureDate || today;
  if (!isCalendarDate(reference) || reference < dob) return null;
  let age = Number(reference.slice(0, 4)) - Number(dob.slice(0, 4));
  if (reference.slice(5) < dob.slice(5)) age--;
  return { age, role: age < 2 ? 'infant' : age < 12 ? 'child' : 'adult' };
}
export const departureOf = s => s?.departure_date || s?.departureDate || s?.departure?.date || '';
export const arrivalOf = s => s?.arrival_date || s?.arrivalDate || s?.arrival?.date || '';
export function bookingSegments(flight = {}) {
  const out = Array.isArray(flight.outbound) ? flight.outbound : [];
  const ret = Array.isArray(flight.return) ? flight.return : [];
  const multi = Array.isArray(flight.multiCity) ? flight.multiCity.flatMap(j => Array.isArray(j.segments) ? j.segments : [j]) : [];
  return [...out, ...ret, ...multi];
}
export function itineraryDateError(segments = []) {
  for (let i = 0; i < segments.length; i++) {
    const departure = departureOf(segments[i]);
    const arrival = arrivalOf(segments[i]);
    if (!isCalendarDate(departure)) return 'Segment ' + (i + 1) + ': enter a valid departure date.';
    if (arrival && !isCalendarDate(arrival)) return 'Segment ' + (i + 1) + ': enter a valid arrival date.';
    if (i > 0) {
      const previous = segments[i - 1];
      const priorArrival = arrivalOf(previous);
      const destination = previous.destination_airport || previous.destinationAirport || previous.arrivalAirport || '';
      const origin = segments[i].origin_airport || segments[i].originAirport || segments[i].departureAirport || '';
      if (departure < departureOf(previous) || (destination && destination === origin && priorArrival && departure < priorArrival)) {
        return 'Segment ' + (i + 1) + ' departs before the previous flight. Check the travel year and dates (a January return after December is usually in the next year).';
      }
    }
  }
  return '';
}
export function categoryForTrip(dob, segments, today = todayDate()) {
  const dates = segments.map(departureOf).filter(Boolean);
  const category = passengerCategory(dob, dates[0] || '', today);
  if (!category) return { error: 'Enter a valid date of birth before the travel date.' };
  if (dates.some(date => passengerCategory(dob, date, today)?.role !== category.role)) {
    return { ...category, error: 'Passenger crosses an airline age-category boundary during this trip. Verify the fare and passenger type with the airline before creating the booking.' };
  }
  return category;
}
export function rolloverYear(previousDate, candidateDate, yearless, allowRollover) {
  if (yearless && allowRollover && previousDate.slice(5, 7) === '12' && candidateDate.slice(5, 7) === '01' && candidateDate < previousDate) {
    return Number(previousDate.slice(0, 4)) + 1;
  }
  return null;
}
