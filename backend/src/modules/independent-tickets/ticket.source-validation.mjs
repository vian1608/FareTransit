// Validate the saved source facts against the independently verified document.
 // CRM payment and card authorization state is not evidence of airline ticket issuance.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ticketDigits=value=>String(value||'').replace(/[- ]/g,'');
const validNumber=value=>/^\d{13}$/.test(ticketDigits(value));
const validReference=r=>/^[A-Z0-9]{2,3}$/.test(r.carrier)&&/^[A-Z0-9]{6}$/.test(r.pnr);
const segmentKeys=['direction','carrier','flight','from','to','departureDate','arrivalDate','departureTime','arrivalTime','cabin','operatingCarrier'];
const identityKeys=['direction','carrier','flight','from','to','departureDate'];
// Internal evidence reference only, not a full card number, security code or bank details.
export function validExternalPaymentReference(value){
  const ref=String(value??'').trim();
  return /^[A-Za-z0-9][A-Za-z0-9 ._:/#-]{2,99}$/.test(ref)&&!/^\d{13,19}$/.test(ref.replace(/[ -]/g,''));
}
export function validateLinkedBooking(source, draft) {
  if(!source) return ['Original booking is unavailable. Restore it from Trash if applicable, then fetch it again.'];
  const errors=[];
  if(source.reservationGroups?.length||draft.reservationGroups?.length){
    if(!same(source.reservationGroups||[],draft.reservationGroups||[])||!same(source.passengers.map(p=>p.id),draft.passengers.map(p=>p.id)))errors.push('Saved airline reservations or their passenger/flight associations changed. Correct the CRM booking and fetch it again.');
  }
  if(!source.customer.email || !same(source.customer,draft.customer)) errors.push('Customer or primary recipient differs from the original booking. Correct the booking and fetch it again.');
  if(!source.passengers.length || source.passengers.length!==draft.passengers.length || source.passengers.some((p,i)=>!p.name||p.name!==draft.passengers[i]?.name)) {
    errors.push('Passenger names or count differ from the original booking. Correct the booking and fetch it again.');
  } else {
    source.passengers.forEach((p,i)=>{
      if(validNumber(p.ticketNumber)&&ticketDigits(p.ticketNumber)!==ticketDigits(draft.passengers[i].ticketNumber)) errors.push('Passenger '+(i+1)+': the saved issued ticket number differs. Correct the original booking before sending.');
    });
  }
  for(const ref of source.references.filter(validReference)) {
    if(!draft.references.some(r=>r.carrier===ref.carrier&&r.pnr===ref.pnr)) errors.push('A saved airline confirmation is missing or changed. Correct the original booking before sending.');
  }
  if(!source.segments.length || source.segments.length!==draft.segments.length) errors.push('Flight segment count differs from the original booking. Correct the booking and fetch it again.');
  else {
    // Legacy flight rows have no reliable insertion sequence. Match each saved
    // segment to exactly one draft segment by identity and all known facts.
    // For grouped reservations the stable segment ID and source must also match.
    const grouped=Boolean(source.reservationGroups?.length||draft.reservationGroups?.length);
    const matchIdentity=(a,b)=>identityKeys.every(k=>a[k]&&a[k]===b[k])&&(!grouped||(a.id&&a.source&&a.id===b.id&&a.source===b.source));
    const matchFacts=(a,b)=>matchIdentity(a,b)&&segmentKeys.every(k=>!a[k]||a[k]===b[k]);
    const candidates=source.segments.map(a=>draft.segments.map((b,j)=>matchFacts(a,b)?j:-1).filter(j=>j>=0));
    const assigned=Array(draft.segments.length).fill(-1);
    // Augmenting-path matching handles repeated flight identities with optional
    // missing fields without allowing one draft row to satisfy two source rows.
    const assign=(i,seen)=>{
      for(const j of candidates[i]){
        if(seen.has(j))continue;
        seen.add(j);
        if(assigned[j]===-1||assign(assigned[j],seen)){assigned[j]=i;return true;}
      }
      return false;
    };
    source.segments.forEach((segment,i)=>{
      if(identityKeys.some(k=>!segment[k])){
        errors.push('Original segment '+(i+1)+' is missing core flight identity. Correct the booking and fetch it again.');
      }else if(!assign(i,new Set())){
        const possible=draft.segments.find(target=>matchIdentity(segment,target));
        const changes=possible?segmentKeys.filter(k=>segment[k]&&segment[k]!==possible[k]):[];
        errors.push('Segment '+(i+1)+' differs from the original booking ('+(changes.length?changes.join(', '):'flight identity, reservation association or duplicate/missing segment')+'). Correct the booking and fetch it again.');
      }
    });
  }
  // Missing PNRs, ticket numbers and optional baggage/date details may be supplied
  // from genuine supplier records in the independent draft. validateTicket checks
  // their format and requires all issued ticket numbers and PNRs for a receipt.
  // No payment status or customer card authorization is inferred from these edits.
  return errors;
}

// Payment consent is independent of delivery eligibility for verified reservation documents.
export function eligibleLinkedDocument(b,email){
 const state=String(b?.status||'').trim().toUpperCase();
 return Boolean(b?.id&&!b.deleted_at&&Number.isInteger(b.booking_revision)&&b.booking_revision>0&&state&&!['DRAFT','CANCELLED','CANCELED','REFUNDED','VOID','VOIDED','FAILED'].includes(state)&&String(email||'').trim()&&String(b.email||'').trim().toLowerCase()===String(email).trim().toLowerCase());
}
export function linkedDocumentRevisionMatches(b,revision,{allowMissing=false}={}){
 return revision==null?allowMissing:Number(revision)===b.booking_revision;
}
