// Validate the saved source facts against the independently verified document.
 // CRM payment and card authorization state is not evidence of airline ticket issuance.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ticketDigits=value=>String(value||'').replace(/[- ]/g,'');
const validNumber=value=>/^\d{13}$/.test(ticketDigits(value));
const validReference=r=>/^[A-Z0-9]{2,3}$/.test(r.carrier)&&/^[A-Z0-9]{6}$/.test(r.pnr);
const segmentKeys=['direction','carrier','flight','from','to','departureDate','arrivalDate','departureTime','arrivalTime','cabin','operatingCarrier'];
const identityKeys=['direction','carrier','flight','from','to','departureDate'];
export function validateLinkedBooking(source, draft) {
  if(!source) return ['Original booking is unavailable. Restore it from Trash if applicable, then fetch it again.'];
  const errors=[];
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
  else source.segments.forEach((segment,i)=>{
    const target=draft.segments[i];
    if(identityKeys.some(k=>!segment[k])) {
      errors.push('Original segment '+(i+1)+' is missing core flight identity. Correct the booking and fetch it again.');
      return;
    }
    const changes=segmentKeys.filter(k=>segment[k]&&segment[k]!==target[k]);
    if(changes.length) errors.push('Segment '+(i+1)+' differs from the original booking ('+changes.join(', ')+'). Correct the booking and fetch it again.');
  });
  // Missing PNRs, ticket numbers and optional baggage/date details may be supplied
  // from genuine supplier records in the independent draft. validateTicket checks
  // their format and requires all issued ticket numbers and PNRs for a receipt.
  // No payment status or customer card authorization is inferred from these edits.
  if(draft.payment.show&&draft.payment.merchants.some(m=>m.status==='charged')) errors.push('Booking allocations alone do not prove captured merchant charges. Hide the optional merchant payment section to send the itinerary, or reconcile the charges through the payment workflow before issuing a payment receipt.');
  return errors;
}
