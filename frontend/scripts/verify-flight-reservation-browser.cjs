/* Isolated browser QA: synthetic checkout only; no customer, payment or supplier traffic. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');

const moduleRoot = process.env.FLIGHT_BROWSER_TOOLS;
if (!moduleRoot) throw new Error('FLIGHT_BROWSER_TOOLS is required');
const { chromium, firefox, webkit } = require(path.join(moduleRoot, 'playwright'));
const root = process.env.FLIGHT_BROWSER_BUILD_DIR ? path.resolve(process.env.FLIGHT_BROWSER_BUILD_DIR) : path.resolve(__dirname, '../build');
const baseline = process.env.FLIGHT_BROWSER_BASELINE === 'true';
const screenshots = process.env.FLIGHT_BROWSER_SCREENSHOTS_DIR ? path.resolve(process.env.FLIGHT_BROWSER_SCREENSHOTS_DIR) : path.resolve(__dirname, '../flight-qa-screenshots');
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
    let sentBookings=0, patchCount=0, voucherCalls=0, bookedPayload=null;
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    await context.route('**/api/**',route=>{
      const request=route.request();
      if(request.method()==='POST'&&/\/bookings(?:\?|$)/.test(request.url())){
        sentBookings++;
        bookedPayload=JSON.parse(request.postData()||'{}');
        assert.equal(bookedPayload.cardNumber,undefined);
        assert.equal(bookedPayload.cvv,undefined);
        assert.doesNotMatch(request.postData()||'',/4111111111111111|378282246310005|1234/);
        return route.fulfill({status:200,contentType:'application/json',
          body:JSON.stringify({success:true,data:{booking:{id:'00000000-0000-4000-a000-000000000001',confirmation_code:'FT123456',status:'PENDING',payment_status:'PENDING'},
            reservationReadToken:'r_fixture_only_no_ticket'},reservationReadToken:'r_fixture_only_no_ticket'})});
      }
      if(request.method()==='POST'&&request.url().includes('/vouchers/validate')){
        voucherCalls++;
        const body=JSON.parse(request.postData()||'{}');
        assert.equal(body.email,'qa-fixture@example.invalid');
        assert.equal(body.passengerCount,2);
        assert.equal(body.checkoutSessionToken,token);
        assert.ok(Number(body.supplierPrice)>0);
        assert.equal(Number(body.priceBeforeVoucher),548.10);
        return route.fulfill({status:200,contentType:'application/json',
          body:JSON.stringify({success:true,data:{voucherId:'synthetic-test-id',code:body.code,
            priceBeforeVoucher:548.10,appliedDiscount:25,finalPrice:523.10,capped:false}})});
      }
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
    if (baseline) {
      await page.getByRole('heading',{name:'Add New Credit or Debit Card'}).waitFor({timeout:20000});
      for (const width of [375,820,1440]) {
        await page.setViewportSize({width,height:900});
        await fs.mkdir(screenshots,{recursive:true});
        await page.screenshot({path:path.join(screenshots,'before-original-checkout-'+width+'.png'),fullPage:true,animations:'disabled'});
      }
      assert.equal(sentBookings,0,'baseline snapshot must not create a booking');
      console.log(name+' production baseline captured without API writes');
      await context.close();
      return;
    }

    await page.getByRole('heading',{name:'Add New Credit or Debit Card'}).waitFor({timeout:20000});
    const cardInputs=page.locator('#cardNumber,#cvv,#expDate,#nameOnCard');
    assert.equal(await cardInputs.count(),4,'original four card-entry controls must be visible');
    const voucherPanel=page.getByRole('region',{name:'Voucher or coupon'});
    await voucherPanel.waitFor({state:'visible'});
    assert.equal(await page.getByRole('button',{name:'Complete Reservation'}).isDisabled(),true);
    assert.equal(await page.getByText('Payment arranged after confirmation').count(),0);
    for(const width of [320,360,375,390,414,430,768,820,1024,1280,1440,1920]){
      await page.setViewportSize({width,height:900});
      assert.equal(await cardInputs.count(),4,name+' '+width+'px card controls');
      assert.equal(await voucherPanel.isVisible(),true,name+' '+width+'px voucher visibility');
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
      assert.ok(overflow<=1,name+' '+width+'px horizontal overflow: '+overflow);
      if(name==='chromium'&&[375,820,1440].includes(width)){
        await fs.mkdir(screenshots,{recursive:true});
        await page.screenshot({path:path.join(screenshots,'after-restored-checkout-'+width+'.png'),fullPage:true,animations:'disabled'});
      }
    }

    await page.setViewportSize({width:1440,height:900});
    await page.locator('#cardNumber').fill('378282246310005');
    assert.equal(await page.locator('.booking-v3-detected-brand strong').textContent(),'American Express');
    await page.locator('#cvv').fill('1234');
    await page.locator('#expDate').fill('12/30');
    await page.locator('#cardNumber').fill('4111111111111111');
    assert.equal(await page.locator('.booking-v3-detected-brand strong').textContent(),'Visa');
    await page.locator('#cvv').fill('123');

    if(name==='chromium'){
      await voucherPanel.getByRole('textbox',{name:'Voucher code'}).fill('SYNTHETIC25');
      await voucherPanel.getByRole('button',{name:'Apply'}).click();
      await voucherPanel.getByText('$25.00 off').waitFor({timeout:10000});
      assert.equal(voucherCalls,1,'voucher should validate once');
      assert.match(await page.locator('.booking-v3-order-summary__total').innerText(),/523\.10/);
      await page.locator('.ft-optional-flex__check input[type=checkbox]').check();
      assert.match(await page.locator('.booking-v3-order-summary__total').innerText(),/570\.10/);
      await page.locator('.booking-v3-terms input[type=checkbox]').check();
      assert.equal(await page.getByRole('button',{name:'Complete Reservation'}).isEnabled(),true);
      await page.getByRole('button',{name:'Complete Reservation'}).click();
      await page.waitForURL(/\/booking-confirmed\//,{timeout:20000});
      assert.equal(sentBookings,1,'one synthetic booking is sent to mock API');
      assert.equal(bookedPayload.paymentStatus,'PENDING');
      assert.equal(bookedPayload.payment_provider,'manual');
      assert.equal(bookedPayload.cardBrand,'Visa');
      assert.equal(bookedPayload.cardLast4,'1111');
      assert.equal(bookedPayload.voucher_code,'SYNTHETIC25');
      assert.equal(bookedPayload.passengers.length,2);
    } else {
      assert.equal(sentBookings,0,'secondary browser smoke must not submit a booking');
    }
    assert.deepEqual(failures,[],'uncaught page exceptions');
    await context.close();
    console.log(name+' synthetic checkout: PASS (original card UI, inline voucher, responsive widths, mocked APIs)');
  } finally {await browser.close();}
}

async function main(){
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    for(const [name,type] of (baseline ? [['chromium',chromium]] : [['chromium',chromium],['firefox',firefox],['webkit',webkit]])){
      await checkBrowser(name,type,origin);
    }
  }finally{await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
