export function requireThat(ok,message='Review your entries'){
 if(!ok) throw Object.assign(new Error(message),{safe:true});
}
export function field(x,max=100){
 requireThat(typeof x==='string'&&x.trim()&&x.length<=max&&!/[<>\x00-\x1f]|(?:\d[ -]?){14,}/.test(x),'Check required fields. Do not include payment credentials.');
 return x.trim();
}
export function quote(b,people,segments,input){
 const {ids,legs,fees,method}=input;
 requireThat(b.status==='TICKETED'&&b.updated_at,'Only ticketed bookings can be changed');
 requireThat(Array.isArray(ids)&&ids.length&&new Set(ids).size===ids.length&&ids.every(id=>people.some(p=>p.id===id)),'Select passengers');
 requireThat(Array.isArray(legs)&&legs.length&&new Set(legs.map(l=>l.id)).size===legs.length&&legs.every(l=>segments.some(s=>s.id===l.id)),'Select flights');
 requireThat(input.verified===true,'Verify applicable flight coupons and fare conditions with the airline');
 const changes=legs.map(l=>{
  const s=segments.find(a=>a.id===l.id);
  requireThat(Date.parse(s.departure_at_utc)>Date.now(),'Past or unverified departure. Airline review required.');
  return {id:s.id,previous:describe(s),proposed:field(l.proposed,500)};
 });
 requireThat(Array.isArray(fees)&&fees.length===4&&fees.every(f=>/^\d{1,6}(\.\d{1,2})?$/.test(f)),'Enter four nonnegative USD amounts');
 const cents=fees.map(f=>Math.round(Number(f)*100)),total=cents.reduce((a,b)=>a+b,0);
 requireThat(total?['link','saved','contact'].includes(method):method==='waiver','Check collection method and total');
 let checkout=null;
 if(method==='link'){
 requireThat(/^https:\/\/collectcheckout\.com\/r\/[a-zA-Z0-9_-]{6,100}$/.test(input.link),'Use a unique Collect Checkout payment link');
 checkout=input.link;
 }
 return {code:b.confirmation_code,revision:b.updated_at,passengers:people.filter(p=>ids.includes(p.id)),changes,cents,total,method,checkout,
 terms:field(input.terms,1200),merchant:total?field(input.merchant,160):'No charge',reason:field(input.reason),eligibility:field(input.eligibility,180)};
}
export function describe(s){
 return [s.journey_role||s.direction,s.carrier_code,s.flight_number,s.origin_airport+' → '+s.destination_airport,s.departure_date,s.departure_time,'to',s.arrival_date,s.arrival_time,s.cabin].filter(Boolean).join(' ');
}
