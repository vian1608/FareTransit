import express from 'express';
import supabase from '../../integrations/supabase/supabase.client.mjs';
import { employeeWorkspaceEnabled,employeeOnboardingEnabled,TYPES,UUID,isOwner,scopeFor,exactReference,safeNote,safeBookingSummary,normalizeFlightDraft } from './employee-workspace.policy.mjs';
const router=express.Router();
const fail=(res,status,code,message)=>res.status(status).json({success:false,error:{code,message}});
const ok=(res,data)=>res.json({success:true,data});
router.use((req,res,next)=>{
 if (!employeeWorkspaceEnabled()) return fail(res,503,'PILOT_DISABLED','Employee workspace is not enabled.');
 if (!req.staff || req.staff.demoMode || (!isOwner(req.staff)&&(!employeeOnboardingEnabled()||!scopeFor(req.staff,'employee.workspace')))) return fail(res,403,'FORBIDDEN','Employee workspace permission required.');
 next();
});
const columns='id,reference,service_type,status,origin,destination,travel_at,assigned_agent_id,team_id,customer_name,total_amount,currency,payment_status,authorization_status';
router.get('/bookings',async(req,res,next)=>{try{
 const page=Math.max(0,Math.min(10000,Number.parseInt(req.query.page,10)||0));
 const rows=await Promise.all(Object.entries(TYPES).map(async([type,permission])=>{
  const scope=scopeFor(req.staff,permission); if(!scope)return [];
  let q=supabase.from('canonical_reservations').select(columns).eq('service_type',type);
  if(scope==='OWN'){if(!req.staff.id)return [];q=q.eq('assigned_agent_id',req.staff.id);}
  else if(scope==='TEAM'){if(!req.staff.team?.id)return [];q=q.eq('team_id',req.staff.team.id);}
  const {data,error}=await q.order('created_at',{ascending:false}).order('id').range(page*50,page*50+49);
  if(error)throw error;return (data||[]).map(row=>safeBookingSummary(row));
 }));
 return ok(res,rows.flat());
}catch(e){next(e);}});
router.get('/agents',async(req,res,next)=>{try{
 if(!isOwner(req.staff))return fail(res,403,'FORBIDDEN','Only the owner can list employees in the pilot.');
 const {data,error}=await supabase.from('staff_users').select('id,name,team_id').eq('status','active').order('name');
 if(error)throw error;return ok(res,data||[]);
}catch(e){next(e);}});
const pilotRoles=['employee_pilot_agent','employee_pilot_support','employee_pilot_manager'];
const pilotKeys=['employee.workspace','bookings.flights.view','bookings.hotels.view','bookings.cars.view','bookings.flights.create','bookings.lookup_exact','bookings.notes.add'];
const ownerOnly=(req,res,next)=>isOwner(req.staff)?next():fail(res,403,'FORBIDDEN','Owner access required.');
router.get('/staff',ownerOnly,async(req,res,next)=>{try{
 const r=await supabase.from('staff_roles').select('id,key,name').in('key',pilotRoles).order('name');
 if(r.error)throw r.error;
 const ids=(r.data||[]).map(x=>x.id);
 const users=ids.length?await supabase.from('staff_users').select('id,name,email,role_id,status').in('role_id',ids).order('name'):{data:[]};
 if(users.error)throw users.error;
 const roles=await Promise.all((r.data||[]).map(async role=>{const {data,error}=await supabase.rpc('employee_effective_grants',{p_role:role.id});if(error)throw error;return {...role,grants:(data||[]).map(g=>({key:g.key,scope:g.data_scope}))};}));
 return ok(res,{roles,employees:users.data||[],permissionKeys:pilotKeys});
}catch(e){next(e);}});
router.post('/manage-staff',ownerOnly,async(req,res,next)=>{try{
 const {id,action,value}=req.body||{};
 if(!UUID.test(String(id||''))||!['GRANTS','STATUS'].includes(action))return fail(res,400,'INVALID_ACTION','Invalid account or permission change.');
 if(action==='GRANTS'&&(!Array.isArray(value)||value.length>7||value.some(g=>!g||!pilotKeys.includes(g.key)||!['OWN','TEAM'].includes(g.scope))))return fail(res,400,'INVALID_GRANTS','Invalid role permission.');
 if(action==='STATUS'&&!['active','inactive','suspended'].includes(value?.status))return fail(res,400,'INVALID_STATUS','Invalid account status.');
 const {data,error}=await supabase.rpc('employee_manage_pilot',{p_actor:req.staff.id||null,p_actor_name:req.staff.name||'Owner',p_action:action,p_id:id,p_value:value});
 if(error)throw error;if(data?.error)return fail(res,400,data.error,'Permission or account change rejected.');return ok(res,data);
}catch(e){next(e);}});
async function action(req,res,next,kind){try{
 const b=req.body||{},type=String(b.serviceType||'').toUpperCase(),reference=exactReference(b.reference);
 if(!Object.hasOwn(TYPES,type)||!reference)return fail(res,400,'INVALID_REFERENCE','Select a product and enter its exact booking reference.');
 const profile=req.staff,owner=isOwner(profile);
 const viewScope=scopeFor(profile,TYPES[type]);
 const lookup=kind!=='TRANSFER'&&b.lookup===true;
 if(lookup&&!scopeFor(profile,'bookings.lookup_exact'))return fail(res,403,'FORBIDDEN','Exact booking lookup permission required.');
 if(!viewScope)return fail(res,404,'NOT_FOUND','Booking not found.');
 if(kind==='TRANSFER'&&!owner)return fail(res,403,'FORBIDDEN','Only the owner may transfer bookings during the pilot.');
 if(kind==='NOTE'&&!scopeFor(profile,'bookings.notes.add'))return fail(res,403,'FORBIDDEN','Documentation permission required.');
 const reason=typeof b.reason==='string'?safeNote(b.reason):null;
 if((lookup||kind==='TRANSFER')&&(!reason||reason.length<3||reason.length>300))return fail(res,400,'REASON_REQUIRED','Enter a reason (3–300 characters), without payment credentials.');
 const note=kind==='NOTE'?safeNote(b.note):null;
 if(kind==='NOTE'&&!note)return fail(res,400,'INVALID_NOTE','Enter a note up to 2,000 characters without payment credentials.');
 const newAgent=b.assignedAgentId??null;
 if(kind==='TRANSFER'&&((newAgent!==null&&!UUID.test(newAgent))||!Number.isSafeInteger(b.assignmentVersion)||b.assignmentVersion<0))return fail(res,400,'INVALID_TRANSFER','Select an employee and reload the current assignment version.');
 const {data,error}=await supabase.rpc('employee_booking_action',{p_type:type,p_reference:reference,p_actor:profile.id||null,p_actor_name:profile.name||'Owner',p_owner:owner,p_scope:viewScope,p_action:kind,p_allow_lookup:lookup,p_reason:reason,p_note:note,p_new_agent:kind==='TRANSFER'?newAgent:null,p_expected_version:kind==='TRANSFER'?b.assignmentVersion:null});
 if(error)throw error;
 if(data?.error){const code=data.error;return fail(res,code==='NOT_FOUND'?404:code==='FORBIDDEN'?403:code==='RATE_LIMIT'?429:code==='STALE_OR_FORBIDDEN'?409:400,code,code==='STALE_OR_FORBIDDEN'?'Booking assignment changed; reload before transferring.':code==='RATE_LIMIT'?'Too many lookup attempts.':'The requested booking action is unavailable.');}
 return ok(res,data);
}catch(e){next(e);}}
router.post('/create-flight-draft',async(req,res,next)=>{try{
 if(!employeeOnboardingEnabled()||!req.staff.id||!scopeFor(req.staff,'bookings.flights.create'))return fail(res,403,'FORBIDDEN','Named employee with flight creation permission required.');
 const draft=normalizeFlightDraft(req.body);
 if(!draft)return fail(res,400,'INVALID_DRAFT','Enter valid primary adult passenger details and contact information.');
 const {data,error}=await supabase.rpc('employee_create_flight_draft',{p_actor:req.staff.id,p_request:draft.requestId,p_first:draft.firstName,p_middle:draft.middleName,p_last:draft.lastName,p_dob:draft.dateOfBirth,p_email:draft.email,p_phone:draft.phone});
 if(error)throw error;
 if(data?.error)return fail(res,data.error==='NOT_FOUND'?404:data.error==='FORBIDDEN'?403:400,data.error,'Draft creation unavailable.');
 return ok(res,data);
}catch(e){next(e);}});
router.post('/open',(req,res,next)=>action(req,res,next,'OPEN'));
router.post('/notes',(req,res,next)=>action(req,res,next,'NOTE'));
router.post('/transfer',(req,res,next)=>action(req,res,next,'TRANSFER'));
export default router;
