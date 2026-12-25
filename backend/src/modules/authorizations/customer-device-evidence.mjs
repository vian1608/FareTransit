import {isIP} from 'node:net';

// This is supporting evidence, never an authentication or identity signal.
// Trust forwarded client-IP headers only inside the Vercel function runtime,
// where Vercel replaces forwarding headers at its edge.
const clean = value => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 512) : '';

export const missingDeviceEvidence = 'Not captured at the time of authorization.';

export function publicClientIp(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes(',')) return null;
  const rawIp = raw.trim();
  const ip = rawIp.startsWith('::ffff:') && isIP(rawIp.slice(7)) === 4 ? rawIp.slice(7) : rawIp;
  const family = isIP(ip);
  if (!family) return null;
  if (family === 4) {
    const [a,b,c] = ip.split('.').map(Number);
    if (a===0 || a===10 || a===127 || a>=224 ||
      (a===100 && b>=64 && b<=127) ||
      (a===169 && b===254) || (a===172 && b>=16 && b<=31) ||
      (a===192 && (b===168 || (b===0 && (c===0 || c===2)))) ||
      (a===198 && (b===18 || b===19 || (b===51 && c===100))) ||
      (a===203 && b===0 && c===113)) return null;
  } else {
    const v = ip.toLowerCase();
    const first = parseInt(v.split(':')[0] || '0',16);
    if (v==='::' || v==='::1' || first<0x2000 || first>=0x4000 ||
      v.startsWith('2001:db8:') || v==='2001:db8') return null;
  }
  return ip;
}

export function parseDevice(userAgent) {
  const ua = clean(userAgent);
  const found = [
    ['Microsoft Edge', /(?:Edg|EdgA|EdgiOS)\/([\d.]+)/i],
    ['Opera', /(?:OPR|Opera)\/([\d.]+)/i],
    ['Samsung Internet', /SamsungBrowser\/([\d.]+)/i],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/i],
    ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/i],
    ['Safari', /Version\/([\d.]+).*Safari/i],
  ].find(([,regex])=>regex.test(ua));
  const browser = found ? found[0]+' '+ua.match(found[1])[1] : 'Not identifiable';
  let os = 'Not identifiable';
  const osMatchers = [
    ['Android', /Android\s+([\d.]+)/i],
    ['iOS', /(?:iPhone|iPad|iPod).*?OS\s+([\d_]+)/i],
    ['Windows', /Windows NT\s+([\d.]+)/i],
    ['macOS', /Mac OS X\s+([\d_.]+)/i],
    ['ChromeOS', /CrOS\s+[^ ]+\s+([\d.]+)/i],
  ];
  for (const [name,regex] of osMatchers) {
    const match=ua.match(regex);
    if(match){os=name+' '+match[1].replaceAll('_','.'); break;}
  }
  if(os==='Not identifiable' && /Linux/i.test(ua))os='Linux (version unknown)';
  const deviceType = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? 'Tablet' :
    /iPhone|iPod|Mobile|Android/i.test(ua) ? 'Mobile' :
    /Windows|Macintosh|CrOS|X11|Linux/i.test(ua) ? 'Desktop' : 'Not identifiable';
  return {browser, operatingSystem:os, deviceType};
}

export function captureCustomerDeviceEvidence(req, enabled = process.env.FT_CHANGE_DEVICE_EVIDENCE === 'true') {
  if (!enabled) return null;
  const headers=req?.headers || {};
  const vercelRuntime=process.env.VERCEL==='1' || Boolean(process.env.VERCEL_ENV);
  const candidate=vercelRuntime
    ? headers['x-vercel-forwarded-for'] || headers['x-forwarded-for']
    : req?.socket?.remoteAddress;
  const ip=publicClientIp(candidate);
  const userAgent=clean(headers['user-agent']);
  return {
    ip,
    ...parseDevice(userAgent),
    userAgent: userAgent || null,
    ipSource: ip ? (vercelRuntime ? 'vercel-edge' : 'direct-socket') : 'not-captured',
  };
}
