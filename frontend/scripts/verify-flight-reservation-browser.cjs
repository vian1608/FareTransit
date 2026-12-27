/* Isolated browser QA: synthetic checkout only; no customer, payment or supplier traffic. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');

const moduleRoot = process.env.FLIGHT_BROWSER_TOOLS;
if (!moduleRoot) throw new Error('FLIGHT_BROWSER_TOOLS is required');
const { chromium, firefox, webkit } = require(path.join(moduleRoot, 'playwright'));
const root = path.resolve(__dirname, '../build');
const screenshots = path.resolve(__dirname, '../flight-qa-screenshots');
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'};
const token = 'c_synthetic_fixture_only';
const flight = {
  airline:'American Airlines', flightNumber:'AA 4600',
  departure:{airport:'JFK',date:'2027-01-14',time:'09:55'},
  arrival:{airport:'MIA',date:'2027-01-14',time:'13:30'},
  price:{finalPrice:'274.05',originalApiPrice:'304.50'},
};
const searchParams = {fromCode:'JFK',toCode:'MIA',departureDate:'2027-01-14',adults:2,children:0,infants:0,cabinClass:'Economy'};
const payload = {selectedFlight:flight,searchParams,returnFlight:null,addons:{flexAssist:{selected:false}}};
const draft = {
  flightFingerprint:'AA 4600|2027-01-14|JFK|MIA',
  checkoutToken:token,currentStep:4,paymentPreviousStep:2,
  passengersList:[
    {role:'adult',title:'Mr',firstName:'Alex',lastName:'Test',gender:'male',dateOfBirth:'1992-05-14',nationality:'United States'},
    {role:'adult',title:'Ms',firstName:'Morgan',lastName:'Testing',gender:'female',dateOfBirth:'1996-11-09',nationality:'United States'}
  ],
  primaryContact:{firstName:'Alex',lastName:'Test',email:'qa-fixture@example.invalid',phone:'+12025550123'},
  contactSameAsTraveller:false,specialRequests:{wheelchair:false,mealPreference:'none',seatingPreference:'none',notes:''},
  tripProtection:false,
  billing:{cardholderName:'Alex Test',country:'United States',addressLine1:'123 Sample Street',addressLine2:'',city:'New York',state:'NY',postalCode:'10001'}
};
const server = http.createServer(async (req,res)=>{
  try {
    const url = new URL(req.url,'http://localhost');
    let file = path.resolve(root,'.'+decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root+path.sep)) {res.writeHead(403).end();return;}
    try {if((await fs.stat(file)).isDirectory()) file=path.join(file,'index.html');}
    catch {if(path.extname(file)){res.writeHead(404).end();return;}file=path.join(root,'index.html');}
    let body;
    try{body=await fs.readFile(file);}
    catch{if(path.extname(url.pathname)){res.writeHead(404).end();return;}body=await fs.readFile(path.join(root,'index.html'));}
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}).end(body);
  } catch(error){res.writeHead(500).end(String(error));}
});

async function checkBrowser(name,browserType,origin) {
  const browser=await browserType.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    await context.addInitScript(({token,draft})=>{
      sessionStorage.setItem('checkoutSessionToken',token);
      sessionStorage.setItem('fareTransitBookingDraftV3',JSON.stringify(draft));
      sessionStorage.setItem('ft-support-greeting-seen','1');
    },{token,draft});
    let sentBookings=0, patchCount=0;
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await context.route('**/api/**',route=>{
      const request=route.request();
      if(request.method()==='POST'&&/\/bookings(?:\?|$)/.test(request.url()))sentBookings++;
      if(request.method()==='PATCH'&&/\/journey-sessions\/checkout\//.test(request.url())){
        patchCount++;
        return route.fulfill({status:409,contentType:'application/json',
          body:JSON.stringify({success:false,error:{code:'CHECKOUT_REVISION_CONFLICT',message:'Synthetic stale revision'}})});
      }
      if(request.method()==='GET'&&request.url().includes('/journey-sessions/checkout/')){
        return route.fulfill({status:200,contentType:'application/json',
          body:JSON.stringify({success:true,data:{token,status:'ACTIVE',updatedAt:'2026-12-27T10:00:00.000Z',payload}})});
      }
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{}})});
    });
    const page=await context.newPage();
    const failures=[];
    page.on('pageerror',error=>failures.push('JavaScript error: '+error.message));
    await page.goto(origin+'/booking/'+encodeURIComponent(token),{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Payment arranged after confirmation'}).waitFor({timeout:20000});
    for(const width of [320,360,375,390,414,430,768,820,1024,1280,1440,1920]){
      await page.setViewportSize({width,height:900});
      const hidden=await page.locator('input[autocomplete="cc-number"],input[autocomplete="cc-csc"],input[name="cardNumber"],input[name="cvv"]').count();
      assert.equal(hidden,0,name+' '+width+'px: card inputs must not render');
      assert.equal(await page.getByRole('heading',{name:'Payment arranged after confirmation'}).isVisible(),true);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
      assert.ok(overflow<=1,name+' '+width+'px horizontal overflow: '+overflow);
      assert.equal(await page.getByRole('button',{name:/Submit reservation request/}).isDisabled(),true);
      if(name==='chromium'&&[375,820,1440].includes(width)){
        await fs.mkdir(screenshots,{recursive:true});
        await page.screenshot({path:path.join(screenshots,'synthetic-checkout-'+width+'.png'),fullPage:true,animations:'disabled'});
      }
    }
    if(name==='chromium'){
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('textbox',{name:'Billing contact name'}).fill('Alex Test Updated');
      await page.getByRole('alert').filter({hasText:'another tab or device'}).waitFor({timeout:12000});
      assert.ok(patchCount>0,'synthetic stale revision must produce a checked PATCH response');
    }
    assert.equal(sentBookings,0,'browser smoke must never create a booking');
    assert.deepEqual(failures,[],'uncaught page exceptions');
    await context.close();
    console.log(name+' synthetic checkout: PASS (no card input, 12 viewport widths, no writes)');
  } finally {await browser.close();}
}

async function main(){
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    for(const [name,type] of [['chromium',chromium],['firefox',firefox],['webkit',webkit]]){
      await checkBrowser(name,type,origin);
    }
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
