import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
test('authorization previews cannot contain a placeholder customer URL',()=>{
 const renderer=read('../src/modules/emails/email-renderer.service.mjs');
 assert.ok(!renderer.includes('SECURE-LINK-GENERATED-ON-SEND'));
 assert.ok(!renderer.includes('/authorize/pending'));
 assert.ok(renderer.includes('AUTHORIZATION_LINK_REQUIRED'));
 assert.ok(renderer.includes('const token = previewOnly ? null : authContext.token'));
});
test('manual preparation and marking sent require a verified token',()=>{
 const controller=read('../src/modules/admin/admin.controller.mjs');
 const manual=read('../src/modules/admin/admin.email-manual.controller.mjs');
 const routes=read('../src/modules/admin/admin.routes.mjs');
 const modal=read('../../frontend/src/shared/components/admin/AdminEmailPreviewModal.js');
 assert.ok(routes.includes('/prepare-authorization-email'));
 assert.ok(controller.includes('createAuthorizationToken(booking.id)'));
 assert.ok(controller.includes('getAuthorizationByToken(issued.token)'));
 assert.ok(manual.includes('AUTHORIZATION_LINK_REQUIRED'));
 assert.ok(modal.includes('loading || preparing || !previewData || !authorizationReady'));
 assert.ok(modal.includes('Generate Secure Authorization Link'));
});
