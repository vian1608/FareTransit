// Optional real-browser test. Use pinned test dependencies outside production:
// npm install --prefix /tmp/ft-browser @sparticuz/chromium@131.0.1 puppeteer-core@23.11.1
// FT_BROWSER_MODULES=/tmp/ft-browser/node_modules node --test backend/tests/change-checkbox-mobile.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {makeRecord,reviewData} from './fixtures/change-v5.mjs';
import {evidence} from '../src/modules/backoffice/change-authorization.mjs';
const modules=process.env.FT_BROWSER_MODULES;
test('390px mobile review: unchecked declarations and disabled button, incomplete rejection, signed consent only then checkout', {skip:!modules,timeout:90000},async()=>{
 const require=createRequire(modules+'/package.json'),puppeteer=require('puppeteer-core'),chromium=require('@sparticuz/chromium');
 const record=makeRecord(),pageHtml=fs.readFileSync(new URL('../../frontend/public/change-review.html',import.meta.url),'utf8');
 let accepted,submissions=0,views=0;const server=http.createServer(async(req,res)=>{
  if(req.url==='/change-review.html'){res.setHeader('Content-Type','text/html');return res.end(pageHtml)}
  if(req.url==='/api/backoffice/flight-change-response'){
   let s='';for await(const b of req)s+=b;const body=JSON.parse(s);
   res.setHeader('Content-Type','application/json');
   if(body.action==='view'){views++;return res.end(JSON.stringify({success:true,data:reviewData(record)}))}
   submissions++;try{accepted=evidence(record,body);return res.end(JSON.stringify({success:true,data:{reference:record.id,at:accepted.at,checkout:record.quote.checkout}}))}
   catch(e){return res.end(JSON.stringify({success:false,error:{message:e.message}}))}
  }
  res.statusCode=404;res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
  const page=await browser.newPage();
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const target='http://127.0.0.1:'+server.address().port+'/change-review.html#'+'a'.repeat(64);
  await page.goto(target);await page.waitForSelector('input[type=checkbox]');
  const inspect=()=>page.evaluate(()=>({checks:[...document.querySelectorAll('input[type=checkbox]')].map(c=>c.checked),disabled:document.querySelector('button[type=submit]').disabled,overflow:document.documentElement.scrollWidth>window.innerWidth,button:document.querySelector('button[type=submit]').textContent,error:document.querySelector('.form-error').textContent}));
  let s=await inspect();assert.deepEqual(s.checks,[false,false,false,false,false]);assert.ok(s.disabled);assert.equal(s.overflow,false);assert.equal(s.button,'Authorize Payment of USD 1,573.78');assert.match(s.error,/Please review and accept all required/);
  assert.equal(views,1);assert.equal(submissions,0);
  const boxes=await page.$$('input[type=checkbox]');
  const signature=await page.$('input.signature');await signature.type('Sample Traveler');
  for(let i=0;i<4;i++)await boxes[i].click();
  s=await inspect();assert.ok(s.disabled);assert.match(s.error,/Please review and accept all required/);assert.equal(submissions,0);
  await boxes[4].click();s=await inspect();assert.equal(s.disabled,false);
  await boxes[2].click();assert.ok((await inspect()).disabled);await boxes[2].click();
  if(process.env.FT_MOBILE_SCREENSHOT){await page.evaluate(()=>document.querySelector('.authorization-card').scrollIntoView());await page.screenshot({path:process.env.FT_MOBILE_SCREENSHOT});}
  await page.click('button[type=submit]');await page.waitForSelector('.success-card');
  assert.equal(submissions,1);assert.equal(accepted.checkboxAcceptances.length,5);assert.ok(accepted.checkboxAcceptances.every(v=>v.accepted));
  assert.equal((await page.$$('form')).length,0);
  assert.equal(await page.$eval('a.primary',a=>a.href),record.quote.checkout);
  // Never open the simulated checkout link.
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
});
