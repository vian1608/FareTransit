import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAdminPassengers, crmPassengerAge } from '../src/modules/bookings/primary-passenger.mjs';
const rows=[{role:'child',firstName:'Child',lastName:'Test',dateOfBirth:'2013-01-01'},{role:'adult',firstName:'Adult',lastName:'Test',dateOfBirth:'1980-01-01'}];
test('admin primary selection persists ahead of child',()=>{const result=normalizeAdminPassengers(rows,1);assert.equal(result[0].firstName,'Adult');assert.equal(result[0].is_primary,true);assert.equal(result[1].is_primary,false);assert.equal(result[0].nationality,null);assert.throws(()=>normalizeAdminPassengers(rows,0));});
test('invalid dates and inconsistent passenger roles are rejected',()=>{assert.equal(crmPassengerAge('2021-02-30'),null);assert.throws(()=>normalizeAdminPassengers([{...rows[0],role:'adult'},rows[1]],1));});
