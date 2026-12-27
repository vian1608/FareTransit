import { BOOKING_STATUSES, PAYMENT_STATUSES } from './booking.constants.mjs';

const bookingStatusSet = new Set(BOOKING_STATUSES);
const paymentStatusSet = new Set(PAYMENT_STATUSES);

function createValidationError(message, code) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = code;
  error.expose = true;
  return error;
}

const UNSAFE_CUSTOMER_PAYMENT_KEYS = new Set([
  'cardnumber', 'card_number', 'fullcardnumber', 'full_card_number', 'pan',
  'cvv', 'cvc', 'cardcvv', 'card_cvv', 'cardcvc', 'card_cvc',
  'securitycode', 'security_code', 'cardsecuritycode', 'card_security_code',
  'paymenttoken', 'paymentmethodtoken', 'provider_payment_method_id'
]);

/** Reject full card credentials from the public manual-reservation API. */
function rejectSensitiveCardPayload(payload) {
  const candidates = [payload, payload.paymentMethod, payload.payment_method, payload.billingDetails];
  const seen = new WeakSet();
  const inspect = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 6) return;
    seen.add(value);
    for (const [key, nested] of Object.entries(value)) {
      if (UNSAFE_CUSTOMER_PAYMENT_KEYS.has(key.toLowerCase())) {
        throw createValidationError('Full card numbers, security codes and unverified payment tokens must not be transmitted to FareTransit servers.', 'SENSITIVE_CARD_DATA_NOT_ACCEPTED');
      }
      if (nested && typeof nested === 'object') inspect(nested, depth + 1);
    }
  };
  for (const candidate of candidates) inspect(candidate);
}

function canonicalizeStatus(value, fallback, allowedValues, label, code) {
  const normalized = String(value ?? fallback).trim().toUpperCase();
  if (!allowedValues.has(normalized)) {
    throw createValidationError(`Invalid ${label}: ${String(value ?? '').trim() || '(empty)'}.`, code);
  }
  return normalized;
}

/**
 * Normalize customer-created bookings at the API boundary so downstream
 * persistence always receives canonical booking/payment states. The public
 * checkout records manual masked card metadata only and does not select or
 * invoke a payment gateway.
 */
export function normalizeBookingCreatePayload(payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Booking request body must be a JSON object.', 'INVALID_BOOKING_REQUEST');
  }

  // Scan only payment fields: itinerary data may legitimately contain similarly named attributes.
  rejectSensitiveCardPayload({
    paymentMethod: payload.paymentMethod,
    payment_method: payload.payment_method,
    billingDetails: payload.billingDetails,
    ...Object.fromEntries(Object.entries(payload).filter(([key]) => UNSAFE_CUSTOMER_PAYMENT_KEYS.has(key.toLowerCase())))
  });

  const normalized = { ...payload };
  normalized.status = canonicalizeStatus(
    payload.status,
    'PENDING',
    bookingStatusSet,
    'booking status',
    'INVALID_BOOKING_STATUS'
  );

  const rawPaymentStatus = payload.paymentStatus ?? payload.payment_status;
  normalized.paymentStatus = canonicalizeStatus(
    rawPaymentStatus,
    'PENDING',
    paymentStatusSet,
    'payment status',
    'INVALID_PAYMENT_STATUS'
  );

  if (Object.prototype.hasOwnProperty.call(payload, 'payment_status')) {
    normalized.payment_status = normalized.paymentStatus;
  }

  // Older frontends may still send a provider field. Public FareTransit
  // checkout is gateway-neutral; never persist a third-party provider here.
  if (
    Object.prototype.hasOwnProperty.call(payload, 'payment_provider')
    || Object.prototype.hasOwnProperty.call(payload, 'paymentProvider')
  ) {
    normalized.payment_provider = 'manual';
    normalized.paymentProvider = 'manual';
  }

  return normalized;
}

export function normalizeBookingCreateRequest(req, res, next) {
  try {
    req.body = normalizeBookingCreatePayload(req.body || {});
    next();
  } catch (error) {
    next(error);
  }
}

export default normalizeBookingCreateRequest;
