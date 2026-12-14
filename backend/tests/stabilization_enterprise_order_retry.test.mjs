import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.JWT_SECRET ||= crypto.randomBytes(48).toString('hex');
const { default: service } = await import('../src/modules/cars/enterprise-rental.service.mjs');

const quote = { quoteToken: 'q_test', total: 123.45, currency: 'USD', search: {}, vehicle: {}, pickupLocation: null, returnLocation: null };
const payload = { quoteToken: quote.quoteToken, customer: { firstName: 'Test', lastName: 'Driver', email: 'driver@example.com', phone: '5555550100', age: 30 }, billing: { address1: 'Test address', city: 'Test city', state: 'NY', postal: '10001', country: 'US' }, clientRequestId: crypto.randomBytes(32).toString('hex') };
let stored;
let inserts = 0;
const database = {
  from(table) {
    if (table === 'car_rental_quotes') return { update: () => ({ eq: async () => ({ error: null }) }) };
    assert.equal(table, 'car_rental_orders');
    return {
      insert: async row => {
        inserts++;
        if (stored) return { error: { code: '23505' } };
        stored = structuredClone(row);
        return { error: null };
      },
      select: () => {
        const filters = {};
        const query = {
          eq(key, value) { filters[key] = value; return query; },
          async maybeSingle() {
            return { error: null, data: stored && Object.entries(filters).every(([k, v]) => stored[k] === v) ? stored : null };
          }
        };
        return query;
      }
    };
  }
};
const dependencies = { database, loadQuote: async () => quote };

const first = await service.createOrder(payload, dependencies);
assert.equal(first.paymentStatus, 'not_started');
assert.equal(first.status, 'payment_pending');
assert.equal(first.amount, quote.total);
const retry = await service.createOrder(payload, dependencies);
assert.equal(retry.orderReference, first.orderReference);
assert.equal(retry.publicToken, first.publicToken);
assert.equal(stored.order_reference, first.orderReference);
assert.equal(inserts, 2);
await assert.rejects(service.createOrder({ ...payload, clientRequestId: crypto.randomBytes(32).toString('hex') }, dependencies), { code: 'ORDER_ALREADY_EXISTS' });
await assert.rejects(service.createOrder({ ...payload, customer: { ...payload.customer, email: 'other@example.com' } }, dependencies), { code: 'ORDER_ALREADY_EXISTS' });
await assert.rejects(service.createOrder({ ...payload, billing: { ...payload.billing, postal: '10002' } }, dependencies), { code: 'ORDER_ALREADY_EXISTS' });
await assert.rejects(service.createOrder({ ...payload, clientRequestId: 'invalid' }, dependencies), { code: 'INVALID_REQUEST_ID' });
stored.status = 'awaiting_manual_booking';
stored.payment_status = 'authorized';
assert.equal((await service.createOrder(payload, dependencies)).paymentStatus, 'authorized');
stored.status = 'cancelled';
await assert.rejects(service.createOrder(payload, dependencies), { code: 'ORDER_ALREADY_EXISTS' });
await assert.rejects(service.createOrder(payload, { ...dependencies, loadQuote: async () => { throw Object.assign(new Error('Expired'), { code: 'QUOTE_EXPIRED' }); } }), { code: 'QUOTE_EXPIRED' });
console.log('Enterprise checkout retry contract passed');
