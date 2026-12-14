import express from 'express';
import { randomUUID,createHash } from 'node:crypto';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import adminService from '../admin/admin.service.mjs';
import {validateLinkedBooking,validExternalPaymentReference,linkedDocumentRevisionMatches} from './ticket.source-validation.mjs';
import {normalizeTicket,mapBooking,validateTicket,prepareCustomerDocument} from './ticket.model.mjs';
import {renderTicket,ticketText} from './ticket.renderer.mjs';
import {recipientEntries} from './ticket.recipients.mjs';
import {normalizeResend,currentArchiveMatches,blockedBookingStatus} from './ticket.resend.mjs';
import {readReservationRevision} from './reservation.repository.mjs';
import {ticketSubject} from './ticket.subject.mjs';
import {readLinkedAuthorization,readLinkedDocument,sharedFinalTicketEnabled} from './ticket.linked-authorization.mjs';
const router=express.Router();
const table='independent_tickets';
const bucket='independent-ticket-pdfs';
const fail=(res,status,message)=>res.status(status).json({success:false,error:{code:'INDEPENDENT_TICKET_ERROR',message}});
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
const check=({data,error})=>{if(error)throw new Error('Independent ticket storage operation failed.');return data;};
const one=async id=>check(await supabase.from(table).select('*').eq('id',id).maybeSingle());
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const loadLinked=async id=>{
 const b=await adminService.getBookingDetails(id);
 if(!b?.id||b.deleted_at)return null;
 const saved=await readReservationRevision(b.id,{optional:true});
 return {...b,...(saved?{reservationGroups:saved.snapshot}:{})};
};
const sourceErrors=async(sourceId,draft)=>{
 if(!sourceId)return [];
 const booking=await loadLinked(sourceId);
 return validateLinkedBooking(booking?.id?mapBooking(booking):null,draft);
};
router.use((req,res,next)=>{
 if(process.env.INDEPENDENT_TICKETS_ENABLED!=='true')return fail(res,503,'Independent tickets are disabled.');
 if(req.user?.role!=='admin')return fail(res,403,'Owner access required during initial rollout.');
 const reviewOnly=(req.method==='GET'&&/^\/bookings\/[^/]+$/.test(req.path))||(req.method==='POST'&&req.path==='/preview');
 if(process.env.INDEPENDENT_TICKET_PERSISTENCE_ENABLED!=='true'&&!reviewOnly)return fail(res,503,'Ticket persistence is disabled during review.');
 next();
});
router.get('/bookings/:id',wrap(async(req,res)=>{
 const b=await loadLinked(req.params.id);
 if(!b?.id)return fail(res,404,'Booking not found.');
 let existingTicketId=null;
 if(process.env.INDEPENDENT_TICKET_PERSISTENCE_ENABLED==='true'){
  const existing=check(await supabase.from(table).select('id').eq('source_booking_id',b.id).order('updated_at',{ascending:false}).limit(1));
  existingTicketId=existing?.[0]?.id||null;
 }
 res.json({success:true,data:mapBooking(b),sourceBookingId:b.id,reference:b.confirmation_code,existingTicketId});
}));
router.get('/tickets',wrap(async(req,res)=>{
 const offset=Math.max(0,Math.min(100000,Math.floor(Number(req.query.offset)||0)));
 const limit=[10,25,50,100].includes(Number(req.query.limit))?Number(req.query.limit):25;
 const email=String(req.query.email||'').trim().slice(0,254);
 const search=String(req.query.search||'').trim().slice(0,200),airline=String(req.query.airline||'').trim().toUpperCase().slice(0,3);
 const allowed=['all','draft','queued','processing','sent','delivered','opened','no_open','delivery_delayed','bounced','failed','suppressed','complained','uncertain'];
 const status=allowed.includes(req.query.status)?req.query.status:'all';
 const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
 const from=date(req.query.from),to=date(req.query.to);
 if((req.query.from&&!from)||(req.query.to&&!to)||(from&&to&&from>to))return fail(res,400,'Invalid date range.');
 const trip=['all','round','oneway','multi','unknown'].includes(req.query.trip)?req.query.trip:'all';
 const result=check(await supabase.rpc('ft_independent_ticket_history_v3',{p_search:search,p_status:status,p_airline:airline,p_from:from,p_to:to,p_offset:offset,p_limit:limit,p_email:email,p_trip:trip}));
 res.set('Cache-Control','no-store');
 res.json({success:true,...result,providerWebhookConfigured:Boolean(process.env.RESEND_INDEPENDENT_TICKET_WEBHOOK_SECRET)});
}));
router.get('/tickets/:id',wrap(async(req,res)=>{
 const ticket=await one(req.params.id);
 if(!ticket)return fail(res,404,'Ticket not found.');
 const deliveries=check(await supabase.from('independent_ticket_activity').select('*').eq('ticket_id',ticket.id).order('created_at',{ascending:false}).limit(50));
 res.json({success:true,data:ticket,deliveries});
}));
const summary=d=>({passenger:d.passengers[0]?.name||'',email:d.customer.email,route:d.segments.map(s=>s.from+'–'+s.to).join(', ')});
router.post('/tickets',wrap(async(req,res)=>{
 const source=req.body.sourceBookingId||null;
 if(source&&!(await adminService.getBookingDetails(source))?.id)return fail(res,404,'Booking not found.');
 const d=normalizeTicket(req.body.data);
 const id=randomUUID();
 const data=check(await supabase.from(table).insert({id,source_booking_id:source,reference:'FT-ET-'+id.slice(0,12).toUpperCase(),draft:d,summary:summary(d),created_by:req.user.email||'owner'}).select('*').single());
 res.status(201).json({success:true,data});
}));
router.patch('/tickets/:id',wrap(async(req,res)=>{
 const revision=Number(req.body.revision);
 if(!Number.isInteger(revision)||revision<1)return fail(res,400,'Draft revision required.');
 const d=normalizeTicket(req.body.data);
 const data=check(await supabase.from(table).update({draft:d,summary:summary(d),revision:revision+1,updated_at:new Date().toISOString()}).eq('id',req.params.id).eq('revision',revision).select('*').maybeSingle());
 if(!data)return fail(res,409,'Draft changed or no longer exists. Reload before editing.');
 res.json({success:true,data});
}));
router.post('/preview',wrap(async(req,res)=>{
 const d=normalizeTicket(req.body.data);
 const errors=[...validateTicket(d),...await sourceErrors(req.body.sourceBookingId,d)];
 const {document,warnings}=prepareCustomerDocument(d);
 res.json({success:true,html:renderTicket(document,{draft:true}),errors,warnings});
}));
router.post('/tickets/:id/send',wrap(async(req,res)=>{
 if(process.env.INDEPENDENT_TICKET_EMAIL_ENABLED!=='true'||process.env.INDEPENDENT_TICKET_WORKER_ENABLED!=='true'||!process.env.RESEND_API_KEY)return fail(res,503,'Independent email delivery is disabled or unconfigured.');
 const t=await one(req.params.id);
 if(!t)return fail(res,404,'Ticket not found.');
 if(t.revision!==Number(req.body.revision))return fail(res,409,'Save and reload the latest revision before sending.');
 const d=normalizeTicket(t.draft);
 const errors=validateTicket(d,{sending:true});
 if(errors.length)return fail(res,422,errors.join(' '));
 let sourceAuthorization=null,sourceBooking=null;
 if(t.source_booking_id){
  if(sharedFinalTicketEnabled()){
   sourceBooking=await readLinkedDocument(t.source_booking_id,d.customer.email);
   if(!sourceBooking)return fail(res,409,'The linked booking is unavailable or the primary recipient changed. Reload the booking.');
   sourceAuthorization=await readLinkedAuthorization(t.source_booking_id,d.customer.email);
   if(sourceAuthorization?.revision!==sourceBooking.booking_revision)sourceAuthorization=null;
  }
  const issues=await sourceErrors(t.source_booking_id,d);
  if(issues.length)return fail(res,422,issues.join(' '));
 }
 if(req.body.recipientsVerified!==true)return fail(res,422,'Confirm the passenger authorized delivery to the selected recipient addresses.');
 // Internal evidence changes alone must not enqueue a duplicate customer document.
 const {document:publicDocument}=prepareCustomerDocument(d);
 const key=hash({ticket:t.id,document:{...publicDocument,verified:undefined}});
 const requested=req.body.additionalRecipients??[];
 if(requested.length&&req.body.recipientsVerified!==true)return fail(res,422,'Confirm the passenger authorized all additional recipients.');
 let entries;
 try{entries=recipientEntries(d.customer.email,requested,key,{includePrimary:true});}catch(e){return fail(res,422,e.message);}
 // Do not imply gateway verification. The owner has confirmed the document;
 // optional individual receipt evidence is recorded only if actually supplied.
 const declaredPayment=publicDocument.payment.show&&publicDocument.payment.merchants.some(m=>m.status==='charged')?{
  method:'owner_declared_payment_details',
  declared_by:req.user.email||'owner',
  declared_at:new Date().toISOString(),
  merchants:d.payment.merchants.filter(m=>m.status==='charged').map(m=>({
   merchant:m.merchant,amount:m.amount,currency:m.currency,
   ...(validExternalPaymentReference(m.externalReference)?{reference:m.externalReference}:{}),
   receipt_confirmed:validExternalPaymentReference(m.externalReference)&&m.externalVerified===true
  }))
 }:null;
 const payload={recipient:d.customer.email,group_key:key,subject:ticketSubject(publicDocument),html:renderTicket(publicDocument),text:ticketText(publicDocument),snapshot:publicDocument,reference:t.reference,...(sourceBooking?{source_booking_id:t.source_booking_id,source_booking_revision:sourceBooking.booking_revision}:{}),...(sourceAuthorization?{source_authorization_id:sourceAuthorization.authorizationId}:{}),...(declaredPayment?{external_payment_verification:declaredPayment}:{})};
 const result=check(await supabase.rpc('ft_enqueue_independent_recipient_batch',{p_ticket:t.id,p_revision:t.revision,p_source:null,p_payload:payload,p_entries:entries,p_actor:req.user.email||'owner'}));
 if(!result)return fail(res,409,'Draft changed before send; reload and retry.');
 // Preserve the original response shape for older CRM tabs on single-recipient sends.
 res.status(202).json({success:true,data:result[0].id,deliveries:result});
}));
router.post('/deliveries/:id/add-recipients',wrap(async(req,res)=>{
 if(process.env.INDEPENDENT_TICKET_EMAIL_ENABLED!=='true'||process.env.INDEPENDENT_TICKET_WORKER_ENABLED!=='true'||!process.env.RESEND_API_KEY)return fail(res,503,'Independent email delivery is disabled or unconfigured.');
 if(req.body.recipientsVerified!==true)return fail(res,422,'Confirm passenger authorization and that the archived itinerary is still appropriate to share.');
 const original=check(await supabase.from('independent_ticket_deliveries').select('id,ticket_id,revision,status,payload,pdf_path,idempotency_key').eq('id',req.params.id).maybeSingle());
 if(!original)return fail(res,404,'Delivery not found.');
 if(original.status!=='sent'||!original.pdf_path)return fail(res,409,'Only a successfully sent ticket with an archived PDF may be forwarded.');
 const linked=await one(original.ticket_id);
 if(!linked)return fail(res,404,'Ticket not found.');
 if(linked.source_booking_id&&sharedFinalTicketEnabled()){
  const b=await loadLinked(linked.source_booking_id);
  const current=await readLinkedDocument(linked.source_booking_id,original.payload.snapshot?.customer?.email);
  if(!b||blockedBookingStatus(b.status)||!current||!linkedDocumentRevisionMatches(current,original.payload.source_booking_revision,{allowMissing:true})||validateLinkedBooking(mapBooking(b),normalizeTicket(original.payload.snapshot)).length)return fail(res,409,'Booking has changed; review the current ticket.');
 }
 let entries;
 try{entries=recipientEntries(original.payload.snapshot?.customer?.email||original.payload.recipient,req.body.recipients,original.payload.group_key||original.idempotency_key);}catch(e){return fail(res,422,e.message);}
 const result=check(await supabase.rpc('ft_enqueue_independent_recipient_batch',{p_ticket:original.ticket_id,p_revision:original.revision,p_source:original.id,p_payload:null,p_entries:entries,p_actor:req.user.email||'owner'}));
 if(!result)return fail(res,409,'Archived delivery is no longer available.');
 res.status(202).json({success:true,deliveries:result});
}));
router.post('/deliveries/:id/resend',wrap(async(req,res)=>{
 if(process.env.INDEPENDENT_TICKET_EMAIL_ENABLED!=='true'||process.env.INDEPENDENT_TICKET_WORKER_ENABLED!=='true'||!process.env.RESEND_API_KEY)return fail(res,503,'Independent email delivery is disabled or unconfigured.');
 let input;try{input=normalizeResend(req.body);}catch(e){return fail(res,422,e.message);}
 const original=check(await supabase.from('independent_ticket_deliveries').select('id,ticket_id,status,payload,pdf_path').eq('id',req.params.id).maybeSingle());
 if(!original||original.status!=='sent'||!original.pdf_path)return fail(res,409,'A previously accepted delivery with an archived PDF is required.');
 const t=await one(original.ticket_id);
 if(!t||!currentArchiveMatches(original.payload.snapshot,t.draft))return fail(res,409,'Ticket content has changed. Review and send the latest verified ticket instead.');
 if(t.source_booking_id){
  const booking=await loadLinked(t.source_booking_id);
  if(!booking||blockedBookingStatus(booking.status))return fail(res,409,'The original booking is unavailable or cancelled.');
  const issues=validateLinkedBooking(mapBooking(booking),normalizeTicket(original.payload.snapshot));
  if(issues.length)return fail(res,409,issues.join(' '));
  if(sharedFinalTicketEnabled()){
   const current=await readLinkedDocument(t.source_booking_id,original.payload.snapshot?.customer?.email);
   if(!current||!linkedDocumentRevisionMatches(current,original.payload.source_booking_revision,{allowMissing:true}))return fail(res,409,'Booking has changed; review the current ticket.');
  }
 }
 const result=await supabase.rpc('ft_enqueue_independent_ticket_resend',{p_source:original.id,p_request:input.requestId,p_recipient:input.recipient,p_reason:input.reason,p_actor:req.user.email||'owner',p_expected_revision:t.revision});
 if(result.error)return fail(res,409,'Resend blocked: check for a pending or uncertain delivery, recipient suppression, recent resend, or changed booking.');
 if(!result.data)return fail(res,409,'Archived delivery is no longer available.');
 res.status(202).json({success:true,deliveries:result.data});
}));
router.post('/deliveries/:id/retry',wrap(async(req,res)=>{
 if(process.env.INDEPENDENT_TICKET_EMAIL_ENABLED!=='true')return fail(res,503,'Independent email delivery is disabled.');
 // Only definitively rejected deliveries are eligible; uncertain provider outcomes require reconciliation.
 const data=check(await supabase.from('independent_ticket_deliveries').update({status:'queued',next_attempt_at:new Date().toISOString(),last_error:null,updated_at:new Date().toISOString()}).eq('id',req.params.id).eq('status','failed').eq('retry_safe',true).lt('attempts',4).select('id,status').maybeSingle());
 if(!data)return fail(res,409,'Delivery is not eligible for safe retry.');
 res.status(202).json({success:true,data});
}));
router.post('/deliveries/:id/process',wrap(async(req,res)=>{
 if(process.env.INDEPENDENT_TICKET_EMAIL_ENABLED!=='true'||process.env.INDEPENDENT_TICKET_WORKER_ENABLED!=='true')return fail(res,503,'Independent email delivery is disabled.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id))return fail(res,400,'Invalid delivery ID.');
 const readStatus=()=>supabase.from('independent_ticket_deliveries').select('id,status,attempts,provider_id,last_error').eq('id',req.params.id).maybeSingle();
 const existing=check(await readStatus());
 if(!existing)return fail(res,404,'Delivery not found.');
 const {dispatchIndependentTicket,independentDeliveryConfigured}=await import('./ticket.dispatch.mjs');
 if(!independentDeliveryConfigured())return fail(res,503,'Independent email provider or worker is not configured.');
 await dispatchIndependentTicket(req.params.id);
 const status=check(await readStatus());
 res.set('Cache-Control','no-store');
 res.json({success:true,data:status});
}));
router.get('/deliveries/:id',wrap(async(req,res)=>{
 const d=check(await supabase.from('independent_ticket_deliveries').select('id,ticket_id,revision,status,payload,pdf_path').eq('id',req.params.id).maybeSingle());
 if(!d)return fail(res,404,'Delivery not found.');
 res.json({success:true,data:{id:d.id,ticket_id:d.ticket_id,revision:d.revision,status:d.status,snapshot:d.payload.snapshot,pdf_path:d.pdf_path}});
}));
router.get('/deliveries/:id/pdf',wrap(async(req,res)=>{
 const d=check(await supabase.from('independent_ticket_deliveries').select('id,pdf_path').eq('id',req.params.id).maybeSingle());
 if(!d?.pdf_path)return fail(res,404,'Archived PDF not available.');
 const result=await supabase.storage.from(bucket).download(d.pdf_path);
 if(result.error)return fail(res,503,'Archived PDF could not be retrieved.');
 res.set({'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="FareTransit-ticket.pdf"','Cache-Control':'no-store'});
 res.send(Buffer.from(await result.data.arrayBuffer()));
}));
export default router;
