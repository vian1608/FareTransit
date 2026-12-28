// Format recognition is not payment-network approval or provider tokenization.
// Raw PAN and CVV must never enter storage, API requests, logs or analytics.
export const CARD_NUMBER_DIGITS = 19;
export const digitsOnly = value => String(value || '').replace(/\D/g, '');

export function detectCardBrand(value) {
  const digits = digitsOnly(value);
  if(!digits)return '';
  if(/^3[47]/.test(digits))return 'American Express';
  if(/^3(0[0-5]|[68])/.test(digits))return 'Diners Club';
  if (/^(?:2131|1800)/.test(digits)) return 'JCB';
  if (/^35/.test(digits)) {
    if (digits.length < 4) return 'JCB';
    const prefix = Number(digits.slice(0, 4));
    if (prefix >= 3528 && prefix <= 3589) return 'JCB';
  }
  if(/^4/.test(digits))return 'Visa';
  const prefix=Number(digits.slice(0,4));
  if(/^5[1-5]/.test(digits) || (digits.length>=4 && prefix>=2221 && prefix<=2720))return 'Mastercard';
  if(/^(?:6011|65|64[4-9])/.test(digits))return 'Discover';
  if(/^622/.test(digits)) {
    if (digits.length < 6) return 'Discover';
    const range = Number(digits.slice(0,6));
    if (range >= 622126 && range <= 622925) return 'Discover';
  }
  return digits.length>=6 ? 'Unsupported network' : '';
}

export function acceptedLengths(brand) {
  switch(brand) {
    case 'American Express':return [15];
    case 'Diners Club':return [14,16];
    case 'Mastercard':return [16];
    case 'Visa':return [13,16,19];
    case 'Discover':return [16,19];
    case 'JCB':return [16,17,18,19];
    default:return [];
  }
}

export function maxCardDigits(brand) {
  const lengths = acceptedLengths(brand);
  return lengths.length ? Math.max(...lengths) : CARD_NUMBER_DIGITS;
}

export function passesLuhn(value) {
  const digits=digitsOnly(value);
  if(!digits)return false;
  let sum=0,doubled=false;
  for(let i=digits.length-1;i>=0;i--){
    let digit=Number(digits[i]);
    if(doubled){digit*=2;if(digit>9)digit-=9;}
    sum+=digit;doubled=!doubled;
  }
  return sum%10===0;
}

export function isCompleteCardNumber(value) {
  const digits=digitsOnly(value),brand=detectCardBrand(digits);
  return acceptedLengths(brand).includes(digits.length) && passesLuhn(digits);
}

export function isValidSecurityCode(value,brand) {
  const digits=digitsOnly(value);
  return brand==='American Express'?/^\d{4}$/.test(digits):/^\d{3}$/.test(digits);
}

export function formatCardNumber(value) {
  const digits=digitsOnly(value).slice(0,CARD_NUMBER_DIGITS);
  const brand=detectCardBrand(digits);
  if(brand==='American Express'){
    return [digits.slice(0,4),digits.slice(4,10),digits.slice(10,15)].filter(Boolean).join(' ');
  }
  return digits.replace(/(.{4})/g,'$1 ').trim();
}
