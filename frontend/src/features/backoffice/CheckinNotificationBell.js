import {acknowledge,optimisticRead} from './checkinReceipt.mjs';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {boGet,boPatch,boPost} from './backofficeApi';
import './CheckinNotificationBell.css';

const empty={items:[],unreadCount:0,totalCount:0};
function localTime(instant,zone){
 if(!instant||!zone)return 'Schedule needs verification';
 try{
  return new Intl.DateTimeFormat('en-US',{
   timeZone:zone,year:'numeric',month:'short',day:'numeric',
   hour:'numeric',minute:'2-digit',timeZoneName:'short'
  }).format(new Date(instant));
 }catch{return 'Schedule needs verification';}
}
export default function CheckinNotificationBell(){
 const navigate=useNavigate();
 const root=useRef(null);
 const [open,setOpen]=useState(false),[feed,setFeed]=useState(empty);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [offset,setOffset]=useState(0);
 const sequence=useRef(0),writing=useRef(false),failed=useRef(null);
 const notify=()=>{try{localStorage.setItem('ft:checkin-update',String(Date.now()));}catch{/* focus and polling remain available */}};
 const refresh=useCallback(async(currentOffset=0,force=false)=>{
  if(writing.current&&!force)return;
  const request=++sequence.current;
  const result=await boGet('/checkin-notifications?limit=25&offset='+currentOffset);
  if(request!==sequence.current)return;
  setFeed(previous=>{
   if(!currentOffset||previous.account!==result.account)return result;
   const rows=new Map([...previous.items,...result.items].map(item=>[item.id,item]));
   return {...result,items:[...rows.values()]};
  });
  setOffset(currentOffset);
  return result;
 },[]);
 useEffect(()=>{
  let alive=true;
  const load=()=>{if(!alive||document.hidden)return;
   refresh().catch(()=>{if(alive)setError('Unable to refresh check-in alerts.');});};
  const storage=e=>{
   if(e.key==='token'||e.key===null){sequence.current++;failed.current=null;setFeed(empty);setOpen(false);}
   if(e.key==='ft:checkin-update')load();
  };
  load();
  const timer=window.setInterval(load,30000);
  window.addEventListener('storage',storage);
  window.addEventListener('focus',load);
  document.addEventListener('visibilitychange',load);
  return ()=>{alive=false;sequence.current++;window.clearInterval(timer);window.removeEventListener('storage',storage);window.removeEventListener('focus',load);document.removeEventListener('visibilitychange',load);};
 },[refresh]);
 const openPanel=async(snapshot)=>{
  if(writing.current)return;
  failed.current=null;setOpen(true);setLoading(true);setError('');setBusy(true);
  writing.current=true;
  sequence.current++;
  const initialToken=localStorage.getItem('token');
  let persisted=false;
  try{
   if(!snapshot.account){
    // No badge snapshot existed at click time. Load without consuming new arrivals.
    await refresh(0,true);
    return;
   }
   setFeed(optimisticRead(snapshot));
   await acknowledge(snapshot,boPost);
   persisted=true;failed.current=null;
   if(snapshot.unreadCount&&!snapshot.readOnly)notify();
   await refresh(0,true);
  }catch(e){
   if(initialToken!==localStorage.getItem('token'))return;
   if(!persisted){setFeed(snapshot);failed.current=snapshot.account?snapshot:null;}
   setError(e.message||'Unable to confirm notification status.');
  }finally{
   writing.current=false;setLoading(false);setBusy(false);
  }
 };
 useEffect(()=>{
  if(!open)return;
  const pointer=e=>{if(root.current&&!root.current.contains(e.target))setOpen(false);};
  const keyboard=e=>{if(e.key==='Escape')setOpen(false);};
  document.addEventListener('pointerdown',pointer);
  document.addEventListener('keydown',keyboard);
  return ()=>{document.removeEventListener('pointerdown',pointer);document.removeEventListener('keydown',keyboard);};
 },[open]);
 const act=async(id,action)=>{
  if(busy)return;failed.current=null;setBusy(true);setError('');
  try{await boPatch('/checkin-notifications/'+encodeURIComponent(id),{action});notify();await refresh(0);}
  catch(e){setError(e.message||'Unable to update notification.');}
  finally{setBusy(false);}
 };
 const bulk=async action=>{
  if(busy)return;failed.current=null;setBusy(true);setError('');
  try{if(action==='read')await acknowledge(feed,boPost);else await boPost('/checkin-notifications/bulk',{action});notify();await refresh(0);}
  catch(e){setError(e.message||'Unable to update notifications.');}
  finally{setBusy(false);}
 };
 const visit=item=>{
  setOpen(false);
  if(!item.read_at&&!feed.readOnly)act(item.id,'read');
  navigate('/admin/bookings?q='+encodeURIComponent(item.booking_reference||item.booking_id));
 };
 return <div className="crm-checkin-bell" ref={root}>
  <button type="button" className="crm-checkin-trigger" title="Check-in notifications" aria-label={'Check-in notifications, '+feed.unreadCount+' unread'}
    aria-haspopup="dialog" aria-expanded={open} onClick={()=>{if(open)setOpen(false);else openPanel(feed);}}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
    {feed.unreadCount>0&&<span className="crm-checkin-count" aria-hidden="true">{feed.unreadCount>99?'99+':feed.unreadCount}</span>}
  </button>
  {open&&<section className="crm-checkin-panel" role="dialog" aria-label="CRM check-in notifications">
    <header className="crm-checkin-head">
      <div><strong>Check-in alerts</strong><small>{feed.unreadCount} unread</small></div>
      <button type="button" className="crm-checkin-close" aria-label="Close notifications" onClick={()=>setOpen(false)}>×</button>
    </header>
    <div className="crm-checkin-actions">
      <button type="button" onClick={()=>bulk('read')} disabled={busy||feed.readOnly||!feed.unreadCount}>Mark all read</button>
      <button type="button" onClick={()=>bulk('dismiss')} disabled={busy||feed.readOnly||!feed.totalCount}>Clear all</button>
    </div>
    {error&&<p className="crm-checkin-error" role="alert">{error} <button type="button" onClick={()=>failed.current?openPanel(failed.current):refresh(0).then(()=>setError('')).catch(()=>{})}>Retry</button></p>}
    <div className="crm-checkin-list" aria-live="polite">
      {loading&&!feed.items.length?<p className="crm-checkin-empty">Loading alerts…</p>:
       !feed.items.length?<p className="crm-checkin-empty">No check-in alerts. Upcoming eligible flights will appear here.</p>:
       feed.items.map(item=><article className={'crm-checkin-item'+(!item.read_at?' is-unread':'')} key={item.id}>
        <div className="crm-checkin-item-title">
          <strong>Check-in window reached</strong>{!item.read_at&&<span className="crm-checkin-new">New</span>}
        </div>
        <div className="crm-checkin-passenger">{item.passenger_name||'Passenger'} · {item.airline_name||item.airline_code||'Airline not specified'}</div>
        <div className="crm-checkin-metadata">PNR: {item.pnr||'Needs verification'} · Ref: {item.booking_reference||'Unavailable'}</div>
        <div className="crm-checkin-route">{item.origin_airport||'???'} → {item.destination_airport||'???'}{item.flight_number?' · Flight '+item.flight_number:''}</div>
        <div className="crm-checkin-metadata">Departs: {localTime(item.departure_at,item.departure_timezone)}</div>
        <div className="crm-checkin-metadata">Expected check-in: {localTime(item.checkin_opens_at,item.departure_timezone)}</div>
        <div className="crm-checkin-row-actions">
          <button type="button" onClick={()=>visit(item)}>View booking</button>
          <button type="button" disabled={busy||feed.readOnly} onClick={()=>act(item.id,item.read_at?'unread':'read')}>{item.read_at?'Mark unread':'Mark read'}</button>
          <button type="button" disabled={busy||feed.readOnly} onClick={()=>act(item.id,'dismiss')}>Dismiss</button>
        </div>
       </article>)}
    </div>
    {feed.items.length<feed.totalCount&&<button className="crm-checkin-more" type="button" disabled={loading||busy} onClick={()=>{setLoading(true);refresh(offset+25).catch(e=>setError(e.message)).finally(()=>setLoading(false));}}>Load more</button>}
  </section>}
 </div>;
}
