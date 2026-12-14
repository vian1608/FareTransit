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
      if(!Array.isArray(passengerList)||passengerList.length>12||(!draft&&!passengerList.length))fail('Enter between 1 and 12 passengers.');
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
        if(!draft&&(!identity.firstName||!identity.lastName))fail(`${name}: First and last name are required.`);
        if (!draft && category.error) fail(`${name}: ${category.error}`);
        const role = category.role || null;
        const infantType = infantTravelType({ ...p, role });
        if (!draft && role === 'infant' && !['IN_SEAT', 'ON_LAP'].includes(infantType)) fail(`${name}: Select infant in seat or on lap.`);
        return { ...p, ...identity, nationality:String(p.nationality??p.passportCountry??'').trim()||null, dateOfBirth: draft && (!isCalendarDate(p.dateOfBirth) || p.dateOfBirth > todayDate() || p.dateOfBirth < '1900-01-01') ? null : p.dateOfBirth, role, infantType, infant_type: infantType };
      });
      if (!draft) { const issue = lapInfantError(passengerList); if (issue) fail(issue); }
      const requested=payload.primaryPassengerIndex??0;
      const primary=Number.isInteger(requested)&&eligibleNewPrimary(passengerList[requested])?passengerList[requested]:null;
      if(!draft&&!primary)fail('Select a primary passenger aged 18 or older.');
      if(primary)passengerList=[primary,...passengerList.filter(p=>p!==primary)];
      passengerList=passengerList.map((p,i)=>({...p,is_primary:Boolean(primary&&i===0),passenger_sequence:i+1}));
    }
  return { ...payload, passengers: passengerList, primaryPassengerIndex:passengerList.findIndex(p=>p.is_primary) };
}
