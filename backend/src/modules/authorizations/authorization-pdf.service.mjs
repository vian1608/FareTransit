import {createEvidenceLayout} from './evidence-layout.mjs';
import {missingDeviceEvidence} from './customer-device-evidence.mjs';
import { passengerManifest } from '../../shared/utils/passengerManifest.mjs';
import crypto from 'crypto';
import { resolveAirlineName } from '../../shared/utils/airline-lookup.mjs';

export function abbreviateUserAgent(ua) {
  if (!ua || typeof ua !== 'string') return 'Unknown Device';
  
  let os = 'Unknown OS';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/macintosh|mac os x/i.test(ua)) os = 'macOS';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/linux/i.test(ua)) os = 'Linux';
  
  let browser = 'Unknown Browser';
  if (/chrome|crios/i.test(ua) && !/edg/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browser = 'Safari';
  else if (/firefox/i.test(ua)) browser = 'Firefox';
  else if (/edg/i.test(ua)) browser = 'Edge';
  else if (/trident|msie/i.test(ua)) browser = 'IE';
  
  return `${os} · ${browser}`;
}

export function abbreviateString(str, startChars = 8, endChars = 8) {
  if (!str || typeof str !== 'string') return 'N/A';
  if (str.length <= (startChars + endChars + 3)) return str;
  return `${str.substring(0, startChars)}…${str.substring(str.length - endChars)}`;
}

/**
 * Build the canonical consent text shown to the customer.
 * This exact string is the source of truth for the SHA-256 consent hash.
 */
export function buildConsentText({ cardLast4, splits = [], currency = 'USD' }) {
  const last4 = cardLast4 || '****';
  const splitLines = splits.length > 0
    ? splits.map(s => `• ${s.merchant_name || s.merchantName || 'Merchant'}: $${parseFloat(s.amount || 0).toFixed(2)} ${(s.currency || currency).toUpperCase()}`).join('\n')
    : '• Total Authorized: See booking details';

  return (
    `I confirm that the passenger names, itinerary, dates, fare, fees and contact information shown above are correct. ` +
    `I authorize FareTransit LLC to charge my saved payment method ending in ${last4} for the following authorized payment amounts:\n\n` +
    `${splitLines}\n\n` +
    `I understand that the authorization is valid only for the reservation details shown above. ` +
    `Any changes to itinerary, passenger details, or total amount require a new authorization.`
  );
}

export async function generateAuthorizationPdfBuffer(evidence) {
  const snap = evidence?.authorization_snapshot || evidence?.snapshot || evidence?.authorization?.authorizationSnapshot || evidence?.authorization?.authorization_snapshot || null;

  if (!snap && evidence?.allowFallback !== true) {
    throw new Error('IMMUTABLE_SNAPSHOT_REQUIRED: Cannot generate Authorization Evidence PDF without a frozen immutable authorization snapshot.');
  }

  const snapshotBookingId = snap?.booking_id || snap?.bookingId;
  const bookingId = snapshotBookingId || evidence?.booking?.id || evidence?.bookingId || evidence?.id;
  if (snapshotBookingId && evidence.booking?.id && snapshotBookingId !== evidence.booking.id) throw Error('EVIDENCE_MISMATCH');
  if (bookingId) {
    const { default: bookingValidatorService } = await import('../bookings/booking-validator.service.mjs');
    const validation = await bookingValidatorService.validateBookingIntegrity(bookingId, {
      requireItinerary: true,
      requirePassengers: true
    });
    if (!validation.valid) {
      throw new Error(`PDF generation blocked due to booking data integrity errors: ${validation.reason}`);
    }
  }

  return renderEvidence(evidence, snap || {}, bookingId);
}

function money(value) {
  const match = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(value));
  if (!match) throw Error('EVIDENCE_AMOUNT_INVALID');
  return BigInt(match[1])*100n + BigInt((match[2] || '').padEnd(2,'0'));
}
const decimal = n => String(n/100n)+'.'+String(n%100n).padStart(2,'0');
const utc = value => {
  if (!value) return 'Not recorded';
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(value) || !Number.isFinite(Date.parse(value))) return String(value);
  return new Date(value).toISOString().replace('T',' ').replace('Z',' UTC');
};

const join = (...parts) => parts.filter(v => v !== undefined && v !== null && v !== '').join(' · ');
const present = v => v !== undefined && v !== null && v !== '';
const fmt = n => { const [whole,fraction]=decimal(n).split('.'); return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')+'.'+fraction; };
const journeyName = v => {
  const role = String(v || '').toUpperCase();
  return role === 'OUTBOUND' ? 'Outbound' : ['RETURN','INBOUND'].includes(role) ? 'Inbound' : v || 'Journey not specified';
};

// Prefer the complete frozen canonical itinerary (including all multi-city legs).
// Older records contain an ordered array or the archived outbound/return representation.
function archivedJourneys(s) {
  const it = s.itinerary_snapshot || s.itinerary || [];
  const canonical = [s.itinerary?.journeys, it.canonical?.journeys, it.journeys].find(v=>Array.isArray(v)&&v.length);
  if(canonical) return canonical.map(j=>({name:journeyName(j.label || j.role),segments:Array.isArray(j.segments)?j.segments:[]}));
  if(Array.isArray(it)) {
    const groups=[];
    for(const f of it){
      const name=journeyName(f.journey_direction || f.direction || f.journey_role || f.journeyRole);
      const key=join(name,f.journey_index ?? f.journeyIndex);
      if(groups.at(-1)?.key!==key) groups.push({name,key,segments:[]});
      groups.at(-1).segments.push(f);
    }
    return groups;
  }
  return [{name:'Outbound',segments:it.outboundSegments?.length?it.outboundSegments:it.outbound?[it.outbound]:[]},
    {name:'Inbound',segments:it.returnSegments?.length?it.returnSegments:it.return?[it.return]:[]}];
}
function archivedPolicyLines(value) {
  if(typeof value==='string')return value.trim()?[value]:[];
  if(Array.isArray(value))return value.flatMap(archivedPolicyLines);
  if(value&&typeof value==='object')return Object.values(value).flatMap(archivedPolicyLines);
  return [];
}
function renderEvidence(e, s, bookingId) {
  const a = e.authorization || {};
  const ref = s.confirmation_code || s.confirmationCode || e.confirmationCode || e.booking?.confirmationCode || 'Not recorded';
  const consent = s.consent_text;
  const hash = s.consent_hash || a.authorizationTextHash;
  if (consent && hash && crypto.createHash('sha256').update(consent).digest('hex') !== hash.toLowerCase())
    throw Error('EVIDENCE_HASH_MISMATCH');
  const currency = String(s.currency || s.paymentAuthorization?.currency || a.currency || '').toUpperCase();
  const total = money(s.authorized_amount ?? s.paymentAuthorization?.authorizedAmount ?? a.authorizedAmount ?? e.authorizedAmount);
  const splits = s.payment_splits ?? s.paymentAuthorization?.splits ?? [];
  const sum = splits.reduce((n,p)=>n+money(p.amount),0n);
  const mixed = splits.some(p=>String(p.currency || currency).toUpperCase() !== currency);
  const manifest = passengerManifest(s.passengers || s.passenger?.travellers || s.passenger_details?.travellers || []);
  const state = String(s.authorization_status || a.status || 'Not recorded').toUpperCase();
  const accepted = s.accepted_at || a.acceptedAt || a.consumedAt;
  const recorded = ['AUTHORIZED','ACCEPTED','CONSUMED'].includes(state) && !!accepted && !!consent;
  const name = s.passenger_name || s.passenger?.name || s.passenger_details?.name;
  const email = s.customer_email || s.passenger?.email || s.passenger_details?.email;
  const authorizationRef = e.authorizationId || s.authorization_id || a.id;
  const version = s.consent_version || a.authorizationTextVersion;
  // Prefer saved masked card metadata; never expose a card number, token, or CVV.
  const last4 = s.paymentMethod?.last4 ?? a.cardLast4;
  const masked = /^\d{4}$/.test(String(last4 || '')) ? 'Ending in '+last4 : '';
  const brand = s.paymentMethod?.brand || a.cardBrand;
  const layout = createEvidenceLayout({ref,title:'BOOKING AUTHORIZATION EVIDENCE',size:'A4',supportFooter:true});
  const {page,heading,paragraph,pair,card,row,columns,finish,navy,wine,muted,enableTable}=layout;
  page();
  paragraph('FareTransit LLC',10,true,navy);
  paragraph('Generated '+utc(e.generatedAt),8.5,false,muted);
  heading('Authorization summary',100);
  card([{text:recorded?'CUSTOMER AUTHORIZATION RECORDED':state,size:13,bold:true,color:recorded?'#126044':wine},
    {text:(recorded?'AUTHORIZED TOTAL: ':'QUOTED TOTAL: ')+currency+' '+fmt(total),size:12,bold:true,color:navy},
    {text:'Authorization is not proof of payment capture or airline ticket issuance.',size:9,color:muted}],true);
  pair('Booking reference',ref);
  pair('Authorization ref.',authorizationRef);
  pair('Customer',name);
  pair('Customer email',email);
  pair('Authorization date',utc(accepted));
  pair('Authorization expiry',utc(a.expiresAt));
  heading('Passenger details',55);
  paragraph(manifest.summary+(manifest.occupiedSeats==null?'':' · '+manifest.occupiedSeats+' occupied seats'),8.5,false,muted);
  for(const group of manifest.groups) for(const p of group.rows) card([
    {text:'Passenger '+(p.index+1)+' / '+p.label,bold:true,color:muted,size:8.5},
    {text:p.name,bold:true,color:navy,size:10}
  ]);
  heading('Authorized flight itinerary / Airport local times',85);
  const journeys=archivedJourneys(s);
  if(!journeys.some(j=>j.segments.length)) paragraph('No flight segments recorded in the authorization snapshot.');
  for(const j of journeys) for(const [index,f] of j.segments.entries()){
    const code=f.carrier_code || f.carrierCode || '';
    const airline=f.carrier_name || f.airline_name || f.airlineName || f.airline || (code && resolveAirlineName(code,''));
    const rawNumber=String(f.flight_number || f.flightNumber || '');
    const flight=code&&rawNumber.toUpperCase().startsWith(code.toUpperCase())?rawNumber:join(code,rawNumber).replace(' · ',' ');
    const origin=f.origin_airport || f.originCode || f.departure_airport;
    const destination=f.destination_airport || f.destinationCode || f.arrival_airport;
    const departureDate=f.departure_date || f.departureDate;
    const arrivalDate=f.arrival_date || f.arrivalDate;
    const departureTime=f.departure_time || f.departureTime;
    const arrivalTime=f.arrival_time || f.arrivalTime;
    card([
      {text:join(j.name.toUpperCase(),departureDate||'Date not recorded',j.segments.length>1?'Segment '+(index+1)+' of '+j.segments.length:''),bold:true,color:wine,size:9},
      {text:(origin||'Airport not recorded')+' → '+(destination||'Airport not recorded'),bold:true,color:navy,size:14},
      {text:join(airline,flight),bold:true,size:9},
      {text:'Departure: '+join(departureDate,departureTime)+'   |   Arrival: '+join(arrivalDate,arrivalTime),size:9},
      {text:join(f.cabin || f.cabinClass || f.cabin_class,present(f.stops)?Number(f.stops)===0?'Nonstop':f.stops+' stops':'',f.baggageAllowance || f.baggage_allowance || f.baggage),color:muted,size:8.5}
    ]);
  }
  heading('Booking payment summary',105);
  if(splits.length){
    enableTable(true); columns();
    for(const p of splits) row(p.merchant_name || p.merchantName || 'Merchant not recorded',fmt(money(p.amount)),p.currency || currency);
    row('Merchant split sum',mixed?'Mixed currencies':fmt(sum),mixed?'':currency,true);
    row(recorded?'TOTAL AUTHORIZED (original quote)':'TOTAL QUOTED',fmt(total),currency,true);
    enableTable(false);
    if(mixed || sum!==total)paragraph('REVIEW REQUIRED — Splits do not reconcile with the authorization. Original amounts retained.',9,true,wine);
  }else{
    paragraph('No merchant splits recorded in this snapshot.');
    row(recorded?'TOTAL AUTHORIZED (original quote)':'TOTAL QUOTED',fmt(total),currency,true);
  }
  if(brand||masked)pair('Payment method',join(brand,masked));
  if(total===0n)paragraph('No payment amount authorized.',9,true,navy);
  heading('Customer payment authorization & consent',95);
  card([
    {text:recorded?'RECORDED CUSTOMER CONSENT':'CUSTOMER ACCEPTANCE NOT ESTABLISHED',bold:true,color:wine,size:10},
    {text:(recorded?'AMOUNT AUTHORIZED: ':'QUOTED AMOUNT: ')+currency+' '+fmt(total),bold:true,color:navy,size:13},
    {text:recorded?'Exact declaration preserved from the original authorization snapshot.':'No acceptance will be inferred from quoted or incomplete records.',size:9,color:muted}
  ],true);
  pair('Customer',name);
  pair('Booking reference',ref);
  pair('Authorization ref.',authorizationRef);
  pair('Customer email',email);
  pair('Consent status',recorded?'Electronic authorization recorded':'Acceptance not established');
  pair('Acceptance timestamp',recorded?utc(accepted):'Not recorded');
  pair('Consent version',version);
  pair('Amount currency',currency);
  paragraph('Authorized merchants (original quote)',10,true,wine);
  if(splits.length) for(const p of splits)pair(p.merchant_name || p.merchantName || 'Merchant not recorded',join(p.currency||currency,fmt(money(p.amount))));
  else paragraph('Merchant allocation not recorded.');
  paragraph('Exact recorded authorization declaration',10,true,wine);
  if(consent)card([{text:consent,size:10}],true);
  else paragraph('Original consent text unavailable in this snapshot. No replacement text has been inserted.');
  paragraph('Consent method: '+(recorded?'Electronic consent recorded.':'Not confirmed.')+' Individual payment checkbox events and a separate signature are not recorded by this booking authorization workflow.',9,false,muted);
  const policyLines=archivedPolicyLines(s.policies || s.policies_snapshot);
  paragraph('Archived authorization conditions',10,true,wine);
  if(policyLines.length){
    paragraph('Conditions saved with the authorization request; no separate acceptance events are recorded.',8.5,false,muted);
    for(const condition of policyLines)paragraph(condition,9.5);
  }else paragraph('No separate policy text was archived with this record. Current terms have not been substituted.',9,false,muted);
  // Only evidence saved with this completed authorization may be displayed.
  // Never reconstruct missing network evidence from current requests.
  const device = s.device_evidence || null;
  heading('Customer Authorization & Device Evidence',95);
  pair('Customer IP address',device?.ip || missingDeviceEvidence);
  pair('Browser',device?.browser || missingDeviceEvidence);
  pair('Operating system',device?.operatingSystem || missingDeviceEvidence);
  pair('Device type',device?.deviceType || missingDeviceEvidence);
  pair('Authorization timestamp',recorded ? utc(accepted) : 'Not recorded');
  pair('Authorization reference',authorizationRef);
  pair('Consent status',recorded ? 'Electronic authorization recorded' : 'Acceptance not established');
  pair('User-agent information',device?.userAgent || missingDeviceEvidence);
  paragraph('IP and device details are supporting transaction evidence, not conclusive proof of customer identity.',8.5,false,muted);
  heading('Payment and ticketing status',80);
  pair('Customer authorization',recorded?'Recorded':'Not established');
  // These are current booking-level values, not frozen consent or proof of
  // payment capture, remittance or issuance for the particular authorization.
  pair('Payment status',e.booking?.paymentStatus || 'Not recorded');
  pair('Booking status',e.booking?.status || 'Not recorded');
  paragraph('Booking-level status at document generation; not independent proof that this authorization was captured, remitted to an airline, or ticketed.',9,false,muted);
  const paymentRows = Array.isArray(e.payments) && bookingId ? e.payments.filter(p=>p && (p.booking_id || p.bookingId)===bookingId) : [];
  if(paymentRows.length){
    paragraph('Recorded booking payment transactions (not independently linked to this consent)',9,true,navy);
    for(const p of paymentRows){
      const rawAmount=p.payment_amount ?? p.amount;
      const amount=/^\d+(?:\.\d{1,2}0*)?$/.test(String(rawAmount))?join(p.currency,fmt(money(rawAmount))):'Amount not recorded';
      const paymentReference=[p.provider_capture_id,p.provider_payment_id,p.stripe_payment_id,p.provider_order_id].find(v=>typeof v==='string' && /^[A-Za-z0-9_.:-]{1,180}$/.test(v) && !/^\d{13,19}$/.test(v));
      card([{text:join(p.payment_provider,p.payment_status || 'Status not recorded',amount),bold:true,color:navy,size:9},
        {text:join('Recorded '+utc(p.paid_at || p.payment_date),paymentReference&&'Transaction ref. '+paymentReference),size:8.5,color:muted}]);
    }
  } else paragraph('No booking-linked payment transaction record supplied.',9,false,muted);
  heading('Supporting evidence & audit trail',90);
  pair('Internal booking ID',bookingId);
  pair('Authorization ref.',authorizationRef);
  pair('Evidence ID',e.evidenceId);
  pair('Booking revision',s.booking_revision ?? s.bookingRevision);
  // Legacy client details remain archived in the database, but are not reconstructed as newly captured evidence.
  pair('Consent SHA-256',hash);
  if(s.request_snapshot_hash)pair('Request SHA-256',s.request_snapshot_hash);
  const delivery=e.emailDelivery || {};
  paragraph('Booking-level email record (not independently linked to this authorization)',9,true,navy);
  pair('Email recipient',delivery.recipient);
  pair('Email submission',join(utc(delivery.sentAt),delivery.provider,delivery.status));
  pair('Email message ID',delivery.messageId);
  paragraph('Provider submission or a sent status does not establish inbox delivery.',8.5,false,muted);
  return finish();
}
