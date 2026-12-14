import supabase from '../../integrations/supabase/supabase.client.mjs';
const upper=v=>String(v||'').trim().toUpperCase();
const email=v=>String(v||'').trim().toLowerCase();
const blocked=['DRAFT','CANCELLED','CANCELED','FAILED','TICKETED','DONE','COMPLETED','REFUNDED','VOID','VOIDED'];
export const validManualToken=token=>typeof token==='string'&&/^fta_[A-Za-z0-9_-]{32}$/.test(token);
const readBooking=async id=>{
 const {data,error}=await supabase.from('bookings').select('id,status,deleted_at,email,booking_revision,authorization_token,authorization_status,authorization_expires_at').eq('id',id).maybeSingle();
 return error?null:data;
};
export async function manualAuthorizationEligible(id){
 const b=await readBooking(id);
 return Boolean(b?.id&&!b.deleted_at&&b.status&&!blocked.includes(upper(b.status))&&upper(b.authorization_status)!=='AUTHORIZED'&&upper(b.authorization_status)!=='ACCEPTED'&&email(b.email));
}
export function verifiedManualFacts(b,a,token,{allowAccepted=false,now=Date.now()}={}){
 if(!validManualToken(token)||!b?.id||b.deleted_at||b.authorization_token!==token||!Number.isInteger(b.booking_revision)||b.booking_revision<1||!a||a.booking_id!==b.id||a.token!==token||a.authorization_revision!==b.booking_revision)return null;
 const accepted=['ACCEPTED','AUTHORIZED'].includes(upper(a.status));
 if(accepted?(!allowAccepted||upper(b.authorization_status)!=='AUTHORIZED'||upper(a.authorization_status)!=='AUTHORIZED'||!a.consumed_at):upper(a.status)!=='PENDING'||!['AWAITING_PASSENGER','AWAITING_AUTHORIZATION'].includes(upper(b.authorization_status)))return null;
 if(!b.status||['CANCELLED','CANCELED','FAILED','REFUNDED','VOID','VOIDED','REAUTHORIZATION_REQUIRED'].includes(upper(b.status))||(!accepted&&blocked.includes(upper(b.status))))return null;
 const expiry=new Date(a.expires_at||a.authorization_expires_at).getTime();
 const bookingExpiry=new Date(b.authorization_expires_at).getTime();
 if(!(expiry>now&&bookingExpiry===expiry))return null;
 const snapshot=a.request_snapshot,recipient=email(snapshot?.passenger?.email);
 if(!a.request_snapshot_hash||snapshot?.bookingId!==b.id||Number(snapshot?.bookingRevision)!==b.booking_revision||!recipient||recipient!==email(b.email)||!snapshot?.paymentAuthorization?.splits?.length)return null;
 return {accepted,recipient,revision:b.booking_revision,bookingAuthorizationStatus:b.authorization_status,expiresAt:new Date(expiry).toISOString(),snapshot};
}
export async function readManualAuthorization(id,token,options={}){
 if(!validManualToken(token))return null;
 const b=await readBooking(id);
 if(!b)return null;
 const {data:a,error}=await supabase.from('passenger_authorizations').select('booking_id,token,status,authorization_status,authorization_revision,expires_at,authorization_expires_at,consumed_at,request_snapshot,request_snapshot_hash').eq('booking_id',id).eq('token',token).maybeSingle();
 if(error)return null;
 return verifiedManualFacts(b,a,token,options);
}
