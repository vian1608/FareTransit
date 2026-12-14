import env from '../../config/env.mjs';
import {createHash} from 'node:crypto';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizeManualEmail(input){
 const email=typeof input?.email==='string'?input.email.trim().toLowerCase():'';
 const subject=typeof input?.subject==='string'?input.subject.trim():'';
 const body=typeof input?.body==='string'?input.body.replace(/\r\n?/g,'\n').trim():'';
 if(email.length>254||!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email))throw Error('Enter one valid passenger email address.');
 if(!subject||subject.length>200||/[\u0000-\u001f\u007f]/.test(subject))throw Error('Enter a subject of up to 200 characters without line breaks.');
 if(!body||body.length>12000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body))throw Error('Enter a message of up to 12,000 characters.');
 return {email,subject,body};
}
const inline=s=>String(s).split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g).map(token=>{
 if(/^\*\*[^*\n]+\*\*$/.test(token))return '<strong>'+esc(token.slice(2,-2))+'</strong>';
 if(/^\*[^*\n]+\*$/.test(token))return '<em>'+esc(token.slice(1,-1))+'</em>';
 const m=/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
 if(m){try{const url=new URL(m[2]);if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return '<a href="'+esc(url.href)+'" style="color:#8b1236">'+esc(m[1])+'</a>';}catch{}}
 return esc(token);
}).join('');
export function messageHtml(body){
 let list='',html='';
 const close=()=>{if(list){html+='</'+list+'>';list='';}};
 for(const line of body.split('\n')){
  const m=/^\s*(?:([-*])|(\d+\.))\s+(.+)$/.exec(line);
  if(m){const tag=m[2]?'ol':'ul';if(tag!==list){close();list=tag;html+='<'+tag+' style="padding-left:24px;margin:8px 0 16px">';}html+='<li style="margin:4px 0">'+inline(m[3])+'</li>';}
  else {close();if(line.trim())html+='<p style="margin:0 0 12px;overflow-wrap:anywhere">'+inline(line)+'</p>';}
 }
 close();return html;
}
export function manualKey(requestId){if(!uuid.test(String(requestId||'')))throw Error('Invalid request ID.');return 'ft-manual-'+createHash('sha256').update(requestId.toLowerCase()).digest('hex');}
export function manualTemplate(d){
 const phone=env.supportPhoneDisplay,href=env.supportPhoneHref;
 const notice='We use email open detection for customer-service follow-up. Images may be blocked by your email settings.';
 const text=[d.body,'Warm regards,\nFareTransit Customer Care Team','Need assistance? Call '+phone+' or email support@faretransit.com.','https://www.faretransit.com',notice].join('\n\n');
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f4f6fa;color:#23334b;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa"><tr><td align="center" style="padding:24px 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#fff;border:1px solid #dce3ec;border-radius:14px"><tr><td align="center" style="padding:24px;color:#8b1236;font-size:27px;font-weight:bold"><img src="https://www.faretransit.com/favicon.png" width="34" height="34" alt="" style="vertical-align:middle"> FareTransit<br><span style="font-size:12px;font-weight:normal;color:#637187">Your journey. Our priority.</span></td></tr><tr><td bgcolor="#12345b" align="center" style="padding:26px 24px;background:#12345b;color:#fff;font-size:23px;font-weight:bold;overflow-wrap:anywhere">'+esc(d.subject)+'</td></tr><tr><td style="padding:26px 24px;line-height:1.65;font-size:15px">'+messageHtml(d.body)+'<p style="margin:24px 0">Warm regards,<br><strong>FareTransit Customer Care Team</strong></p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f5fa;border:1px solid #dce3ec;border-radius:10px"><tr><td align="center" style="padding:20px 14px"><strong style="font-size:19px;color:#12345b">We are here to assist you.</strong><p style="margin:10px 0"><a href="'+esc(href)+'" style="font-size:23px;font-weight:bold;color:#12345b;text-decoration:none">'+esc(phone)+'</a></p><p><a href="'+esc(href)+'" style="display:inline-block;background:#8b1236;color:#fff;padding:12px 22px;border-radius:7px;text-decoration:none;font-weight:bold">Call Us Now</a></p><a href="mailto:support@faretransit.com" style="color:#12345b">support@faretransit.com</a></td></tr></table></td></tr><tr><td bgcolor="#12345b" align="center" style="padding:22px;background:#12345b;color:#fff;font-size:12px;line-height:1.6"><strong style="font-size:15px">FareTransit</strong><br><a href="https://www.faretransit.com" style="color:#dbeafe">www.faretransit.com</a><br><a href="'+esc(href)+'" style="color:#dbeafe">'+esc(phone)+'</a><p style="font-size:10px;color:#cbd5e1">'+esc(notice)+'</p></td></tr></table></td></tr></table></body></html>';
 return {subject:d.subject,text,html};
}
