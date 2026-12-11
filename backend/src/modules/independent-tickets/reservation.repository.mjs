import supabase from '../../integrations/supabase/supabase.client.mjs';
import adminService from '../admin/admin.service.mjs';
import {reservationContext,suggestReservationGroups,validateReservationGroups} from './reservation-groups.mjs';
const unavailable=e=>['42P01','PGRST205','PGRST204'].includes(e?.code);
export async function readReservationRevision(id,{optional=false}={}){
 const {data,error}=await supabase.from('booking_airline_reservation_revisions').select('revision,snapshot').eq('booking_id',id).order('revision',{ascending:false}).limit(1).maybeSingle();
 if(error){if(optional&&unavailable(error))return null;throw new Error('Unable to read airline reservations.');}
 return data;
}
const respond=(res,status,message)=>res.status(status).json({success:false,error:{code:'RESERVATION_GROUP_ERROR',message}});
async function contextFor(id){
 const b=await adminService.getBookingDetails(id);
 if(!b?.id||b.deleted_at)return null;
 const context=reservationContext(b);
 return {b,context};
}
export async function getReservations(req,res,next){
 try{
  const v=await contextFor(req.params.id);
  if(!v)return respond(res,404,'Booking not available.');
  const {b,context}=v;
  const saved=await readReservationRevision(b.id);
  res.set('Cache-Control','no-store');
  return res.json({success:true,data:{...context,revision:saved?.revision||0,groups:saved?.snapshot||suggestReservationGroups(context),saved:Boolean(saved),legacy:{pnr:b.airline_confirmation_number||'',ticketNumber:b.ticket_number||''}}});
 }catch(e){return next(e);}
}
export async function saveReservations(req,res,next){
 try{
  const v=await contextFor(req.params.id);
  if(!v)return respond(res,404,'Booking not available.');
  const {b,context}=v;
  const revision=Number(req.body.revision),version=Number(req.body.bookingVersion);
  if(!Number.isInteger(revision)||revision<0||!Number.isInteger(version)||version!==context.bookingVersion)return respond(res,409,'Booking or reservation revision changed; reload first.');
  let groups;try{groups=validateReservationGroups(req.body.groups,context);}catch(e){return respond(res,422,e.message);}
  const {data,error}=await supabase.rpc('ft_save_airline_reservations',{p_booking:b.id,p_expected_revision:revision,p_expected_booking_version:version,p_actor:req.user?.email||'owner',p_reservations:groups});
  if(error){if(error.code==='40001')return respond(res,409,'Booking or reservation revision changed; reload first.');return respond(res,422,'Unable to save reservation details. Review the itinerary and try again.');}
  res.set('Cache-Control','no-store');
  return res.json({success:true,data:{...context,revision:data,groups,saved:true}});
 }catch(e){return next(e);}
}


export async function guardLegacyTicketing(req,res,next){
 try{
  if(req.path.endsWith('/email-preview')||req.path.endsWith('/email-manual-sent')){
   const type=String(req.body?.type||req.body?.emailType||req.body?.email_type||'').toLowerCase();
   if(!type.includes('ticket')&&!type.includes('final'))return next();
  }
  const identifier=String(req.params.id||'').trim();
  if(!identifier)return next();
  const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const q=supabase.from('bookings').select('id');
  const {data,error}=await (idPattern.test(identifier)?q.eq('id',identifier):q.eq('confirmation_code',identifier.toUpperCase())).maybeSingle();
  if(error)throw error;
  if(!data?.id)return next();
  const saved=await readReservationRevision(data.id,{optional:true});
  if(saved)return respond(res,409,'This booking uses airline reservations. Edit the reservation cards and use the E-Ticket Generator to preview and send the complete document.');
  return next();
 }catch(e){return next(e);}
}
