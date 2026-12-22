import {primaryStatus} from './primaryStatus.mjs';
import {positions} from './distribution.mjs';
import React,{useEffect,useState} from 'react';
import {boGet,boPost} from './backofficeApi';
import {useBackOfficeAuth} from './BackOfficeAuthContext';
import {getAirlineName} from '../../shared/utils/airlineCatalog';
import {company,cents,format,summarize} from './distribution.mjs';
import './Distribution.css';

export function StatusStack({payment,ticket,travel,review}){
 return <div className="ft-states">{Object.entries({Payment:payment,Ticket:ticket,Travel:travel}).map(([label,v])=>v&&<span key={label} className={/REFUND|FAILED|VOID|DISPUT/.test(v)?'ft-warning':''}>{label} · {v.replaceAll('_',' ')}</span>)}{review&&<small>Reconcile amount</small>}</div>;
}
const kinds=['receipt','allocation','refund','adjustment','reversal'];
const statuses=['draft','pending','authorized','settled','failed','cancelled','removed'];
const colors=['#b08035','#2a6571','#547ba8','#886484','#47644e','#a15548'];
const label=id=>id===company.id?company.name:id?.startsWith('AIR:')?(getAirlineName(id.slice(4))||id.slice(4)):id||'Review';
const today=()=>new Date().toISOString().slice(0,10);
const blank=b=>({booking_id:b.id,request_id:crypto.randomUUID(),currency:b.currency,kind:'allocation',day:today(),entity:company.id,state:'draft',reference:'',method:'',notes:'',amount:''});
function Cards({values}){return <div className="ft-cards">{Object.entries(values).map(([key,n])=><div key={key}><small>{key}</small><strong>{typeof n==='bigint'?format(n):n}</strong></div>)}</div>;}
function Entry({booking,initial,onDone,cancel}){
 const [p,set]=useState(()=>initial||blank(booking)),[error,fail]=useState(''),[busy,lock]=useState(false);
 const fixed=initial?.id&&initial.state!=='draft';
 const field=k=>({value:p[k]??'',onChange:e=>{const value=e.target.value;set(prev=>({...prev,[k]:value}));}});
 const submit=async e=>{
  e.preventDefault();if(busy)return;lock(true);
  try{await boPost('/distribution',p);onDone();}catch(ex){fail(ex.message);lock(false);}
 };
 return <form onSubmit={submit} className="ft-entry">
 <strong>Record transaction · {booking.confirmation_code} · {booking.currency}</strong>
 <p>Record verified activity only. This does not move funds. Use a unique reference for each leg. Never enter card details.</p>
 <div className="ft-fields">
 <label>Type<select disabled={!!fixed||!!p.related} value={p.kind} onChange={e=>set({...p,kind:e.target.value,entity:e.target.value==='allocation'?company.id:'CUSTOMER'})}>{(p.related?['reversal','adjustment']:kinds.slice(0,3)).map(k=><option key={k}>{k}</option>)}</select></label>
 {p.kind==='allocation'&&<label>Recipient<select disabled={!!fixed} value={p.entity===company.id?company.id:'air'} onChange={e=>set({...p,entity:e.target.value==='air'?'AIR:':company.id})}><option value={company.id}>{company.name}</option><option value="air">Airline</option></select></label>}
 {p.entity.startsWith('AIR:')&&<label>Carrier · {label(p.entity)}<input disabled={!!fixed||!!p.related} required pattern="[A-Z0-9]{2,3}" maxLength={3} value={p.entity.slice(4)} onChange={e=>set({...p,entity:'AIR:'+e.target.value.toUpperCase()})}/></label>}
 <label>Amount · {booking.currency}<input required disabled={!!fixed} inputMode="decimal" {...field('amount')}/></label>
 <label>Date<input type="date" required {...field('day')}/></label>
 <label>Status<select {...field('state')}>{(fixed?[initial.state,'settled','failed','cancelled']:[...statuses.slice(0,5),...(initial?.id?['removed']:[])]).map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Method<input required maxLength={50} {...field('method')}/></label>
 <label>Reference<input disabled={!!fixed} required maxLength={100} {...field('reference')}/></label>
 <label>Notes<input required={!!p.related} maxLength={500} {...field('notes')}/></label></div>
 {error&&<p role="alert">{error}</p>}
 <button className="bo-button" disabled={busy||!!fixed&&p.state===initial.state}>{p.state==='removed'?'Remove draft':'Record '+p.state}</button> <button type="button" disabled={busy} onClick={cancel}>Close</button></form>;
}
function Charts({recipients,months,select}){
 const rows=[...recipients],gross=rows.reduce((a,[,v])=>a+v.paid,0n);
 const pct=n=>gross?Number(n*10000n/gross)/100:0;
 let offset=0;
 const stops=rows.map(([,v],i)=>{const from=offset;offset+=pct(v.paid);return colors[i%colors.length]+' '+from+'% '+offset+'%';});
 const max=[...months.values()].reduce((m,v)=>[m,v.received,v.air,v.company,v.refunds,v.outstanding].reduce((a,b)=>a>b?a:b),1n);
 return <><div className="ft-plots"><div><h4>Gross payments by recipient</h4>
 {gross>0n?<div className="ft-pie" style={{background:'conic-gradient('+stops.join(',')+')'}}/>:<small>No settled allocations</small>}
 {rows.map(([id,v],i)=><button type="button" key={id} onClick={()=>select(id)}><i style={{background:colors[i%colors.length]}}/>{label(id)} · {format(v.paid)}</button>)}</div>
 <div><h4>Airlines paid · gross</h4>{rows.filter(([id])=>id.startsWith('AIR:')).map(([id,v])=><button key={id} type="button" onClick={()=>select(id)}>{label(id)} · {format(v.paid)}<b style={{width:pct(v.paid)+'%'}}/></button>)}</div></div>
 <details><summary>Monthly trends · net payments and outstanding by entry month</summary>
 <div className="ft-scroll"><table><thead><tr><th>Month</th><th>Collections</th><th>Airlines</th><th>Company</th><th>Refunds</th><th>Supplier pending</th></tr></thead><tbody>{[...months].sort(([a],[b])=>b.localeCompare(a)).map(([m,v])=><tr key={m}><td>{m}</td>{['received','air','company','refunds','outstanding'].map((k,i)=><td key={k}>{format(v[k])}<b style={{background:colors[i],width:Math.max(0,Number(v[k]*100n/max))+'%'}}/></td>)}</tr>)}</tbody></table></div></details></>;
}
function Report({data,booking,reload,summary,manage,reconcile}){
 const b=booking?data.bookings.find(x=>x.id===booking):null;
 const [filter,set]=useState({currency:b?.currency||'USD'}),[editing,edit]=useState(null),[search,find]=useState('');
 const {rows,recipients,months,total:t,available,shortfall,books,balances}=summarize(data,filter);
 const ft=recipients.get(company.id);
 const change=(k,v)=>set(prev=>({...prev,[k]:v}));
 const select=id=>change('entity',id);
 const option=(k,title,items)=><label>{title}<select value={filter[k]||''} onChange={e=>change(k,e.target.value)}>{k!=='currency'&&<option value="">All</option>}{items.map(id=><option key={id} value={id}>{label(id)}</option>)}</select></label>;
 const review=balances.filter(x=>x.review);
 const documents=data.documents.filter(d=>(!filter.entity||d.entity===filter.entity)&&(!filter.booking||books.get(d.booking_id)?.confirmation_code.includes(filter.booking.toUpperCase()))&&d.currency===filter.currency&&(!filter.from||d.day>=filter.from)&&(!filter.to||d.day<=filter.to)&&[d.original,label(d.entity),d.reference].join(' ').toLowerCase().includes(search.toLowerCase()));
 const docTotal=state=>documents.filter(d=>d.entity===company.id&&d.state===state&&/^\d+(\.\d{1,2})?$/.test(d.amount)).reduce((v,d)=>v+cents(d.amount),0n);
 const [selected,choose]=useState('');
 if(manage&&selected)return <><button type="button" className="bo-button secondary" onClick={()=>{choose('');reload();}}>All transactions</button><Distribution key={selected} booking={selected}/></>;
 const live=positions(balances);
 const pending=rows.filter(x=>x.kind==='receipt'&&x.state==='pending').reduce((n,x)=>n+cents(x.amount),0n);
  if(booking&&!b)return <p>Booking unavailable</p>;
 return <section className="ft-report ops-card">
 <h3>{b?'Booking finances · '+b.confirmation_code:summary?'Financial Summary':reconcile?'Reconciliation':manage?'Payment management':'Transactions'}</h3>
 {manage&&<label>Manage booking <select value="" onChange={e=>choose(e.target.value)}><option value="">Choose reference</option>{data.bookings.filter(x=>!x.deleted_at).map(x=><option key={x.id} value={x.id}>{x.confirmation_code}</option>)}</select></label>}
 <p>Flight bookings · {filter.currency} · Current inventory. All figures use recorded CRM activity.</p>
 {b&&<><strong>Booking · {primaryStatus(b.status,b.ticket_status,b.financial_status)}</strong><StatusStack payment={b.financial_status} ticket={b.ticket_status||(['TICKETED','VOIDED','EXCHANGED','CANCELLED','PARTIALLY_TICKETED'].includes(b.status)?b.status:'PENDING')} travel={data.travel} review={b.review}/>
 <Cards values={{'Booking total':cents(b.total_amount),'Total collected':cents(b.collected),'Refunded':b.review?'Review':cents(b.refunded),'Net collected':b.review?'Review':cents(b.collected)-cents(b.refunded),'Outstanding':b.review?'Review':live[0]?.outstanding??0n,'Authorized receipts':cents(b.authorized)}}/>
 {!editing&&!b.deleted_at&&<button type="button" className="bo-button" onClick={()=>edit(blank(b))}>+ Add transaction</button>}
 {editing&&<Entry booking={b} initial={editing} cancel={()=>edit(null)} onDone={()=>{edit(null);reload();}}/>}</>}
 {review.length>0&&<p role="alert">Reconcile {review.map(x=>x.confirmation_code).join(', ')}. Status or currency conflicts with recorded amounts. Refund totals include recorded amounts only. Unallocated cash excludes these bookings.</p>}
{!b&& <div className="ft-fields">{['from','to'].map(k=><label key={k}>{k}<input type="date" value={filter[k]||''} onChange={e=>change(k,e.target.value)}/></label>)}
 {!b&&<><label>Booking<input value={filter.booking||''} onChange={e=>change('booking',e.target.value)}/></label>{option('currency','Currency',[...new Set([...data.bookings,...data.documents].map(x=>x.currency).filter(Boolean))])}</>}
 {option('entity','Airline or recipient',data.directory.map(x=>x.id))}{option('kind','Type',kinds)}{option('state','Status',statuses)}
 <button type="button" onClick={()=>set({currency:filter.currency})}>Reset filters</button></div>}
{summary&&<>
 <Cards values={{'Net collected':t.received-t.refunds,'Net after suppliers':t.received-t.refunds-t.air,'Booking value¹':live.reduce((a,x)=>a+x.due,0n),'Outstanding¹':live.reduce((a,x)=>a+x.outstanding,0n)}}/>
 <button type="button" onClick={()=>{
 const fields=['id','booking','day','entity','kind','amount','currency','state','origin','reference'];
 const quote=x=>'"'+String(x??'').replace(/^[=+@-]/,"'{summary&&<>").replaceAll('"','""')+'"';
 const csv=[fields.join(','),...rows.map(r=>fields.map(k=>quote(k==='booking'?books.get(r.booking_id)?.confirmation_code:r[k])).join(','))].join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='transactions.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }}>Export filtered transactions</button>
 <details><summary>Booking performance · current balances across all dates</summary>
 {['status','financial_status'].map(k=><div key={k}>{Object.entries(live.reduce((a,b)=>{const key=k==='status'?primaryStatus(b.status,b.ticket_status,b.financial_status):b[k];a[key]=(a[key]||0)+1;return a;},{})).map(([name,n])=><p key={name}>{name} <meter max={live.length} value={n}/> {n}</p>)}</div>)}
 <div className="ft-scroll"><table><thead><tr><th>Booking</th><th>Value</th><th>Net collected</th><th>Outstanding</th></tr></thead><tbody>{live.map(x=><tr key={x.id}><td><button type="button" onClick={()=>change('booking',x.confirmation_code)}>{x.confirmation_code}</button></td><td>{format(x.due)}</td><td>{format(x.net)}</td><td>{format(x.outstanding)}</td></tr>)}</tbody></table></div></details>
 <Cards values={{'Pending receipts':pending,'Gross distributions':t.paid,'Reversed / adjusted':t.reversed}}/>
 {['Received','Distributed','Pending receipts','Supplier pending','Company net'].map((k,i)=>{
 const values=[t.received,t.paid,pending,t.outstanding,t.company];
 return <div key={k}>{k} · {format(values[i])} <meter min="0" max={Number(values.reduce((a,v)=>a>v?a:v,1n))} value={Math.max(0,Number(values[i]))}/></div>;
 })}
  <Cards values={{'Customer receipts':t.received,'Airlines paid, net':t.air,[company.name+' net']:t.company,'Customer refunds':t.refunds,'Supplier pending':t.outstanding,'Unallocated • all dates¹':available,'Funding gap • all dates¹':shortfall}}/>
 <small>¹ Current balance for selected bookings and currency across all recipients and stages. Legacy dates use record date when settlement date is unavailable.</small>
 <h4>{company.name}</h4>
 <Cards values={{'Allocated, net':ft.paid+ft.pending-ft.reversed,'Retained':ft.paid-ft.reversed,'Pending':ft.pending,'Reversed or adjusted':ft.reversed}}/>
 <Charts recipients={recipients} months={months} select={select}/>
 <div className="ft-scroll"><table><thead><tr><th>Recipient</th><th>Paid</th><th>Pending</th><th>Reversed</th><th>Net</th></tr></thead><tbody>{[...recipients].map(([id,v])=><tr key={id}><td><button type="button" onClick={()=>select(id)}>{label(id)}</button></td><td>{format(v.paid)}</td><td>{format(v.pending)}</td><td>{format(v.reversed)}</td><td>{format(v.paid-v.reversed)}</td></tr>)}</tbody></table></div></>}
{!reconcile&&(!summary||filter.entity)&& <details open={!!filter.entity||manage}><summary>Transactions · {rows.length}</summary><div className="ft-scroll"><table><thead><tr>{['Date','Booking','Recipient','Type','Amount','Status','Method','Reference','Notes','Manage'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
 {rows.map(x=>{const book=books.get(x.booking_id);return <tr key={[x.origin,x.kind,x.id].join(':')}><td>{x.day}</td><td>{book&&<a href={'/admin/bookings/flights/'+encodeURIComponent(book.confirmation_code)}>{book.confirmation_code}</a>}</td><td>{label(x.entity)}</td><td>{x.kind}</td><td>{x.amount} {x.currency}</td><td>{x.state}</td><td>{x.method}</td><td>{x.reference}</td><td>{x.notes}</td><td>{b&&!b.deleted_at&&x.origin==='ledger'&&!editing&&(['draft','pending','authorized'].includes(x.state)?<button type="button" onClick={()=>edit({...x,request_id:crypto.randomUUID()})}>Manage</button>:x.kind==='allocation'&&x.state==='settled'?<button type="button" onClick={()=>edit({...blank(b),related:x.id,kind:'reversal',entity:x.entity})}>Reverse / adjust</button>:null)}</td></tr>;})}</tbody></table></div></details>}
{!b&&<p>Only posted settlements count as paid. Verify overlapping split plans and ticket declarations before recording allocations in Payment management.</p>}
 {reconcile&&<>
 <h4>Exceptions · excluded from reports</h4>
 <div className="ft-scroll"><table><thead><tr><th>Reason</th><th>Source reference</th><th>Source</th><th>Recipient</th><th>Amount</th><th>Evidence ID</th></tr></thead><tbody>
 {data.exceptions.map(x=><tr key={[x.source,x.kind,x.id].join(':')}><td>{x.reason}</td><td>{x.code||'No booking'} · {x.reference}</td><td>{x.origin||x.source} · {x.state}</td><td>{label(x.entity)}</td><td>{x.amount} {x.currency}</td><td>{x.id}</td></tr>)}</tbody></table></div>
 <details open><summary>Split plans and ticket declarations · reconciliation</summary>
 <p>These documents can overlap. Verify against receipts before posting. Unlinked tickets need manual review.</p>
 <input placeholder="Search original or canonical name" value={search} onChange={e=>find(e.target.value)}/>
<div className="ft-scroll"><table><thead><tr><th>Recipient</th><th>Split plan</th><th>Ticket marked charged</th></tr></thead><tbody>{[...new Set(documents.map(d=>d.entity))].map(id=><tr key={id||'unknown'}><td>{label(id)}</td>{['plan','declared charged'].map(state=><td key={state}>{format(documents.filter(d=>d.entity===id&&d.state===state&&/^\d+(\.\d{1,2})?$/.test(d.amount)).reduce((n,d)=>n+cents(d.amount),0n))}</td>)}</tr>)}</tbody></table></div> <h4>{company.name} · overlapping source documents</h4><Cards values={{'Planned splits':docTotal('plan'),'Declared charged':docTotal('declared charged'),'Declared pending':docTotal('declared pending')}}/>
 <small>Document totals use date, booking, recipient, currency and search filters. They do not affect cash totals.</small>
 <div className="ft-scroll"><table><thead><tr><th>Booking</th><th>Recipient</th><th>Source ID</th><th>Amount</th><th>Source</th><th>Reference</th></tr></thead><tbody>
 {documents.map(d=><tr key={d.id}><td>{books.get(d.booking_id)?.confirmation_code||'Unlinked'}</td><td>{label(d.entity)}</td><td>{d.id}</td><td>{d.amount} {d.currency}</td><td>{d.state}</td><td>{d.reference}</td></tr>)}</tbody></table></div></details></>}
 {b&&<details><summary>Ledger audit · {data.audit.length} revisions</summary>{data.audit.map(x=><p key={x.request_id}>{x.recorded_at} · {x.actor} · {x.reference} v{x.revision} · {x.kind} · {label(x.entity)} · {x.amount} {x.currency} · {x.method} · {x.state} · {x.notes} · {x.id} {x.related&&' → '+x.related}</p>)}</details>}
 <button type="button" onClick={reload}>Refresh report</button>
 </section>;
}
export default function Distribution({booking,onSummary,summary,manage,reconcile}){
 const auth=useBackOfficeAuth();
 const allowed=auth?.hasPermission?.('*');
 const [result,set]=useState(null),[version,refresh]=useState(0);
 useEffect(()=>{
  if(!allowed)return;
  let live=true;
  set(null);
  boGet('/distribution'+(booking?'?booking='+encodeURIComponent(booking):reconcile?'?review=1':'')).then(r=>{
   if(live&&onSummary&&r?.bookings?.[0])onSummary({...r.bookings[0],managed:r.events?.some(e=>['ledger','request'].includes(e.origin)&&['settled','authorized','pending'].includes(e.state))});
   if(live)set({booking,data:{exceptions:[],bookings:[],events:[],documents:[],audit:[],directory:[],...Object.fromEntries(Object.entries(r).filter(([,v])=>v!=null))}});
  }).catch(e=>{if(live)set({booking,error:e.message});});
  return ()=>{live=false;};
 },[booking,allowed,version,onSummary,reconcile]);
 if(!allowed)return null;
 if(!result||result.booking!==booking)return <p>Loading distribution…</p>;
 if(result.error)return <p role="alert">{result.error} <button type="button" onClick={()=>refresh(version+1)}>Retry</button></p>;
 return <Report summary={summary} manage={manage} reconcile={reconcile} data={result.data} booking={booking} reload={()=>refresh(version+1)}/>;
}
