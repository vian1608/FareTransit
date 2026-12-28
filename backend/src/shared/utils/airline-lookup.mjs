import {classify,inbound,resolvePair} from './journey-type.mjs';
import { segmentDetails, journeyDetails, arrivalDayLabel, connectionDetails, stopCount, explicitDurationMinutes, arrivalDateForDisplay } from './flight-schedule-details.mjs';
import { emailAirlineLogoCell, emailAirlineLogoUrl } from './email-airline-logo.mjs';
import { passengerManifest, passengerLabel } from './passengerManifest.mjs';
import Handlebars from 'handlebars';
import { orderedPrimaryPassengers, resolvePrimaryPassengerName } from '../../modules/bookings/primary-passenger.mjs';

/**
 * Canonical Airline Lookup Service & Itinerary Builder
 * Shared airline directory & normalized itinerary mapper across emails, PDF evidence, and UI.
 */
export const AIRLINE_DIRECTORY = [
  { name: 'United Airlines', iataCode: 'UA', icaoCode: 'UAL', logoUrl: '/airlines/ua.png' },
  { name: 'Delta Air Lines', iataCode: 'DL', icaoCode: 'DAL', logoUrl: '/airlines/dl.png' },
  { name: 'American Airlines', iataCode: 'AA', icaoCode: 'AAL', logoUrl: '/airlines/aa.png' },
  { name: 'Southwest Airlines', iataCode: 'WN', icaoCode: 'SWA', logoUrl: '/airlines/wn.png' },
  { name: 'Alaska Airlines', iataCode: 'AS', icaoCode: 'ASA', logoUrl: '/airlines/as.png' },
  { name: 'JetBlue', iataCode: 'B6', icaoCode: 'JBU', logoUrl: '/airlines/b6.png' },
  { name: 'Spirit Airlines', iataCode: 'NK', icaoCode: 'NKS', logoUrl: '/airlines/nk.png' },
  { name: 'Frontier Airlines', iataCode: 'F9', icaoCode: 'FFT', logoUrl: '/airlines/f9.png' },
  { name: 'Air Canada', iataCode: 'AC', icaoCode: 'ACA', logoUrl: '/airlines/ac.png' },
  { name: 'British Airways', iataCode: 'BA', icaoCode: 'BAW', logoUrl: '/airlines/ba.png' },
  { name: 'Virgin Atlantic', iataCode: 'VS', icaoCode: 'VIR', logoUrl: '/airlines/vs.png' },
  { name: 'Lufthansa', iataCode: 'LH', icaoCode: 'DLH', logoUrl: '/airlines/lh.png' },
  { name: 'Air France', iataCode: 'AF', icaoCode: 'AFR', logoUrl: '/airlines/af.png' },
  { name: 'KLM', iataCode: 'KL', icaoCode: 'KLM', logoUrl: '/airlines/kl.png' },
  { name: 'Emirates', iataCode: 'EK', icaoCode: 'UAE', logoUrl: '/airlines/ek.png' },
  { name: 'Qatar Airways', iataCode: 'QR', icaoCode: 'QTR', logoUrl: '/airlines/qr.png' },
  { name: 'Royal Air Maroc', iataCode: 'AT', icaoCode: 'RAM', logoUrl: '/airlines/at.png' },
  { name: 'Turkish Airlines', iataCode: 'TK', icaoCode: 'THY', logoUrl: '/airlines/tk.png' },
  { name: 'Singapore Airlines', iataCode: 'SQ', icaoCode: 'SIA', logoUrl: '/airlines/sq.png' },
  { name: 'Cathay Pacific', iataCode: 'CX', icaoCode: 'CPA', logoUrl: '/airlines/cx.png' },
  { name: 'Qantas', iataCode: 'QF', icaoCode: 'QFA', logoUrl: '/airlines/qf.png' },
  { name: 'ANA (All Nippon Airways)', iataCode: 'NH', icaoCode: 'ANA', logoUrl: '/airlines/nh.png' },
  { name: 'Japan Airlines', iataCode: 'JL', icaoCode: 'JAL', logoUrl: '/airlines/jl.png' },
  { name: 'Etihad Airways', iataCode: 'EY', icaoCode: 'ETD', logoUrl: '/airlines/ey.png' },
  { name: 'ITA Airways', iataCode: 'AZ', icaoCode: 'ITY', logoUrl: '/airlines/az.png' },
  { name: 'Iberia', iataCode: 'IB', icaoCode: 'IBE', logoUrl: '/airlines/ib.png' },
  { name: 'Finnair', iataCode: 'AY', icaoCode: 'FIN', logoUrl: '/airlines/ay.png' },
  { name: 'SAS Scandinavian Airlines', iataCode: 'SK', icaoCode: 'SAS', logoUrl: '/airlines/sk.png' },
  { name: 'Swiss International Air Lines', iataCode: 'LX', icaoCode: 'SWR', logoUrl: '/airlines/lx.png' },
  { name: 'Austrian Airlines', iataCode: 'OS', icaoCode: 'AUA', logoUrl: '/airlines/os.png' },
  { name: 'Brussels Airlines', iataCode: 'SN', icaoCode: 'BEL', logoUrl: '/airlines/sn.png' },
  { name: 'TAP Air Portugal', iataCode: 'TP', icaoCode: 'TAP', logoUrl: '/airlines/tp.png' },
  { name: 'Icelandair', iataCode: 'FI', icaoCode: 'ICE', logoUrl: '/airlines/fi.png' },
  { name: 'Aer Lingus', iataCode: 'EI', icaoCode: 'EIN', logoUrl: '/airlines/ei.png' },
  { name: 'LOT Polish Airlines', iataCode: 'LO', icaoCode: 'LOT', logoUrl: '/airlines/lo.png' },
  { name: 'Air India', iataCode: 'AI', icaoCode: 'AIC', logoUrl: '/airlines/ai.png' },
  { name: 'IndiGo', iataCode: '6E', icaoCode: 'IGO', logoUrl: '/airlines/6e.png' },
  { name: 'Vistara', iataCode: 'UK', icaoCode: 'VTI', logoUrl: '/airlines/uk.png' },
  { name: 'Malaysia Airlines', iataCode: 'MH', icaoCode: 'MAS', logoUrl: '/airlines/mh.png' },
  { name: 'AirAsia', iataCode: 'AK', icaoCode: 'AXM', logoUrl: '/airlines/ak.png' },
  { name: 'Philippine Airlines', iataCode: 'PR', icaoCode: 'PAL', logoUrl: '/airlines/pr.png' },
  { name: 'EVA Air', iataCode: 'BR', icaoCode: 'EVA', logoUrl: '/airlines/br.png' },
  { name: 'China Airlines', iataCode: 'CI', icaoCode: 'CAL', logoUrl: '/airlines/ci.png' },
  { name: 'Korean Air', iataCode: 'KE', icaoCode: 'KAL', logoUrl: '/airlines/ke.png' },
  { name: 'Asiana Airlines', iataCode: 'OZ', icaoCode: 'AAR', logoUrl: '/airlines/oz.png' },
  { name: 'Saudia', iataCode: 'SV', icaoCode: 'SVA', logoUrl: '/airlines/sv.png' },
  { name: 'Ethiopian Airlines', iataCode: 'ET', icaoCode: 'ETH', logoUrl: '/airlines/et.png' },
  { name: 'EgyptAir', iataCode: 'MS', icaoCode: 'MSR', logoUrl: '/airlines/ms.png' },
  { name: 'Royal Jordanian', iataCode: 'RJ', icaoCode: 'RJA', logoUrl: '/airlines/rj.png' },
  { name: 'Avianca', iataCode: 'AV', icaoCode: 'AVA', logoUrl: '/airlines/av.png' },
  { name: 'Copa Airlines', iataCode: 'CM', icaoCode: 'CMP', logoUrl: '/airlines/cm.png' },
  { name: 'LATAM Airlines', iataCode: 'LA', icaoCode: 'LAN', logoUrl: '/airlines/la.png' },
  { name: 'Aeromexico', iataCode: 'AM', icaoCode: 'AMX', logoUrl: '/airlines/am.png' },
  { name: 'Volaris', iataCode: 'Y4', icaoCode: 'VOI', logoUrl: '/airlines/y4.png' },
  { name: 'Viva Aerobus', iataCode: 'VB', icaoCode: 'VIV', logoUrl: '/airlines/vb.png' },
  { name: 'Azul Brazilian Airlines', iataCode: 'AD', icaoCode: 'AZU', logoUrl: '/airlines/ad.png' },
  { name: 'GOL Linhas Aereas', iataCode: 'G3', icaoCode: 'GLO', logoUrl: '/airlines/g3.png' }
];

const AIRLINE_MAP = new Map(AIRLINE_DIRECTORY.map(a => [a.iataCode, a.name]));
const AIRLINE_NAME_TO_CODE = new Map(AIRLINE_DIRECTORY.map(a => [a.name.toLowerCase(), a.iataCode]));
const presentationCache = new Map();
const MAX_PRESENTATION_CACHE = 300;

const genericAirlineName = value => {
  const text = String(value || '').trim().toLowerCase();
  return !text || text === 'airline' || text === 'mixed' || text.includes('commercial airline') || text.includes('information unavailable') || text.includes('unknown airline');
};

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

function formatDisplayDate(value) {
  if (!value) return 'Not provided';
  const raw = String(value).slice(0, 10);
  const date = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function formatDisplayTime(value) {
  if (!value) return '—';
  const raw = String(value).trim();
  const match = raw.match(/^(\d{1,2}):?(\d{2})/);
  if (!match) return escapeHtml(raw);
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${minute} ${suffix}`;
}

function displayGender(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (['M', 'MALE'].includes(normalized)) return 'Male';
  if (['F', 'FEMALE'].includes(normalized)) return 'Female';
  if (['X', 'OTHER', 'NON-BINARY', 'NONBINARY'].includes(normalized)) return 'Other';
  return value ? String(value) : 'Not provided';
}

function displayRole(value) {
  const normalized = String(value || 'adult').trim().toLowerCase();
  if (normalized === 'child') return 'Child';
  if (normalized === 'infant') return 'Infant';
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : 'Adult';
}

function maskDocument(value) {
  const raw = String(value || '').trim();
  if (!raw) return 'Not provided';
  return raw.length <= 4 ? `•••• ${escapeHtml(raw)}` : `•••• ${escapeHtml(raw.slice(-4))}`;
}

function inferCodeFromFlightNumber(value) {
  const raw = String(value || '').trim().toUpperCase();
  const compact = raw.replace(/\s+/g, '');
  const match = compact.match(/^([A-Z0-9]{2})(?=\d{1,4}[A-Z]?$)/);
  return match ? match[1] : '';
}

function inferCodeFromAirlineName(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw || genericAirlineName(raw)) return '';
  if (AIRLINE_NAME_TO_CODE.has(raw)) return AIRLINE_NAME_TO_CODE.get(raw);
  const match = AIRLINE_DIRECTORY.find(a => raw.includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(raw));
  return match?.iataCode || '';
}

export function searchAirlines(query) {
  if (!query || typeof query !== 'string') return AIRLINE_DIRECTORY;
  const q = query.trim().toLowerCase();
  if (!q) return AIRLINE_DIRECTORY;
  return AIRLINE_DIRECTORY.filter(a => a.name.toLowerCase().includes(q) || a.iataCode.toLowerCase().includes(q) || (a.icaoCode || '').toLowerCase().includes(q));
}

export function getAirlineName(carrierCode) {
  if (!carrierCode) return null;
  return AIRLINE_MAP.get(String(carrierCode).trim().toUpperCase()) || null;
}

export function resolveAirlineName(carrierCode, providedName) {
  const code = String(carrierCode || '').trim().toUpperCase();
  const supplied = String(providedName || '').trim();
  const codePlaceholder = code && new RegExp(`^${code}\\s+Airlines?$`, 'i').test(supplied);
  const found = getAirlineName(code);
  if (found && (genericAirlineName(supplied) || codePlaceholder)) return found;
  if (!genericAirlineName(supplied) && !codePlaceholder) return supplied;
  if (found) return found;
  return code || '';
}

export function getCarrierLogoUrl(carrierCode) {
  const code = String(carrierCode || '').trim().toUpperCase();
  if (!code) return '';
  return emailAirlineLogoUrl(code);
}

// Expand the physical flight legs retained in legacy fare_details. The CRM still
// has one summary flight row per direction in older records. Never count that
// summary as an additional physical leg when nested segments are available.
export function expandNestedFlightSegments(rows = []) {
  if(!Array.isArray(rows)) return [];
  const flattened=[];
  for(const row of rows){
    if(!row || typeof row!=='object')continue;
    const nested=[row.fare_details?.segments,row.fareDetails?.segments,row.segments,
      row.price?.segments].find(v=>Array.isArray(v)&&v.length);
    const valid=Array.isArray(nested)?nested.filter(part=>{
      if(!part || typeof part!=='object')return false;
      const from=part.origin_airport||part.departure_airport||part.originCode||
        part.departureAirport||part.departure?.airport||part.origin?.code||part.origin;
      const to=part.destination_airport||part.arrival_airport||part.destinationCode||
        part.arrivalAirport||part.arrival?.airport||part.destination?.code||part.destination;
      return Boolean(from&&to);
    }):[];
    if(valid.length<2){flattened.push(row);continue;}
    const direction=row.journey_direction||row.leg||row.direction||'outbound';
    valid.forEach((part,index)=>{
      const dep=part.departure||{},arr=part.arrival||{};
      flattened.push({
        ...row,...part,
        id:part.id||String(row.id||'leg')+'_segment_'+(index+1),
        journey_direction:direction,leg:direction,
        journey_index:part.journey_index||row.journey_index,
        segment_sequence:index+1,
        origin_airport:part.origin_airport||part.departure_airport||part.originCode||
          part.departureAirport||dep.airport||part.origin?.code||part.origin,
        destination_airport:part.destination_airport||part.arrival_airport||part.destinationCode||
          part.arrivalAirport||arr.airport||part.destination?.code||part.destination,
        flight_number:part.flight_number||part.flightNumber||part.number||row.flight_number||row.flightNumber,
        carrier_code:part.carrier_code||part.carrierCode||part.marketing_carrier_code||row.carrier_code,
        airline_name:part.airline_name||part.airlineName||part.carrier_name||row.airline_name,
        departure_date:part.departure_date||part.departureDate||dep.date||row.departure_date,
        departure_time_str:part.departure_time_str||part.departure_time||part.departureTime||dep.time||row.departure_time_str,
        arrival_date:part.arrival_date||part.arrivalDate||arr.date||row.arrival_date,
        arrival_time_str:part.arrival_time_str||part.arrival_time||part.arrivalTime||arr.time||row.arrival_time_str,
        cabin_class:part.cabin_class||part.cabinClass||part.class||row.cabin_class,
        stops:valid.length-1,
        fare_details:part.fare_details && !part.fare_details.segments ? part.fare_details : null,
        segments:null,
      });
    });
  }
  // A nested provider payload sometimes contains the same row already present
  // in booking_itinerary_segments. Preserve only the first verified physical leg.
  const seen=new Set();
  return flattened.filter(row=>{
    const direction=String(row.journey_direction||row.leg||row.direction||'outbound').toLowerCase();
    const key=[direction,row.journey_index||'',row.origin_airport||row.departure_airport||row.originCode||'',
      row.destination_airport||row.arrival_airport||row.destinationCode||'',
      row.departure_date||row.departureDate||'',row.departure_time_str||row.departureTime||'',
      row.flight_number||row.flightNumber||''].map(v=>String(v||'').trim().toUpperCase()).join('|');
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}

function extractRawSegments(bookingOrSegments) {
  if (Array.isArray(bookingOrSegments)) return bookingOrSegments;
  if (!bookingOrSegments || typeof bookingOrSegments !== 'object') return [];
  const b = bookingOrSegments;
  let rawSegments = Array.isArray(b.itinerary_segments) ? b.itinerary_segments : [];

  if (!rawSegments.length) {
    const out = Array.isArray(b.outbound_segments) ? b.outbound_segments : (Array.isArray(b.itinerary?.outbound) ? b.itinerary.outbound : []);
    const ret = Array.isArray(b.return_segments) ? b.return_segments : (Array.isArray(b.itinerary?.return) ? b.itinerary.return : []);
    if (out.length || ret.length) {
      rawSegments = [
        ...out.map(s => ({ ...s, journey_direction: s.journey_direction || s.direction || 'outbound' })),
        ...ret.map(s => ({ ...s, journey_direction: s.journey_direction || s.direction || 'return' }))
      ];
    }
  }

  if (!rawSegments.length && Array.isArray(b.flights) && b.flights.length) {
    rawSegments = b.flights.map(f => ({
      ...f,
      journey_direction: ['return', 'inbound'].includes(String(f.leg || f.direction || '').toLowerCase()) ? 'return' : 'outbound',
      origin_airport: f.departure_airport || f.origin_airport || f.origin || '',
      destination_airport: f.arrival_airport || f.destination_airport || f.destination || '',
      airline_name: genericAirlineName(f.airline_name || f.carrier_name) ? (b.airline_name || b.airline || b.carrier_name || '') : (f.airline_name || f.carrier_name || ''),
      carrier_code: f.carrier_code || f.marketing_carrier_code || b.carrier_code || b.airline_code || '',
      departure_time: f.departure_time_str || f.departure_time || '',
      arrival_time: f.arrival_time_str || f.arrival_time || '',
      cabin: f.cabin_class || f.cabin || 'Economy',
      stop_count: stopCount(f.stops ?? f.stop_count),
      duration: f.duration ?? null
    }));
  }

  if (!rawSegments.length && (b.flight_details || b.outbound_flight)) {
    const candidate = b.flight_details || b.outbound_flight;
    if (candidate && typeof candidate === 'object') rawSegments = [candidate];
  }
  return expandNestedFlightSegments(rawSegments);
}

function normalizeSegment(s, idx, totalInDir, bookingContext = {}, journeyIndex = 1, journeyRole = 'OUTBOUND', itineraryType = 'ONE_WAY') {
  const rawFlightNumber = s.flight_number || s.flightNumber || s.number || '';
  const providedName = s.airline_name || s.carrier_name || s.airline || bookingContext.airline_name || bookingContext.airline || bookingContext.carrier_name || '';
  let code = String(s.marketing_carrier_code || s.carrier_code || s.carrier || s.airline_code || bookingContext.carrier_code || bookingContext.airline_code || '').trim().toUpperCase();
  if (!code) code = inferCodeFromFlightNumber(rawFlightNumber);
  if (!code) code = inferCodeFromAirlineName(providedName);

  const airlineName = resolveAirlineName(code, providedName) || 'Airline details pending';
  const originCode = String(s.origin_airport || s.departure_airport || s.origin_code || s.originCode || s.origin || s.departure?.airport || '').trim().toUpperCase();
  const destinationCode = String(s.destination_airport || s.arrival_airport || s.destination_code || s.destinationCode || s.destination || s.arrival?.airport || '').trim().toUpperCase();
  const flightNumber = String(rawFlightNumber).replace(new RegExp(`^${code}\\s*`, 'i'), '').trim() || String(rawFlightNumber).trim();

  return {
    id: s.id || `seg_${idx}`,
    sequence: s.segment_sequence !== undefined ? Number.parseInt(s.segment_sequence, 10) : idx + 1,
    journeyIndex: Number(s.journey_index || s.journeyIndex || journeyIndex || 1),
    journeyRole: String(s.journey_role || s.journeyRole || journeyRole || 'OUTBOUND').toUpperCase(),
    itineraryType,
    airlineName,
    carrierCode: code,
    operatingCarrier: s.operating_carrier || s.operatingCarrier || '',
    flightNumber,
    airlineLogoUrl: getCarrierLogoUrl(code),
    originCode,
    originName: s.origin_city || s.originCity || s.departure?.city || originCode,
    destinationCode,
    destinationName: s.destination_city || s.destinationCity || s.arrival?.city || destinationCode,
    departureAt: s.departure_date || s.departure_time || s.departure_time_str || s.departure?.date || '',
    arrivalAt: s.arrival_date || s.arrival_time || s.arrival_time_str || s.arrival?.date || '',
    departureDate: s.departure_date || s.departureDate || s.departure?.date || '',
    departureTime: s.departure_time || s.departure_time_str || s.departureTime || s.departure?.time || '',
    arrivalDate: s.arrival_date || s.arrivalDate || s.arrival?.date || s.departure_date || s.departureDate || '',
    arrivalTime: s.arrival_time || s.arrival_time_str || s.arrivalTime || s.arrival?.time || '',
    cabinClass: s.cabin || s.cabin_class || s.class || s.cabinClass || 'Economy',
    aircraft: s.aircraft || s.aircraft_type || s.equipment || '',
    durationMinutes: explicitDurationMinutes(s.durationMinutes ?? s.duration_minutes ?? s.duration),
    stops: totalInDir > 1 ? totalInDir - 1 : stopCount(s.stops ?? s.stop_count)
  };
}

function rememberPresentation(booking, itinerary) {
  if (!booking || Array.isArray(booking) || typeof booking !== 'object') return;
  const key = String(booking.confirmation_code || booking.confirmationCode || booking.id || '').trim();
  if (!key) return;
  presentationCache.set(key, {
    passengers: orderedPrimaryPassengers([booking.travellers, booking.passengers, booking.traveller_details].find(value => Array.isArray(value) && value.length) || [], booking.passenger_name || booking.passengerName),
    contacts: Array.isArray(booking.contacts) ? booking.contacts : [],
    email: booking.email || booking.customerEmail || '',
    phone: booking.phone || booking.customerPhone || '',
    passengerName: resolvePrimaryPassengerName(booking),
    itinerary
  });
  if (presentationCache.size > MAX_PRESENTATION_CACHE) {
    presentationCache.delete(presentationCache.keys().next().value);
  }
}

export function buildCanonicalItinerary(bookingOrSegments) {
  const bookingContext = (!Array.isArray(bookingOrSegments) && bookingOrSegments && typeof bookingOrSegments === 'object') ? bookingOrSegments : {};
  let rawSegments = extractRawSegments(bookingOrSegments).filter(s => {
    if (!s || typeof s !== 'object') return false;
    return Boolean(s.origin_airport || s.origin_code || s.originCode || s.origin || s.departure?.airport || s.departure_airport || s.destination_airport || s.destination_code || s.destinationCode || s.destination || s.arrival?.airport || s.arrival_airport || s.flight_number || s.flightNumber || s.carrier_code || s.airline_name || s.airline);
  });

  const explicitType = bookingContext.itinerary_type || bookingContext.itineraryType || rawSegments.find(Boolean)?.trip_type || rawSegments.find(Boolean)?.itinerary_type;
  rawSegments=resolvePair(rawSegments,explicitType);
  const tripType = classify(explicitType, rawSegments);
  let journeys = [];
  let outbound = [];
  let returnSegments = [];

  if (tripType === 'MULTI_CITY') {
    const grouped = new Map();
    rawSegments.forEach(segment => {
      const journeyIndex = Math.max(1, Number(segment.journey_index || segment.journeyIndex || 1));
      if (!grouped.has(journeyIndex)) grouped.set(journeyIndex, []);
      grouped.get(journeyIndex).push(segment);
    });
    journeys = [...grouped.entries()].sort(([a], [b]) => a - b).map(([journeyIndex, group]) => {
      group.sort((a, b) => Number(a.segment_sequence || a.sequence || 0) - Number(b.segment_sequence || b.sequence || 0));
      const segments = group.map((segment, index) => normalizeSegment(segment, index, group.length, bookingContext, journeyIndex, 'TRIP', tripType));
      return { journeyIndex, role: 'TRIP', label: `Trip ${journeyIndex}`, segments };
    });
    outbound = journeys.flatMap(journey => journey.segments);
  } else if (tripType === 'ROUND_TRIP') {
    const isReturn = inbound;
    const outboundRaw = rawSegments.filter(segment => !isReturn(segment));
    const returnRaw = rawSegments.filter(isReturn);
    outbound = outboundRaw.map((segment, index) => normalizeSegment(segment, index, outboundRaw.length, bookingContext, 1, 'OUTBOUND', tripType));
    returnSegments = returnRaw.map((segment, index) => normalizeSegment(segment, index, returnRaw.length, bookingContext, 2, 'RETURN', tripType));
    if (outbound.length) journeys.push({ journeyIndex: 1, role: 'OUTBOUND', label: 'Outbound', segments: outbound });
    if (returnSegments.length) journeys.push({ journeyIndex: 2, role: 'RETURN', label: 'Return', segments: returnSegments });
  } else {
    outbound = rawSegments.map((segment, index) => normalizeSegment(segment, index, rawSegments.length, bookingContext, 1, 'OUTBOUND', tripType));
    if (outbound.length) journeys = [{ journeyIndex: 1, role: 'OUTBOUND', label: 'One Way', segments: outbound }];
  }

  const itinerary = { tripType, journeys, outbound, return: returnSegments };
  rememberPresentation(bookingContext, itinerary);
  return itinerary;
}

function hasPassengerValue(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return Boolean(normalized && !['not provided','not specified','not available','unknown','n/a','na','null','undefined','-','–','—'].includes(normalized));
}

function passengerRowsHtml(data) {
  const passengers = Array.isArray(data?.passengers) && data.passengers.length
    ? data.passengers
    : [{ first_name: String(data?.passengerName || '').split(' ')[0] || 'Passenger', last_name: String(data?.passengerName || '').split(' ').slice(1).join(' ') }];
  const manifest = passengerManifest(passengers);
  const renderRow = (p, index) => {
    const name = [p.title, p.first_name || p.firstName, p.middle_name || p.middleName, p.last_name || p.lastName].filter(Boolean).join(' ') || `Passenger ${index + 1}`;
    const dob = p.date_of_birth || p.dateOfBirth || '';
    const gender = p.gender || '';
    const nationality = p.nationality || '';
    const roleLabel = passengerLabel(p);
    const passport = p.passport_number || p.passportNumber || '';
    const expiry = p.passport_expiry || p.passportExpiry || '';
    return `
      <div style="border:1px solid #eadfe3;border-radius:10px;padding:13px 14px;margin-top:${index ? '10px' : '0'};background:#fff;">
        <div style="font-size:12px;color:#9f1239;font-weight:800;text-transform:uppercase;letter-spacing:.6px;">Passenger ${index + 1} · ${escapeHtml(roleLabel)}</div>
        <div style="font-size:17px;color:#1f2937;font-weight:800;margin:5px 0 9px;">${escapeHtml(name)}</div>
        ${[dob, gender, nationality, passport, expiry].some(hasPassengerValue) ? `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;">
          ${hasPassengerValue(dob) ? `<tr><td style="padding:4px 0;color:#667085;">Date of Birth</td><td style="padding:4px 0;text-align:right;color:#1f2937;font-weight:700;">${escapeHtml(formatDisplayDate(dob))}</td></tr>` : ''}
          ${hasPassengerValue(gender) ? `<tr><td style="padding:4px 0;color:#667085;">Gender</td><td style="padding:4px 0;text-align:right;color:#1f2937;font-weight:700;">${escapeHtml(displayGender(gender))}</td></tr>` : ''}
          ${hasPassengerValue(nationality) ? `<tr><td style="padding:4px 0;color:#667085;">Nationality</td><td style="padding:4px 0;text-align:right;color:#1f2937;font-weight:700;">${escapeHtml(nationality || 'Not provided')}</td></tr>` : ''}
          ${hasPassengerValue(passport) ? `<tr><td style="padding:4px 0;color:#667085;">Passport / Document</td><td style="padding:4px 0;text-align:right;color:#1f2937;font-weight:700;">${maskDocument(passport)}</td></tr>` : ''}
          ${hasPassengerValue(expiry) ? `<tr><td style="padding:4px 0;color:#667085;">Document Expiry</td><td style="padding:4px 0;text-align:right;color:#1f2937;font-weight:700;">${escapeHtml(formatDisplayDate(expiry))}</td></tr>` : ''}
        </table>` : ''}
      </div>`;
  };
  return `<div style="font-size:13px;color:#334155;margin-bottom:10px;">${escapeHtml(manifest.summary)}${manifest.occupiedSeats === null ? '' : ` · ${manifest.occupiedSeats} occupied seats`}</div>` + manifest.groups.map(group => `<div style="margin-top:12px;font-size:13px;font-weight:800;color:#1e3a5f;">${escapeHtml(group.label)} (${group.rows.length})</div>` + group.rows.map(row => renderRow(passengers[row.index], row.index)).join('')).join('');
}

function contactHtml(data) {
  const primary = data?.contacts?.[0] || {};
  const email = primary.email || data?.email || '';
  const phone = primary.phone_number || primary.phone || data?.phone || '';
  if (!hasPassengerValue(email) && !hasPassengerValue(phone)) return '';
  return `
    <div style="margin-top:12px;border-top:1px solid #f0e8eb;padding-top:10px;">
      <table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;">
        ${hasPassengerValue(email) ? `<tr><td style="padding:5px 0;color:#667085;">Contact Email</td><td style="padding:5px 0;text-align:right;color:#1f2937;font-weight:700;word-break:break-all;">${escapeHtml(email || 'Not provided')}</td></tr>` : ''}
        ${hasPassengerValue(phone) ? `<tr><td style="padding:5px 0;color:#667085;">Contact Phone</td><td style="padding:5px 0;text-align:right;color:#1f2937;font-weight:700;">${escapeHtml(phone || 'Not provided')}</td></tr>` : ''}
      </table>
    </div>`;
}

function renderItineraryGroupHtml(label, segments) {
  if (!segments.length) return '';
  const first = segments[0];
  const last = segments[segments.length - 1];
  const cards = segments.map((seg, index) => {
    const flight = [seg.carrierCode, seg.flightNumber].filter(Boolean).join(' ') || 'Flight number pending';
    const layover = index < segments.length - 1
      ? connectionDetails(seg, segments[index + 1])
      : null;
    return `
      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:13px 14px;margin-top:10px;background:#fff;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;"><tr>
          ${emailAirlineLogoCell(seg.carrierCode, seg.airlineName)}
          <td style="vertical-align:middle;"><div style="font-size:14px;font-weight:800;color:#1f2937;">${escapeHtml(seg.airlineName || 'Airline details pending')}</div><div style="font-size:12px;color:#64748b;margin-top:2px;">${escapeHtml(flight)} · ${escapeHtml(seg.cabinClass || 'Economy')}</div></td>
          <td style="font-size:12px;color:#64748b;text-align:right;vertical-align:middle;padding-left:8px;">${escapeHtml(formatDisplayDate(seg.departureDate))}</td>
        </tr></table>
        <table role="presentation" width="100%" style="border-collapse:collapse;margin-top:12px;">
          <tr>
            <td style="width:42%;vertical-align:top;"><div style="font-size:20px;font-weight:900;color:#173a63;">${escapeHtml(seg.originCode || '—')}</div><div style="font-size:13px;font-weight:700;color:#1f2937;">${escapeHtml(formatDisplayTime(seg.departureTime))}</div><div style="font-size:11px;color:#64748b;">${escapeHtml(seg.originName || '')}</div></td>
            <td style="width:16%;text-align:center;color:#9f1239;font-size:20px;font-weight:900;">→</td>
            <td style="width:42%;vertical-align:top;text-align:right;"><div style="font-size:20px;font-weight:900;color:#173a63;">${escapeHtml(seg.destinationCode || '—')}</div><div style="font-size:13px;font-weight:700;color:#1f2937;">${escapeHtml(formatDisplayTime(seg.arrivalTime))}</div><div style="font-size:11px;color:#64748b;">${escapeHtml(seg.destinationName || '')}</div>${arrivalDateForDisplay(seg) ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(formatDisplayDate(arrivalDateForDisplay(seg)))}${arrivalDayLabel(seg)?' ('+escapeHtml(arrivalDayLabel(seg))+')':''}</div>`:''}</td>
          </tr>
        </table>
        <div style="text-align:center;color:#475569;font-size:12px;font-weight:700;margin-top:10px;">${escapeHtml(segmentDetails(seg))}</div>
        ${seg.aircraft ? `<div style="margin-top:8px;font-size:11px;color:#64748b;">Aircraft: ${escapeHtml(seg.aircraft)}</div>` : ''}
      </div>
      ${layover ? `<div style="text-align:center;color:#8a5a00;font-size:12px;font-weight:700;padding:7px 0 0;">${escapeHtml(layover)} at ${escapeHtml(seg.destinationCode || '')}</div>` : ''}`;
  }).join('');

  return `<div style="margin-top:14px;"><div style="font-size:12px;color:#9f1239;font-weight:800;text-transform:uppercase;letter-spacing:.7px;">${escapeHtml(label)}</div><div style="font-size:14px;color:#173a63;font-weight:800;margin-top:3px;">${escapeHtml(first.originCode)} → ${escapeHtml(last.destinationCode)}</div><div style="font-size:12px;color:#475569;margin-top:5px;">${escapeHtml(journeyDetails(segments))}</div>${cards}</div>`;
}

if (!Handlebars.helpers.bookingPassengerDetails) {
  Handlebars.registerHelper('bookingPassengerDetails', confirmationCode => {
    const data = presentationCache.get(String(confirmationCode || '').trim());
    if (!data) return new Handlebars.SafeString('<div style="color:#64748b;font-size:13px;">Passenger details are unavailable.</div>');
    return new Handlebars.SafeString(`${passengerRowsHtml(data)}${contactHtml(data)}`);
  });
}

if (!Handlebars.helpers.bookingItineraryDetails) {
  Handlebars.registerHelper('bookingItineraryDetails', confirmationCode => {
    const data = presentationCache.get(String(confirmationCode || '').trim());
    const itinerary = data?.itinerary || { tripType: 'ONE_WAY', journeys: [], outbound: [], return: [] };
    const journeys = Array.isArray(itinerary.journeys) && itinerary.journeys.length
      ? itinerary.journeys
      : [
          ...(itinerary.outbound?.length ? [{ label: itinerary.return?.length ? 'Outbound' : 'One Way', segments: itinerary.outbound }] : []),
          ...(itinerary.return?.length ? [{ label: 'Return', segments: itinerary.return }] : [])
        ];
    if (!journeys.length) {
      return new Handlebars.SafeString('<div style="padding:12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;color:#64748b;font-size:13px;">No saved flight itinerary segments were found for this booking.</div>');
    }
    return new Handlebars.SafeString(journeys.map(journey => renderItineraryGroupHtml(journey.label, journey.segments || [])).join(''));
  });
}

export function calculateTripSummary(bookingOrItinerary) {
  const itinerary = buildCanonicalItinerary(bookingOrItinerary);
  const outbound = itinerary.outbound || [];
  const returnSegs = itinerary.return || [];
  const journeys = itinerary.journeys || [];
  const canonicalType = itinerary.tripType || 'ONE_WAY';
  const tripType = canonicalType === 'MULTI_CITY' ? 'Multi-City' : (canonicalType === 'ROUND_TRIP' ? 'Round Trip' : 'One Way');
  const isRoundTrip = canonicalType === 'ROUND_TRIP';
  const isOpenJaw = false;

  let stopsSummary = '';
  if (canonicalType === 'MULTI_CITY') {
    const flightCount = journeys.reduce((sum, journey) => sum + (journey.segments?.length || 0), 0);
    const connections = journeys.reduce((sum, journey) => sum + Math.max(0, (journey.segments?.length || 0) - 1), 0);
    stopsSummary = `${journeys.length} trip${journeys.length === 1 ? '' : 's'} · ${flightCount} flight${flightCount === 1 ? '' : 's'}${connections ? ` · ${connections} connection${connections === 1 ? '' : 's'}` : ''}`;
  } else if (canonicalType === 'ROUND_TRIP') {
    const outboundStops = Math.max(0, outbound.length - 1);
    const returnStops = Math.max(0, returnSegs.length - 1);
    if (!outboundStops && !returnStops) stopsSummary = 'Nonstop both ways';
    else stopsSummary = `${outboundStops ? `${outboundStops} stop${outboundStops > 1 ? 's' : ''} outbound` : 'Nonstop outbound'} · ${returnStops ? `${returnStops} stop${returnStops > 1 ? 's' : ''} return` : 'Nonstop return'}`;
  } else {
    const outboundStops = Math.max(0, outbound.length - 1);
    stopsSummary = outboundStops === 0 ? 'Nonstop' : `${outbound.length} flights · ${outboundStops} connection${outboundStops > 1 ? 's' : ''}`;
  }

  let routeSummary = '';
  if (canonicalType === 'MULTI_CITY') {
    routeSummary = journeys.map(journey => {
      const segments = journey.segments || [];
      return segments.length ? `${segments[0].originCode} → ${segments[segments.length - 1].destinationCode}` : '';
    }).filter(Boolean).join(' · ');
  } else if (outbound.length) {
    const outAirports = [outbound[0].originCode, ...outbound.map(segment => segment.destinationCode)].filter(Boolean);
    routeSummary = outAirports.join(' → ');
    if (returnSegs.length) routeSummary += ` → ${returnSegs.map(segment => segment.destinationCode).filter(Boolean).join(' → ')}`;
  }

  let passengerCount = 1;
  if (bookingOrItinerary && typeof bookingOrItinerary === 'object') {
    if (Array.isArray(bookingOrItinerary.travellers) && bookingOrItinerary.travellers.length) passengerCount = bookingOrItinerary.travellers.length;
    else passengerCount = Number.parseInt(bookingOrItinerary.passenger_count || bookingOrItinerary.passengerCount || 1, 10) || 1;
  }
  const pnr = String(bookingOrItinerary?.airline_confirmation_number || bookingOrItinerary?.airlineConfirmationNumber || bookingOrItinerary?.airline_pnr || bookingOrItinerary?.pnr || '').trim().toUpperCase();
  const isTicketed = /^[A-Z0-9]{6}$/.test(pnr);
  return { tripType, canonicalTripType: canonicalType, routeSummary, stopsSummary, bannerText: `${tripType} · ${stopsSummary}`, passengerCount, passengerText: `${passengerCount} Passenger${passengerCount > 1 ? 's' : ''}`, isRoundTrip, isOpenJaw, isTicketed, pnr: isTicketed ? pnr : null };
}

export function getArrivalDayShiftLabel(depDateStr, arrDateStr) {
  if (!depDateStr || !arrDateStr) return 'ARRIVAL';
  const parseToIso = dStr => {
    const clean = String(dStr || '').split('T')[0].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(clean)) {
      const [month, day, year] = clean.split('/');
      return `${year}-${month}-${day}`;
    }
    return null;
  };
  const dep = parseToIso(depDateStr);
  const arr = parseToIso(arrDateStr);
  if (!dep || !arr) return 'ARRIVAL';
  const diffDays = Math.round((new Date(arr).getTime() - new Date(dep).getTime()) / 86400000);
  return diffDays > 0 ? `ARRIVAL +${diffDays}` : 'ARRIVAL';
}

export function calculateLayoverDuration(arrDateStr, arrTimeStr, depDateStr, depTimeStr) {
  if (!arrDateStr || !depDateStr || !arrTimeStr || !depTimeStr) return 'Connection';
  try {
    const normalizeDate = value => {
      const clean = String(value).split('T')[0].trim();
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(clean)) {
        const [month, day, year] = clean.split('/');
        return `${year}-${month}-${day}`;
      }
      return clean;
    };
    const timeParts = value => {
      const match = String(value).match(/^(\d{1,2}):?(\d{2})/);
      return match ? [Number(match[1]), Number(match[2])] : [0, 0];
    };
    const [arrH, arrM] = timeParts(arrTimeStr);
    const [depH, depM] = timeParts(depTimeStr);
    const arrival = new Date(`${normalizeDate(arrDateStr)}T${String(arrH).padStart(2, '0')}:${String(arrM).padStart(2, '0')}:00`);
    const departure = new Date(`${normalizeDate(depDateStr)}T${String(depH).padStart(2, '0')}:${String(depM).padStart(2, '0')}:00`);
    const minutes = Math.round((departure.getTime() - arrival.getTime()) / 60000);
    if (!Number.isFinite(minutes) || minutes <= 0) return 'Connection';
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours && mins) return `Layover ${hours}h ${mins}m`;
    if (hours) return `Layover ${hours}h`;
    return `Layover ${mins}m`;
  } catch {
    return 'Connection';
  }
}
