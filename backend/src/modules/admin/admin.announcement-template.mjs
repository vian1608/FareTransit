import {normalizeManualEmail,manualTemplate,uuid} from './admin.manual-email-template.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function normalizeAnnouncement(input){
 const d=normalizeManualEmail({...input,email:'preview@example.test'});
 const title=String(input?.title||'').trim(),kind=input?.kind,audience=input?.audience;
 const postalAddress=String(input?.postalAddress||'').trim();
 if(!uuid.test(input?.id||'')||!title||title.length>120||!['support','promotion','operational'].includes(kind)||!['previous','ticketed','all_crm'].includes(audience))throw Error('Enter a campaign title, type and audience.');
 if(kind==='promotion'&&(postalAddress.length<12||postalAddress.length>500))throw Error('Enter your verified business mailing address for promotions.');
 return {id:input.id,title,kind,audience,subject:d.subject,body:d.body,postalAddress:kind==='promotion'?postalAddress:null};
}
export function announcementTemplate(c,token){
 const url='https://www.faretransit.com/api/announcement-unsubscribe/'+(uuid.test(token||'')?token:'preview');
 const t=manualTemplate({subject:c.subject,body:c.body});
 const footer=(c.kind==='promotion'?'<p>Promotional message from FareTransit<br>'+esc(c.postal_address||c.postalAddress)+'</p>':'')+'<p><a style="color:#8b1236" href="'+url+'">Unsubscribe from FareTransit announcements</a></p>';
 return {template:{...t,html:t.html.replace('</body>','<div style="text-align:center;font:12px Arial;color:#637187;padding:12px">'+footer+'</div></body>'),text:t.text+'\n\n'+(c.kind==='promotion'?'Promotional message from FareTransit\n'+(c.postal_address||c.postalAddress)+'\n':'')+'Unsubscribe from announcements: '+url},headers:{'List-Unsubscribe':'<'+url+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}};
}
