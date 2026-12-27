import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeBookingCreatePayload } from '../src/modules/bookings/booking-create-normalization.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (filename) => fs.readFileSync(path.join(root, filename), 'utf8');

test('customer flight request rejects PAN, CVV, and untrusted payment tokens at the API boundary', () => {
  const unsafe = [
    { cardNumber: '4111111111111111' },
    { paymentMethod: { cardNumber: '4111111111111111' } },
    { payment_method: { pan: '4111111111111111' } },
    { billingDetails: { securityCode: '123' } },
    { paymentMethod: { nested: { cvv: '1234' } } },
    { paymentMethod: { paymentToken: 'client-chosen' } },
  ];
  for (const extra of unsafe) {
    assert.throws(() => normalizeBookingCreatePayload(extra), error => (
      error.code === 'SENSITIVE_CARD_DATA_NOT_ACCEPTED' && error.statusCode === 400
    ));
  }
  const safe = normalizeBookingCreatePayload({
    paymentMethod: { cardholderName: 'Alex Test', billingCity: 'Queens' },
    billingPostalCode: '11101',
  });
  assert.equal(safe.status, 'PENDING');
  assert.equal(safe.paymentStatus, 'PENDING');
});

test('atomic vouchers block capacity races and only backend service role may redeem', () => {
  const migration = read('backend/migrations/125_atomic_voucher_redemption.sql');
  const bookingService = read('backend/src/modules/bookings/booking.service.mjs');
  const voucherService = read('backend/src/modules/vouchers/voucher.service.mjs');
  const middleware = read('backend/src/modules/vouchers/voucher-booking.middleware.mjs');
  assert.match(migration, /FOR UPDATE/);
  assert.match(migration, /max_redemptions_per_customer/);
  assert.match(migration, /max_redemptions/);
  assert.match(migration, /CREATE TRIGGER faretransit_voucher_limits_guard/);
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.redeem_faretransit_voucher/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.redeem_faretransit_voucher[\s\S]*TO service_role/);
  assert.match(voucherService, /supabase\.rpc\('redeem_faretransit_voucher'/);
  assert.match(voucherService, /VOUCHER_REDEMPTION_UNCONFIRMED/);
  assert.match(bookingService, /await voucherService\.redeem/);
  assert.match(bookingService, /assertVoucherCommittedForReplay/);
  assert.ok(bookingService.indexOf('await voucherService.redeem') < bookingService.indexOf('setImmediate('));
  assert.doesNotMatch(middleware, /res\.json\s*=/);
});

test('checkout writes use server compare-and-swap and display cross-tab conflict', () => {
  const sessionService = read('backend/src/modules/journey-sessions/journey-session.service.mjs');
  const sessionController = read('backend/src/modules/journey-sessions/journey-session.controller.mjs');
  const sessionClient = read('frontend/src/features/journey/TokenizedJourneyRoutes.js');
  const bookingPage = read('frontend/src/features/bookings/pages/BookingPageV3.js');
  const checkoutMiddleware = read('backend/src/modules/journey-sessions/checkout-session-booking.middleware.mjs');
  assert.match(sessionService, /CHECKOUT_REVISION_REQUIRED/);
  assert.match(sessionService, /CHECKOUT_REVISION_CONFLICT/);
  assert.match(sessionService, /\.eq\('updated_at', expectedUpdatedAt\)/);
  assert.match(sessionService, /Math\.max\(Date\.now\(\),/);
  assert.match(sessionController, /updatedAt: row\.updated_at/);
  assert.match(sessionClient, /expectedUpdatedAt: revisionRef\.current/);
  assert.match(sessionClient, /role="alert"/);
  assert.match(bookingPage, /expectedUpdatedAt: latest\?\.data\?\.updatedAt/);
  assert.match(checkoutMiddleware, /expectedUpdatedAt: checkout\.updated_at/);
});
