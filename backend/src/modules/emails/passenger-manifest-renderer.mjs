import { passengerManifest, manifestText } from '../../shared/utils/passengerManifest.mjs';
const escape = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function renderPassengerManifestHtml(source) {
  const m=passengerManifest(source);
  return '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin:16px 0;font-family:Arial,sans-serif;font-size:13px;color:#334155;"><strong style="color:#8b1236;">Passenger details</strong><p style="margin:8px 0;">'+escape(m.summary)+'</p>'+ (m.total?'<p style="margin:8px 0;">'+m.total+' traveler(s)'+(m.occupiedSeats===null?'':' · '+m.occupiedSeats+' occupied seat(s)')+'</p>':'')+m.groups.map(g=>'<div style="margin-top:10px;font-weight:700;color:#1e3a5f;">'+escape(g.label)+' ('+g.rows.length+')</div><table role="presentation" width="100%" style="border-collapse:collapse;">'+g.rows.map(p=>'<tr><td style="padding:5px 0;border-bottom:1px solid #f1f5f9;overflow-wrap:anywhere;">'+escape(p.name)+'</td><td align="right" style="padding:5px 0;border-bottom:1px solid #f1f5f9;">'+escape(p.label)+'</td></tr>').join('')+'</table>').join('')+'</div>';
}
export const renderPassengerManifestText = manifestText;
export function appendPassengerManifest(html,source) {
  const section=renderPassengerManifestHtml(source);
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, section+'</body>') : html+section;
}
