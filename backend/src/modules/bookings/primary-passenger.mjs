const roleOf = p => String(p.role ?? p.passengerType ?? p.passenger_type ?? '').toLowerCase();
export function eligiblePrimaryPassenger(p, today = new Date().toISOString().slice(0, 10)) {
  if (!p || roleOf(p) !== 'adult') return false;
  const dob = p.date_of_birth ?? p.dateOfBirth;
  if (!dob) return true; // Legacy adult records may not yet have a DOB.
  const date = String(dob).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date<'1900-01-01') return false;
  const parsed=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return false;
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
