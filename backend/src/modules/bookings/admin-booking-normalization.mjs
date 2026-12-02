import { bookingSegments, categoryForTrip, itineraryDateError, isCalendarDate } from '../../shared/utils/adminBookingRules.mjs';

// Called only by the authenticated admin controller, before any service wrapper.
// Public checkout keeps its selected fare-category contract.
export function normalizeAdminBookingPayload(payload) {
  const segments = bookingSegments(payload.flight || {});
  let passengerList = Array.isArray(payload.passengers) ? payload.passengers : JSON.parse(payload.passengers || '[]');
    {
      const draft = payload.actionType === 'create_draft';
      const fail = message => { const error = new Error(message); error.statusCode = 400; error.code = 'INVALID_ADMIN_BOOKING'; error.expose = true; throw error; };
      if (!draft) {
        const issue = itineraryDateError(segments);
        if (issue) fail(issue);
        const type = String(payload.flight?.tripType || '').toLowerCase().replace(/_/g, '-');
        if (type === 'multi-city') fail('Multi-city booking creation requires a separate itinerary persistence workflow; no booking was created.');
        if (type === 'round-trip' && (!payload.flight?.outbound?.length || !payload.flight?.return?.length)) fail('A round-trip booking requires outbound and return flight segments.');
      }
      passengerList = passengerList.map((p, index) => {
        const category = categoryForTrip(p.dateOfBirth, segments);
        const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || `Passenger #${index + 1}`;
        if (!draft && category.error) fail(`${name}: ${category.error}`);
        const role = category.role || null;
        const infantType = role === 'infant' ? String(p.infantType || p.infant_type || '').toUpperCase() : null;
        if (!draft && role === 'infant' && !['IN_SEAT', 'ON_LAP'].includes(infantType)) fail(`${name}: Select infant in seat or on lap.`);
        return { ...p, dateOfBirth: draft && !isCalendarDate(p.dateOfBirth) ? null : p.dateOfBirth, role, infantType, infant_type: infantType };
      });
    }
  return { ...payload, passengers: passengerList };
}
