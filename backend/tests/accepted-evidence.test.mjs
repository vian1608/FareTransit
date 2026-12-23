import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptedEvidence } from '../src/modules/authorizations/accepted-evidence.mjs';

const bookings = ['a','b'].map(id => ({id,confirmation_code:'FT'+id,authorization_token:'current'+id}));
const rows = bookings.map(b => ({
  id:'row'+b.id, booking_id:b.id, token:b.authorization_token, status:'accepted',
  authorization_snapshot:{booking_id:b.id,confirmation_code:b.confirmation_code}
}));
function database(data,error=null) {
  return {from(table) {
    assert.equal(table,'passenger_authorizations');
    return {
      select(){return this;},
      eq(field,id){
        assert.equal(field,'booking_id');
        return { data:data.filter(r=>r.booking_id===id),error,not(){return this;},order(){return this;} };
      }
    };
  }};
}
test('successive and concurrent exports always read the selected booking', async ()=>{
  const db=database(rows);
  const before=JSON.stringify(rows);
  for (const sequence of ['01','10','010','101','0011']) {
    for (const i of sequence) assert.deepEqual(await acceptedEvidence(db,bookings[i]),rows[i]);
  }
  assert.deepEqual(await Promise.all(bookings.map(b=>acceptedEvidence(db,b))),rows);
  assert.equal(JSON.stringify(rows),before);
});
test('pending records cannot mask acceptance and database changes are visible immediately',async ()=>{
  const data=[{...rows[0],status:'pending',authorization_snapshot:null}];
  const db=database(data);
  assert.equal(await acceptedEvidence(db,bookings[0]),null);
  data.push({...rows[0],token:'old'},rows[0]);
  assert.equal(await acceptedEvidence(db,bookings[0]),rows[0]);
});
test('missing, invalidated, mismatched and unavailable records fail closed',async ()=>{
  for (const field of ['revoked_at','superseded_at','declined_at'])
    assert.equal(await acceptedEvidence(database([{...rows[0],[field]:'date'}]),bookings[0]),null);
  await assert.rejects(acceptedEvidence(database([{...rows[0],authorization_snapshot:rows[1].authorization_snapshot}]),bookings[0]),/EVIDENCE_MISMATCH/);
  await assert.rejects(acceptedEvidence(database([],{}),bookings[0]),/EVIDENCE_READ_FAILED/);
});
