import React from 'react';
import './EmailDeliveryStatus.css';
const states={
 pending:['Pending','amber','◷'],queued:['Queued','slate','≡'],processing:['Sending','cyan','↻'],
 accepted:['Sent','blue','✓'],sent:['Sent','blue','✓'],delivered:['Delivered','green','✓✓'],
 opened:['Opened','purple','✉'],pixel_open:['Opened','purple','✉'],engaged:['Engaged','purple','✉'],clicked:['Clicked','purple','↗'],
 delivery_delayed:['Delayed','orange','!'],failed:['Failed','red','×'],bounced:['Bounced','red','×'],complained:['Complaint','red','!'],
 suppressed:['Suppressed','slate','⊘'],skipped:['Skipped','slate','–'],cancelled:['Cancelled','slate','–'],
 uncertain:['Uncertain','amber','!'],draft:['Draft','slate','–']
};
export function resolveEmailStatus(status,openCount=0){
 const key=String(status||'').toLowerCase();
 // Never allow an open to hide a failure, complaint, delay or unknown outcome.
 const normalized=['accepted','sent','delivered','engaged','opened','pixel_open'].includes(key)&&Number(openCount)>0?'opened':key;
 const [label,tone,icon]=states[normalized]||['Unknown','slate','?'];
 return {key:normalized,label,tone,icon};
}
export default function EmailDeliveryStatus({status,openCount=0}){
 const item=resolveEmailStatus(status,openCount);
 return <span className={'ft-email-status ft-email-status--'+item.tone} title={item.key==='accepted'||item.key==='sent'?'Accepted by email provider; delivery not confirmed':item.key==='opened'?'Email open detected; not proof of reading':undefined}><span aria-hidden="true">{item.icon}</span> {item.label}</span>;
}
