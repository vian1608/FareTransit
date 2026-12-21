import {createHash} from 'node:crypto';
import express from 'express';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import backofficeStaffService from './backoffice.service.mjs';
import {requirePermission} from './backoffice.middleware.mjs';
import {runCheckinAlerts} from './checkin-alerts.worker.mjs';

const router=express.Router();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(res,status,message)=>res.status(status).json({success:false,error:{code:'CRM_CHECKIN_ALERT',message}});
const check=(result)=>{if(result.error)throw new Error('Notification storage unavailable');return result.data;};
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
const canView=requirePermission('bookings.flights.view');
const userContext=req=>{
 const staff=req.staff;
 if(!staff.id&&!String(staff.email||'').trim())throw Error('Missing notification identity');
 const scope=backofficeStaffService.scopeFor(staff,'bookings.flights.view');
 if(!['ALL','TEAM','OWN'].includes(scope))throw Error('Booking access scope unavailable');
 return {
  p_user_key:staff.id?'staff:'+staff.id:'owner:'+String(staff.email||'').trim().toLowerCase(),
  p_scope:scope,
  p_staff_id:staff.id||null,
  p_team_id:staff.team?.id||null
 };
};
// Bind an already fetched snapshot to the same authenticated account, even
// after a different login in another tab. SQL independently enforces scope.
const account=scope=>createHash('sha256').update(scope.p_user_key).digest('hex');
router.use(canView);
router.get('/',wrap(async(req,res)=>{
 const scope=userContext(req);
 const limit=Math.max(1,Math.min(50,Number.parseInt(req.query.limit,10)||25));
 const offset=Math.max(0,Math.min(10000,Number.parseInt(req.query.offset,10)||0));
 const data=check(await supabase.rpc('ft_crm_checkin_feed',{...scope,p_limit:limit,p_offset:offset}));
 res.set('Cache-Control','no-store').json({success:true,data:{...data,account:account(scope),readOnly:Boolean(req.staff.demoMode)}});
}));
router.post('/acknowledge',wrap(async(req,res)=>{
 if(req.staff.demoMode)return fail(res,403,'Demo accounts cannot update notifications.');
 const scope=userContext(req);
 if(req.body?.account!==account(scope))return fail(res,409,'Your session changed. Refresh the page.');
 const snapshot=req.body?.snapshot;
 if(!Array.isArray(snapshot)||snapshot.length>500||snapshot.some(x=>!uuid.test(x?.id)||
   !Number.isFinite(Date.parse(x.generation))||(x.state_version!=null&&!Number.isFinite(Date.parse(x.state_version)))))
  return fail(res,400,'Invalid notification snapshot');
 const updated=check(await supabase.rpc('ft_crm_checkin_ack',{...scope,p_snapshot:snapshot}));
 res.set('Cache-Control','no-store').json({success:true,data:{updated}});
}));
router.patch('/:id',wrap(async(req,res)=>{
 if(req.staff.demoMode)return fail(res,403,'Demo accounts cannot update notifications.');
 if(!uuid.test(req.params.id))return fail(res,400,'Invalid notification identifier');
 const action=String(req.body?.action||'');
 if(!['read','unread','dismiss'].includes(action))return fail(res,400,'Invalid notification action');
 const changed=check(await supabase.rpc('ft_crm_checkin_set_state',{
  p_id:req.params.id,p_action:action,...userContext(req)
 }));
 if(!changed)return fail(res,404,'Notification unavailable');
 res.set('Cache-Control','no-store').json({success:true,data:{updated:true}});
}));
router.post('/bulk',wrap(async(req,res)=>{
 if(req.staff.demoMode)return fail(res,403,'Demo accounts cannot update notifications.');
 const action=String(req.body?.action||'');
 if(!['read','dismiss'].includes(action))return fail(res,400,'Invalid bulk notification action');
 const changed=check(await supabase.rpc('ft_crm_checkin_bulk_state',{
  p_action:action,...userContext(req)
 }));
 res.set('Cache-Control','no-store').json({success:true,data:{updated:changed||0}});
}));

export function mountCheckinCron(app){
 app.post(['/api/internal/checkin-alerts/run','/internal/checkin-alerts/run'],async(req,res)=>{
  res.set('Cache-Control','no-store');
  const token=req.body?.tick;
  if(typeof token!=='string'|| !/^[0-9a-f]{64}$/.test(token))return res.status(401).json({success:false});
  try {
   const claim=check(await supabase.rpc('ft_claim_crm_checkin_tick',{p_token:token}));
   if(!claim)return res.status(401).json({success:false});
   const finish=async(status,summary)=>{
    const result=await supabase.from('crm_checkin_worker_runs')
     .update({status,summary,completed_at:new Date().toISOString()})
     .eq('id',claim);
    if(result.error)console.error('[crm-checkin] Worker completion could not be stored',claim);
   };
   try{
    const summary=await runCheckinAlerts();
    await finish(summary.failed?'failed':'completed',summary);
    return res.json({success:true,data:summary});
   }catch(e){
    await finish('failed',{error:'Check-in worker encountered an unexpected failure'});
    console.error('[crm-checkin] Worker failed',e.message);
    return res.status(503).json({success:false});
   }
  }catch(e){
   console.error('[crm-checkin] Cron authorization/storage failed',e.message);
   return res.status(503).json({success:false});
  }
 });
}
export default router;
