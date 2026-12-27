import React, { useEffect, useRef, useState } from 'react';
import { voucherAPI } from '../../../shared/api/voucherApi';
import { formatUsd } from './voucherCheckoutPricing';
import './BookingVoucherPage.css';

// The checkout owns the applied-voucher state; do not patch bookingAPI or mount
// payment controls through a DOM portal. Saved voucher codes are always
// revalidated server-side before they can affect the quoted amount.
const storageKey = 'tfsAppliedVoucher';
const contactKey = (context) => [
  String(context?.checkoutToken || ''),
  String(context?.email || '').trim().toLowerCase(),
  Number(context?.priceBeforeVoucher || 0).toFixed(2),
  Number(context?.supplierPrice || 0).toFixed(2),
  Number(context?.passengerCount || 0),
].join('|');

export default function CheckoutVoucherSection({ context, appliedVoucher, onVoucherChange, disabled = false }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestRef = useRef(0);
  const latestContextRef = useRef(contactKey(context));
  const onVoucherChangeRef = useRef(onVoucherChange);
  latestContextRef.current = contactKey(context);
  onVoucherChangeRef.current = onVoucherChange;

  const validateCode = async (rawCode, restore = false) => {
    const normalized = String(rawCode || '').trim().toUpperCase();
    const email = String(context?.email || '').trim().toLowerCase();
    if (!normalized) { if (!restore) setError('Enter your voucher code.'); return; }
    if (!/^\\S+@\\S+\\.\\S+$/.test(email)) {
      if (!restore) setError('Enter a valid primary contact email before applying a voucher.');
      return;
    }
    if (Number(context?.priceBeforeVoucher || 0) < 150) {
      if (!restore) setError('Vouchers require a website fare of at least $150.00.');
      return;
    }
    const requestId = ++requestRef.current;
    const expectedContext = contactKey(context);
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await voucherAPI.validate({
        code: normalized,
        email,
        supplierPrice: Number(context.supplierPrice),
        priceBeforeVoucher: Number(context.priceBeforeVoucher),
        passengerCount: Number(context.passengerCount),
        checkoutSessionToken: context.checkoutToken || null,
        flexAssist: Boolean(context.flexSelected),
        applicableDiscounts: Number(context.websiteDiscount || 0),
      });
      if (requestId !== requestRef.current || expectedContext !== latestContextRef.current) return;
      const verified = response?.data;
      if (!response?.success || !verified?.code || !Number.isFinite(Number(verified.appliedDiscount))) {
        throw new Error('Voucher eligibility could not be verified.');
      }
      const voucher = {
        code: verified.code,
        voucherId: verified.voucherId || null,
        appliedDiscount: Number(verified.appliedDiscount),
        finalPrice: Number(verified.finalPrice),
        priceBeforeVoucher: Number(verified.priceBeforeVoucher),
        capped: Boolean(verified.capped),
        validatedEmail: email,
        checkoutToken: context.checkoutToken || null,
        contextKey: expectedContext,
      };
      onVoucherChangeRef.current(voucher);
      sessionStorage.setItem(storageKey, JSON.stringify({
        code: voucher.code, checkoutToken: voucher.checkoutToken,
        validatedEmail: email, contextKey: expectedContext
      }));
      setCode(voucher.code);
      setMessage('Voucher verified and applied. The amount is recalculated below.');
    } catch (requestError) {
      if (requestId !== requestRef.current || expectedContext !== latestContextRef.current) return;
      if (!restore) setError(requestError?.response?.data?.error?.message
        || requestError?.userMessage || requestError?.message || 'Voucher validation failed.');
      else sessionStorage.removeItem(storageKey);
    } finally {
      if (requestId === requestRef.current) setBusy(false);
    }
  };

  // A saved code is not a price quote. Revalidate it against the live checkout
  // on entry; never trust a client-saved discount after a refresh.
  useEffect(() => {
    const key = contactKey(context);
    requestRef.current += 1;
    if (appliedVoucher && appliedVoucher.contextKey !== key) {
      onVoucherChangeRef.current(null);
      sessionStorage.removeItem(storageKey);
    }
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { saved = null; }
    if (saved?.code && saved.contextKey === key && !appliedVoucher) {
      validateCode(saved.code, true);
    }
    // This effect responds only to identity/itinerary changes, not keystrokes in the voucher box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context?.checkoutToken, context?.email, context?.supplierPrice, context?.priceBeforeVoucher, context?.passengerCount]);

  const remove = () => {
    requestRef.current += 1;
    sessionStorage.removeItem(storageKey);
    onVoucherChangeRef.current(null);
    setCode(''); setError(''); setMessage('Voucher removed.');
  };

  return (
    <section className="tfs-voucher-checkout" aria-label="Voucher or coupon">
      <div className="tfs-voucher-checkout__header">
        <div><span className="tfs-voucher-checkout__eyebrow">Have a voucher?</span><h2>Voucher / Coupon</h2></div>
        <i className="fas fa-ticket-alt" aria-hidden="true" />
      </div>
      {!appliedVoucher ? (
        <>
          <div className="tfs-voucher-checkout__controls">
            <input
              type="text" name="voucherCode" value={code}
              onChange={event => { setCode(event.target.value.toUpperCase()); setError(''); }}
              placeholder="Enter voucher code" autoComplete="off" maxLength={40}
              aria-label="Voucher code"
            />
            <button type="button" disabled={busy || disabled} onClick={() => validateCode(code)}>
              {busy ? 'Checking…' : 'Apply'}
            </button>
          </div>
          <p className="tfs-voucher-checkout__rule">Vouchers apply to eligible website fares of $150 or more. Final payable amount must meet the supplier minimum-payment rule.</p>
        </>
      ) : (
        <div className="tfs-voucher-applied">
          <div>
            <span className="tfs-voucher-applied__code">{appliedVoucher.code}</span>
            <strong>{formatUsd(appliedVoucher.appliedDiscount)} off</strong>
            <small>Eligibility is checked again when the booking is submitted.</small>
          </div>
          <button type="button" onClick={remove} disabled={disabled}>Remove</button>
        </div>
      )}
      {message && !error && <p className="tfs-voucher-message tfs-voucher-message--success" role="status">{message}</p>}
      {error && <p className="tfs-voucher-message tfs-voucher-message--error" role="alert">{error}</p>}
      {appliedVoucher && (
        <div className="tfs-voucher-price-example">
          <span>Website fare before voucher <strong>{formatUsd(appliedVoucher.priceBeforeVoucher)}</strong></span>
          <span>Voucher <strong>−{formatUsd(appliedVoucher.appliedDiscount)}</strong></span>
          <span className="tfs-voucher-price-example__final">Fare after voucher, excluding optional services <strong>{formatUsd(appliedVoucher.finalPrice)}</strong></span>
        </div>
      )}
    </section>
  );
}
