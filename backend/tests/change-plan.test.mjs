import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize,plan,build,parseBlock} from '../src/modules/backoffice/change-plan.mjs';
const old=normalize([['BOS','ATL','06:45','09:53'],['ATL','MBJ','11:20','14:00'],['MBJ','BOS','16:15','20:30']].map(([departure_airport,arrival_airport,departure_time_str,arrival_time_str],id)=>({id,leg:id===2?'return':'outbound',departure_date:id===2?'2099-12-30':'2020-12-21',arrival_date:id===2?'2099-12-30':'2020-12-21',departure_airport,arrival_airport,departure_time_str,arrival_time_str})));
const x={groups:['Inbound'],commands:{Inbound:'SS DL 111 Y 29DEC2099 MBJ ATL 0900 1215 BAG=1PC\nSS DL 222 Y 29DEC2099 ATL BOS 1400 1645 CABIN=ECONOMY'},ids:[1],verified:true,amount:'100.10',agency:'12.05',method:'link',link:'https://collectcheckout.com/r/example',terms:'terms',subject:'change',intro:'hello',note:'travel'};
const make=y=>build({status:'TICKETED',updated_at:'today',confirmation_code:'TEST'},[{id:1,name:'One'},{id:2,name:'Two'}],old,{...x,...y});
test('legacy outbound remains intact with replacement inbound connection',()=>{const q=make();assert.equal(q.original.length,3);assert.equal(q.revised.length,4);assert.match(q.revised[3],/1h 45m/);assert.match(q.revised[2],/1PC/);assert.equal(q.passengers.length,1);assert.equal(q.cents[0],8805);assert(!q.summary.join('').includes('collectcheckout'))});
test('past outbound locked',()=>assert.throws(()=>make({groups:['Outbound'],commands:{Outbound:x.commands.Inbound}}),/Past/));
test('no charge',()=>assert.equal(make({amount:'0',agency:''}).method,'waiver'));
test('saved payment',()=>assert.equal(make({method:'saved'}).checkout,null));
test('invalid fee',()=>assert.throws(()=>make({agency:111})));
test('overnight',()=>assert.match(parseBlock('SS DL 111 Y 29DEC2099 JFK LHR 2215 1030 +1')[0].label,/2099-12-30/));
test('invalid connection',()=>assert.throws(()=>parseBlock(x.commands.Inbound.replace('ATL BOS','JFK BOS'))));
test('bad line rejected',()=>assert.throws(()=>parseBlock(x.commands.Inbound+'\nabc')));
test('round trip, one way and multi city',()=>{
 const cmds=['SS DL 123 Y 25DEC2099 BOS ATL 0645 0953','SS DL 111 Y 26DEC2099 ATL BOS 1000 1300','SS DL 777 Y 27DEC2099 BOS JFK 1200 1320'];
 for(const groups of [['Outbound'],['Outbound','Inbound'],['Journey 1','Journey 2','Journey 3']]){
 const legs=groups.map((group,id)=>({group,id,start:Date.parse('2099-01-01')}));
 assert.equal(plan(legs,{groups,commands:Object.fromEntries(groups.map((g,i)=>[g,cmds[i]]))}).targets.length,groups.length)}
});
