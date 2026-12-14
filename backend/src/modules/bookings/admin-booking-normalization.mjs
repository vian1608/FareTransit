import { infantTravelType, lapInfantError } from '../../shared/utils/passengerManifest.mjs';
import { bookingSegments, categoryForTrip, itineraryDateError, isCalendarDate, fullPassengerName, eligibleNewPrimary, todayDate } from '../../shared/utils/adminBookingRules.mjs';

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
        const identity = { firstName: String(p.firstName ?? p.first_name ?? '').trim(), middleName: String(p.middleName ?? p.middle_name ?? '').trim() || null, lastName: String(p.lastName ?? p.last_name ?? '').trim() };
        const name = fullPassengerName(identity) || `Passenger #${index + 1}`;
        if (Object.values(identity).some(value => value && value.length > 80)) fail(`${name}: Name fields must be 80 characters or fewer.`);
        if (!draft && category.error) fail(`${name}: ${category.error}`);
        const role = category.role || null;
        const infantType = infantTravelType({ ...p, role });
        if (!draft && role === 'infant' && !['IN_SEAT', 'ON_LAP'].includes(infantType)) fail(`${name}: Select infant in seat or on lap.`);
        return { ...p, ...identity, dateOfBirth: draft && (!isCalendarDate(p.dateOfBirth) || p.dateOfBirth > todayDate() || p.dateOfBirth < '1900-01-01') ? null : p.dateOfBirth, role, infantType, infant_type: infantType };
      });
      if (!draft) { const issue = lapInfantError(passengerList); if (issue) fail(issue); }
      if (!draft && !eligibleNewPrimary(passengerList[0])) fail('Select a primary passenger aged 18 or older.');
    }
  return { ...payload, passengers: passengerList };
}
