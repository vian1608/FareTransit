import React from 'react';
import Booking from '../pages/BookingPage';

// The checkout owns passenger, card, voucher, optional-service and price state.
// No DOM mutation observers, React portals, global voucher variables or booking
// API monkey-patching: a coupon is always validated by the server on submission.
export default function BookingVoucherPage({ initialJourneyPayload = null }) {
  return <Booking initialJourneyPayload={initialJourneyPayload} />;
}
