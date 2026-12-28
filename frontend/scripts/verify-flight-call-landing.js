const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const app = read('frontend/src/app/App.js');
const page = read('frontend/src/features/flights/pages/FlightCallLandingPage.js');
const css = read('frontend/src/features/flights/pages/FlightCallLandingPage.css');
const guard = read('frontend/src/shared/components/SeoRouteGuard.js');
const seo = read('frontend/src/shared/seo/seoConfig.js');
const prerender = read('frontend/scripts/prerender-seo-hubs.js');
const contact = read('frontend/src/shared/constants/supportContact.js');
const layer = read('frontend/src/shared/components/SupportCallLayer.js');
const index = read('frontend/public/index.html');

for (const [source, expected] of [
  [app, '<Route path="/flights/call-now" element={<FlightCallLandingPage />} />'],
  [app, '<Route path="/flights" element={<Home />} />'],
  [app, '<Route path="/flights/delta" element={<DeltaBookingLandingPage />} />'],
  [page, 'href={SUPPORT_PHONE_HREF}'],
  [page, 'data-support-phone-text="true"'],
  [page, 'placement="mobile_sticky"'],
  [page, "Object.prototype.hasOwnProperty.call(AIRLINES, key)"],
  [page, 'FareTransit is an independent travel agency'],
  [page, 'trackEvent(\'flight_call_cta_clicked\''],
  [page, 'to="/flights"'],
  [css, 'var(--ft-cta,'],
  [css, 'env(safe-area-inset-bottom'],
  [css, 'prefers-reduced-motion'],
  [layer, '(?:delta|call-now)'],
  [seo, "'/flights/call-now': {"],
  [guard, "isFlightCallLanding ? 'noindex, follow, noarchive'"],
  [prerender, "path: '/flights/call-now'"],
  [prerender, 'data-flight-call-prerender="true"'],
  [index, 'fareTransitPhoneConversionCallback'],
  [contact, "SUPPORT_PHONE_TEL = '+18009523332'"],
]) assert.ok(source.includes(expected), 'Missing landing contract: ' + expected);

assert.equal((page.match(/<h1\b/g) || []).length, 1, 'Exactly one H1 on the paid flight landing');
assert.ok(!page.includes('trackLeadConversion'), 'Phone clicks are not confirmed call conversions');
assert.ok(!page.includes("gtag('event', 'phone_click'"), 'Global click listener owns phone_click GA4 reporting');
console.log('Flight call landing contract passed.');
