const roleOf = p => String(p.role ?? p.passengerType ?? p.passenger_type ?? '').toLowerCase();
export function eligiblePrimaryPassenger(p, today = new Date().toISOString().slice(0, 10)) {
  if (!p || roleOf(p) !== 'adult') return false;
  const dob = p.date_of_birth ?? p.dateOfBirth;
  if (!dob) return true; // Legacy adult records may not yet have a DOB.
  const date = String(dob).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return false;
  const age = Number(today.slice(0,4)) - Number(date.slice(0,4)) - Number(today.slice(5) < date.slice(5));
  return age >= 18;
}
const passengerName = p => [p.first_name ?? p.firstName, p.middle_name ?? p.middleName, p.last_name ?? p.lastName].filter(Boolean).join(' ').trim().toLowerCase();
export function orderedPrimaryPassengers(rows = [], storedName = '') {
  const ordered = [...rows].sort((a,b) => (Number(a.passenger_sequence ?? a.passengerSequence ?? Number.MAX_SAFE_INTEGER) - Number(b.passenger_sequence ?? b.passengerSequence ?? Number.MAX_SAFE_INTEGER)) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
  const eligible = ordered.filter(p => eligiblePrimaryPassenger(p));
  const primary = eligible.find(p => p.is_primary === true || p.isPrimary === true) || eligible.find(p => passengerName(p) === String(storedName || '').trim().toLowerCase()) || eligible[0];
  return (primary ? [primary, ...ordered.filter(p => p !== primary)] : ordered).map((p,index) => ({...p, is_primary: Boolean(primary && index === 0)}));
}

export function resolvePrimaryPassengerName(booking = {}) {
  const rows = [booking.travellers, booking.passengers, booking.traveller_details].find(value => Array.isArray(value) && value.length) || [];
  const stored = String(booking.passenger_name || booking.passengerName || booking.customerName || '').trim();
  const primary = orderedPrimaryPassengers(rows, stored).find(p => p.is_primary);
  const fullName = primary ? [primary.first_name ?? primary.firstName, primary.middle_name ?? primary.middleName, primary.last_name ?? primary.lastName].filter(Boolean).join(' ').trim() : '';
  return fullName || (rows.length ? '' : stored) || 'Valued Passenger';
}

export function crmPassengerAge(dob, today = new Date().toISOString().slice(0, 10)) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const parsed = new Date(dob + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== dob || dob > today) return null;
  return Number(today.slice(0,4)) - Number(dob.slice(0,4)) - Number(today.slice(5) < dob.slice(5));
}
export function normalizeAdminPassengers(rows, requestedIndex, isDraft = false) {
  const invalid = message => { const error = new Error(message); error.code = 'INVALID_CRM_PASSENGERS'; error.statusCode = 400; error.expose = true; throw error; };
  if (!Array.isArray(rows) || rows.length > 12 || (!isDraft && !rows.length)) invalid('Enter between 1 and 12 passengers.');
  const normalized = rows.map((row, i) => {
    const p = {...row, firstName: String(row.firstName || '').trim(), lastName: String(row.lastName || '').trim(), role: String(row.role || '').toLowerCase(), nationality: String(row.nationality ?? row.passportCountry ?? '').trim() || null};
    const age = crmPassengerAge(p.dateOfBirth);
    if (!['adult','child','infant'].includes(p.role)) invalid('Select passenger type for passenger ' + (i+1));
    if ((!isDraft || p.dateOfBirth) && age === null) invalid('Enter a valid date of birth for passenger ' + (i+1));
    if (age !== null && (p.role === 'infant' ? age >= 2 : p.role === 'child' ? age < 2 || age >= 18 : age < 18)) invalid('Passenger type does not match the current age for passenger ' + (i+1));
    if (!isDraft && (!p.firstName || !p.lastName)) invalid('First and last name are required for every passenger.');
    return p;
  });
  const index = requestedIndex === undefined ? normalized.findIndex(p => eligiblePrimaryPassenger(p)) : requestedIndex;
  if (!Number.isInteger(index) || !eligiblePrimaryPassenger(normalized[index])) {
    if (!isDraft) invalid('Select an eligible adult as primary passenger.');
    return normalized.map(p => ({...p, is_primary:false}));
  }
  return [normalized[index], ...normalized.filter((_, i) => i !== index)].map((p,i) => ({...p,is_primary:i===0}));
}
