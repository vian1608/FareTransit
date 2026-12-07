import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { boGet, boPost } from './backofficeApi';
import { useBackOfficeAuth } from './BackOfficeAuthContext';
import './BookingTrash.css';

const endpoint = (type, id) => '/bookings/trash/' + encodeURIComponent(type) + '/' + encodeURIComponent(id);
function TrashIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>;
}
export function BookingActions({ row, href, onChanged, onError, canTrash }) {
  const [busy, setBusy] = useState(false);
  const move = async () => {
    if (busy || !window.confirm('Move booking ' + row.reference + ' to Trash? It can be restored within 7 days. This does not cancel the reservation or issue a refund.')) return;
    setBusy(true);
    onError('');
    try { await boPost(endpoint(row.type, row.id), {}); onChanged(); }
    catch (error) { onError(error.message || 'Unable to move booking to Trash.'); }
    finally { setBusy(false); }
  };
  return <div className="booking-row-actions">
    <Link className="ops-open-link" to={href}>View →</Link>
    {canTrash && <button type="button" className="booking-trash-icon" title="Move to Trash" aria-label={'Move booking ' + row.reference + ' to Trash'} disabled={busy} onClick={move}><TrashIcon /></button>}
  </div>;
}
const displayDate = value => value ? new Date(value).toLocaleString() : 'Not available';
function remaining(value, now) {
  const ms = new Date(value).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const hours = Math.ceil(ms / 3600000);
  return hours >= 24 ? Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h' : hours + 'h';
}
export default function BookingTrashPage() {
  const { profile } = useBackOfficeAuth();
  const allowed = profile?.canManageBookingTrash === true;
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    setLoading(true);
    setError('');
    boGet('/bookings/trash?offset=' + offset)
      .then(data => { if (active) setRows(Array.isArray(data) ? data : []); })
      .catch(error => { if (active) { setRows([]); setError(error.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [allowed, offset, refresh]);
  const restore = async row => {
    if (busy || !row.restorable || Date.parse(row.purge_at) <= Date.now() || !window.confirm('Restore booking ' + row.reference + '?')) return;
    setBusy(row.service_type + ':' + row.id); setError('');
    try {
      await boPost(endpoint(row.service_type, row.id) + '/restore', {});
      setRows(current => current.filter(x => x.id !== row.id || x.service_type !== row.service_type));
      setRefresh(value => value + 1);
    } catch (error) { setError(error.message || 'Unable to restore booking.'); }
    finally { setBusy(''); }
  };
  if (!allowed) return <div className="ops-card" role="alert">Booking Trash is unavailable or you do not have owner access. <Link to="/admin/bookings">Back to bookings</Link></div>;
  return <>
    <div className="ops-page-title"><div><div className="ops-eyebrow">Bookings</div><h1>Trash</h1><p>Restore bookings within seven days. Expired bookings await permanent cleanup or retention review.</p></div><div className="ops-title-actions"><Link className="bo-button secondary" to="/admin/bookings">Back to bookings</Link></div></div>
    {error && <div className="ops-card ops-error" role="alert">{error}</div>}
    {loading ? <div className="ops-card ops-empty" role="status">Loading Trash…</div> :
      <div className="ops-card ops-card--table"><div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>Reference</th><th>Customer</th><th>Service</th><th>Status</th><th>Deleted by</th><th>Deleted at</th><th>Expires at</th><th>Remaining</th><th>Action</th></tr></thead>
        <tbody>{rows.map(row => {
          const key = row.service_type + ':' + row.id;
          const restorable = row.restorable && Date.parse(row.purge_at) > now;
          return <tr key={key}><td>{row.reference}</td><td>{row.customer_name || 'Customer'}</td><td>{row.service_type}</td><td>{row.status}</td><td>{row.deleted_by || 'Owner'}</td><td>{displayDate(row.deleted_at)}</td><td>{displayDate(row.purge_at)}</td><td>{restorable ? remaining(row.purge_at, now) : (row.hold_reason || 'Expired')}</td><td><button type="button" className="booking-trash-restore" disabled={!restorable || !!busy} onClick={() => restore(row)}>{busy === key ? 'Restoring…' : 'Restore'}</button></td></tr>;
        })}</tbody>
      </table>{!rows.length && !error && <div className="ops-empty">Trash is empty on this page.</div>}</div>
      <div className="booking-trash-pagination"><button type="button" disabled={offset === 0 || !!busy} onClick={() => setOffset(v => Math.max(0, v - 100))}>Previous</button><span>Page {Math.floor(offset / 100) + 1}</span><button type="button" disabled={rows.length < 100 || !!busy} onClick={() => setOffset(v => v + 100)}>Next</button></div></div>}
  </>;
}
