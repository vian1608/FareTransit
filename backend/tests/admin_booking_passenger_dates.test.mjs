import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passengerCategory, categoryForTrip, itineraryDateError, isCalendarDate, rolloverYear } from '../src/shared/utils/adminBookingRules.mjs';
import { normalizeAdminBookingPayload } from '../src/modules/bookings/admin-booking-normalization.mjs';
const today = '2026-12-02';
const out = { departure_date: '2026-12-22', arrival_date: '2026-12-22', destination_airport: 'SAN' };
const back = { departure_date: '2027-01-02', origin_airport: 'SAN' };
test('mixed passengers use travel date, not an adult default', () => {
  assert.equal(passengerCategory('1985-01-01', out.departure_date, today).role, 'adult');
  assert.equal(passengerCategory('2018-06-15', out.departure_date, today).role, 'child');
  assert.equal(passengerCategory('2025-07-15', out.departure_date, today).role, 'infant');
  assert.equal(passengerCategory('2014-12-22', out.departure_date, today).role, 'adult');
  assert.equal(passengerCategory('2024-12-22', out.departure_date, today).role, 'child');
  assert.equal(passengerCategory('2014-12-23', out.departure_date, today).role, 'child');
  assert.equal(passengerCategory('2026-12-03', out.departure_date, today), null);
  assert.equal(isCalendarDate('2026-02-30'), false);
  assert.equal(isCalendarDate('2024-02-29'), true);
});
test('December outbound and January return require correct chronological year', () => {
  assert.equal(itineraryDateError([out, back]), '');
  assert.match(itineraryDateError([out, {...back, departure_date: '2026-01-02'}]), /travel year/);
  assert.match(itineraryDateError([out, {...back, departure_date: '2027-02-30'}]), /valid departure date/);
  assert.equal(rolloverYear('2026-12-22','2026-01-02',true,true),2027);
  assert.equal(rolloverYear('2026-12-22','2026-01-02',false,true),null);
  assert.equal(rolloverYear('2026-12-22','2026-01-02',true,false),null);
});
test('fare-category change during travel is flagged', () => {
  assert.match(categoryForTrip('2014-12-28', [out, back], today).error, /boundary/);
  assert.match(categoryForTrip('2024-12-28', [out, back], today).error, /boundary/);
  assert.equal(categoryForTrip('2018-06-15', [out, back], today).role, 'child');
});
test('frontend and backend calendar rules stay identical', () => {
  assert.equal(readFileSync(new URL('../../frontend/src/shared/utils/adminBookingRules.js', import.meta.url), 'utf8'), readFileSync(new URL('../src/shared/utils/adminBookingRules.mjs', import.meta.url), 'utf8'));
});

test('admin request normalizes the original incorrect adult role before service wrappers', () => {
  const payload = { actionType: 'create_without_payment', flight: { tripType: 'round_trip', outbound: [out], return: [back] }, passengers: [{ firstName: 'Primary', lastName: 'Test', role: 'adult', dateOfBirth: '1980-01-01' }, { firstName: 'Test', lastName: 'Child', role: 'adult', dateOfBirth: '2018-06-15' }] };
  assert.equal(normalizeAdminBookingPayload(payload).passengers[1].role, 'child');
  assert.throws(() => normalizeAdminBookingPayload({ ...payload, flight: { ...payload.flight, return: [{...back, departure_date: '2026-01-02'}] } }), /travel year/);
});

test('DOB typing rejects random digits, impossible dates and future DOB; valid paste normalizes', async () => {
  const { parseDobInput } = await import('../src/shared/utils/adminBookingRules.mjs');
  for (const raw of ['323232','13/12/1995','04/31/1995','02/29/2025','12/31/2099','123456789','1013','abc10131985']) {
    assert.equal(parseDobInput(raw,today).iso,'',raw);
    assert.ok(parseDobInput(raw,today).error,raw);
  }
  assert.deepEqual(parseDobInput('10131985',today),{display:'10/13/1985',iso:'1985-10-13',error:''});
  assert.equal(parseDobInput('2024-02-29',today).iso,'2024-02-29');
  assert.equal(parseDobInput('',today).iso,'');
});
test('middle names are optional and preserve structured names and primary eligibility', async () => {
  const { fullPassengerName, eligibleNewPrimary } = await import('../src/shared/utils/adminBookingRules.mjs');
  assert.equal(fullPassengerName({firstName:'Mary Jane',middleName:'Anne Louise',lastName:"O’Connor"}),'Mary Jane Anne Louise O’Connor');
  assert.equal(fullPassengerName({first_name:'Mary Jane',last_name:'Doe'}),'Mary Jane Doe');
  assert.equal(eligibleNewPrimary({dateOfBirth:'2008-12-03'},today),false);
  assert.equal(eligibleNewPrimary({dateOfBirth:'2008-12-02'},today),true);
  const payload = {actionType:'create_without_payment',flight:{tripType:'one_way',outbound:[out]},passengers:[{firstName:'Mary Jane',middleName:'Anne Louise',lastName:'Doe',dateOfBirth:'1980-01-01'}]};
  assert.equal(normalizeAdminBookingPayload(payload).passengers[0].middleName,'Anne Louise');
  assert.throws(()=>normalizeAdminBookingPayload({...payload,passengers:[{...payload.passengers[0],dateOfBirth:'2012-01-01'}]}),/18 or older/);
});

test('mixed fare classes and lap/seat types persist through admin normalization', async () => {
  const { passengerManifest, manifestText, lapInfantError } = await import('../src/shared/utils/passengerManifest.mjs');
  const { renderPassengerManifestHtml } = await import('../src/modules/emails/passenger-manifest-renderer.mjs');
  const rows = [{firstName:'Alex',middleName:'Morgan',lastName:'Example',dateOfBirth:'1980-01-01'},{firstName:'Child',lastName:'Example',dateOfBirth:'2018-06-15'},{firstName:'Lap',lastName:'Example',dateOfBirth:'2025-07-15',infantType:'ON_LAP'},{firstName:'Seat',lastName:'Example',dateOfBirth:'2025-06-15',infant_type:'IN_SEAT'}];
  const payload={actionType:'create_without_payment',flight:{tripType:'round_trip',outbound:[out],return:[back]},passengers:rows};
  const normalized=normalizeAdminBookingPayload(payload).passengers;
  assert.deepEqual(normalized.map(p=>[p.role,p.infant_type]),[['adult',null],['child',null],['infant','ON_LAP'],['infant','IN_SEAT']]);
  const m=passengerManifest(normalized);
  assert.deepEqual([m.total,m.adults,m.children,m.lap,m.seat,m.occupiedSeats],[4,1,1,1,1,3]);
  assert.match(manifestText(normalized),/Alex Morgan Example/);
  const html=renderPassengerManifestHtml(normalized);
  for(const label of ['Adult (ADT)','Child (CHD)','Infant on Lap (INF)','Infant in Seat (INF)','3 occupied seat(s)']) assert.ok(html.includes(label));
  assert.ok(renderPassengerManifestHtml([{role:'adult',firstName:'<script>'}]).includes('&lt;script&gt;'));
  assert.equal(passengerManifest([{firstName:'Legacy'}]).occupiedSeats,null);
  assert.equal(passengerManifest([{role:'infant'}]).occupiedSeats,null);
  assert.equal(passengerManifest([]).total,0);
  assert.match(lapInfantError([{role:'adult'},{role:'infant',infantType:'ON_LAP'},{role:'infant',infantType:'ON_LAP'}]),/more lap infants/);
  assert.throws(()=>normalizeAdminBookingPayload({...payload,passengers:rows.map((p,i)=>i===2?{...p,infantType:''}:p)}),/Select infant/);
  assert.throws(()=>normalizeAdminBookingPayload({...payload,passengers:[...rows,{firstName:'Lap2',lastName:'Example',dateOfBirth:'2025-07-15',infantType:'ON_LAP'}]}),/more lap infants/);
});
test('manifest rules stay identical and snapshot, editor, and delivery paths carry the infant type', () => {
  assert.equal(readFileSync(new URL('../../frontend/src/shared/utils/passengerManifest.js',import.meta.url),'utf8'),readFileSync(new URL('../src/shared/utils/passengerManifest.mjs',import.meta.url),'utf8'));
  const snapshot=readFileSync(new URL('../src/modules/authorizations/authorization-snapshot.service.mjs',import.meta.url),'utf8');
  const controller=readFileSync(new URL('../src/modules/admin/admin.passenger.controller.mjs',import.meta.url),'utf8');
  const delivery=readFileSync(new URL('../src/integrations/resend/resend.service.mjs',import.meta.url),'utf8');
  assert.match(snapshot,/infantType: infantTravelType\(t\)/);
  assert.match(controller,/infant_type: passenger\.infant_type/);
  assert.match(controller,/t\.infant_type \?\? null/);
  assert.match(delivery,/renderPassengerManifestHtml\(snapshot\.passenger\?\.travellers/);
  assert.match(delivery,/appendPassengerManifest\(template\(templateData\), booking\)/);
  const renderer=readFileSync(new URL('../src/shared/utils/airline-lookup.mjs',import.meta.url),'utf8');
  assert.match(renderer,/const roleLabel = passengerLabel\(p\)/);
});
