import React,{useState} from 'react';
import {boGet,boPost} from '../../backoffice/backofficeApi';
import './FlightChanges.css';

export default function FlightChanges({id}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[method,setMethod]=useState('link');
 const path='/flight-changes/'+id;
 async function run(action){
  if(busy)return;
  setBusy(true);setMsg('');
  try{
   if(action){await action();setData(null)}
   setData(await boGet(path));
   if(action)setMsg('Saved. Review the updated history below.');
  }catch(e){setMsg(e.message);setData(null)}
  finally{setBusy(false)}
 }
 function create(e){
  e.preventDefault();const form=new FormData(e.currentTarget);
  const body={...Object.fromEntries(form),method,verified:form.has('verified'),reuse:form.has('reuse'),ids:form.getAll('passenger'),fees:form.getAll('fee'),legs:form.getAll('leg').map(key=>({id:key,proposed:form.get(key)}))};
  if(window.confirm('Email this request to the '+(method==='saved'?'saved billing contact':'booking contact')+'?'))run(()=>boPost(path,body));
 }
 function transition(row,state){
  const reference=window.prompt(state==='paid'?'External transaction reference for the full amount':state==='recorded'?'Reissued ticket number or airline reference':'Resolution or reason (no card details)');
  if(!reference)return;
  const pnr=state==='recorded'?window.prompt('Confirmed airline PNR'):undefined;
  if(state==='recorded'&&!pnr)return;
  if(!window.confirm('Confirm '+state+' after external verification. This records your action only. It cannot charge, refund, update alerts or issue tickets.'))return;
  run(()=>boPost(path+'/'+row.id,{state,reference,pnr,confirmed:true}));
 }
 return <details className="abx-panel ftchanges" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open&&!data&&!busy)run()}}>
 <summary><strong>Changes &amp; reissues</strong> · Flight servicing</summary>
 <div className="abx-panel-body">
 <p>External payment and ticketing. Verify airline status and update operational records and reminders separately.</p>
 <button disabled={busy} type="button" onClick={()=>run()}>Refresh changes</button>
 <span role="status">{busy?' Loading…':msg}</span>
 {data&&<>
 {data.history.map(r=><article key={r.id}>
 <strong>{r.state.toUpperCase()} · USD {(r.quote.total/100).toFixed(2)} · {r.quote.method}</strong>
 <p>{r.id} · {r.actor} · {new Date(r.created_at).toLocaleString()}</p>
 {r.state==='pending'&&<p>Approval expires {new Date(r.expires_at).toLocaleString()}. Void expired requests before replacing them.</p>}
 <p>{r.quote.passengers.map(p=>p.name).join(', ')}</p>
 {r.quote.changes.map(c=><p key={c.id}>{c.previous} → {c.proposed}</p>)}
 <details><summary>Evidence and history</summary><pre>{JSON.stringify(r,null,2)}</pre></details>
 {({pending:['void'],approved:r.quote.total?['paid','review']:['recorded','review'],paid:['recorded','review'],review:[r.settlement||!r.quote.total?'recorded':'paid','void']}[r.state]||[]).map(s=><button key={s} type="button" disabled={busy} onClick={()=>transition(r,s)}>{{paid:'Record external payment',recorded:'Record verified reissue',review:'Needs review',void:'Close after reconciliation'}[s]}</button>)}
 </article>)}
 {!data.history.some(r=>['pending','approved','paid','review'].includes(r.state))&&<form onSubmit={create}>
 <fieldset disabled={busy}><legend>New change request</legend>
 <p>Booking contact · {data.email}</p>
 {data.people.map(p=><label key={p.id}><input type="checkbox" name="passenger" value={p.id}/> {p.name}</label>)}
 <h4>Select affected flights</h4>
 {data.legs.map(s=><div key={s.id}><label><input type="checkbox" name="leg" disabled={s.locked} value={s.id}/> {s.label} {s.locked?' · Locked — past or unverified':''}</label>
 {!s.locked&&<input name={s.id} placeholder="Replacement airline, flight, airports, dates, local times and cabin"/>}</div>)}
 {(!data.people.length||!data.legs.length)&&<p>Passenger or segment records unavailable. Reconcile the booking first.</p>}
 <label>Reason<input required name="reason" placeholder="Customer request or airline schedule change"/></label>
 <label>Airline eligibility reference (internal)<input required name="eligibility"/></label>
 <label><input required type="checkbox" name="verified"/> I verified every selected passenger and coupon, connections, check-in status, linked flights, fare rules and any required PNR split. No flown segments selected.</label>
 <div className="fcfees">{['Fare difference','Airline penalty','Agency fee','Taxes'].map(name=><label key={name}>{name} (USD)<input required type="number" name="fee" min="0" step=".01" defaultValue="0"/></label>)}</div>
 <label>Collection<select value={method} onChange={e=>setMethod(e.target.value)}><option value="link">Hosted checkout</option><option value="saved">Saved card authorization</option><option value="waiver">No charge</option></select></label>
 {method==='link'&&<label>Unique amount-matched Collect Checkout URL<input required type="url" name="link"/></label>}
 {method==='saved'&&<label><input required type="checkbox" name="reuse"/> Verified saved-card reuse consent, passenger approval and billing recipient</label>}
 {method!=='waiver'&&<label>Merchant descriptors and amounts<input name="merchant" required/></label>}
 <label>Customer terms including refunds, fees, baggage, seats and alternatives<textarea required name="terms" maxLength="1200"/></label>
 <button type="submit">Email approval request · valid 30 min</button></fieldset></form>}
 </>}
 </div></details>;
}
