import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/**
 * Shared checkout/contact phone validation. Never require SMS verification.
 * A fully international number is authoritative; otherwise use the caller's
 * selected country, then persist a single E.164 value.
 */
const ISO = {
  'united states': 'US', usa: 'US', us: 'US', canada: 'CA', ca: 'CA',
  india: 'IN', in: 'IN', 'united kingdom': 'GB', uk: 'GB', gb: 'GB',
  australia: 'AU', au: 'AU'
};

export function validateContactPhone(value, country = 'US') {
  const raw = String(value ?? '').trim();
  if (!raw || !/^[+\d\s().-]+$/.test(raw) || /\+.*\+/.test(raw))
    return { valid:false, message:'Enter a valid international contact phone number.' };
  const defaultCountry = ISO[String(country || '').trim().toLowerCase()] ||
    (String(country || '').length === 2 ? String(country).toUpperCase() : undefined);
  try {
    const phone = parsePhoneNumberFromString(raw, defaultCountry);
    if (!phone || !phone.isValid())
      return {valid:false,message:defaultCountry==='US' || defaultCountry==='CA'
        ? 'Please enter a valid 10-digit US or Canadian phone number.'
        : 'Please enter a complete, valid phone number for the selected country.'};
    return {valid:true,e164:phone.number,country:phone.country || defaultCountry};
  } catch {
    return {valid:false,message:'Please enter a complete, valid phone number for the selected country.'};
  }
}
