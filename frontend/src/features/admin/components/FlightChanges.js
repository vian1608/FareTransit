import React,{useEffect,useRef,useState} from 'react';
import {boGet,boPost,backofficeBlobFetch} from '../../backoffice/backofficeApi';
import './FlightChanges.css';

const status={processing:'Payment Processing',failed:'Payment Failed',pending:'Pending approval',approved:'Authorized',paid:'Payment Successful',recorded:'Changes completed',review:'Needs review',void:'Closed',declined:'Declined'};
const steps=['Flights','Itinerary','Collection','Review'];
function ResendEmail({r,email,path,refresh,busy}){
 const [open,setOpen]=useState(false),[alt,choose]=useState(false),[address,enter]=useState(''),[verified,confirm]=useState(false),[sending,wait]=useState(false),[message,report]=useState('');
 const saved=r.quote.method==='saved';
 const approval=r.quote.method!=='contact'&&r.state==='pending'&&Date.parse(r.expires_at)>Date.now()&&(!r.quote.deadline||r.quote.deadline>Date.now())&&!(saved&&alt);
 async function send(){
  if(sending||busy)return;
  wait(true);report('');
  try{
   const result=await boPost(path+'/'+r.id+'/resend',{state:r.state,alternate:alt,email:alt?address.trim():undefined,confirmed:verified,approval});
   report('Email submitted to '+result.to);setOpen(false);enter('');choose(false);confirm(false);
  }catch(e){report(e.message)}finally{wait(false);refresh()}
 }
 return <div className="fcMail">
 {!open?<button type="button" disabled={busy||sending} onClick={()=>{setOpen(true);report('')}}>Resend email</button>:
 <fieldset disabled={busy||sending}>
 <label>Send to<select value={alt?'other':'original'} onChange={e=>{choose(e.target.value==='other');confirm(false);report('')}}>
 <option value="original">{saved?'Saved billing contact':'Booking email · '+(email||'Unavailable')}</option>
 <option value="other">Different email address</option></select></label>
 {alt&&<><label>Recipient email<input type="email" autoComplete="off" value={address} onChange={e=>{enter(e.target.value);confirm(false)}}/></label>
 <label><input type="checkbox" checked={verified} onChange={e=>confirm(e.target.checked)}/> I verified this recipient can {approval?'approve the change and receive passenger details':'receive these passenger details'}.</label></>}
 <p>{approval?'Replaces the old approval link. Expires '+new Date(r.expires_at).toLocaleString()+'.':'Itinerary and status copy only. No approval or payment link.'}</p>
 <button type="button" className="fcText" onClick={()=>{setOpen(false);confirm(false);choose(false);enter('')}}>Cancel</button>
 <button type="button" disabled={alt&&(!verified||!address.trim())} onClick={send}>{sending?'Submitting…':approval?'Send approval link':'Send copy'}</button>
 </fieldset>}
 <span role="status">{message}</span>
 {!!r.mailLog?.length&&<details><summary>Resend history ({r.mailLog.length})</summary>{r.mailLog.map(m=><p key={m.id}>{new Date(m.created_at).toLocaleString()} · {m.recipient} · {m.kind} · {m.outcome} · {m.actor}</p>)}</details>}
 </div>;
}
function Record({r,busy,transition,email,path,refresh,labels,run}){
 const [kind,choose]=useState('communication');
 const [reference,enter]=useState('');
 const endpoint=path+'/'+r.id;
 async function download(){
  const blob=await backofficeBlobFetch(endpoint+'/evidence.pdf');
  if(!blob.type.includes('pdf'))throw Error('PDF unavailable');
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.download='flight-change-'+r.id+'.pdf';a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function record(){
  if(!reference.trim()||!window.confirm('Save this permanent reference? No payment, cancellation or airline action will be performed.'))return;
  run(async()=>{await boPost(endpoint+'/activity',{kind,reference});enter('')});
 }
 const q=r.quote;
 const actions={pending:['void'],approved:q.total?['paid','review']:['recorded','review'],paid:['recorded','review'],review:[r.settlement||!q.total?'recorded':'paid','void']};
 if(q.total&&r.consent?.action==='approve'&&!r.settlement&&['approved','review'].includes(r.state))actions[r.state].push('processing','failed');
 return <article><strong>{r.requestStatus||status[r.state]}{r.paymentStatus&&r.paymentStatus!==r.requestStatus?' · '+r.paymentStatus:''} · USD {(q.total/100).toFixed(2)}</strong>
 {q.order&&q.total>0&&q.method!=='contact'&&<p>Provider order ID · {q.order}</p>}
 {r.delivery&&<p role="status" className="fcDeliveryStatus">
   {r.delivery.state==='sent'?'Email Sent · '+new Date(r.delivery.sent_at).toLocaleString()
     :r.delivery.state==='sending'?'Sending authorization email...'
     :r.delivery.state==='uncertain'?'Email delivery uncertain. Review dispatch history before retrying.'
     :'Email provider did not confirm delivery. The saved draft can be retried.'}
   {r.delivery.provider_id?' · Provider reference: '+r.delivery.provider_id:''}
 </p>}
 <details><summary>Authorization record · {r.id}</summary>
 {r.consent?.termsVersion&&<><p>{r.consent.recipient} · {r.consent.termsVersion} · {r.consent.currency} {(r.consent.amountCents/100).toFixed(2)} · {r.consent.timezone}</p>
 <p style={{overflowWrap:'anywhere'}}>Method reference · {r.consent.methodRef||q.method} · Snapshot SHA-256 · {r.consent.snapshotHash}</p>
 {r.consent.conditions.map((v,i)=><p key={i}>{v}</p>)}</>}
 <button type="button" disabled={busy} onClick={()=>run(download)}>Download evidence PDF</button>
 <p>Booking {q.code} · Created by {r.actor} · {new Date(r.created_at).toLocaleString()}</p>
 <p>{q.passengers.map(p=>p.name).join(', ')} · {q.methodLabel||q.method} {q.card}</p>
 {q.summary?q.summary.map((s,i)=><p key={i}>{s}</p>):<><p>{q.terms}</p>{q.changes.map(c=><p key={c.id}>{c.previous} → {c.proposed}</p>)}</>}
 {r.consent&&<><strong>{r.consent.action==='approve'?'Authorized by '+r.consent.signature:'Declined'} · {r.consent.at}</strong>{r.consent.statements?.map(s=><p key={s}>{s}</p>)}</>}
 {r.events.map((e,i)=><p key={i}>{status[e.state]} · {e.actor} · {e.at} · {e.reference} {e.response&&" · Gateway code "+e.response} {e.type} {e.eventId}</p>)}
 <h4>Supporting records</h4>
 {r.activity?.map(a=><p key={a.id} style={{overflowWrap:'anywhere'}}>{labels[a.kind]} · {a.reference} · {a.actor} · {a.created_at}</p>)}
 <label>Record type<select value={kind} onChange={e=>choose(e.target.value)}>
 {Object.entries(labels||{}).filter(([v])=>v!=='sent'&&(v!=='remittance'||r.settlement)&&(v!=='reissue_failed'||(r.consent?.action==='approve'&&!r.reissue))).map(([v,label])=><option key={v} value={v}>{label}</option>)}
 </select></label>
 <label>Receipt, case or message reference only · no card details<input value={reference} maxLength={180} onChange={e=>enter(e.target.value)}/></label>
 <button type="button" disabled={busy||!reference.trim()} onClick={record}>Save supporting reference</button>
 {r.reissue&&<p>Confirmed PNR · {r.reissue.pnr}</p>}
 </details>
 {(actions[r.state]||[]).map(s=><button key={s} type="button" disabled={busy||['sending','uncertain'].includes(r.delivery?.state)} onClick={()=>transition(r,s)}>{{processing:'Record processing',failed:'Record failed payment',paid:'Record verified payment',recorded:'Record verified reissue',review:'Needs review',void:'Close request'}[s]}</button>)}{(!r.delivery||r.delivery.state==='sent')
 ?<ResendEmail r={r} busy={busy} email={email} path={path} refresh={refresh}/>
 :<p>Initial email delivery must be reconciled before any separate resend.</p>}</article>;
}
export default function FlightChanges({id}){
 const [data,setData]=useState(),[draft,setDraft]=useState(null),[draftEvents,setDraftEvents]=useState([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const path='/flight-changes/'+id;
 async function run(action){
  if(busy)return;
  setBusy(true);setMsg('');
  try{if(action)await action();const [booking,saved,events]=await Promise.all([
    boGet(path),boGet(path+'/draft'),boGet(path+'/draft/history')
   ]);setData(booking);setDraft(saved);setDraftEvents(events||[])}
  catch(e){setMsg(e.message)}finally{setBusy(false)}
 }
 function transition(row,state){
  const reference=window.prompt(['processing','failed','paid'].includes(state)?'Verified provider transaction reference (no card details)':state==='recorded'?'Reissued ticket number or airline reference':'Resolution or reason (no card details)');
  if(!reference)return;
  const pnr=state==='recorded'?window.prompt('Confirmed airline PNR'):undefined;
  if(state==='recorded'&&!pnr)return;
  if(!window.confirm('Confirm '+state+' after external verification. This records your action only. It cannot charge, refund, update alerts or issue tickets.'))return;
  run(()=>boPost(path+'/'+row.id,{state,reference,pnr,confirmed:true}));
 }
 return <details className="abx-panel ftchanges" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open&&!data&&!busy)run()}}>
 <summary>Changes &amp; reissues</summary>
 <div className="fcBody">
 {data&&<>{draft&&<p className="fcDraftIndicator" role="status">Saved flight-change progress · {draft.state} · Updated {new Date(draft.updatedAt).toLocaleString()}</p>}
 {!!draftEvents.length&&<details><summary>Flight-change draft history ({draftEvents.length})</summary>
   {draftEvents.map(e=><p key={e.id}>{new Date(e.created_at).toLocaleString()} · {e.event.replaceAll('_',' ')} · Revision {e.revision} · {e.actor}</p>)}
 </details>}
 {data.history.map(r=><Record key={r.id} r={r} labels={data.evidenceLabels} run={run} busy={busy} transition={transition} path={path} email={data.email} refresh={()=>run()}/>)}
 {(!data.history.some(r=>['pending','approved','paid','review'].includes(r.state))||draft&&draft.state!=='sent')&&
  <Wizard key={draft?.id||data.history.length} data={data} path={path} savedDraft={draft} refresh={()=>run()}/>}</>}
 <div role="status">{busy?'Loading…':msg}</div>
 <button type="button" className="fcText" disabled={busy} onClick={()=>run()}>Refresh history</button>
 </div></details>;
}

function Wizard({data,path,refresh,savedDraft}){
 const [step,go]=useState(0),[busy,wait]=useState(false),[error,warn]=useState(''),[preview,show]=useState(null),[mail,review]=useState(null),[sent,done]=useState(false);
 const [saved,setSaved]=useState(savedDraft),[resumePrompt,setResumePrompt]=useState(!!savedDraft),[saveState,setSaveState]=useState(''),[manualNotice,setManualNotice]=useState('');
 const [sourceReviewed,setSourceReviewed]=useState(false);
 const savedRef=useRef(savedDraft),queueRef=useRef(Promise.resolve()),skipInitialAutoSave=useRef(true);
 const [x,set]=useState({groups:[],ids:data.people.map(p=>p.id),commands:{},method:'link',merchant:'FareTransit LLC',subject:'Please review your flight change • '+data.code,intro:'We’ve prepared your requested flight changes. Please compare your original and proposed flights, check the passenger details and review the charges before signing.',terms:'Contact FareTransit before departure for voluntary changes or cancellations. Applicable airline fare rules and mandatory refund rights apply.',note:'Check passenger names, dates, local times, airports and connections. Seat assignments and baggage may change. Verify travel documents and check-in requirements before departure.'});
 const update=patch=>{set({...x,...patch});review(null);warn('');setManualNotice('')};
 async function persist(overrides={},manual=false){
   const task=async()=>{
     setSaveState('saving');
     const s=savedRef.current;
     try{
       const result=await boPost(path+'/draft',{
         draftId:s?.id||null,revision:s?.revision||null,
         x:overrides.x||x,step:overrides.step??step,
         preview:overrides.preview===undefined?preview:overrides.preview,
         mail:overrides.mail===undefined?mail:overrides.mail,
         confirmSourceChanges:sourceReviewed===true
       });
       savedRef.current=result;setSaved(result);setSaveState('saved');
       if(manual)setManualNotice('Your flight-change progress has been saved successfully. You can safely leave this page and resume later.');
       return result;
     }catch(e){setSaveState('error');if(manual)warn(e.message);throw e;}
   };
   // Serializing autosaves prevents same-tab revisions from racing.
   queueRef.current=queueRef.current.catch(()=>{}).then(task);
   return queueRef.current;
 }
 useEffect(()=>{
   // Never race the final send's saved revision or mutate a reserved dispatch.
   if(resumePrompt||sent||busy||savedRef.current?.requestId)return;
   if(skipInitialAutoSave.current){skipInitialAutoSave.current=false;return;}
   setSaveState('saving');
   const timer=setTimeout(()=>{persist().catch(()=>{});},900);
   return ()=>clearTimeout(timer);
 },[x,step,preview,mail,resumePrompt,sent,busy]);
 function resume(){
   if(!saved)return;
   const snapshot=saved.snapshot||{};
   set(snapshot.x||x);show(snapshot.preview||null);review(snapshot.mail||null);go(saved.step||0);
   setSaveState('saved');setResumePrompt(false);setManualNotice('');
   boPost(path+'/draft/resume',{draftId:saved.id}).catch(e=>warn(e.message));
 }
 async function startNew(){
   if(!window.confirm('Archive the saved draft and start a new flight change? The previous draft will remain in audit history.'))return;
   wait(true);warn('');
   try{
     if(saved)await boPost(path+'/draft/reset',{draftId:saved.id,revision:saved.revision});
     savedRef.current=null;setSaved(null);setResumePrompt(false);setSaveState('');
     setManualNotice('');setSourceReviewed(false);
   }catch(e){warn(e.message);}finally{wait(false);}
 }
 if(resumePrompt)return <section className="fcResumePrompt">
   <h3>Unfinished Flight Change Found</h3>
   <p>This booking has a previously saved flight-change process. Would you like to continue where you left off?</p>
   {saved?.conflict&&<p role="alert">The booking changed: {(saved.changedFields||[]).join(', ')}. You must review the new booking information before sending.</p>}
   {error&&<p role="alert">{error}</p>}
   <button type="button" disabled={busy} onClick={resume}>Resume Saved Progress</button>
   <button type="button" disabled={busy} className="fcText" onClick={startNew}>Start New Flight Change</button>
 </section>;
 const groups=[...new Set(data.legs.map(l=>l.group))];
 const multi=groups.some(g=>g.startsWith('Journey'));
 const options=multi?groups:['Outbound','Inbound','Both'];
 const toggle=(arr,v)=>arr.includes(v)?arr.filter(a=>a!==v):[...arr,v];
 const input=(k,label,props={})=><label>{label}<input value={x[k]||''} onChange={e=>update({[k]:e.target.value})} {...props}/></label>;
 const area=(k,label)=><label>{label}<textarea rows={3} value={x[k]} onChange={e=>update({[k]:e.target.value})}/></label>;
 async function next(){
  wait(true);warn('');
  try{
   if(step===0){if(!x.groups.length||!x.ids.length)throw Error('Choose flights and at least one passenger.');go(1)}
   if(step===1){const plan=await boPost(path,{...x,mode:'parse'});show(plan);update({order:plan.order});go(2)}
   if(step===2){review(await boPost(path,{...x,mode:'preview'}));go(3)}
   if(step===3&&window.confirm('Send the reviewed email to '+mail.to+'?')){
    // A provider failure may already have created an immutable request; never overwrite it on retry.
    const latest=savedRef.current;
    const savedNow=latest?.requestId?latest:await persist({},false);
    const fresh=await boPost(path,{...x,mode:'preview'});
    if(fresh.fingerprint!==mail.fingerprint)throw Error('The email or booking has changed. Review the updated email before sending.');
    const response=await boPost(path+'/draft/send',{
      draftId:savedNow.id,revision:savedNow.revision,fingerprint:mail.fingerprint
    });
    if(response.status==='sent'){done(true);refresh();}
    else if(response.status==='sending')warn('Another submission is in progress. Check request history before retrying.');
    else warn('Delivery status: '+response.status+'. Check the request history.');
   }
  }catch(e){
    warn(e.message);
    if(step===3){
      const prior=savedRef.current;
      try{
        const delivery=prior?.id?await boGet(path+'/draft/dispatch?draftId='+encodeURIComponent(prior.id)):null;
        if(delivery?.state==='sent'){done(true);refresh();}
        else {
          const latest=await boGet(path+'/draft');
          if(latest){savedRef.current=latest;setSaved(latest);}
        }
      }catch{ /* Preserve the exact local copy when status lookup is unavailable. */ }
    }
   }finally{wait(false)}
 }
 if(sent)return <p role="status">Authorization request successfully sent. Check request history for its delivery reference.</p>;
 return <fieldset disabled={busy}>
 {saved?.conflict&&!sourceReviewed&&<div role="alert">
   <strong>Booking changed since this draft was saved:</strong> {(saved.changedFields||[]).join(', ')}.
   <button type="button" onClick={()=>{setSourceReviewed(true);go(2);review(null);warn('Review the updated itinerary, passengers and charges, then generate a new email preview.')}}>Review updated booking</button>
 </div>}
 <div className="fcSteps">{steps.map((s,i)=><span key={s} aria-current={i===step?'step':undefined}>{s}</span>)}</div>
 {step===0&&<>
 <h3>Which flights are changing?</h3>
 <div className="fcGrid">{options.map(o=>{
 const list=o==='Both'?['Outbound','Inbound']:[o];
 const locked=list.some(g=>!groups.includes(g)||data.legs.some(l=>l.group===g&&l.locked));
 return <button type="button" key={o} className="fcChoice" disabled={locked} aria-pressed={multi?x.groups.includes(o):x.groups.join()===list.join()} onClick={()=>update({groups:multi?toggle(x.groups,o):list})}>{multi?o:o==='Both'?'Change Both Flights':'Change '+o+' Flight'}</button>
 })}</div>
 {data.legs.map(s=><p key={s.id} className="fcLine">{s.label}{s.locked?' · Past or unverified — locked':''}</p>)}
 {!data.legs.length&&<p>No saved flights found. Check the booking itinerary.</p>}
 <details><summary>Passengers · {x.ids.length} of {data.people.length} selected</summary>
 {data.people.map(p=><label key={p.id}><input type="checkbox" checked={x.ids.includes(p.id)} onChange={()=>update({ids:toggle(x.ids,p.id)})}/> {p.name}</label>)}</details></>}
 {step===1&&<><h3>Paste your new GDS itinerary</h3><p>One flight per line, in local time. Use +1 for overnight arrival. Add CABIN and BAG when known.</p><code>SS DL 695 Y 25DEC2027 BOS ATL 0645 0953 CABIN=ECONOMY BAG=1PC</code>
 {x.groups.map(g=><label key={g}>{g}<textarea rows={4} value={x.commands[g]||''} onChange={e=>{update({commands:{...x.commands,[g]:e.target.value}});show(null)}}/></label>)}
 {preview&&preview.revised.map((l,i)=><p className="fcLine" key={i}>{l}</p>)}</>}
 {step===2&&<><h3>Proposed itinerary</h3>
 {preview.revised.map((l,i)=><p className="fcLine" key={i}>{l}</p>)}
 <div className="fcGrid">{input('amount','Amount to collect (USD)',{inputMode:'decimal',placeholder:'0.00'})}{input('pnr','New PNR (optional)')}</div>
 {Number(x.amount)>0&&<>
 <p>Use provider order ID <strong>{x.order}</strong> for payment matching. Use a single-use checkout for the exact total.</p>
 <div className="fcGrid">{['link','saved','contact'].map(m=><button type="button" key={m} className="fcChoice" aria-pressed={x.method===m} onClick={()=>update({method:m})}>{m==='link'?'Payment Link':m==='saved'?'Card on File':'Quote only'}</button>)}</div>
 {x.method==='link'?input('link','Amount-matched payment link',{placeholder:'https://collectcheckout.com/r/…'}):x.method==='contact'?<p>No approval link. Close this quote and issue a new request when payment is arranged.</p>:<label><input type="checkbox" checked={!!x.reuse} onChange={e=>update({reuse:e.target.checked})}/> I verified saved-card consent and the billing contact.</label>}
 <details><summary>Included fees and statement name · USD {((Number(x.penalty)||0)+(Number(x.agency)||0)).toFixed(2)} in fees</summary>
 <div className="fcGrid">{input('penalty','Airline penalty included')}{input('agency','Agency fee included')}</div>{input('merchant','Merchant statement descriptor')}</details></>}
 <details><summary>Edit email and fare conditions</summary>{input('subject','Subject')}{area('intro','Opening')}{area('terms','Refund, cancellation and fare conditions')}{area('note','Travel and baggage information')}</details>
 <label><input type="checkbox" checked={!!x.verified} onChange={e=>update({verified:e.target.checked})}/> I verified flight eligibility, passenger selection, connections, fees and fare conditions with the airline.</label></>}
 {step===3&&mail&&<><h3>{mail.subject}</h3><p>To · {mail.to} {mail.card}</p>
 {mail.html?<iframe sandbox="" title="Flight change email preview" srcDoc={mail.html} style={{border:0,width:'100%',height:'65vh'}}/>:<article>{(mail.text?mail.text.split('\n\n'):mail.summary).map((s,i)=><p key={i}>{s}</p>)}</article>}
 <p>Use Back to edit the email, charges or itinerary. {mail.canAuthorize?'Sending requests approval only.':'This email does not request authorization.'} Verify payment and airline reissue externally.</p></>}
 {error&&<p role="alert">{error}</p>}
 {manualNotice&&<p role="status">{manualNotice}</p>}
 <div className="fcSaveStatus" role="status">{saveState==='saving'?'Saving...':saveState==='saved'?'All changes saved.':saveState==='error'?'Unable to save – Retry.':''}</div>
 <footer className="fcDraftActions">
 <button type="button" className="fcText" onClick={()=>persist({},true).catch(()=>{})}>Save Progress</button>
 {step>0&&<button className="fcText" type="button" onClick={()=>{warn('');go(step-1)}}>Back</button>}
 <button type="button" onClick={next}>{busy?'Working…':['Continue','Preview itinerary','Review email','Confirm & send request'][step]}</button>
 </footer>
 </fieldset>;
}
