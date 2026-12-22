export const bookingStatuses=['TICKETED','PENDING','REFUNDED','CANCELLED'];
const upper=x=>String(x||'').trim().toUpperCase();
export function primaryStatus(status,ticket,payment){
 if(['CANCELLED','CANCELED'].includes(upper(status)))return 'CANCELLED';
 if(upper(payment)==='REFUNDED')return 'REFUNDED';
 if(['VOID','VOIDED','EXCHANGED','EXPIRED'].includes(upper(status)))return 'PENDING';
 const issued=upper(ticket)||upper(status);
 return ['ISSUED','TICKETED','FULLY_TICKETED'].includes(issued)?'TICKETED':'PENDING';
}
