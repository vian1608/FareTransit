import {normalizeManualEmail,manualKey,manualTemplate,uuid} from './admin.manual-email-template.mjs';
import {deliverServiceEmail} from './admin.service-email-history.mjs';
import {normalizeEmailAttachments} from './admin.email-attachments.mjs';
const failure=(res,status,message)=>res.status(status).json({success:false,error:{code:'MANUAL_EMAIL',message}});
const db=async()=> (await import('../../integrations/supabase/supabase.client.mjs')).default;
export function previewManualEmail(req,res){
 res.set('Cache-Control','no-store');
 try{const d=normalizeManualEmail(req.body);return res.json({success:true,data:{recipient:d.email,...manualTemplate(d)}});}catch(e){return failure(res,400,e.message);}
}
export async function sendManualEmail(req,res,{deliver=deliverServiceEmail,getDb=db}={}){
 res.set('Cache-Control','no-store');
 let d,key;
 try{d=normalizeManualEmail(req.body);normalizeEmailAttachments(req.body?.attachments);key=manualKey(req.body?.requestId);if(req.body?.confirm!==true)throw Error('Review the preview and confirm the recipient before sending.');}catch(e){return failure(res,400,e.message);}
 const resendOf=req.body?.resendOf||null;
 if(resendOf&&!uuid.test(resendOf))return failure(res,400,'Invalid original email reference.');
 try{
  const database=await getDb();
  if(resendOf){
   const prior=await database.from('customer_service_emails').select('status,recipient').eq('id',resendOf).eq('kind','manual').maybeSingle();
   if(prior.error)throw Error('history');
   if(!prior.data||['processing','uncertain'].includes(prior.data.status))return failure(res,409,'Original email needs reconciliation before resending.');
   if(prior.data.recipient.toLowerCase()!==d.email)return failure(res,400,'Resend recipient must match the original message.');
  }
  const suppressed=await database.from('customer_service_email_activity').select('id').ilike('recipient',d.email.replace(/[\\%_]/g,'\\$&')).in('status',['bounced','complained','suppressed']).limit(1);
  if(suppressed.error)throw Error('history');
  if(suppressed.data?.length)return failure(res,409,'Recipient has a recorded delivery suppression, bounce or complaint. Verify before contacting.');
  const prior=await database.from('customer_service_emails').select('id,recipient,subject,details,status').eq('idempotency_key',key).maybeSingle();
  if(prior.error)throw Error('history');
  if(prior.data&&(prior.data.recipient!==d.email||prior.data.subject!==d.subject||prior.data.details?.body!==d.body||(prior.data.details?.attachmentFingerprint||'none')!==normalizeEmailAttachments(req.body?.attachments).fingerprint))return failure(res,409,'Request ID is already used for a different message.');
 }catch{return failure(res,503,'Email history is unavailable. Nothing was sent.');}
 return deliver(req,res,{kind:'manual',key,recipient:d.email,template:manualTemplate(d),details:{body:d.body,resendOf},tag:'manual-customer-service'});
}
