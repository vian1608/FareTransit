export const inbound=s=>[s.journey_role,s.journeyRole,s.journey_direction,s.direction,s.leg].some(v=>/^(return|inbound)$/i.test(String(v||'').trim()));
export function classify(value,legs){
 const key=String(value||'').toUpperCase().replace(/[-_ ]/g,'');
 if(key==='MULTICITY'||legs.some(s=>Number(s.journey_index||s.journeyIndex)>2))return 'MULTI_CITY';
 if(key==='ROUNDTRIP'||legs.some(inbound))return 'ROUND_TRIP';
 return 'ONE_WAY';
}
export function resolvePair(legs,value){
 if(legs.length!==2||legs.some(inbound)||classify(value,legs)==='MULTI_CITY')return legs;
 const [a,b]=legs;
 const from=s=>s.origin_airport||s.originCode||s.departure_airport||s.from;
 const to=s=>s.destination_airport||s.destinationCode||s.arrival_airport||s.to;
 return from(a)&&to(a)&&from(a)!==to(a)&&from(a)===to(b)&&to(a)===from(b)
 ?[a,{...b,journey_direction:'return',direction:'inbound',journey_role:'RETURN'}]:legs;
}
