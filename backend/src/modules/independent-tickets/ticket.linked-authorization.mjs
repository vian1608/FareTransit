import supabase from '../../integrations/supabase/supabase.client.mjs';
import {eligibleLinkedDocument} from './ticket.source-validation.mjs';
export function sharedFinalTicketEnabled(){
 return ['INDEPENDENT_TICKETS_ENABLED','INDEPENDENT_TICKET_PERSISTENCE_ENABLED','INDEPENDENT_TICKET_EMAIL_ENABLED','INDEPENDENT_TICKET_WORKER_ENABLED'].every(k=>process.env[k]==='true');
}
export const sharedFinalTicketConflict=res=>res.status(409).json({success:false,error:{code:'USE_SHARED_TICKET_GENERATOR',message:'Review and send the final ticket using the E-Ticket Generator so its PDF and delivery history are archived.'}});
const status=v=>String(v||'').trim().toUpperCase();
export function eligibleLinkedBooking(b,email){
 return Boolean(b?.id&&!b.deleted_at&&Number.isInteger(b.booking_revision)&&b.booking_revision>0&&b.authorization_token&&status(b.authorization_status)==='AUTHORIZED'&&!['DRAFT','PENDING','AWAITING_AUTHORIZATION','REAUTHORIZATION_REQUIRED','CANCELLED','CANCELED','REFUNDED','VOID','VOIDED','FAILED'].includes(status(b.status))&&status(b.status)&&email&&String(b.email||'').trim().toLowerCase()===String(email).trim().toLowerCase());
}
export async function readLinkedDocument(id,email){
 const {data:b,error}=await supabase.from('bookings').select('id,status,deleted_at,email,booking_revision,authorization_status,authorization_token').eq('id',id).maybeSingle();
 if(error)throw Error('Linked booking lookup failed');
 return eligibleLinkedDocument(b,email)?b:null;
}
export async function readLinkedAuthorization(id,email){
 const {data:b,error}=await supabase.from('bookings').select('id,status,deleted_at,email,booking_revision,authorization_status,authorization_token').eq('id',id).maybeSingle();
 if(error||!eligibleLinkedBooking(b,email))return null;
 const {data:a,error:ae}=await supabase.from('passenger_authorizations').select('id,token,status,authorization_status,authorization_revision,consumed_at,request_snapshot_hash,authorization_text_hash').eq('booking_id',id).eq('token',b.authorization_token).eq('authorization_revision',b.booking_revision).maybeSingle();
 if(ae||!a||!['ACCEPTED','AUTHORIZED'].includes(status(a.status))||status(a.authorization_status)!=='AUTHORIZED'||!a.consumed_at||!a.request_snapshot_hash||!a.authorization_text_hash)return null;
 const {data:e,error:ee}=await supabase.from('authorization_snapshots').select('id').eq('booking_id',id).eq('booking_revision',b.booking_revision).eq('token',b.authorization_token).eq('request_snapshot_hash',a.request_snapshot_hash).eq('consent_hash',a.authorization_text_hash).eq('accepted_at',a.consumed_at).limit(1);
 if(ee||!e?.length)return null;
 return {revision:b.booking_revision,authorizationId:a.id,token:b.authorization_token};
}
