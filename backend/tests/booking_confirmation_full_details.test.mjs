import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import Handlebars from 'handlebars';
import { buildCanonicalItinerary } from '../src/shared/utils/airline-lookup.mjs';
import itineraryMapper from '../src/modules/itineraries/itinerary.mapper.mjs';

const root = path.resolve(process.cwd(), '..');
const templateSource = fs.readFileSync(
  path.join(root, 'backend/src/integrations/resend/templates/booking-confirmation.html'),
  'utf8'
);

test('booking confirmation renders every passenger, contact email and complete itinerary without Commercial Airline', () => {
  const booking = {
    id: 'booking-test-1',
    confirmation_code: 'TFS-2026-TEST01',
    passenger_name: 'Rakesh Sharma',
    email: '',
    contacts: [{ email: 'harshitasingh1605@gmail.com', phone_number: '+1 555 111 2222' }],
    travellers: [
      {
        role: 'adult',
        title: 'Mr',
        first_name: 'Rakesh',
        last_name: 'Sharma',
        date_of_birth: '1980-04-10',
        gender: 'M',
        nationality: 'India',
        passport_number: 'P1234567',
        passport_expiry: '2030-05-01'
      },
      {
        role: 'adult',
        title: 'Ms',
        first_name: 'Priya',
        last_name: 'Sharma',
        date_of_birth: '1984-08-20',
        gender: 'F',
        nationality: 'India',
        passport_number: 'P7654321',
        passport_expiry: '2031-06-01'
      }
    ],
    flights: [
      {
        leg: 'outbound',
        airline_name: 'Commercial Airline',
        carrier_code: '',
        flight_number: 'UA 2204',
        departure_airport: 'EWR',
        arrival_airport: 'IAH',
        departure_date: '2026-08-12',
        arrival_date: '2026-08-12',
        departure_time_str: '12:00',
        arrival_time_str: '14:51',
        cabin_class: 'Economy'
      },
      {
        leg: 'outbound',
        airline_name: 'Commercial Airline',
        carrier_code: '',
        flight_number: 'UA 1675',
        departure_airport: 'IAH',
        arrival_airport: 'MDE',
        departure_date: '2026-08-12',
        arrival_date: '2026-08-12',
        departure_time_str: '16:25',
        arrival_time_str: '21:10',
        cabin_class: 'Economy'
      },
      {
        leg: 'return',
        airline_name: 'Commercial Airline',
        carrier_code: '',
        flight_number: 'UA 1676',
        departure_airport: 'MDE',
        arrival_airport: 'IAH',
        departure_date: '2026-10-21',
        arrival_date: '2026-10-21',
        departure_time_str: '09:45',
        arrival_time_str: '14:33',
        cabin_class: 'Economy'
      },
      {
        leg: 'return',
        airline_name: 'Commercial Airline',
        carrier_code: '',
        flight_number: 'UA 700',
        departure_airport: 'IAH',
        arrival_airport: 'EWR',
        departure_date: '2026-10-21',
        arrival_date: '2026-10-21',
        departure_time_str: '16:45',
        arrival_time_str: '21:28',
        cabin_class: 'Economy'
      }
    ]
  };

  const itinerary = buildCanonicalItinerary(booking);
  assert.equal(itinerary.outbound.length, 2);
  assert.equal(itinerary.return.length, 2);
  assert.equal(itinerary.outbound[0].airlineName, 'United Airlines');
  assert.equal(itinerary.outbound[0].carrierCode, 'UA');
  assert.equal(itinerary.outbound[0].flightNumber, '2204');

  const html = Handlebars.compile(templateSource)({
    emailHeaderSubtitle: 'FLIGHT RESERVATION CONFIRMATION',
    confirmationCode: booking.confirmation_code,
    passengerFirstName: 'Rakesh',
    passengerName: booking.passenger_name,
    passengerCount: '2',
    customerEmail: 'harshitasingh1605@gmail.com',
    currencySymbol: '$',
    amountPaid: '910.00',
    currency: 'USD',
    customerPaymentStatus: 'Payment Under Process'
  });

  assert.match(html, /Rakesh Sharma/);
  assert.match(html, /Priya Sharma/);
  assert.match(html, /Apr 10, 1980/);
  assert.match(html, /Aug 20, 1984/);
  assert.match(html, />Male</);
  assert.match(html, />Female</);
  assert.match(html, /harshitasingh1605@gmail\.com/);
  assert.match(html, /United Airlines/);
  assert.match(html, /UA 2204/);
  assert.match(html, /EWR/);
  assert.match(html, /IAH/);
  assert.match(html, /MDE/);
  assert.match(html, />Outbound</);
  assert.match(html, />Return</);
  assert.doesNotMatch(html, /Commercial Airline/i);
});

test('itinerary mapper infers carrier and never persists Commercial Airline placeholder', () => {
  const [row] = itineraryMapper.toDatabaseRows('booking-1', {
    airline: 'Commercial Airline',
    flightNumber: 'UA 2204',
    departure: { airport: 'EWR', date: '2026-08-12', time: '12:00' },
    arrival: { airport: 'IAH', date: '2026-08-12', time: '14:51' },
    class: 'Economy'
  }, 'outbound', 'one-way');

  assert.equal(row.carrier_code, 'UA');
  assert.equal(row.airline_name, 'United Airlines');
  assert.equal(row.flight_number, '2204');
  assert.notEqual(row.airline_name, 'Commercial Airline');
});

test('confirmation HTML groups child and both infant seating types without calling all passengers adults', () => {
  const booking = {id:'manifest-test', confirmation_code:'MANIFEST-TEST', travellers:[{role:'adult',first_name:'Adult',last_name:'Example'},{role:'child',first_name:'Child',last_name:'Example'},{role:'infant',infant_type:'ON_LAP',first_name:'Lap',last_name:'Example'},{role:'infant',infant_type:'IN_SEAT',first_name:'Seat',last_name:'Example'}]};
  buildCanonicalItinerary(booking);
  const html=Handlebars.compile('{{{bookingPassengerDetails confirmationCode}}}')({confirmationCode:booking.confirmation_code});
  for(const label of ['Adults (1)','Children (1)','Infants on Lap (1)','Infants in Seat (1)','Infant on Lap (INF)','Infant in Seat (INF)','3 occupied seats']) assert.ok(html.includes(label),label);
});

test('booking email uses the correct local airline logo on each outbound, connection and return segment', async () => {
  const { renderEmailItineraryHtml } = await import('../src/modules/emails/email-itinerary-renderer.mjs');
  const { emailAirlineLogoCell } = await import('../src/shared/utils/email-airline-logo.mjs');
  const booking={confirmation_code:'LOGO-TEST',flights:[
    {leg:'outbound',carrier_code:'DL',flight_number:'DL 709',departure_airport:'JFK',arrival_airport:'ATL',departure_date:'2026-12-22',arrival_date:'2026-12-22',departure_time_str:'17:30',arrival_time_str:'19:30'},
    {leg:'outbound',carrier_code:'AA',flight_number:'AA 120',departure_airport:'ATL',arrival_airport:'SAN',departure_date:'2026-12-22',arrival_date:'2026-12-22',departure_time_str:'20:30',arrival_time_str:'23:00'},
    {leg:'return',carrier_code:'DL',flight_number:'DL 683',departure_airport:'SAN',arrival_airport:'JFK',departure_date:'2027-01-02',arrival_date:'2027-01-02',departure_time_str:'12:00',arrival_time_str:'20:38'}
  ]};
  const itinerary=buildCanonicalItinerary(booking);
  for(const html of [Handlebars.compile('{{{bookingItineraryDetails confirmationCode}}}')({confirmationCode:booking.confirmation_code}),renderEmailItineraryHtml(itinerary)]){
    assert.deepEqual([...html.matchAll(/src="https:\/\/www\.faretransit\.com\/assets\/airlines\/([a-z0-9]+)\.png"/g)].map(m=>m[1]),['dl','aa','dl']);
    assert.match(html,/Delta Air Lines/);
    assert.match(html,/American Airlines/);
    assert.match(html,/DL 709/);
    assert.match(html,/DL 683/);
  }
  for(const code of ['','ZZ','../dl','DL" onerror="x'])assert.equal(emailAirlineLogoCell(code,'Unknown'), '');
  assert.match(emailAirlineLogoCell('dl','<Example>'),/alt="&lt;Example&gt; logo"/);
  for(const code of ['dl','aa'])assert.ok(fs.existsSync(path.join(root,'frontend/public/assets/airlines',code+'.png')));
});

test('short booking reference is displayed without year but public links use an unguessable locator',async()=>{
 const {isShortFlightReference,publicBookingLookupUrl}=await import('../src/shared/utils/short-flight-reference.mjs');
 for(const ref of ['FT583914','FT100000','FT999999','ft583914'])assert.equal(isShortFlightReference(ref),true);
 for(const ref of ['FT-2026-ABC123','FT12345','FTABCD','FT123','FT1234567'])assert.equal(isShortFlightReference(ref),false);
 const booking={id:'8cfde7c0-5d99-4d43-8f90-5afc8bc196c1',confirmation_code:'FT583914'};
 const url=publicBookingLookupUrl(booking);
 assert.equal(url,'https://www.faretransit.com/reservation/'+booking.id);
 assert.equal(publicBookingLookupUrl({confirmation_code:'FT583914'}),'https://www.faretransit.com/my-bookings');
 assert.equal(publicBookingLookupUrl({confirmation_code:'FT-2026-ABC123'}),'https://www.faretransit.com/my-bookings?code=FT-2026-ABC123');
 const html=Handlebars.compile(templateSource)({confirmationCode:'FT583914',bookingLookupUrl:url});
 assert.ok(html.includes('FT583914'));assert.ok(html.includes(url));assert.ok(!html.includes('my-bookings?code=FT583914'));
 for(const file of ['booking-public-reservation.controller.mjs','booking-current-search.controller.mjs','booking.controller.mjs']){
   const source=fs.readFileSync(path.join(root,'backend/src/modules/bookings',file),'utf8');
   assert.match(source,/if \([^;\n]*isShortFlightReference/);
 }
});

test('public legacy payment endpoints reject six-digit display references before booking lookup',()=>{
 for(const [file,lookup] of [['paypal.controller.mjs','bookingRepository.findBookingById(bookingId)'],['whop.controller.mjs','bookingRepository.getById(bookingId)']]){
  const source=fs.readFileSync(path.join(root,'backend/src/modules/payments',file),'utf8');
  const occurrences=source.split(lookup);
  assert.equal(occurrences.length,3);
  for(let i=0;i<occurrences.length-1;i++)assert.match(occurrences[i].slice(-400),/if \(isShortFlightReference\(bookingId\)\)/);
 }
});

test('Southwest WN and all legacy asset paths share the corrected heart image', async () => {
  const { emailAirlineLogoCell, emailAirlineLogoUrl } = await import('../src/shared/utils/email-airline-logo.mjs');
  assert.match(emailAirlineLogoCell('WN','Southwest Airlines'), /wn\.png\?v=heart-2026-12/);
  assert.equal(emailAirlineLogoUrl('ZZ'), '');
  const asset=fs.readFileSync(path.join(root,'frontend/public/assets/airlines/wn.png'));
  assert.equal(asset.readUInt32BE(16),96); assert.equal(asset.readUInt32BE(20),96);
  for(const p of ['frontend/public/assets/logos/southwest.png','frontend/public/logo/southwest.png']) assert.deepEqual(fs.readFileSync(path.join(root,p)),asset);
});
test('confirmation date guard rejects a backwards January return without rewriting explicit dates', async () => {
 const { emailReturnDateError }=await import('../src/modules/emails/email-return-date-guard.mjs');
 const trip={outbound:[{departureDate:'2026-12-26'}],return:[{departureDate:'2026-01-02'}]};
 assert.match(emailReturnDateError(trip),/Verify and save the correct travel year/);
 assert.equal(trip.return[0].departureDate,'2026-01-02');
 assert.equal(emailReturnDateError({...trip,return:[{departureDate:'2027-01-02'}]}),'');
 assert.equal(emailReturnDateError({...trip,return:[]}), '');
});

test('itinerary durations account for airport timezones, overnight dates, and stop counts', async()=>{
 const {segmentDuration,segmentDetails,journeyDetails,inferImportedArrivalDate,scheduledInstant}=await import('../src/shared/utils/flight-schedule-details.mjs');
 const {renderEmailItineraryHtml,renderEmailItineraryText}=await import('../src/modules/emails/email-itinerary-renderer.mjs');
 const booking={confirmation_code:'DURATION-TEST',flights:[
 {leg:'outbound',carrier_code:'WN',flight_number:'2105',departure_airport:'HOU',arrival_airport:'LAS',departure_date:'2026-12-18',arrival_date:'2026-12-18',departure_time_str:'22:35',arrival_time_str:'23:55',stops:0},
 {leg:'return',carrier_code:'WN',flight_number:'1767',departure_airport:'LAS',arrival_airport:'HOU',departure_date:'2026-12-21',arrival_date:'2026-12-22',departure_time_str:'20:40',arrival_time_str:'01:35',stops:0}]};
 const itinerary=buildCanonicalItinerary(booking);
 assert.equal(segmentDuration(itinerary.outbound[0]),200);
 assert.equal(segmentDuration(itinerary.return[0]),175);
 const html=Handlebars.compile('{{{bookingItineraryDetails confirmationCode}}}')({confirmationCode:booking.confirmation_code});
 for(const output of [html,renderEmailItineraryHtml(itinerary),renderEmailItineraryText(itinerary)]){
  assert.match(output,/3h 20m/);assert.match(output,/2h 55m/);assert.match(output,/Non-stop/);assert.match(output,/\+1 day/);
 }
 const flight=itinerary.return[0];
 assert.equal(segmentDuration({...flight,arrivalDate:flight.departureDate}),175);
 assert.equal(inferImportedArrivalDate(flight),'2026-12-22');
 assert.equal(segmentDuration({...flight,originCode:'ZZZ'}),null);
 assert.equal(segmentDuration({...flight,originCode:'ZZZ',durationMinutes:175}),175);
 assert.match(segmentDetails({...flight,stops:1}),/1 stop/);
 assert.doesNotMatch(segmentDetails({...flight,stops:1}),/Non-stop/);
 assert.equal(scheduledInstant('2026-11-01','01:30','JFK'),null);
 assert.equal(scheduledInstant('2026-03-08','02:30','JFK'),null);
 const first={originCode:'HOU',destinationCode:'DEN',departureDate:'2026-12-18',arrivalDate:'2026-12-18',departureTime:'10:00',arrivalTime:'11:30',stops:0};
 const second={originCode:'DEN',destinationCode:'LAS',departureDate:'2026-12-18',arrivalDate:'2026-12-18',departureTime:'13:00',arrivalTime:'14:00',stops:0};
 assert.match(journeyDetails([first,second]),/6h · 1 stop/);
 assert.equal(fs.readFileSync(path.join(root,'frontend/src/shared/utils/flightScheduleDetails.js'),'utf8'),fs.readFileSync(path.join(root,'backend/src/shared/utils/flight-schedule-details.mjs'),'utf8'));
});

test('legacy same-day arrival is inferred consistently without rewriting saved itinerary',async()=>{
 const {resolveArrivalSchedule,arrivalDateForDisplay,segmentDuration,segmentDetails,journeyDetails,connectionDetails}=await import('../src/shared/utils/flight-schedule-details.mjs');
 const {renderEmailItineraryHtml,renderEmailItineraryText}=await import('../src/modules/emails/email-itinerary-renderer.mjs');
 const booking={confirmation_code:'LEGACY-OVERNIGHT-TEST',flights:[
 {leg:'outbound',carrier_code:'WN',flight_number:'2105',departure_airport:'HOU',arrival_airport:'LAS',departure_date:'2026-12-18',arrival_date:'2026-12-18',departure_time_str:'22:35',arrival_time_str:'23:55',stops:0},
 {leg:'return',carrier_code:'WN',flight_number:'1767',departure_airport:'LAS',arrival_airport:'HOU',departure_date:'2026-12-21',arrival_date:'2026-12-21',departure_time_str:'20:40',arrival_time_str:'01:35',stops:0}]};
 const before=JSON.stringify(booking);
 const itinerary=buildCanonicalItinerary(booking),seg=itinerary.return[0];
 assert.deepEqual(resolveArrivalSchedule(seg),{date:'2026-12-22',inferred:true});
 assert.equal(segmentDuration(seg),175);
 assert.equal(seg.arrivalDate,'2026-12-21');
 assert.equal(JSON.stringify(booking),before);
 const html=Handlebars.compile('{{{bookingItineraryDetails confirmationCode}}}')({confirmationCode:booking.confirmation_code});
 assert.match(html,/Dec 22, 2026/);
 for(const output of [html,renderEmailItineraryHtml(itinerary),renderEmailItineraryText(itinerary)]){
  assert.match(output,/2h 55m/);assert.match(output,/\+1 day/);assert.match(output,/Arrival date inferred/);assert.doesNotMatch(output,/Duration not confirmed/);
 }
 assert.match(journeyDetails([seg]),/2h 55m · Non-stop · Arrival date inferred/);
 const connecting={originCode:'HOU',destinationCode:'MCO',departureDate:'2026-12-22',arrivalDate:'2026-12-22',departureTime:'03:05',arrivalTime:'06:05',stops:0};
 assert.equal(connectionDetails(seg,connecting),'Layover 1h 30m');
 assert.match(journeyDetails([seg,connecting]),/6h 25m · 1 stop/);
 assert.deepEqual(resolveArrivalSchedule({...seg,arrivalDate:'2026-12-22'}),{date:'2026-12-22',inferred:false});
 assert.equal(segmentDuration({...seg,arrivalDate:'2026-12-20'}),null);
 assert.equal(segmentDuration({...seg,originCode:'ZZZ'}),null);
 assert.equal(segmentDuration({...seg,durationMinutes:60}),null);
 assert.equal(segmentDuration({...seg,originCode:'JFK',destinationCode:'BOS',departureTime:'14:00',arrivalTime:'13:00'}),null);
 assert.equal(arrivalDateForDisplay({...seg,arrivalDate:'invalid'}),'invalid');
 assert.equal(segmentDuration({...seg,arrivalDate:'2026-12-31',departureDate:'2026-12-31'}),175);
 assert.equal(arrivalDateForDisplay({...seg,arrivalDate:'2026-12-31',departureDate:'2026-12-31'}),'2027-01-01');
 assert.equal(resolveArrivalSchedule(itinerary.outbound[0]).inferred,false);
 assert.doesNotMatch(segmentDetails(itinerary.outbound[0]),/inferred/);
});
