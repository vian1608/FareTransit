const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const pages = require('../src/shared/data/seoPages.json');
const content = require('../src/shared/data/seoContent.json');
const sitemap = read('public/sitemap.xml');
const app = read('src/app/App.js');
const guard = read('src/shared/components/SeoRouteGuard.js');
const prerender = read('scripts/prerender-seo-hubs.js');
const valid = new Set(pages.map(p => p.path));
assert.equal(valid.size, pages.length);
assert.equal(pages.length, Object.keys(content).length);
const existing = new Set([...sitemap.matchAll(/<loc>https:\/\/www\.faretransit\.com([^<]+)<\/loc>/g)].map(m => m[1]));
for (const p of pages) {
  assert.match(p.path, /^\/(?:flights\/from-[a-z-]+|airlines|baggage(?:\/[a-z-]+)?|fare-types(?:\/[a-z-]+)?|guides(?:\/[a-z-]+)?|about|how-it-works|editorial-policy|fees-and-disclosures)$/);
  assert.ok(p.title && p.description && p.pageName && content[p.path]?.sections?.length);
  assert.equal(sitemap.split('<loc>https://www.faretransit.com' + p.path + '</loc>').length, 2);
  const c = content[p.path];
  const links = [...c.sections.flatMap(s => s.links || []), ...(c.relatedLinks || []), ...(c.cta ? [c.cta] : [])];
  for (const link of links) assert.ok(existing.has(link.to), 'Unpublished editorial link: ' + link.to);
}
assert.ok(!valid.has('/flights'));
assert.ok(app.includes('editorialPages.map') && app.includes('path="/" element={<TravelHomePage />}') && app.includes('path="/flights" element={<Home />}'));
assert.ok(guard.includes('...EDITORIAL_BY_PATH.keys()') && guard.includes('VALID_HOTEL_PATHS') && guard.includes('VALID_AIRPORT_PATHS'));
assert.ok(prerender.includes('...editorialPages') && prerender.includes('data-seo-editorial-prerender') && prerender.includes('page.deltaCallLanding') && prerender.includes('page.paidCallLanding'));
console.log('Editorial SEO contract passed for ' + pages.length + ' pages.');
