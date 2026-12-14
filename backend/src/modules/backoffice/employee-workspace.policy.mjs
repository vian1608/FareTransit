export const employeeWorkspaceEnabled = () => process.env.EMPLOYEE_WORKSPACE_ENABLED === 'true';
export const employeeOnboardingEnabled = () => employeeWorkspaceEnabled() && process.env.EMPLOYEE_ONBOARDING_ENABLED === 'true';
export const isPilotRole = role => ['employee_pilot_agent','employee_pilot_support','employee_pilot_manager'].includes(role);
export const TYPES = Object.freeze({FLIGHT:'bookings.flights.view',HOTEL:'bookings.hotels.view',CAR:'bookings.cars.view'});
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isOwner = p => p?.legacyOwner === true || p?.role === 'owner';
export const scopeFor = (p, key) => isOwner(p) ? 'ALL' : p?.permissions?.includes(key) && ['OWN','TEAM','ALL'].includes(p.permissionScopes?.[key]) ? p.permissionScopes[key] : null;
export function inScope(profile, row, scope) {
  if (!profile || !row || !scope) return false;
  if (isOwner(profile)) return true;
  if (scope === 'ALL') return true;
  if (scope === 'OWN') return !!profile.id && row.assigned_agent_id === profile.id;
  if (scope === 'TEAM') return !!profile.team?.id && row.team_id === profile.team.id;
  return false;
}
export const exactReference = value => typeof value === 'string' && /^[A-Z0-9-]{3,80}$/.test(value.trim().toUpperCase()) ? value.trim().toUpperCase() : null;
export function safeNote(value) {
  if (typeof value !== 'string') return null;
  const note=value.trim();
  // Guard against common payment-card/credential disclosure. Notes are plain text.
  if (!note || note.length > 2000 || /(?:\d[ -]?){13,19}/.test(note) || /\b(?:cvv|cvc|card number|password|api key|security code)\s*[:=]/i.test(note)) return null;
  return note;
}
export function safeBookingSummary(row, restricted = false) {
  const result = {id:row.id,reference:row.reference,serviceType:row.service_type,status:row.status,origin:row.origin,destination:row.destination,travelAt:row.travel_at,assignedAgentId:row.assigned_agent_id,teamId:row.team_id};
  if (!restricted) Object.assign(result,{customerName:row.customer_name,total:row.total_amount,currency:row.currency,paymentStatus:row.payment_status,authorizationStatus:row.authorization_status});
  return result;
}
// Employee pilot is an isolated allowlist, not a grant to legacy admin routes.
export function employeePilotPath(url) {
  const path=String(url || '').split('?')[0];
  return /^\/api\/backoffice\/(?:me\/?|employee-workspace(?:\/[a-z-]+)?\/?)$/.test(path);
}

// Explicit allowlist for a draft intake; client cannot set owner, price, status, payment or email delivery.
export function normalizeFlightDraft(input = {}, today = new Date().toISOString().slice(0,10)) {
 const str=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
 const firstName=str(input.firstName,80),middleName=str(input.middleName,80),lastName=str(input.lastName,80),email=str(input.email,200).toLowerCase(),phone=str(input.phone,35),dob=str(input.dateOfBirth,10);
 if(!firstName||!lastName||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!(/^\+?[0-9 ().-]{7,35}$/.test(phone))||!UUID.test(String(input.requestId||'')))return null;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dob)||dob<'1900-01-01'||dob>today)return null;
 const date=new Date(dob+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==dob)return null;
 const age=Number(today.slice(0,4))-Number(dob.slice(0,4))-(today.slice(5)<dob.slice(5)?1:0);
 if(age<18)return null;
 return {firstName,middleName:middleName||null,lastName,email,phone,dateOfBirth:dob,requestId:input.requestId};
}
