import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {request,start} from '../src/modules/cars/kayak.mjs';

const key=randomUUID();
const track=randomUUID();
const input={track,from:'2099-06-01',to:'2099-06-02',start:'10:00',end:'11:30',currency:'USD',pickup:'JFK'};
const events=[];
const call=(action,b,send)=>request(action,b,{ua:'test',ip:'127.0.0.1'},key,e=>events.push(e),send);
test('airport, city, same and different return',()=>{
  assert.equal(start(input).pickup.location.type,'airport');
  assert.equal(start(input).dropoff.location,undefined);
  assert.equal(start({...input,dropoff:'25588'}).dropoff.location.type,'city');
});
test('invalid location, date, time and duration',()=>{
  for (const changes of [{pickup:'Boston'},{from:'2099-02-29'},{start:'10:10'},{to:input.from,end:'10:00'}])
    assert.throws(()=>start({...input,...changes}),{status:400});
});
test('KAYAK city selection',async()=>{
  const result=await call('locations',{track,term:'New York'},url=>{
    assert.equal(url.pathname,'/api/affiliate/autocomplete/v1/cars');
    return Response.json({results:[{primaryPlaceType:'city',cityId:15830,fullName:'New York, United States'}]});
  });
  assert.equal(result[0].code,'15830');
});
test('poll contract, grouping, exact link and click isolation',async()=>{
  let token;
  const bookingUrl='https://sandbox-en-us.kayakaffiliates.com/in?url=%2Fbook&h=abc';
  for (const status of ['first-phase','second-phase','complete']) {
    const result=await call('poll',token?{track,token}:input,(url,init)=>{
      assert.equal(url.searchParams.get('cluster'),token?'4':null);
      assert.equal(JSON.parse(init.body).searchId,token?'id':undefined);
      assert.equal(JSON.parse(init.body).resultParameters.priceMode,'total');
      return Response.json({status,cluster:'4',searchId:'id',results:status==='first-phase'?[]:
        [{bookingOptions:[{bookingUrl},{bookingUrl:'javascript:void(0)'},{}]}]});
    });
    assert.ok(!JSON.stringify(result).includes(key));
    token=result.token;
    if(token) await assert.rejects(call('poll',{track,token:token+'x'}),{status:410});
    else {
      const options=result.results[0].bookingOptions;
      assert.equal(options[0].bookingUrl,bookingUrl);
      assert.ok(!options[1].bookingUrl && !options[2].bookingUrl);
      await call('click',{track,token:options[0].click});
    }
  }
  assert.deepEqual(events.map(e=>e.action),['search','click']);
});
for(const status of [400,401,403,429]) test('sanitized '+status,async()=>{
  await assert.rejects(call('poll',input,()=>new Response(key,{status})),e=>e.status===status&&!e.message.includes(key));
});
