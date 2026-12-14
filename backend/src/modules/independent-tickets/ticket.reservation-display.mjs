// Shared presentation projection for PDF, HTML and plain text.
export function ticketJourneys(d){
 const groups=Array.isArray(d.reservationGroups)?d.reservationGroups:[];
 if(!groups.length)return ['outbound','inbound'].map(direction=>({direction,segments:d.segments.filter(s=>s.direction===direction),reservation:null})).filter(x=>x.segments.length);
 const sections=[];
 for(const direction of ['outbound','inbound']){
  let current=null;
  for(const segment of d.segments.filter(s=>s.direction===direction)){
   const index=groups.findIndex(g=>g.segments.some(x=>x.id===segment.id));
   if(!current||current.reservationNumber!==index+1){
    current={direction,segments:[],reservation:index>=0?groups[index]:null,reservationNumber:index+1,unassigned:index<0};
    sections.push(current);
   }
   current.segments.push(segment);
  }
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
