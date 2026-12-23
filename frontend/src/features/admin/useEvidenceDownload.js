import { useLayoutEffect, useRef } from 'react';

export async function downloadEvidence(booking, signal) {
  const response = await fetch('/api/admin/bookings/' + encodeURIComponent(booking.id) + '/authorization-pdf', {
    headers: { Authorization: 'Bearer ' + localStorage.getItem('token') },
    cache: 'no-store', signal
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const safe = ['BOOKING_NOT_FOUND','EVIDENCE_NOT_FOUND','EVIDENCE_MISMATCH','EVIDENCE_READ_FAILED','PDF_RENDER_FAILED','EVIDENCE_LOAD_FAILED'];
    throw Error(safe.includes(data?.error?.code) ? data.error.message : 'Evidence download failed. Check your session and try again.');
  }
  if (response.headers.get('X-Evidence-Booking-Id') !== booking.id ||
      !response.headers.get('Content-Type')?.startsWith('application/pdf')) throw Error('Could not verify this booking’s PDF.');
  const blob = await response.blob();
  if (signal.aborted) return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'authorization-' + (booking.confirmation_code || booking.id) + '.pdf';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function useEvidenceDownload(booking, setBusy, message, route) {
  const active = useRef(null);
  useLayoutEffect(() => {
    setBusy('pdf', false);
    return () => {
      active.current?.abort();
      active.current = null;
    };
    // Only reset on navigation, not on new function identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking?.id, route]);
  return async () => {
    if (!booking?.id || active.current) return;
    if (route && route !== booking.id && route !== booking.confirmation_code) {
      message('emails','error','Refresh the booking before downloading evidence.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy('pdf',true);
    message('emails','info','Generating authorization evidence PDF…');
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      await downloadEvidence(booking,controller.signal);
      if (active.current === controller && !controller.signal.aborted)
        message('emails','success','Authorization evidence PDF downloaded.');
    } catch (error) {
      if (active.current === controller) message('emails','error',
        error.name === 'AbortError' ? 'PDF generation timed out.' : error.message);
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setBusy('pdf',false);
      }
    }
  };
}
