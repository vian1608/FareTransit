import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../shared/api/api';
import './KayakCars.css';

const errors = {
  400:'Check the locations and rental times. Use whole or half hours.',
  401:'The rental service could not authenticate.',
  403:'Rental searches are unavailable for this account.',
  410:'This search expired. Search again for current rates.',
  429:'Too many searches. Please try again later.',
  503:'Sandbox search is not configured.',
  504:'Search timed out. Please try again.'
};
async function post(action, body, signal) {
  const {data}=await api.post('/cars/kayak/'+action,body,{signal,timeout:11000});
  return data;
}
function Location({name,label,track}) {
  const [value,set]=useState('');
  const [options,list]=useState([]);
  const [hint,notify]=useState('');
  useEffect(()=>{
    const term=value.trim();
    if (term.length<2 || /^(\d+|[A-Z]{3})$/.test(term)) return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try {
        const rows=await post('locations',{term,track},controller.signal);
        if (!controller.signal.aborted) {
          list(rows);
          if (!rows.length) notify('No matches. Try an airport code.');
        }
      } catch(e) {
        if (!controller.signal.aborted) notify(errors[e.response?.status] || 'Enter an airport code or city ID.');
      }
    },500);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[value,track]);
  return <label>{label}
    <input required name={name} value={value} maxLength={80} autoComplete="off"
      placeholder="City, airport or city ID" pattern="[a-zA-Z]{3}|[1-9][0-9]{0,11}"
      title="Select a suggestion or enter an IATA airport code or KAYAK city ID"
      onChange={e=>{set(e.target.value);list([]);notify('');}}/>
    {options.map(o=><button type="button" key={o.code+o.label} onClick={()=>{
      set(o.code);list([]);notify(o.label);
    }}>{o.label} · {o.code}</button>)}
    <small>{hint}</small>
  </label>;
}
const format = x=>x?.replace(/([A-Z])/g,' $1');
function Offer({o,data,track}) {
  const {car:c={},policy:p={},price,bookingUrl}=o;
  const agency=data.agencies?.[o.agencyCode];
  const provider=Object.values(data.providers || {}).find(v=>v.code===o.providerCode);
  const loc=data.carLocations?.[o.pickupLocationId];
  const cancel=p.cancellation;
  const total=data.priceMode==='total';
  const facts=[c.type?.displayName,c.transmission,c.fuel,c.passengers && c.passengers+' seats',
    c.bags!=null && c.bags+' bags',c.doors && c.doors.slice(5).split('').join('–')+' doors',
    ...(c.features||[]).map(f=>f.displayName)];
  const policies=[cancel?.isUnlimited && 'Unlimited cancellation',
    cancel?.limitHours!=null && 'Cancellation cutoff '+cancel.limitHours+'h before pickup',
    cancel?.nonCancellationFee && 'Non-cancellation fee '+cancel.nonCancellationFee.displayPrice,
    p.mileage?.displayName || (p.mileage?.code && p.mileage.code+' mileage'),
    p.fuel?.description || p.fuel?.displayName, format(o.paymentType),o.isCreditCardRequired && 'Credit card required',
    ...(p.insurance||[]).map(i=>[format(i.code),i.limit?.displayPrice,i.isWithDeductible && 'deductible',i.deductible?.displayPrice].filter(Boolean).join(' ')),
    ...(o.fees||[]).map(f=>[format(f.code),f.rate?.displayPrice,f.isIncludedInTotal?'included':'extra'].join(' '))];
  return <section>
    <div>{c.image && <img src={c.image} alt="" loading="lazy"/>}</div>
    <div>
      <strong>{c.brand} · {provider?.displayName || o.providerCode}</strong>
      <p>{facts.filter(Boolean).join(' · ')}</p>
      <p>{[loc?.airport?.displayName,loc?.address,loc?.cityName,loc?.displayDistance,format(loc?.locationType)].filter(Boolean).join(' · ')}</p>
      <small>{policies.filter(Boolean).join(' · ')}</small>
      <p><b>{o.badges?.map(b=>b.displayName).join(' · ')}</b></p>
      {agency?.type && agency.type!=='regular' && format(agency.type)}
    </div>
    <div>{price && <><strong>{price.displayPrice} {data.currency} {total?'total':'per day'}</strong>
      {total && data.days>0 && <p>≈ {(price.price/data.days).toFixed(2)} {data.currency}/day</p>}</>}
      {bookingUrl ? <a href={bookingUrl} target="_blank" rel="noopener noreferrer sponsored"
        onClick={()=>post('click',{track,token:o.click}).catch(()=>{})}>Book Now ↗</a> : 'Link unavailable'}
    </div>
  </section>;
}
function distance(o,data) {
  const match=data.carLocations?.[o.pickupLocationId]?.displayDistance?.match(/^([\d.]+)\s*(mi|km|m)$/);
  return match ? Number(match[1])*({mi:1609.344,km:1000,m:1}[match[2]]) : Infinity;
}
function Results({data,track}) {
  const [filters,update]=useState({});
  const get={
    Category:o=>o.car?.type?.displayName,
    Transmission:o=>o.car?.transmission,
    Seats:o=>o.car?.passengers?.toString(),
    Mileage:o=>o.policy?.mileage?.code==='unlimited'?'Unlimited':null,
    Cancellation:o=>o.badges?.some(b=>b.code==='freeCancellation')?'Free cancellation':null
  };
  const all=data.results.flatMap(r=>r.bookingOptions);
  const fields=Object.keys(get).map(k=>[k,[...new Set(all.map(get[k]).filter(Boolean))]]);
  const sorts=[];
  if (all.some(o=>o.price)) sorts.push('Cheapest first','Highest price');
  if (all.some(o=>Number.isFinite(distance(o,data)))) sorts.push('Nearest pickup');
  const sort=sorts.includes(filters.Sort)?filters.Sort:sorts[0];
  const rank=o=>sort==='Nearest pickup'?distance(o,data):!o.price?Infinity:o.price.price*(sort==='Highest price'?-1:1);
  const groups=data.results.map(r=>({...r,options:r.bookingOptions.filter(o=>fields.every(([k,values])=>
    !values.includes(filters[k]) || get[k](o)===filters[k])).sort((a,b)=>rank(a)-rank(b))}))
    .filter(r=>r.options.length).sort((a,b)=>rank(a.options[0])-rank(b.options[0]));
  return <>
    <div className="kc-grid">{[['Sort',sorts],...fields].map(([k,values])=>values.length>0 &&
      <label key={k}>{k}<select value={k==='Sort'?sort:filters[k]||''} onChange={e=>update({...filters,[k]:e.target.value})}>
        {k!=='Sort' && <option value="">All</option>}
        {values.map(v=><option key={v}>{v}</option>)}
      </select></label>)}</div>
    {!groups.length && <p>{all.length?'No matches for these filters.':'No cars returned for this search.'}</p>}
    {groups.map(r=>{
      const first=r.options[0],agency=data.agencies?.[first.agencyCode];
      return <article key={r.id}>
        <h2>{agency?.logoUrls?.horizontalUrl && <img alt="" src={agency.logoUrls.horizontalUrl}/>}
        {agency?.displayName || first.agencyCode} · {first.car?.type?.displayName || 'Rental options'}</h2>
        {r.options.map((o,i)=><Offer key={i} o={o} data={data} track={track}/>)}
      </article>;
    })}
  </>;
}
export default function KayakCars() {
  const [track]=useState(()=>crypto.randomUUID());
  const [different,toggle]=useState(false);
  const [data,show]=useState(null);
  const [busy,setBusy]=useState(false);
  const [message,say]=useState('');
  const current=useRef();
  useEffect(()=>()=>current.current?.abort(),[]);
  async function search(e) {
    e.preventDefault();
    const form=Object.fromEntries(new FormData(e.currentTarget));
    form.pickup=form.pickup.toUpperCase();
    if (form.dropoff) form.dropoff=form.dropoff.toUpperCase();
    current.current?.abort();
    show(null);setBusy(false);
    if (form.from+form.start>=form.to+form.end) return say('Return must be after pickup.');
    const controller=new AbortController();
    current.current=controller;
    const {signal}=controller;
    const stop=setTimeout(()=>{controller.abort();setBusy(false);say('Search timed out. Results may be incomplete.');},45000);
    signal.addEventListener("abort",()=>clearTimeout(stop),{once:true});
    setBusy(true);say('Searching rental agencies…');
    let token, retries=0;
    try {
      for (let n=0;n<20 && !signal.aborted;n++) {
        try {
          const result=await post('poll',token?{track,token}:{track,...form},signal);
          if (signal.aborted) return;
          if (result.status!=='first-phase') show(result);
          if (result.status==='complete') { say('Search complete');return; }
          token=result.token;
          if (result.status==='second-phase') say('Checking remaining providers…');
        } catch(err) {
          if (signal.aborted) return;
          if (!token || (err.response && err.response.status<500) || ++retries>2) {
            say(errors[err.response?.status] || 'Unable to finish the search. Please try again.');
            return;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
      if (!signal.aborted) say('Results may be incomplete. Please search again.');
    } finally {
      clearTimeout(stop);
      if (!signal.aborted) setBusy(false);
    }
  }
  return <main className="kc">
    <Link to="/car-rentals">Existing rental service →</Link>
    <h1>Compare car rentals</h1>
    <p>KAYAK sandbox · Test results only. Booking and payment take place on the provider’s site.</p>
    <form onSubmit={search}>
      <div className="kc-grid"><Location name="pickup" label="Pick up" track={track}/>
        {different && <Location name="dropoff" label="Drop off" track={track}/>}
        {['from','to'].map((name,i)=><label key={name}>{i?'Return':'Pickup'} · local time
          <input type="date" required name={name} min={new Date(Date.now()-43200000).toISOString().slice(0,10)}/>
          <input type="time" required step="1800" name={i?'end':'start'} defaultValue="10:00"/>
        </label>)}
        <label>Currency<select name="currency">{['USD','EUR','GBP','CAD','INR'].map(c=><option key={c}>{c}</option>)}</select></label>
      </div>
      <p><input id="kc-return" type="checkbox" checked={different} onChange={e=>toggle(e.target.checked)}/> <label htmlFor="kc-return">Return somewhere else</label></p>
      <button>Search cars</button> {busy && <button type="button" onClick={()=>{current.current.abort();setBusy(false);say('Search stopped.');}}>Stop</button>}
    </form>
    <p role="status">{message}</p>
    {data && <Results data={data} track={track}/>}
  </main>;
}
