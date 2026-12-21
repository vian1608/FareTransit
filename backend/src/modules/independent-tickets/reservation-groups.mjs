// Shared reservation mapping; preserve explicit flight/passenger ownership, never infer PNRs.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const carrier=/^[A-Z0-9]{2,3}$/;
const pnr=/^[A-Z0-9]{6}$/;
const number=/^\d{13}$/;
const clean=v=>String(v??'').trim();
const upper=v=>clean(v).toUpperCase();
const digits=v=>clean(v).replace(/[- ]/g,'');
const direction=s=>['return','inbound'].includes(String(s.journey_direction||s.leg||s.direction).toLowerCase())?'inbound':'outbound';
export function reservationContext(b){
 const raw=(b.itinerary_segments?.length?b.itinerary_segments:b.flights)||[];
 const legacyIds=new Set((b.flights||[]).map(s=>s.id));
 const segments=raw.map(s=>({id:s.id,source:legacyIds.has(s.id)?'flight':'segment',direction:direction(s),carrier:upper(s.carrier_code||s.marketing_carrier_code||s.carrierCode),flight:clean(s.flight_number||s.flightNumber),from:upper(s.origin_airport||s.departure_airport||s.originCode),to:upper(s.destination_airport||s.arrival_airport||s.destinationCode),date:clean(s.departure_date||s.departureDate)}));
 const passengers=(b.travellers||b.passengers||[]).map(p=>({id:p.id,name:[p.first_name||p.firstName,p.middle_name||p.middleName,p.last_name||p.lastName].filter(Boolean).join(' ')}));
 if(!segments.length||!passengers.length||segments.some(s=>!uuid.test(s.id||'')||!carrier.test(s.carrier))||passengers.some(p=>!uuid.test(p.id||'')||!p.name)||new Set(segments.map(s=>s.id)).size!==segments.length||new Set(passengers.map(p=>p.id)).size!==passengers.length)throw new Error('Save the complete booking itinerary and passenger details before creating reservations.');
 return {segments,passengers,bookingVersion:Number(b.currentVersion||b.version||1)};
}
export function suggestReservationGroups(context){
 const byGroup=new Map();
 for(const s of context.segments){
  const key=s.direction+'|'+s.carrier;
  if(!byGroup.has(key))byGroup.set(key,{carrier:s.carrier,pnr:'',segments:[],tickets:context.passengers.map(p=>({passengerId:p.id,ticketNumber:'',issuingCarrier:s.carrier}))});
  byGroup.get(key).segments.push({id:s.id,source:s.source});
 }
 return [...byGroup.values()];
}
export function validateReservationGroups(raw,context,{issued=false}={}){
 if(!Array.isArray(raw)||raw.length<1||raw.length>30)throw new Error('Enter between 1 and 30 airline reservations.');
 if(!context.segments.length||!context.passengers.length||context.segments.some(s=>!uuid.test(s.id||'')||!['flight','segment'].includes(s.source))||context.passengers.some(p=>!uuid.test(p.id||''))||new Set(context.segments.map(s=>s.id)).size!==context.segments.length||new Set(context.passengers.map(p=>p.id)).size!==context.passengers.length)throw new Error('Reservation associations require unique saved flight and passenger identities.');
 const sources=new Map(context.segments.map(s=>[s.id,s]));
 const travellers=new Set(context.passengers.map(p=>p.id));
 const used=new Set(),numbers=new Set();
 const references=new Set();
 const groups=raw.map((r,i)=>{
  const c=upper(r?.carrier),p=upper(r?.pnr);
  if(p&&references.has(c+':'+p))throw new Error('Combine flights with the same carrier and PNR.');
  if(p)references.add(c+':'+p);
  if(!carrier.test(c)||(p&&!pnr.test(p))||(issued&&!p))throw new Error('Reservation '+(i+1)+': enter a valid carrier and 6-character PNR.');
  if(!Array.isArray(r.segments)||!r.segments.length)throw new Error('Reservation '+(i+1)+': select at least one flight.');
  const segments=r.segments.map(s=>{
   const actual=sources.get(s?.id);
   if(!actual||s.source!==actual.source||used.has(s.id))throw new Error('Each current flight must belong to exactly one reservation.');
   used.add(s.id);return {id:s.id,source:actual.source};
  });
  if(!Array.isArray(r.tickets)||r.tickets.length>travellers.size)throw new Error('Invalid passenger ticket rows.');
  const byPassenger=new Map();
  for(const t of r.tickets){
   const id=t?.passengerId,n=digits(t?.ticketNumber),issuer=upper(t?.issuingCarrier||c);
   if(!travellers.has(id)||byPassenger.has(id)||!carrier.test(issuer)||(n&&!number.test(n))||(issued&&!n))throw new Error('Reservation '+(i+1)+': check passenger, issuing airline, and 13-digit ticket number.');
   if(n&&numbers.has(n))throw new Error('An issued ticket number cannot be assigned to multiple passengers or reservations. Group flights under the same reservation when they share one ticket.');
   if(n)numbers.add(n);
   byPassenger.set(id,{passengerId:id,ticketNumber:n,issuingCarrier:issuer});
  }
  const tickets=context.passengers.map(t=>byPassenger.get(t.id)||{passengerId:t.id,ticketNumber:'',issuingCarrier:c});
  if(issued&&tickets.some(t=>!t.ticketNumber))throw new Error('Every passenger requires an issued ticket number in each reservation.');
  return {carrier:c,pnr:p,segments,tickets};
 });
 if(used.size!==context.segments.length)throw new Error('Assign every current flight to a reservation before saving.');
 return groups;
}
