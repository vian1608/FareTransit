import React,{useEffect,useState} from 'react';
import api,{getApiErrorMessage} from '../../../shared/api/api';
import AirlineLogo from '../../../shared/components/AirlineLogo';
import {getAirlineName} from '../../../shared/utils/airlineCatalog';

// The reservation editor is separate from the legacy single-PNR fields.
export default function AirlineReservationEditor({booking,onSaved,autoOpen=false,onGrouped}){
 const [open,setOpen]=useState(autoOpen),[state,setState]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [fold,setFold]=useState({});
 const endpoint='/admin/bookings/'+encodeURIComponent(booking.id)+'/ticket-reservations';
 const load=React.useCallback(async()=>{setBusy(true);setError('');setNotice('');try{const r=await api.get(endpoint);setState(r.data.data);onGrouped?.(Boolean(r.data.data.saved));}catch(e){setError(getApiErrorMessage(e,'Could not load airline reservations.'));}finally{setBusy(false);}},[endpoint,onGrouped]);
 useEffect(()=>{setOpen(autoOpen);setState(null);setError('');setNotice('');load();},[endpoint,autoOpen,load]);
 const change=(i,fn)=>setState(s=>({...s,groups:s.groups.map((g,j)=>i===j?fn(g):g)}));
 const add=()=>setState(s=>({...s,groups:[...s.groups,{carrier:'',pnr:'',segments:[],tickets:s.passengers.map(p=>({passengerId:p.id,ticketNumber:'',issuingCarrier:''}))}]}));
 const toggle=(i,segment,checked)=>setState(s=>({...s,groups:s.groups.map((g,j)=>({...g,segments:j===i&&checked?[...g.segments.filter(x=>x.id!==segment.id),{id:segment.id,source:segment.source}]:g.segments.filter(x=>x.id!==segment.id)}))}));
 const save=async()=>{
  const keys=state.groups.filter(g=>g.pnr.trim()).map(g=>g.carrier.trim().toUpperCase()+':'+g.pnr.trim().toUpperCase());
  if(new Set(keys).size!==keys.length){setError('Combine duplicate carrier and PNR groups before saving.');return;}
  setBusy(true);setError('');setNotice('');try{const r=await api.put(endpoint,{revision:state.revision,bookingVersion:state.bookingVersion,groups:state.groups});setState(r.data.data);setNotice('Airline reservations saved. Fetch this booking in the E-Ticket Generator.');onGrouped?.(true);onSaved?.();}catch(e){setError(getApiErrorMessage(e,'Could not save airline reservations.'));}finally{setBusy(false);}};
 return <div className="abm-body">
  <div className="abm-toolbar">{!autoOpen&&!state?.saved&&<button type="button" className="abm-button abm-button--secondary" onClick={()=>{setOpen(v=>!v);if(!open&&!state)load();}}>{open?'Hide multiple reservations':'Manage multiple airline reservations'}</button>}</div>
  {(open||autoOpen||state?.saved)&&<div style={{display:'grid',gap:12}}>
   <p>Use separate reservations when supplier records have different PNRs or tickets. Select the actual flights for each reservation. Saving here does not issue airline tickets or change payment status.</p>
   {state?.legacy?.pnr&&<p role="status">An existing single-PNR record is present. Verify and enter the real supplier records; no legacy number is automatically copied.</p>}
   {state?.groups.map((g,i)=><div key={i} className="ft-pnr">
    <header><AirlineLogo carrierCode={g.carrier} airlineName={getAirlineName(g.carrier)} size={32}/><strong>Reservation {i+1} — {g.carrier?getAirlineName(g.carrier):'Select airline'} · {g.pnr}</strong><button type="button" className="abm-button abm-button--secondary" aria-expanded={!fold[i]} onClick={()=>setFold({...fold,[i]:!fold[i]})}>{fold[i]?"Edit":"Collapse"}</button><button type="button" className="abm-button abm-button--secondary" disabled={busy||state.groups.length===1} onClick={()=>{setFold({});setState(s=>({...s,groups:s.groups.filter((_,j)=>i!==j)}));}}>Remove</button></header><div className="ft-inner" hidden={!!fold[i]}>
    <div className="ft-pair">
     <label><span>Reservation airline code</span><input maxLength={3} value={g.carrier} onChange={e=>{const value=e.target.value.toUpperCase();change(i,x=>({...x,carrier:value,tickets:x.tickets.map(t=>({...t,issuingCarrier:t.issuingCarrier===x.carrier?value:t.issuingCarrier}))}));}}/></label>
     <label><span>Airline PNR (6 characters)</span><input maxLength={6} value={g.pnr} onChange={e=>{const value=e.target.value.toUpperCase();change(i,x=>({...x,pnr:value}));}}/></label>
    </div>
    <fieldset style={{marginTop:10}}><legend>Applicable flights</legend>{state.segments.map(s=><label key={s.id} className={g.segments.some(x=>x.id===s.id)?'ft-seg ft-on':'ft-seg'}><input type="checkbox" checked={g.segments.some(x=>x.id===s.id)} onChange={e=>toggle(i,s,e.target.checked)}/><strong>{s.carrier} {s.flight}</strong><b>{s.from} → {s.to}</b><time>{s.date}</time><small>{s.direction==='inbound'?'Inbound':'Outbound'}</small></label>)}</fieldset>
    <div style={{display:'grid',gap:8,marginTop:12}}>{state.passengers.map(p=>{const t=g.tickets.find(x=>x.passengerId===p.id)||{passengerId:p.id,ticketNumber:'',issuingCarrier:g.carrier};const set=(key,value)=>change(i,x=>({...x,tickets:[...x.tickets.filter(y=>y.passengerId!==p.id),{...t,[key]:value}]}));return <div className="ft-passenger" key={p.id}><strong>{p.name}</strong><label><span>Issued e-ticket number</span><input inputMode="numeric" maxLength={13} value={t.ticketNumber} onChange={e=>set('ticketNumber',e.target.value.replace(/\D/g,''))}/></label><label><span>Issuing carrier</span><input maxLength={3} value={t.issuingCarrier} onChange={e=>set('issuingCarrier',e.target.value.toUpperCase())}/></label></div>;})}</div>
   </div></div>)}
   {state&&<div className="abm-toolbar"><button type="button" disabled={busy} className="abm-button abm-button--secondary" onClick={add}>+ Add reservation</button><button type="button" disabled={busy} className="abm-button" onClick={save}>{busy?'Saving…':'Save airline reservations'}</button></div>}
   {busy&&!state&&<p>Loading reservations…</p>}{error&&<p role="alert" className="abm-inline-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </div>}
 </div>;
}
