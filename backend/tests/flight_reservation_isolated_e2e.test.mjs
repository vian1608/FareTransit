import test from 'node:test';
import assert from 'node:assert/strict';
import bookingRepository from '../src/modules/bookings/booking.repository.mjs';
import {bookingService} from '../src/modules/bookings/booking.service.mjs';
import {buildCanonicalItinerary} from '../src/shared/utils/airline-lookup.mjs';

// A 100% in-memory adapter. No Supabase credentials, customer messages,
// gateway API, airline provider, real card or live booking creation.
test('two adults, four connecting legs, one pending request, replay remains one booking',async t=>{
  const bookings=[],travelers=[],flights=[],payments=[],contacts=[],methods=[];
  const known=new Map();
  const id='b7082a31-7ac2-4480-a0ef-9bd20e17d284';
  t.mock.method(bookingRepository,'getBookingByClientRequestId',async key=>known.get(key)||null);
  t.mock.method(bookingRepository,'createBookingRecord',async data=>{
    const row={...data,id,confirmation_code:data.confirmation_code||'TFS-TEST-0001'};
    bookings.push(row);
    if(row.client_request_id)known.set(row.client_request_id,row);
    return row;
  });
  t.mock.method(bookingRepository,'insertTravellers',async rows=>{
    const saved=rows.map((row,index)=>({...row,id:'test-traveler-'+(index+1)}));
    travelers.push(...saved);return saved;
  });
  t.mock.method(bookingRepository,'insertContact',async row=>{
    const saved={...row,id:'contact-sandbox-1'};contacts.push(saved);return [saved];
  });
  t.mock.method(bookingRepository,'insertFlights',async rows=>{
    const saved=rows.map((r,i)=>({...r,id:'sandbox-flight-'+(i+1)}));
    flights.push(...saved);return saved;
  });
  t.mock.method(bookingRepository,'insertPayment',async row=>{
    const saved={...row,id:'payment-sandbox-1'};payments.push(saved);return [saved];
  });
  t.mock.method(bookingRepository,'savePaymentMethodRecord',async(_id,row)=>{
    methods.push(row);return row;
  });
  t.mock.method(bookingRepository,'deleteBooking',async()=>{throw Error('unexpected rollback');});
  const previousImmediate=globalThis.setImmediate;
  globalThis.setImmediate=()=>0; // suppress email and postcommit provider calls
  try{
    const flight=(number,from,to,date,time,arrDate,arrTime)=>({
      carrierCode:'AA',airlineName:'American Airlines',flightNumber:'AA '+number,
      departure:{airport:from,date,time},arrival:{airport:to,date:arrDate,time:arrTime},
      cabinClass:'Economy'
    });
    const selectedFlight={
      airline:'American Airlines',flightNumber:'AA 4600',
      departure:{airport:'JFK',date:'2027-01-14',time:'09:55'},
      arrival:{airport:'MIA',date:'2027-01-14',time:'21:59'},
      price:{finalPrice:'274.05',originalApiPrice:'304.50'},
      segments:[
        flight('4600','JFK','CLE','2027-01-14','09:55','2027-01-14','11:55'),
        flight('659','CLE','MIA','2027-01-14','18:45','2027-01-14','21:59')
      ]
    };
    const returnFlight={
      airline:'American Airlines',flightNumber:'AA 1248',
      departure:{airport:'MIA',date:'2027-01-18',time:'20:55'},
      arrival:{airport:'JFK',date:'2027-01-19',time:'09:30'},
      price:{finalPrice:0,originalApiPrice:0},
      segments:[
        flight('1248','MIA','CLE','2027-01-18','20:55','2027-01-18','23:57'),
        flight('4576','CLE','JFK','2027-01-19','07:33','2027-01-19','09:30')
      ]
    };
    const payload={
      actionType:'create_booking',
      clientRequestId:'qa-isolated-one-request',
      flight:selectedFlight,returnFlight,
      passengers:[
        {role:'adult',title:'Mr',firstName:'Alex',lastName:'Test',gender:'male',dateOfBirth:'1992-05-14',nationality:'United States',suffix:'Jr',loyaltyProgram:'American Airlines AAdvantage',frequentFlyerNumber:'QA11111'},
        {role:'adult',title:'Ms',firstName:'Morgan',lastName:'Testing',gender:'female',dateOfBirth:'1996-11-09',nationality:'United States',loyaltyProgram:'Delta SkyMiles',frequentFlyerNumber:'QA22222'},
      ],
      customerName:'Alex Test',email:'qa-fixture@example.invalid',phone:'+12025550123',
      customer_price:'548.10',total_amount:'548.10',currency:'USD',
      payment_provider:'manual',paymentStatus:'PENDING',billingPostalCode:'10001',
      paymentMethod:{cardBrand:'Visa',cardLast4:'1111',cardholderName:'Alex Test'},
    };
    const first=await bookingService.create(payload);
    assert.ok(first);
    assert.equal(bookings.length,1);
    assert.equal(travelers.length,2);
    assert.equal(contacts.length,1);
    assert.equal(payments.length,1);
    assert.equal(payments[0].payment_status,'PENDING');
    assert.equal(Number(payments[0].payment_amount),548.10);
    assert.equal(travelers[0].suffix,'Jr');
    assert.equal(travelers[0].loyalty_program,'American Airlines AAdvantage');
    assert.equal(travelers[1].frequent_flyer_number,'QA22222');
    assert.equal(flights.length,2,'legacy summary rows retain nested supplier segments');
    const canonical=buildCanonicalItinerary({flights});
    assert.deepEqual(canonical.outbound.map(s=>s.flightNumber),['4600','659']);
    assert.deepEqual(canonical.return.map(s=>s.flightNumber),['1248','4576']);
    assert.equal(canonical.return[1].arrivalDate,'2027-01-19');
    const replay=await bookingService.create(payload);
    assert.equal(replay.idempotentReused,true);
    assert.equal(bookings.length,1);
    assert.equal(travelers.length,2);
    assert.equal(payments.length,1);
    assert.equal(methods[0].card_last4,'1111');
    assert.equal(methods[0].provider_payment_method_id,null);
    assert.equal(contacts[0].phone_number,'+12025550123');
    console.log(JSON.stringify({
      environment:'isolated-in-memory',bookingReference:bookings[0].confirmation_code,
      bookingCount:bookings.length,travelerCount:travelers.length,flightSegments:canonical.outbound.length+canonical.return.length,
      paymentStatus:payments[0].payment_status,amount:payments[0].payment_amount,
      emailDelivery:'suppressed',paymentGateway:'not contacted',airlineTicketing:'not contacted'
    }));
  } finally {
    globalThis.setImmediate=previousImmediate;
  }
});
