import {notice} from '../../../shared/change-policy.mjs';
import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import AddressAutocompleteInput from '../../../shared/components/AddressAutocompleteInput';
import '../pages/BookingPageV3Premium.css';
import '../pages/BookingPageV3VisualPolish.css';
import '../pages/BookingPageV3PaymentFixes.css';

import { promoPrice } from './optionalFlexAssist.mjs';

const money = (value) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
};

const normalizeCountry = (value, countries = []) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^(us|usa|united states|united states of america)$/i.test(raw)) return 'United States';
  const exact = countries.find((country) => country.toLowerCase() === raw.toLowerCase());
  return exact || raw;
};

const normalizeUsState = (value, usStates = []) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = usStates.find(([code, name]) => (
    code.toLowerCase() === raw.toLowerCase() || name.toLowerCase() === raw.toLowerCase()
  ));
  return match?.[0] || raw;
};

export default function PaymentBillingStep({
  billing,
  setBilling,
  fieldErrors,
  clearCardErrors,
  countries,
  usStates,
  tripProtection,
  baseFare,
  reservationTotal,
  termsAccepted,
  setTermsAccepted,
  processing,
  onSelectProtection,
  protectionSyncWarning,
}) {
  const pricingSummary = useMemo(() => {
    const flightFare = money(baseFare);
    const flexAssist = tripProtection === true ? promoPrice(flightFare) : 0;
    const total = money(flightFare + flexAssist);
    return {
      flightFare,
      flexAssist,
      total: total || money(reservationTotal),
    };
  }, [baseFare, reservationTotal, tripProtection]);

  const applyBillingSuggestion = (suggestion = {}) => {
    const country = normalizeCountry(suggestion.country, countries) || billing.country || 'United States';
    const state = country === 'United States'
      ? normalizeUsState(suggestion.state, usStates)
      : String(suggestion.state || '').trim();

    setBilling((previous) => ({
      ...previous,
      addressLine1: String(suggestion.addressLine1 || previous.addressLine1 || '').trim(),
      addressLine2: String(suggestion.addressLine2 || previous.addressLine2 || '').trim(),
      city: String(suggestion.city || '').trim(),
      state,
      postalCode: String(suggestion.postalCode || '').trim(),
      country,
    }));
    clearCardErrors?.();
  };

  return (
    <section className="booking-v3-section booking-v3-step-section booking-v3-step-section--payment booking-v3-payment-section">
      <div className="booking-v3-section-header booking-v3-section-header--simple booking-v3-payment-header">
        <div>
          <p className="booking-v3-eyebrow">3. Billing & Reservation Request</p>
          <h1>Finish your reservation</h1>
          <p className="booking-v3-header-copy">This submits a pending reservation request, not a payment. Do not enter card numbers or security codes. After confirming availability and pricing, FareTransit staff can arrange payment through a separate secure provider-hosted link.</p>
        </div>
        <span className="booking-v3-secure-chip"><i className="fas fa-shield-alt" aria-hidden="true" /> No card details collected</span>
      </div>

      <div className="booking-v3-payment-layout">
        <div className="booking-v3-payment-main">
          <div className="booking-v3-payment-card booking-v3-premium-surface">
            <div className="booking-v3-payment-title-row">
              <div className="booking-v3-payment-title">
                <span className="booking-v3-payment-heading-icon"><i className="fas fa-shield-alt" aria-hidden="true" /></span>
                <div>
                  <h2>Payment arranged after confirmation</h2>
                  <p>No payment is collected or authorized with this reservation request. Do not enter your card number, expiration date or CID/CVV anywhere in this form.</p>
                </div>
              </div>
            </div>
            <label className="booking-v3-floating-field booking-v3-payment-full-field">
              <span>Billing contact name</span>
              <input
                id="billingContactName"
                name="billingContactName"
                type="text"
                autoComplete="name"
                value={billing.cardholderName || ''}
                onFocus={clearCardErrors}
                onChange={(event) => setBilling((previous) => ({ ...previous, cardholderName: event.target.value }))}
                placeholder="Full name"
                required
              />
            </label>
            {fieldErrors.cardholderName && <p className="booking-v3-field-error">{fieldErrors.cardholderName}</p>}
            <p className="booking-v3-required-note" role="status">The quoted total is subject to specialist and supplier confirmation. Payment instructions will be provided separately using a secure payment method.</p>
          </div>

          <div className="booking-v3-billing-card booking-v3-premium-surface">
            <div className="booking-v3-card-heading-row">
              <span className="booking-v3-card-heading-icon"><i className="fas fa-map-marker-alt" aria-hidden="true" /></span>
              <div><h2>Billing Address</h2><p>Provide billing contact details for your pending reservation request.</p></div>
            </div>

            <label className="booking-v3-floating-field booking-v3-payment-full-field">
              <span>Country</span>
              <select
                value={billing.country}
                onChange={(event) => setBilling((previous) => ({
                  ...previous,
                  country: event.target.value,
                  state: event.target.value === 'United States' ? previous.state : '',
                }))}
                autoComplete="country-name"
              >
                {countries.map((country) => <option key={country} value={country}>{country}</option>)}
              </select>
            </label>
            {fieldErrors.country && <p className="booking-v3-field-error">{fieldErrors.country}</p>}

            <div className="booking-v3-floating-field booking-v3-payment-full-field booking-v3-address-autocomplete-field">
              <span>Address Line 1</span>
              <AddressAutocompleteInput
                id="billingAddress"
                value={billing.addressLine1}
                onChange={(value) => setBilling((previous) => ({ ...previous, addressLine1: value }))}
                onSelectSuggestion={applyBillingSuggestion}
                placeholder="Start typing your billing address"
                required
              />
            </div>
            {fieldErrors.addressLine1 && <p className="booking-v3-field-error">{fieldErrors.addressLine1}</p>}

            <label className="booking-v3-floating-field booking-v3-payment-full-field">
              <span>Address Line 2 (optional)</span>
              <input value={billing.addressLine2} onChange={(event) => setBilling((previous) => ({ ...previous, addressLine2: event.target.value }))} placeholder="Apartment, suite, unit, etc." autoComplete="address-line2" />
            </label>

            <div className="booking-v3-address-row">
              <label className="booking-v3-floating-field">
                <span>City</span>
                <input value={billing.city} onChange={(event) => setBilling((previous) => ({ ...previous, city: event.target.value }))} placeholder="City" autoComplete="address-level2" />
              </label>
              <label className="booking-v3-floating-field">
                <span>State/Province</span>
                {billing.country === 'United States' ? (
                  <select value={billing.state} onChange={(event) => setBilling((previous) => ({ ...previous, state: event.target.value }))} autoComplete="address-level1">
                    <option value="">State/Province</option>
                    {usStates.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                  </select>
                ) : (
                  <input value={billing.state} onChange={(event) => setBilling((previous) => ({ ...previous, state: event.target.value }))} placeholder="State/Province" autoComplete="address-level1" />
                )}
              </label>
              <label className="booking-v3-floating-field">
                <span>Postal Code</span>
                <input value={billing.postalCode} onChange={(event) => setBilling((previous) => ({ ...previous, postalCode: event.target.value }))} placeholder="Postal Code" autoComplete="postal-code" />
              </label>
            </div>
            {(fieldErrors.city || fieldErrors.state || fieldErrors.postalCode) && <p className="booking-v3-field-error">{fieldErrors.city || fieldErrors.state || fieldErrors.postalCode}</p>}
          </div>

          <div className="booking-v3-availability-note booking-v3-availability-note--premium"><i className="fas fa-headset" aria-hidden="true" /><div><strong>Human support after you submit</strong><p>Our travel specialist may call you to confirm your itinerary based on availability.</p></div></div>

          <p style={{fontSize:13,lineHeight:1.5}}>{notice} <a href="/refund-policy#flight-changes" target="_blank" rel="noopener noreferrer">Flight change terms</a></p>
          <label className="booking-v3-terms booking-v3-terms--premium">
            <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} />
            <span>I agree to the <Link to="/terms" target="_blank">Terms of Service</Link>, <Link to="/privacy-policy" target="_blank">Privacy Policy</Link>, and <Link to="/refund-policy" target="_blank">Refund Policy</Link>. I verify that passenger details match official identification.</span>
          </label>

          <div className="booking-v3-actions booking-v3-actions--end booking-v3-payment-actions">
            <button type="submit" aria-label="Submit reservation request" className="booking-v3-primary booking-v3-submit-btn booking-v3-submit-btn--premium" disabled={processing || !termsAccepted}>
              {processing ? (
                <><i className="fas fa-circle-notch fa-spin" /> Processing Reservation…</>
              ) : (
                <><i className="fas fa-lock" aria-hidden="true" /> Submit reservation request <span className="booking-v3-submit-price">· ${pricingSummary.total.toFixed(2)} USD quoted</span></>
              )}
            </button>
          </div>
        </div>

        <aside className="booking-v3-order-summary" aria-label="Reservation price summary">
          <div className="booking-v3-order-summary__top">
            <span className="booking-v3-summary-kicker"><i className="fas fa-plane" aria-hidden="true" /> FareTransit reservation</span>
            <h2>Your trip total</h2>
            <p>Review the quoted amount for the request. Availability and ticketing remain subject to specialist confirmation.</p>
          </div>

          <div className="booking-v3-order-summary__rows">
            <div><span>Flight fare</span><strong>${pricingSummary.flightFare.toFixed(2)}</strong></div>
            <div><span>FareTransit Flex Assist {tripProtection === true ? '· Offer' : ''}</span><strong>{tripProtection === true ? `$${pricingSummary.flexAssist.toFixed(2)}` : '$0.00'}</strong></div>
          </div>

          <div className="ft-optional-flex ft-optional-flex--payment">
            <label className="ft-optional-flex__check">
              <input type="checkbox" checked={tripProtection === true} disabled={processing} onChange={event => onSelectProtection(event.target.checked)} />
              <span><strong>Add FareTransit Flex Assist</strong><small>Optional · ${promoPrice(baseFare).toFixed(2)} USD</small></span>
            </label>
            <p>Agency help with flight changes, disruptions and baggage. Not travel insurance or an airline flexible fare. Airline fees, fare differences and rules may still apply.</p>
            {protectionSyncWarning && <p role="status">{protectionSyncWarning}</p>}
          </div>
          <div className="booking-v3-order-summary__total">
            <span>Reservation total</span>
            <strong>${pricingSummary.total.toFixed(2)} <small>USD</small></strong>
          </div>

          {tripProtection === true && (
            <div className="booking-v3-summary-success"><i className="fas fa-check-circle" aria-hidden="true" /><span>Flex Assist promotional price is included in this total.</span></div>
          )}

          <div className="booking-v3-summary-trust">
            <div><i className="fas fa-user-check" aria-hidden="true" /><span><strong>Specialist review</strong><small>Your reservation is reviewed by FareTransit staff.</small></span></div>
            <div><i className="fas fa-receipt" aria-hidden="true" /><span><strong>Clear total</strong><small>The amount shown here is the amount attached to this reservation request.</small></span></div>
          </div>
        </aside>
      </div>
    </section>
  );
}
