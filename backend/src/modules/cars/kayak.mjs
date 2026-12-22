import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

const origin = 'https://sandbox-en-us.kayakaffiliates.com';
const reject = status => { throw Object.assign(new Error('Rental request failed'), { status }); };
function place(value) {
  if (typeof value !== 'string' || !/^([A-Z]{3}|[1-9]\d{0,11})$/.test(value)) reject(400);
  return { type: /^\d/.test(value) ? 'city' : 'airport', value };
}
function point(date, time) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10) !== date || !/^([01]\d|2[0-3]):(00|30)$/.test(time)) reject(400);
  const [hour,minute] = time.split(':').map(Number);
  return { date, hour, minute };
}
export function start(b) {
  const pickup = {...point(b.from,b.start),location:place(b.pickup)};
  const dropoff = point(b.to,b.end);
  if (b.dropoff) dropoff.location = place(b.dropoff);
  // Reject times already past everywhere. KAYAK validates local station time.
  if (Date.parse(b.from+'T'+b.start+'Z') + 43200000 <= Date.now() ||
      b.from+b.start >= b.to+b.end) reject(400);
  return {pickup,dropoff};
}

function sign(data,key) {
  const value = Buffer.from(JSON.stringify(data)).toString('base64url');
  return value+'.'+createHmac('sha256',key).update('cars:'+value).digest('base64url');
}
function verify(token,key,kind,track) {
  try {
    const data = JSON.parse(Buffer.from(token.split('.')[0],'base64url'));
    if (sign(data,key)===token && data.kind===kind && data.track===track && data.until>Date.now()) return data;
  } catch {}
  reject(410);
}

export async function request(action,b,client,key,save,send=fetch) {
  if (!key || process.env.VERCEL_ENV==='production') reject(503);
  const track = b?.track;
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(track)) reject(400);
  if (action==='click') {
    const {event} = verify(b.token,key,'click',track);
    await save(event);
    return {ok:true};
  }
  const lookup = action==='locations';
  const url = new URL(lookup ? '/api/affiliate/autocomplete/v1/cars' : '/i/api/affiliate/search/car/v1/poll',origin);
  url.searchParams.set('apiKey',key);
  const headers = {'User-Agent':client.ua,'Accept':'application/json'};
  if (isIP(client.ip)) headers['x-original-client-ip']=client.ip;
  const init = {headers,redirect:'error',signal:AbortSignal.timeout(8000)};
  let flow;
  if (lookup) {
    if (typeof b.term!=='string'|| b.term.trim().length<2 || b.term.length>80) reject(400);
    url.searchParams.set('searchTerm',b.term.trim());
  } else {
    flow = b.token ? verify(b.token,key,'poll',track) :
      {track,kind:'poll',until:Date.now()+60000,currency:b.currency,parameters:start(b)};
    if (!['USD','EUR','GBP','CAD','INR'].includes(flow.currency)) reject(400);
    url.searchParams.set('userTrackId',track);
    if (flow.cluster) url.searchParams.set('cluster',flow.cluster);
    headers['Content-Type']='application/json';
    init.method='POST';
    init.body=JSON.stringify({
      ...(flow.searchId ? {searchId:flow.searchId} : {searchStartParameters:flow.parameters}),
      resultParameters:{priceMode:'total',currency:flow.currency}
    });
  }
  const response=await send(url,init);
  if (!response.ok) reject([400,401,403,429].includes(response.status)?response.status:502);
  const raw=await response.text();
  if (raw.toLowerCase().includes(key.toLowerCase())) reject(502);
  const data=JSON.parse(raw);
  if (!Array.isArray(data.results)) reject(502);
  if (lookup) return data.results.flatMap(r=>{
    const code=r.primaryPlaceType==='airport'?r.iataCode:r.primaryPlaceType==='city'?String(r.cityId):null;
    return code && /^([A-Z]{3}|[1-9]\d{0,11})$/.test(code)?[{code,label:r.fullName}]:[];
  });
  const {searchId,cluster,status,results,providers,agencies,carLocations,currency,days,priceMode}=data;
  if (!searchId || !cluster || (flow.searchId && flow.searchId!==searchId) ||
      !['first-phase','second-phase','complete'].includes(status)) reject(502);
  const base={track,searchId,parameters:flow.parameters};
  if (!flow.searchId) await save({...base,action:'search'});
  for (const group of results) for (const o of group.bookingOptions || []) {
    let target;
    try { target=new URL(o.bookingUrl); } catch {}
    if (target?.protocol!=='https:' || target.username || target.password || /[\s\\]/.test(o.bookingUrl)) {
      delete o.bookingUrl;
      continue;
    }
    const event={...base,action:'click',result:group.id,agency:o.agencyCode,provider:o.providerCode,
      amount:o.price?.price,currency,priceMode};
    o.click=sign({kind:'click',track,until:Date.now()+900000,event},key);
  }
  return {status,results,providers,agencies,carLocations,currency,days,priceMode,
    token:status==='complete'?null:sign({...flow,cluster,searchId},key)};
}
