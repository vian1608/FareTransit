import React,{useEffect,useRef,useState} from 'react';
import {HistoryPagination,lastOffset} from './HistoryPagination';
import api,{getApiErrorMessage} from '../../shared/api/api';
import AirlineLogo from '../../shared/components/AirlineLogo';
const root='/admin/independent-tickets/v1';
const labels={all:'All statuses',draft:'Draft',queued:'Queued',processing:'Processing',sent:'Accepted by provider',delivered:'Delivered',opened:'Open detected',no_open:'No open detected',delivery_delayed:'Delayed',bounced:'Bounced',failed:'Failed',suppressed:'Suppressed',complained:'Spam complaint',uncertain:'Uncertain',pixel_open:'Open detected'};
const label=k=>labels[k]||k;
const date=v=>v?new Date(v).toLocaleString():'—';
const tone=k=>['opened','pixel_open','delivered'].includes(k)?'good':['failed','bounced','suppressed','complained'].includes(k)?'bad':['delivery_delayed','uncertain','queued','processing'].includes(k)?'warn':'neutral';
export function TicketActivity({delivery:d,compact=false}){
 const status=d.provider_status||d.status;
 return <div className="it-activity">
 <div className="it-activity-badges"><span className={'it-status it-'+tone(status)}>{label(status)}</span>{Number(d.open_count)>0?<span className="it-status it-good">Open detected</span>:d.status==='sent'&&<span className="it-status it-neutral">{d.open_tracking_available?'No open detected':'Open tracking unavailable for this send'}</span>}</div>
 <dl className="it-activity-facts"><div><dt>Sent / accepted</dt><dd>{date(d.sent_at)}</dd></div><div><dt>Delivered</dt><dd>{date(d.delivered_at)}</dd></div><div><dt>First detected open</dt><dd>{date(d.first_open_at)}</dd></div><div><dt>Last detected open</dt><dd>{date(d.last_open_at)}</dd></div><div><dt>Detected open events</dt><dd>{Number(d.open_count)||0}</dd></div><div><dt>Open detection source</dt><dd>{d.open_source==='resend'?'Resend':d.open_source==='faretransit'?'FareTransit image':'—'}</dd></div></dl>
 {d.events?.length>0&&<details><summary>Recent activity ({d.events.length})</summary><ol className="it-event-list">{d.events.map((e,i)=><li key={e.kind+e.occurred_at+i}><strong>{label(e.kind)}</strong><span>{date(e.occurred_at)} · {e.source==='resend'?'Resend':'FareTransit'}</span></li>)}</ol></details>}
 {!compact&&d.last_error&&<p role="status">{d.last_error}</p>}
 </div>;
}
const shortDate=v=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?d.toLocaleDateString(undefined,{month:'short',day:'numeric',...(d.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})}):'Date unavailable';};
const shortTime=v=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'';};
// Display only: preserve deliberately mixed capitalization and the stored passenger name.
export function displayPassengerName(value){
 const name=String(value||'').trim();
 if(name!==name.toUpperCase()&&name!==name.toLowerCase())return name;
 return name.toLowerCase().replace(/(^|[\s’'-])(\p{L})/gu,(_,prefix,letter)=>prefix+letter.toUpperCase());
}
export function historyAirlines(t){
 return [...new Set([...(t.journey?.legs||[]).map(l=>l.carrier),...(t.airlines||[])].map(c=>String(c||'').trim().toUpperCase()).filter(c=>/^[A-Z0-9]{2,3}$/.test(c)))];
}
const count=(n,word)=>n+' '+word+(n===1?'':'s');
function stopLabel(j){
 const o=j?.outboundStops,i=j?.inboundStops;
 if(!Number.isInteger(o))return '';
 if(j.type==='round'&&Number.isInteger(i)){
  if(o===i)return o===0?'Nonstop':count(o,'stop')+' each way';
  return (o===0?'Nonstop':count(o,'stop'))+' out / '+(i===0?'nonstop':count(i,'stop'))+' back';
 }
 return o===0?'Nonstop':count(o,'stop');
}
function deliveryBadge(t){
 if(Number(t.issue_count)>0)return ['Issues detected','bad'];
 if(Number(t.opened_count)>0)return ['Open detected','good'];
 if(!Number(t.delivery_count))return ['Draft','neutral'];
 if(Number(t.sent_count)>0)return Number(t.tracked_count)>0?['No open detected','neutral']:['Accepted by provider','neutral'];
 return ['Awaiting delivery','warn'];
}
function HistoryIcon({name}){
 const paths={ticket:'M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 0 0-4V4H4z M12 4v2m0 3v2m0 3v2',mail:'M3 5h18v14H3z M3 5l9 7 9-7',open:'M3 10l9-7 9 7v10H3z M3 10l9 6 9-6',alert:'M12 3l10 18H2z M12 9v5m0 3v1',search:'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M16 16l5 5',filter:'M4 6h16M7 12h10m-7 6h4',refresh:'M20 7v5h-5M4 17v-5h5M5 9a8 8 0 0 1 14-3l1 1M19 15a8 8 0 0 1-14 3l-1-1'};
 return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]||paths.ticket}/></svg>;
}
function HistoryMetrics({result}){
 const m=result?.metrics||{};
 return <div className="ith-metrics">{[['Matching tickets',result?.total,'ticket'],['Emails accepted',m.sent,'mail'],['Deliveries with opens',m.opened,'open'],['Delivery issues',m.failed,'alert']].map(([k,v,icon])=><div className="ith-metric" key={k}><span><small>{k}</small><HistoryIcon name={icon}/></span><strong>{result?(v??0):'—'}</strong></div>)}{result?.providerWebhookConfigured&&<div className="ith-metric"><span><small>Delivered</small><HistoryIcon name="mail"/></span><strong>{m.delivered??0}</strong></div>}</div>;
}
export function TicketCard({ticket:t,index,busy,onOpen,onDownload}){
 const names=(t.passengers||[]).filter(Boolean),j=t.journey||{},badge=deliveryBadge(t),stops=stopLabel(j),airlines=historyAirlines(t);
 const sent=Number(t.sent_count)||0,opened=Number(t.opened_count)||0;
 return <details className="it-history-entry ith-ticket">
  <summary>
   <span className="ith-number">{index}</span>
   <span className="ith-person"><span className="ith-person-line"><strong title={names[0]||t.summary?.passenger||'Draft'}>{displayPassengerName(names[0]||t.summary?.passenger||'Draft')}</strong>{t.contact_phone&&<span className="ith-contact-phone" title="Saved primary contact phone"><svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.8 3.5a2 2 0 0 1-.6 2.1L8 10.6a16 16 0 0 0 5.4 5.4l1.3-1.3a2 2 0 0 1 2.1-.6l3.5.8a2 2 0 0 1 1.7 2z"/></svg>{t.contact_phone}</span>}</span><small>{names.length?count(names.length,'passenger'):'No passenger entered'}</small></span>
   <span className="ith-journey"><span className="ith-route-line">{airlines.length>0&&<span className="ith-airlines" title={airlines.join(', ')}>{airlines.slice(0,2).map(code=><AirlineLogo key={code} carrierCode={code} size={22}/>)}{airlines.length>2&&<small>+{airlines.length-2}</small>}</span>}<strong>{j.route||'Route unavailable'}</strong></span><small>{[j.label,stops].filter(Boolean).join(' · ')}</small></span>
   <span className="ith-delivery"><span className={'ith-email-status ith-email-'+badge[1]}><HistoryIcon name={badge[1]==='bad'?'alert':opened?'open':'mail'}/>{badge[0]}</span><small>{count(sent,'email')} accepted{opened>0?' · '+opened+' with detected opens':''}</small></span>
   <span className="ith-date" title={date(t.created_at)}><strong>{shortDate(t.created_at)}</strong><small>{shortTime(t.created_at)}</small></span>
   <span className="it-history-arrow" aria-hidden="true">⌄</span>
  </summary>
  <div className="it-history-expanded">
   <div className="ith-details-grid"><div><h3>Passengers</h3>{names.length?<ol>{names.map((name,i)=><li key={i}>{name}</li>)}</ol>:<p>No passenger entered.</p>}<p className="it-muted">{t.summary?.email||'No primary recipient'}</p></div>
   <div><h3>Flight segments</h3>{j.legs?.length?<ol className="ith-legs">{j.legs.map((leg,i)=><li key={i}><strong>{leg.from||'?'} → {leg.to||'?'}</strong><small>{[leg.carrier,leg.flight,leg.departureDate].filter(Boolean).join(' · ')}</small></li>)}</ol>:<p>No segments entered.</p>}</div></div>
   <div className="it-row ith-ticket-actions"><div className="it-history-meta"><span className="ith-reference">{t.reference}</span><span>{t.source_booking_id?'Registered booking':'Manual entry'}</span><span>Revision {t.revision}</span>{t.airlines?.length>0&&<span>{t.airlines.join(', ')}</span>}{t.references?.filter(r=>r.pnr).map((r,i)=><span key={i}>{r.carrier} PNR: {r.pnr}</span>)}</div><div className="it-row">{sent>0&&<a className="bo-button secondary" href={'/admin/customer-service/travel-reminders?ticket='+encodeURIComponent(t.id)+'&q='+encodeURIComponent(t.reference)}>Travel reminders</a>}<button disabled={busy} type="button" onClick={()=>onOpen(t.id)}>Open / recover ticket</button></div></div>
   <h3>Email activity · {count(Number(t.delivery_count)||0,'delivery').replace('deliverys','deliveries')}</h3>
   {t.delivery_count>0?<>{(t.deliveries||[]).map(d=><details className="it-recipient-activity" key={d.id}><summary>{d.recipient||'Recipient unavailable'} · {label(d.provider_status||d.status)} · Rev. {d.revision}</summary>{d.source_delivery_id&&<small>Original archived version</small>}<TicketActivity delivery={d} compact/>{d.pdf_path&&<button disabled={busy} type="button" onClick={()=>onDownload({...d,ticket_reference:t.reference})}>Download original PDF</button>}</details>)}{t.delivery_count>(t.deliveries||[]).length&&<p className="it-muted">Showing newest {(t.deliveries||[]).length} delivery records.</p>}</>:<p className="it-muted">Draft · no email deliveries</p>}
  </div>
 </details>;
}
function TicketColumnHead(){
 return <div className="ith-column-head" aria-hidden="true"><span>#</span><span>Passenger</span><span>Journey</span><span>Email activity</span><span>Created</span><span/></div>;
}
export function RecentTickets({refresh,busy,onOpen,onDownload,onViewAll}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{
  let active=true;
  setLoading(true);setError('');
  api.get(root+'/tickets',{params:{offset:0,limit:10,status:'all',trip:'all'}})
   .then(r=>{if(active)setRows(Array.isArray(r.data?.data)?r.data.data.slice(0,5):[]);})
   .catch(e=>{if(active){setRows([]);setError(getApiErrorMessage(e)||'Unable to load recent tickets.');}})
   .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[refresh,reload]);
 return <section className="it-card it-history ith-dashboard ith-recent" aria-labelledby="ith-recent-heading">
  <header><div><h2 id="ith-recent-heading">Recent e-tickets</h2><p className="it-muted">Most recently updated tickets</p></div><button type="button" className="ith-view-all" disabled={busy} onClick={onViewAll}>View all tickets <span aria-hidden="true">→</span></button></header>
  {loading?<p role="status" className="it-muted ith-recent-message">Loading recent tickets…</p>:error?<div className="ith-recent-message"><p role="alert" className="it-error">{error}</p><button type="button" onClick={()=>setReload(v=>v+1)}>Retry</button></div>:rows.length?<><TicketColumnHead/><div className="it-history-list ith-list">{rows.map((t,i)=><TicketCard key={t.id} ticket={t} index={i+1} busy={busy} onOpen={onOpen} onDownload={onDownload}/>)}</div></>:<div className="ith-empty"><HistoryIcon name="ticket"/><strong>No saved tickets yet</strong><small>Create a ticket to get started.</small></div>}
 </section>;
}
export default function TicketHistory({refresh,busy,onOpen,onDownload}){
 const [email,setEmail]=useState(''),[size,setSize]=useState(25),[search,setSearch]=useState(''),[status,setStatus]=useState('all'),[airline,setAirline]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[trip,setTrip]=useState('all'),[offset,setOffset]=useState(0),[reload,setReload]=useState(0),[filters,setFilters]=useState(false);
 const top=useRef(null);
 const navigateOffset=value=>{setOffset(value);top.current?.scrollIntoView?.({block:'start'});};
 const [result,setResult]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[updated,setUpdated]=useState(null);
 useEffect(()=>{
  let active=true,inFlight=false;const load=async()=>{if(inFlight||document.hidden)return;inFlight=true;try{const r=await api.get(root+'/tickets',{params:{offset,limit:size,email,search,status,airline,trip,from:from||undefined,to:to||undefined}});if(active){if(offset>lastOffset(r.data.total||0,size)){setOffset(lastOffset(r.data.total||0,size));return;}setResult(r.data);setUpdated(new Date());setError('');}}catch(e){if(active)setError(getApiErrorMessage(e));}finally{inFlight=false;if(active)setLoading(false);}};
  setLoading(true);const timer=setTimeout(load,250),interval=setInterval(load,30000);
  const visible=()=>{if(!document.hidden)load();};document.addEventListener('visibilitychange',visible);
  return()=>{active=false;clearTimeout(timer);clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
 },[offset,size,email,search,status,airline,trip,from,to,reload,refresh]);
 const change=setter=>e=>{setter(e.target.value);setOffset(0);};
 const chooseStatus=v=>{setStatus(v);setOffset(0);};
 const reset=()=>{setEmail('');setSearch('');setStatus('all');setAirline('');setTrip('all');setFrom('');setTo('');setOffset(0);};
 const activeCount=[email,airline,from,to,trip!=='all'?'trip':'',!['all','opened','no_open'].includes(status)?'status':''].filter(Boolean).length;
 const rows=result?.data||[],total=result?.total||0;
 return <section className="it-card it-history ith-dashboard" id="ticket-history" ref={top}>
  <header><div><h2>Saved tickets</h2><p className="it-muted">Manage itineraries and email activity</p></div><button type="button" className="ith-icon-button" disabled={loading} onClick={()=>setReload(v=>v+1)}><HistoryIcon name="refresh"/> Refresh</button></header>
  <HistoryMetrics result={result}/>
  <div className="ith-search-row"><label className="ith-search"><HistoryIcon name="search"/><input aria-label="Search tickets" type="search" value={search} onChange={change(setSearch)} placeholder="Search passenger, email, PNR, route or ticket ID" maxLength={200}/></label><button className="ith-icon-button" type="button" aria-expanded={filters} aria-controls="ith-advanced" onClick={()=>setFilters(v=>!v)}><HistoryIcon name="filter"/> Filters{activeCount>0?' ('+activeCount+')':''}</button></div>
  <div id="ith-advanced" className="ith-advanced" hidden={!filters}><div className="ith-filter-grid"><label>Recipient email<input type="search" value={email} onChange={change(setEmail)} placeholder="Email or domain" maxLength={254}/></label><label>Journey type<select value={trip} onChange={change(setTrip)}>{[['all','All journeys'],['round','Round trip'],['oneway','One way'],['multi','Multi-city / open jaw'],['unknown','Route unavailable']].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Delivery status<select value={status} onChange={change(setStatus)}>{Object.entries(labels).filter(([k])=>k!=='pixel_open').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Airline code<input value={airline} onChange={change(setAirline)} maxLength={3} placeholder="WN, AA…"/></label><label>Created from (UTC)<input type="date" value={from} onChange={change(setFrom)}/></label><label>Created through (UTC)<input type="date" value={to} onChange={change(setTo)}/></label></div><button type="button" onClick={reset}>Clear filters</button></div>
  <div className="ith-tabs" aria-label="Quick status filters">{[['all','All tickets'],['opened','Open detected'],['no_open','No open detected']].map(([k,v])=><button type="button" key={k} aria-pressed={status===k} className={status===k?'ith-tab-active':''} onClick={()=>chooseStatus(k)}>{v}</button>)}</div>
  <div className="ith-list-heading"><strong>{count(total,'ticket')}</strong><span>{loading?'Refreshing…':updated?'Updated '+updated.toLocaleTimeString():'Loading…'} · Recently updated</span></div>
  {error&&<p role="alert" className="it-error">{error} {result?'Showing last loaded results.':''}</p>}
  {rows.length>0&&<TicketColumnHead/>}
  <div className="it-history-list ith-list" aria-busy={loading}>{rows.map((t,i)=><TicketCard key={t.id} ticket={t} index={offset+i+1} busy={busy} onOpen={onOpen} onDownload={onDownload}/>)}</div>
  {!rows.length&&!loading&&!error&&<div className="ith-empty"><HistoryIcon name="ticket"/><strong>No matching tickets</strong><button type="button" onClick={reset}>Clear search and filters</button></div>}
  <HistoryPagination total={total} offset={offset} size={size} loading={loading} onOffset={navigateOffset} onSize={n=>{setSize(n);setOffset(0);}}/>
  <details className="ith-tracking-note"><summary>About email tracking</summary><p className="it-muted">History refreshes every 30 seconds while visible. Open detections are image requests, not verified reads or PDF views. {result&&!result.providerWebhookConfigured?'Provider delivery and bounce events require the Resend webhook connection.':''}</p></details>
 </section>;
}
