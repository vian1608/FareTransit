import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAdminBookingPayload} from '../src/modules/bookings/admin-booking-normalization.mjs';
import {eligiblePrimaryPassenger} from '../src/modules/bookings/primary-passenger.mjs';
const base={actionType:'create_without_payment',flight:{outbound:[{departure_date:'2027-03-01',arrival_date:'2027-03-01'}]},passengers:[{firstName:'Minor',lastName:'Example',dateOfBirth:'2012-01-01'},{firstName:'Adult',lastName:'Example',dateOfBirth:'1980-01-01',passportCountry:''}]};
test('selected adult persists first, without replacing airline fare categories',()=>{
 const result=normalizeAdminBookingPayload({...base,primaryPassengerIndex:1});
 assert.equal(result.passengers[0].firstName,'Adult');
 assert.equal(result.passengers[0].is_primary,true);
 assert.equal(result.passengers[1].is_primary,false);
 assert.equal(result.passengers[1].role,'adult'); // airline ADT is not legal adulthood
 assert.equal(result.passengers[1].passenger_sequence,2);
 assert.equal(result.passengers[0].nationality,null);
 assert.throws(()=>normalizeAdminBookingPayload({...base,primaryPassengerIndex:0}));
});
test('invalid DOB, incomplete names and invalid primary index fail closed',()=>{
 assert.equal(eligiblePrimaryPassenger({role:'adult',date_of_birth:'1980-02-30'}),false);
 assert.throws(()=>normalizeAdminBookingPayload({...base,primaryPassengerIndex:9}));
 assert.throws(()=>normalizeAdminBookingPayload({...base,primaryPassengerIndex:1,passengers:[base.passengers[0],{...base.passengers[1],lastName:''}]}));
});
