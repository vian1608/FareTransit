import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { passengerManifest, passengerLabel } from '../src/shared/utils/passengerManifest.mjs';

const root = path.resolve(process.cwd(), '..');
const template = fs.readFileSync(path.join(root, 'backend/src/integrations/resend/templates/booking-confirmation.html'), 'utf8');
const airlineLookup = fs.readFileSync(path.join(root, 'backend/src/shared/utils/airline-lookup.mjs'), 'utf8');

test('booking confirmation template uses full passenger and itinerary renderers', () => {
  assert.match(template, /bookingPassengerDetails confirmationCode/);
  assert.match(template, /bookingItineraryDetails confirmationCode/);
  assert.match(template, /Contact Email/);
  assert.match(airlineLookup, /Handlebars\.registerHelper\('bookingPassengerDetails'/);
  assert.match(airlineLookup, /Handlebars\.registerHelper\('bookingItineraryDetails'/);
  assert.match(airlineLookup, /Airline details pending/);
});

test('optional passenger fields are omitted from booking email when unset', () => {
  const source = airlineLookup.slice(airlineLookup.indexOf('function hasPassengerValue'), airlineLookup.indexOf('function renderItineraryGroupHtml'));
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const render = new Function('escapeHtml','formatDisplayDate','displayGender','displayRole','maskDocument','passengerManifest','passengerLabel', source + '; return {passengerRowsHtml,contactHtml};')(escape, String, String, String, value => '•••• ' + value.slice(-4), passengerManifest, passengerLabel);
  const html = render.passengerRowsHtml({passengers:[{firstName:'Sample',role:'child',dateOfBirth:'2021-01-29',gender:'Female',nationality:' ',passportExpiry:'Not provided'}]});
  assert.ok(html.includes('Date of Birth') && html.includes('Gender'));
  for (const label of ['Nationality','Passport / Document','Document Expiry','Not provided']) assert.ok(!html.includes(label));
  const populated = render.passengerRowsHtml({passengers:[{firstName:'Sample',nationality:'Canada',passportNumber:'AB123456',passportExpiry:'2030-01-01'}]});
  assert.ok(populated.includes('Canada') && populated.includes('3456') && populated.includes('Document Expiry'));
  assert.ok(!populated.includes('AB123456'));
  assert.equal(render.contactHtml({}), '');
  assert.ok(!render.contactHtml({email:'test@example.com'}).includes('Contact Phone'));
});
