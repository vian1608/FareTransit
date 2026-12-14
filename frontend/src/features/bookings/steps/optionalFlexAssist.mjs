// Mirrors the authoritative trip-addon-pricing service. Never accept a client price on the server.
export const FLEX_REGULAR_RATE = 0.11;
export const FLEX_OFFER_RATE = 0.085;
export function promoPrice(fare, rate = FLEX_OFFER_RATE) {
  const amount = Number.parseFloat(fare);
  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * rate)) : 0;
}
export const normalizeFlexSelection = value => value === true;
export const paymentBackStep = previous => previous === 3 ? 3 : 2;
