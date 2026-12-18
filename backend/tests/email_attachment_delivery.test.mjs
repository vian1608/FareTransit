import test from 'node:test';
import assert from 'node:assert/strict';
import {createServiceEmailDelivery} from '../src/modules/admin/admin.service-email-history.mjs';
import {memoryEmailDb} from './service-email-memory-db.mjs';

const response=()=>({
 body:null,statusCode:200,
 set(){return this;},
 status(code){this.statusCode=code;return this;},
 json(body){this.body=body;return this;}
});
const attachment={filename:'itinerary.pdf',content:Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n').toString('base64')};
const template={subject:'Travel update',text:'Verified itinerary',html:'<html><body>Verified itinerary</body></html>'};
test('outbound Resend request contains validated attachments and metadata is retained without file contents',async()=>{
 const db=memoryEmailDb();let payload=null,calls=0;
 const deliver=createServiceEmailDelivery({getDb:async()=>db,apiKey:()=> 'test-placeholder',fetcher:async(url,options)=>{
  calls++;assert.equal(url,'https://api.resend.com/emails');
  assert.match(options.headers['Idempotency-Key'],/^unit-test-/);
  payload=JSON.parse(options.body);
  return {ok:true,json:async()=>({id:'test-message-id'})};
 }});
 const req={body:{attachments:[attachment]},user:{email:'owner@faretransit.com'}};
 const result=response();
 await deliver(req,result,{kind:'manual',key:'unit-test-attachment',recipient:'traveler@example.com',template,details:{body:'Verified itinerary'},tag:'manual-customer-service'});
 assert.equal(result.body.success,true);
 assert.equal(payload.attachments.length,1);
 assert.equal(payload.attachments[0].filename,attachment.filename);
 assert.equal(payload.attachments[0].content,attachment.content);
 assert.equal(payload.attachments[0].content_type,'application/pdf');
 assert.equal(db.rows[0].details.attachments[0].filename,'itinerary.pdf');
 assert.ok(db.rows[0].details.attachments[0].sha256);
 assert.ok(!JSON.stringify(db.rows[0].details).includes(attachment.content));
 const duplicate=response();
 await deliver(req,duplicate,{kind:'manual',key:'unit-test-attachment',recipient:'traveler@example.com',template,details:{body:'Verified itinerary'},tag:'manual-customer-service'});
 assert.equal(duplicate.body.success,true);
 assert.equal(calls,1);
});
test('attachment validation fails closed before database or provider use',async()=>{
 let readDb=0,send=0;
 const deliver=createServiceEmailDelivery({getDb:async()=>{readDb++;return memoryEmailDb();},apiKey:()=> 'test-placeholder',fetcher:async()=>{send++;return {ok:true,json:async()=>({id:'should-not-send'})};}});
 const result=response();
 await deliver({body:{attachments:[{filename:'payload.exe',content:attachment.content}]}},result,{kind:'manual',key:'unit-test-bad',recipient:'traveler@example.com',template,details:{},tag:'manual-customer-service'});
 assert.equal(result.statusCode,400);
 assert.equal(readDb,0);
 assert.equal(send,0);
});
