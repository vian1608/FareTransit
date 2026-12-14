const fs = require('fs');
const path = require('path');

const frontendRoot = path.resolve(__dirname, '..');
const read = relativePath => fs.readFileSync(path.join(frontendRoot, relativePath), 'utf8');
const failures = [];

function requireText(file, text, description) {
  if (!read(file).includes(text)) failures.push(`${file}: ${description}`);
}
function forbidText(file, text, description) {
  if (read(file).includes(text)) failures.push(`${file}: ${description}`);
}

requireText('src/index.js', "const isAdminPath = /^\\/admin(?:\\/|$)/", 'all authenticated /admin paths must enter the unified shell');
forbidText('src/index.js', 'AdminUniversalNav', 'the retired duplicate global admin bar must not be mounted');
requireText('src/features/admin/pages/AdminLoginPage.js', "window.location.assign(safeAdminReturnPath(new URLSearchParams(window.location.search).get('returnTo')));", 'successful login must hand off to the validated admin return path or unified admin home');

const shell = read('src/features/backoffice/BackOfficeShell.js');
[
  ["label: 'Dashboard', href: '/admin'", 'Dashboard'],
  ["label: 'Bookings', href: '/admin/bookings'", 'Bookings'],
  ["label: 'Customers', href: '/admin/customers'", 'Customers'],
  ["label: 'Customer Service', href: '/admin/customer-service'", 'Customer Service'],
  ["label: 'Payments', href: '/admin/payments'", 'Payments'],
  ["label: 'Settings', href: '/admin/settings'", 'Settings']
].forEach(([needle, label]) => { if (!shell.includes(needle)) failures.push(`BackOfficeShell.js: missing primary ${label} destination`); });
const primaryNav = shell.match(/const navItems = \[([\s\S]*?)\n\];/)?.[1] || '';
if ((primaryNav.match(/label:\s*'/g) || []).length !== 6) failures.push('BackOfficeShell.js: permanent sidebar must contain exactly six primary destinations');
if (!shell.includes("title: 'E-Ticket Generator', href: '/admin/customer-service/e-ticket'") || !shell.includes("title: 'Feedback Email', href: '/admin/customer-service/feedback-email'")) failures.push('BackOfficeShell.js: Customer Service must contain both tools');
if (!shell.includes("title: 'Refund Email', href: '/admin/customer-service/refund-email'")) failures.push('BackOfficeShell.js: Customer Service must include Refund Email');
if (!shell.includes('<NavLink to="/admin" end className="backoffice-brand"')) failures.push('BackOfficeShell.js: FareTransit brand must link to /admin');
if (shell.includes('THE FINAL SEAT')) failures.push('BackOfficeShell.js: legacy THE FINAL SEAT branding must not appear in FareTransit Admin');
if (!shell.includes("navigate('/admin/bookings/new')")) failures.push('BackOfficeShell.js: New Booking must remain a top-level action');

const routerFile = 'src/features/backoffice/BackOfficeRouter.js';
[
  '<Route path="/admin"',
  '<Route path="/admin/bookings"',
  '<Route path="/admin/customers"',
  '<Route path="/admin/customer-service/feedback-email"',
  '<Route path="/admin/customer-service/refund-email"',
  '<Route path="/admin/customer-service/e-ticket"',
  '<Route path="/admin/payments"',
  '<Route path="/admin/settings"'
].forEach(route => requireText(routerFile, route, `missing primary route ${route}`));
requireText(routerFile, "window.location.replace(adminLoginUrl(window.location.pathname))", 'unauthenticated admin requests must perform a full login handoff and preserve the requested path instead of SPA-looping');
requireText(routerFile, '<Route path="/admin/backoffice" element={<Navigate to="/admin" replace />} />', 'legacy backoffice URL must resolve to the new home');
requireText(routerFile, '<Route path="/admin/dashboard" element={<Navigate to="/admin/bookings?type=flight" replace />} />', 'legacy flight dashboard URL must resolve into unified bookings');
requireText(routerFile, '<Route path="/admin/bookings/hotels" element={<Navigate to="/admin/bookings?type=hotel" replace />} />', 'legacy hotel list must resolve into unified bookings');
requireText(routerFile, '<Route path="/admin/bookings/cars" element={<Navigate to="/admin/bookings?type=car" replace />} />', 'legacy car list must resolve into unified bookings');

requireText(routerFile, '<Route path="/admin/bookings/independent-tickets" element={<Navigate to="/admin/customer-service/e-ticket" replace />} />', 'legacy ticket links must redirect to Customer Service');

const pagesFile = 'src/features/backoffice/AdminOperationsPages.js';
requireText(pagesFile, 'export function AdminHomePage()', 'new operational dashboard must exist');
requireText(pagesFile, 'export function UnifiedBookingsPage()', 'unified bookings workspace must exist');
requireText(pagesFile, 'export function CustomersHubPage()', 'customer workspace must exist');
requireText(pagesFile, 'export function PaymentsNav', 'payments grouping must exist');
requireText(pagesFile, 'export function SettingsHomePage()', 'settings hub must exist');
['Transactions','Authorizations','Refunds'].forEach(label => requireText(pagesFile, `>${label}<`, `payments must include ${label}`));
['Business','Users & Permissions','Email','Integrations','Security','Audit Log'].forEach(label => requireText(pagesFile, `'${label}'`, `settings must include ${label}`));

const css = read('src/features/backoffice/BackOfficeShell.css');
['--admin-navy:#12345b','--admin-blue:#1769e0','--admin-bg:#f6f8fb'].forEach(token => { if (!css.includes(token)) failures.push(`BackOfficeShell.css: missing design token ${token}`); });

if (failures.length) {
  console.error('Admin architecture verification failed:');
  failures.forEach(failure => console.error(` - ${failure}`));
  process.exit(1);
}

console.log('Admin architecture verification passed: six primary destinations, customer service tools, unified booking/payment/settings hubs, legacy redirects, safe login handoff and FareTransit-only branding.');

// Serial cells must be present in both booking lists, and expanded rows span all columns.
const bookingPages = read(pagesFile);
if ((bookingPages.match(/className="ops-booking-serial" aria-label="Serial number"/g) || []).length !== 2 || (bookingPages.match(/className="ops-booking-serial">\{index \+ 1\}/g) || []).length !== 2 || !bookingPages.includes('colSpan={8}><div className="tr-booking-reveal">')) {
  throw new Error('Booking serial number columns or expanded row alignment are missing.');
}
console.log('Booking serial number column audit passed.');
