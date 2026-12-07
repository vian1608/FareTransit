import express from 'express';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import {timingSafeEqual} from 'node:crypto';
import {listJourneys,journeyDetail,settings,updateSettings,setPreference,preview,manualSend,syncJourneys,metrics,runWorker,sendConfigured,validId} from './reminder.service.mjs';
const router=express.Router();
const wrap=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){res.status(400).json({success:false,error:{message:String(e.message||'Travel reminder request failed').slice(0,250)}});}};
const send=(res,data)=>res.json({success:true,data});
router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(req.user?.role!=='admin')return res.status(403).json({success:false,error:{message:'Owner access required'}});next();});
router.get('/journeys',wrap(async(req,res)=>{
 const offset=Math.max(0,Math.min(100000,Math.floor(Number(req.query.offset)||0))),limit=[10,25,50,100].includes(Number(req.query.limit))?Number(req.query.limit):25;
 send(res,await listJourneys({source:req.query.source,status:req.query.status,search:req.query.search,offset,limit}));
}));
router.get('/metrics',wrap(async(_req,res)=>send(res,await metrics())));
router.post('/sync',wrap(async(_req,res)=>send(res,await syncJourneys())));
router.get('/settings',wrap(async(_req,res)=>send(res,{...(await settings()),sendConfigured:sendConfigured()})));
router.patch('/settings',wrap(async(req,res)=>send(res,await updateSettings(req.body||{}))));
router.get('/journeys/:id',wrap(async(req,res)=>{const j=await journeyDetail(req.params.id);if(!j)return res.status(404).json({success:false,error:{message:'Journey not found'}});send(res,j);}));
router.get('/sources/:type/:id',wrap(async(req,res)=>{
 if(!['booking','direct'].includes(req.params.type)||!validId(req.params.id))return res.status(400).json({success:false,error:{message:'Invalid source'}});
 const r=await supabase.from('travel_journey_sources').select('journey_id').eq('source_type',req.params.type).eq('source_id',req.params.id).maybeSingle();
 if(r.error)throw Error('Unable to read journey source');
 send(res,r.data?await journeyDetail(r.data.journey_id):null);
}));
router.patch('/journeys/:id/preferences',wrap(async(req,res)=>send(res,await setPreference(req.params.id,req.body?.action,req.user.email||'owner',req.body?.reason))));
router.post('/journeys/:id/preview',wrap(async(req,res)=>send(res,await preview(req.params.id,req.body?.stage))));
router.post('/journeys/:id/send',wrap(async(req,res)=>send(res,await manualSend(req.params.id,req.body||{},req.user.email||'owner'))));
router.get('/attempts/:id/preview',wrap(async(req,res)=>{
 if(!validId(req.params.id))throw Error('Invalid attempt');
 const r=await supabase.from('travel_reminder_attempts').select('subject,html,plain_text,recipient_email').eq('id',req.params.id).maybeSingle();
 if(r.error||!r.data)throw Error('Archived email unavailable');send(res,r.data);
}));
export function mountTravelReminderCron(app){
 // Supabase Cron calls the protected endpoint; credentials never appear in URLs.
 app.post('/api/internal/travel-reminders/run',async(req,res)=>{
  const secret=process.env.TRAVEL_REMINDER_CRON_SECRET,provided=String(req.headers.authorization||'');
  if(!secret)return res.status(503).json({success:false});
  const actual=Buffer.from(provided),expected=Buffer.from('Bearer '+secret);
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return res.status(401).json({success:false});
  res.set('Cache-Control','no-store');
  try{return res.json({success:true,data:await runWorker({max:3})});}catch{return res.status(503).json({success:false,error:{message:'Reminder worker needs attention'}});}
 });
}
export default router;
