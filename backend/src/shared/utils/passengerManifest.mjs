// Display recorded airline fare categories; never infer a historical seating choice.
export function fareRole(p = {}) {
  const role = String(p.role ?? p.passengerType ?? p.passenger_type ?? '').trim().toLowerCase();
  return ({adt:'adult',adult:'adult',chd:'child',child:'child',inf:'infant',infant:'infant'})[role] || 'unknown';
}
export function infantTravelType(p = {}) {
  if (fareRole(p) !== 'infant') return null;
  const type = String(p.infantType ?? p.infant_type ?? '').trim().toUpperCase();
  return ['ON_LAP','IN_SEAT'].includes(type) ? type : null;
}
export function passengerLabel(p = {}) {
  const role = fareRole(p);
  if (role === 'adult') return 'Adult (ADT)';
  if (role === 'child') return 'Child (CHD)';
  if (role === 'infant') {
    const type = infantTravelType(p);
    return type === 'ON_LAP' ? 'Infant on Lap (INF)' : type === 'IN_SEAT' ? 'Infant in Seat (INF)' : 'Infant (seat type not recorded)';
  }
  return 'Category not recorded';
}
export function passengerManifest(source = []) {
  const candidates = Array.isArray(source) ? [source] : [source?.travellers,source?.passengers,source?.traveller_details];
  let rows = [];
  for (let candidate of candidates) {
    if (typeof candidate === 'string') { try { candidate = JSON.parse(candidate); } catch { continue; } }
    if (Array.isArray(candidate) && candidate.length) { rows = candidate; break; }
  }
  const groups = [
    {key:'adult',label:'Adults',rows:[]}, {key:'child',label:'Children',rows:[]},
    {key:'lap',label:'Infants on Lap',rows:[]}, {key:'seat',label:'Infants in Seat',rows:[]},
    {key:'infantUnknown',label:'Infants - seat type not recorded',rows:[]},
    {key:'unknown',label:'Category not recorded',rows:[]}
  ];
  rows.forEach((p,index) => {
    if (!p || typeof p !== 'object') p = {};
    const role = fareRole(p), type = infantTravelType(p);
    const key = role === 'infant' ? (type === 'ON_LAP' ? 'lap' : type === 'IN_SEAT' ? 'seat' : 'infantUnknown') : role;
    const name = [p.firstName ?? p.first_name,p.middleName ?? p.middle_name,p.lastName ?? p.last_name].map(x=>String(x??'').trim()).filter(Boolean).join(' ') || String(p.fullName ?? p.full_name ?? '').trim() || 'Passenger ' + (index+1);
    groups.find(g=>g.key===key).rows.push({name,label:passengerLabel(p),index,primary:p.isPrimary===true||p.is_primary===true});
  });
  const count = key => groups.find(g=>g.key===key).rows.length;
  const adults=count('adult'),children=count('child'),lap=count('lap'),seat=count('seat'),infantUnknown=count('infantUnknown'),unknown=count('unknown');
  const total=rows.length, occupiedSeats=infantUnknown||unknown ? null : adults+children+seat;
  const summary = total ? [adults+' Adult'+(adults===1?'':'s'),children+' '+(children===1?'Child':'Children'),lap+' Infant'+(lap===1?'':'s')+' on Lap',seat+' Infant'+(seat===1?'':'s')+' in Seat',...(infantUnknown?[infantUnknown+' infant seat type unknown']:[]),...(unknown?[unknown+' unclassified']:[])].join(' · ') : 'Passenger details not recorded';
  return {groups:groups.filter(g=>g.rows.length),total,adults,children,lap,seat,infantUnknown,unknown,occupiedSeats,summary};
}
export function manifestText(source) {
  const m=passengerManifest(source);
  return [m.summary,...(m.total?[m.total+' traveler(s)'+(m.occupiedSeats===null?'': ' · '+m.occupiedSeats+' occupied seat(s)')]:[]),...m.groups.flatMap(g=>[g.label+':',...g.rows.map(p=>'  '+p.name+' - '+p.label)])].join('\n');
}
export function lapInfantError(source) {
  const m=passengerManifest(source);
  return m.lap>m.adults ? 'Each infant on lap requires an accompanying eligible adult. There are more lap infants than adult passengers; choose a separate seat or add an eligible adult.' : '';
}
