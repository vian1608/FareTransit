import React,{useEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import api,{getApiErrorMessage} from '../../shared/api/api';
import {useBackOfficeAuth} from '../backoffice/BackOfficeAuthContext';
import './TravelReminders.css';
import EmailDeliveryStatus from '../../shared/components/EmailDeliveryStatus';
import EmailAttachments from '../../shared/components/EmailAttachments';
const root='/admin/travel-reminders';
const request=async(method,path,body,params)=>{const r=await api({method,url:root+path,data:body,params});return r.data.data;};
const stages=['7d','5d','3d','24h'],stageLabels={'7d':'7 days','5d':'5 days','3d':'3 days','24h':'24 hrs'};
const fmt=v=>v?new Date(v).toLocaleString():'Not scheduled';
const label=v=>String(v||'Unavailable').replaceAll('_',' ');
const statusTone=s=>['accepted','delivered','active'].includes(s)?'is-success':['failed','uncertain','bounced','needs_review'].includes(s)?'is-danger':'is-pending';
function Status({value}){return <span className={'ops-status '+statusTone(value)}>{label(value)}</span>;}
export function ReminderStages({journey:j}){
 const identity=j.departure_at?new Date(j.departure_at).toISOString():j.departure_date||'unknown';
 return <div className="tr-stages">{stages.map(s=>{const item=(j.reminders||[]).find(r=>r.milestone===s&&r.departure_identity===identity);const state=item?.status||'not scheduled';return <div key={s} title={item?.skip_reason||fmt(item?.scheduled_at)}><small>{stageLabels[s]}</small><Status value={state}/></div>;})}</div>;
}
function countdown(j){if(j.status==='in_progress')return 'In progress';if(j.status==='completed')return 'Completed';return  j.days_left===null||j.days_left===undefined?'Date unavailable':j.days_left<0?'Travel date passed':j.days_left===0?'Travel today':j.days_left===1?'Tomorrow':j.days_left+' days left';}
function PreviewDialog({journey:j,archived,onClose,onSent,canSend,resendOf}){
 const [attachments,setAttachments]=useState([]),[stage,setStage]=useState('auto'),[reason,setReason]=useState(resendOf?'Requested by passenger':''),[confirmed,setConfirmed]=useState(false),[content,setContent]=useState(archived||null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [requestId]=useState(()=>window.crypto.randomUUID());
 const render=async()=>{setBusy(true);setError('');setConfirmed(false);try{setContent(await request('post','/journeys/'+j.id+'/preview',{stage}));}catch(e){setError(getApiErrorMessage(e));}finally{setBusy(false);}};
 useEffect(()=>{if(!archived)render();/* initial preview only */ // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const send=async()=>{if(!content||!confirmed||!canSend||busy)return;setBusy(true);setError('');try{const r=await request('post','/journeys/'+j.id+'/send',{stage:content.stage,requestId,confirm:true,recipient:j.customer_email,reason,resendOf:resendOf||undefined,attachments:attachments.map(({filename,content})=>({filename,content}))});onSent(r.status);}catch(e){setError(getApiErrorMessage(e));}finally{setBusy(false);}};
 return <div className="tr-overlay" onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><section className="tr-modal" role="dialog" aria-modal="true" aria-label="Travel reminder preview"><header><h2>{archived?'Archived reminder':'Travel reminder preview'}</h2><button className="bo-button secondary" disabled={busy} onClick={onClose}>Close</button></header>
 {error&&<p className="ops-error" role="alert">{error}</p>}
 {!archived&&<div className="tr-form"><label>Verified recipient<strong>{j.customer_email||'Unavailable'}</strong></label><label>Template<select value={stage} onChange={e=>{setStage(e.target.value);setContent(null);setConfirmed(false);}}><option value="auto">Based on remaining travel time</option>{stages.map(s=><option key={s} value={s}>{stageLabels[s]}</option>)}<option value="general">General travel assistance</option></select></label><label>Reason<input maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Requested by passenger"/></label><button className="bo-button secondary" onClick={render} disabled={busy}>Generate preview</button></div>}
 {!archived&&<EmailAttachments value={attachments} disabled={busy||!canSend} onChange={files=>{setAttachments(files);setConfirmed(false);}}/>}
 {content&&<><p><strong>Subject:</strong> {content.subject}</p><iframe title="Reminder email" sandbox="" srcDoc={content.html}/>{attachments.length>0&&<p><strong>Attachments:</strong> {attachments.map(x=>x.filename).join(', ')}</p>}</>}
 {!archived&&<div className="tr-send"><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={!canSend||!content}/> I verified the current reservation and that the passenger authorized this recipient.</label><button className="bo-button" disabled={busy||!confirmed||!canSend||!content} onClick={send}>Send reminder</button>{!canSend&&<small>Sending unavailable: a current ticketed CRM booking and enabled delivery are required.</small>}</div>}
 </section></div>;
}
function JourneyRow({j,open,onToggle,onChanged,canSend}){
 const [detail,setDetail]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
 useEffect(()=>{let active=true;if(open){setDetail(null);request('get','/journeys/'+j.id).then(v=>{if(active)setDetail(v);}).catch(e=>{if(active)setError(getApiErrorMessage(e));});}return()=>{active=false;};},[open,j.id,j.updated_at]);
 const d=detail||j;
 const preference=async(action)=>{if(busy)return;const reason=action==='restore'?'Restore remaining future milestones':window.prompt(action==='cancel'?'Reason for cancellation (optional)':'Reason (optional)','');if(reason===null)return;if(!window.confirm(action==='restore'?'Restore future automatic reminders?':action==='cancel'?'Mark journey cancelled? This does not cancel the supplier reservation.':'Stop future automatic reminders?'))return;setBusy(true);setError('');try{await request('patch','/journeys/'+j.id+'/preferences',{action,reason});onChanged();}catch(e){setError(getApiErrorMessage(e));}finally{setBusy(false);}};
 const reconcile=async(a)=>{if(busy)return;setBusy(true);setError('');try{await request('post','/attempts/'+a.id+'/reconcile',{});onChanged();}catch(e){setError(getApiErrorMessage(e));}finally{setBusy(false);}};
 const archive=async(a)=>{try{setPreview({archived:await request('get','/attempts/'+a.id+'/preview')});}catch(e){setError(getApiErrorMessage(e));}};
 return <article className="tr-journey">
 <button type="button" className="tr-journey-head" onClick={onToggle} aria-expanded={open}><span><strong>{j.customer_name||'Customer'}</strong><small>{j.reference} · {j.source_type==='booking'?'CRM booking':'Direct e-ticket'}</small>{j.customer_phone&&<small>{j.customer_phone}</small>}</span><span><strong>{j.route||'Route unavailable'}</strong><small>{j.departure_date||'Departure unavailable'}</small></span><span><strong className={j.days_left>=0&&j.days_left<=7?'tr-urgent':''}>{countdown(j)}</strong><small>{j.excluded?'Excluded':label(j.status)}</small></span><ReminderStages journey={j}/><span aria-hidden="true">{open?'⌃':'⌄'}</span></button>
 {open&&<div className="tr-expanded">
 {error&&<p className="ops-error" role="alert">{error}</p>}
 {d.issue&&<p className="tr-warning">{d.issue}</p>}
 <div className="tr-facts">{[['Customer email',d.customer_email],['Airline',d.airline],['PNR',d.pnr],['Departure time',d.departure_time],['Departure timezone',d.departure_timezone],['Return',d.return_date],['Final arrival (local display)',fmt(d.final_arrival_at)],['Passengers',d.passenger_count]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v||'Unavailable'}</strong></div>)}</div>
 <div className="tr-actions">
 {j.source_type==='booking'?<Link className="bo-button secondary" to={'/admin/bookings/flights/'+encodeURIComponent(j.reference)}>View booking</Link>:<Link className="bo-button secondary" to={'/admin/customer-service/e-ticket?ticket='+encodeURIComponent(j.source_id)}>Open e-ticket</Link>}
 <button className="bo-button secondary" onClick={()=>setPreview({})}>Preview / send reminder</button>
 <button className="bo-button secondary" disabled={busy||d.opted_out||d.cancelled_by_admin} onClick={()=>preference(j.excluded?'restore':'exclude')}>{j.excluded?'Restore reminders':'Exclude journey'}</button>
 {j.source_type==='direct'&&<button className="bo-button secondary" disabled={busy||d.cancelled_by_admin} onClick={()=>preference('cancel')}>Mark travel cancelled</button>}
 <button className="bo-button secondary" disabled={busy||d.opted_out} onClick={()=>preference('opt_out')}>Record customer opt-out</button>
 </div>
 <h3>Reminder schedule</h3>
 {!detail?<p className="bo-muted">Loading reminder details…</p>:<><div className="tr-timeline">{(detail.reminders||[]).map(r=><div key={r.id}><strong>{stageLabels[r.milestone]}</strong><span>{fmt(r.scheduled_at)}</span><Status value={r.status}/><small>{r.skip_reason||''}</small></div>)}</div>
 <h3>Email activity</h3>{detail.attempts?.length?<div className="tr-timeline">{detail.attempts.map(a=><div key={a.id}><strong>{a.subject}</strong><span>{fmt(a.created_at)} · {a.trigger_type} · {a.recipient_email}</span><EmailDeliveryStatus status={a.delivery_status||a.status} openCount={a.open_count}/><small>{a.open_count||0} detected opens {a.last_error?' · '+a.last_error:''}</small><button className="bo-button secondary" onClick={()=>archive(a)}>View email</button><button className="bo-button secondary" disabled={busy||!a.provider_message_id} onClick={()=>reconcile(a)}>Check delivery status</button><button className="bo-button secondary" disabled={['processing','uncertain'].includes(a.status)} onClick={()=>setPreview({resendOf:a.id})}>Send again</button></div>)}</div>:<p className="bo-muted">No reminder emails sent yet.</p>}</>}
 </div>}
 {preview&&<PreviewDialog journey={d} archived={preview.archived} resendOf={preview.resendOf} canSend={canSend&&j.active&&d.source_type==='booking'&&d.source_status==='TICKETED'&&d.status==='active'&&!d.excluded&&!d.opted_out&&!d.cancelled_by_admin} onClose={()=>setPreview(null)} onSent={status=>{setPreview(null);onChanged();setError('Reminder outcome: '+status);}}/>}
 </article>;
}
function SettingsPanel({config,onChanged}){
 const [draft,setDraft]=useState(config),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>setDraft(config),[config]);
 const save=async()=>{setBusy(true);setError('');try{await request('patch','/settings',draft);onChanged();}catch(e){setError(getApiErrorMessage(e));}finally{setBusy(false);}};
 return <details className="ops-card tr-settings"><summary>Automation settings</summary>{error&&<p className="ops-error">{error}</p>}<p className="bo-muted">{config.sendConfigured?'Provider and deployment switch configured.':'Initial rollout: customer delivery locked at deployment level.'}</p><div className="tr-form">
 {[[ 'enabled','Automatic reminders'],['dry_run','Dry-run (no delivery)'],['allow_booking','CRM bookings'],['allow_late','Last-minute catch-up']].map(([k,l])=><label key={k}><input type="checkbox" checked={!!draft[k]} disabled={!config.sendConfigured&&(k==='enabled'||k==='dry_run')} onChange={e=>setDraft(v=>({...v,[k]:e.target.checked}))}/>{l}</label>)}
 <label>Local send time<select value={String(draft.local_send_time||'09:00').slice(0,5)} onChange={e=>setDraft(v=>({...v,local_send_time:e.target.value}))}>{['08:00','09:00','10:00','12:00'].map(t=><option key={t}>{t}</option>)}</select></label>
 {stages.map(s=><label key={s}><input type="checkbox" checked={draft.stages?.includes(s)} onChange={e=>setDraft(v=>({...v,stages:e.target.checked?[...v.stages,s]:v.stages.filter(x=>x!==s)}))}/>{stageLabels[s]}</label>)}
 <button className="bo-button" onClick={save} disabled={busy}>Save settings</button></div><p className="bo-muted">24-hour reminder gap · 6-hour communication cooldown · 2-hour automatic departure cutoff. Outbound flights only.</p></details>;
}
export default function TravelRemindersPage(){
 const {hasPermission}=useBackOfficeAuth();
 const [params]=useSearchParams();
 const [status,setStatus]=useState('active'),[search,setSearch]=useState(params.get('q')||''),[offset,setOffset]=useState(0),[refresh,setRefresh]=useState(0),[result,setResult]=useState(null),[metrics,setMetrics]=useState(null),[config,setConfig]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[syncing,setSyncing]=useState(false),[open,setOpen]=useState(null),[notice,setNotice]=useState('');
 const changed=()=>setRefresh(v=>v+1);
 // Re-evaluate the time boundary without invoking the write-heavy reconciliation worker.
 useEffect(()=>{
  const reload=()=>{if(!document.hidden)setRefresh(v=>v+1);};
  const timer=setInterval(reload,60000);
  window.addEventListener('focus',reload);
  return ()=>{clearInterval(timer);window.removeEventListener('focus',reload);};
 },[]);
 const ticketId=params.get('ticket');
 useEffect(()=>{if(!ticketId||!hasPermission('*'))return;let active=true;request('get','/sources/direct/'+encodeURIComponent(ticketId)).then(j=>{if(active&&j){setStatus('all');setSearch(j.reference);setOpen(j.id);setOffset(0);}}).catch(e=>{if(active)setError(getApiErrorMessage(e));});return()=>{active=false;};},[ticketId,hasPermission]);
 useEffect(()=>{
  if(!hasPermission('*'))return;
  let active=true;
  setLoading(true);setError('');
  const t=setTimeout(()=>request('get','/journeys',null,{source:'booking',status,search,offset,limit:25})
   .then(r=>{
    if(!active)return;
    if(offset&&offset>=r.total){setOffset(0);return;}
    setResult(r);setMetrics(r.metrics);
    setConfig(old=>old&&old.updated_at===r.settings.updated_at?old:r.settings);
   }).catch(e=>{if(active){setResult(null);setMetrics(null);setError(getApiErrorMessage(e));}})
   .finally(()=>{if(active)setLoading(false);}),200);
  return()=>{active=false;clearTimeout(t);};
 },[status,search,offset,refresh,hasPermission]);
 const sync=async()=>{setSyncing(true);setError('');setNotice('');try{const r=await request('post','/sync',{});setNotice('Scanned '+r.scanned+' current CRM bookings · '+r.active+' active · '+r.review+' need review. No emails sent by refresh.');changed();}catch(e){setError(getApiErrorMessage(e));}finally{setSyncing(false);}};
 if(!hasPermission('*'))return <p role="alert">Owner access required.</p>;
 return <main className="tr-page"><div className="ops-page-title"><div><div className="ops-eyebrow">Customer Service</div><h1>Travel Reminders</h1><p>Only TICKETED CRM flight bookings may receive reminders. Upcoming departures appear first. In-progress trips and completed journeys are available in the filter.</p></div><div className="ops-title-actions"><button className="bo-button secondary" disabled={syncing} onClick={sync}>{syncing?'Refreshing sources…':'Refresh journeys'}</button><button className="bo-button secondary" disabled={loading} onClick={changed}>Refresh activity</button></div></div>
 {error&&<div className="ops-card ops-error" role="alert">{error}</div>}{notice&&<p role="status" className="tr-warning">{notice}</p>}
 {config&&<p className="tr-warning"><strong>{config.dry_run?'Dry-run mode':config.enabled?'Automatic reminders enabled':'Automatic reminders disabled'}</strong> · 7 days · 5 days · 3 days · 24 hours. {config.sendConfigured?'':'Customer sending locked.'}</p>}
 <p className="bo-muted">Email totals include past journeys. Scheduled counts cover pending automatic reminders only.</p><div className="ops-kpi-grid">{[['Active journeys','active'],['Within 7 days','upcoming'],['Scheduled','scheduled'],['In progress','in_progress'],['Completed','completed'],['Emails accepted','accepted'],['Delivered','delivered'],['Acceptance unconfirmed by delivery events','unconfirmed'],['Needs review','needs_review'],['Delivery issues','issues'],['Excluded','excluded']].map(([l,k])=><div className="ops-kpi" key={k}><span>{l}</span><strong>{metrics?.[k]??'—'}</strong></div>)}</div>
 {metrics?.lastRun&&<p className="bo-muted">Worker: {label(metrics.lastRun.status)} · Last run: {fmt(metrics.lastRun.completed_at||metrics.lastRun.scheduled_at)}</p>}
 {metrics?.unconfirmed>0&&<p className="tr-warning">{metrics.unconfirmed} accepted email(s) have no provider delivery event. Open email activity and check delivery status before considering a resend.</p>}
 {config&&<SettingsPanel config={config} onChanged={changed}/>}
 <section className="ops-card"><div className="ops-filterbar"><label className="ops-search"><span>⌕</span><input aria-label="Search reminders" value={search} onChange={e=>{setSearch(e.target.value);setOffset(0);}} placeholder="Passenger, reference, phone or route"/></label><span className="bo-muted">CRM bookings only</span><select aria-label="Status" value={status} onChange={e=>{setResult(null);setOpen(null);setStatus(e.target.value);setOffset(0);}}><option value="active">Upcoming journeys</option><option value="upcoming">Within 7 days</option><option value="in_progress">In progress</option><option value="completed">Completed / history</option><option value="needs_review">Needs review</option><option value="pending">Pending / ineligible</option><option value="excluded">Excluded</option><option value="issues">Delivery issues</option><option value="all">All current bookings</option></select></div>
 {loading&&<p role="status" className="bo-muted">Loading journeys…</p>}
 {(result?.data||[]).map(j=><JourneyRow key={j.id} j={j} open={open===j.id} onToggle={()=>setOpen(v=>v===j.id?null:j.id)} onChanged={changed} canSend={Boolean(config?.sendConfigured&&!config?.dry_run&&config?.allow_booking)}/>)}
 {!loading&&!result?.data?.length&&<div className="ops-empty">No matching current bookings. Use Refresh journeys to sync the booking list.</div>}
 <div className="tr-actions tr-pagination"><button className="bo-button secondary" disabled={!offset||loading} onClick={()=>setOffset(v=>Math.max(0,v-25))}>Previous</button><span>{result?.total?offset+1:0}–{Math.min(offset+25,result?.total||0)} of {result?.total||0}</span><button className="bo-button secondary" disabled={loading||offset+25>=(result?.total||0)} onClick={()=>setOffset(v=>v+25)}>Next</button></div></section>
 <p className="bo-muted">Provider acceptance is not proof of delivery or reading. Open tracking is shown only when provider events are available.</p></main>;
}
