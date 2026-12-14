import env from '../../config/env.mjs';
const kinds=new Set(['sent','delivered','delivery_delayed','bounced','failed','complained','suppressed','opened','clicked']);
export async function observeAnnouncementStatus(db,row,{fetcher=fetch,apiKey=env.resendApiKey,timeout=3500}={}){
 const observedAt=new Date().toISOString();
 let outcome='unavailable';
 try{
  if(!apiKey||!row.provider_id)throw Error('Provider unavailable');
  const response=await fetcher('https://api.resend.com/emails/'+encodeURIComponent(row.provider_id),{method:'GET',headers:{Authorization:'Bearer '+apiKey},signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error('Provider unavailable');
  const data=await response.json(),kind=String(data.last_event||'').replace(/^email\./,'');
  if(!kinds.has(kind))throw Error('Unknown provider status');
  const saved=await db.from('customer_service_email_events').upsert({event_id:'status:'+row.email_id+':'+kind,email_id:row.email_id,kind,occurred_at:observedAt,source:'provider_status'},{onConflict:'event_id',ignoreDuplicates:true});
  if(saved.error)throw Error('History unavailable');
  outcome='observed';
 }catch{/* Keep original delivery status; an unavailable provider is not a failed delivery. */}
 const check=await db.from('announcement_status_checks').update({outcome}).eq('email_id',row.email_id);
 if(check.error)throw Error('Status check history unavailable');
 return outcome;
}
export async function reconcileAnnouncementStatuses(db,{campaignId=null,limit=4,timeout=3500,fetcher=fetch,apiKey=env.resendApiKey}={}){
 if(!apiKey)return {checked:0,unavailable:0,configured:false};
 const claimed=await db.rpc('ft_claim_announcement_status_checks',{p_campaign:campaignId,p_limit:limit});
 if(claimed.error)throw Error('Could not claim status checks');
 let checked=0,unavailable=0;
 for(const row of claimed.data||[]){
  if(checked)await new Promise(r=>setTimeout(r,1100));
  const outcome=await observeAnnouncementStatus(db,row,{fetcher,apiKey,timeout});
  checked++;if(outcome==='unavailable')unavailable++;
 }
 return {checked,unavailable,configured:true};
}
