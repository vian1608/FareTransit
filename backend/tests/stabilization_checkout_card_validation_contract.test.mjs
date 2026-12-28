import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
 detectCardBrand, isCompleteCardNumber, isValidSecurityCode, passesLuhn,
} from '../../frontend/src/features/bookings/components/cardNetworkRules.mjs';

const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=filename=>fs.readFileSync(path.join(repoRoot,filename),'utf8');
const paymentEntry=read('frontend/src/features/bookings/components/PaymentCardEntry.js');
const bookingPage=read('frontend/src/features/bookings/pages/BookingPageV3.js');
const billingStep=read('frontend/src/features/bookings/steps/PaymentBillingStep.js');

for(const [network,pan,cvv] of [
 ['Visa','4111111111111111','123'],['Mastercard','5555555555554444','123'],
 ['American Express','378282246310005','1234'],['Discover','6011111111111117','123'],
 ['JCB','3530111333300000','123'],['Diners Club','30569309025904','123']
]) {
 assert.equal(detectCardBrand(pan),network);
 assert.equal(isCompleteCardNumber(pan),true,network);
 assert.equal(passesLuhn(pan),true,network);
 assert.equal(isValidSecurityCode(cvv,network),true,network);
}
assert.equal(isCompleteCardNumber('4111111111111112'),false,'Luhn-invalid PAN rejected');
assert.equal(isValidSecurityCode('123','American Express'),false);
assert.match(paymentEntry,/maxLength=\{23\}/);
assert.match(paymentEntry,/getMaskedMetadata/);
assert.match(paymentEntry,/cardNumberValid/);
assert.match(paymentEntry,/isValidSecurityCode/);
assert.doesNotMatch(paymentEntry,/sessionStorage|localStorage|bookingAPI\.create/);
assert.doesNotMatch(bookingPage,/cardNumber\s*:/);
assert.doesNotMatch(bookingPage,/securityCode\s*:/);
assert.match(bookingPage,/cardLast4:\s*card\.last4/);
assert.match(bookingPage,/getMaskedMetadata/);
assert.match(billingStep,/PaymentCardEntry/);
assert.match(billingStep,/Complete Secure Booking/);
assert.doesNotMatch(billingStep,/Payment arranged after confirmation/);
console.log('Format-aware card validation and masked-only checkout contract passed.');
