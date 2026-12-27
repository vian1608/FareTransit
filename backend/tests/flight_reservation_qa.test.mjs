import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  validateLegalName,normalizeLegalName,validateDateOfBirth,ageOnTravelDate,PASSENGER_AGE_BANDS
} from '../src/shared/utils/validationHelpers.mjs';
import {validateContactPhone} from '../src/shared/utils/phoneValidation.mjs';
import {buildCanonicalItinerary,expandNestedFlightSegments} from '../src/shared/utils/airline-lookup.mjs';
import {buildPublicReservationDto} from '../src/modules/journey-sessions/journey-session.service.mjs';
import {buildAuthoritativeTripAddonQuote,applyAuthoritativeTripAddonPricing} from '../src/modules/addons/trip-addon-pricing.service.mjs';
import {detectCardBrand,passesLuhn,isCompleteCardNumber,isValidSecurityCode,formatCardNumber}
  from '../../frontend/src/features/bookings/components/cardNetworkRules.mjs';

const source=path=>readFileSync(fileURLToPath(new URL(path,import.meta.url)),'utf8');

test('BUG01 passenger bands match actual adult >=12, child 2-11, infant under2',()=>{
  assert.deepEqual(PASSENGER_AGE_BANDS,{adultMin:12,childMin:2,childMax:11,infantMax:1});
  const departure='2027-01-14';
  const dates=[
    ['2026-12-01','infant',0],
    ['2025-01-15','infant',1],
    ['2025-01-14','child',2],
    ['2016-01-14','child',11],
    ['2015-01-14','adult',12],
    ['2009-01-15','adult',17],
    ['2009-01-14','adult',18],
  ];
  for(const [dob,role,expectedAge] of dates) {
    assert.equal(ageOnTravelDate(dob,departure),expectedAge,dob);
    assert.equal(validateDateOfBirth(dob,role,departure).valid,true,dob);
    for(const other of ['infant','child','adult'])if(other!==role)
      assert.equal(validateDateOfBirth(dob,other,departure).valid,false,dob+' '+other);
  }
  assert.equal(validateDateOfBirth('2001-02-29','adult',departure).valid,false);
  assert.equal(validateDateOfBirth('2008-02-29','adult','2027-02-28').age,18);
  assert.equal(validateDateOfBirth('2015-01-16','child','2027-01-14','2027-01-18').valid,false);
  assert.equal(validateDateOfBirth('2025-01-16','infant','2027-01-14','2027-01-18').valid,false);
});

test('BUG02 Unicode legal passenger names accept letters and legitimate punctuation only',()=>{
  for(const value of ["O'Connor",'Anne-Marie','De La Cruz','Jean Pierre','José','María','A','李','J’Anne'])
    assert.equal(validateLegalName(value).valid,true,value);
  for(const value of ['123','John123','@#$%',' ','😀','Anne😀','-Jane','a\u0001b'])
    assert.equal(validateLegalName(value).valid,false,JSON.stringify(value));
  assert.equal(normalizeLegalName('  De   La  Cruz  '),'De La Cruz');
  assert.equal(validateLegalName('',{required:false}).valid,true);
});

test('BUG03 phones are normalized to E164 and impossible/incomplete numbers rejected',()=>{
  const valid=[
    ['+12025550123','US'],['+14165550123','CA'],
    ['+919876543210','IN'],['+447911123456','GB'],['+61412345678','AU'],
  ];
  for(const [phone,country] of valid) {
    const outcome=validateContactPhone(phone,country);
    assert.equal(outcome.valid,true,phone+' '+JSON.stringify(outcome));
    assert.ok(outcome.e164.startsWith('+'),phone);
  }
  assert.equal(validateContactPhone('(202) 555-0123','US').e164,'+12025550123');
  for(const bad of ['12','+112','+10000000000','+1 +1 2025550123','+999999999999999999999999'])
    assert.equal(validateContactPhone(bad,'US').valid,false,bad);
});

test('BUG05 local card formats accept Amex15 and network-specific security codes, not a charge',()=>{
  const fixtures=[
    ['Visa','4111111111111111',3],['Mastercard','5555555555554444',3],
    ['American Express','378282246310005',4],['Discover','6011111111111117',3],
    ['JCB','3530111333300000',3],['Diners Club','30569309025904',3]
  ];
  for(const [brand,pan,securityDigits] of fixtures){
    assert.equal(detectCardBrand(pan),brand,pan);
    assert.equal(passesLuhn(pan),true,pan);
    assert.equal(isCompleteCardNumber(pan),true,pan);
    assert.equal(isValidSecurityCode('1'.repeat(securityDigits),brand),true,brand);
    assert.equal(isValidSecurityCode('1'.repeat(securityDigits===4?3:4),brand),false,brand);
  }
  assert.equal(formatCardNumber('378282246310005'),'3782 822463 10005');
  for(const bad of ['0000000000000000','123','4111111111111112'])
    assert.equal(isCompleteCardNumber(bad),false,bad);
});

test('BUG06 four nested physical legs render in canonical order without invented nonstop',()=>{
  const outbound=[
    {flightNumber:'AA 4600',departure:{airport:'JFK',date:'2027-01-14',time:'09:55'},arrival:{airport:'CLE',date:'2027-01-14',time:'11:55'}},
    {flightNumber:'AA 659',departure:{airport:'CLE',date:'2027-01-14',time:'18:45'},arrival:{airport:'MIA',date:'2027-01-14',time:'21:59'}},
  ];
  const inbound=[
    {flightNumber:'AA 1248',departure:{airport:'MIA',date:'2027-01-18',time:'20:55'},arrival:{airport:'CLE',date:'2027-01-18',time:'23:57'}},
    {flightNumber:'AA 4576',departure:{airport:'CLE',date:'2027-01-19',time:'07:33'},arrival:{airport:'JFK',date:'2027-01-19',time:'09:30'}},
  ];
  const flights=[
    {id:'out-summary',leg:'outbound',airline_name:'American Airlines',carrier_code:'AA',
      flight_number:'4600',departure_airport:'JFK',arrival_airport:'MIA',fare_details:{segments:outbound}},
    {id:'ret-summary',leg:'return',airline_name:'American Airlines',carrier_code:'AA',
      flight_number:'1248',departure_airport:'MIA',arrival_airport:'JFK',fare_details:{segments:inbound}},
  ];
  const expanded=expandNestedFlightSegments(flights);
  assert.equal(expanded.length,4);
  const itinerary=buildCanonicalItinerary({flights});
  assert.equal(itinerary.outbound.length,2);
  assert.equal(itinerary.return.length,2);
  assert.deepEqual(itinerary.outbound.map(s=>s.flightNumber),['4600','659']);
  assert.deepEqual(itinerary.return.map(s=>s.flightNumber),['1248','4576']);
  assert.deepEqual(itinerary.outbound.map(s=>s.originCode),['JFK','CLE']);
  assert.equal(itinerary.outbound[1].destinationCode,'MIA');
  assert.equal(itinerary.return[1].arrivalDate,'2027-01-19');
  assert.ok(itinerary.outbound.every(s=>s.stops===1));
  const doubled=buildCanonicalItinerary({itinerary_segments:expanded,flights});
  assert.equal(doubled.outbound.length,2);
  assert.equal(doubled.return.length,2);
});

test('new opaque reservation-read tokens show every nested leg and only masked contacts',()=>{
  const record={
    id:'a8000000-b000-4c00-8000-000000000001',
    confirmation_code:'TFS-ISOLATED-1',status:'PENDING',payment_status:'PENDING',
    passenger_name:'Alex Test',email:'qa-fixture@example.invalid',phone:'+12025550123',
    customer_price:'548.10',currency:'USD',
    travellers:[{first_name:'Alex',last_name:'Test',role:'adult'},{first_name:'Morgan',last_name:'Testing',role:'adult'}],
    flights:[
      {leg:'outbound',carrier_code:'AA',airline_name:'American Airlines',flight_number:'AA 4600',departure_airport:'JFK',arrival_airport:'MIA',
        fare_details:{segments:[
          {flightNumber:'AA 4600',departure:{airport:'JFK',date:'2027-01-14',time:'09:55'},arrival:{airport:'CLE',date:'2027-01-14',time:'11:55'}},
          {flightNumber:'AA 659',departure:{airport:'CLE',date:'2027-01-14',time:'18:45'},arrival:{airport:'MIA',date:'2027-01-14',time:'21:59'}}
        ]}},
      {leg:'return',carrier_code:'AA',airline_name:'American Airlines',flight_number:'AA 1248',departure_airport:'MIA',arrival_airport:'JFK',
        fare_details:{segments:[
          {flightNumber:'AA 1248',departure:{airport:'MIA',date:'2027-01-18',time:'20:55'},arrival:{airport:'CLE',date:'2027-01-18',time:'23:57'}},
          {flightNumber:'AA 4576',departure:{airport:'CLE',date:'2027-01-19',time:'07:33'},arrival:{airport:'JFK',date:'2027-01-19',time:'09:30'}}
        ]}}
    ]
  };
  const publicReceipt=buildPublicReservationDto(record);
  assert.deepEqual(publicReceipt.itinerary.outbound.map(s=>s.flightNumber),['4600','659']);
  assert.deepEqual(publicReceipt.itinerary.return.map(s=>s.flightNumber),['1248','4576']);
  assert.equal(publicReceipt.booking.email,'q********@example.invalid');
  assert.equal(publicReceipt.booking.phone,'••••0123');
  assert.ok(!JSON.stringify(publicReceipt).includes('+12025550123'));
  assert.ok(!JSON.stringify(publicReceipt).includes('qa-fixture@example.invalid'));
});

test('BUG04,08,10 and idempotency path are scoped to active checkout and backend',()=>{
  const voucher=source('../../frontend/src/features/bookings/vouchers/BookingVoucherPage.js');
  const inlineVoucher=source('../../frontend/src/features/bookings/vouchers/CheckoutVoucherSection.js');
  const page=source('../../frontend/src/features/bookings/pages/BookingPageV3.js');
  const receipt=source('../../frontend/src/features/bookings/pages/PaymentSuccessPage.js');
  const server=source('../src/modules/bookings/booking.service.mjs');
  const bookingRules=source('../src/modules/travellers/traveller.service.mjs');
  const payment=source('../../frontend/src/features/bookings/components/PaymentCardEntry.js');
  assert.doesNotMatch(voucher,/findContactEmail\(/);
  assert.match(page,/voucherContext=\{voucherContext\}/);
  assert.match(inlineVoucher,/voucherAPI\.validate\(/);
  assert.match(inlineVoucher,/email: Number|const email = String\(context\?\.email/);
  assert.match(page,/onContactEmailChange/);
  assert.match(page,/duplicatePair/);
  assert.match(page,/normalizeLegalName/);
  assert.match(bookingRules,/validateLegalName\(/);
  assert.match(server,/suffix:profileValue\(p\.suffix/);
  assert.match(server,/loyalty_program:profileValue/);
  assert.match(server,/duplicateKey/);
  assert.doesNotMatch(page,/\?email=\$\{encodeURIComponent/);
  assert.doesNotMatch(receipt,/userEmailParam/);
  assert.match(receipt,/layoverLabel\(/);
  assert.doesNotMatch(payment,/sessionStorage|localStorage|bookingAPI\.create/);
});

test('report fare reconciliation fixture',()=>{
  const original=609,discount=60.90,flex=47,adults=2;
  const customer=Math.round((original-discount)*100)/100;
  assert.equal(customer,548.10);
  assert.equal(customer/adults,274.05);
  assert.equal(Math.round((customer+flex)*100)/100,595.10);
  const quote=buildAuthoritativeTripAddonQuote({
    searchParams:{adults:2,children:0,infants:0},
    selectedFlight:{price:{finalPrice:274.05}},
    returnFlight:{price:{finalPrice:0}},
    addons:{flexAssist:{selected:true},baggage:[]}
  });
  assert.equal(quote.ticketBase,548.10);
  assert.equal(quote.flexAssist.offerPrice,47);
  assert.equal(applyAuthoritativeTripAddonPricing({},quote).customer_price,595.10);
  assert.equal(applyAuthoritativeTripAddonPricing({voucher_discount:0}, {...quote,addOnTotal:0,flexAssist:{price:0}}).customer_price,548.10);
});
