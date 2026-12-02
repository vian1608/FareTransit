// Local assets in frontend/public/assets/airlines. Keep this list aligned with the bundled PNG files.
const available = new Set(["3u","5j","6e","9c","a3","aa","ac","ad","af","ai","ak","am","ar","as","at","av","ay","az","b6","ba","bg","br","bt","ca","ci","cm","cx","cz","d7","dl","dy","ei","ek","et","ey","f9","fd","fi","fr","fz","g3","g9","ga","gf","ha","ho","hu","hx","ib","jl","jq","ju","ke","kl","kq","ku","la","lh","lo","lx","ly","me","mf","mh","ms","mu","nh","nk","nz","os","oz","pc","pk","pr","qf","qr","qz","rj","ro","sa","sc","sk","sn","sq","su","sv","tg","tk","tp","tr","u2","ua","ul","uo","ux","va","vb","vn","vs","vy","w6","wn","ws","wy","xq","y4","zh"]);
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
export function emailAirlineLogoUrl(carrierCode) {
  const code = String(carrierCode || '').trim().toLowerCase();
  if (!available.has(code)) return '';
  return `https://www.faretransit.com/assets/airlines/${code}.png${code === 'wn' ? '?v=heart-2026-12' : ''}`;
}
export function emailAirlineLogoCell(carrierCode, airlineName) {
  const code = String(carrierCode || '').trim().toLowerCase();
  if (!available.has(code)) return '';
  return `<td width="56" style="width:56px;padding-right:10px;vertical-align:middle;"><img src="${emailAirlineLogoUrl(code)}" alt="${escape(airlineName || code.toUpperCase())} logo" width="46" height="34" style="display:block;width:46px;height:34px;object-fit:contain;border:0;" /></td>`;
}
