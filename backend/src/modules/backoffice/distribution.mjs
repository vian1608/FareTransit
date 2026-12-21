import {inventory} from './reconcile.mjs';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import service from './backoffice.service.mjs';
import { requirePermission } from './backoffice.middleware.mjs';
import { lifecycle } from '../travel-reminders/reminder.scheduler.mjs';

export function travel(row) {
 if (['CANCELLED','CANCELED'].includes(row.status)) return 'CANCELLED';
 const state=lifecycle(row).status;
 return state==='active'?'UPCOMING':state.toUpperCase();
}
export async function financialStatuses(rows) {
 const flights=rows.filter(r=>r.serviceType==='FLIGHT');
 for(let i=0;i<flights.length;i+=100){
  const batch=flights.slice(i,i+100);
  const {data,error}=await supabase.from('ft_balances').select('id,financial_status,ticket_status,status,review').in('id',batch.map(r=>r.id));
  if(error)throw error;
  const index=new Map(data.map(b=>[b.id,b]));
  for(const row of batch){
   const b=index.get(row.id);
   if(!b)continue;
   row.payment_status=row.paymentStatus=b.financial_status;
   row.ticket_status=b.ticket_status||(['TICKETED','VOIDED','EXCHANGED','PARTIALLY_TICKETED','CANCELLED'].includes(b.status)?b.status:'PENDING');
   row.finance_review=b.review;
  }
 }
}
const owner=(req,res,next)=>{
 const s=req.staff;
 if(s.demoMode||!(s.legacyOwner||service.hasPermission(s,'*')&&service.scopeFor(s,'payments.view')==='ALL')||!(s.id||s.email))return res.status(403).json({success:false,error:{message:'Owner access required'}});
 next();
};
export function mountDistribution(router){
 router.get('/distribution',requirePermission('payments.view'),owner,async(req,res,next)=>{
  try {
   const bid=req.query.booking||null;
   const {data,error}=await supabase.rpc('ft_distribution',{bid});
   if(error)throw error;
   if(bid){
    const src=await supabase.from('ft_travel_booking_sources').select('segments,status,itinerary_type').eq('id',bid).maybeSingle();
    if(src.error)throw src.error;
    if(src.data)data.travel=travel(src.data);
   }
   res.set('Cache-Control','no-store').json({success:true,data:inventory(data,req.query.review==='1')});
  }catch(e){next(e);}
 });
 router.post('/distribution',requirePermission('payments.view'),owner,async(req,res,next)=>{
  try{
   const {data,error}=await supabase.rpc('ft_record',{p:req.body,who:String(req.staff.id||req.staff.email)});
   if(error)return res.status(409).json({success:false,error:{message:error.code==='P0001'?error.message:'Check transaction details or reload this booking.'}});
   res.json({success:true,data});
  }catch(e){next(e);}
 });
}
