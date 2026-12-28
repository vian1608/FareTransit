/**
 * Shared Validation Utilities for FareTransit
 * Used across Mobile, Tablet, and Desktop frontend forms & backend validation.
 */

export function validatePostalCode(postalCode = '', country = 'United States') {
  const code = String(postalCode || '').trim();
  const cName = String(country || '').trim().toLowerCase();

  if (!code) {
    return { valid: false, message: 'Postal or ZIP code is required.' };
  }

  // United States
  if (cName === 'united states' || cName === 'us' || cName === 'usa') {
    const isUsZip = /^\d{5}(-\d{4})?$/.test(code);
    if (!isUsZip) {
      return {
        valid: false,
        message: 'Enter a valid US ZIP code, such as 14214 or 14214-1234.'
      };
    }
    return { valid: true };
  }

  // Canada
  if (cName === 'canada' || cName === 'ca') {
    const isCaPostal = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(code);
    if (!isCaPostal) {
      return {
        valid: false,
        message: 'Enter a valid Canadian postal code, such as M5V 2T6.'
      };
    }
    return { valid: true };
  }

  // United Kingdom & Other Countries
  const isGeneralPostal = /^[A-Za-z0-9\s-]{2,12}$/.test(code);
  if (!isGeneralPostal) {
    return {
      valid: false,
      message: 'Enter a valid postal code (2–12 letters, numbers, or hyphens).'
    };
  }

  return { valid: true };
}

export function validatePassportNumber(passportNumber = '') {
  const clean = String(passportNumber || '').trim().toUpperCase();
  if (!clean) {
    return { valid: true }; // Passport may be optional for domestic flights
  }

  const isValid = /^[A-Z0-9]{5,20}$/.test(clean);
  if (!isValid) {
    return {
      valid: false,
      message: 'Enter a valid passport number using 5–20 letters or numbers.'
    };
  }

  return { valid: true, value: clean };
}

/**
 * Fare classes used by the active adult/child/infant search contract.
 * A supplier may override these at pricing/revalidation, in which case
 * the checkout must reprice instead of silently changing passenger types.
 */
export const PASSENGER_AGE_BANDS = Object.freeze({
  adultMin: 12, childMin: 2, childMax: 11, infantMax: 1
});

export function normalizeLegalName(value) {
  return String(value ?? '').trim().replace(/\s+/gu, ' ');
}

/** Accept Unicode legal letters/combining marks; reject digits, controls, emoji and punctuation noise. */
export function validateLegalName(value, {required = true, field = 'Name'} = {}) {
  const name = normalizeLegalName(value);
  if (!name) return required ? {valid:false,message:`${field} is required.`} : {valid:true,value:''};
  if (Array.from(name).length > 70)
    return {valid:false,message:`${field} must be 70 characters or fewer.`};
  if (!/^[\p{L}\p{M}]+(?:[ '\u2019\u2010\u2011-][\p{L}\p{M}]+)*$/u.test(name) ||
      /[\p{Cc}\p{Cf}\p{N}\p{Extended_Pictographic}]/u.test(name))
    return {valid:false,message:`${field} must contain valid letters only, with spaces, apostrophes or hyphens where needed.`};
  return {valid:true,value:name};
}

function parseCalendarDate(value) {
  const source = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(source)) return null;
  const date = new Date(source + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === source ? date : null;
}

export function ageOnTravelDate(dobString, travelDateString) {
  const dob=parseCalendarDate(dobString), date=parseCalendarDate(travelDateString);
  if (!dob || !date || date < dob) return null;
  let age=date.getUTCFullYear()-dob.getUTCFullYear();
  const month=date.getUTCMonth()-dob.getUTCMonth();
  if(month<0 || (month===0 && date.getUTCDate()<dob.getUTCDate())) age--;
  return age;
}

export function validateDateOfBirth(dobString = '', role = 'adult', departureDateString = '', returnDateString = '') {
  if (!dobString) return {valid:false,message:'Date of birth is required.'};
  const dob=parseCalendarDate(dobString);
  if(!dob) return {valid:false,message:'Enter a valid calendar date of birth.'};
  const today=new Date().toISOString().slice(0,10);
  if(dobString>today) return {valid:false,message:'Date of birth cannot be in the future.'};
  const departure=/^\d{4}-\d{2}-\d{2}$/.test(departureDateString)
    ? departureDateString : today;
  const age=ageOnTravelDate(dobString,departure);
  if(age===null) return {valid:false,message:'Date of birth must be on or before departure.'};
  const type=String(role||'adult').toLowerCase();
  const category=value=>value<2?'infant':value<12?'child':'adult';
  const expected=type.includes('infant')?'infant':type;
  if(category(age)!==expected) {
    const name=expected==='adult'?'Adults must be 12 or older'
      : expected==='child'?'Children must be ages 2–11'
      : 'Infants must be younger than 2';
    return {valid:false,age,message:`${name} on the outbound travel date. Update traveler type and reprice the itinerary.`};
  }
  if(returnDateString && parseCalendarDate(returnDateString)) {
    const returnAge=ageOnTravelDate(dobString,returnDateString);
    if(returnAge!==null && category(returnAge)!==category(age)) {
      return {valid:false,age,returnAge,message:'This traveler changes fare age category between outbound and return. Reprice with the airline or contact support before submitting.'};
    }
  }
  return {valid:true,age};
}

export function validatePassportExpiry(expiryString = '', departureDateString = '') {
  if (!expiryString) return { valid: true };

  const expDate = new Date(expiryString);
  if (isNaN(expDate.getTime())) {
    return { valid: false, message: 'Enter a valid passport expiration date.' };
  }

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const depDate = departureDateString ? new Date(departureDateString) : now;
  const refDate = isNaN(depDate.getTime()) ? now : depDate;

  if (expDate <= refDate) {
    return {
      valid: false,
      message: 'Passport must remain valid through the selected travel date.'
    };
  }

  return { valid: true };
}
