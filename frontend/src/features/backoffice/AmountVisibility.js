import React,{useEffect,useState} from 'react';
import './AmountVisibility.css';

export const AMOUNT_VISIBILITY_KEY='faretransit.crm.amountsHidden.v1';
const CHANGE_EVENT='faretransit:crm-amount-visibility';
let fallbackHidden=false;
export function readAmountsHidden(){
 try{return window.localStorage.getItem(AMOUNT_VISIBILITY_KEY)==='true';}
 catch{return fallbackHidden;}
}
export function saveAmountsHidden(hidden){
 fallbackHidden=hidden===true;
 try{window.localStorage.setItem(AMOUNT_VISIBILITY_KEY,String(fallbackHidden));}catch{/* Keep the preference in memory if storage is unavailable. */}
 window.dispatchEvent(new Event(CHANGE_EVENT));
}
export function useAmountVisibility(){
 const [hidden,setHidden]=useState(readAmountsHidden);
 useEffect(()=>{
  const sync=()=>setHidden(readAmountsHidden());
  const onStorage=e=>{if(e.key===AMOUNT_VISIBILITY_KEY||e.key===null)sync();};
  window.addEventListener('storage',onStorage);
  window.addEventListener(CHANGE_EVENT,sync);
  sync();
  return()=>{window.removeEventListener('storage',onStorage);window.removeEventListener(CHANGE_EVENT,sync);};
 },[]);
 const toggle=()=>{const next=!hidden;saveAmountsHidden(next);setHidden(next);};
 return {hidden,toggle};
}
export function AmountVisibilityToggle({hidden,onToggle,label}){
 const action=(hidden?'Show':'Hide')+' '+label;
 return <button type="button" className="ops-amount-visibility" aria-label={action} aria-pressed={hidden} title={action} onClick={onToggle}>
 <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
 {hidden?<><path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9.9 5.2A11 11 0 0 1 12 5c5.5 0 9 7 9 7a17 17 0 0 1-2.1 3M6.4 6.4C4.3 8.2 3 12 3 12s3.5 7 9 7a8.9 8.9 0 0 0 4-1"/></>:<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>}
 </svg></button>;
}
export function PrivateAmount({hidden,children}){
 return hidden?<span className="ops-amount-masked" aria-label="Amount hidden">***</span>:<>{children}</>;
}
