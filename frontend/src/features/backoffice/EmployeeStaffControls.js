import React,{useEffect,useState} from 'react';
import {boGet,boPost} from './backofficeApi';
const path='/employee-workspace';
export default function EmployeeStaffControls(){
 const [data,setData]=useState(null),[roleId,setRoleId]=useState(''),[grants,setGrants]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const reload=async()=>{try{setData(await boGet(path+'/staff'));}catch(e){setError(e.message);}};
 useEffect(()=>{reload();},[]);
 const selectRole=id=>{setRoleId(id);setGrants(data?.roles.find(r=>r.id===id)?.grants||[]);setMessage('');};
 const update=async(id,action,value)=>{if(busy)return;setBusy(true);setError('');try{await boPost(path+'/manage-staff',{id,action,value});setMessage('Saved. The current policy is enforced on subsequent requests.');await reload();}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <section className="ew-card"><h2>Employee permissions & account status</h2><p>Pilot roles are separate from existing company roles. Create named staff accounts from the owner staff directory after staging approval.</p>{error&&<p role="alert" className="ew-error">{error}</p>}{message&&<p role="status">{message}</p>}
 {data&&<><form className="ew-form" onSubmit={e=>{e.preventDefault();update(roleId,'GRANTS',grants);}}><label>Role template<select required value={roleId} onChange={e=>selectRole(e.target.value)}><option value="">Select role</option>{data.roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>{roleId&&data.permissionKeys.map(key=>{const grant=grants.find(g=>g.key===key);return <div key={key}><label><input style={{width:'auto'}} type="checkbox" checked={!!grant} disabled={key==='employee.workspace'} onChange={e=>setGrants(old=>e.target.checked?[...old,{key,scope:'OWN'}]:old.filter(g=>g.key!==key))}/>{key}</label>{grant&&key.endsWith('.view')&&<select aria-label={key+' scope'} value={grant.scope} onChange={e=>setGrants(old=>old.map(g=>g.key===key?{...g,scope:e.target.value}:g))}><option>OWN</option><option>TEAM</option></select>}</div>;})}{roleId&&<button disabled={busy}>Save role permissions</button>}</form>
 <h3>Pilot accounts ({data.employees.length})</h3>{data.employees.map(e=><div key={e.id} className="ew-actions"><span>{e.name} · {e.status}</span><button disabled={busy} onClick={()=>{if(window.confirm('Change this employee account status?'))update(e.id,'STATUS',{status:e.status==='active'?'suspended':'active'});}}>{e.status==='active'?'Suspend':'Reactivate'}</button></div>)}{!data.employees.length&&<p>No pilot accounts have been created.</p>}</>}
 </section>;
}
