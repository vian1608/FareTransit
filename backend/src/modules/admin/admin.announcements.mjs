import express from 'express';
import env from '../../config/env.mjs';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import {uuid,normalizeManualEmail} from './admin.manual-email-template.mjs';
import {normalizeAnnouncement,announcementTemplate} from './admin.announcement-template.mjs';
import {reconcileAnnouncementStatuses} from './admin.announcement-status.mjs';
import {deliverServiceEmail} from './admin.service-email-history.mjs';
import {normalizeEmailAttachments} from './admin.email-attachments.mjs';
const router=express.Router();
const fileBucket='customer-email-attachments';
const filesForCampaign=async c=>{
 const list=Array.isArray(c.attachments)?c.attachments:[];
 const files=[];
 for(const item of list){
  if(!item?.path||!item?.filename)throw Error('Campaign attachment record is invalid.');
  const result=await supabase.storage.from(fileBucket).download(item.path);
  if(result.error||!result.data)throw Error('Campaign attachment could not be loaded.');
  files.push({filename:item.filename,content:Buffer.from(await result.data.arrayBuffer()).toString('base64')});
 }
 const normalized=normalizeEmailAttachments(files);
 if(normalized.metadata.some((m,i)=>m.sha256!==list[i]?.sha256))throw Error('Campaign attachment failed integrity verification.');
 return files;
};
const storeCampaignFiles=async(id,raw)=>{
 const files=normalizeEmailAttachments(raw);
 const row=check(await supabase.from('announcement_campaigns').select('attachments,status').eq('id',id).single());
 if(row.status!=='draft')throw Error('Attachments cannot be changed after approval.');
 if(row.attachments?.length){
  if(row.attachments.length!==files.metadata.length||row.attachments.some((f,i)=>f.sha256!==files.metadata[i].sha256||f.filename!==files.metadata[i].filename))throw Error('The existing campaign has different attachments. Start a new draft.');
  return;
 }
 if(!files.attachments.length)return;
 const uploaded=[];
 try{
  for(let i=0;i<files.attachments.length;i++){
   const item=files.attachments[i],meta=files.metadata[i],extension=item.filename.split('.').pop().toLowerCase();
   const path='campaigns/'+id+'/'+meta.sha256+'.'+extension;
   const result=await supabase.storage.from(fileBucket).upload(path,Buffer.from(item.content,'base64'),{contentType:meta.type,upsert:false});
   if(result.error)throw Error('Could not store campaign attachment.');
   uploaded.push({...meta,path});
  }
  const updated=check(await supabase.from('announcement_campaigns').update({attachments:uploaded}).eq('id',id).eq('status','draft').select('id').maybeSingle());
  if(!updated)throw Error('Campaign changed before attachments were stored.');
 }catch(e){for(const item of uploaded)await supabase.storage.from(fileBucket).remove([item.path]);throw e;}
};
const fail=(res,status,message)=>res.status(status).json({success:false,error:{code:'ANNOUNCEMENT',message}});
const check=r=>{if(r.error)throw Error('Announcement data unavailable. No additional email was submitted.');return r.data;};
const wrap=fn=>async(req,res)=>{try{return await fn(req,res);}catch(e){return fail(res,400,e.message||'Announcement request failed.');}};
const actor=req=>String(req.user?.email||req.user?.id||'owner').slice(0,254);
const idOf=req=>{if(!uuid.test(req.params.id||''))throw Error('Invalid campaign reference.');return req.params.id;};
const campaign=async id=>{const c=check(await supabase.from('announcement_campaigns').select('*').eq('id',id).maybeSingle());if(!c)throw Error('Campaign not found.');return c;};
router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(req.user?.role!=='admin'||req.user?.demoMode===true)return fail(res,403,'Owner access required.');next();});
router.get('/',wrap(async(req,res)=>res.json({success:true,data:check(await supabase.from('announcement_campaigns').select('id,title,kind,audience,subject,status,created_at,activated_at').order('created_at',{ascending:false}).limit(100))})));
router.post('/preview',wrap(async(req,res)=>{const c=normalizeAnnouncement(req.body);return res.json({success:true,data:announcementTemplate(c).template});}));
router.post('/prepare',wrap(async(req,res)=>{const c=normalizeAnnouncement(req.body);normalizeEmailAttachments(req.body?.attachments);const r=await supabase.rpc('ft_prepare_announcement',{p_id:c.id,p_title:c.title,p_kind:c.kind,p_audience:c.audience,p_subject:c.subject,p_body:c.body,p_address:c.postalAddress,p_actor:actor(req)});if(r.error)return fail(res,409,'Could not prepare campaign. Check audience eligibility, marketing consent, and campaign request ID.');await storeCampaignFiles(c.id,req.body?.attachments);return res.json({success:true,data:{id:c.id,count:r.data}});}));
router.post('/consent',wrap(async(req,res)=>{const email=normalizeManualEmail({email:req.body?.email,subject:'Consent',body:'Consent'}).email;const evidence=String(req.body?.evidence||'').trim();if(req.body?.confirm!==true||evidence.length<10||evidence.length>1000)throw Error('Record verifiable marketing opt-in evidence and confirm permission.');const existing=check(await supabase.from('announcement_preferences').select('email,opted_out_at,marketing_consent_at').eq('email',email).maybeSingle());if(existing?.opted_out_at)return fail(res,409,'Recipient opted out. Do not override their preference.');if(existing?.marketing_consent_at)return res.json({success:true,message:'Consent already recorded.'});if(existing){check(await supabase.from('announcement_preferences').update({marketing_consent_at:new Date().toISOString(),consent_evidence:evidence,consent_actor:actor(req)}).eq('email',email).is('opted_out_at',null).is('marketing_consent_at',null).select('email').single());}else{check(await supabase.from('announcement_preferences').insert({email,marketing_consent_at:new Date().toISOString(),consent_evidence:evidence,consent_actor:actor(req)}));}return res.json({success:true,message:'Verified marketing consent recorded.'});}));
router.get('/:id',wrap(async(req,res)=>{
 const id=idOf(req),c=await campaign(id),rows=[];
 for(let start=0;start<=5000;start+=500){
  const page=check(await supabase.from('ft_announcement_recipient_status').select('id,email,status,history_id,provider_id,open_count,delivered_at,finished_at,last_error').eq('campaign_id',id).order('id').range(start,start+499));
  rows.push(...page);if(page.length<500)break;
 }
 const counts={};let submitted=0,opened=0,delivered=0;
 for(const row of rows){counts[row.status]=(counts[row.status]||0)+1;if(row.provider_id)submitted++;if(Number(row.open_count)>0)opened++;if(row.delivered_at)delivered++;}
 const search=String(req.query.search||'').trim().toLowerCase().slice(0,254),filter=String(req.query.status||'all');
 const match=row=>filter==='all'||(filter==='sent'?['accepted','sent'].includes(row.status)&&!Number(row.open_count):filter==='opened'?Number(row.open_count)>0&&['accepted','sent','delivered','engaged','opened'].includes(row.status):filter==='engaged'?row.status==='engaged'&&!Number(row.open_count):filter==='delivered'?row.status==='delivered'&&!Number(row.open_count):row.status===filter);
 const filtered=rows.map((row,i)=>({...row,serial:i+1})).filter(row=>(!search||row.email.toLowerCase().includes(search))&&match(row));
 const start=Math.min(Math.max(0,Math.floor(Number(req.query.offset)||0)),Math.max(0,Math.floor((filtered.length-1)/25)*25));
 const recipients=filtered.slice(start,start+25),historyIds=recipients.map(r=>r.history_id).filter(Boolean);
 const timestamps=historyIds.length?check(await supabase.from('customer_service_emails').select('id,accepted_at').in('id',historyIds)):[];
 const byId=new Map(timestamps.map(t=>[t.id,t.accepted_at]));
 for(const row of recipients)row.accepted_at=byId.get(row.history_id)||null;
 return res.json({success:true,data:{campaign:c,counts,total:rows.length,filteredTotal:filtered.length,offset:start,submitted,opened,delivered,recipients,preview:announcementTemplate(c).template,providerConfigured:!!env.resendApiKey}});
}));
router.post('/:id/reconcile',wrap(async(req,res)=>{const id=idOf(req);await campaign(id);return res.json({success:true,data:await reconcileAnnouncementStatuses(supabase,{campaignId:id})});}));
router.post('/:id/activate',wrap(async(req,res)=>{const id=idOf(req);if(req.body?.confirm!==true||!Number.isInteger(req.body?.count)||req.body.count<=0)throw Error('Confirm the reviewed recipient count and email content.');if(!env.resendApiKey)return fail(res,503,'Email provider is not configured.');if(process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production')return fail(res,403,'Campaign sending is production only.');if(!check(await supabase.rpc('ft_activate_announcement',{p_id:id,p_count:req.body.count})))return fail(res,409,'Campaign or reviewed recipient count changed.');return res.json({success:true});}));
router.post('/:id/control',wrap(async(req,res)=>{const id=idOf(req),action=req.body?.action;if(!['paused','queued','cancelled'].includes(action))throw Error('Invalid campaign action.');const allowed=action==='queued'?['paused']:action==='paused'?['queued']:['draft','queued','paused'];const row=check(await supabase.from('announcement_campaigns').update({status:action}).eq('id',id).in('status',allowed).select('id').maybeSingle());if(!row)return fail(res,409,'Campaign state has changed. Refresh history.');return res.json({success:true});}));
router.post('/:id/process',wrap(async(req,res)=>{const id=idOf(req);if(req.body?.confirm!==true)throw Error('Confirm processing of the approved campaign.');if(!env.resendApiKey||process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production')return fail(res,503,'Campaign delivery unavailable in this environment.');const job=check(await supabase.rpc('ft_claim_announcement_recipient',{p_id:id}));if(!job)return res.json({success:true,data:{processed:false}});const finish=async(status,last_error=null)=>check(await supabase.from('announcement_recipients').update({status,last_error,finished_at:new Date().toISOString()}).eq('id',job.id).eq('status','processing').select('id').maybeSingle());
 try{
 const suppressed=check(await supabase.from('ft_announcement_suppressed').select('email').eq('email',job.email).maybeSingle());
 const preference=check(await supabase.from('announcement_preferences').select('opted_out_at,marketing_consent_at').eq('email',job.email).single());
 const c=await campaign(id);if(c.status!=='queued'){check(await supabase.from('announcement_recipients').update({status:'pending',claimed_at:null}).eq('id',job.id).eq('status','processing'));return res.json({success:true,data:{processed:false}});}if(suppressed||preference.opted_out_at||(c.kind==='promotion'&&!preference.marketing_consent_at)){await finish('skipped','Recipient opted out or became suppressed');return res.json({success:true,data:{processed:true,status:'skipped'}});}
 const {template,headers}=announcementTemplate(c,job.token);
 const storedFiles=await filesForCampaign(c);
 const capture={set(){},status(){return this;},json(body){return body;}};
 await deliverServiceEmail({...req,body:{...req.body,attachments:storedFiles}},capture,{kind:'announcement',key:'ft-announcement-'+job.id,recipient:job.email,template,headers,details:{campaignId:id,recipientId:job.id},tag:'customer-announcement'});
 const history=check(await supabase.from('customer_service_emails').select('status,last_error').eq('idempotency_key','ft-announcement-'+job.id).maybeSingle());
 const status=history?.status==='accepted'?'accepted':history?.status==='failed'?'failed':'uncertain';await finish(status,history?.last_error||null);
 return res.json({success:true,data:{processed:true,status}});
 }catch{try{await finish('uncertain','Submission could not be confirmed. Review history.');}catch{}return fail(res,503,'Submission result is uncertain. Refresh campaign history before continuing.');}
}));
export function mountAnnouncementUnsubscribe(app){
 for(const prefix of ['/api','']){
  const path=prefix+'/announcement-unsubscribe/:token';
  app.get(path,(req,res)=>{res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});if(!uuid.test(req.params.token))return res.status(400).send('Invalid unsubscribe link.');return res.type('html').send('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FareTransit email preferences</title><main><h1>FareTransit email preferences</h1><p>Stop receiving future announcements. Essential reservation messages may still be sent.</p><form method="post"><button type="submit">Unsubscribe from announcements</button></form></main></html>');});
  app.post(path,async(req,res)=>{res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});if(!uuid.test(req.params.token))return res.status(400).send('Invalid unsubscribe link.');try{check(await supabase.from('announcement_preferences').update({opted_out_at:new Date().toISOString()}).eq('unsubscribe_token',req.params.token).is('opted_out_at',null));return res.type('text').send('Your announcement preference has been updated.');}catch{return res.status(503).send('Unable to update your preference. Please contact FareTransit support.');}});
 }
}
export default router;
