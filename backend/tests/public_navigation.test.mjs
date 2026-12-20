import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL('../../frontend/src/'+path+'.js',import.meta.url),'utf8');
test('rail directory links to existing train routes',()=>{
 const app=read('app/App');
 assert.match(app,/path="\/amtrak" element=\{<Navigate to="\/amtrak-assistance"/);
 const links=[...app.matchAll(/<Link to="(\/train-[^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(links).size,4);
 for(const path of links)assert.ok(app.includes('path="'+path+'"'));
});
test('flight recovery and Back fallback avoid invalid bootstrap pages',()=>{
 const search=read('features/flights/pages/SearchResultsPage');
 assert.match(search,/navigate\('\/flights'\).*Start new search/);
 assert.match(search,/href = '\/flights'.*Start new search/);
 const journey=read('features/journey/TokenizedJourneyRoutes');
 assert.match(journey,/href="\/flights">Search flights/);
 assert.doesNotMatch(journey,/navigate\('\/'\)/);
 const back=read('shared/components/CustomerBackButton');
 assert.match(back,/navigate\(-1\)/);
 assert.doesNotMatch(back,/pathname === '\/search'/);
 assert.match(read('features/journey/TokenizedPaymentRoutes'),/href="\/contact"/);
});
test('calendar and shared navigation accessibility',()=>{
 const picker=read('features/flights/components/TravelDatePicker');
 assert.match(picker,/aria-expanded=\{isOpen\}/);
 assert.match(picker,/event.key !== 'Escape'/);
 assert.doesNotMatch(read('shared/components/Header'),/<h1>/);
});
