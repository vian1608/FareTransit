// Shared presentation projection for PDF, HTML and plain text.
export function ticketJourneys(d){
 const groups=Array.isArray(d.reservationGroups)?d.reservationGroups:[];
 if(!groups.length)return ['outbound','inbound'].map(direction=>({direction,segments:d.segments.filter(s=>s.direction===direction),reservation:null})).filter(x=>x.segments.length);
 const assigned=new Set();
 const sections=[];
 for(const direction of ['outbound','inbound']){
  const directionSegments=d.segments.filter(s=>s.direction===direction);
  const byGroup=groups.map((reservation,i)=>{
   const ids=new Set(reservation.segments.map(s=>s.id));
   const segments=directionSegments.filter(s=>ids.has(s.id)&&!assigned.has(s.id));
   segments.forEach(s=>assigned.add(s.id));
   return {direction,segments,reservation,reservationNumber:i+1};
  }).filter(s=>s.segments.length);
  byGroup.sort((a,b)=>directionSegments.indexOf(a.segments[0])-directionSegments.indexOf(b.segments[0]));
  sections.push(...byGroup);
  const unassigned=directionSegments.filter(s=>!assigned.has(s.id));
  if(unassigned.length)sections.push({direction,segments:unassigned,reservation:null,unassigned:true});
 }
 return sections;
}
export function journeyHeading(section){
 const direction=section.direction==='outbound'?'Outbound journey':'Inbound journey';
 return section.reservation?direction+' — Reservation '+String(section.reservationNumber).padStart(2,'0'):section.unassigned?direction+' — Unassigned flights':direction;
}
export function reservationPassengerRows(d,group){
 return d.passengers.map(p=>{
  const t=group.tickets.find(t=>t.passengerId===p.id);
  return {name:p.name,ticketNumber:t?.ticketNumber||'',issuingCarrier:t?.issuingCarrier||group.carrier};
 });
}
