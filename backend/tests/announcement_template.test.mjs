import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAnnouncement,announcementTemplate} from '../src/modules/admin/admin.announcement-template.mjs';
const input={id:'11111111-1111-4111-8111-111111111111',title:'Support number update',kind:'support',audience:'previous',subject:'New phone number',body:'Contact **+1 (800) 952-3332**\n<script>alert(1)</script>'};
test('announcements use branded and escaped template with per-recipient opt-out',()=>{
 const c=normalizeAnnouncement(input),{template,headers}=announcementTemplate(c,input.id);
 assert.match(template.html,/FareTransit Customer Care Team/);
 assert.match(template.html,/\+1 \(800\) 952-3332/);
 assert.ok(!template.html.includes('<script>'));
 assert.match(template.html,/Unsubscribe from FareTransit announcements/);
 assert.equal(headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click');
 assert.ok(headers['List-Unsubscribe'].includes(input.id));
});
test('promotion requires verified postal address; malformed inputs rejected',()=>{
 assert.throws(()=>normalizeAnnouncement({...input,kind:'promotion'}));
 const c=normalizeAnnouncement({...input,kind:'promotion',postalAddress:'123 Test Street, Test City, NY 12345'});
 assert.match(announcementTemplate(c,input.id).template.text,/123 Test Street/);
 for(const key of ['id','kind','audience','subject','title','body'])assert.throws(()=>normalizeAnnouncement({...input,[key]:''}));
});
