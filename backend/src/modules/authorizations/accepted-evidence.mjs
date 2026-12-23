// Evidence is read from durable storage on every request, including warm workers.
export async function acceptedEvidence(db, booking, testRows) {
  const result = testRows ? {data: Array.from(testRows).filter(r => r.booking_id === booking.id)}
    : await db.from('passenger_authorizations').select('*').eq('booking_id', booking.id)
      .not('authorization_snapshot','is',null).order('authorization_revision',{ascending:false,nullsFirst:false})
      .order('created_at',{ascending:false}).order('id',{ascending:false});
  if (result.error || !Array.isArray(result.data)) throw Error('EVIDENCE_READ_FAILED');
  const accepted = result.data.filter(row =>
    row.booking_id === booking.id && !row.revoked_at && !row.superseded_at && !row.declined_at &&
    ['ACCEPTED','AUTHORIZED','CONSUMED'].includes(String(row.status || row.authorization_status).toUpperCase()) &&
    row.authorization_snapshot);
  const current = booking.authorization_token;
  const row = (current && accepted.find(r => r.token === current || r.authorization_token === current))
    || accepted[0];
  if (!row) return null;
  const snap = row.authorization_snapshot;
  if (typeof snap !== 'object' || Array.isArray(snap) || !Object.keys(snap).length ||
      (snap.booking_id && snap.booking_id !== booking.id) ||
      (snap.confirmation_code && snap.confirmation_code !== booking.confirmation_code) ||
      (!snap.booking_id && !snap.confirmation_code)) {
    throw Object.assign(Error('EVIDENCE_MISMATCH'), {authorizationId:row.id});
  }
  return row;
}
