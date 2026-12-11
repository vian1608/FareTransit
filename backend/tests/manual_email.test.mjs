import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeManualEmail,manualTemplate,manualKey,messageHtml} from '../src/modules/admin/admin.manual-email-template.mjs';
import {sendManualEmail,previewManualEmail} from '../src/modules/admin/admin.manual-email.mjs';
const input={email:' Test@Example.test ',subject:'Schedule update',body:'Dear Passenger,\n\n**Important**\n- First\n- Second\n1. Next\n[Details](https://example.test/info)'};
test('manual template includes fixed branding and safely renders formatting',()=>{
 const d=normalizeManualEmail(input),t=manualTemplate(d);assert.equal(d.email,'test@example.test');assert.equal(t.subject,input.subject);assert.match(t.html,/<strong>Important<\/strong>/);assert.match(t.html,/<ul /);assert.match(t.html,/<ol /);assert.match(t.html,/href="https:\/\/example.test\/info"/);assert.match(t.html,/\+1 \(800\) 952-3332/);assert.match(t.html,/FareTransit Customer Care Team/);assert.match(t.text,/FareTransit Customer Care Team/);
});
test('reject invalid recipient and subject injection, escape hostile markup and links',()=>{
 for(const email of ['','a@b','a@example.test,b@example.test','a@example.test\nbcc:b@example.test'])assert.throws(()=>normalizeManualEmail({...input,email}));
 assert.throws(()=>normalizeManualEmail({...input,subject:'Hello\r\nBcc: x@example.test'}));assert.throws(()=>normalizeManualEmail({...input,body:' '}));const html=messageHtml('<img src=x onerror=alert(1)>\n[bad](javascript:alert(1))');assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));assert.match(html,/&lt;img/);
});
test('request keys stable, invalid ids rejected, previews do not deliver',()=>{
 const id='12345678-1234-1234-1234-123456789abc';assert.equal(manualKey(id),manualKey(id));assert.throws(()=>manualKey('bad'));const r={set(){},status(n){this.code=n;return this;},json(x){return x;}};assert.equal(previewManualEmail({body:input},r).data.recipient,'test@example.test');
});
test('send cannot proceed without explicit recipient confirmation',async()=>{
 let sent=0;const r={set(){},status(n){this.code=n;return this;},json(x){return x;}};await sendManualEmail({body:{...input,requestId:'12345678-1234-1234-1234-123456789abc'}},r,{deliver:()=>sent++});assert.equal(r.code,400);assert.equal(sent,0);
});
