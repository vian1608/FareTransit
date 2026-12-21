export function inventory(snapshot,review=false){
 const all=new Map((snapshot.bookings||[]).map(b=>[b.id,b]));
 const bookings=[...all.values()].filter(b=>!b.deleted_at);
 const exceptions=[],events=[],documents=[];
 for(const [source,rows] of [['event',snapshot.events],['document',snapshot.documents]]){
  for(const x of rows||[]){
   const b=all.get(x.booking_id);
   const reason=!x.booking_id?'Unlinked':!b?'Missing booking':b.deleted_at?'Archived':!x.entity?'Unknown recipient':b.currency!==x.currency?'Currency mismatch':b.review?'Balance review':null;
   if(reason){
    if(review)exceptions.push({...x,reason,source,code:b?.confirmation_code});
    continue;
   }
   if(source==='event')events.push(x);
   else if(review)documents.push(x);
  }
 }
 return {...snapshot,bookings,events,documents,exceptions};
}
