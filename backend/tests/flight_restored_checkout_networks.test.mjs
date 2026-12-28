import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCardBrand, acceptedLengths, maxCardDigits, passesLuhn, isCompleteCardNumber, isValidSecurityCode } from '../../frontend/src/features/bookings/components/cardNetworkRules.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

// Deterministic fake card numbers, not live card credentials.
function syntheticNumber(prefix,length){
  const stem=prefix+'0'.repeat(length-prefix.length-1);
  for(let digit=0;digit<=9;digit++){
    const value=stem+digit;
    if(passesLuhn(value))return value;
  }
  throw Error('Could not generate synthetic Luhn fixture');
}

test('six supported networks accept network-specific lengths and reject overlong numbers',()=>{
  for(const [brand,prefix,lengths] of [
    ['Visa','4',[13,16,19]],
    ['Mastercard','51',[16]],
    ['Mastercard','2221',[16]],
    ['American Express','37',[15]],
    ['Discover','6011',[16,19]],
    ['Discover','622126',[16]],
    ['JCB','3528',[16,17,18,19]],
    ['Diners Club','305',[14,16]],
  ]){
    assert.deepEqual(acceptedLengths(brand).includes(lengths[0]),true);
    assert.equal(maxCardDigits(brand),Math.max(...acceptedLengths(brand)),brand);
    for(const length of lengths){
      const pan=syntheticNumber(prefix,length);
      assert.equal(detectCardBrand(pan),brand,brand+' IIN');
      assert.equal(isCompleteCardNumber(pan),true,brand+' '+length);
      assert.equal(isCompleteCardNumber(pan+'0'),false,'overlong '+brand);
    }
  }
  assert.equal(detectCardBrand(syntheticNumber('622000',16)),'Unsupported network');
  assert.equal(isCompleteCardNumber('4111111111111112'),false);
  assert.equal(isValidSecurityCode('1234','American Express'),true);
  assert.equal(isValidSecurityCode('123','American Express'),false);
  assert.equal(isValidSecurityCode('123','Visa'),true);
  assert.equal(isValidSecurityCode('1234','Visa'),false);
});

test('restored customer UI and React voucher share price state, no credential serialization',()=>{
  const payment=read('frontend/src/features/bookings/steps/PaymentBillingStep.js');
  const card=read('frontend/src/features/bookings/components/PaymentCardEntry.js');
  const booking=read('frontend/src/features/bookings/pages/BookingPageV3.js');
  const voucher=read('frontend/src/features/bookings/vouchers/CheckoutVoucherSection.js');
  const wrapper=read('frontend/src/features/bookings/vouchers/BookingVoucherPage.js');
  const journey=read('frontend/src/features/journey/TokenizedJourneyRoutes.js');
  for(const label of ['Add New Credit or Debit Card','PaymentCardEntry','CheckoutVoucherSection','Complete Secure Booking','Reservation total','Terms of Service','Privacy Policy']){
    assert.ok(payment.includes(label),'Missing original checkout element: '+label);
  }
  assert.match(payment,/appliedVoucher\?\.appliedDiscount/);
  assert.match(booking,/voucherContext=\{voucherContext\}/);
  assert.match(booking,/voucher_code: appliedVoucher\?\.code \|\| null/);
  assert.match(booking,/payment_provider: 'manual'/);
  assert.match(booking,/paymentStatus: 'PENDING'/);
  assert.match(booking,/getMaskedMetadata/);
  assert.doesNotMatch(booking,/cardNumber\s*:|\bcvv\s*:/i);
  assert.doesNotMatch(card,/fetch\(|bookingAPI|sessionStorage|localStorage/);
  assert.match(journey,/SENSITIVE_CONTROL_RE/);
  assert.match(voucher,/voucherAPI\.validate/);
  assert.match(voucher,/checkoutSessionToken: context\.checkoutToken/);
  assert.match(voucher,/passengerCount: Number\(context\.passengerCount\)/);
  assert.doesNotMatch(wrapper,/createPortal|MutationObserver|bookingAPI\.create\s*=/);
  assert.doesNotMatch(payment,/Payment arranged after confirmation|No card details collected/);
});
