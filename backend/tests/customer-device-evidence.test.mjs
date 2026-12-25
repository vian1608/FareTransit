import test from 'node:test';
import assert from 'node:assert/strict';
import {captureCustomerDeviceEvidence, publicClientIp, parseDevice} from '../src/modules/authorizations/customer-device-evidence.mjs';

test('IPv4, IPv6 and mapped public addresses; reject local, private, reserved and injection',()=>{
  for(const v of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111','2001:4860:4860::8888'])
    assert.equal(publicClientIp(v),v);
  assert.equal(publicClientIp('::ffff:8.8.8.8'),'8.8.8.8');
  for(const v of ['198.51.100.23','203.0.113.10','192.0.2.1','192.168.1.7','10.20.30.40',
    '172.16.0.2','127.0.0.1','::1','fe80::1','fd00::1','2001:db8::1',
    '8.8.8.8, 1.2.3.4','spoofed',null,'']) assert.equal(publicClientIp(v),null,String(v));
});

test('trusted Vercel edge IP wins over unverified forwarding; without Vercel use socket only',()=>{
  const was=process.env.VERCEL, wasEnv=process.env.VERCEL_ENV;
  try {
    process.env.VERCEL='1';delete process.env.VERCEL_ENV;
    const headers={'x-vercel-forwarded-for':'8.8.8.8','x-forwarded-for':'1.2.3.4',
      'user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1'};
    const data=captureCustomerDeviceEvidence({headers,socket:{remoteAddress:'127.0.0.1'}},true);
    assert.equal(data.ip,'8.8.8.8');assert.equal(data.ipSource,'vercel-edge');
    assert.equal(data.browser,'Safari 17.6');assert.equal(data.operatingSystem,'iOS 17.6');assert.equal(data.deviceType,'Mobile');
    assert.equal(captureCustomerDeviceEvidence({headers},false),null);
    assert.equal(captureCustomerDeviceEvidence({headers:{'x-vercel-forwarded-for':'1.1.1.1, 2.2.2.2'}},true).ip,null);
    delete process.env.VERCEL;
    const noTrust=captureCustomerDeviceEvidence({headers,socket:{remoteAddress:'2606:4700:4700::1111'}},true);
    assert.equal(noTrust.ip,'2606:4700:4700::1111');assert.equal(noTrust.ipSource,'direct-socket');
    assert.equal(captureCustomerDeviceEvidence({headers,socket:{remoteAddress:'127.0.0.1'}},true).ip,null);
  } finally {
    if(was===undefined)delete process.env.VERCEL;else process.env.VERCEL=was;
    if(wasEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=wasEnv;
  }
});

test('browser version, operating system, device inference and unknown metadata',()=>{
  assert.deepEqual(parseDevice(''),{browser:'Not identifiable',operatingSystem:'Not identifiable',deviceType:'Not identifiable'});
  const edge=parseDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/127.0.0.0 Safari/537.36 Edg/127.0.2651.86');
  assert.equal(edge.browser,'Microsoft Edge 127.0.2651.86');
  assert.equal(edge.operatingSystem,'Windows 10.0');
  assert.equal(edge.deviceType,'Desktop');
  assert.equal(parseDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/122.0.0.0 Mobile Safari/537.36').deviceType,'Mobile');
});

test('booking and flight-change acceptance paths persist metadata only in the new frozen consent',async()=>{
  const {readFileSync}=await import('node:fs');
  const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
  const booking=read('../src/modules/authorizations/passenger-authorization.service.mjs');
  const bookingController=read('../src/modules/authorizations/passenger-authorization.controller.mjs');
  const flight=read('../src/modules/backoffice/flight-changes.mjs');
  const flightConsent=read('../src/modules/backoffice/change-authorization.mjs');
  const addon=read('../src/modules/addons/trip-addon-evidence-hardening.mjs');
  assert.match(booking,/device_evidence:\s*\{\.\.\.deviceEvidence,\s*capturedAt:\s*consumedAt\}/);
  assert.match(booking,/p_snapshot:\s*authorizationSnapshot/);
  assert.match(bookingController,/captureCustomerDeviceEvidence\(req\)/);
  assert.match(bookingController,/deviceEvidence\s*\n\s*\}/);
  assert.match(flight,/captureCustomerDeviceEvidence\(req\)/);
  assert.match(flightConsent,/deviceEvidence:\s*\{\.\.\.meta\.deviceEvidence,\s*capturedAt:at\}/);
  assert.doesNotMatch(addon,/\.update\(\{\s*authorization_snapshot\s*:/);
  assert.doesNotMatch(addon,/\.update\(\{\s*snapshot_data\s*:/);
});
