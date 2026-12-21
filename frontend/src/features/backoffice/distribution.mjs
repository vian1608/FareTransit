/* global BigInt */
export const company={id:'FARETRANSIT',name:'FareTransit LLC'};
export const isCompany=name=>/^fare\s*transit(?:\s*llc)?$/i.test(String(name||'').trim());
export const canonical=name=>isCompany(name)?company.name:name;
export function cents(value){
 const s=String(value);
 if(!/^-?\d+(\.\d{1,2})?$/.test(s))throw Error('Invalid monetary amount');
 const [whole,fraction='']=s.replace('-','').split('.');
 return (s.startsWith('-')?-1n:1n)*(BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0')));
}
export function format(n){
 const v=n<0n?-n:n;
 return (n<0n?'-':'')+(v/100n).toLocaleString('en-US')+'.'+String(v%100n).padStart(2,'0');
}
const zero=()=>({paid:0n,pending:0n,reversed:0n,air:0n,company:0n,received:0n,refunds:0n,authorized:0n,outstanding:0n});
function add(t,e){
 const n=cents(e.amount),air=e.entity.startsWith('AIR:');
 if(e.kind==='receipt'&&e.state==='authorized')t.authorized+=n;
 if(e.kind==='allocation'&&['pending','authorized'].includes(e.state)){
  t.pending+=n;
  if(air)t.outstanding+=n;
 }
 if(e.state!=='settled')return;
 if(e.kind==='receipt')t.received+=n;
 else if(e.kind==='refund')t.refunds+=n;
 else{
  const sign=e.kind==='allocation'?1n:-1n;
  if(sign<0n)t.reversed+=n;else t.paid+=n;
  t[air?'air':'company']+=n*sign;
 }
}
export function summarize(data,filters){
 const books=new Map(data.bookings.map(b=>[b.id,b]));
 const selected=e=>{
  if(!books.has(e.booking_id)||books.get(e.booking_id).deleted_at||books.get(e.booking_id).review)return false;
  const b=books.get(e.booking_id);
  return e.currency===filters.currency&&(!filters.booking||b?.confirmation_code.toUpperCase().includes(filters.booking.toUpperCase()))
   &&(!filters.from||e.day>=filters.from)&&(!filters.to||e.day<=filters.to)
   &&['entity','kind','state'].every(k=>!filters[k]||e[k]===filters[k]);
 };
 const recipients=new Map([[company.id,zero()]]),months=new Map(),total=zero();
 const rows=data.events.filter(selected);
 for(const e of rows){
  const month=e.day?.slice(0,7)||'Undated';
  if(!months.has(month))months.set(month,zero());
  add(total,e);add(months.get(month),e);
  if(e.entity==='CUSTOMER')continue;
  if(!recipients.has(e.entity))recipients.set(e.entity,zero());
  add(recipients.get(e.entity),e);
 }
 const balances=data.bookings.filter(b=>!b.deleted_at&&b.currency===filters.currency&&(!filters.booking||b.confirmation_code.toUpperCase().includes(filters.booking.toUpperCase())));
 let available=0n,shortfall=0n;
 for(const b of balances){
  if(b.review)continue;
  const n=cents(b.collected)-cents(b.refunded)-cents(b.allocated);
  if(n<0n)shortfall-=n;else available+=n;
 }
 return {rows,recipients,months,total,balances,available,shortfall,books};
}

export function positions(balances){
 return balances.filter(b=>!b.review).map(b=>{
  const net=cents(b.collected)-cents(b.refunded);
  const cancelled=['CANCELLED','CANCELED','VOID','VOIDED'].includes(b.status);
  const due=cancelled?0n:cents(b.total_amount);
  return {...b,net,due,outstanding:due>net?due-net:0n};
 });
}
