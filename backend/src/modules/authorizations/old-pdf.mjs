import { createRequire } from 'node:module';
const requireFont = createRequire(import.meta.url);
import { passengerManifest } from '../../shared/utils/passengerManifest.mjs';
import PDFDocument from 'pdfkit';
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

  const bookingId = snap?.booking_id || evidence?.booking?.id || evidence?.bookingId || evidence?.id;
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

  if (snap?.booking_id && evidence.booking?.id && snap.booking_id !== evidence.booking.id) throw Error('EVIDENCE_MISMATCH');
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

function renderEvidence(e, s, bookingId) {
  const a = e.authorization || {};
  const ref = s.confirmation_code || e.confirmationCode || e.booking?.confirmationCode;
  const consent = s.consent_text;
  const hash = s.consent_hash || a.authorizationTextHash;
  if (consent && hash && crypto.createHash('sha256').update(consent).digest('hex') !== hash.toLowerCase())
    throw Error('EVIDENCE_HASH_MISMATCH');
  const currency = (s.currency || a.currency || '').toUpperCase();
  const total = money(s.authorized_amount ?? a.authorizedAmount ?? e.authorizedAmount);
  const splits = s.payment_splits ?? s.paymentAuthorization?.splits ?? a.quoteSnapshot?.splits ?? [];
  const sum = splits.reduce((n,p)=>n+money(p.amount),0n);
  const mixed = splits.some(p=>String(p.currency || currency).toUpperCase() !== currency);
  const manifest = passengerManifest(s.passengers || s.passenger?.travellers || s.passenger_details?.travellers || []);
  const status = String(s.authorization_status || a.status || 'Not recorded').toUpperCase();
  const accepted = s.accepted_at || a.acceptedAt || a.consumedAt;
  const doc = new PDFDocument({size:'LETTER',margin:0,bufferPages:true,autoFirstPage:false});
  const chunks = [];
  const output = new Promise((resolve,reject)=>{
    doc.on('data', chunk=>chunks.push(chunk));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
  });
  doc.registerFont('body',requireFont.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'));
  doc.registerFont('bold',requireFont.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'));
  const navy='#163352', wine='#881438', ink='#203247', muted='#42566b';
  let y, section, table;
  function font(size,bold) { return doc.font(bold?'bold':'body').fontSize(size); }
  function draw(value,x,top,size=9,bold=false,color=ink) {
    font(size,bold).fillColor(color).text(String(value),x,top,{lineBreak:false});
  }
  function lines(value,width,size,bold=false) {
    const face=font(size,bold), parts=[];
    for (let rest of String(value).split(/\r?\n/)) {
      while (face.widthOfString(rest)>width) {
        const chars=Array.from(rest);
        let lo=1, hi=chars.length;
        while (hi-lo>1) {
          const mid=(lo+hi)>>1;
          if (face.widthOfString(chars.slice(0,mid).join(''))<=width) lo=mid;
          else hi=mid;
        }
        const space=chars.lastIndexOf(' ',lo);
        const cut=space>0?space:lo;
        parts.push(chars.slice(0,cut).join(''));
        rest=chars.slice(cut+(space>0?1:0)).join('');
      }
      parts.push(rest);
    }
    return parts;
  }
  function page() {
    doc.addPage();
    doc.rect(0,0,612,56).fill(navy);
    doc.rect(0,56,612,3).fill('#c69b52');
    draw('FareTransit',32,14,18,true,'white');
    draw('PASSENGER AUTHORIZATION EVIDENCE',265,13,10,true,'white');
    draw('Booking reference   '+ref,265,30,9,false,'white');
    y=70;
  }
  function band(name) {
    doc.rect(32,y,548,18).fill('#edf2f7');
    doc.rect(32,y,3,18).fill(wine);
    draw(name,41,y+3,9,true,navy);
    y+=22;
  }
  function heading(name,needed=32) {
    table=false;
    if (y+needed+28>742) page();
    else y+=6;
    section=name;
    band(name);
  }
  function room(height) {
    if (y+height<=742) return;
    page();
    if (section) band(section+'   /   Continued');
    if (table) columns();
  }
  function paragraph(value,size=9,bold=false,color=ink) {
    for (const line of lines(value,536,size,bold)) {
      room(size+4);
      draw(line,38,y,size,bold,color);
      y+=size+3;
    }
    y+=3;
  }
  function pair(label,value) {
    const parts=lines(value || 'Not recorded',414,9);
    parts.forEach((line,i)=>{
      room(14);
      if (!i) draw(label,38,y,8.5,true,muted);
      draw(line,160,y);
      y+=14;
    });
  }
  function columns() {
    draw('Merchant',38,y,9,true,navy);
    draw('Amount',435,y,9,true,navy);
    draw('Currency',515,y,9,true,navy);
    y+=16;
  }
  function row(name,amount,unit,strong=false) {
    const parts=lines(name,322,9,strong);
    const width=font(9,strong).widthOfString(amount);
    if (width>130 || font(9,strong).widthOfString(unit)>64) throw Error('EVIDENCE_COLUMN_OVERFLOW');
    room(Math.min(parts.length*13+6,620));
    parts.forEach((line,i)=>{
      room(19);
      if (strong) doc.rect(32,y,548,17).fill('#edf2f7');
      draw(line,38,y+2,9,strong);
      if (!i) {
        draw(amount,476-width,y+2,9,strong);
        draw(unit,515,y+2,9,strong);
      }
      y+=13;
    });
    y+=5;
  }
  page();
  paragraph(status+'   |   Accepted at '+utc(accepted),10,true,status==='AUTHORIZED'?'#126044':navy);
  paragraph('Generated '+utc(e.generatedAt)+'   |   Evidence ID '+e.evidenceId,8,false,muted);
  heading('Passenger & booking');
  pair('Booking ID',bookingId);
  pair('Passenger',s.passenger_name || s.passenger?.name || s.passenger_details?.name);
  pair('Customer email',s.customer_email || s.passenger?.email || s.passenger_details?.email);
  pair('Client / device',[s.client_ip || a.ipAddress,abbreviateUserAgent(s.user_agent || a.userAgent)].filter(Boolean).join('   ·   '));
  pair('Expiry',utc(a.expiresAt));
  heading('Passenger manifest');
  paragraph(manifest.summary+(manifest.occupiedSeats==null?'':'   ·   '+manifest.occupiedSeats+' occupied seats'),8.5);
  for (const group of manifest.groups) for (const p of group.rows) pair(p.label,p.name);
  heading('Flight itinerary   /   Airport local times');
  const it=s.itinerary_snapshot || s.itinerary || a.itinerarySnapshot || [];
  const legs=Array.isArray(it)?it:[
    ...(it.outboundSegments?.length ? it.outboundSegments : (it.outbound?[it.outbound]:[])).map(f=>({direction:'Outbound',...f})),
    ...(it.returnSegments?.length ? it.returnSegments : (it.return?[it.return]:[])).map(f=>({direction:'Return',...f}))
  ];
  if (!legs.length) paragraph('No flight segments recorded in the snapshot.');
  for (const f of legs) {
    const code=f.carrier_code || f.carrierCode || '';
    const airline=f.carrier_name || f.airline_name || f.airlineName || f.airline || (code && resolveAirlineName(code,''));
    const flight=[code,f.flight_number || f.flightNumber].filter(Boolean).join(' ');
    const route=[f.origin_airport || f.originCode,f.destination_airport || f.destinationCode].join(' → ');
    const times=['Dep '+[f.departure_date || f.departureDate,f.departure_time || f.departureTime].filter(Boolean).join(' '),
      'Arr '+[f.arrival_date || f.arrivalDate,f.arrival_time || f.arrivalTime].filter(Boolean).join(' ')];
    room(32);
    paragraph([f.journey_direction || f.direction || f.journey_role,route,airline,flight].filter(Boolean).join('   ·   '),9,true);
    paragraph([...times,f.cabin || f.cabinClass || f.cabin_class,f.stops==null?'':Number(f.stops)===0?'Nonstop':f.stops+' stops'].filter(Boolean).join('   |   '),8.5,false,muted);
  }
  heading('Payment authorization',Math.min(130,60+splits.length*18));
  paragraph(['Authorized total   '+decimal(total)+' '+currency,a.cardBrand,a.cardLast4 && a.cardLast4!=='****' && 'Ending in '+a.cardLast4].filter(Boolean).join('   ·   '),9,true,wine);
  if (splits.length) {
    table=true;
    columns();
    for (const p of splits) row(p.merchant_name || p.merchantName || 'Not recorded',decimal(money(p.amount)),p.currency || currency);
    row('Merchant split sum',mixed?'Mixed currencies':decimal(sum),mixed?'':currency,true);
    table=false;
    if (mixed || sum!==total) paragraph('REVIEW REQUIRED — Splits do not reconcile with the authorization. Original amounts retained.',9,true,wine);
  } else paragraph('No merchant splits recorded.');
  heading('Customer authorization agreement',Math.min(160,lines(consent || '',536,9).length*12+4));
  paragraph(consent || 'Original consent text unavailable in this snapshot.');
  heading('Email delivery & audit evidence',85);
  const delivery=e.emailDelivery || {};
  pair('Delivery recipient',delivery.recipient);
  pair('Sent at', [utc(delivery.sentAt),delivery.provider,delivery.status].filter(Boolean).join('   ·   '));
  pair('Message ID',delivery.messageId);
  pair('Consent version',s.consent_version || a.authorizationTextVersion);
  pair('SHA-256',hash);
  const token=a.token || a.tokenId;
  pair('Token reference',token && token.length>20?abbreviateString(token,10,10):token?'…'+token.slice(-4):null);
  const count=doc.bufferedPageRange().count;
  for(let i=0;i<count;i++) {
    doc.switchToPage(i);
    doc.rect(32,752,548,1).fill('#c5d2dd');
    draw('FareTransit   /   Confidential authorization evidence   ·   '+ref,32,761,8,false,muted);
    draw('Page '+(i+1)+' of '+count,499,761,8,true,navy);
  }
  doc.end();
  return output;
}
