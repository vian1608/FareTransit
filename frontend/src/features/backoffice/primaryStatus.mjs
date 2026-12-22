export const bookingStatuses=['TICKETED','PENDING','REFUNDED'];
const upper=x=>String(x||'').trim().toUpperCase();
export function primaryStatus(status,ticket,payment){
 if(upper(payment)==='REFUNDED')return 'REFUNDED';
 if(['CANCELLED','CANCELED','VOID','VOIDED','EXCHANGED','EXPIRED'].includes(upper(status)))return 'PENDING';
 const issued=upper(ticket)||upper(status);
 return ['ISSUED','TICKETED','FULLY_TICKETED'].includes(issued)?'TICKETED':'PENDING';
}
