import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ConsultingPayment from '../payments/pages/ConsultingPaymentPage';
import journeySessionAPI from '../../shared/api/journeySessionApi';

function PaymentJourneyState({ error = '', message }) {
  return (
    <div className="consulting-payment-state">
      <div className="consulting-payment-state__card" role={error ? "alert" : "status"}>
        <i className={`fas ${error ? 'fa-exclamation-triangle' : 'fa-circle-notch fa-spin'}`} data-error={error ? "true" : "false"} aria-hidden="true" />
        <h2>{error ? 'Secure payment link needs attention' : 'Preparing your secure payment link'}</h2>
        <p>{error || message}</p>
        {error && <a href="/contact">Contact support about this payment link</a>}
      </div>
    </div>
  );
}

export function PaymentBootstrap() {
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    journeySessionAPI.createPayment({ serviceId: 'urgent', billing: null })
      .then((response) => {
        if (cancelled) return;
        const token = response?.data?.token;
        if (!token) throw new Error('The server did not return a payment-session link.');
        sessionStorage.setItem('paymentSessionToken', token);
        navigate(`/payment/${encodeURIComponent(token)}`, { replace: true });
      })
      .catch((err) => !cancelled && setError(err?.userMessage || err?.message || 'Unable to create a secure payment link.'));
    return () => { cancelled = true; };
  }, [navigate]);

  return <PaymentJourneyState error={error} message="Creating an opaque payment-session ID so this form can be refreshed, duplicated, or copied without exposing billing details in the URL." />;
}

export function TokenizedPaymentPage() {
  const { paymentToken } = useParams();
  const [state, setState] = useState({ loading: true, error: '', payload: null });

  useEffect(() => {
    let cancelled = false;
    journeySessionAPI.getPayment(paymentToken)
      .then((response) => {
        if (cancelled) return;
        const payload = response?.data?.payload || {};
        sessionStorage.setItem('paymentSessionToken', paymentToken);
        setState({ loading: false, error: '', payload });
      })
      .catch((err) => !cancelled && setState({ loading: false, error: err?.userMessage || err?.message || 'Unable to restore this secure payment link.', payload: null }));
    return () => { cancelled = true; };
  }, [paymentToken]);

  if (state.loading || state.error) {
    return <PaymentJourneyState error={state.error} message="Restoring the non-sensitive service and billing context attached to this payment link." />;
  }

  return <ConsultingPayment paymentToken={paymentToken} initialSession={state.payload} />;
}
