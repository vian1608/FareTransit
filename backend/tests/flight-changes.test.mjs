import test from 'node:test';
import assert from 'node:assert/strict';
import {quote} from '../src/modules/backoffice/flight-quote.mjs';
const b={status:'TICKETED',updated_at:'2026-01-01'},p=[{id:1},{id:2}],s=[{id:1,departure_at_utc:'2020-01-01'},{id:2,departure_at_utc:'2099-01-01'},{id:3}];
const x={ids:[1],legs:[{id:2,proposed:'new flight'}],fees:['0.10','0.20','0','0'],method:'link',link:'https://collectcheckout.com/r/abcdef',verified:true,terms:'conditions',merchant:'agency',eligibility:'verified',reason:'return'};
const run=y=>quote(b,p,s,{...x,...y});
test('return only, one passenger, preserve original',()=>{const before=JSON.stringify([b,p,s]);const q=run();assert.equal(q.total,30);assert.deepEqual(q.passengers,[p[0]]);assert.equal(q.changes[0].id,2);assert.equal(JSON.stringify([b,p,s]),before)});
for(const [name,input] of Object.entries({past:{legs:[{id:1}]},unknown:{legs:[{id:3}]},other:{ids:[8]},repeat:{ids:[1,1]},empty:{legs:[]},unsafe:{link:'https://example.org'},unverified:{verified:false},negative:{fees:['-1','0','0','0']},invalid:{method:'waiver'}}))test(name,()=>assert.throws(()=>run(input)));
test('free change',()=>assert.equal(run({fees:Array(4).fill('0'),method:'waiver'}).checkout,null));
